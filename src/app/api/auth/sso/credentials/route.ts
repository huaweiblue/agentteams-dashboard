// POST /api/auth/sso/credentials — the homeserver credentials of the current
// Matrix session, for the browser's Matrix store (chat/sync) after an SSO
// login: that flow's login response never reaches the browser, while GET
// /api/auth/session keeps the token server-side. POST + same-origin cookie:
// a cross-site page can neither attach the session cookie (SameSite=Lax) nor
// read the answer.
import { NextRequest, NextResponse } from 'next/server';
import { getSessionFromRequest } from '@/lib/dashboard-session';
import { resolveMatrixHomeserver } from '@/lib/matrix-homeserver';

export async function POST(request: NextRequest) {
  const session = getSessionFromRequest(request);
  if (!session || session.credential.kind !== 'matrix') {
    return NextResponse.json({ error: 'No Matrix session' }, { status: 401 });
  }
  const credential = session.credential;
  return NextResponse.json(
    {
      matrix: {
        accessToken: credential.token,
        homeserver: resolveMatrixHomeserver(),
        ...(credential.userId ? { userId: credential.userId } : {}),
        ...(credential.deviceId ? { deviceId: credential.deviceId } : {}),
      },
    },
    { headers: { 'cache-control': 'no-store' } },
  );
}
