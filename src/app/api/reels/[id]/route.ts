import { NextResponse } from 'next/server';
import { getWorkspaceReel } from '@/lib/reel-repository';
import { getWorkspaceAccess, workspaceAccessError } from '@/lib/workspace';

export const runtime = 'nodejs';

type RouteContext = { params: Promise<{ id: string }> };

export async function GET(request: Request, context: RouteContext) {
  const access = await getWorkspaceAccess(new Headers(request.headers));
  if (access.status !== 'ok') return workspaceAccessError(access);

  const { id } = await context.params;
  try {
    const reel = await getWorkspaceReel(access.context.workspace.id, id);
    if (!reel) return NextResponse.json({ error: 'REEL_NOT_FOUND', message: 'Reel not found.' }, { status: 404 });
    return NextResponse.json({ reel }, { headers: { 'cache-control': 'private, no-store' } });
  } catch {
    return NextResponse.json({ error: 'REEL_UNAVAILABLE', message: 'Could not load this Reel from MongoDB.' }, { status: 503 });
  }
}
