// Server-side helpers for login through the Matrix homeserver's SSO (in this
// deployment Tuwunel → Keycloak / OIDC). The dashboard never talks to the IdP
// itself: it sends the browser to the homeserver's login/sso/redirect
// endpoint and redeems the one-shot login token the homeserver returns to
// /api/auth/sso/callback — through the Matrix track of /api/auth/login, so
// the resulting session is authorized exactly like a password login; only
// the credential check is delegated to the identity provider.
import { randomBytes, timingSafeEqual } from 'node:crypto';
import { backendAuthHeader } from '@/lib/backend-config';
import { parseCookies, requestIsHttps, type CookieRequestLike } from '@/lib/dashboard-session';
import { validateHomeserverUrl } from '@/lib/homeserver-allowlist';
import { resolveMatrixHomeserver } from '@/lib/matrix-homeserver';

/**
 * off    — password login only.
 * manual — the login page offers a "使用统一认证登录" button next to the form.
 * auto   — an unauthenticated visit is sent through SSO first (silent when
 *          the identity provider already knows the user); the password form
 *          stays available when the round trip fails or after a logout.
 */
export type SsoLoginMode = 'off' | 'manual' | 'auto';

/** Same-origin cookie holding the nonce of the flow this browser started. */
export const SSO_STATE_COOKIE = 'at_dash_sso';
/** The homeserver keeps the pending SSO grant for 5 minutes; allow a little more. */
const SSO_STATE_MAX_AGE_SECONDS = 600;
const SSO_PROBE_TIMEOUT_MS = 4_000;
const SSO_PROBE_TTL_MS = { supported: 60_000, unsupported: 10_000 };

/** SSO rides the Matrix track, which only exists in the embedded stateful deployment. */
export function isSsoEligibleDeployment(): boolean {
  return process.env.AGENTTEAMS_HIGRESS_ADAPTER_MODE !== 'external' && process.env.DASHBOARD_STATELESS !== '1';
}

/** DASHBOARD_SSO_LOGIN=off|manual|auto; unset (or unknown) follows the homeserver's capabilities. */
function configuredSsoMode(): SsoLoginMode | null {
  const raw = (process.env.DASHBOARD_SSO_LOGIN || '').trim().toLowerCase();
  return raw === 'off' || raw === 'manual' || raw === 'auto' ? raw : null;
}

let ssoProbe: { at: number; supported: boolean } | undefined;

/**
 * Does the homeserver advertise an SSO login flow (GET /login → flows)?
 * Cached briefly — longer when supported, so a homeserver that comes back is
 * noticed quickly while a healthy one is not re-probed on every page load.
 */
export async function homeserverSupportsSso(): Promise<boolean> {
  const now = Date.now();
  if (ssoProbe && now - ssoProbe.at < (ssoProbe.supported ? SSO_PROBE_TTL_MS.supported : SSO_PROBE_TTL_MS.unsupported)) {
    return ssoProbe.supported;
  }
  let supported = false;
  try {
    const homeserver = resolveMatrixHomeserver();
    validateHomeserverUrl(homeserver, { allowPrivateNetwork: true });
    const res = await fetch(`${homeserver}/_matrix/client/v3/login`, {
      headers: backendAuthHeader('matrix', homeserver),
      cache: 'no-store',
      signal: AbortSignal.timeout(SSO_PROBE_TIMEOUT_MS),
    });
    if (res.ok) {
      const data = (await res.json()) as { flows?: unknown };
      supported =
        Array.isArray(data.flows) &&
        data.flows.some((flow) => (flow as { type?: unknown } | null)?.type === 'm.login.sso');
    }
  } catch {
    supported = false;
  }
  ssoProbe = { at: now, supported };
  return supported;
}

/** Effective SSO login mode of this deployment. */
export async function resolveSsoMode(): Promise<SsoLoginMode> {
  if (!isSsoEligibleDeployment()) return 'off';
  const configured = configuredSsoMode();
  if (configured) return configured;
  return (await homeserverSupportsSso()) ? 'auto' : 'off';
}

/**
 * The post-login destination must be a path on this origin: exactly one
 * leading "/" rules out "//host", "/\host" and absolute URLs. Anything else
 * (or an overlong value) falls back to the root page.
 */
export function sanitizeReturnTo(value: string | null | undefined): string {
  if (!value || value.length > 2048) return '/';
  if (!value.startsWith('/') || value.startsWith('//') || value.includes('\\')) return '/';
  if (/[\u0000-\u0020\u007f]/.test(value)) return '/';
  return value;
}

/**
 * Origin this deployment is reached at — the SSO round trip must come back
 * to it. DASHBOARD_PUBLIC_URL pins it when set (recommended behind a
 * gateway); otherwise the request's forwarded protocol/host is used.
 * Returns '' when no usable host is known.
 */
export function publicOrigin(request: CookieRequestLike): string {
  const configured = (process.env.DASHBOARD_PUBLIC_URL || '').trim().replace(/\/+$/, '');
  if (configured) return configured;
  const forwardedProto = request.headers.get('x-forwarded-proto');
  const https = forwardedProto
    ? forwardedProto.split(',')[0]!.trim().toLowerCase() === 'https'
    : requestIsHttps(request);
  const host = (request.headers.get('x-forwarded-host') || request.headers.get('host') || '')
    .split(',')[0]!
    .trim();
  if (!/^[A-Za-z0-9.[\]:-]+$/.test(host)) return '';
  return `${https ? 'https' : 'http'}://${host}`;
}

/** Same-origin URL the browser returns to after the SSO round trip, carrying the given query parameters. */
export function postLoginUrl(
  request: CookieRequestLike,
  returnTo: string,
  params: Record<string, string> = {},
): string {
  const origin = publicOrigin(request);
  if (!origin) return '';
  const url = new URL(`${process.env.NEXT_PUBLIC_BASE_PATH || ''}${sanitizeReturnTo(returnTo)}`, origin);
  for (const [name, value] of Object.entries(params)) url.searchParams.set(name, value);
  return url.toString();
}

function cookieSecureSuffix(request: CookieRequestLike): string {
  return process.env.DASHBOARD_COOKIE_SECURE !== '0' && requestIsHttps(request) ? '; Secure' : '';
}

/**
 * Start a flow: a random nonce goes into the state cookie AND the callback
 * path (the homeserver only forwards the browser to a fixed URL, so the
 * path carries the correlation); the destination page travels inside the
 * path state.
 */
export function issueSsoState(returnTo: string, request: CookieRequestLike): { state: string; cookie: string } {
  const nonce = randomBytes(32).toString('base64url');
  const state = Buffer.from(JSON.stringify({ n: nonce, r: sanitizeReturnTo(returnTo) })).toString('base64url');
  const cookie = `${SSO_STATE_COOKIE}=${nonce}; Path=/; HttpOnly; SameSite=Lax; Max-Age=${SSO_STATE_MAX_AGE_SECONDS}${cookieSecureSuffix(request)}`;
  return { state, cookie };
}

/**
 * End a flow: the path state must carry the nonce this browser received in
 * its state cookie (constant-time compare). A login token alone — replayed
 * from another browser — therefore cannot create a session here.
 * Returns the sanitized destination, or null when the state does not match.
 */
export function consumeSsoState(state: string, request: CookieRequestLike): { returnTo: string } | null {
  try {
    const parsed = JSON.parse(Buffer.from(state, 'base64url').toString('utf8')) as { n?: unknown; r?: unknown };
    const expected = typeof parsed.n === 'string' ? parsed.n : '';
    const presented = parseCookies(request.headers.get('cookie'))[SSO_STATE_COOKIE] ?? '';
    const a = Buffer.from(expected);
    const b = Buffer.from(presented);
    if (expected.length < 32 || a.length !== b.length || !timingSafeEqual(a, b)) return null;
    return { returnTo: sanitizeReturnTo(typeof parsed.r === 'string' ? parsed.r : '/') };
  } catch {
    return null;
  }
}

/** Set-Cookie value that clears the SSO state cookie (the flow is over either way). */
export function clearSsoStateCookie(request: CookieRequestLike): string {
  return `${SSO_STATE_COOKIE}=; Path=/; HttpOnly; SameSite=Lax; Max-Age=0${cookieSecureSuffix(request)}`;
}

export function __resetSsoProbeForTests(): void {
  ssoProbe = undefined;
}
