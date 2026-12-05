import { NextResponse } from 'next/server';
import { listVoices } from '@/lib/elevenlabs';

export const runtime = 'nodejs';

export async function GET() {
  try {
    const voices = await listVoices();
    return NextResponse.json({ voices: voices.map(({ voice_id, name, labels, category }) => ({ voice_id, name, labels, category })) });
  } catch (error) {
    const message = error instanceof Error ? error.message : 'Could not load voices.';
    return NextResponse.json({ error: message }, { status: 503 });
  }
}
