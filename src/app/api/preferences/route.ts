import { NextResponse } from 'next/server';
import { ObjectId } from 'mongodb';
import { DEFAULT_PREFERENCES, PREFERENCE_TONES } from '@/lib/reel-types';
import { getMongoDb } from '@/lib/mongodb';
import { listVoices } from '@/lib/elevenlabs';
import { createRequestId, logApiFailure } from '@/lib/observability';
import { getWorkspaceAccess, hasTrustedRequestOrigin, workspaceAccessError } from '@/lib/workspace';

export const runtime = 'nodejs';

const tones = new Set<string>(PREFERENCE_TONES);

let indexesPromise: Promise<void> | undefined;

async function ensurePreferenceIndexes() {
  if (!indexesPromise) {
    indexesPromise = getMongoDb().then(async (db) => {
      await db.collection('user_preferences').createIndex({ workspaceId: 1, userId: 1 }, { unique: true });
    }).catch((error) => {
      indexesPromise = undefined;
      throw error;
    });
  }
  await indexesPromise;
}

export async function GET(request: Request) {
  const requestId = createRequestId();
  const access = await getWorkspaceAccess(new Headers(request.headers), requestId, '/api/preferences GET');
  if (access.status !== 'ok') return workspaceAccessError(access, requestId);

  try {
    await ensurePreferenceIndexes();
    const saved = await (await getMongoDb()).collection('user_preferences').findOne({
      workspaceId: new ObjectId(access.context.workspace.id),
      userId: access.context.user.id,
    });
    const preferences = { ...DEFAULT_PREFERENCES, ...(saved?.preferences || {}) };
    return NextResponse.json({ preferences, hasSavedPreferences: Boolean(saved), requestId }, { headers: { 'cache-control': 'private, no-store' } });
  } catch (error) {
    logApiFailure(requestId, '/api/preferences GET', error);
    return NextResponse.json({ error: 'PREFERENCES_UNAVAILABLE', message: 'Could not load your saved preferences.', requestId }, { status: 503 });
  }
}

export async function PUT(request: Request) {
  const requestId = createRequestId();
  if (!hasTrustedRequestOrigin(request)) {
    return NextResponse.json({ error: 'UNTRUSTED_ORIGIN', message: 'Request origin was not accepted.', requestId }, { status: 403 });
  }
  const access = await getWorkspaceAccess(new Headers(request.headers), requestId, '/api/preferences PUT');
  if (access.status !== 'ok') return workspaceAccessError(access, requestId);

  let body: Record<string, unknown>;
  try {
    body = await request.json() as Record<string, unknown>;
  } catch {
    return NextResponse.json({ error: 'VALIDATION_ERROR', message: 'Enter a valid JSON request.' }, { status: 400 });
  }

  const audience = typeof body.audience === 'string' ? body.audience.trim() : '';
  const tone = typeof body.tone === 'string' ? body.tone.trim() : '';
  const defaultVoiceId = typeof body.defaultVoiceId === 'string' ? body.defaultVoiceId.trim() : '';
  if (Object.keys(body).some((key) => !['audience', 'tone', 'defaultVoiceId'].includes(key))
    || audience.length < 1 || audience.length > 200 || !tones.has(tone) || defaultVoiceId.length > 100) {
    return NextResponse.json({ error: 'VALIDATION_ERROR', message: 'Choose an audience, a supported tone, and a valid default voice.' }, { status: 422 });
  }
  if (defaultVoiceId) {
    try {
      if (!(await listVoices()).some((voice) => voice.voice_id === defaultVoiceId)) {
        return NextResponse.json({ error: 'VOICE_NOT_AVAILABLE', message: 'Choose a voice from the approved Indian voice list.' }, { status: 422 });
      }
    } catch {
      return NextResponse.json({ error: 'VOICE_NOT_AVAILABLE', message: 'Available voices could not be verified.' }, { status: 503 });
    }
  }

  try {
    await ensurePreferenceIndexes();
    const db = await getMongoDb();
    const now = new Date();
    const preferences = { audience, tone, defaultVoiceId };
    await db.collection('user_preferences').updateOne(
      { workspaceId: new ObjectId(access.context.workspace.id), userId: access.context.user.id },
      { $set: { preferences, updatedAt: now }, $setOnInsert: { createdAt: now } },
      { upsert: true },
    );
    return NextResponse.json({ preferences, requestId }, { headers: { 'cache-control': 'private, no-store' } });
  } catch (error) {
    logApiFailure(requestId, '/api/preferences PUT', error);
    return NextResponse.json({ error: 'PREFERENCES_UNAVAILABLE', message: 'Could not save your preferences.', requestId }, { status: 503 });
  }
}
