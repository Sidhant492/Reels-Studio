import { NextResponse } from 'next/server';
import { generateReel } from '@/lib/pipeline';
import { createRevisionGenerationRecords, getWorkspaceReel } from '@/lib/reel-repository';
import { getWorkspaceAccess, hasTrustedRequestOrigin, workspaceAccessError } from '@/lib/workspace';

export const runtime = 'nodejs';
export const maxDuration = 300;

type RouteContext = { params: Promise<{ id: string }> };

export async function POST(request: Request, context: RouteContext) {
  if (!hasTrustedRequestOrigin(request)) {
    return NextResponse.json({ error: 'UNTRUSTED_ORIGIN', message: 'Request origin was not accepted.' }, { status: 403 });
  }

  const access = await getWorkspaceAccess(new Headers(request.headers));
  if (access.status !== 'ok') return workspaceAccessError(access);
  if (access.context.role === 'reviewer') {
    return NextResponse.json({ error: 'ROLE_NOT_ALLOWED', message: 'Reviewers cannot generate Reel revisions.' }, { status: 403 });
  }

  const idempotencyKey = request.headers.get('idempotency-key')?.trim() || '';
  if (!idempotencyKey || idempotencyKey.length > 128) {
    return NextResponse.json({ error: 'INVALID_IDEMPOTENCY_KEY', message: 'Send a valid Idempotency-Key header.' }, { status: 400 });
  }

  let topic = '';
  try {
    const body = await request.json() as Record<string, unknown>;
    topic = typeof body.topic === 'string' ? body.topic.trim() : '';
  } catch {
    return NextResponse.json({ error: 'INVALID_REQUEST', message: 'Enter a valid JSON request.' }, { status: 400 });
  }
  if (topic.length < 4 || topic.length > 800) {
    return NextResponse.json({ error: 'INVALID_TOPIC', message: 'Enter a revised prompt between 4 and 800 characters.' }, { status: 422 });
  }

  const { id } = await context.params;
  try {
    const records = await createRevisionGenerationRecords({
      workspaceId: access.context.workspace.id,
      userId: access.context.user.id,
      reelId: id,
      idempotencyKey,
      topic,
    });

    if (records.kind === 'not_found') {
      return NextResponse.json({ error: 'REEL_NOT_FOUND', message: 'Reel not found in this workspace.' }, { status: 404 });
    }
    if (records.kind === 'invalid_key') {
      return NextResponse.json({ error: 'INVALID_IDEMPOTENCY_KEY', message: 'Send a valid Idempotency-Key header.' }, { status: 400 });
    }
    if (records.kind === 'key_conflict') {
      return NextResponse.json({ error: 'IDEMPOTENCY_CONFLICT', message: 'This key belongs to another Reel.' }, { status: 409 });
    }
    if (records.kind === 'not_revisionable') {
      return NextResponse.json({ error: 'REVISION_NOT_AVAILABLE', message: 'This Reel is not waiting for a requested revision.' }, { status: 409 });
    }
    if (records.kind === 'voice_unavailable') {
      return NextResponse.json({ error: 'VOICE_UNAVAILABLE', message: 'The original voice configuration is no longer available.' }, { status: 422 });
    }

    if (records.kind === 'existing') {
      if (records.status === 'succeeded') {
        const existing = await getWorkspaceReel(access.context.workspace.id, records.reelId);
        if (existing) return NextResponse.json(existing);
      }
      return NextResponse.json(
        { error: 'GENERATION_ALREADY_EXISTS', message: 'This revision request already exists.', reelId: records.reelId, jobId: records.jobId, status: records.status },
        { status: 409 },
      );
    }

    const reel = await generateReel({
      topic: records.topic,
      audience: records.audience,
      tone: records.tone,
      voiceId: records.providerVoiceId,
      voiceSelection: records.voiceSelection,
      revisionInstructions: records.revisionInstructions,
      userId: access.context.user.id,
      workspaceId: access.context.workspace.id,
      reelId: records.reelId,
      jobId: records.jobId,
    });
    return NextResponse.json(reel, { status: 201 });
  } catch (error) {
    const message = error instanceof Error ? error.message : 'Reel revision generation failed.';
    return NextResponse.json({ error: 'GENERATION_FAILED', message, reelId: id }, { status: 502 });
  }
}
