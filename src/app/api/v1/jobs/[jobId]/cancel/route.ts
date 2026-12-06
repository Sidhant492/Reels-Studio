import { randomUUID } from 'node:crypto';
import { enqueueGenerationCancellation } from '@/lib/generation-workflow';
import { cancelWorkspaceGenerationJob, getWorkspaceGenerationJob } from '@/lib/reel-repository';
import { v1Error, v1Json, v1WorkspaceAccessError } from '@/lib/api-v1';
import { getWorkspaceAccess, hasTrustedRequestOrigin } from '@/lib/workspace';

export const runtime = 'nodejs';

type RouteContext = { params: Promise<{ jobId: string }> };

export async function POST(request: Request, context: RouteContext) {
  const requestId = randomUUID();
  if (!hasTrustedRequestOrigin(request)) return v1Error(requestId, 'UNTRUSTED_ORIGIN', 'Request origin was not accepted.', 403);
  const access = await getWorkspaceAccess(new Headers(request.headers));
  if (access.status !== 'ok') return v1WorkspaceAccessError(access, requestId);
  if (access.context.role === 'reviewer') return v1Error(requestId, 'ROLE_NOT_ALLOWED', 'Reviewers cannot cancel generations.', 403);

  const { jobId } = await context.params;
  try {
    const current = await getWorkspaceGenerationJob(access.context.workspace.id, jobId);
    if (!current) return v1Error(requestId, 'JOB_NOT_FOUND', 'Generation job not found.', 404);
    if (current.status !== 'queued' && current.status !== 'running') {
      return v1Error(requestId, 'JOB_NOT_CANCELLABLE', 'Only queued or running jobs can be cancelled.', 409, { status: current.status });
    }

    await enqueueGenerationCancellation({
      workspaceId: access.context.workspace.id,
      reelId: current.reelId,
      jobId: current.id,
    });
    const job = await cancelWorkspaceGenerationJob(access.context.workspace.id, current.id);
    if (!job) return v1Error(requestId, 'JOB_NOT_FOUND', 'Generation job not found.', 404);
    return v1Json({ job: await getWorkspaceGenerationJob(access.context.workspace.id, current.id), requestId }, 202);
  } catch {
    return v1Error(requestId, 'JOB_CANCELLATION_UNAVAILABLE', 'Could not cancel this generation. Retry the cancellation request.', 503);
  }
}
