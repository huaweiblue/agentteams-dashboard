// GET /api/auth/sso/status — public: which SSO login mode this deployment
// runs (see src/lib/sso-login.ts). Answered with no-store: the mode can change
// with the homeserver's advertised login flows.
import { NextResponse } from 'next/server';
import { resolveSsoMode } from '@/lib/sso-login';

export async function GET() {
  const mode = await resolveSsoMode();
  return NextResponse.json({ mode }, { headers: { 'cache-control': 'no-store' } });
}
