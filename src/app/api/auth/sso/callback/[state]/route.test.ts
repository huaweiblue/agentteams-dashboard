// @vitest-environment node
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { NextRequest, NextResponse } from 'next/server';
import { GET } from './route';
import { POST as loginPOST } from '../../../login/route';
import { issueSsoState, SSO_STATE_COOKIE } from '@/lib/sso-login';

vi.mock('../../../login/route', () => ({ POST: vi.fn() }));

const HOME = 'https://dash.example';
const SESSION_COOKIE = 'at_dash_sess=abc; Path=/; HttpOnly; Secure';

/** The flow as /api/auth/sso/redirect leaves it in the browser. */
function start(returnTo: string) {
  return issueSsoState(returnTo, new NextRequest(`${HOME}/`, { headers: { 'x-forwarded-proto': 'https', 'x-forwarded-host': 'dash.example' } }));
}

/** The request the homeserver sends the browser back with. */
function callback(state: string, cookie?: string, query = 'loginToken=one-shot') {
  const headers: Record<string, string> = { 'x-forwarded-proto': 'https', 'x-forwarded-host': 'dash.example' };
  if (cookie) headers.cookie = cookie;
  return new NextRequest(`${HOME}/api/auth/sso/callback/${state}/?${query}`, { headers });
}

const context = (state: string) => ({ params: Promise.resolve({ state }) });

function loginAnswer(status: number, sessionCookie?: string) {
  vi.mocked(loginPOST).mockResolvedValue(new NextResponse(null, {
    status,
    headers: sessionCookie ? { 'set-cookie': sessionCookie } : {},
  }));
}

beforeEach(() => {
  vi.mocked(loginPOST).mockReset();
  vi.stubEnv('DASHBOARD_PUBLIC_URL', '');
  vi.stubEnv('NEXT_PUBLIC_BASE_PATH', '');
});

afterEach(() => {
  vi.unstubAllEnvs();
});

describe('GET /api/auth/sso/callback/[state]', () => {
  it('refuses a callback without the state cookie of the browser that started the flow', async () => {
    const { state } = start('/work');
    const res = await GET(callback(state), context(state));
    expect(res.status).toBe(302);
    expect(res.headers.get('location')).toBe(`${HOME}/?sso_error=state`);
    expect(res.headers.getSetCookie().some((c) => c.startsWith(`${SSO_STATE_COOKIE}=;`))).toBe(true);
    expect(loginPOST).not.toHaveBeenCalled();
  });

  it('refuses a callback whose login token is missing', async () => {
    const { state, cookie } = start('/work');
    const res = await GET(callback(state, cookie, ''), context(state));
    expect(res.headers.get('location')).toBe(`${HOME}/work?sso_error=token`);
    expect(loginPOST).not.toHaveBeenCalled();
  });

  it('redeems the token through the login route and lands on the starting page', async () => {
    const { state, cookie } = start('/work?x=1');
    loginAnswer(200, SESSION_COOKIE);
    const res = await GET(callback(state, cookie), context(state));

    expect(res.status).toBe(302);
    expect(res.headers.get('location')).toBe(`${HOME}/work?x=1&sso_login=1`);
    expect(res.headers.get('cache-control')).toBe('no-store');
    // The session cookie of the login, plus the one-shot state being dropped.
    expect(res.headers.getSetCookie()).toContain(SESSION_COOKIE);
    expect(res.headers.getSetCookie().some((c) => c.startsWith(`${SSO_STATE_COOKIE}=;`))).toBe(true);

    expect(loginPOST).toHaveBeenCalledTimes(1);
    const loginRequest = vi.mocked(loginPOST).mock.calls[0]![0];
    expect(loginRequest.method).toBe('POST');
    expect(await loginRequest.json()).toEqual({ matrixLoginToken: 'one-shot' });
    // Only this server-side call sets the marker; the browser's own context is forwarded.
    expect(loginRequest.headers.get('x-agentteams-sso-callback')).toBe('1');
    expect(loginRequest.headers.get('cookie')).toBe(cookie);
    expect(loginRequest.headers.get('x-forwarded-proto')).toBe('https');
    expect(loginRequest.headers.get('x-forwarded-host')).toBe('dash.example');
  });

  it('maps a rejected token to ?sso_error=unauthorized without a session', async () => {
    const { state, cookie } = start('/work');
    loginAnswer(401);
    const res = await GET(callback(state, cookie), context(state));
    expect(res.headers.get('location')).toBe(`${HOME}/work?sso_error=unauthorized`);
    expect(res.headers.getSetCookie().some((c) => c.startsWith('at_dash_sess='))).toBe(false);
  });

  it('maps an unavailable backend to ?sso_error=unavailable', async () => {
    const { state, cookie } = start('/work');
    loginAnswer(503);
    expect((await GET(callback(state, cookie), context(state))).headers.get('location')).toBe(
      `${HOME}/work?sso_error=unavailable`,
    );
    vi.mocked(loginPOST).mockRejectedValue(new Error('boom'));
    expect((await GET(callback(state, cookie), context(state))).headers.get('location')).toBe(
      `${HOME}/work?sso_error=unavailable`,
    );
  });

  it('treats a login without a session cookie as a failure', async () => {
    const { state, cookie } = start('/work');
    loginAnswer(200);
    const res = await GET(callback(state, cookie), context(state));
    expect(res.headers.get('location')).toBe(`${HOME}/work?sso_error=unavailable`);
  });
});
