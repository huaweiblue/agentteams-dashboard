import { NextRequest } from 'next/server';
import { getControllerUrl, proxyToAgentTeams } from '../../../../../proxy-helper';
import { enforceServerSideRbac } from '@/lib/server-auth';

export const dynamic = 'force-dynamic';

type Ctx = { params: Promise<{ name: string; webhookId: string }> };

export async function POST(request: NextRequest, { params }: Ctx) {
  const { name, webhookId } = await params;
  const denied = await enforceServerSideRbac(request, 'update', 'team', name);
  if (denied) return denied;
  return proxyToAgentTeams(
    request,
    getControllerUrl(request),
    `/api/v1/teams/${encodeURIComponent(name)}/webhooks/${encodeURIComponent(webhookId)}/rotate`,
    { forwardBody: false },
  );
}
