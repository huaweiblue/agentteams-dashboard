// Shared Matrix homeserver resolution for the server-side auth code paths
// (password login and SSO). Resolved PER CALL (post-merge review Block 1):
// saved config (setup page) > env > embedded co-located default (the
// dashboard container reaches Tuwunel directly inside the
// agentteams-controller container). A module-level constant would ignore the
// saved config, so a standalone deployment with Matrix elsewhere always hit
// the in-cluster address and the Matrix track silently died.
import { addressUrl, isHttpUrl, pickBackendUrl, readConfigSync } from '@/lib/backend-config';

/** Address the DASHBOARD SERVER calls (token exchange, password login, probes). */
export function resolveMatrixHomeserver(): string {
  return (
    pickBackendUrl('matrix') ||
    process.env.NEXT_PUBLIC_MATRIX_API_URL ||
    process.env.AGENTTEAMS_MATRIX_URL ||
    'http://agentteams-controller:6167'
  );
}

function isBrowserUnreachableIp(host: string): boolean {
  if (host.includes(':')) {
    // IPv6: loopback, unspecified, unique-local (fc00::/7) and link-local;
    // IPv4-mapped addresses are judged by the embedded IPv4.
    const mapped = /^::ffff:(\d+\.\d+\.\d+\.\d+)$/.exec(host);
    if (mapped) return isBrowserUnreachableIp(mapped[1]!);
    return host === '::' || host === '::1' || /^f[cd]/.test(host) || host.startsWith('fe80');
  }
  const parts = host.split('.');
  if (parts.length !== 4 || !parts.every((p) => /^\d{1,3}$/.test(p))) return false;
  const [a, b] = [Number(parts[0]), Number(parts[1])];
  return (
    a === 0 ||
    a === 10 ||
    a === 127 ||
    (a === 100 && b >= 64 && b <= 127) ||
    (a === 169 && b === 254) ||
    (a === 172 && b >= 16 && b <= 31) ||
    (a === 192 && b === 168) ||
    a >= 224
  );
}

/**
 * Can a browser outside the cluster reach this homeserver address? False for
 * loopback, private / link-local / carrier-grade NAT ranges, cluster-internal
 * DNS names (.svc, .cluster.local, .local) and bare service names without a
 * dot ("agentteams-controller") — the usual shape of the server-side address.
 */
export function isBrowserReachableHomeserver(url: string): boolean {
  let host: string;
  try {
    const parsed = new URL(url);
    if (!['http:', 'https:'].includes(parsed.protocol)) return false;
    host = parsed.hostname.toLowerCase().replace(/^\[|\]$/g, '');
  } catch {
    return false;
  }
  if (!host || host === 'localhost' || !host.includes('.')) return false;
  if (/\.(svc|cluster\.local|local|internal)$/.test(host)) return false;
  return !isBrowserUnreachableIp(host);
}

/**
 * Homeserver address the USER'S BROWSER is sent to (the SSO round trip is
 * driven by the browser: /login/sso/redirect → identity provider → back).
 * NEXT_PUBLIC_MATRIX_API_URL is the deployment's public homeserver; else the
 * saved config's external address; else the server address when it is
 * browser-reachable. undefined → SSO login cannot be offered.
 */
export function publicMatrixHomeserver(): string | undefined {
  const fromEnv = (process.env.NEXT_PUBLIC_MATRIX_API_URL || '').trim();
  if (isHttpUrl(fromEnv)) return fromEnv.replace(/\/+$/, '');
  const external = addressUrl(readConfigSync()?.backends.matrix?.external);
  if (isHttpUrl(external)) return external.replace(/\/+$/, '');
  const server = resolveMatrixHomeserver();
  return isBrowserReachableHomeserver(server) ? server : undefined;
}
