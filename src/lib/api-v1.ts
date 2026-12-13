import { NextResponse } from 'next/server';
import type { WorkspaceAccessResult } from './workspace';

export type V1DraftInput = {
  topic: string;
  title: string;
  audience: string;
  tone: string;
};

export function v1Json(data: unknown, status = 200, headers: Record<string, string> = {}) {
  return NextResponse.json(data, {
    status,
    headers: { 'cache-control': 'private, no-store', ...headers },
  });
}

export function v1Error(requestId: string, code: string, message: string, status: number, details?: unknown) {
  return v1Json({ error: { code, message, ...(details === undefined ? {} : { details }) }, requestId }, status);
}

export function v1WorkspaceAccessError(result: Exclude<WorkspaceAccessResult, { status: 'ok' }>, requestId: string) {
  if (result.status === 'setup-required') {
    return v1Error(requestId, 'AUTH_SETUP_REQUIRED', 'Authentication setup is incomplete.', 503, {
      missing: result.missing,
      issues: result.issues,
    });
  }
  if (result.status === 'unauthenticated') return v1Error(requestId, 'UNAUTHENTICATED', 'Sign in to continue.', 401);
  if (result.status === 'membership-required') {
    return v1Error(requestId, 'WORKSPACE_ACCESS_REQUIRED', 'This account does not have active workspace access.', 403);
  }
  return v1Error(requestId, 'AUTH_UNAVAILABLE', 'Authentication is temporarily unavailable.', 503);
}

export async function readV1JsonObject(request: Request) {
  const rawLength = request.headers.get('content-length');
  if (rawLength && /^\d+$/.test(rawLength) && Number(rawLength) > 16_384) return null;
  try {
    const raw = await request.text();
    if (raw.length > 16_384) return null;
    const value = JSON.parse(raw);
    if (!value || typeof value !== 'object' || Array.isArray(value)) return null;
    return value as Record<string, unknown>;
  } catch {
    return null;
  }
}

function hasOnlyKeys(body: Record<string, unknown>, allowed: string[]) {
  return Object.keys(body).every((key) => allowed.includes(key));
}

function readText(body: Record<string, unknown>, key: string, current?: string, min = 1, max = 200) {
  if (!(key in body) && current !== undefined) return { value: current, error: '' };
  const raw = body[key];
  if (typeof raw !== 'string') return { value: '', error: `${key} must be text.` };
  const value = raw.trim();
  if (value.length < min || value.length > max) return { value: '', error: `${key} must be between ${min} and ${max} characters.` };
  return { value, error: '' };
}

export function validateCreateDraft(body: Record<string, unknown>): { value?: V1DraftInput; errors: string[] } {
  const errors: string[] = [];
  if (!hasOnlyKeys(body, ['topic', 'title', 'audience', 'tone', 'language', 'targetDurationSeconds', 'aspectRatio'])) {
    errors.push('The request contains unsupported fields.');
  }
  if ('language' in body && body.language !== 'en-IN') errors.push('language must be en-IN for this catalog.');
  if ('aspectRatio' in body && body.aspectRatio !== '9:16') errors.push('Reels must use the 9:16 portrait format.');
  if ('targetDurationSeconds' in body) {
    const duration = body.targetDurationSeconds;
    if (!duration || typeof duration !== 'object' || Array.isArray(duration)
      || Object.keys(duration).sort().join(',') !== 'max,min'
      || (duration as Record<string, unknown>).min !== 60
      || (duration as Record<string, unknown>).max !== 90) {
      errors.push('The target duration is fixed at 60–90 seconds.');
    }
  }

  const topic = readText(body, 'topic', undefined, 4, 800);
  const audience = readText(body, 'audience', 'Indian school and early college students', 1, 200);
  const tone = readText(body, 'tone', 'clear, friendly, and engaging', 1, 200);
  const title = 'title' in body ? readText(body, 'title', undefined, 1, 120) : null;
  for (const field of [topic, audience, tone, ...(title ? [title] : [])]) if (field.error) errors.push(field.error);
  if (errors.length) return { errors };

  return {
    value: {
      topic: topic.value,
      title: title?.value || topic.value.slice(0, 120),
      audience: audience.value,
      tone: tone.value,
    },
    errors: [],
  };
}

export function validateDraftPatch(body: Record<string, unknown>): { value?: Partial<V1DraftInput>; errors: string[] } {
  const errors: string[] = [];
  const allowed = ['topic', 'title', 'audience', 'tone'];
  if (!hasOnlyKeys(body, allowed)) errors.push('Only title, topic, audience, and tone can be edited.');
  if (!Object.keys(body).some((key) => allowed.includes(key))) errors.push('Provide at least one draft field to update.');
  const value: Partial<V1DraftInput> = {};
  for (const [key, min, max] of [['topic', 4, 800], ['title', 1, 120], ['audience', 1, 200], ['tone', 1, 200]] as const) {
    if (!(key in body)) continue;
    const field = readText(body, key, undefined, min, max);
    if (field.error) errors.push(field.error);
    else value[key] = field.value;
  }
  return errors.length ? { errors } : { value, errors: [] };
}
