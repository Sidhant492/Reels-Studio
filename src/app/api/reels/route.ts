import { NextResponse } from 'next/server';
import { listWorkspaceReels } from '@/lib/reel-repository';
import { getWorkspaceAccess, workspaceAccessError } from '@/lib/workspace';

export const runtime = 'nodejs';

export async function GET(request: Request) {
  const access = await getWorkspaceAccess(new Headers(request.headers));
  if (access.status !== 'ok') return workspaceAccessError(access);

  try {
    const reels = await listWorkspaceReels(access.context.workspace.id);
    return NextResponse.json({ reels }, { headers: { 'cache-control': 'private, no-store' } });
  } catch {
    return NextResponse.json({ error: 'REELS_UNAVAILABLE', message: 'Could not load workspace Reels from MongoDB.' }, { status: 503 });
  }
}
