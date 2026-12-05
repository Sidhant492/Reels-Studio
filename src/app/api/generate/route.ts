import { NextResponse } from 'next/server';
import { generateReel } from '@/lib/pipeline';
import { resolveVoiceId } from '@/lib/elevenlabs';
import { getWorkspaceAccess, hasTrustedRequestOrigin, workspaceAccessError } from '@/lib/workspace';

export const runtime = 'nodejs';
export const maxDuration = 300;

export async function POST(request: Request) {
  if (!hasTrustedRequestOrigin(request)) {
    return NextResponse.json({ error: 'UNTRUSTED_ORIGIN', message: 'Request origin was not accepted.' }, { status: 403 });
  }

  const access = await getWorkspaceAccess(new Headers(request.headers));
  if (access.status !== 'ok') return workspaceAccessError(access);
  if (access.context.role === 'reviewer') {
    return NextResponse.json({ error: 'ROLE_NOT_ALLOWED', message: 'Reviewers cannot generate Reels.' }, { status: 403 });
  }

  try {
    const body = await request.json() as Record<string, unknown>;
    const topic = typeof body.topic === 'string' ? body.topic.trim() : '';
    const audience = typeof body.audience === 'string' ? body.audience.trim() : 'Indian school and early college students';
    const tone = typeof body.tone === 'string' ? body.tone.trim() : 'clear, friendly, and engaging';
    const voiceId = typeof body.voiceId === 'string' ? body.voiceId.trim() : '';
    if (topic.length < 4 || topic.length > 800) {
      return NextResponse.json({ error: 'Enter a topic between 4 and 800 characters.' }, { status: 400 });
    }
    if (!voiceId) return NextResponse.json({ error: 'Choose an Indian voice before generating.' }, { status: 400 });
    const providerVoiceId = resolveVoiceId(voiceId);
    const reel = await generateReel({ topic, audience, tone, voiceId: providerVoiceId });
    return NextResponse.json(reel);
  } catch (error) {
    const message = error instanceof Error ? error.message : 'Reel generation failed.';
    return NextResponse.json({ error: message }, { status: 502 });
  }
}
