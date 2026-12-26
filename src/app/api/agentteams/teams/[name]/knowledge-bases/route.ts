import { NextRequest } from 'next/server';
import { getControllerUrl, proxyToAgentTeams } from '../../../proxy-helper';
import { enforceServerSideRbac } from '@/lib/server-auth';

type Ctx = { params: Promise<{ name: string }> };

// Team WeKnora knowledge bases. Reads follow the team read scope; creation is
// an operator (L1) action because knowledge bases are tenant-level resources.
export async function GET(request: NextRequest, { params }: Ctx) {
  const { name } = await params;
  const denied = await enforceServerSideRbac(request, 'view', 'team', name);
  if (denied) return denied;
  return proxyToAgentTeams(request, getControllerUrl(request), `/api/v1/teams/${encodeURIComponent(name)}/knowledge-bases`, {
    forwardBody: false,
  });
}

export async function POST(request: NextRequest, { params }: Ctx) {
  const { name } = await params;
  const denied = await enforceServerSideRbac(request, 'update', 'team', name);
  if (denied) return denied;
  return proxyToAgentTeams(request, getControllerUrl(request), `/api/v1/teams/${encodeURIComponent(name)}/knowledge-bases`);
}
