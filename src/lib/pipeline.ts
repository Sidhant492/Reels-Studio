import { randomUUID } from 'node:crypto';
import { mkdir, readFile, rename, rm, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { bundle } from '@remotion/bundler';
import { renderMedia, selectComposition } from '@remotion/renderer';
import { createReelPlan } from './gemini';
import { synthesizeSpeech } from './elevenlabs';
import { ensurePrivateMediaStorage, getGenerationArtifactDirectory } from './media-storage';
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

export type ReelGenerationInput = {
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
  mediaId?: string;
};

export type DurableStepRunner = <T>(id: string, operation: () => Promise<T>) => Promise<T>;
type SpeechArtifact = { audioBase64: string; alignment: Alignment; requestId?: string };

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

export async function generateReel(input: ReelGenerationInput, stepRunner?: DurableStepRunner) {
  const mediaId = input.mediaId || randomUUID();
  const runStep: DurableStepRunner = stepRunner || ((_id, operation) => operation());
  let activeStep: GenerationStep | null = null;
  let audioPath = '';
  let videoPath = '';
  let renderPublicDir = '';
  let revisionId = '';
  let generationArtifactDir = '';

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
    generationArtifactDir = getGenerationArtifactDirectory(input.jobId);
    await mkdir(generationArtifactDir, { recursive: true });
    renderPublicDir = path.join(privateDir, 'render-input', mediaId);
    const renderAssetsDir = path.join(renderPublicDir, 'generated');
    await mkdir(renderAssetsDir, { recursive: true });
    const renderAudioPath = path.join(renderAssetsDir, mediaId + '.mp3');
    const speechArtifactPath = path.join(generationArtifactDir, 'speech.json');

    const configuredWordsPerMinute = Number(process.env.ELEVENLABS_ESTIMATED_WORDS_PER_MINUTE || 141);

    const plan = await runStep('generation-planning', async () => {
      await beginStep('planning');
      const generatedPlan = await createReelPlan(input.topic, input.audience, input.tone, configuredWordsPerMinute, input.revisionInstructions);
      await finishStep('planning');
      return generatedPlan;
    });

    revisionId = await runStep('generation-preflight', async () => {
      await beginStep('preflight');
      const savedRevisionId = await createRevisionFromPlan({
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
      return savedRevisionId;
    });

    const speechMetadata = await runStep('generation-synthesizing', async () => {
      await beginStep('synthesizing');
      let storedSpeech: SpeechArtifact | null;
      try {
        storedSpeech = JSON.parse(await readFile(speechArtifactPath, 'utf8')) as SpeechArtifact;
      } catch {
        storedSpeech = null;
      }

      if (!storedSpeech?.audioBase64 || !storedSpeech.alignment) {
        await updateGenerationUsage({
          workspaceId: input.workspaceId,
          jobId: input.jobId,
          elevenlabsCharacters: plan.script.length,
        });
        const speech = await synthesizeSpeech(plan.script, input.voiceId);
        storedSpeech = {
          audioBase64: speech.audio.toString('base64'),
          alignment: speech.alignment,
          requestId: speech.requestId,
        };
        const temporaryPath = speechArtifactPath + '.tmp';
        await writeFile(temporaryPath, JSON.stringify(storedSpeech));
        await rename(temporaryPath, speechArtifactPath);
      }
      await updateGenerationUsage({
        workspaceId: input.workspaceId,
        jobId: input.jobId,
        elevenlabsRequestId: storedSpeech.requestId || null,
      });
      await finishStep('synthesizing');
      return { requestId: storedSpeech.requestId || null };
    });
    const storedSpeech = JSON.parse(await readFile(speechArtifactPath, 'utf8')) as { audioBase64: string; alignment: Alignment; requestId?: string };
    if (!storedSpeech.audioBase64 || !storedSpeech.alignment) throw new Error('Saved narration artifacts are unavailable.');
    const speech = {
      audio: Buffer.from(storedSpeech.audioBase64, 'base64'),
      alignment: storedSpeech.alignment,
      requestId: speechMetadata.requestId || storedSpeech.requestId,
    };

    const aligned = await runStep('generation-aligning', async () => {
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
      return { scenes, durationSeconds };
    });
    const { scenes, durationSeconds } = aligned;

    await writeFile(audioPath, speech.audio);
    await writeFile(renderAudioPath, speech.audio);
    const inputProps = {
      title: plan.title,
      scenes,
      audioSrc: 'generated/' + mediaId + '.mp3',
      durationSeconds,
    };

    await runStep('generation-rendering', async () => {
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
    });

    const assets = await runStep('generation-recording-media', async () => {
      await beginStep('recording_media');
      const savedAssets = await createMediaAssetRecords({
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
      return savedAssets;
    });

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
        expectedStatuses: ['queued', 'running'],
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
