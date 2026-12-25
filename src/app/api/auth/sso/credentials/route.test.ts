// @vitest-environment node
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { NextRequest } from 'next/server';
import { POST } from './route';
import { __resetSessionStoreForTests, createSession, SESSION_COOKIE_NAME } from '@/lib/dashboard-session';

function request(cookie?: string) {
  return new NextRequest('http://dashboard.test/api/auth/sso/credentials', {
    method: 'POST',
    headers: cookie ? { cookie } : {},
  });
}

function cookieFor(credential: Parameters<typeof createSession>[0]['credential']) {
  const { cookieValue } = createSession({ user: 'alice', crLevel: 2, teams: ['team-a'], credential });
  return `${SESSION_COOKIE_NAME}=${cookieValue}`;
}

beforeEach(() => {
  __resetSessionStoreForTests();
  vi.stubEnv('DASHBOARD_SESSION_SECRET', 'c'.repeat(64));
  vi.stubEnv('NEXT_PUBLIC_MATRIX_API_URL', 'https://hs.test');
});

afterEach(() => {
  __resetSessionStoreForTests();
  vi.unstubAllEnvs();
});

describe('POST /api/auth/sso/credentials', () => {
  it('answers 401 without a session', async () => {
    const res = await POST(request());
    expect(res.status).toBe(401);
    expect(await res.json()).toEqual({ error: 'No Matrix session' });
  });

  it('answers 401 for a session that holds no homeserver token', async () => {
    const res = await POST(request(cookieFor({ kind: 'sa' })));
    expect(res.status).toBe(401);
  });

  it('hands the session’s homeserver credentials to the browser and forbids caching', async () => {
    const res = await POST(request(cookieFor({
      kind: 'matrix', token: 'syt_sso', userId: '@alice:hs', deviceId: 'DEV',
    })));
    expect(res.status).toBe(200);
    expect(res.headers.get('cache-control')).toBe('no-store');
    expect(await res.json()).toEqual({
      matrix: { accessToken: 'syt_sso', homeserver: 'https://hs.test', userId: '@alice:hs', deviceId: 'DEV' },
    });
  });

  it('omits the identity fields a session did not record', async () => {
    const res = await POST(request(cookieFor({ kind: 'matrix', token: 'syt_pw' })));
    expect(await res.json()).toEqual({ matrix: { accessToken: 'syt_pw', homeserver: 'https://hs.test' } });
  });
});
