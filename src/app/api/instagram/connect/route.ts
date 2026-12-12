import { NextResponse } from 'next/server';
import { createInstagramAuthorizationUrl, createInstagramOAuthState, isInstagramAppConfigured } from '@/lib/instagram';
import { createRequestId, logApiFailure } from '@/lib/observability';
import { getWorkspaceAccess, workspaceAccessError } from '@/lib/workspace';

export const runtime = 'nodejs';
const STATE_COOKIE = 'reelstudio.instagram.oauth-state';

export async function GET(request: Request) {
  const requestId = createRequestId();
  const access = await getWorkspaceAccess(new Headers(request.headers), requestId, '/api/instagram/connect GET');
  if (access.status !== 'ok') return workspaceAccessError(access, requestId);
  if (access.context.role !== 'owner') {
    return NextResponse.json({ error: 'ROLE_NOT_ALLOWED', message: 'Only the workspace owner can connect Instagram.', requestId }, { status: 403 });
  }
  if (!isInstagramAppConfigured()) {
    return NextResponse.json({
      error: 'INSTAGRAM_NOT_CONFIGURED',
      message: 'Set INSTAGRAM_APP_ID and INSTAGRAM_APP_SECRET, then add the callback URL to your Meta app.',
      requestId,
    }, { status: 503 });
  }

  try {
    const state = createInstagramOAuthState({ workspaceId: access.context.workspace.id, userId: access.context.user.id });
    const redirect = NextResponse.redirect(createInstagramAuthorizationUrl(state));
    redirect.cookies.set(STATE_COOKIE, state, {
      httpOnly: true,
      secure: new URL(request.url).protocol === 'https:',
      sameSite: 'lax',
      path: '/api/instagram',
      maxAge: 10 * 60,
    });
    return redirect;
  } catch (error) {
    logApiFailure(requestId, '/api/instagram/connect GET', error);
    return NextResponse.json({ error: 'INSTAGRAM_CONNECT_UNAVAILABLE', message: 'Could not start Instagram connection.', requestId }, { status: 503 });
  }
}