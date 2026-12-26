import { NextRequest } from 'next/server';
import { getControllerUrl, proxyToAgentTeams } from '../../../../../proxy-helper';
import { enforceServerSideRbac } from '@/lib/server-auth';

type Ctx = { params: Promise<{ name: string; kb: string }> };

// Upload one document into an existing team knowledge base. The Controller
// forwards the multipart file to the knowledge provisioner; the same 50 MiB
// WeKnora limit is enforced at every hop.
export async function POST(request: NextRequest, { params }: Ctx) {
  const { name, kb } = await params;
  const denied = await enforceServerSideRbac(request, 'update', 'team', name);
  if (denied) return denied;
  return proxyToAgentTeams(
    request,
    getControllerUrl(request),
    `/api/v1/teams/${encodeURIComponent(name)}/knowledge-bases/${encodeURIComponent(kb)}/documents`,
    { contentType: 'multipart/form-data', timeoutMs: 300_000 },
  );
}
