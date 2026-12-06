import { NextResponse } from 'next/server';
import { listWorkspaceReels } from '@/lib/reel-repository';
import { getWorkspaceAccess, workspaceAccessError } from '@/lib/workspace';

export const runtime = 'nodejs';

export async function GET(request: Request) {
  const access = await getWorkspaceAccess(new Headers(request.headers));
  if (access.status !== 'ok') return workspaceAccessError(access);

  const url = new URL(request.url);
  const rawLimit = url.searchParams.get('limit');
  const limit = rawLimit === null ? 50 : /^\d+$/.test(rawLimit) ? Number(rawLimit) : 0;
  const cursor = url.searchParams.get('cursor');
  if (limit < 1 || limit > 50) {
    return NextResponse.json({ error: 'VALIDATION_ERROR', message: 'limit must be between 1 and 50.' }, { status: 400 });
  }
  if (url.searchParams.has('cursor') && (!cursor || cursor.length > 512)) {
    return NextResponse.json({ error: 'VALIDATION_ERROR', message: 'cursor is invalid.' }, { status: 400 });
  }

  try {
    const page = await listWorkspaceReels(access.context.workspace.id, { limit, cursor });
    return NextResponse.json(page, { headers: { 'cache-control': 'private, no-store' } });
  } catch (error) {
    if (error instanceof Error && error.message === 'Invalid cursor.') {
      return NextResponse.json({ error: 'VALIDATION_ERROR', message: 'cursor is invalid.' }, { status: 400 });
    }
    return NextResponse.json({ error: 'REELS_UNAVAILABLE', message: 'Could not load workspace Reels from MongoDB.' }, { status: 503 });
  }
}
