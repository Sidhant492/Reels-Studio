import { randomUUID } from 'node:crypto';
import { createWorkspaceReelDraft, listWorkspaceReelPage } from '@/lib/reel-repository';
import { readV1JsonObject, validateCreateDraft, v1Error, v1Json, v1WorkspaceAccessError } from '@/lib/api-v1';
import { getWorkspaceAccess, hasTrustedRequestOrigin } from '@/lib/workspace';

export const runtime = 'nodejs';

const REEL_STATUSES = new Set(['draft', 'generating', 'needs_review', 'ready', 'failed', 'needs_media', 'archived']);

export async function GET(request: Request) {
  const requestId = randomUUID();
  const access = await getWorkspaceAccess(new Headers(request.headers), requestId, '/api/v1/reels GET');
  if (access.status !== 'ok') return v1WorkspaceAccessError(access, requestId);

  const url = new URL(request.url);
  const rawLimit = url.searchParams.get('limit');
  const limit = rawLimit === null ? 20 : /^\d+$/.test(rawLimit) ? Number(rawLimit) : 0;
  const status = url.searchParams.get('status');
  const cursor = url.searchParams.get('cursor');
  if (limit < 1 || limit > 50) return v1Error(requestId, 'VALIDATION_ERROR', 'limit must be between 1 and 50.', 422);
  if (status && !REEL_STATUSES.has(status)) return v1Error(requestId, 'VALIDATION_ERROR', 'status is not supported.', 422);
  if (url.searchParams.has('cursor') && (!cursor || cursor.length > 512)) {
    return v1Error(requestId, 'VALIDATION_ERROR', 'cursor is invalid.', 400);
  }

  try {
    const page = await listWorkspaceReelPage({
      workspaceId: access.context.workspace.id,
      limit,
      cursor,
      status,
    });
    return v1Json({ ...page, requestId });
  } catch (error) {
    if (error instanceof Error && error.message === 'Invalid cursor.') {
      return v1Error(requestId, 'VALIDATION_ERROR', 'cursor is invalid.', 400);
    }
    return v1Error(requestId, 'REELS_UNAVAILABLE', 'Could not load workspace Reels.', 503);
  }
}

export async function POST(request: Request) {
  const requestId = randomUUID();
  if (!hasTrustedRequestOrigin(request)) {
    return v1Error(requestId, 'UNTRUSTED_ORIGIN', 'Request origin was not accepted.', 403);
  }
  const access = await getWorkspaceAccess(new Headers(request.headers), requestId, '/api/v1/reels POST');
  if (access.status !== 'ok') return v1WorkspaceAccessError(access, requestId);
  if (access.context.role === 'reviewer') {
    return v1Error(requestId, 'ROLE_NOT_ALLOWED', 'Reviewers cannot create Reel drafts.', 403);
  }

  const body = await readV1JsonObject(request);
  if (!body) return v1Error(requestId, 'INVALID_JSON', 'Enter a valid JSON object under 16 KB.', 400);
  const validation = validateCreateDraft(body);
  if (!validation.value) return v1Error(requestId, 'VALIDATION_ERROR', 'Review the Reel draft fields.', 422, validation.errors);

  try {
    const reel = await createWorkspaceReelDraft({
      workspaceId: access.context.workspace.id,
      userId: access.context.user.id,
      ...validation.value,
    });
    return v1Json({ reel, requestId }, 201, { location: `/api/v1/reels/${reel.id}` });
  } catch {
    return v1Error(requestId, 'REEL_CREATE_UNAVAILABLE', 'Could not save the Reel draft.', 503);
  }
}
