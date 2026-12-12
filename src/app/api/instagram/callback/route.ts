import { NextRequest, NextResponse } from 'next/server';
import { createRequestId, logApiFailure } from '@/lib/observability';
import { saveInstagramConnection, verifyInstagramOAuthState } from '@/lib/instagram';
import { getWorkspaceAccess } from '@/lib/workspace';

export const runtime = 'nodejs';
const STATE_COOKIE = 'reelstudio.instagram.oauth-state';

function redirectToSettings(request: Request, result: string, requestId?: string) {
  const url = new URL('/settings', request.url);
  url.searchParams.set('instagram', result);
  if (requestId) url.searchParams.set('requestId', requestId);
  const response = NextResponse.redirect(url);
  response.cookies.set(STATE_COOKIE, '', { httpOnly: true, sameSite: 'lax', path: '/api/instagram', maxAge: 0 });
  return response;
}

export async function GET(request: NextRequest) {
  const requestId = createRequestId();
  const cookieState = request.cookies.get(STATE_COOKIE)?.value || '';
  const query = request.nextUrl.searchParams;
  const stateValue = query.get('state') || '';
  const state = verifyInstagramOAuthState(cookieState);
  if (!state || !stateValue || stateValue !== cookieState) return redirectToSettings(request, 'invalid_state', requestId);
  if (query.has('error') || !query.get('code')) return redirectToSettings(request, 'cancelled');

  const access = await getWorkspaceAccess(new Headers(request.headers), requestId, '/api/instagram/callback GET');
  if (access.status !== 'ok' || access.context.role !== 'owner'
    || access.context.workspace.id !== state.workspaceId || access.context.user.id !== state.userId) {
    return redirectToSettings(request, 'session_mismatch', requestId);
  }

  try {
    await saveInstagramConnection({ workspaceId: state.workspaceId, userId: state.userId, code: query.get('code')! });
    return redirectToSettings(request, 'connected');
  } catch (error) {
    logApiFailure(requestId, '/api/instagram/callback exchange', error);
    return redirectToSettings(request, 'error', requestId);
  }
}