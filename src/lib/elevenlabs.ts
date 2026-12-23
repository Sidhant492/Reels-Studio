import type { Alignment } from './types';
import { getElevenLabsSpeechSpeed } from './voice-settings';

export type Voice = {
  voice_id: string;
  name: string;
  labels?: Record<string, string>;
  category?: string;
};

export async function listVoices(): Promise<Voice[]> {
  const voices: Voice[] = [];
  if (process.env.ELEVENLABS_INDIAN_FEMALE_VOICE_ID) {
    voices.push({ voice_id: 'indian-female', name: 'Indian female', labels: { gender: 'female', accent: 'Indian' } });
  }
  if (process.env.ELEVENLABS_INDIAN_MALE_VOICE_ID) {
    voices.push({ voice_id: 'indian-male', name: 'Indian male', labels: { gender: 'male', accent: 'Indian' } });
  }
  if (!voices.length) throw new Error('Set at least one Indian voice ID in ReelStudio/.env.local.');
  return voices;
}

export function resolveVoiceId(selection: string): string {
  const voiceId = selection === 'indian-female'
    ? process.env.ELEVENLABS_INDIAN_FEMALE_VOICE_ID
    : selection === 'indian-male'
      ? process.env.ELEVENLABS_INDIAN_MALE_VOICE_ID
      : undefined;
  if (!voiceId) throw new Error('Choose a configured Indian voice before generating the Reel.');
  return voiceId;
}

export async function synthesizeSpeech(text: string, voiceId: string): Promise<{ audio: Buffer; alignment: Alignment; requestId?: string }> {
  const apiKey = process.env.ELEVENLABS_API_KEY;
  if (!apiKey) throw new Error('ELEVENLABS_API_KEY is missing. Add it to reel-studio/.env.local.');
  if (!voiceId) throw new Error('Select an ElevenLabs voice before generating the Reel.');

  const model = process.env.ELEVENLABS_MODEL_ID || 'eleven_multilingual_v2';
  const response = await fetch(`https://api.elevenlabs.io/v1/text-to-speech/${encodeURIComponent(voiceId)}/with-timestamps?output_format=mp3_44100_128`, {
    method: 'POST',
    headers: { 'xi-api-key': apiKey, 'content-type': 'application/json' },
    body: JSON.stringify({ text, model_id: model, voice_settings: { speed: getElevenLabsSpeechSpeed() } }),
    signal: AbortSignal.timeout(120_000),
  });

  if (!response.ok) {
    const detail = await response.text();
    throw new Error(`ElevenLabs voice generation failed (${response.status}): ${detail.slice(0, 400)}`);
  }

  const payload = await response.json() as {
    audio_base64?: string;
    alignment?: Alignment | null;
    normalized_alignment?: Alignment | null;
  };
  if (!payload.audio_base64) throw new Error('ElevenLabs returned no audio data.');
  const alignment = payload.alignment || payload.normalized_alignment;
  if (!alignment?.characters?.length || !alignment.character_end_times_seconds?.length) {
    throw new Error('ElevenLabs returned audio without usable timing data.');
  }
  return {
    audio: Buffer.from(payload.audio_base64, 'base64'),
    alignment,
    requestId: response.headers.get('request-id') || response.headers.get('x-request-id') || undefined,
  };
}
