import { NextResponse } from 'next/server';
import { createReelPlan, GeminiPlanGenerationError } from '@/lib/gemini';
import { createManualReelPlan, getEstimatedWordsPerMinute } from '@/lib/manual-plan';
import { beginLlmUsageEvent, createWorkspacePlanPreview, finalizeLlmUsageEvent, updateWorkspacePlanPreviewScenes } from '@/lib/reel-repository';
import { createRequestId, logApiFailure } from '@/lib/observability';
import { checkWorkspaceRateLimit, workspaceRateLimitResponse } from '@/lib/rate-limit';
import { getWorkspaceAccess, hasTrustedRequestOrigin, workspaceAccessError } from '@/lib/workspace';
import type { VisualType } from '@/lib/types';

export const runtime = 'nodejs';

type PreviewSceneEdit = { heading: string; onScreenText: string; visualType: 'process' | 'cycle' | 'compare' | 'concept'; visualLabels: string[] };
const PREVIEW_VISUAL_TYPES = new Set(['process', 'cycle', 'compare', 'concept']);

export async function PATCH(request: Request) {
  const requestId = createRequestId();
  if (!hasTrustedRequestOrigin(request)) {
    return NextResponse.json({ error: 'UNTRUSTED_ORIGIN', message: 'Request origin was not accepted.', requestId }, { status: 403 });
  }
  const access = await getWorkspaceAccess(new Headers(request.headers), requestId, '/api/generate/preview PATCH');
  if (access.status !== 'ok') return workspaceAccessError(access, requestId);
  if (access.context.role === 'reviewer') {
    return NextResponse.json({ error: 'ROLE_NOT_ALLOWED', message: 'Reviewers cannot edit Reel scene previews.', requestId }, { status: 403 });
  }

  const rateLimit = await checkWorkspaceRateLimit({
    workspaceId: access.context.workspace.id,
    userId: access.context.user.id,
    action: 'scene_preview_edit',
    limit: 30,
    windowMs: 10 * 60 * 1000,
  }, requestId);
  if (rateLimit.status !== 'allowed') return workspaceRateLimitResponse(rateLimit, requestId);

  let body: Record<string, unknown>;
  try {
    const rawBody = await request.text();
    if (new TextEncoder().encode(rawBody).byteLength > 16_384) throw new Error('Request is too large.');
    const parsed: unknown = JSON.parse(rawBody);
    if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) throw new Error('Request body must be an object.');
    body = parsed as Record<string, unknown>;
  } catch {
    return NextResponse.json({ error: 'VALIDATION_ERROR', message: 'Enter a valid JSON request under 16 KB.', requestId }, { status: 400 });
  }
  if (Object.keys(body).some((key) => !['previewId', 'scenes'].includes(key))
    || typeof body.previewId !== 'string' || !/^[0-9a-f]{24}$/i.test(body.previewId)
    || !Array.isArray(body.scenes) || body.scenes.length < 3 || body.scenes.length > 8) {
    return NextResponse.json({ error: 'VALIDATION_ERROR', message: 'Provide a valid manual preview ID and 3–8 scene edits.', requestId }, { status: 422 });
  }

  const scenes: PreviewSceneEdit[] = [];
  for (const scene of body.scenes) {
    if (!scene || typeof scene !== 'object' || Array.isArray(scene)) {
      return NextResponse.json({ error: 'VALIDATION_ERROR', message: 'Each scene edit must be an object.', requestId }, { status: 422 });
    }
    const value = scene as Record<string, unknown>;
    if (Object.keys(value).some((key) => !['heading', 'onScreenText', 'visualType', 'visualLabels'].includes(key))) {
      return NextResponse.json({ error: 'VALIDATION_ERROR', message: 'Scene edits can change only the heading, on-screen text, visual layout, and labels.', requestId }, { status: 422 });
    }
    const heading = typeof value.heading === 'string' ? value.heading.trim() : '';
    const onScreenText = typeof value.onScreenText === 'string' ? value.onScreenText.trim() : '';
    const visualType = typeof value.visualType === 'string' ? value.visualType : '';
    const visualLabels = Array.isArray(value.visualLabels) && value.visualLabels.every((label) => typeof label === 'string')
      ? value.visualLabels.map((label) => label.trim())
      : [];
    if (heading.length < 1 || heading.length > 100 || onScreenText.length < 1 || onScreenText.length > 160
      || !PREVIEW_VISUAL_TYPES.has(visualType) || visualLabels.length < 2 || visualLabels.length > 4
      || (visualType === 'compare' && visualLabels.length !== 2)
      || visualLabels.some((label) => label.length < 1 || label.length > 60)) {
      return NextResponse.json({ error: 'VALIDATION_ERROR', message: 'Use a 1–100 character heading, 1–160 character on-screen text, a supported layout, and 2–4 labels of 1–60 characters. Comparison scenes require exactly 2 labels.', requestId }, { status: 422 });
    }
    scenes.push({ heading, onScreenText, visualType: visualType as PreviewSceneEdit['visualType'], visualLabels });
  }

  try {
    const result = await updateWorkspacePlanPreviewScenes({
      workspaceId: access.context.workspace.id,
      userId: access.context.user.id,
      previewId: body.previewId,
      scenes,
    });
    if (result.kind === 'not_found') {
      return NextResponse.json({ error: 'SCRIPT_PREVIEW_EXPIRED', message: 'This manual preview expired. Prepare a fresh preview before generating.', requestId }, { status: 404 });
    }
    if (result.kind === 'invalid_preview') {
      return NextResponse.json({ error: 'SCRIPT_PREVIEW_INVALID', message: 'This preview cannot accept scene edits. Prepare a fresh preview.', requestId }, { status: 409 });
    }
    return NextResponse.json({ saved: true, requestId }, { headers: { 'cache-control': 'private, no-store' } });
  } catch (error) {
    logApiFailure(requestId, '/api/generate/preview PATCH', error);
    return NextResponse.json({ error: 'SCENE_PREVIEW_SAVE_FAILED', message: 'Could not save scene edits. Your changes remain on this screen. Try again.', requestId }, { status: 503 });
  }
}

export async function POST(request: Request) {
  const requestId = createRequestId();
  if (!hasTrustedRequestOrigin(request)) {
    return NextResponse.json({ error: 'UNTRUSTED_ORIGIN', message: 'Request origin was not accepted.', requestId }, { status: 403 });
  }

  const access = await getWorkspaceAccess(new Headers(request.headers), requestId, '/api/generate/preview POST');
  if (access.status !== 'ok') return workspaceAccessError(access, requestId);
  if (access.context.role === 'reviewer') {
    return NextResponse.json({ error: 'ROLE_NOT_ALLOWED', message: 'Reviewers cannot prepare Reel scripts.', requestId }, { status: 403 });
  }

  const rateLimit = await checkWorkspaceRateLimit({
    workspaceId: access.context.workspace.id,
    userId: access.context.user.id,
    action: 'script_preview',
    limit: 5,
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
  const mode = body.mode === 'manual' ? 'manual' : 'ai';
  const generationPrompt = typeof body.generationPrompt === 'string' ? body.generationPrompt.trim() : topic;
  const audience = typeof body.audience === 'string' ? body.audience.trim() : '';
  const tone = typeof body.tone === 'string' ? body.tone.trim() : '';
  const script = typeof body.script === 'string' ? body.script : '';
  const visualType = typeof body.visualType === 'string' ? body.visualType : 'concept';
  if (topic.length < 4 || topic.length > 800
    || generationPrompt.length < 4 || generationPrompt.length > 800
    || audience.length < 1 || audience.length > 200
    || tone.length < 1 || tone.length > 200
    || (mode === 'manual' && (script.trim().length < 40 || script.length > 10_000
      || !['process', 'cycle', 'compare', 'concept'].includes(visualType)))) {
    return NextResponse.json({
      error: 'VALIDATION_ERROR',
      message: mode === 'manual'
        ? 'Check the topic, narration length, visual layout, audience, and tone, then try again.'
        : 'Check the idea, finalized prompt, audience, and tone, then try again.',
      requestId,
    }, { status: 400 });
  }

  if (mode === 'manual') {
    try {
      const plan = createManualReelPlan({
        topic,
        script,
        visualType: visualType as VisualType,
        wordsPerMinute: getEstimatedWordsPerMinute(),
      });
      const saved = await createWorkspacePlanPreview({
        workspaceId: access.context.workspace.id,
        userId: access.context.user.id,
        topic,
        generationPrompt,
        audience,
        tone,
        mode,
        plan,
      });
      return NextResponse.json({
        previewId: saved.previewId,
        expiresAt: saved.expiresAt,
        topic,
        generationPrompt,
        audience,
        tone,
        mode,
        preview: { title: plan.title, script: plan.script, scenes: plan.scenes, preflight: plan.preflight },
        requestId,
      }, { headers: { 'cache-control': 'private, no-store' } });
    } catch (error) {
      if (error instanceof Error && (error.message.startsWith('This narration') || error.message.startsWith('Enter a narration'))) {
        return NextResponse.json({ error: 'MANUAL_SCRIPT_PREFLIGHT_FAILED', message: error.message, requestId }, { status: 422 });
      }
      logApiFailure(requestId, '/api/generate/preview manual script', error);
      return NextResponse.json({
        error: 'SCRIPT_PREVIEW_UNAVAILABLE',
        message: 'Could not save this script preview. Check the workspace database and try again.',
        requestId,
      }, { status: 503 });
    }
  }

  const model = process.env.GEMINI_MODEL || 'gemini-3.5-flash-lite';
  if (!process.env.GEMINI_API_KEY && !process.env.OPENROUTER_API_KEY) {
    return NextResponse.json({
      error: 'SCRIPT_PREVIEW_UNAVAILABLE',
      message: 'No language model provider is configured. Add a Gemini or OpenRouter API key and try again.',
      requestId,
    }, { status: 503 });
  }

  let usageEventId: string;
  try {
    usageEventId = await beginLlmUsageEvent({
      workspaceId: access.context.workspace.id,
      requestId,
      sourceType: 'script_preview',
      model,
    });
  } catch (error) {
    logApiFailure(requestId, '/api/generate/preview usage reservation', error);
    return NextResponse.json({
      error: 'SCRIPT_PREVIEW_USAGE_UNAVAILABLE',
      message: 'Usage tracking is temporarily unavailable, so no language model was called. Please try again.',
      requestId,
    }, { status: 503 });
  }

  let plan: Awaited<ReturnType<typeof createReelPlan>>;
  try {
    const wordsPerMinute = Number(process.env.ELEVENLABS_ESTIMATED_WORDS_PER_MINUTE || 141);
    plan = await createReelPlan(generationPrompt, audience, tone, wordsPerMinute);
  } catch (error) {
    try {
      await finalizeLlmUsageEvent({
        workspaceId: access.context.workspace.id,
        eventId: usageEventId,
        status: 'failed',
        ...(error instanceof GeminiPlanGenerationError ? { usage: error.usage } : {}),
      });
    } catch (usageError) {
      logApiFailure(requestId, '/api/generate/preview usage finalization', usageError);
      return NextResponse.json({
        error: 'SCRIPT_PREVIEW_USAGE_UNAVAILABLE',
        message: 'The script could not be prepared and its usage record is still pending. Please try again later.',
        requestId,
      }, { status: 503 });
    }

    if (error instanceof GeminiPlanGenerationError) {
      logApiFailure(requestId, '/api/generate/preview language model', error);
      return NextResponse.json({
        error: 'SCRIPT_PREVIEW_FAILED',
        message: error.message,
        requestId,
      }, { status: error.providerUnavailable ? 503 : 422 });
    }

    logApiFailure(requestId, '/api/generate/preview POST', error);
    return NextResponse.json({
      error: 'SCRIPT_PREVIEW_UNAVAILABLE',
      message: 'Could not prepare this script preview. Your approved prompt is still here; try again.',
      requestId,
    }, { status: 503 });
  }

  try {
    await finalizeLlmUsageEvent({
      workspaceId: access.context.workspace.id,
      eventId: usageEventId,
      status: 'succeeded',
      ...(plan.usage ? { usage: plan.usage } : {}),
    });
  } catch (error) {
    logApiFailure(requestId, '/api/generate/preview usage finalization', error);
    return NextResponse.json({
      error: 'SCRIPT_PREVIEW_USAGE_UNAVAILABLE',
      message: 'The script was prepared, but its usage record is still pending. Please try again later.',
      requestId,
    }, { status: 503 });
  }

  try {
    const saved = await createWorkspacePlanPreview({
      workspaceId: access.context.workspace.id,
      userId: access.context.user.id,
      topic,
      generationPrompt,
      audience,
      tone,
      mode,
      plan,
    });
    return NextResponse.json({
      previewId: saved.previewId,
      expiresAt: saved.expiresAt,
      topic,
      generationPrompt,
      audience,
      tone,
      mode,
      preview: { title: plan.title, script: plan.script, scenes: plan.scenes, preflight: plan.preflight },
      requestId,
    }, { headers: { 'cache-control': 'private, no-store' } });
  } catch (error) {
    logApiFailure(requestId, '/api/generate/preview save', error);
    return NextResponse.json({
      error: 'SCRIPT_PREVIEW_UNAVAILABLE',
      message: 'Could not save this script preview. Your approved prompt is still here; try again.',
      requestId,
    }, { status: 503 });
  }
}
