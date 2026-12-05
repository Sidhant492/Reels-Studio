import { NextResponse } from 'next/server';
import { getWorkspaceGenerationJob } from '@/lib/reel-repository';
import { getWorkspaceAccess, workspaceAccessError } from '@/lib/workspace';

export const runtime = 'nodejs';

type RouteContext = { params: Promise<{ id: string }> };

export async function GET(request: Request, context: RouteContext) {
  const access = await getWorkspaceAccess(new Headers(request.headers));
  if (access.status !== 'ok') return workspaceAccessError(access);

  const { id } = await context.params;
  try {
    const job = await getWorkspaceGenerationJob(access.context.workspace.id, id);
    if (!job) return NextResponse.json({ error: 'JOB_NOT_FOUND', message: 'Generation job not found.' }, { status: 404 });
    return NextResponse.json({ job }, { headers: { 'cache-control': 'private, no-store' } });
  } catch {
    return NextResponse.json({ error: 'JOB_UNAVAILABLE', message: 'Could not load this generation job.' }, { status: 503 });
  }
}
