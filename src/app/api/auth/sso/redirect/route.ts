// GET /api/auth/sso/redirect — start an SSO login through the Matrix
// homeserver (OIDC/SAML behind it; the dashboard never talks to the IdP).
// Sets a one-shot state cookie and sends the browser to the homeserver's
// login/sso/redirect endpoint; the homeserver takes it through the identity
// provider and returns it to /api/auth/sso/callback/{state} with a login
// token. ?returnTo=<same-origin path> is where the callback sends the
// browser afterwards. Failures come back as ?sso_error=<code>.
import { NextRequest, NextResponse } from 'next/server';
import { publicMatrixHomeserver } from '@/lib/matrix-homeserver';
import { issueSsoState, isSsoEligibleDeployment, postLoginUrl, publicOrigin, sanitizeReturnTo } from '@/lib/sso-login';

export async function GET(request: NextRequest) {
  const returnTo = sanitizeReturnTo(request.nextUrl.searchParams.get('returnTo'));
  const fail = (code: string): NextResponse => {
    const url = postLoginUrl(request, returnTo, { sso_error: code });
    if (!url) return NextResponse.json({ error: 'SSO login is not available' }, { status: 503 });
    const res = NextResponse.redirect(url, { status: 302 });
    res.headers.set('cache-control', 'no-store');
    return res;
  };

  if (!isSsoEligibleDeployment()) return fail('disabled');

  // The browser makes this trip: it must be sent to a homeserver address it
  // can reach (the server-side address is usually cluster-internal).
  const homeserver = publicMatrixHomeserver();
  if (!homeserver) {
    console.error('[auth/sso] no browser-reachable Matrix homeserver (set NEXT_PUBLIC_MATRIX_API_URL) — SSO login unavailable');
    return fail('unavailable');
  }
  const origin = publicOrigin(request);
  if (!origin) {
    console.error('[auth/sso] public origin unknown (set DASHBOARD_PUBLIC_URL) — SSO login unavailable');
    return fail('unavailable');
  }

  const { state, cookie } = issueSsoState(returnTo, request);
  const callbackUrl = `${origin}${process.env.NEXT_PUBLIC_BASE_PATH || ''}/api/auth/sso/callback/${state}/`;
  const target = new URL(`${homeserver}/_matrix/client/v3/login/sso/redirect`);
  target.searchParams.set('redirectUrl', callbackUrl);

  const res = NextResponse.redirect(target, { status: 302 });
  res.headers.set('cache-control', 'no-store');
  res.headers.set('set-cookie', cookie);
  return res;
}
