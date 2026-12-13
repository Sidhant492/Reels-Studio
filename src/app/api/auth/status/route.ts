import { NextResponse } from 'next/server';
import { getAuthSetupState } from '@/lib/auth';

export const runtime = 'nodejs';

export async function GET() {
  const setup = getAuthSetupState();
  return NextResponse.json(
    { configured: setup.configured, missing: setup.missing, issues: setup.issues },
    { headers: { 'cache-control': 'no-store' } },
  );
}
