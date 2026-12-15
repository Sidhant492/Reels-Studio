import { NextResponse } from 'next/server';
import { GeminiPromptRefinementError, refineReelPrompt } from '@/lib/gemini';
import { beginLlmUsageEvent, finalizeLlmUsageEvent } from '@/lib/reel-repository';
import { createRequestId, logApiFailure } from '@/lib/observability';
import { checkWorkspaceRateLimit, workspaceRateLimitResponse } from '@/lib/rate-limit';
import { getWorkspaceAccess, hasTrustedRequestOrigin, workspaceAccessError } from '@/lib/workspace';

export const runtime = 'nodejs';

export async function POST(request: Request) {
  const requestId = createRequestId();
  if (!hasTrustedRequestOrigin(request)) {
    return NextResponse.json({ error: 'UNTRUSTED_ORIGIN', message: 'Request origin was not accepted.', requestId }, { status: 403 });
  }

  const access = await getWorkspaceAccess(new Headers(request.headers), requestId, '/api/prompts/refine POST');
  if (access.status !== 'ok') return workspaceAccessError(access, requestId);
  if (access.context.role === 'reviewer') {
    return NextResponse.json({ error: 'ROLE_NOT_ALLOWED', message: 'Reviewers cannot prepare Reel prompts.', requestId }, { status: 403 });
  }

  const rateLimit = await checkWorkspaceRateLimit({
    workspaceId: access.context.workspace.id,
    userId: access.context.user.id,
    action: 'prompt_refinement',
    limit: 15,
    windowMs: 10 * 60 * 1000,
  }, requestId);
  if (rateLimit.status !== 'allowed') return workspaceRateLimitResponse(rateLimit, requestId);

  let body: Record<string, unknown>;
  try {
    body = await request.json() as Record<string, unknown>;
  } catch {
    return NextResponse.json({ error: 'VALIDATION_ERROR', message: 'Enter a valid JSON request.', requestId }, { status: 400 });
  }

  const topic = typeof body.topic === 'string' ? body.topic.trim() : '';
  const audience = typeof body.audience === 'string' ? body.audience.trim() : '';
  const tone = typeof body.tone === 'string' ? body.tone.trim() : '';
  const currentPrompt = typeof body.currentPrompt === 'string' ? body.currentPrompt.trim() : '';
  const instruction = typeof body.instruction === 'string' ? body.instruction.trim() : '';

  if (topic.length < 4 || topic.length > 800
    || audience.length < 1 || audience.length > 200
    || tone.length < 1 || tone.length > 200
    || currentPrompt.length > 800
    || instruction.length > 500
    || (currentPrompt.length > 0 && instruction.length < 2)
    || (currentPrompt.length === 0 && instruction.length > 0)) {
    return NextResponse.json({
      error: 'VALIDATION_ERROR',
      message: 'Check the idea, audience, tone, and prompt feedback, then try again.',
      requestId,
    }, { status: 400 });
  }

  const model = process.env.GEMINI_MODEL || 'gemini-3.5-flash-lite';
  if (!process.env.GEMINI_API_KEY && !process.env.OPENROUTER_API_KEY) {
    return NextResponse.json({
      error: 'PROMPT_REFINEMENT_UNAVAILABLE',
      message: 'No language model provider is configured. Add a Gemini or OpenRouter API key and try again.',
      requestId,
    }, { status: 503 });
  }

  let usageEventId: string;
  try {
    usageEventId = await beginLlmUsageEvent({
      workspaceId: access.context.workspace.id,
      requestId,
      sourceType: 'prompt_refinement',
      model,
    });
  } catch (error) {
    logApiFailure(requestId, '/api/prompts/refine usage reservation', error);
    return NextResponse.json({
      error: 'PROMPT_REFINEMENT_USAGE_UNAVAILABLE',
      message: 'Usage tracking is temporarily unavailable, so no language model was called. Please try again.',
      requestId,
    }, { status: 503 });
  }

  let result: Awaited<ReturnType<typeof refineReelPrompt>>;
  try {
    result = await refineReelPrompt({
      topic,
      audience,
      tone,
      ...(currentPrompt ? { currentPrompt } : {}),
      ...(instruction ? { instruction } : {}),
    });
  } catch (error) {
    try {
      await finalizeLlmUsageEvent({
        workspaceId: access.context.workspace.id,
        eventId: usageEventId,
        status: 'failed',
        ...(error instanceof GeminiPromptRefinementError ? { usage: error.usage } : {}),
      });
    } catch (usageError) {
      logApiFailure(requestId, '/api/prompts/refine usage finalization', usageError);
      return NextResponse.json({
        error: 'PROMPT_REFINEMENT_USAGE_UNAVAILABLE',
        message: 'The prompt could not be prepared and its usage record is still pending. Please try again later.',
        requestId,
      }, { status: 503 });
    }

    logApiFailure(requestId, '/api/prompts/refine language model', error);
    return NextResponse.json({
      error: 'PROMPT_REFINEMENT_UNAVAILABLE',
      message: 'The configured language models could not prepare an updated prompt right now. Your idea and feedback are still here; try again.',
      requestId,
    }, { status: 503 });
  }

  try {
    await finalizeLlmUsageEvent({
      workspaceId: access.context.workspace.id,
      eventId: usageEventId,
      status: 'succeeded',
      usage: result.usage,
    });
  } catch (error) {
    logApiFailure(requestId, '/api/prompts/refine usage finalization', error);
    return NextResponse.json({
      error: 'PROMPT_REFINEMENT_USAGE_UNAVAILABLE',
      message: 'The prompt was prepared, but its usage record is still pending. Please try again later.',
      requestId,
    }, { status: 503 });
  }

  return NextResponse.json({ message: result.message, prompt: result.prompt, requestId }, { headers: { 'cache-control': 'private, no-store' } });
}
