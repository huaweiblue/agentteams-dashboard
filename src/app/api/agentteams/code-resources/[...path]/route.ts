import { NextRequest, NextResponse } from 'next/server';
import { enforceLevelOnlyRbac } from '@/lib/server-auth';
import { sanitize } from '../sanitize';

export const dynamic = 'force-dynamic';

function brokerBase() {
  return (process.env.GIT_RESOURCE_BROKER_URL || 'http://git-resource-broker.git-resource.svc.cluster.local:8080').replace(/\/+$/, '');
}

async function handle(request: NextRequest, context: { params: Promise<{ path: string[] }> }) {
  const isWrite = request.method !== 'GET' && request.method !== 'HEAD';
  const denied = await enforceLevelOnlyRbac(request, isWrite ? 'update' : 'view', 'code-resource', 'broker');
  if (denied) return denied;

  const { path } = await context.params;
  if (!path?.length || path.some((part) => !part || part === '.' || part === '..')) {
    return NextResponse.json({ error: 'invalid path' }, { status: 400 });
  }
  const token = process.env.GIT_RESOURCE_ADMIN_TOKEN;
  if (!token) return NextResponse.json({ error: 'code resource broker is not configured' }, { status: 503 });

  const target = `${brokerBase()}/api/${path.map(encodeURIComponent).join('/')}${request.nextUrl.search}`;
  const headers: Record<string, string> = {
    Authorization: `Bearer ${token}`,
    Accept: 'application/json',
  };
  let body: string | undefined;
  if (isWrite) {
    body = await request.text();
    if (body) headers['Content-Type'] = 'application/json';
  }

  let upstream: Response;
  try {
    upstream = await fetch(target, { method: request.method, headers, body, cache: 'no-store' });
  } catch {
    return NextResponse.json({ error: 'code resource broker is unreachable' }, { status: 502 });
  }
  const contentType = upstream.headers.get('content-type') || 'application/json';
  if (upstream.status === 204) return new NextResponse(null, { status: 204 });

  const text = await upstream.text();
  let payload: unknown = text;
  try {
    payload = text ? sanitize(JSON.parse(text)) : {};
  } catch {
    // Keep non-JSON error text intact; the UI displays it as an operation error.
  }
  return NextResponse.json(payload, { status: upstream.status, headers: { 'content-type': contentType } });
}

export const GET = handle;
export const POST = handle;
export const PATCH = handle;
export const DELETE = handle;
