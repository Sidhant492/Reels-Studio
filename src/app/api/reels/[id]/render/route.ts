import { NextResponse } from 'next/server';
import { enqueueGenerationJob } from '@/lib/generation-workflow';
import { createRenderRetryGenerationRecords, getWorkspaceReel } from '@/lib/reel-repository';
import { createRequestId, logApiFailure } from '@/lib/observability';
import { checkWorkspaceRateLimit, workspaceRateLimitResponse } from '@/lib/rate-limit';
import { verifyGenerationStorageWritable } from '@/lib/r2-storage';
import { getWorkspaceAccess, hasTrustedRequestOrigin, workspaceAccessError } from '@/lib/workspace';

export const runtime = 'nodejs';

type RouteContext = { params: Promise<{ id: string }> };

export async function POST(request: Request, context: RouteContext) {
  const requestId = createRequestId();
  if (!hasTrustedRequestOrigin(request)) {
    return NextResponse.json({ error: 'UNTRUSTED_ORIGIN', message: 'Request origin was not accepted.', requestId }, { status: 403 });
  }

  const access = await getWorkspaceAccess(new Headers(request.headers), requestId, '/api/reels/:id/render POST');
  if (access.status !== 'ok') return workspaceAccessError(access, requestId);
  if (access.context.role === 'reviewer') {
    return NextResponse.json({ error: 'ROLE_NOT_ALLOWED', message: 'Reviewers cannot retry Reel rendering.', requestId }, { status: 403 });
  }
  const rateLimit = await checkWorkspaceRateLimit({
    workspaceId: access.context.workspace.id,
    userId: access.context.user.id,
    action: 'generation',
    limit: 5,
    windowMs: 10 * 60 * 1000,
  }, requestId);
  if (rateLimit.status !== 'allowed') return workspaceRateLimitResponse(rateLimit, requestId);

  const idempotencyKey = request.headers.get('idempotency-key')?.trim() || '';
  if (!idempotencyKey || idempotencyKey.length > 128) {
    return NextResponse.json({ error: 'INVALID_IDEMPOTENCY_KEY', message: 'Send a valid Idempotency-Key header.', requestId }, { status: 400 });
  }

  const { id } = await context.params;
  try {
    await verifyGenerationStorageWritable();
    const records = await createRenderRetryGenerationRecords({
      workspaceId: access.context.workspace.id,
      userId: access.context.user.id,
      reelId: id,
      idempotencyKey,
    });

    if (records.kind === 'not_found') {
      return NextResponse.json({ error: 'REEL_NOT_FOUND', message: 'Reel not found in this workspace.', requestId }, { status: 404 });
    }
    if (records.kind === 'invalid_key') {
      return NextResponse.json({ error: 'INVALID_IDEMPOTENCY_KEY', message: 'Send a valid Idempotency-Key header.', requestId }, { status: 400 });
    }
    if (records.kind === 'key_conflict') {
      return NextResponse.json({ error: 'IDEMPOTENCY_CONFLICT', message: 'This key belongs to another Reel.', requestId }, { status: 409 });
    }
    if (records.kind === 'audio_not_found') {
      return NextResponse.json({ error: 'SAVED_AUDIO_NOT_FOUND', message: 'A saved narration asset is not available for this Reel, so rendering cannot be retried without creating new narration.', requestId }, { status: 409 });
    }
    if (records.kind === 'not_renderable') {
      return NextResponse.json({ error: 'RENDER_RETRY_NOT_AVAILABLE', message: 'This failed Reel does not have a saved revision and narration available to render again.', requestId }, { status: 409 });
    }

    if (records.kind === 'existing') {
      if (records.status === 'succeeded') {
        const existingReel = await getWorkspaceReel(access.context.workspace.id, records.reelId);
        if (existingReel) return NextResponse.json({ ...existingReel, requestId });
      }
      if (records.status === 'queued' || records.status === 'running') {
        try {
          await enqueueGenerationJob({ workspaceId: access.context.workspace.id, reelId: records.reelId, jobId: records.jobId });
        } catch (error) {
          logApiFailure(requestId, '/api/reels/:id/render dispatch retry', error);
          return NextResponse.json({
            error: 'JOB_DISPATCH_FAILED',
            message: 'The render retry is saved but could not be queued. Retry this same request to dispatch it safely.',
            reelId: records.reelId,
            jobId: records.jobId,
            status: records.status,
            requestId,
          }, { status: 503 });
        }
        return NextResponse.json({ reelId: records.reelId, jobId: records.jobId, status: records.status, requestId }, { status: 202 });
      }
      return NextResponse.json({
        error: 'RENDER_RETRY_ALREADY_FINISHED',
        message: `This render retry is already ${records.status}. Start a new render retry if the Reel is still failed.`,
        reelId: records.reelId,
        jobId: records.jobId,
        status: records.status,
        requestId,
      }, { status: 409 });
    }

    try {
      await enqueueGenerationJob({ workspaceId: access.context.workspace.id, reelId: records.reelId, jobId: records.jobId });
    } catch (error) {
      logApiFailure(requestId, '/api/reels/:id/render dispatch', error);
      return NextResponse.json({
        error: 'JOB_DISPATCH_FAILED',
        message: 'The render retry is saved but could not be queued. Retry this same request to dispatch it safely.',
        reelId: records.reelId,
        jobId: records.jobId,
        status: 'queued',
        requestId,
      }, { status: 503 });
    }
    return NextResponse.json({ reelId: records.reelId, jobId: records.jobId, status: 'queued', requestId }, { status: 202 });
  } catch (error) {
    logApiFailure(requestId, '/api/reels/:id/render', error);
    return NextResponse.json({ error: 'RENDER_RETRY_UNAVAILABLE', message: 'Could not create the render retry job.', requestId }, { status: 503 });
  }
}
