// GET /api/auth/sso/callback/[state] — end of the homeserver SSO round trip.
// The homeserver returns here with ?loginToken=…; the state cookie must match
// the path state, then the token is redeemed through the Matrix track of
// /api/auth/login (same session cookie and Controller authorization as a
// password login). Success → back to the page the flow started from; any
// failure → the same page with ?sso_error=<code>, where the login page shows
// the reason and keeps the password form available.
import { NextRequest, NextResponse } from 'next/server';
import { POST as loginPOST } from '../../../login/route';
import { clearSsoStateCookie, consumeSsoState, postLoginUrl } from '@/lib/sso-login';

/** Request headers the login route needs to behave as if the browser called it itself. */
const FORWARDED_REQUEST_HEADERS = ['cookie', 'host', 'x-forwarded-host', 'x-forwarded-proto', 'x-forwarded-for'];

export async function GET(request: NextRequest, { params }: { params: Promise<{ state: string }> }) {
  const { state } = await params;

  // Success marks the landing page with ?sso_login=1: the page then loads the
  // session's homeserver credentials for its Matrix store (POST — the login
  // response itself never reached this browser). Failures carry ?sso_error.
  const finish = (returnTo: string, marker: Record<string, string>, sessionCookie?: string | null): NextResponse => {
    const url = postLoginUrl(request, returnTo, marker);
    if (!url) return NextResponse.json({ error: 'SSO callback destination unavailable' }, { status: 503 });
    const res = NextResponse.redirect(url, { status: 302 });
    res.headers.set('cache-control', 'no-store');
    if (sessionCookie) res.headers.set('set-cookie', sessionCookie);
    // The state is one-shot: drop it on every exit.
    res.headers.append('set-cookie', clearSsoStateCookie(request));
    return res;
  };

  const grant = consumeSsoState(state, request);
  if (!grant) return finish('/', { sso_error: 'state' });
  const loginToken = request.nextUrl.searchParams.get('loginToken');
  if (!loginToken) return finish(grant.returnTo, { sso_error: 'token' });

  // Redeem the one-shot token server-side through the login route — the same
  // Matrix track as a password login, opened by the marker header that only
  // this server-side call sets.
  const headers = new Headers({ 'content-type': 'application/json', 'x-agentteams-sso-callback': '1' });
  for (const name of FORWARDED_REQUEST_HEADERS) {
    const value = request.headers.get(name);
    if (value) headers.set(name, value);
  }
  const loginRequest = new NextRequest('http://dashboard.local/api/auth/login/', {
    method: 'POST',
    headers,
    body: JSON.stringify({ matrixLoginToken: loginToken }),
  });

  let status = 0;
  let sessionCookie: string | null = null;
  try {
    const loginResponse = await loginPOST(loginRequest);
    status = loginResponse.status;
    sessionCookie = loginResponse.headers.get('set-cookie');
  } catch (err) {
    console.error('[auth/sso] token redemption failed:', err);
  }
  if (status !== 200 || !sessionCookie) {
    // 401: token rejected, or no usable Human identity behind it.
    // 5xx: homeserver / Controller unavailable — retry later.
    console.warn(`[auth/sso] token login failed: HTTP ${status}`);
    return finish(grant.returnTo, { sso_error: status === 401 ? 'unauthorized' : 'unavailable' });
  }
  return finish(grant.returnTo, { sso_login: '1' }, sessionCookie);
}
