import { NextResponse } from 'next/server';
import { enqueueApprovedInstagramPublication } from '@/lib/instagram-workflow';
import { createRequestId, logApiFailure } from '@/lib/observability';
import { getWorkspaceAccess, hasTrustedRequestOrigin, workspaceAccessError } from '@/lib/workspace';

export const runtime = 'nodejs';
const OBJECT_ID = /^[0-9a-f]{24}$/i;

export async function POST(request: Request) {
  const requestId = createRequestId();
  if (!hasTrustedRequestOrigin(request)) {
    return NextResponse.json({ error: 'UNTRUSTED_ORIGIN', message: 'Request origin was not accepted.', requestId }, { status: 403 });
  }
  const access = await getWorkspaceAccess(new Headers(request.headers), requestId, '/api/instagram/publications POST');
  if (access.status !== 'ok') return workspaceAccessError(access, requestId);
  if (access.context.role === 'reviewer') {
    return NextResponse.json({ error: 'ROLE_NOT_ALLOWED', message: 'Reviewers cannot manually retry Instagram publishing.', requestId }, { status: 403 });
  }

  let body: Record<string, unknown>;
  try {
    const value = await request.json();
    if (!value || typeof value !== 'object' || Array.isArray(value)) throw new Error('Invalid JSON body.');
    body = value as Record<string, unknown>;
  } catch {
    return NextResponse.json({ error: 'VALIDATION_ERROR', message: 'Enter a valid JSON request.', requestId }, { status: 400 });
  }
  const reelId = typeof body.reelId === 'string' ? body.reelId : '';
  const revisionId = typeof body.revisionId === 'string' ? body.revisionId : '';
  const caption = typeof body.caption === 'string' ? body.caption.trim() : undefined;
  if (!OBJECT_ID.test(reelId) || !OBJECT_ID.test(revisionId) || (caption !== undefined && caption.length > 2200)) {
    return NextResponse.json({ error: 'VALIDATION_ERROR', message: 'Choose an approved Reel and enter a caption under 2,200 characters.', requestId }, { status: 400 });
  }

  try {
    const result = await enqueueApprovedInstagramPublication({
      workspaceId: access.context.workspace.id,
      reelId,
      revisionId,
      requestedBy: access.context.user.id,
      ...(caption ? { caption } : {}),
    });
    if (result.kind === 'not_connected') {
      return NextResponse.json({ error: 'INSTAGRAM_NOT_CONNECTED', message: 'Connect a professional Instagram account in Settings first.', requestId }, { status: 409 });
    }
    if (result.kind === 'not_approved') {
      return NextResponse.json({ error: 'REEL_NOT_APPROVED', message: 'Only the current approved Reel revision can be published.', requestId }, { status: 409 });
    }
    if (result.kind === 'media_unavailable') {
      return NextResponse.json({ error: 'INSTAGRAM_MEDIA_UNAVAILABLE', message: 'This Reel needs R2 storage and a video file supported by Instagram.', requestId }, { status: 409 });
    }
    return NextResponse.json({ publication: result.publication, requestId }, { status: 202, headers: { 'cache-control': 'private, no-store' } });
  } catch (error) {
    logApiFailure(requestId, '/api/instagram/publications POST', error);
    return NextResponse.json({ error: 'INSTAGRAM_PUBLISH_UNAVAILABLE', message: 'Could not queue this Reel for Instagram publishing.', requestId }, { status: 503 });
  }
}