import { NextRequest } from 'next/server';
import { getControllerUrl, proxyToAgentTeams } from '../../../../proxy-helper';
import { enforceServerSideRbac } from '@/lib/server-auth';

export const dynamic = 'force-dynamic';

type Ctx = { params: Promise<{ name: string; webhookId: string }> };

function controllerPath(name: string, webhookId: string): string {
  return `/api/v1/teams/${encodeURIComponent(name)}/webhooks/${encodeURIComponent(webhookId)}`;
}

export async function PATCH(request: NextRequest, { params }: Ctx) {
  const { name, webhookId } = await params;
  const denied = await enforceServerSideRbac(request, 'update', 'team', name);
  if (denied) return denied;
  return proxyToAgentTeams(request, getControllerUrl(request), controllerPath(name, webhookId));
}

export async function DELETE(request: NextRequest, { params }: Ctx) {
  const { name, webhookId } = await params;
  const denied = await enforceServerSideRbac(request, 'delete', 'team', name);
  if (denied) return denied;
  return proxyToAgentTeams(request, getControllerUrl(request), controllerPath(name, webhookId), {
    forwardBody: false,
    method: 'DELETE',
  });
}
