import { randomUUID } from 'node:crypto';
import { enqueueGenerationJob } from '@/lib/generation-workflow';
import { readV1JsonObject, v1Error, v1Json, v1WorkspaceAccessError } from '@/lib/api-v1';
import { createSceneRenderGenerationRecords, getWorkspaceReel } from '@/lib/reel-repository';
import { getWorkspaceAccess, hasTrustedRequestOrigin } from '@/lib/workspace';
import { verifyGenerationStorageWritable } from '@/lib/r2-storage';
import { logApiFailure } from '@/lib/observability';
import { checkWorkspaceRateLimit } from '@/lib/rate-limit';

export const runtime = 'nodejs';

type RouteContext = { params: Promise<{ reelId: string; revisionId: string; sceneId: string }> };
const VISUAL_TYPES = new Set(['process', 'cycle', 'compare', 'concept']);

export async function POST(request: Request, context: RouteContext) {
  const requestId = randomUUID();
  if (!hasTrustedRequestOrigin(request)) {
    return v1Error(requestId, 'UNTRUSTED_ORIGIN', 'Request origin was not accepted.', 403);
  }
  const access = await getWorkspaceAccess(new Headers(request.headers), requestId, '/api/v1/reels/:reelId/revisions/:revisionId/scenes/:sceneId/render POST');
  if (access.status !== 'ok') return v1WorkspaceAccessError(access, requestId);
  if (access.context.role === 'reviewer') {
    return v1Error(requestId, 'ROLE_NOT_ALLOWED', 'Reviewers cannot edit Reel scenes.', 403);
  }
  const rateLimit = await checkWorkspaceRateLimit({ workspaceId: access.context.workspace.id, userId: access.context.user.id, action: 'generation', limit: 5, windowMs: 10 * 60 * 1000 }, requestId);
  if (rateLimit.status === 'limited') return v1Error(requestId, 'RATE_LIMITED', 'Too many generation requests. Try again after the current limit window.', 429, { retryAfterSeconds: rateLimit.retryAfterSeconds });
  if (rateLimit.status === 'unavailable') return v1Error(requestId, 'RATE_LIMIT_UNAVAILABLE', 'Generation is temporarily unavailable while request limits are checked.', 503);
  const idempotencyKey = request.headers.get('idempotency-key')?.trim() || '';
  if (!idempotencyKey || idempotencyKey.length > 128) {
    return v1Error(requestId, 'INVALID_IDEMPOTENCY_KEY', 'Send a valid Idempotency-Key header.', 400);
  }
  const body = await readV1JsonObject(request);
  if (!body || Object.keys(body).some((key) => !['heading', 'onScreenText', 'visualType', 'visualLabels'].includes(key))) {
    return v1Error(requestId, 'INVALID_JSON', 'Provide heading, onScreenText, visualType, and visualLabels only.', 400);
  }
  const heading = typeof body.heading === 'string' ? body.heading.trim() : '';
  const onScreenText = typeof body.onScreenText === 'string' ? body.onScreenText.trim() : '';
  const visualType = typeof body.visualType === 'string' ? body.visualType : '';
  const visualLabels = Array.isArray(body.visualLabels) && body.visualLabels.every((label) => typeof label === 'string')
    ? body.visualLabels.map((label) => label.trim())
    : [];
  if (heading.length < 1 || heading.length > 100 || onScreenText.length < 1 || onScreenText.length > 160
    || !VISUAL_TYPES.has(visualType) || visualLabels.length < 2 || visualLabels.length > 4
    || visualLabels.some((label) => label.length < 1 || label.length > 60)) {
    return v1Error(requestId, 'VALIDATION_ERROR', 'Use a 1–100 character heading, 1–160 character caption, an approved visual type, and 2–4 labels of 1–60 characters.', 422);
  }

  const { reelId, revisionId, sceneId } = await context.params;
  if (!/^scene-\d{1,2}$/.test(sceneId)) return v1Error(requestId, 'SCENE_NOT_FOUND', 'Scene identifier is invalid.', 404);

  try {
    await verifyGenerationStorageWritable();
  } catch {
    return v1Error(requestId, 'MEDIA_STORAGE_NOT_READY', 'Private media storage is unavailable. Check the R2 bucket and Object Read & Write credentials.', 503);
  }

  try {
    const records = await createSceneRenderGenerationRecords({
      workspaceId: access.context.workspace.id,
      userId: access.context.user.id,
      reelId,
      revisionId,
      sceneId,
      idempotencyKey,
      changes: { heading, onScreenText, visualType: visualType as 'process' | 'cycle' | 'compare' | 'concept', visualLabels },
    });
    if (records.kind === 'not_found') return v1Error(requestId, 'REEL_OR_REVISION_NOT_FOUND', 'Reel or current revision not found.', 404);
    if (records.kind === 'scene_not_found') return v1Error(requestId, 'SCENE_NOT_FOUND', 'Scene not found in this revision.', 404);
    if (records.kind === 'audio_not_found') return v1Error(requestId, 'NARRATION_NOT_FOUND', 'The saved narration asset is unavailable.', 409);
    if (records.kind === 'invalid_key') return v1Error(requestId, 'INVALID_IDEMPOTENCY_KEY', 'Send a valid Idempotency-Key header.', 400);
    if (records.kind === 'key_conflict') return v1Error(requestId, 'IDEMPOTENCY_CONFLICT', 'This key belongs to another Reel.', 409);
    if (records.kind === 'not_revisionable') return v1Error(requestId, 'REVISION_NOT_AVAILABLE', 'This Reel cannot accept a scene edit right now.', 409);

    if (records.kind === 'existing') {
      if (records.status === 'succeeded') {
        const reel = await getWorkspaceReel(access.context.workspace.id, records.reelId);
        if (reel) return v1Json({ reel, requestId });
      }
      if (records.status === 'queued' || records.status === 'running') {
        try {
          await enqueueGenerationJob({ workspaceId: access.context.workspace.id, reelId: records.reelId, jobId: records.jobId });
        } catch {
          return v1Error(requestId, 'JOB_DISPATCH_FAILED', 'The scene edit is saved but could not be queued. Retry with this same Idempotency-Key.', 503, {
            reelId: records.reelId, jobId: records.jobId, status: records.status,
          });
        }
      }
      return v1Error(requestId, 'GENERATION_ALREADY_EXISTS', 'This scene-render request already exists.', 409, {
        reelId: records.reelId, jobId: records.jobId, status: records.status,
      });
    }

    try {
      await enqueueGenerationJob({ workspaceId: access.context.workspace.id, reelId: records.reelId, jobId: records.jobId });
    } catch {
      return v1Error(requestId, 'JOB_DISPATCH_FAILED', 'The scene edit is saved but could not be queued. Retry with this same Idempotency-Key.', 503, {
        reelId: records.reelId, jobId: records.jobId, status: 'queued',
      });
    }
    return v1Json({ reelId: records.reelId, revisionId: records.revisionId, jobId: records.jobId, status: 'queued', requestId }, 202, {
      location: `/api/v1/jobs/${records.jobId}`,
    });
  } catch (error) {
    logApiFailure(requestId, '/api/v1/reels/:reelId/revisions/:revisionId/scenes/:sceneId/render', error);
    return v1Error(requestId, 'SCENE_RENDER_UNAVAILABLE', 'Could not create the scene-render job.', 503);
  }
}
