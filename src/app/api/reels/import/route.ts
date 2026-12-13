import { NextResponse } from 'next/server';
import { ensurePrivateMediaStorage, getPrivateMediaPath } from '@/lib/media-storage';
import { importLegacyReels, type LegacyReelInput } from '@/lib/reel-repository';
import { createRequestId, logApiFailure } from '@/lib/observability';
import { getWorkspaceAccess, hasTrustedRequestOrigin, workspaceAccessError } from '@/lib/workspace';

export const runtime = 'nodejs';

const VISUAL_TYPES = new Set(['process', 'cycle', 'compare', 'concept']);
const UUID_PATTERN = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;

function parseLegacyProject(value: unknown): LegacyReelInput | null {
  if (!value || typeof value !== 'object') return null;
  const project = value as Record<string, unknown>;
  if (typeof project.id !== 'string' || !UUID_PATTERN.test(project.id)) return null;
  if (typeof project.title !== 'string' || project.title.trim().length < 1 || project.title.length > 200) return null;
  if (typeof project.topic !== 'string' || project.topic.trim().length < 1 || project.topic.length > 800) return null;
  if (typeof project.script !== 'string' || project.script.length > 30_000) return null;
  if (typeof project.durationSeconds !== 'number' || !Number.isFinite(project.durationSeconds) || project.durationSeconds < 0 || project.durationSeconds > 600) return null;

  const rawScenes = Array.isArray(project.scenes) ? project.scenes : [];
  if (rawScenes.length > 20) return null;
  const scenes: LegacyReelInput['scenes'] = [];
  for (const rawScene of rawScenes) {
    if (!rawScene || typeof rawScene !== 'object') return null;
    const scene = rawScene as Record<string, unknown>;
    if (typeof scene.heading !== 'string' || scene.heading.length > 300) return null;
    if (typeof scene.narration !== 'string' || scene.narration.length > 3000) return null;
    if (typeof scene.onScreenText !== 'string' || scene.onScreenText.length > 300) return null;
    const labels = Array.isArray(scene.visualLabels)
      ? scene.visualLabels.filter((label): label is string => typeof label === 'string').slice(0, 6)
      : [];
    scenes.push({
      heading: scene.heading,
      narration: scene.narration,
      onScreenText: scene.onScreenText,
      visualType: typeof scene.visualType === 'string' && VISUAL_TYPES.has(scene.visualType) ? scene.visualType : undefined,
      visualLabels: labels,
      startSeconds: typeof scene.startSeconds === 'number' && Number.isFinite(scene.startSeconds) ? scene.startSeconds : 0,
      endSeconds: typeof scene.endSeconds === 'number' && Number.isFinite(scene.endSeconds) ? scene.endSeconds : 0,
    });
  }

  return {
    id: project.id,
    title: project.title.trim(),
    topic: project.topic.trim(),
    audience: typeof project.audience === 'string' && project.audience.length <= 200 ? project.audience : undefined,
    tone: typeof project.tone === 'string' && project.tone.length <= 200 ? project.tone : undefined,
    script: project.script,
    scenes,
    durationSeconds: project.durationSeconds,
    createdAt: typeof project.createdAt === 'string' ? project.createdAt : '',
  };
}

export async function POST(request: Request) {
  const requestId = createRequestId();
  if (!hasTrustedRequestOrigin(request)) {
    return NextResponse.json({ error: 'UNTRUSTED_ORIGIN', message: 'Request origin was not accepted.', requestId }, { status: 403 });
  }

  try {
    const access = await getWorkspaceAccess(new Headers(request.headers), requestId, '/api/reels/import');
    if (access.status !== 'ok') return workspaceAccessError(access, requestId);
    if (access.context.role === 'reviewer') {
      return NextResponse.json({ error: 'ROLE_NOT_ALLOWED', message: 'Reviewers cannot import projects.', requestId }, { status: 403 });
    }

    await ensurePrivateMediaStorage();
    const body = await request.json() as { projects?: unknown };
    if (!Array.isArray(body.projects) || body.projects.length > 50) {
      return NextResponse.json({ error: 'INVALID_IMPORT', message: 'Import up to 50 existing Reels at a time.', requestId }, { status: 400 });
    }
    const projects: LegacyReelInput[] = [];
    for (const item of body.projects) {
      const project = parseLegacyProject(item);
      if (!project || !getPrivateMediaPath(project.id, 'video')) {
        return NextResponse.json({ error: 'INVALID_IMPORT', message: 'An existing Reel could not be imported because its data was invalid.', requestId }, { status: 400 });
      }
      projects.push(project);
    }

    const result = await importLegacyReels({
      workspaceId: access.context.workspace.id,
      userId: access.context.user.id,
      projects,
    });
    return NextResponse.json({ ...result, requestId });
  } catch (error) {
    logApiFailure(requestId, '/api/reels/import', error);
    return NextResponse.json({
      error: 'IMPORT_FAILED',
      message: 'Could not import existing browser Reels into MongoDB.',
      requestId,
    }, { status: 503 });
  }
}
