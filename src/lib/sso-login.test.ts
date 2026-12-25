// @vitest-environment node
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { NextRequest } from 'next/server';
import {
  SSO_STATE_COOKIE,
  __resetSsoProbeForTests,
  clearSsoStateCookie,
  consumeSsoState,
  issueSsoState,
  postLoginUrl,
  publicOrigin,
  resolveSsoMode,
  sanitizeReturnTo,
} from './sso-login';

function request(headers: Record<string, string> = {}) {
  return new NextRequest('https://dash.example/some/page', { headers });
}

beforeEach(() => {
  __resetSsoProbeForTests();
  vi.stubEnv('NEXT_PUBLIC_MATRIX_API_URL', 'https://hs.test');
  vi.stubEnv('DASHBOARD_PUBLIC_URL', '');
  vi.stubEnv('NEXT_PUBLIC_BASE_PATH', '');
  vi.stubEnv('AGENTTEAMS_HIGRESS_ADAPTER_MODE', 'direct');
  vi.stubEnv('DASHBOARD_STATELESS', '');
  vi.stubEnv('DASHBOARD_SSO_LOGIN', '');
});

afterEach(() => {
  vi.unstubAllEnvs();
  vi.unstubAllGlobals();
});

describe('sanitizeReturnTo', () => {
  it('keeps same-origin paths untouched', () => {
    expect(sanitizeReturnTo('/')).toBe('/');
    expect(sanitizeReturnTo('/dashboard?tab=1#x')).toBe('/dashboard?tab=1#x');
  });

  it('falls back to the root page for anything that could leave the origin', () => {
    const unsafe = [
      '//evil.example', '///evil.example/x', '/\\evil.example', 'https://evil.example',
      'javascript:alert(1)', '/a\nb', '/a b', '', null, undefined, `/${'a'.repeat(3000)}`,
    ];
    for (const value of unsafe) expect(sanitizeReturnTo(value as string)).toBe('/');
  });
});

describe('publicOrigin / postLoginUrl', () => {
  it('follows the forwarded protocol and host', () => {
    const req = request({ 'x-forwarded-proto': 'https', 'x-forwarded-host': 'dash.example, proxy.internal' });
    expect(publicOrigin(req)).toBe('https://dash.example');
  });

  it('prefers DASHBOARD_PUBLIC_URL over the request headers', () => {
    vi.stubEnv('DASHBOARD_PUBLIC_URL', 'https://public.example/');
    expect(publicOrigin(request({ host: 'other.example' }))).toBe('https://public.example');
  });

  it('refuses a malformed host', () => {
    expect(publicOrigin(request({ host: 'bad host' }))).toBe('');
    expect(publicOrigin(request({ 'x-forwarded-host': 'dash.example/path' }))).toBe('');
  });

  it('adds the given query parameters to the sanitized destination', () => {
    vi.stubEnv('DASHBOARD_PUBLIC_URL', 'https://public.example');
    expect(postLoginUrl(request(), '/work?x=1', { sso_error: 'state' })).toBe(
      'https://public.example/work?x=1&sso_error=state',
    );
    expect(postLoginUrl(request(), '//evil.example', { sso_login: '1' })).toBe(
      'https://public.example/?sso_login=1',
    );
  });
});

describe('SSO state (browser ↔ callback correlation)', () => {
  it('ties the callback to the browser that started the flow', () => {
    const { state, cookie } = issueSsoState('/work', request());
    expect(cookie).toContain(`${SSO_STATE_COOKIE}=`);
    expect(cookie).toContain('HttpOnly');
    expect(cookie).toContain('SameSite=Lax');
    expect(cookie).toContain('Max-Age=600');
    expect(cookie).toContain('Secure');

    // No state cookie, a foreign one or a corrupt state: rejected.
    expect(consumeSsoState(state, request())).toBeNull();
    expect(consumeSsoState(state, request({ cookie: `${SSO_STATE_COOKIE}=${'x'.repeat(43)}` }))).toBeNull();
    expect(consumeSsoState('not-a-state', request({ cookie }))).toBeNull();
    expect(consumeSsoState(state, request({ cookie }))).toEqual({ returnTo: '/work' });
  });

  it('sanitizes the destination stored inside the state', () => {
    const { state, cookie } = issueSsoState('//evil.example', request());
    expect(consumeSsoState(state, request({ cookie }))).toEqual({ returnTo: '/' });
  });

  it('omits Secure on plain HTTP', () => {
    const http = new NextRequest('http://dash.example/', { headers: { host: 'dash.example' } });
    expect(issueSsoState('/', http).cookie).not.toContain('Secure');
    expect(clearSsoStateCookie(http)).toBe(`${SSO_STATE_COOKIE}=; Path=/; HttpOnly; SameSite=Lax; Max-Age=0`);
  });

  it('clears the state cookie', () => {
    expect(clearSsoStateCookie(request())).toBe(
      `${SSO_STATE_COOKIE}=; Path=/; HttpOnly; SameSite=Lax; Max-Age=0; Secure`,
    );
  });
});

describe('resolveSsoMode', () => {
  it('is off in deployments without the Matrix track', async () => {
    vi.stubEnv('AGENTTEAMS_HIGRESS_ADAPTER_MODE', 'external');
    expect(await resolveSsoMode()).toBe('off');
    vi.stubEnv('AGENTTEAMS_HIGRESS_ADAPTER_MODE', 'direct');
    vi.stubEnv('DASHBOARD_STATELESS', '1');
    expect(await resolveSsoMode()).toBe('off');
  });

  it('honors DASHBOARD_SSO_LOGIN without probing the homeserver', async () => {
    const fetchMock = vi.fn();
    vi.stubGlobal('fetch', fetchMock);
    vi.stubEnv('DASHBOARD_SSO_LOGIN', 'manual');
    expect(await resolveSsoMode()).toBe('manual');
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it('follows the homeserver login flows otherwise', async () => {
    const flows = (types: string[]) => vi.fn(async () => Response.json({ flows: types.map((type) => ({ type })) }));
    vi.stubGlobal('fetch', flows(['m.login.password', 'm.login.sso']));
    expect(await resolveSsoMode()).toBe('auto');
    __resetSsoProbeForTests();
    vi.stubGlobal('fetch', flows(['m.login.password']));
    expect(await resolveSsoMode()).toBe('off');
  });

  it('caches a supported answer instead of re-probing on every page load', async () => {
    const fetchMock = vi.fn(async () => Response.json({ flows: [{ type: 'm.login.sso' }] }));
    vi.stubGlobal('fetch', fetchMock);
    expect(await resolveSsoMode()).toBe('auto');
    expect(await resolveSsoMode()).toBe('auto');
    expect(fetchMock).toHaveBeenCalledTimes(1);
  });

  it('treats an unreachable homeserver as no SSO', async () => {
    vi.stubGlobal('fetch', vi.fn(async () => {
      throw new Error('down');
    }));
    expect(await resolveSsoMode()).toBe('off');
  });
});
