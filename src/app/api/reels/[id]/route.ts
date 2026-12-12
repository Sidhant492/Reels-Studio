import { NextResponse } from 'next/server';
import { deleteWorkspaceReel, getWorkspaceReel } from '@/lib/reel-repository';
import { getWorkspaceAccess, hasTrustedRequestOrigin, workspaceAccessError } from '@/lib/workspace';
import { createRequestId, logApiFailure } from '@/lib/observability';

export const runtime = 'nodejs';

type RouteContext = { params: Promise<{ id: string }> };

export async function GET(request: Request, context: RouteContext) {
  const requestId = createRequestId();
  try {
    const access = await getWorkspaceAccess(new Headers(request.headers), requestId, '/api/reels/:id GET');
    if (access.status !== 'ok') return workspaceAccessError(access, requestId);

    const { id } = await context.params;
    const reel = await getWorkspaceReel(access.context.workspace.id, id);
    if (!reel) return NextResponse.json({ error: 'REEL_NOT_FOUND', message: 'Reel not found.', requestId }, { status: 404 });
    return NextResponse.json({ reel, requestId }, { headers: { 'cache-control': 'private, no-store' } });
  } catch (error) {
    logApiFailure(requestId, '/api/reels/:id GET', error);
    return NextResponse.json({
      error: 'REEL_UNAVAILABLE',
      message: 'Could not load this Reel from MongoDB.',
      requestId,
    }, { status: 503 });
  }
}
export async function DELETE(request: Request, context: RouteContext) {
  const requestId = createRequestId();
  if (!hasTrustedRequestOrigin(request)) {
    return NextResponse.json({ error: 'UNTRUSTED_ORIGIN', message: 'Request origin was not accepted.', requestId }, { status: 403 });
  }
  const access = await getWorkspaceAccess(new Headers(request.headers), requestId, '/api/reels/:id DELETE');
  if (access.status !== 'ok') return workspaceAccessError(access, requestId);
  if (access.context.role === 'reviewer') {
    return NextResponse.json({ error: 'ROLE_NOT_ALLOWED', message: 'Reviewers cannot delete Reels.', requestId }, { status: 403 });
  }

  const { id } = await context.params;
  try {
    const result = await deleteWorkspaceReel(access.context.workspace.id, id);
    if (result.status === 'not_found') {
      return NextResponse.json({ error: 'REEL_NOT_FOUND', message: 'Reel not found in this workspace.', requestId }, { status: 404 });
    }
    if (result.status === 'generation_active') {
      return NextResponse.json({ error: 'GENERATION_ACTIVE', message: 'Cancel or finish this generation before deleting the Reel.', requestId }, { status: 409 });
    }
    if (result.status === 'publication_active') {
      return NextResponse.json({ error: 'PUBLICATION_ACTIVE', message: 'Wait for Instagram publishing to finish before deleting this Reel.', requestId }, { status: 409 });
    }
    if (result.status === 'retry') {
      return NextResponse.json({ error: 'DELETE_CONFLICT', message: 'The Reel changed while deletion started. Retry the delete action.', requestId }, { status: 409 });
    }
    return NextResponse.json({ deleted: true, requestId }, { headers: { 'cache-control': 'no-store' } });
  } catch (error) {
    logApiFailure(requestId, '/api/reels/:id DELETE', error);
    return NextResponse.json({ error: 'REEL_DELETE_UNAVAILABLE', message: 'Could not finish deleting this Reel. Retry the delete action.', requestId }, { status: 503 });
  }
}
