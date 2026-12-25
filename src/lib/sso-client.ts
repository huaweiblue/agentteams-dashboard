/**
 * Browser-side helpers for the homeserver SSO login (OIDC behind the Matrix
 * homeserver — see src/lib/sso-login.ts). Safe to import from client
 * components: no server state, only per-tab bookkeeping in sessionStorage.
 */
import { apiUrl } from './api-base';

export type SsoLoginMode = 'off' | 'manual' | 'auto';

/**
 * Per-tab marker: at most ONE automatic SSO attempt per tab. It is set right
 * before the automatic redirect and cleared only when a session is actually
 * seen — so a round trip that ends without a session (failure, cookie not
 * stored) or an explicit logout lands on the password form instead of
 * looping through the identity provider.
 */
const AUTO_REDIRECT_KEY = 'at_dash_sso_auto';

/** URL that starts the SSO round trip, returning to the current page (or `returnTo`) afterwards. */
export function ssoRedirectUrl(returnTo?: string): string {
  const target = returnTo ?? `${window.location.pathname}${window.location.search}`;
  return apiUrl(`/api/auth/sso/redirect?returnTo=${encodeURIComponent(target)}`);
}

/** Begin the SSO round trip (full browser navigation) from the current page. */
export function startSsoLogin(returnTo?: string): void {
  window.location.assign(ssoRedirectUrl(returnTo));
}

/** Record the automatic attempt; false when sessionStorage is unavailable (then do not redirect). */
export function markSsoAutoRedirect(): boolean {
  try {
    sessionStorage.setItem(AUTO_REDIRECT_KEY, '1');
    return true;
  } catch {
    return false;
  }
}

/** Unknown storage state counts as "already tried" — never loop. */
export function hasSsoAutoRedirectMark(): boolean {
  try {
    return sessionStorage.getItem(AUTO_REDIRECT_KEY) !== null;
  } catch {
    return true;
  }
}

export function clearSsoAutoRedirectMark(): void {
  try {
    sessionStorage.removeItem(AUTO_REDIRECT_KEY);
  } catch {
    /* storage unavailable — nothing to clear */
  }
}

const SSO_ERROR_MESSAGES: Record<string, string> = {
  state: '统一认证登录校验失败：登录请求已过期，或不是由当前浏览器发起。请重新点击「使用统一认证登录」，或使用账号密码登录。',
  token: '统一认证登录没有返回登录凭据，请重试，或使用账号密码登录。',
  unauthorized:
    '统一认证已通过，但该账号无法进入工作区：没有对应的 AgentTeams 账号（Human），或权限被拒绝。请使用账号密码登录，或联系管理员为该账号开通权限。',
  unavailable: '统一认证服务暂时不可用（Matrix / Controller 超时或不可达），请稍后重试，或使用账号密码登录。',
  disabled: '当前部署未启用统一认证登录，请使用账号密码登录。',
};

/** Login-page text for a ?sso_error=<code> bounced back by the SSO callback. */
export function ssoErrorMessage(code: string | null | undefined): string | null {
  if (!code) return null;
  return SSO_ERROR_MESSAGES[code] ?? '统一认证登录失败，请重试，或使用账号密码登录。';
}
