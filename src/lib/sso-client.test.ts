import { afterEach, describe, expect, it, vi } from 'vitest';
import {
  clearSsoAutoRedirectMark,
  hasSsoAutoRedirectMark,
  markSsoAutoRedirect,
  ssoErrorMessage,
  ssoRedirectUrl,
  startSsoLogin,
} from './sso-client';

afterEach(() => {
  sessionStorage.clear();
  vi.restoreAllMocks();
  vi.unstubAllEnvs();
});

describe('ssoRedirectUrl', () => {
  it('returns to the current page and keeps the API trailing slash', () => {
    window.history.replaceState(null, '', '/dashboard?tab=chat');
    expect(ssoRedirectUrl()).toBe('/api/auth/sso/redirect/?returnTo=%2Fdashboard%3Ftab%3Dchat');
    expect(ssoRedirectUrl('/work')).toBe('/api/auth/sso/redirect/?returnTo=%2Fwork');
  });

  it('honors the deployment base path', () => {
    vi.stubEnv('NEXT_PUBLIC_BASE_PATH', '/dash');
    expect(ssoRedirectUrl('/')).toBe('/dash/api/auth/sso/redirect/?returnTo=%2F');
  });
});

describe('startSsoLogin', () => {
  it('navigates the browser to the round-trip URL', () => {
    const assign = vi.fn();
    Object.defineProperty(window, 'location', { value: { assign }, writable: true, configurable: true });
    startSsoLogin('/work');
    expect(assign).toHaveBeenCalledWith('/api/auth/sso/redirect/?returnTo=%2Fwork');
  });
});

describe('automatic redirect marker', () => {
  it('allows one automatic attempt per tab until a session is seen', () => {
    expect(hasSsoAutoRedirectMark()).toBe(false);
    expect(markSsoAutoRedirect()).toBe(true);
    expect(hasSsoAutoRedirectMark()).toBe(true);
    clearSsoAutoRedirectMark();
    expect(hasSsoAutoRedirectMark()).toBe(false);
  });

  it('never loops when sessionStorage is unavailable', () => {
    vi.spyOn(Storage.prototype, 'setItem').mockImplementation(() => {
      throw new Error('blocked');
    });
    vi.spyOn(Storage.prototype, 'getItem').mockImplementation(() => {
      throw new Error('blocked');
    });
    expect(markSsoAutoRedirect()).toBe(false);
    expect(hasSsoAutoRedirectMark()).toBe(true);
  });
});

describe('ssoErrorMessage', () => {
  it('explains every failure code and nothing without one', () => {
    expect(ssoErrorMessage(null)).toBeNull();
    expect(ssoErrorMessage('')).toBeNull();
    for (const code of ['state', 'token', 'unauthorized', 'unavailable', 'disabled']) {
      expect(ssoErrorMessage(code)).toContain('统一认证');
    }
    expect(ssoErrorMessage('unauthorized')).toContain('没有对应的 AgentTeams 账号');
    expect(ssoErrorMessage('something-new')).toContain('统一认证登录失败');
  });
});
