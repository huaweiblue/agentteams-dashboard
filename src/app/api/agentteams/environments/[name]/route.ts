import { NextRequest, NextResponse } from 'next/server';
import { envCall, readJsonBody, requireEnvAdmin } from '../env-helper';

export const dynamic = 'force-dynamic';

type Ctx = { params: Promise<{ name: string }> };

// PUT /api/agentteams/environments/{name}
export async function PUT(request: NextRequest, { params }: Ctx) {
  const denied = requireEnvAdmin(request);
  if (denied) return denied;
  const { name } = await params;
  const parsed = await readJsonBody(request);
  if (!parsed.ok) return parsed.response;
  const r = await envCall(`/api/envs/${encodeURIComponent(name)}`, { method: 'PUT', body: parsed.body });
  return NextResponse.json(r.data, { status: r.status });
}

// DELETE /api/agentteams/environments/{name}
export async function DELETE(request: NextRequest, { params }: Ctx) {
  const denied = requireEnvAdmin(request);
  if (denied) return denied;
  const { name } = await params;
  const r = await envCall(`/api/envs/${encodeURIComponent(name)}`, { method: 'DELETE' });
  return NextResponse.json(r.data, { status: r.status });
}
