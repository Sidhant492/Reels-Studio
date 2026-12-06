import { randomUUID } from 'node:crypto';
import { mkdir, rm, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { bundle } from '@remotion/bundler';
import { renderMedia, selectComposition } from '@remotion/renderer';
import { createReelPlan } from './gemini';
import { synthesizeSpeech } from './elevenlabs';
import { ensurePrivateMediaStorage } from './media-storage';
import {
  completeGeneration,
  createMediaAssetRecords,
  createRevisionFromPlan,
  deleteMediaAssetRecordsForJob,
  failGeneration,
  finishGenerationStep,
  startGenerationStep,
  updateGenerationUsage,
  updateRevisionAlignment,
  type GenerationStep,
} from './reel-repository';
import type { Alignment, ReelPlan, TimedScene } from './types';

type ReelGenerationInput = {
  topic: string;
  audience: string;
  tone: string;
  voiceId: string;
  voiceSelection: string;
  revisionInstructions?: string;
  userId: string;
  workspaceId: string;
  reelId: string;
  jobId: string;
};

function timeAt(alignment: Alignment, characterIndex: number, edge: 'start' | 'end'): number {
  const times = edge === 'start' ? alignment.character_start_times_seconds : alignment.character_end_times_seconds;
  return times[characterIndex] ?? times[times.length - 1] ?? 0;
}

function timedScenes(plan: ReelPlan, alignment: Alignment): TimedScene[] {
  let cursor = 0;
  return plan.scenes.map((scene, index) => {
    const narration = scene.narration.trim();
    const startIndex = plan.script.indexOf(narration, cursor);
    if (startIndex < 0) throw new Error('Could not align a storyboard scene with the generated voiceover.');
    const endIndex = startIndex + narration.length - 1;
    cursor = endIndex + 1;
    return {
      ...scene,
      sceneId: `scene-${index + 1}`,
      startSeconds: Math.max(0, timeAt(alignment, startIndex, 'start')),
      endSeconds: Math.max(0.1, timeAt(alignment, endIndex, 'end')),
    };
  });
}

export async function generateReel(input: ReelGenerationInput) {
  const mediaId = randomUUID();
  let activeStep: GenerationStep | null = null;
  let audioPath = '';
  let videoPath = '';
  let renderPublicDir = '';
  let revisionId = '';

  async function beginStep(step: GenerationStep) {
    activeStep = step;
    await startGenerationStep(input.workspaceId, input.jobId, step);
  }

  async function finishStep(step: GenerationStep) {
    await finishGenerationStep(input.workspaceId, input.jobId, step);
    activeStep = null;
  }

  try {
    const privateDir = await ensurePrivateMediaStorage();
    audioPath = path.join(privateDir, `${mediaId}.mp3`);
    videoPath = path.join(privateDir, `${mediaId}.mp4`);
    renderPublicDir = path.join(privateDir, 'render-input', mediaId);
    const renderAssetsDir = path.join(renderPublicDir, 'generated');
    await mkdir(renderAssetsDir, { recursive: true });
    const renderAudioPath = path.join(renderAssetsDir, mediaId + '.mp3');

    const configuredWordsPerMinute = Number(process.env.ELEVENLABS_ESTIMATED_WORDS_PER_MINUTE || 141);

    await beginStep('planning');
    const plan = await createReelPlan(input.topic, input.audience, input.tone, configuredWordsPerMinute, input.revisionInstructions);
    await finishStep('planning');

    await beginStep('preflight');
    revisionId = await createRevisionFromPlan({
      workspaceId: input.workspaceId,
      reelId: input.reelId,
      jobId: input.jobId,
      createdBy: input.userId,
      plan,
      topic: input.topic,
      audience: input.audience,
      tone: input.tone,
      voiceSelection: input.voiceSelection,
      providerVoiceId: input.voiceId,
      modelId: process.env.ELEVENLABS_MODEL_ID || 'eleven_multilingual_v2',
      revisionInstructions: input.revisionInstructions,
    });
    await finishStep('preflight');

    await beginStep('synthesizing');
    await updateGenerationUsage({
      workspaceId: input.workspaceId,
      jobId: input.jobId,
      elevenlabsCharacters: plan.script.length,
    });
    const speech = await synthesizeSpeech(plan.script, input.voiceId);
    await updateGenerationUsage({
      workspaceId: input.workspaceId,
      jobId: input.jobId,
      elevenlabsRequestId: speech.requestId || null,
    });
    await finishStep('synthesizing');

    await beginStep('aligning');
    const scenes = timedScenes(plan, speech.alignment);
    const durationSeconds = speech.alignment.character_end_times_seconds.at(-1) || 60;
    await updateRevisionAlignment({
      workspaceId: input.workspaceId,
      reelId: input.reelId,
      revisionId,
      scenes,
      actualDurationSeconds: Math.round(durationSeconds * 10) / 10,
    });
    if (durationSeconds < 60 || durationSeconds > 90) {
      throw new Error(`The generated voiceover is ${Math.round(durationSeconds)} seconds. Try a more focused prompt to keep the Reel near 60–90 seconds.`);
    }
    await finishStep('aligning');

    await writeFile(audioPath, speech.audio);
    await writeFile(renderAudioPath, speech.audio);
    const inputProps = {
      title: plan.title,
      scenes,
      audioSrc: 'generated/' + mediaId + '.mp3',
      durationSeconds,
    };

    await beginStep('rendering');
    const serveUrl = await bundle({ entryPoint: path.join(process.cwd(), 'src', 'remotion', 'index.ts'), publicDir: renderPublicDir });
    const composition = await selectComposition({ serveUrl, id: 'EducationalReel', inputProps });
    await renderMedia({
      composition,
      serveUrl,
      codec: 'h264',
      outputLocation: videoPath,
      inputProps,
      audioCodec: 'aac',
    });
    await finishStep('rendering');

    await beginStep('recording_media');
    const assets = await createMediaAssetRecords({
      workspaceId: input.workspaceId,
      reelId: input.reelId,
      revisionId,
      jobId: input.jobId,
      files: [
        {
          mediaId,
          kind: 'audio',
          filePath: audioPath,
          contentType: 'audio/mpeg',
          durationSeconds,
          codec: 'mp3',
        },
        {
          mediaId,
          kind: 'video',
          filePath: videoPath,
          contentType: 'video/mp4',
          durationSeconds,
          width: 1080,
          height: 1920,
          codec: 'h264',
        },
      ],
    });
    await finishStep('recording_media');
    await completeGeneration(input.workspaceId, input.reelId, input.jobId);

    return {
      id: input.reelId,
      jobId: input.jobId,
      revisionId,
      title: plan.title,
      script: plan.script,
      topic: input.topic,
      audience: input.audience,
      tone: input.tone,
      scenes,
      durationSeconds: Math.round(durationSeconds * 10) / 10,
      audioUrl: assets.find((asset) => asset.kind === 'audio')?.url || '',
      videoUrl: assets.find((asset) => asset.kind === 'video')?.url || '',
      createdAt: new Date().toISOString(),
      status: 'needs_review',
    };
  } catch (error) {
    await Promise.all([
      failGeneration({
        workspaceId: input.workspaceId,
        reelId: input.reelId,
        jobId: input.jobId,
        step: activeStep,
        error,
      }).catch(() => undefined),
      deleteMediaAssetRecordsForJob(input.workspaceId, input.jobId).catch(() => undefined),
      audioPath ? rm(audioPath, { force: true }) : Promise.resolve(),
      videoPath ? rm(videoPath, { force: true }) : Promise.resolve(),
    ]);
    throw error;
  } finally {
    if (renderPublicDir) await rm(renderPublicDir, { recursive: true, force: true });
  }
}
