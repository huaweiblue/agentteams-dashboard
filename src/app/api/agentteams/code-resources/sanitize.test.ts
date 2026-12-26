import { describe, expect, it } from 'vitest';
import { sanitize } from './sanitize';

describe('code-resources sanitize', () => {
  it('reads agent names from the broker token array instead of array indices', () => {
    const out = sanitize({
      team: 'aidd-ops',
      agents: [
        { team: 'aidd-ops', agent: 'ops-lead', created_at: '2026-12-25 18:03:11' },
        { team: 'aidd-ops', agent: 'ops-engineer', created_at: '2026-12-25 18:03:12' },
        { team: 'aidd-ops', agent: 'ops-verify', created_at: '2026-12-25 18:03:13' },
      ],
    }) as { agent_names: string[]; agents?: unknown };
    expect(out.agent_names).toEqual(['ops-lead', 'ops-engineer', 'ops-verify']);
    expect(out.agents).toBeUndefined();
  });

  it('still accepts the legacy agent-name keyed map', () => {
    const out = sanitize({ agents: { 'ops-lead': {} } }) as { agent_names: string[] };
    expect(out.agent_names).toEqual(['ops-lead']);
  });

  it('keeps dropping secret_name and does not recurse into raw agents payload', () => {
    const out = sanitize({
      repo: 'aidd-platform',
      secret_name: 'git-resource-aidd-platform',
      nested: { agents: [{ agent: 'ops-verify' }] },
    }) as Record<string, unknown>;
    expect(out.secret_name).toBeUndefined();
    expect(out.nested).toEqual({ agent_names: ['ops-verify'] });
  });
});
