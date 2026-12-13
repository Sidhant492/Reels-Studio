import { randomUUID } from 'node:crypto';
import { enqueueGenerationJob } from '@/lib/generation-workflow';
import { readV1JsonObject, v1Error, v1Json, v1WorkspaceAccessError } from '@/lib/api-v1';
import {
  createDraftGenerationRecords,
  getWorkspaceReel,
  listApprovedWorkspaceVoices,
} from '@/lib/reel-repository';
import { getWorkspaceAccess, hasTrustedRequestOrigin } from '@/lib/workspace';
import { verifyGenerationStorageWritable } from '@/lib/r2-storage';
import { logApiFailure } from '@/lib/observability';
import { checkWorkspaceRateLimit } from '@/lib/rate-limit';

export const runtime = 'nodejs';

type RouteContext = { params: Promise<{ reelId: string }> };

export async function POST(request: Request, context: RouteContext) {
  const requestId = randomUUID();
  if (!hasTrustedRequestOrigin(request)) {
    return v1Error(requestId, 'UNTRUSTED_ORIGIN', 'Request origin was not accepted.', 403);
  }
  const access = await getWorkspaceAccess(new Headers(request.headers), requestId, '/api/v1/reels/:reelId/generations POST');
  if (access.status !== 'ok') return v1WorkspaceAccessError(access, requestId);
  if (access.context.role === 'reviewer') {
    return v1Error(requestId, 'ROLE_NOT_ALLOWED', 'Reviewers cannot generate Reels.', 403);
  }
  const rateLimit = await checkWorkspaceRateLimit({ workspaceId: access.context.workspace.id, userId: access.context.user.id, action: 'generation', limit: 5, windowMs: 10 * 60 * 1000 }, requestId);
  if (rateLimit.status === 'limited') return v1Error(requestId, 'RATE_LIMITED', 'Too many generation requests. Try again after the current limit window.', 429, { retryAfterSeconds: rateLimit.retryAfterSeconds });
  if (rateLimit.status === 'unavailable') return v1Error(requestId, 'RATE_LIMIT_UNAVAILABLE', 'Generation is temporarily unavailable while request limits are checked.', 503);
  const body = await readV1JsonObject(request);
  if (!body || Object.keys(body).some((key) => key !== 'voiceProfileId')) {
    return v1Error(requestId, 'INVALID_JSON', 'Provide a JSON object with only voiceProfileId.', 400);
  }
  if (typeof body.voiceProfileId !== 'string' || !/^[0-9a-f]{24}$/i.test(body.voiceProfileId)) {
    return v1Error(requestId, 'VALIDATION_ERROR', 'voiceProfileId must identify a voice in the approved workspace catalog.', 422);
  }

  const idempotencyKey = request.headers.get('idempotency-key')?.trim() || '';
  if (!idempotencyKey || idempotencyKey.length > 128) {
    return v1Error(requestId, 'INVALID_IDEMPOTENCY_KEY', 'Send a valid Idempotency-Key header.', 400);
  }

  const { reelId } = await context.params;
  try {
    const voices = await listApprovedWorkspaceVoices({
      workspaceId: access.context.workspace.id,
      configuredBy: access.context.user.id,
    });
    if (!voices.some((voice) => voice.id === body.voiceProfileId)) {
      return v1Error(requestId, 'VOICE_NOT_API_ELIGIBLE', 'Choose an enabled, approved voice from this workspace catalog.', 422);
    }

    try {
      await verifyGenerationStorageWritable();
    } catch {
      return v1Error(requestId, 'MEDIA_STORAGE_NOT_READY', 'Private media storage is unavailable. Check the R2 bucket and Object Read & Write credentials.', 503);
    }

    const records = await createDraftGenerationRecords({
      workspaceId: access.context.workspace.id,
      userId: access.context.user.id,
      reelId,
      idempotencyKey,
      voiceProfileId: body.voiceProfileId,
    });
    if (records.kind === 'not_found') return v1Error(requestId, 'REEL_NOT_FOUND', 'Reel or voice profile not found.', 404);
    if (records.kind === 'invalid_key') return v1Error(requestId, 'INVALID_IDEMPOTENCY_KEY', 'Send a valid Idempotency-Key header.', 400);
    if (records.kind === 'key_conflict') return v1Error(requestId, 'IDEMPOTENCY_CONFLICT', 'This key belongs to another Reel.', 409);
    if (records.kind === 'voice_unavailable') return v1Error(requestId, 'VOICE_NOT_API_ELIGIBLE', 'This voice is no longer enabled for API generation.', 422);
    if (records.kind === 'not_revisionable') return v1Error(requestId, 'REEL_NOT_GENERATABLE', 'Only a draft or a failed first generation can be generated.', 409);

    if (records.kind === 'existing') {
      if (records.status === 'succeeded') {
        const reel = await getWorkspaceReel(access.context.workspace.id, records.reelId);
        if (reel) return v1Json({ reel, requestId });
      }
      if (records.status === 'queued' || records.status === 'running') {
        try {
          await enqueueGenerationJob({ workspaceId: access.context.workspace.id, reelId: records.reelId, jobId: records.jobId });
        } catch {
          return v1Error(requestId, 'JOB_DISPATCH_FAILED', 'The generation is saved but could not be queued. Retry with the same Idempotency-Key.', 503, {
            reelId: records.reelId,
            jobId: records.jobId,
            status: records.status,
          });
        }
      }
      return v1Error(requestId, 'GENERATION_ALREADY_EXISTS', 'This generation request already exists.', 409, {
        reelId: records.reelId,
        jobId: records.jobId,
        status: records.status,
      });
    }

    try {
      await enqueueGenerationJob({ workspaceId: access.context.workspace.id, reelId: records.reelId, jobId: records.jobId });
    } catch {
      return v1Error(requestId, 'JOB_DISPATCH_FAILED', 'The generation is saved but could not be queued. Retry with the same Idempotency-Key.', 503, {
        reelId: records.reelId,
        jobId: records.jobId,
        status: 'queued',
      });
    }
    return v1Json({ reelId: records.reelId, jobId: records.jobId, status: 'queued', requestId }, 202, {
      location: `/api/v1/jobs/${records.jobId}`,
    });
  } catch (error) {
    logApiFailure(requestId, '/api/v1/reels/:reelId/generations', error);
    return v1Error(requestId, 'JOB_DISPATCH_FAILED', 'The generation is saved but could not be queued. Retry with the same Idempotency-Key.', 503);
  }
}
