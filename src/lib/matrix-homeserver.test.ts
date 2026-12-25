// @vitest-environment node
import { afterEach, describe, expect, it, vi } from 'vitest';
import { isBrowserReachableHomeserver, publicMatrixHomeserver, resolveMatrixHomeserver } from './matrix-homeserver';

afterEach(() => {
  vi.unstubAllEnvs();
});

describe('isBrowserReachableHomeserver', () => {
  it('accepts public names and public addresses over http(s)', () => {
    expect(isBrowserReachableHomeserver('https://at.huawei.blue')).toBe(true);
    expect(isBrowserReachableHomeserver('http://matrix.example.org:6167')).toBe(true);
    expect(isBrowserReachableHomeserver('https://8.8.8.8')).toBe(true);
  });

  it('rejects the shapes of a cluster-internal server address', () => {
    for (const url of [
      'http://agentteams-tuwunel.agentteams-system.svc.cluster.local:6167',
      'http://agentteams-tuwunel.agentteams-system.svc:6167',
      'http://agentteams-controller:6167',
      'http://matrix.internal',
      'http://localhost:6167',
      'http://127.0.0.1:6167',
      'http://10.42.0.7:6167',
      'http://172.16.0.3:6167',
      'http://192.168.1.3:6167',
      'http://169.254.169.254',
      'http://100.64.0.1',
      'http://[::1]:6167',
      'http://[fd00::1]:6167',
      'http://[fe80::1]:6167',
      'http://[::ffff:10.42.0.7]:6167',
      'ftp://at.huawei.blue',
      'not a url',
    ]) {
      expect(isBrowserReachableHomeserver(url), url).toBe(false);
    }
  });
});

describe('publicMatrixHomeserver', () => {
  it('prefers the deployment public URL over the server address', () => {
    vi.stubEnv('NEXT_PUBLIC_MATRIX_API_URL', 'https://at.huawei.blue/');
    vi.stubEnv('AGENTTEAMS_MATRIX_URL', 'http://agentteams-tuwunel.agentteams-system.svc.cluster.local:6167');
    expect(publicMatrixHomeserver()).toBe('https://at.huawei.blue');
    // The server keeps using its own address for token exchange.
    expect(resolveMatrixHomeserver()).toBe('http://agentteams-tuwunel.agentteams-system.svc.cluster.local:6167');
  });

  it('falls back to a browser-reachable server address', () => {
    vi.stubEnv('NEXT_PUBLIC_MATRIX_API_URL', '');
    vi.stubEnv('AGENTTEAMS_MATRIX_URL', 'https://matrix.example.org');
    expect(publicMatrixHomeserver()).toBe('https://matrix.example.org');
  });

  it('is undefined when only an internal address is known', () => {
    vi.stubEnv('NEXT_PUBLIC_MATRIX_API_URL', 'not a url');
    vi.stubEnv('AGENTTEAMS_MATRIX_URL', 'http://agentteams-tuwunel.agentteams-system.svc.cluster.local:6167');
    expect(publicMatrixHomeserver()).toBeUndefined();
  });
});
