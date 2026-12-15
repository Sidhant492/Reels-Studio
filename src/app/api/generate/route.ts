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
    return NextResponse.json({ error: 'UNTRUSTED_ORIGIN', message: 'Request origin was not accepted.', requestId }, { status: 403 });
  }

  let access: Awaited<ReturnType<typeof getWorkspaceAccess>>;
  try {
    access = await getWorkspaceAccess(new Headers(request.headers), requestId, '/api/generate');
  } catch (error) {
    logApiFailure(requestId, '/api/generate workspace access', error);
    return NextResponse.json({ error: 'WORKSPACE_UNAVAILABLE', message: 'Could not load the current workspace.', requestId }, { status: 503 });
  }
  if (access.status !== 'ok') return workspaceAccessError(access, requestId);
  if (access.context.role === 'reviewer') {
    return NextResponse.json({ error: 'ROLE_NOT_ALLOWED', message: 'Reviewers cannot generate Reels.', requestId }, { status: 403 });
  }

  let rateLimit;
  try {
    rateLimit = await checkWorkspaceRateLimit({
      workspaceId: access.context.workspace.id,
      userId: access.context.user.id,
      action: 'generation',
      limit: 5,
      windowMs: 10 * 60 * 1000,
    }, requestId);
  } catch (error) {
    logApiFailure(requestId, '/api/generate rate limit', error);
    return NextResponse.json({ error: 'RATE_LIMIT_UNAVAILABLE', message: 'Could not validate generation limits.', requestId }, { status: 503 });
  }
  if (rateLimit.status !== 'allowed') return workspaceRateLimitResponse(rateLimit, requestId);

  let topic = '';
  let generationPrompt = '';
  let audience = '';
  let tone = '';
  let voiceSelection = '';
  let planPreviewId = '';
  try {
    const body = await request.json() as Record<string, unknown>;
    topic = typeof body.topic === 'string' ? body.topic.trim() : '';
    generationPrompt = typeof body.generationPrompt === 'string' ? body.generationPrompt.trim() : topic;
    audience = typeof body.audience === 'string' ? body.audience.trim() : 'Indian school and early college students';
    tone = typeof body.tone === 'string' ? body.tone.trim() : 'clear, friendly, and engaging';
    voiceSelection = typeof body.voiceId === 'string' ? body.voiceId.trim() : '';
    planPreviewId = typeof body.planPreviewId === 'string' ? body.planPreviewId.trim() : '';
    if (topic.length < 4 || topic.length > 800) {
      return NextResponse.json({ error: 'Enter a topic between 4 and 800 characters.', requestId }, { status: 400 });
    }
    if (generationPrompt.length < 4 || generationPrompt.length > 800) {
      return NextResponse.json({ error: 'Finalize a prompt between 4 and 800 characters.', requestId }, { status: 400 });
    }
    if (!audience || audience.length > 200 || !tone || tone.length > 200) {
      return NextResponse.json({ error: 'Audience and tone must each be between 1 and 200 characters.', requestId }, { status: 400 });
    }
    if (!voiceSelection) return NextResponse.json({ error: 'Choose an Indian voice before generating.', requestId }, { status: 400 });
  } catch {
    return NextResponse.json({ error: 'Enter a valid JSON request.', requestId }, { status: 400 });
  }

  let providerVoiceId: string;
  try {
    providerVoiceId = resolveVoiceId(voiceSelection);
  } catch (error) {
    return NextResponse.json({
      error: error instanceof Error ? error.message : 'Choose a configured voice.',
      requestId,
    }, { status: 422 });
  }

  if (!process.env.GEMINI_API_KEY && !process.env.OPENROUTER_API_KEY) {
    return NextResponse.json({
      error: 'LLM_PROVIDER_NOT_CONFIGURED',
      message: 'Add a Gemini API key or an OpenRouter API key before generating a Reel.',
      requestId,
    }, { status: 503 });
  }

  try {
    await verifyGenerationStorageWritable();
  } catch (error) {
    logApiFailure(requestId, '/api/generate R2 preflight', error);
    return NextResponse.json({
      error: 'MEDIA_STORAGE_NOT_READY',
      message: 'Private media storage is unavailable. Check the R2 bucket and Object Read & Write credentials.',
      requestId,
    }, { status: 503 });
  }

  let records: Awaited<ReturnType<typeof createGenerationRecords>>;
  try {
    records = await createGenerationRecords({
      workspaceId: access.context.workspace.id,
      userId: access.context.user.id,
      idempotencyKey: request.headers.get('idempotency-key') || randomUUID(),
      topic,
      generationPrompt,
      audience,
      tone,
      voiceSelection,
      providerVoiceId,
      modelId: process.env.ELEVENLABS_MODEL_ID || 'eleven_multilingual_v2',
      planPreviewId,
    });
  } catch (error) {
    const code = error instanceof Error ? error.message : '';
    if (code === 'SCRIPT_PREVIEW_REQUIRED' || code === 'SCRIPT_PREVIEW_EXPIRED' || code === 'SCRIPT_PREVIEW_INVALID') {
      const message = code === 'SCRIPT_PREVIEW_REQUIRED'
        ? 'Generate and review a script preview before creating the Reel.'
        : code === 'SCRIPT_PREVIEW_EXPIRED'
          ? 'This script preview expired or no longer matches the finalized prompt. Generate a fresh preview.'
          : 'This script preview is invalid. Generate a fresh preview.';
      return NextResponse.json({ error: code, message, requestId }, { status: 409 });
    }
    logApiFailure(requestId, '/api/generate create job', error);
    return NextResponse.json({ error: 'Could not create the generation job in MongoDB.', requestId }, { status: 503 });
  }

  if (!records.created) {
    if (records.status === 'succeeded') {
      try {
        const existing = await getWorkspaceReel(access.context.workspace.id, records.reelId);
        if (existing) return NextResponse.json({ ...existing, requestId });
      } catch (error) {
        logApiFailure(requestId, '/api/generate load existing Reel', error);
        return NextResponse.json({
          error: 'REEL_UNAVAILABLE',
          message: 'The saved Reel could not be loaded.',
          requestId,
        }, { status: 503 });
      }
    }
    if (records.status === 'queued' || records.status === 'running') {
      try {
        await enqueueGenerationJob({ workspaceId: access.context.workspace.id, reelId: records.reelId, jobId: records.jobId });
      } catch (error) {
        logApiFailure(requestId, '/api/generate dispatch retry', error);
        return NextResponse.json({
          error: 'JOB_DISPATCH_FAILED',
          message: 'The generation is saved but could not be queued. Retry this same request to dispatch it safely.',
          reelId: records.reelId,
          jobId: records.jobId,
          status: records.status,
          requestId,
        }, { status: 503 });
      }
    }
    return NextResponse.json(
      {
        error: 'GENERATION_ALREADY_EXISTS',
        message: 'A request with this idempotency key already exists.',
        reelId: records.reelId,
        jobId: records.jobId,
        status: records.status,
        requestId,
      },
      { status: 409 },
    );
  }

  try {
    await enqueueGenerationJob({ workspaceId: access.context.workspace.id, reelId: records.reelId, jobId: records.jobId });
    return NextResponse.json({ reelId: records.reelId, jobId: records.jobId, status: 'queued', requestId }, { status: 202 });
  } catch (error) {
    logApiFailure(requestId, '/api/generate dispatch', error);
    return NextResponse.json(
      {
        error: 'JOB_DISPATCH_FAILED',
        message: 'The generation is saved but could not be queued. Retry this same request to dispatch it safely.',
        reelId: records.reelId,
        jobId: records.jobId,
        status: 'queued',
        requestId,
      },
      { status: 503 },
    );
  }
}
