import { randomUUID } from 'node:crypto';
import {
  getWorkspaceReel,
  getWorkspaceReelRevisionSummaries,
  updateWorkspaceReelDraft,
} from '@/lib/reel-repository';
import { readV1JsonObject, validateDraftPatch, v1Error, v1Json, v1WorkspaceAccessError } from '@/lib/api-v1';
import { getWorkspaceAccess, hasTrustedRequestOrigin } from '@/lib/workspace';

export const runtime = 'nodejs';

type RouteContext = { params: Promise<{ reelId: string }> };

async function loadReel(access: Extract<Awaited<ReturnType<typeof getWorkspaceAccess>>, { status: 'ok' }>, reelId: string) {
  const workspaceId = access.context.workspace.id;
  const [reel, revisions] = await Promise.all([
    getWorkspaceReel(workspaceId, reelId),
    getWorkspaceReelRevisionSummaries(workspaceId, reelId),
  ]);
  return reel && revisions ? { ...reel, revisions } : null;
}

export async function GET(request: Request, context: RouteContext) {
  const requestId = randomUUID();
  const access = await getWorkspaceAccess(new Headers(request.headers), requestId, '/api/v1/reels/:reelId GET');
  if (access.status !== 'ok') return v1WorkspaceAccessError(access, requestId);
  const { reelId } = await context.params;

  try {
    const reel = await loadReel(access, reelId);
    if (!reel) return v1Error(requestId, 'REEL_NOT_FOUND', 'Reel not found.', 404);
    return v1Json({ reel, requestId });
  } catch {
    return v1Error(requestId, 'REEL_UNAVAILABLE', 'Could not load this Reel.', 503);
  }
}

export async function PATCH(request: Request, context: RouteContext) {
  const requestId = randomUUID();
  if (!hasTrustedRequestOrigin(request)) {
    return v1Error(requestId, 'UNTRUSTED_ORIGIN', 'Request origin was not accepted.', 403);
  }
  const access = await getWorkspaceAccess(new Headers(request.headers), requestId, '/api/v1/reels/:reelId PATCH');
  if (access.status !== 'ok') return v1WorkspaceAccessError(access, requestId);
  if (access.context.role === 'reviewer') {
    return v1Error(requestId, 'ROLE_NOT_ALLOWED', 'Reviewers cannot edit Reel drafts.', 403);
  }

  const body = await readV1JsonObject(request);
  if (!body) return v1Error(requestId, 'INVALID_JSON', 'Enter a valid JSON object under 16 KB.', 400);
  const validation = validateDraftPatch(body);
  if (!validation.value) return v1Error(requestId, 'VALIDATION_ERROR', 'Review the Reel draft fields.', 422, validation.errors);
  const { reelId } = await context.params;

  try {
    const result = await updateWorkspaceReelDraft({
      workspaceId: access.context.workspace.id,
      reelId,
      changes: validation.value,
    });
    if (result === 'not_found') return v1Error(requestId, 'REEL_NOT_FOUND', 'Reel not found.', 404);
    if (result === 'conflict') {
      return v1Error(requestId, 'REEL_NOT_EDITABLE', 'Only a draft without generated revisions can be edited.', 409);
    }
    const reel = await loadReel(access, reelId);
    if (!reel) return v1Error(requestId, 'REEL_NOT_FOUND', 'Reel not found.', 404);
    return v1Json({ reel, requestId });
  } catch {
    return v1Error(requestId, 'REEL_UPDATE_UNAVAILABLE', 'Could not save the Reel draft changes.', 503);
  }
}
