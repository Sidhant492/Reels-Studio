import { randomUUID } from 'node:crypto';
import { listApprovedWorkspaceVoices } from '@/lib/reel-repository';
import { v1Error, v1Json, v1WorkspaceAccessError } from '@/lib/api-v1';
import { getWorkspaceAccess } from '@/lib/workspace';

export const runtime = 'nodejs';

export async function GET(request: Request) {
  const requestId = randomUUID();
  const access = await getWorkspaceAccess(new Headers(request.headers), requestId, '/api/v1/voices GET');
  if (access.status !== 'ok') return v1WorkspaceAccessError(access, requestId);

  try {
    const voices = await listApprovedWorkspaceVoices({
      workspaceId: access.context.workspace.id,
      configuredBy: access.context.user.id,
    });
    return v1Json({ voices, requestId });
  } catch {
    return v1Error(requestId, 'VOICE_CATALOG_UNAVAILABLE', 'Could not load the workspace voice catalog.', 503);
  }
}
