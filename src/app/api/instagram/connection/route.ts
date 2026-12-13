import { NextResponse } from 'next/server';
import { disconnectInstagram, getInstagramConnectionStatus } from '@/lib/instagram';
import { createRequestId, logApiFailure } from '@/lib/observability';
import { getWorkspaceAccess, hasTrustedRequestOrigin, workspaceAccessError } from '@/lib/workspace';

export const runtime = 'nodejs';

export async function GET(request: Request) {
  const requestId = createRequestId();
  const access = await getWorkspaceAccess(new Headers(request.headers), requestId, '/api/instagram/connection GET');
  if (access.status !== 'ok') return workspaceAccessError(access, requestId);
  try {
    return NextResponse.json(await getInstagramConnectionStatus(access.context.workspace.id), { headers: { 'cache-control': 'private, no-store' } });
  } catch (error) {
    logApiFailure(requestId, '/api/instagram/connection GET', error);
    return NextResponse.json({ error: 'INSTAGRAM_STATUS_UNAVAILABLE', message: 'Could not load Instagram connection status.', requestId }, { status: 503 });
  }
}

export async function DELETE(request: Request) {
  const requestId = createRequestId();
  if (!hasTrustedRequestOrigin(request)) {
    return NextResponse.json({ error: 'UNTRUSTED_ORIGIN', message: 'Request origin was not accepted.', requestId }, { status: 403 });
  }
  const access = await getWorkspaceAccess(new Headers(request.headers), requestId, '/api/instagram/connection DELETE');
  if (access.status !== 'ok') return workspaceAccessError(access, requestId);
  if (access.context.role !== 'owner') {
    return NextResponse.json({ error: 'ROLE_NOT_ALLOWED', message: 'Only the workspace owner can disconnect Instagram.', requestId }, { status: 403 });
  }
  try {
    await disconnectInstagram(access.context.workspace.id);
    return NextResponse.json({ disconnected: true, requestId }, { headers: { 'cache-control': 'no-store' } });
  } catch (error) {
    logApiFailure(requestId, '/api/instagram/connection DELETE', error);
    return NextResponse.json({ error: 'INSTAGRAM_DISCONNECT_UNAVAILABLE', message: 'Could not disconnect Instagram.', requestId }, { status: 503 });
  }
}