import { createHash } from 'node:crypto';
import { getMongoDb } from './mongodb';
import { logApiFailure } from './observability';

type WorkspaceRateLimitInput = {
  workspaceId: string;
  userId: string;
  action: string;
  limit: number;
  windowMs: number;
};

export type WorkspaceRateLimitResult =
  | { status: 'allowed'; limit: number; remaining: number }
  | { status: 'limited'; limit: number; retryAfterSeconds: number }
  | { status: 'unavailable' };

let indexesPromise: Promise<void> | undefined;

async function ensureRateLimitIndexes() {
  if (!indexesPromise) {
    indexesPromise = getMongoDb().then(async (db) => {
      await db.collection('api_rate_limits').createIndex({ expiresAt: 1 }, { expireAfterSeconds: 0 });
    }).catch((error) => {
      indexesPromise = undefined;
      throw error;
    });
  }
  await indexesPromise;
}

export async function checkWorkspaceRateLimit(input: WorkspaceRateLimitInput, requestId?: string): Promise<WorkspaceRateLimitResult> {
  const now = Date.now();
  const bucket = Math.floor(now / input.windowMs);
  const bucketEnd = (bucket + 1) * input.windowMs;
  const id = createHash('sha256')
    .update(`${input.workspaceId}:${input.userId}:${input.action}:${bucket}`)
    .digest('hex');

  try {
    await ensureRateLimitIndexes();
    const db = await getMongoDb();
    const counters = db.collection<{ _id: string; count?: number; expiresAt: Date }>('api_rate_limits');
    let updated;
    try {
      updated = await counters.findOneAndUpdate(
        { _id: id },
        { $inc: { count: 1 }, $setOnInsert: { expiresAt: new Date(bucketEnd + input.windowMs) } },
        { upsert: true, returnDocument: 'after' },
      );
    } catch (error) {
      // Concurrent first requests can race to upsert the same deterministic bucket.
      if ((error as { code?: number })?.code !== 11000) throw error;
      updated = await counters.findOneAndUpdate(
        { _id: id },
        { $inc: { count: 1 } },
        { returnDocument: 'after' },
      );
    }
    const count = Number(updated?.count || 0);
    if (count > input.limit) {
      return { status: 'limited', limit: input.limit, retryAfterSeconds: Math.max(1, Math.ceil((bucketEnd - now) / 1000)) };
    }
    return { status: 'allowed', limit: input.limit, remaining: Math.max(0, input.limit - count) };
  } catch (error) {
    if (requestId) logApiFailure(requestId, 'workspace-rate-limit', error);
    return { status: 'unavailable' };
  }
}

export function workspaceRateLimitResponse(result: Exclude<WorkspaceRateLimitResult, { status: 'allowed' }>, requestId?: string) {
  if (result.status === 'limited') {
    return Response.json(
      { error: 'RATE_LIMITED', message: 'Too many generation requests. Try again after the current limit window.', ...(requestId ? { requestId } : {}) },
      { status: 429, headers: { 'retry-after': String(result.retryAfterSeconds), 'cache-control': 'no-store' } },
    );
  }
  return Response.json(
    { error: 'RATE_LIMIT_UNAVAILABLE', message: 'Generation is temporarily unavailable while request limits are checked.', ...(requestId ? { requestId } : {}) },
    { status: 503, headers: { 'cache-control': 'no-store' } },
  );
}
