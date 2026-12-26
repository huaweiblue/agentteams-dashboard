function agentNames(raw: unknown): string[] {
  if (Array.isArray(raw)) {
    return raw
      .map((item) => (item && typeof item === 'object' ? (item as { agent?: unknown }).agent : undefined))
      .filter((name): name is string => typeof name === 'string' && name.length > 0);
  }
  if (raw && typeof raw === 'object') {
    return Object.keys(raw as Record<string, unknown>);
  }
  return [];
}

export function sanitize(value: unknown): unknown {
  if (Array.isArray(value)) return value.map(sanitize);
  if (!value || typeof value !== 'object') return value;
  const out: Record<string, unknown> = {};
  for (const [key, raw] of Object.entries(value as Record<string, unknown>)) {
    if (key === 'secret_name') continue;
    if (key === 'agents') {
      // Broker returns `agents` as a token list `[{ team, agent, created_at }]`;
      // older payloads used a map keyed by agent name. Never derive names from
      // array indices via Object.keys (that leaked agents "0"/"1"/"2").
      out.agent_names = agentNames(raw);
      continue;
    }
    out[key] = sanitize(raw);
  }
  return out;
}
