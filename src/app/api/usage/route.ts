import { ObjectId } from 'mongodb';
import { NextResponse } from 'next/server';
import { getMongoDb } from '@/lib/mongodb';
import { createRequestId, logApiFailure } from '@/lib/observability';
import { getWorkspaceAccess, workspaceAccessError } from '@/lib/workspace';

export const runtime = 'nodejs';

export async function GET(request: Request) {
  const requestId = createRequestId();
  const access = await getWorkspaceAccess(new Headers(request.headers), requestId, '/api/usage GET');
  if (access.status !== 'ok') return workspaceAccessError(access, requestId);

  const url = new URL(request.url);
  const rawDays = url.searchParams.get('periodDays');
  const periodDays = rawDays === null ? 30 : /^\d+$/.test(rawDays) ? Number(rawDays) : 0;
  if (periodDays < 1 || periodDays > 90) {
    return NextResponse.json({ error: 'VALIDATION_ERROR', message: 'periodDays must be between 1 and 90.', requestId }, { status: 400 });
  }

  try {
    const startDate = new Date(Date.now() - periodDays * 24 * 60 * 60 * 1000);
    const db = await getMongoDb();
    const pipeline = [
      { $match: { workspaceId: new ObjectId(access.context.workspace.id), createdAt: { $gte: startDate }, usageSnapshotted: { $ne: true }, sourceType: { $nin: ['prompt_refinement', 'script_preview'] } } },
      { $group: {
        _id: null,
        generations: { $sum: 1 },
        succeeded: { $sum: { $cond: [{ $eq: ['$status', 'succeeded'] }, 1, 0] } },
        failed: { $sum: { $cond: [{ $eq: ['$status', 'failed'] }, 1, 0] } },
        llmTokens: { $sum: { $ifNull: ['$usage.llmTokens', { $ifNull: ['$usage.geminiTokens', 0] }] } },
        elevenlabsCharacters: { $sum: { $ifNull: ['$usage.elevenlabsCharacters', 0] } },
        estimatedCost: { $sum: { $cond: [{ $eq: ['$mode', 'render_only'] }, 0, { $ifNull: ['$usage.estimatedCost', 0] }] } },
        costTrackedJobs: { $sum: { $cond: [{ $or: [{ $eq: ['$mode', 'render_only'] }, { $eq: ['$usage.costEstimateComplete', true] }] }, 1, 0] } },
        currency: { $max: '$usage.currency' },
      } },
    ];
    const promptPipeline = [
      { $match: { workspaceId: new ObjectId(access.context.workspace.id), createdAt: { $gte: startDate }, sourceType: { $in: ['prompt_refinement', 'script_preview'] } } },
      { $group: {
        _id: null,
        promptRequests: { $sum: { $cond: [{ $eq: ['$sourceType', 'prompt_refinement'] }, 1, 0] } },
        scriptPreviews: { $sum: { $cond: [{ $eq: ['$sourceType', 'script_preview'] }, 1, 0] } },
        llmTokens: { $sum: { $ifNull: ['$usage.llmTokens', { $ifNull: ['$usage.geminiTokens', 0] }] } },
        estimatedCost: { $sum: { $ifNull: ['$usage.estimatedCost', 0] } },
        costTrackedPromptRequests: { $sum: { $cond: [{ $and: [{ $eq: ['$sourceType', 'prompt_refinement'] }, { $eq: ['$usage.costEstimateComplete', true] }] }, 1, 0] } },
        costTrackedScriptPreviews: { $sum: { $cond: [{ $and: [{ $eq: ['$sourceType', 'script_preview'] }, { $eq: ['$usage.costEstimateComplete', true] }] }, 1, 0] } },
        currency: { $max: '$usage.currency' },
      } },
    ];
    const [activeRows, deletedRows, promptRows] = await Promise.all([
      db.collection('generation_jobs').aggregate(pipeline).toArray(),
      db.collection('usage_events').aggregate(pipeline).toArray(),
      db.collection('usage_events').aggregate(promptPipeline).toArray(),
    ]);
    const active = activeRows[0] || {};
    const deleted = deletedRows[0] || {};
    const prompts = promptRows[0] || {};
    const summary = {
      generations: (active.generations || 0) + (deleted.generations || 0),
      promptRequests: prompts.promptRequests || 0,
      scriptPreviews: prompts.scriptPreviews || 0,
      succeeded: (active.succeeded || 0) + (deleted.succeeded || 0),
      failed: (active.failed || 0) + (deleted.failed || 0),
      llmTokens: (active.llmTokens || 0) + (deleted.llmTokens || 0) + (prompts.llmTokens || 0),
      elevenlabsCharacters: (active.elevenlabsCharacters || 0) + (deleted.elevenlabsCharacters || 0),
      estimatedCost: (active.estimatedCost || 0) + (deleted.estimatedCost || 0) + (prompts.estimatedCost || 0),
      costTrackedJobs: (active.costTrackedJobs || 0) + (deleted.costTrackedJobs || 0),
      costTrackedPromptRequests: prompts.costTrackedPromptRequests || 0,
      costTrackedScriptPreviews: prompts.costTrackedScriptPreviews || 0,
      currency: active.currency || deleted.currency || prompts.currency || null,
    };
    const totalProviderCalls = summary.generations + summary.promptRequests + summary.scriptPreviews;
    const trackedProviderCalls = summary.costTrackedJobs + summary.costTrackedPromptRequests + summary.costTrackedScriptPreviews;
    const costEstimateStatus = totalProviderCalls === 0
      ? 'empty'
      : trackedProviderCalls === totalProviderCalls
        ? 'complete'
        : trackedProviderCalls > 0
          ? 'partial'
          : 'unavailable';

    return NextResponse.json({
      periodDays,
      generations: summary.generations,
      promptRequests: summary.promptRequests,
      scriptPreviews: summary.scriptPreviews,
      succeeded: summary.succeeded,
      failed: summary.failed,
      llmTokens: summary.llmTokens,
      geminiTokens: summary.llmTokens,
      elevenlabsCharacters: summary.elevenlabsCharacters,
      estimatedCost: costEstimateStatus === 'complete' ? summary.estimatedCost : null,
      costTrackedJobs: summary.costTrackedJobs,
      costTrackedPromptRequests: summary.costTrackedPromptRequests,
      costTrackedScriptPreviews: summary.costTrackedScriptPreviews,
      costEstimateStatus,
      currency: summary.currency,
      requestId,
    }, { headers: { 'cache-control': 'private, no-store' } });
  } catch (error) {
    logApiFailure(requestId, '/api/usage', error);
    return NextResponse.json({ error: 'USAGE_UNAVAILABLE', message: 'Could not load workspace usage.', requestId }, { status: 503 });
  }
}
