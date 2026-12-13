import { NextResponse } from 'next/server';
import { toNextJsHandler } from 'better-auth/next-js';
import { getAuth, getAuthSetupState, isAllowedSignupEmail, isValidSignupInviteCode } from '@/lib/auth';

export const runtime = 'nodejs';

async function handle(request: Request) {
  const setup = getAuthSetupState();
  if (!setup.configured) {
    return NextResponse.json(
      { error: 'AUTH_SETUP_REQUIRED', message: 'Authentication setup is incomplete.', missing: setup.missing, issues: setup.issues },
      { status: 503 },
    );
  }

  const pathname = new URL(request.url).pathname.replace(/\/$/, '');
  if (pathname === '/api/auth/sign-up/email') {
    let email = '';
    try {
      const body = await request.clone().json() as { email?: unknown };
      email = typeof body.email === 'string' ? body.email : '';
    } catch {
      return NextResponse.json({ error: 'INVALID_REQUEST', message: 'Enter a valid email, password, and invite code.' }, { status: 400 });
    }

    if (!isAllowedSignupEmail(email) || !isValidSignupInviteCode(request.headers.get('x-reelstudio-invite-code'))) {
      return NextResponse.json(
        { error: 'SIGNUP_NOT_ALLOWED', message: 'This account could not be created. Check your team email and invite code.' },
        { status: 403 },
      );
    }
  }

  const handlers = toNextJsHandler(await getAuth());
  const handler = handlers[request.method as keyof typeof handlers];
  return handler ? handler(request) : new Response('Method not allowed.', { status: 405 });
}

export const GET = handle;
export const POST = handle;
export const PATCH = handle;
export const PUT = handle;
export const DELETE = handle;
