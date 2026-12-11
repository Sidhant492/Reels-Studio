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
      { $match: { workspaceId: new ObjectId(access.context.workspace.id), createdAt: { $gte: startDate }, usageSnapshotted: { $ne: true } } },
      { $group: {
        _id: null,
        generations: { $sum: 1 },
        succeeded: { $sum: { $cond: [{ $eq: ['$status', 'succeeded'] }, 1, 0] } },
        failed: { $sum: { $cond: [{ $eq: ['$status', 'failed'] }, 1, 0] } },
        geminiTokens: { $sum: { $ifNull: ['$usage.geminiTokens', 0] } },
        elevenlabsCharacters: { $sum: { $ifNull: ['$usage.elevenlabsCharacters', 0] } },
        estimatedCost: { $sum: { $cond: [{ $eq: ['$mode', 'render_only'] }, 0, { $ifNull: ['$usage.estimatedCost', 0] }] } },
        costTrackedJobs: { $sum: { $cond: [{ $or: [{ $eq: ['$mode', 'render_only'] }, { $eq: ['$usage.costEstimateComplete', true] }] }, 1, 0] } },
        currency: { $max: '$usage.currency' },
      } },
    ];
    const [activeRows, deletedRows] = await Promise.all([
      db.collection('generation_jobs').aggregate(pipeline).toArray(),
      db.collection('usage_events').aggregate(pipeline).toArray(),
    ]);
    const active = activeRows[0] || {};
    const deleted = deletedRows[0] || {};
    const summary = {
      generations: (active.generations || 0) + (deleted.generations || 0),
      succeeded: (active.succeeded || 0) + (deleted.succeeded || 0),
      failed: (active.failed || 0) + (deleted.failed || 0),
      geminiTokens: (active.geminiTokens || 0) + (deleted.geminiTokens || 0),
      elevenlabsCharacters: (active.elevenlabsCharacters || 0) + (deleted.elevenlabsCharacters || 0),
      estimatedCost: (active.estimatedCost || 0) + (deleted.estimatedCost || 0),
      costTrackedJobs: (active.costTrackedJobs || 0) + (deleted.costTrackedJobs || 0),
      currency: active.currency || deleted.currency || null,
    };
    const costEstimateStatus = summary.generations === 0
      ? 'empty'
      : summary.costTrackedJobs === summary.generations
        ? 'complete'
        : summary.costTrackedJobs > 0
          ? 'partial'
          : 'unavailable';

    return NextResponse.json({
      periodDays,
      generations: summary.generations,
      succeeded: summary.succeeded,
      failed: summary.failed,
      geminiTokens: summary.geminiTokens,
      elevenlabsCharacters: summary.elevenlabsCharacters,
      estimatedCost: costEstimateStatus === 'complete' ? summary.estimatedCost : null,
      costTrackedJobs: summary.costTrackedJobs,
      costEstimateStatus,
      currency: summary.currency,
      requestId,
    }, { headers: { 'cache-control': 'private, no-store' } });
  } catch (error) {
    logApiFailure(requestId, '/api/usage', error);
    return NextResponse.json({ error: 'USAGE_UNAVAILABLE', message: 'Could not load workspace usage.', requestId }, { status: 503 });
  }
}
