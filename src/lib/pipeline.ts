import { randomUUID } from 'node:crypto';
import { mkdir, rename, rm, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { bundle } from '@remotion/bundler';
import { renderMedia, selectComposition } from '@remotion/renderer';
import { createReelPlan } from './gemini';
import { synthesizeSpeech } from './elevenlabs';
import { ensurePrivateMediaStorage } from './media-storage';
import type { Alignment, TimedScene } from './types';

function timeAt(alignment: Alignment, characterIndex: number, edge: 'start' | 'end'): number {
  const times = edge === 'start' ? alignment.character_start_times_seconds : alignment.character_end_times_seconds;
  return times[characterIndex] ?? times[times.length - 1] ?? 0;
}

function timedScenes(plan: Awaited<ReturnType<typeof createReelPlan>>, alignment: Alignment): TimedScene[] {
  let cursor = 0;
  return plan.scenes.map((scene) => {
    const startIndex = plan.script.indexOf(scene.narration.trim(), cursor);
    if (startIndex < 0) throw new Error('Could not align a storyboard scene with the generated voiceover.');
    const endIndex = startIndex + scene.narration.trim().length - 1;
    cursor = endIndex + 1;
    return {
      ...scene,
      startSeconds: Math.max(0, timeAt(alignment, startIndex, 'start')),
      endSeconds: Math.max(0.1, timeAt(alignment, endIndex, 'end')),
    };
  });
}

export async function generateReel(input: { topic: string; audience: string; tone: string; voiceId: string }) {
  const id = randomUUID();
  const renderAudioId = randomUUID();
  const privateDir = await ensurePrivateMediaStorage();
  const publicDir = path.join(process.cwd(), 'public', 'generated');
  await mkdir(publicDir, { recursive: true });

  const audioPath = path.join(privateDir, `${id}.mp3`);
  const videoPath = path.join(privateDir, `${id}.mp4`);
  const renderAudioPath = path.join(publicDir, `${renderAudioId}.mp3`);

  try {
    const configuredWordsPerMinute = Number(process.env.ELEVENLABS_ESTIMATED_WORDS_PER_MINUTE || 141);
    const plan = await createReelPlan(input.topic, input.audience, input.tone, configuredWordsPerMinute);
    const speech = await synthesizeSpeech(plan.script, input.voiceId);
    const scenes = timedScenes(plan, speech.alignment);
    await writeFile(renderAudioPath, speech.audio);

    const durationSeconds = speech.alignment.character_end_times_seconds.at(-1) || 60;
    if (durationSeconds < 60 || durationSeconds > 90) {
      throw new Error(`The generated voiceover is ${Math.round(durationSeconds)} seconds. Try a more focused prompt to keep the Reel near 60–90 seconds.`);
    }

    const inputProps = {
      title: plan.title,
      scenes,
      audioSrc: `generated/${renderAudioId}.mp3`,
      durationSeconds,
    };
    const serveUrl = await bundle({ entryPoint: path.join(process.cwd(), 'src', 'remotion', 'index.ts') });
    const composition = await selectComposition({ serveUrl, id: 'EducationalReel', inputProps });
    await renderMedia({
      composition,
      serveUrl,
      codec: 'h264',
      outputLocation: videoPath,
      inputProps,
      audioCodec: 'aac',
    });

    await rename(renderAudioPath, audioPath);
    return {
      id,
      title: plan.title,
      script: plan.script,
      scenes,
      durationSeconds: Math.round(durationSeconds * 10) / 10,
      audioUrl: `/api/media/${id}?kind=audio`,
      videoUrl: `/api/media/${id}?kind=video`,
    };
  } catch (error) {
    await rm(videoPath, { force: true });
    throw error;
  } finally {
    await rm(renderAudioPath, { force: true });
  }
}
