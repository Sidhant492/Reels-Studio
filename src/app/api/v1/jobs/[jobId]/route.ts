import { randomUUID } from 'node:crypto';
import { getWorkspaceGenerationJob } from '@/lib/reel-repository';
import { v1Error, v1Json, v1WorkspaceAccessError } from '@/lib/api-v1';
import { getWorkspaceAccess } from '@/lib/workspace';

export const runtime = 'nodejs';

type RouteContext = { params: Promise<{ jobId: string }> };

export async function GET(request: Request, context: RouteContext) {
  const requestId = randomUUID();
  const access = await getWorkspaceAccess(new Headers(request.headers), requestId, '/api/v1/jobs/:jobId GET');
  if (access.status !== 'ok') return v1WorkspaceAccessError(access, requestId);

  const { jobId } = await context.params;
  try {
    const job = await getWorkspaceGenerationJob(access.context.workspace.id, jobId);
    if (!job) return v1Error(requestId, 'JOB_NOT_FOUND', 'Generation job not found.', 404);
    return v1Json({ job, requestId });
  } catch {
    return v1Error(requestId, 'JOB_UNAVAILABLE', 'Could not load this generation job.', 503);
  }
}
