// @vitest-environment node
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { NextRequest } from 'next/server';
import { GET } from './route';

const HOME = 'https://dash.example';

function redirect(query = 'returnTo=%2Fwork%3Fx%3D1') {
  return new NextRequest(`${HOME}/api/auth/sso/redirect/?${query}`, {
    headers: { 'x-forwarded-proto': 'https', 'x-forwarded-host': 'dash.example' },
  });
}

beforeEach(() => {
  vi.stubEnv('NEXT_PUBLIC_MATRIX_API_URL', 'https://hs.test');
  vi.stubEnv('AGENTTEAMS_MATRIX_URL', '');
  vi.stubEnv('DASHBOARD_PUBLIC_URL', '');
  vi.stubEnv('NEXT_PUBLIC_BASE_PATH', '');
  vi.stubEnv('AGENTTEAMS_HIGRESS_ADAPTER_MODE', 'direct');
  vi.stubEnv('DASHBOARD_STATELESS', '');
});

afterEach(() => {
  vi.unstubAllEnvs();
});

describe('GET /api/auth/sso/redirect', () => {
  it('sends the browser to the homeserver SSO endpoint with a one-shot callback state', async () => {
    const res = await GET(redirect());
    expect(res.status).toBe(302);
    expect(res.headers.get('cache-control')).toBe('no-store');

    const location = new URL(res.headers.get('location')!);
    expect(`${location.origin}${location.pathname}`).toBe('https://hs.test/_matrix/client/v3/login/sso/redirect');

    const callbackUrl = new URL(location.searchParams.get('redirectUrl')!);
    expect(callbackUrl.origin).toBe(HOME);
    const segments = callbackUrl.pathname.split('/');
    expect(segments.slice(0, -2).join('/')).toBe('/api/auth/sso/callback');
    const state = segments.at(-2)!;
    const parsed = JSON.parse(Buffer.from(state, 'base64url').toString('utf8')) as { n: string; r: string };
    expect(parsed.r).toBe('/work?x=1');
    expect(parsed.n).toHaveLength(43);

    const cookie = res.headers.get('set-cookie')!;
    expect(cookie).toContain(`at_dash_sso=${parsed.n};`);
    expect(cookie).toContain('HttpOnly');
    expect(cookie).toContain('SameSite=Lax');
    expect(cookie).toContain('Secure');
  });

  it('keeps the browser on this origin for an unsafe returnTo', async () => {
    const res = await GET(redirect(`returnTo=${encodeURIComponent('https://evil.example')}`));
    const callbackUrl = new URL(new URL(res.headers.get('location')!).searchParams.get('redirectUrl')!);
    const state = callbackUrl.pathname.split('/').at(-2)!;
    expect(JSON.parse(Buffer.from(state, 'base64url').toString('utf8'))).toEqual({ n: expect.any(String), r: '/' });
  });

  it('is disabled in deployments without the Matrix track', async () => {
    vi.stubEnv('AGENTTEAMS_HIGRESS_ADAPTER_MODE', 'external');
    const res = await GET(redirect());
    expect(res.status).toBe(302);
    // Back on the page the flow started from, with the reason.
    expect(res.headers.get('location')).toBe(`${HOME}/work?x=1&sso_error=disabled`);
    expect(res.headers.get('set-cookie')).toBeNull();
  });

  it('reports an unusable homeserver instead of redirecting', async () => {
    vi.stubEnv('NEXT_PUBLIC_MATRIX_API_URL', 'not a url');
    const res = await GET(redirect('returnTo=%2Fwork'));
    expect(res.headers.get('location')).toBe(`${HOME}/work?sso_error=unavailable`);
  });

  it('sends the browser to the public homeserver, not the cluster-internal server address', async () => {
    // The deployment shape: the dashboard server talks to Tuwunel on its
    // Service DNS name, browsers reach it through the public URL.
    vi.stubEnv('AGENTTEAMS_MATRIX_URL', 'http://agentteams-tuwunel.agentteams-system.svc.cluster.local:6167');
    const res = await GET(redirect('returnTo=%2Fwork'));
    expect(res.status).toBe(302);
    expect(new URL(res.headers.get('location')!).origin).toBe('https://hs.test');
  });

  it('does not redirect to a cluster-internal homeserver when no public one is known', async () => {
    vi.stubEnv('NEXT_PUBLIC_MATRIX_API_URL', '');
    vi.stubEnv('AGENTTEAMS_MATRIX_URL', 'http://agentteams-tuwunel.agentteams-system.svc.cluster.local:6167');
    const res = await GET(redirect('returnTo=%2Fwork'));
    expect(res.headers.get('location')).toBe(`${HOME}/work?sso_error=unavailable`);
    expect(res.headers.get('set-cookie')).toBeNull();
  });

  it('honors the deployment base path in the callback URL', async () => {
    vi.stubEnv('NEXT_PUBLIC_BASE_PATH', '/dash');
    const res = await GET(redirect(''));
    const callbackUrl = new URL(new URL(res.headers.get('location')!).searchParams.get('redirectUrl')!);
    expect(callbackUrl.pathname.startsWith('/dash/api/auth/sso/callback/')).toBe(true);
  });
});
