import { NextResponse } from 'next/server';
import { reviewWorkspaceRevision } from '@/lib/reel-repository';
import { getWorkspaceAccess, hasTrustedRequestOrigin, workspaceAccessError } from '@/lib/workspace';

export const runtime = 'nodejs';

type RouteContext = { params: Promise<{ id: string; revisionId: string }> };

export async function POST(request: Request, context: RouteContext) {
  if (!hasTrustedRequestOrigin(request)) {
    return NextResponse.json({ error: 'UNTRUSTED_ORIGIN', message: 'Request origin was not accepted.' }, { status: 403 });
  }

  const access = await getWorkspaceAccess(new Headers(request.headers));
  if (access.status !== 'ok') return workspaceAccessError(access);
  if (access.context.role !== 'owner' && access.context.role !== 'reviewer') {
    return NextResponse.json({ error: 'ROLE_NOT_ALLOWED', message: 'Only owners and reviewers can review Reels.' }, { status: 403 });
  }

  let body: Record<string, unknown>;
  try {
    const value = await request.json();
    if (!value || typeof value !== 'object' || Array.isArray(value)) throw new Error('Invalid body.');
    body = value as Record<string, unknown>;
  } catch {
    return NextResponse.json({ error: 'INVALID_REVIEW', message: 'Enter a valid review decision.' }, { status: 400 });
  }

  const decision = body.decision;
  const comment = typeof body.comment === 'string' ? body.comment.trim() : '';
  if (decision !== 'approve' && decision !== 'request_changes') {
    return NextResponse.json({ error: 'INVALID_REVIEW', message: 'Choose approve or request changes.' }, { status: 400 });
  }
  if (comment.length > 1000 || (decision === 'request_changes' && !comment)) {
    return NextResponse.json({ error: 'INVALID_REVIEW', message: 'Add a comment of up to 1,000 characters when requesting changes.' }, { status: 400 });
  }

  const { id, revisionId } = await context.params;
  try {
    const result = await reviewWorkspaceRevision({
      workspaceId: access.context.workspace.id,
      reelId: id,
      revisionId,
      reviewedBy: access.context.user.id,
      decision,
      comment: comment || null,
    });
    if (result.status === 'not_found') {
      return NextResponse.json({ error: 'REVISION_NOT_FOUND', message: 'Revision not found in this workspace.' }, { status: 404 });
    }
    if (result.status === 'not_current' || result.status === 'not_reviewable' || result.status === 'already_reviewed') {
      return NextResponse.json({ error: 'REVIEW_CONFLICT', message: 'This revision has already been reviewed or is no longer current.' }, { status: 409 });
    }
    return NextResponse.json({ review: result.review, reelStatus: result.reelStatus });
  } catch {
    return NextResponse.json({ error: 'REVIEW_UNAVAILABLE', message: 'Could not save the review decision.' }, { status: 503 });
  }
}