import { NextRequest, NextResponse } from 'next/server';
import { getSessionFromRequest } from '@/lib/dashboard-session';

/** Base URL of the in-cluster env-controller service (team SSH environment resources). */
export function envControllerUrl(): string {
  return (
    process.env.ENV_CONTROLLER_URL || 'http://env-controller.agentteams-system.svc.cluster.local:8090'
  ).replace(/\/+$/, '');
}

/** Only dashboard admins (level 3) may manage SSH environment resources. */
export function requireEnvAdmin(request: NextRequest): NextResponse | null {
  const session = getSessionFromRequest(request);
  if (!session) return NextResponse.json({ error: '未登录' }, { status: 401 });
  if (session.level < 3) {
    return NextResponse.json({ error: '需要管理员权限才能管理 SSH 环境资源' }, { status: 403 });
  }
  return null;
}

export async function envCall(
  path: string,
  init?: { method?: string; body?: unknown },
): Promise<{ status: number; data: unknown }> {
  const token = process.env.ENV_CONTROLLER_TOKEN || '';
  const headers: Record<string, string> = { 'Content-Type': 'application/json' };
  if (token) headers.Authorization = `Bearer ${token}`;
  try {
    const res = await fetch(envControllerUrl() + path, {
      method: init?.method || 'GET',
      headers,
      body: init?.body !== undefined ? JSON.stringify(init.body) : undefined,
      cache: 'no-store',
    });
    const text = await res.text();
    let data: unknown = {};
    try {
      data = text ? JSON.parse(text) : {};
    } catch {
      data = { error: text.slice(0, 300) };
    }
    return { status: res.status, data };
  } catch (error) {
    return { status: 502, data: { error: `env-controller 不可达: ${String(error).slice(0, 200)}` } };
  }
}

export async function readJsonBody(request: NextRequest): Promise<{ ok: true; body: unknown } | { ok: false; response: NextResponse }> {
  try {
    const body = await request.json();
    return { ok: true, body };
  } catch {
    return { ok: false, response: NextResponse.json({ error: '请求体不是合法 JSON' }, { status: 400 }) };
  }
}
