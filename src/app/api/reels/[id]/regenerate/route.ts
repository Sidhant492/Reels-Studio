import { NextResponse } from 'next/server';
import { enqueueGenerationJob } from '@/lib/generation-workflow';
import { createRevisionGenerationRecords, getWorkspaceReel } from '@/lib/reel-repository';
import { getWorkspaceAccess, hasTrustedRequestOrigin, workspaceAccessError } from '@/lib/workspace';
import { verifyGenerationStorageWritable } from '@/lib/r2-storage';
import { createRequestId, logApiFailure } from '@/lib/observability';
import { checkWorkspaceRateLimit, workspaceRateLimitResponse } from '@/lib/rate-limit';

export const runtime = 'nodejs';

type RouteContext = { params: Promise<{ id: string }> };

export async function POST(request: Request, context: RouteContext) {
  const requestId = createRequestId();
  if (!hasTrustedRequestOrigin(request)) {
    return NextResponse.json({ error: 'UNTRUSTED_ORIGIN', message: 'Request origin was not accepted.' }, { status: 403 });
  }

  const access = await getWorkspaceAccess(new Headers(request.headers), requestId, '/api/reels/:id/regenerate POST');
  if (access.status !== 'ok') return workspaceAccessError(access, requestId);
  if (access.context.role === 'reviewer') {
    return NextResponse.json({ error: 'ROLE_NOT_ALLOWED', message: 'Reviewers cannot generate Reel revisions.' }, { status: 403 });
  }
  const rateLimit = await checkWorkspaceRateLimit({ workspaceId: access.context.workspace.id, userId: access.context.user.id, action: 'generation', limit: 5, windowMs: 10 * 60 * 1000 }, requestId);
  if (rateLimit.status !== 'allowed') return workspaceRateLimitResponse(rateLimit, requestId);
  const idempotencyKey = request.headers.get('idempotency-key')?.trim() || '';
  if (!idempotencyKey || idempotencyKey.length > 128) {
    return NextResponse.json({ error: 'INVALID_IDEMPOTENCY_KEY', message: 'Send a valid Idempotency-Key header.' }, { status: 400 });
  }

  let topic = '';
  try {
    const body = await request.json() as Record<string, unknown>;
    topic = typeof body.topic === 'string' ? body.topic.trim() : '';
  } catch {
    return NextResponse.json({ error: 'INVALID_REQUEST', message: 'Enter a valid JSON request.' }, { status: 400 });
  }
  if (topic.length < 4 || topic.length > 800) {
    return NextResponse.json({ error: 'INVALID_TOPIC', message: 'Enter a revised prompt between 4 and 800 characters.' }, { status: 422 });
  }

  try {
    await verifyGenerationStorageWritable();
  } catch {
    return NextResponse.json({ error: 'MEDIA_STORAGE_NOT_READY', message: 'Private media storage is unavailable. Check the R2 bucket and Object Read & Write credentials.' }, { status: 503 });
  }

  const { id } = await context.params;
  try {
    const records = await createRevisionGenerationRecords({
      workspaceId: access.context.workspace.id,
      userId: access.context.user.id,
      reelId: id,
      idempotencyKey,
      topic,
    });

    if (records.kind === 'not_found') {
      return NextResponse.json({ error: 'REEL_NOT_FOUND', message: 'Reel not found in this workspace.' }, { status: 404 });
    }
    if (records.kind === 'invalid_key') {
      return NextResponse.json({ error: 'INVALID_IDEMPOTENCY_KEY', message: 'Send a valid Idempotency-Key header.' }, { status: 400 });
    }
    if (records.kind === 'key_conflict') {
      return NextResponse.json({ error: 'IDEMPOTENCY_CONFLICT', message: 'This key belongs to another Reel.' }, { status: 409 });
    }
    if (records.kind === 'not_revisionable') {
      return NextResponse.json({ error: 'REVISION_NOT_AVAILABLE', message: 'This Reel is not waiting for a requested revision.' }, { status: 409 });
    }
    if (records.kind === 'voice_unavailable') {
      return NextResponse.json({ error: 'VOICE_UNAVAILABLE', message: 'The original voice configuration is no longer available.' }, { status: 422 });
    }

    if (records.kind === 'existing') {
      if (records.status === 'succeeded') {
        const existing = await getWorkspaceReel(access.context.workspace.id, records.reelId);
        if (existing) return NextResponse.json(existing);
      }
      if (records.status === 'queued' || records.status === 'running') {
        try {
          await enqueueGenerationJob({ workspaceId: access.context.workspace.id, reelId: records.reelId, jobId: records.jobId });
        } catch {
          return NextResponse.json({
            error: 'JOB_DISPATCH_FAILED',
            message: 'The revision is saved but could not be queued. Retry this same request to dispatch it safely.',
            reelId: records.reelId,
            jobId: records.jobId,
            status: records.status,
          }, { status: 503 });
        }
      }
      return NextResponse.json(
        { error: 'GENERATION_ALREADY_EXISTS', message: 'This revision request already exists.', reelId: records.reelId, jobId: records.jobId, status: records.status },
        { status: 409 },
      );
    }

    try {
      await enqueueGenerationJob({ workspaceId: access.context.workspace.id, reelId: records.reelId, jobId: records.jobId });
    } catch {
      return NextResponse.json({
        error: 'JOB_DISPATCH_FAILED',
        message: 'The revision is saved but could not be queued. Retry this same request to dispatch it safely.',
        reelId: records.reelId,
        jobId: records.jobId,
        status: 'queued',
      }, { status: 503 });
    }
    return NextResponse.json({ reelId: records.reelId, jobId: records.jobId, status: 'queued' }, { status: 202 });
  } catch (error) {
    logApiFailure(requestId, '/api/reels/:id/regenerate', error);
    return NextResponse.json({ error: 'GENERATION_UNAVAILABLE', message: 'Could not create the revision generation job.', reelId: id, requestId }, { status: 503 });
  }
}
