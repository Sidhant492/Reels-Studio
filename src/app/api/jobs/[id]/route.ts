import { NextResponse } from 'next/server';
import { getWorkspaceGenerationJob } from '@/lib/reel-repository';
import { createRequestId, logApiFailure } from '@/lib/observability';
import { getWorkspaceAccess, workspaceAccessError } from '@/lib/workspace';

export const runtime = 'nodejs';

type RouteContext = { params: Promise<{ id: string }> };

export async function GET(request: Request, context: RouteContext) {
  const requestId = createRequestId();
  try {
    const access = await getWorkspaceAccess(new Headers(request.headers), requestId, '/api/jobs/:id GET');
    if (access.status !== 'ok') return workspaceAccessError(access, requestId);

    const { id } = await context.params;
    const job = await getWorkspaceGenerationJob(access.context.workspace.id, id);
    if (!job) return NextResponse.json({ error: 'JOB_NOT_FOUND', message: 'Generation job not found.', requestId }, { status: 404 });
    return NextResponse.json({ job, requestId }, { headers: { 'cache-control': 'private, no-store' } });
  } catch (error) {
    logApiFailure(requestId, '/api/jobs/:id GET', error);
    return NextResponse.json({
      error: 'JOB_UNAVAILABLE',
      message: 'Could not load this generation job.',
      requestId,
    }, { status: 503 });
  }
}
