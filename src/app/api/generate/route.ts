import { randomUUID } from 'node:crypto';
import { NextResponse } from 'next/server';
import { resolveVoiceId } from '@/lib/elevenlabs';
import { enqueueGenerationJob } from '@/lib/generation-workflow';
import { createGenerationRecords, getWorkspaceReel } from '@/lib/reel-repository';
import { getWorkspaceAccess, hasTrustedRequestOrigin, workspaceAccessError } from '@/lib/workspace';
import { verifyGenerationStorageWritable } from '@/lib/r2-storage';
import { createRequestId, logApiFailure } from '@/lib/observability';
import { checkWorkspaceRateLimit, workspaceRateLimitResponse } from '@/lib/rate-limit';

export const runtime = 'nodejs';
export async function POST(request: Request) {
  const requestId = createRequestId();
  if (!hasTrustedRequestOrigin(request)) {
    return NextResponse.json({ error: 'UNTRUSTED_ORIGIN', message: 'Request origin was not accepted.' }, { status: 403 });
  }

  const access = await getWorkspaceAccess(new Headers(request.headers));
  if (access.status !== 'ok') return workspaceAccessError(access);
  if (access.context.role === 'reviewer') {
    return NextResponse.json({ error: 'ROLE_NOT_ALLOWED', message: 'Reviewers cannot generate Reels.' }, { status: 403 });
  }
  const rateLimit = await checkWorkspaceRateLimit({ workspaceId: access.context.workspace.id, userId: access.context.user.id, action: 'generation', limit: 5, windowMs: 10 * 60 * 1000 }, requestId);
  if (rateLimit.status !== 'allowed') return workspaceRateLimitResponse(rateLimit, requestId);

  let topic = '';
  let audience = '';
  let tone = '';
  let voiceSelection = '';
  try {
    const body = await request.json() as Record<string, unknown>;
    topic = typeof body.topic === 'string' ? body.topic.trim() : '';
    audience = typeof body.audience === 'string' ? body.audience.trim() : 'Indian school and early college students';
    tone = typeof body.tone === 'string' ? body.tone.trim() : 'clear, friendly, and engaging';
    voiceSelection = typeof body.voiceId === 'string' ? body.voiceId.trim() : '';
    if (topic.length < 4 || topic.length > 800) {
      return NextResponse.json({ error: 'Enter a topic between 4 and 800 characters.' }, { status: 400 });
    }
    if (!audience || audience.length > 200 || !tone || tone.length > 200) {
      return NextResponse.json({ error: 'Audience and tone must each be between 1 and 200 characters.' }, { status: 400 });
    }
    if (!voiceSelection) return NextResponse.json({ error: 'Choose an Indian voice before generating.' }, { status: 400 });
  } catch {
    return NextResponse.json({ error: 'Enter a valid JSON request.' }, { status: 400 });
  }

  let providerVoiceId: string;
  try {
    providerVoiceId = resolveVoiceId(voiceSelection);
  } catch (error) {
    return NextResponse.json({ error: error instanceof Error ? error.message : 'Choose a configured voice.' }, { status: 422 });
  }

  try {
    await verifyGenerationStorageWritable();
  } catch {
    return NextResponse.json({
      error: 'MEDIA_STORAGE_NOT_READY',
      message: 'Private media storage is unavailable. Check the R2 bucket and Object Read & Write credentials.',
    }, { status: 503 });
  }

  let records: Awaited<ReturnType<typeof createGenerationRecords>>;
  try {
    records = await createGenerationRecords({
      workspaceId: access.context.workspace.id,
      userId: access.context.user.id,
      idempotencyKey: request.headers.get('idempotency-key') || randomUUID(),
      topic,
      audience,
      tone,
      voiceSelection,
      providerVoiceId,
      modelId: process.env.ELEVENLABS_MODEL_ID || 'eleven_multilingual_v2',
    });
  } catch (error) {
    logApiFailure(requestId, '/api/generate', error);
    return NextResponse.json({ error: 'Could not create the generation job in MongoDB.', requestId }, { status: 503 });
  }

  if (!records.created) {
    if (records.status === 'succeeded') {
      const existing = await getWorkspaceReel(access.context.workspace.id, records.reelId);
      if (existing) return NextResponse.json(existing);
    }
    if (records.status === 'queued' || records.status === 'running') {
      try {
        await enqueueGenerationJob({ workspaceId: access.context.workspace.id, reelId: records.reelId, jobId: records.jobId });
      } catch {
        return NextResponse.json({
          error: 'JOB_DISPATCH_FAILED',
          message: 'The generation is saved but could not be queued. Retry this same request to dispatch it safely.',
          reelId: records.reelId,
          jobId: records.jobId,
          status: records.status,
        }, { status: 503 });
      }
    }
    return NextResponse.json(
      { error: 'GENERATION_ALREADY_EXISTS', message: 'A request with this idempotency key already exists.', reelId: records.reelId, jobId: records.jobId, status: records.status },
      { status: 409 },
    );
  }

  try {
    await enqueueGenerationJob({ workspaceId: access.context.workspace.id, reelId: records.reelId, jobId: records.jobId });
    return NextResponse.json({ reelId: records.reelId, jobId: records.jobId, status: 'queued' }, { status: 202 });
  } catch {
    return NextResponse.json(
      {
        error: 'JOB_DISPATCH_FAILED',
        message: 'The generation is saved but could not be queued. Retry this same request to dispatch it safely.',
        reelId: records.reelId,
        jobId: records.jobId,
        status: 'queued',
      },
      { status: 503 },
    );
  }
}
