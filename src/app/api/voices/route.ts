import { NextResponse } from 'next/server';
import { listVoices } from '@/lib/elevenlabs';
import { getEstimatedWordsPerMinute } from '@/lib/manual-plan';
import { getWorkspaceAccess, workspaceAccessError } from '@/lib/workspace';

export const runtime = 'nodejs';

export async function GET(request: Request) {
  const access = await getWorkspaceAccess(new Headers(request.headers));
  if (access.status !== 'ok') return workspaceAccessError(access);

  try {
    const voices = await listVoices();
    return NextResponse.json({
      voices: voices.map(({ voice_id, name, labels, category }) => ({ voice_id, name, labels, category })),
      estimatedWordsPerMinute: getEstimatedWordsPerMinute(),
    });
  } catch (error) {
    const message = error instanceof Error ? error.message : 'Could not load voices.';
    return NextResponse.json({ error: message }, { status: 503 });
  }
}
