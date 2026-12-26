import { NextRequest, NextResponse } from 'next/server';
import { envCall, readJsonBody, requireEnvAdmin } from '../../../environments/env-helper';

export const dynamic = 'force-dynamic';

type Ctx = { params: Promise<{ name: string }> };

// GET /api/agentteams/workers/{name}/environments
export async function GET(request: NextRequest, { params }: Ctx) {
  const denied = requireEnvAdmin(request);
  if (denied) return denied;
  const { name } = await params;
  const r = await envCall(`/api/workers/${encodeURIComponent(name)}/environments`);
  return NextResponse.json(r.data, { status: r.status });
}

// PUT /api/agentteams/workers/{name}/environments  {refs: ["envA", "envB"]}
export async function PUT(request: NextRequest, { params }: Ctx) {
  const denied = requireEnvAdmin(request);
  if (denied) return denied;
  const { name } = await params;
  const parsed = await readJsonBody(request);
  if (!parsed.ok) return parsed.response;
  const r = await envCall(`/api/workers/${encodeURIComponent(name)}/environments`, {
    method: 'PUT',
    body: parsed.body,
  });
  return NextResponse.json(r.data, { status: r.status });
}
