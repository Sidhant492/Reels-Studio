import { getAuth, getAuthSetupState } from './auth';
import { getMongoDb } from './mongodb';
import { createRequestId, logApiFailure } from './observability';

export type WorkspaceRole = 'owner' | 'editor' | 'reviewer';
export type WorkspaceContext = {
  user: { id: string; email: string; name: string };
  workspace: { id: string; name: string; slug: string };
  role: WorkspaceRole;
};

export type WorkspaceAccessResult =
  | { status: 'ok'; context: WorkspaceContext }
  | { status: 'setup-required'; missing: string[]; issues: string[] }
  | { status: 'unauthenticated' }
  | { status: 'membership-required' }
  | { status: 'unavailable'; requestId: string };

export async function getWorkspaceAccess(headers: Headers, requestId?: string, route = 'workspace access'): Promise<WorkspaceAccessResult> {
  try {
    const setup = getAuthSetupState();
    if (!setup.configured) {
      return { status: 'setup-required', missing: setup.missing, issues: setup.issues };
    }

    const auth = await getAuth();
    const session = await auth.api.getSession({ headers });
    if (!session) return { status: 'unauthenticated' };

    const db = await getMongoDb();
    const slug = process.env.REELSTUDIO_WORKSPACE_SLUG?.trim().toLowerCase() || 'reelstudio-team';
    const workspace = await db.collection('workspaces').findOne({ slug });
    if (!workspace) return { status: 'membership-required' };

    const member = await db.collection('workspace_members').findOne({
      workspaceId: workspace._id,
      userId: session.user.id,
      status: 'active',
    });
    if (!member) return { status: 'membership-required' };

    return {
      status: 'ok',
      context: {
        user: { id: session.user.id, email: session.user.email, name: session.user.name },
        workspace: { id: String(workspace._id), name: String(workspace.name), slug },
        role: member.role as WorkspaceRole,
      },
    };
  } catch (error) {
    const failureRequestId = requestId || createRequestId();
    logApiFailure(failureRequestId, route, error);
    return { status: 'unavailable', requestId: failureRequestId };
  }
}

export function workspaceAccessError(result: Exclude<WorkspaceAccessResult, { status: 'ok' }>, requestId?: string) {
  const failureRequestId = requestId || (result.status === 'unavailable' ? result.requestId : undefined);
  const metadata = failureRequestId ? { requestId: failureRequestId } : {};
  if (result.status === 'setup-required') {
    return Response.json(
      { error: 'AUTH_SETUP_REQUIRED', message: 'Authentication setup is incomplete.', missing: result.missing, issues: result.issues, ...metadata },
      { status: 503 },
    );
  }
  if (result.status === 'unauthenticated') {
    return Response.json({ error: 'UNAUTHENTICATED', message: 'Sign in to continue.', ...metadata }, { status: 401 });
  }
  if (result.status === 'membership-required') {
    return Response.json({ error: 'WORKSPACE_ACCESS_REQUIRED', message: 'This account does not have active workspace access.', ...metadata }, { status: 403 });
  }
  return Response.json({ error: 'AUTH_UNAVAILABLE', message: 'Authentication is temporarily unavailable.', ...metadata }, { status: 503 });
}

export function hasTrustedRequestOrigin(request: Request) {
  const origin = request.headers.get('origin');
  const configured = process.env.BETTER_AUTH_URL?.trim();
  if (!origin || !configured) return false;
  try {
    return new URL(origin).origin === new URL(configured).origin;
  } catch {
    return false;
  }
}
