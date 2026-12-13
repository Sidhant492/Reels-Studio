import { NextResponse } from 'next/server';
import { getWorkspaceAccess, workspaceAccessError } from '@/lib/workspace';

export const runtime = 'nodejs';

export async function GET(request: Request) {
  const access = await getWorkspaceAccess(new Headers(request.headers));
  if (access.status !== 'ok') return workspaceAccessError(access);

  return NextResponse.json(
    {
      workspace: access.context.workspace,
      user: access.context.user,
      role: access.context.role,
    },
    { headers: { 'cache-control': 'no-store' } },
  );
}
