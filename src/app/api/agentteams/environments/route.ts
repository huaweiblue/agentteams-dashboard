import { NextRequest, NextResponse } from 'next/server';
import { envCall, readJsonBody, requireEnvAdmin } from './env-helper';

export const dynamic = 'force-dynamic';

// GET /api/agentteams/environments[?team=<teamName>]
// Lists team SSH environment resources (Environment CRs, credentials never returned).
export async function GET(request: NextRequest) {
  const denied = requireEnvAdmin(request);
  if (denied) return denied;
  const team = request.nextUrl.searchParams.get('team');
  const r = await envCall(`/api/envs${team ? `?team=${encodeURIComponent(team)}` : ''}`);
  return NextResponse.json(r.data, { status: r.status });
}

// POST /api/agentteams/environments
export async function POST(request: NextRequest) {
  const denied = requireEnvAdmin(request);
  if (denied) return denied;
  const parsed = await readJsonBody(request);
  if (!parsed.ok) return parsed.response;
  const r = await envCall('/api/envs', { method: 'POST', body: parsed.body });
  return NextResponse.json(r.data, { status: r.status });
}
