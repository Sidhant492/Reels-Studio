import { randomUUID } from 'node:crypto';
import { copyFile, mkdir, readFile, rename, rm, stat, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { bundle } from '@remotion/bundler';
import { createReelPlan } from './gemini';
import { synthesizeSpeech } from './elevenlabs';
import { getEstimatedWordsPerMinute } from './voice-settings';
import { ensurePrivateMediaStorage, getGenerationArtifactDirectory } from './media-storage';
import {
  deleteGenerationArtifacts,
  downloadGenerationArtifact,
  downloadPrivateMediaObject,
  getMediaObjectKey,
  uploadGenerationArtifact,
  verifyGenerationStorageWritable,
} from './r2-storage';
import { combineChunksInVercelSandbox, renderInVercelSandbox, shouldUseVercelSandbox } from './sandbox-renderer';
import {
  createRenderFrameRanges,
  getRenderChunkArtifactNames,
  RENDER_CHUNK_CONCURRENCY,
  RENDER_CHUNK_FRAMES,
  RENDER_FPS,
} from './render-chunks';
import {
  completeGeneration,
  createMediaAssetRecords,
  createRevisionFromPlan,
  deleteMediaAssetRecordsForJob,
  failGeneration,
  finishGenerationStep,
  refreshGenerationStep,
  startGenerationStep,
  updateGenerationUsage,
  updateRevisionAlignment,
  type GenerationStep,
} from './reel-repository';
import type { Alignment, ReelPlan, TimedScene } from './types';

export type ReelGenerationInput = {
  topic: string;
  generationPrompt?: string;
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
  mode?: 'full' | 'render_only';
  approvedPlan?: ReelPlan;
  renderOnly?: {
    revisionId: string;
    title: string;
    script: string;
    scenes: TimedScene[];
    durationSeconds: number;
    audioAsset: { mediaId: string; provider: string; objectKey: string | null };
  };
};

export type DurableStepRunner = <T>(id: string, operation: () => Promise<T>) => Promise<T>;
type SpeechArtifact = { alignment: Alignment; requestId?: string; audioBase64?: string };

async function renderBundledVideo(input: {
  renderPublicDir: string;
  inputProps: { title: string; scenes: TimedScene[]; audioSrc: string; durationSeconds: number };
  outputPath: string;
}) {
  const useSandbox = shouldUseVercelSandbox();
  const serveUrl = await bundle({
    entryPoint: path.join(process.cwd(), 'src', 'remotion', 'index.ts'),
    publicDir: input.renderPublicDir,
    enableCaching: !useSandbox,
  });
  if (useSandbox) {
    try {
      await renderInVercelSandbox({ bundleDirectory: serveUrl, inputProps: input.inputProps, outputPath: input.outputPath });
    } catch (error) {
      const message = error instanceof Error ? error.message : 'Unknown sandbox error.';
      throw new Error('Vercel Sandbox render failed: ' + message, { cause: error });
    }
    return;
  }
  const { renderMedia, selectComposition } = await import('@remotion/renderer');
  const composition = await selectComposition({ serveUrl, id: 'EducationalReel', inputProps: input.inputProps });
  await renderMedia({
    composition,
    serveUrl,
    codec: 'h264',
    outputLocation: input.outputPath,
    inputProps: input.inputProps,
    audioCodec: 'aac',
  });
}

async function renderBundledVideoChunk(input: {
  renderPublicDir: string;
  inputProps: { title: string; scenes: TimedScene[]; audioSrc: string; durationSeconds: number };
  frameRange: [number, number];
  outputPath: string;
  audioOutputPath: string;
}) {
  const serveUrl = await bundle({
    entryPoint: path.join(process.cwd(), 'src', 'remotion', 'index.ts'),
    publicDir: input.renderPublicDir,
    enableCaching: false,
  });
  try {
    await renderInVercelSandbox({
      bundleDirectory: serveUrl,
      inputProps: input.inputProps,
      outputPath: input.outputPath,
      frameRange: input.frameRange,
      audioOutputPath: input.audioOutputPath,
    });
  } catch (error) {
    const message = error instanceof Error ? error.message : 'Unknown sandbox error.';
    throw new Error('Vercel Sandbox chunk render failed: ' + message, { cause: error });
  } finally {
    await rm(serveUrl, { recursive: true, force: true }).catch(() => undefined);
  }
}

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

async function ensureStagedGenerationArtifact(
  jobId: string,
  name: 'audio.mp3' | 'video.mp4',
  filePath: string,
  fallbackMediaKey?: string,
) {
  const localFile = await stat(filePath).catch(() => null);
  if (localFile?.isFile()) return;
  if (await downloadGenerationArtifact(jobId, name, filePath)) return;
  if (fallbackMediaKey) {
    try {
      await downloadPrivateMediaObject(fallbackMediaKey, filePath);
      return;
    } catch {
      // Try the next durable source or report the artifact as unavailable.
    }
  }
  throw new Error(`The saved generation artifact ${name} is unavailable.`);
}

export async function generateReel(input: ReelGenerationInput, stepRunner?: DurableStepRunner) {
  const mediaId = input.mediaId || randomUUID();
  const runStep: DurableStepRunner = async (id, operation) => {
    const execute = async () => {
      const startedAt = Date.now();
      console.info(JSON.stringify({
        level: 'info',
        event: 'generation_step_started',
        jobId: input.jobId,
        stepId: id,
        timestamp: new Date(startedAt).toISOString(),
      }));
      try {
        const result = await operation();
        console.info(JSON.stringify({
          level: 'info',
          event: 'generation_step_completed',
          jobId: input.jobId,
          stepId: id,
          durationMs: Date.now() - startedAt,
          timestamp: new Date().toISOString(),
        }));
        return result;
      } catch (error) {
        console.error(JSON.stringify({
          level: 'error',
          event: 'generation_step_failed',
          jobId: input.jobId,
          stepId: id,
          durationMs: Date.now() - startedAt,
          errorName: error instanceof Error ? error.name : 'UnknownError',
          timestamp: new Date().toISOString(),
        }));
        throw error;
      }
    };
    return stepRunner ? stepRunner(id, execute) : execute();
  };
  let activeStep: GenerationStep | null = null;
  let audioPath = '';
  let videoPath = '';
  let renderPublicDir = '';
  let revisionId = '';
  let generationArtifactDir = '';
  let audioAssetSaved = false;

  async function beginStep(step: GenerationStep) {
    activeStep = step;
    await startGenerationStep(input.workspaceId, input.jobId, step);
  }

  async function finishStep(step: GenerationStep) {
    await finishGenerationStep(input.workspaceId, input.jobId, step);
    activeStep = null;
  }

  async function renderVideoWithDurableChunks(
    inputProps: { title: string; scenes: TimedScene[]; audioSrc: string; durationSeconds: number },
    stageAudio: (chunkIndex?: number) => Promise<{
      renderPublicDir: string;
      inputProps: { title: string; scenes: TimedScene[]; audioSrc: string; durationSeconds: number };
    }>,
  ) {
    if (!shouldUseVercelSandbox()) {
      await runStep('generation-rendering', async () => {
        await beginStep('rendering');
        const staged = await stageAudio();
        await renderBundledVideo({ ...staged, outputPath: videoPath });
        await uploadGenerationArtifact(input.jobId, 'video.mp4', videoPath);
        await finishStep('rendering');
      });
      return;
    }

    const compositionDurationInFrames = Math.ceil(inputProps.durationSeconds * RENDER_FPS);
    const frameRanges = createRenderFrameRanges(compositionDurationInFrames);
    activeStep = 'rendering';
    await runStep('generation-rendering-chunks-v2-start', () => beginStep('rendering'));

    for (let batchStart = 0; batchStart < frameRanges.length; batchStart += RENDER_CHUNK_CONCURRENCY) {
      const batch = frameRanges.slice(batchStart, batchStart + RENDER_CHUNK_CONCURRENCY);
      const results = await Promise.allSettled(batch.map(([startFrame, endFrame]) => {
        const index = Math.floor(startFrame / RENDER_CHUNK_FRAMES);
        const frameRange: [number, number] = [startFrame, endFrame];
        activeStep = 'rendering';
        return runStep('generation-rendering-chunk-' + String(index).padStart(3, '0'), async () => {
          await refreshGenerationStep(input.workspaceId, input.jobId, 'rendering');
          const staged = await stageAudio(index);
          const names = getRenderChunkArtifactNames(index);
          const chunkVideoPath = path.join(generationArtifactDir, names.video);
          const chunkAudioPath = path.join(generationArtifactDir, names.audio);
          try {
            await renderBundledVideoChunk({
              ...staged,
              frameRange,
              outputPath: chunkVideoPath,
              audioOutputPath: chunkAudioPath,
            });
            await uploadGenerationArtifact(input.jobId, names.video, chunkVideoPath);
            await uploadGenerationArtifact(input.jobId, names.audio, chunkAudioPath);
          } finally {
            await Promise.all([
              rm(chunkVideoPath, { force: true }),
              rm(chunkAudioPath, { force: true }),
            ]);
          }
        });
      }));
      const failure = results.find((result): result is PromiseRejectedResult => result.status === 'rejected');
      if (failure) throw failure.reason;
    }

    activeStep = 'rendering';
    await runStep('generation-rendering-chunks-v2-combine', async () => {
      await refreshGenerationStep(input.workspaceId, input.jobId, 'rendering');
      const videoFiles: string[] = [];
      const audioFiles: string[] = [];
      for (const [index] of frameRanges.entries()) {
        const names = getRenderChunkArtifactNames(index);
        const chunkVideoPath = path.join(generationArtifactDir, names.video);
        const chunkAudioPath = path.join(generationArtifactDir, names.audio);
        const [videoDownloaded, audioDownloaded] = await Promise.all([
          downloadGenerationArtifact(input.jobId, names.video, chunkVideoPath),
          downloadGenerationArtifact(input.jobId, names.audio, chunkAudioPath),
        ]);
        if (!videoDownloaded || !audioDownloaded) {
          throw new Error(`Rendered chunk ${index + 1} is missing from private storage.`);
        }
        videoFiles.push(chunkVideoPath);
        audioFiles.push(chunkAudioPath);
      }

      await combineChunksInVercelSandbox({
        videoFiles,
        audioFiles,
        outputPath: videoPath,
        fps: RENDER_FPS,
        framesPerChunk: RENDER_CHUNK_FRAMES,
        compositionDurationInFrames,
      });
      await uploadGenerationArtifact(input.jobId, 'video.mp4', videoPath);
      await finishStep('rendering');
    });
  }

  try {
    await runStep('generation-storage-preflight', verifyGenerationStorageWritable);
    const privateDir = await ensurePrivateMediaStorage();
    audioPath = path.join(privateDir, `${mediaId}.mp3`);
    videoPath = path.join(privateDir, `${mediaId}.mp4`);
    generationArtifactDir = getGenerationArtifactDirectory(input.jobId);
    await mkdir(generationArtifactDir, { recursive: true });
    renderPublicDir = path.join(privateDir, 'render-input', mediaId);
    const speechArtifactPath = path.join(generationArtifactDir, 'speech.json');

    if (input.mode === 'render_only') {
      const saved = input.renderOnly;
      if (!saved || !saved.revisionId || !saved.audioAsset.mediaId || saved.durationSeconds < 1) {
        throw new Error('The saved scene revision is missing its audio or timing data.');
      }
      revisionId = saved.revisionId;
      const inputProps = {
        title: saved.title,
        scenes: saved.scenes,
        audioSrc: 'generated/' + mediaId + '.mp3',
        durationSeconds: saved.durationSeconds,
      };

      await renderVideoWithDurableChunks(inputProps, async (chunkIndex) => {
        const targetPublicDir = chunkIndex === undefined
          ? renderPublicDir
          : path.join(renderPublicDir, 'chunk-' + String(chunkIndex).padStart(3, '0'));
        const targetAudioPath = path.join(targetPublicDir, 'generated', mediaId + '.mp3');
        const sourceAudioPath = chunkIndex === undefined
          ? audioPath
          : path.join(generationArtifactDir, 'render-source-' + String(chunkIndex).padStart(3, '0') + '.mp3');
        if (saved.audioAsset.provider === 'r2' && saved.audioAsset.objectKey) {
          await downloadPrivateMediaObject(saved.audioAsset.objectKey, sourceAudioPath);
        } else if (saved.audioAsset.provider === 'local') {
          const localSourceAudioPath = path.join(privateDir, saved.audioAsset.mediaId + '.mp3');
          if (path.resolve(localSourceAudioPath) !== path.resolve(sourceAudioPath)) {
            await copyFile(localSourceAudioPath, sourceAudioPath);
          }
        } else {
          throw new Error('The saved narration asset uses an unsupported storage provider.');
        }
        await mkdir(path.dirname(targetAudioPath), { recursive: true });
        await copyFile(sourceAudioPath, targetAudioPath);
        return {
          renderPublicDir: targetPublicDir,
          inputProps: { ...inputProps, audioSrc: 'generated/' + mediaId + '.mp3' },
        };
      });

      const assets = await runStep('generation-recording-media', async () => {
        await beginStep('recording_media');
        await ensureStagedGenerationArtifact(input.jobId, 'video.mp4', videoPath, getMediaObjectKey(mediaId, 'video'));
        const savedAssets = await createMediaAssetRecords({
          workspaceId: input.workspaceId,
          reelId: input.reelId,
          revisionId,
          jobId: input.jobId,
          files: [{
            mediaId,
            kind: 'video',
            filePath: videoPath,
            contentType: 'video/mp4',
            durationSeconds: saved.durationSeconds,
            width: 1080,
            height: 1920,
            codec: 'h264',
          }],
        });
        await finishStep('recording_media');
        await completeGeneration(input.workspaceId, input.reelId, input.jobId);
        await deleteGenerationArtifacts(input.jobId).catch((error) => {
          console.error('Could not clean completed generation artifacts from R2.', {
            jobId: input.jobId,
            errorName: error instanceof Error ? error.name : 'UnknownError',
          });
        });
        return savedAssets;
      });

      return {
        id: input.reelId,
        jobId: input.jobId,
        revisionId,
        title: saved.title,
        script: saved.script,
        topic: input.topic,
        generationPrompt: input.generationPrompt,
        audience: input.audience,
        tone: input.tone,
        scenes: saved.scenes,
        durationSeconds: Math.round(saved.durationSeconds * 10) / 10,
        audioUrl: `/api/media/${saved.audioAsset.mediaId}?kind=audio`,
        videoUrl: assets.find((asset) => asset.kind === 'video')?.url || '',
        createdAt: new Date().toISOString(),
        status: 'needs_review',
      };
    }

    const configuredWordsPerMinute = getEstimatedWordsPerMinute();

    const plan = await runStep('generation-planning', async () => {
      await beginStep('planning');
      const generatedPlan = input.approvedPlan || await createReelPlan(
        input.generationPrompt || input.topic,
        input.audience,
        input.tone,
        configuredWordsPerMinute,
        input.revisionInstructions,
      );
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
        generationPrompt: input.generationPrompt,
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
      if (!storedSpeech) {
        const downloaded = await downloadGenerationArtifact(input.jobId, 'speech.json', speechArtifactPath);
        if (downloaded) storedSpeech = JSON.parse(await readFile(speechArtifactPath, 'utf8')) as SpeechArtifact;
      }

      if (!storedSpeech?.alignment) {
        const localAudio = await stat(audioPath).catch(() => null);
        const remoteAudio = localAudio ? false : await downloadGenerationArtifact(input.jobId, 'audio.mp3', audioPath);
        if (localAudio || remoteAudio) {
          throw new Error('Saved narration alignment is unavailable; refusing to synthesize the voiceover again.');
        }
        await updateGenerationUsage({
          workspaceId: input.workspaceId,
          jobId: input.jobId,
          elevenlabsCharacters: plan.script.length,
        });
        const speech = await synthesizeSpeech(plan.script, input.voiceId);
        await writeFile(audioPath, speech.audio);
        storedSpeech = {
          audioBase64: speech.audio.toString('base64'),
          alignment: speech.alignment,
          requestId: speech.requestId,
        };
      } else if (storedSpeech.audioBase64) {
        await writeFile(audioPath, Buffer.from(storedSpeech.audioBase64, 'base64'));
      } else {
        await ensureStagedGenerationArtifact(input.jobId, 'audio.mp3', audioPath, getMediaObjectKey(mediaId, 'audio'));
        storedSpeech = {
          audioBase64: (await readFile(audioPath)).toString('base64'),
          alignment: storedSpeech.alignment,
          requestId: storedSpeech.requestId,
        };
      }

      const temporaryPath = speechArtifactPath + '.tmp';
      await writeFile(temporaryPath, JSON.stringify(storedSpeech));
      await rename(temporaryPath, speechArtifactPath);
      await uploadGenerationArtifact(input.jobId, 'speech.json', speechArtifactPath);
      await uploadGenerationArtifact(input.jobId, 'audio.mp3', audioPath);
      await updateGenerationUsage({
        workspaceId: input.workspaceId,
        jobId: input.jobId,
        elevenlabsRequestId: storedSpeech.requestId || null,
      });
      await finishStep('synthesizing');
      return {
        requestId: storedSpeech.requestId || null,
        alignment: storedSpeech.alignment,
        artifactJobId: input.jobId,
      };
    });

    const aligned = await runStep('generation-aligning', async () => {
      await beginStep('aligning');
      const scenes = timedScenes(plan, speechMetadata.alignment);
      const durationSeconds = speechMetadata.alignment.character_end_times_seconds.at(-1) || 60;
      await updateRevisionAlignment({
        workspaceId: input.workspaceId,
        reelId: input.reelId,
        revisionId,
        scenes,
        actualDurationSeconds: Math.round(durationSeconds * 10) / 10,
      });
      if (durationSeconds < 30 || durationSeconds > 90) {
        throw new Error(`The generated voiceover is ${Math.round(durationSeconds)} seconds. Reel narration must be between 30 and 90 seconds.`);
      }
      await ensureStagedGenerationArtifact(speechMetadata.artifactJobId, 'audio.mp3', audioPath, getMediaObjectKey(mediaId, 'audio'));
      const savedAudio = await createMediaAssetRecords({
        workspaceId: input.workspaceId,
        reelId: input.reelId,
        revisionId,
        jobId: input.jobId,
        artifactStep: 'aligning',
        files: [{ mediaId, kind: 'audio', filePath: audioPath, contentType: 'audio/mpeg', durationSeconds, codec: 'mp3' }],
      });
      audioAssetSaved = true;
      await finishStep('aligning');
      return { scenes, durationSeconds, audioUrl: savedAudio.find((asset) => asset.kind === 'audio')?.url || '' };
    });
    const { scenes, durationSeconds } = aligned;
    audioAssetSaved = Boolean(aligned.audioUrl);

    const inputProps = {
      title: plan.title,
      scenes,
      audioSrc: 'generated/' + mediaId + '.mp3',
      durationSeconds,
    };

    await renderVideoWithDurableChunks(inputProps, async (chunkIndex) => {
      const targetPublicDir = chunkIndex === undefined
        ? renderPublicDir
        : path.join(renderPublicDir, 'chunk-' + String(chunkIndex).padStart(3, '0'));
      const targetAudioPath = path.join(targetPublicDir, 'generated', mediaId + '.mp3');
      const sourceAudioPath = chunkIndex === undefined
        ? audioPath
        : path.join(generationArtifactDir, 'render-source-' + String(chunkIndex).padStart(3, '0') + '.mp3');
      await ensureStagedGenerationArtifact(speechMetadata.artifactJobId, 'audio.mp3', sourceAudioPath, getMediaObjectKey(mediaId, 'audio'));
      await mkdir(path.dirname(targetAudioPath), { recursive: true });
      await copyFile(sourceAudioPath, targetAudioPath);
      return {
        renderPublicDir: targetPublicDir,
        inputProps: { ...inputProps, audioSrc: 'generated/' + mediaId + '.mp3' },
      };
    });

    const assets = await runStep('generation-recording-media', async () => {
      await beginStep('recording_media');
      await ensureStagedGenerationArtifact(input.jobId, 'video.mp4', videoPath, getMediaObjectKey(mediaId, 'video'));
      const savedAssets = await createMediaAssetRecords({
        workspaceId: input.workspaceId,
        reelId: input.reelId,
        revisionId,
        jobId: input.jobId,
        files: [{
          mediaId,
          kind: 'video',
          filePath: videoPath,
          contentType: 'video/mp4',
          durationSeconds,
          width: 1080,
          height: 1920,
          codec: 'h264',
        }],
      });
      await finishStep('recording_media');
      await completeGeneration(input.workspaceId, input.reelId, input.jobId);
      await deleteGenerationArtifacts(input.jobId).catch((error) => {
        console.error('Could not clean completed generation artifacts from R2.', {
          jobId: input.jobId,
          errorName: error instanceof Error ? error.name : 'UnknownError',
        });
      });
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
      audioUrl: aligned.audioUrl,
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
      deleteMediaAssetRecordsForJob(input.workspaceId, input.jobId, ['video']).catch(() => undefined),
      deleteGenerationArtifacts(input.jobId).catch((cleanupError) => {
        console.error('Could not clean failed generation artifacts from R2.', {
          jobId: input.jobId,
          errorName: cleanupError instanceof Error ? cleanupError.name : 'UnknownError',
        });
      }),
      audioPath && !audioAssetSaved ? rm(audioPath, { force: true }) : Promise.resolve(),
      videoPath ? rm(videoPath, { force: true }) : Promise.resolve(),
    ]);
    throw error;
  } finally {
    if (renderPublicDir) await rm(renderPublicDir, { recursive: true, force: true });
    if (process.env.VERCEL === '1') {
      const stagingFiles = [audioPath, videoPath].filter(Boolean).map((filePath) => rm(filePath, { force: true }));
      if (generationArtifactDir) stagingFiles.push(rm(generationArtifactDir, { recursive: true, force: true }));
      await Promise.all(stagingFiles.map((cleanup) => cleanup.catch(() => undefined)));
    }
  }
}
