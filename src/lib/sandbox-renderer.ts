import { readdir, readFile, writeFile } from 'node:fs/promises';
import path from 'node:path';
import type { Sandbox as VercelSandbox } from '@vercel/sandbox';
import type { RenderFrameRange } from './render-chunks';

type RenderProps = {
  title: string;
  scenes: unknown[];
  audioSrc: string;
  durationSeconds: number;
};

const REMOTION_VERSION = '4.0.548';
const REMOTION_SANDBOX_IMAGE = 'vercel/sandbox/node:22';
const SANDBOX_ROOT = '/tmp/reel-render';
// Keep sandbox work below the route limit so bundling, artifact transfer, and
// the Inngest checkpoint response fit within Vercel's 300s request budget.
const SANDBOX_SESSION_MAX_MS = 150_000;
const SANDBOX_SESSION_MIN_MS = 30_000;

async function collectBundleFiles(directory: string, relativeDirectory = ''): Promise<Array<{ path: string; content: Buffer }>> {
  const entries = await readdir(path.join(directory, relativeDirectory), { withFileTypes: true });
  const files: Array<{ path: string; content: Buffer }> = [];
  for (const entry of entries) {
    const relativePath = path.join(relativeDirectory, entry.name);
    if (entry.isDirectory()) {
      files.push(...await collectBundleFiles(directory, relativePath));
    } else if (entry.isFile()) {
      files.push({ path: `${SANDBOX_ROOT}/bundle/${relativePath.split(path.sep).join('/')}`, content: await readFile(path.join(directory, relativePath)) });
    }
  }
  return files;
}

async function runChecked(sandbox: VercelSandbox, cmd: string, args: string[], label: string, cwd = SANDBOX_ROOT) {
  const result = await sandbox.runCommand({ cmd, args, cwd });
  if (result.exitCode !== 0) {
    const detail = (await result.stderr()).slice(-1200);
    throw new Error(`${label} failed in the render sandbox.${detail ? ` ${detail}` : ''}`);
  }
}

async function createRenderSandbox(needsBrowser: boolean) {
  const configuredTimeout = Number(process.env.REMOTION_SANDBOX_TIMEOUT_MS || SANDBOX_SESSION_MAX_MS);
  const timeout = Number.isFinite(configuredTimeout)
    ? Math.max(SANDBOX_SESSION_MIN_MS, Math.min(configuredTimeout, SANDBOX_SESSION_MAX_MS))
    : SANDBOX_SESSION_MAX_MS;
  const { Sandbox } = await import('@vercel/sandbox');
  const snapshotId = process.env.REMOTION_SANDBOX_SNAPSHOT_ID?.trim();
  const sandbox = snapshotId
    ? await Sandbox.create({
      source: { type: 'snapshot', snapshotId },
      region: 'iad1',
      timeout,
      persistent: false,
      networkPolicy: 'deny-all',
    })
    : await Sandbox.create({
      image: REMOTION_SANDBOX_IMAGE,
      architecture: 'arm64',
      region: 'iad1',
      timeout,
      persistent: false,
      networkPolicy: 'allow-all',
    });

  try {
    if (!snapshotId) {
      const packageJson = Buffer.from(JSON.stringify({ private: true, type: 'module' }));
      await runChecked(sandbox, 'mkdir', ['-p', SANDBOX_ROOT], 'Preparing the render workspace', '/tmp');
      await sandbox.writeFiles([{ path: `${SANDBOX_ROOT}/package.json`, content: packageJson }]);
      const packages = needsBrowser
        ? [`@remotion/renderer@${REMOTION_VERSION}`, `@remotion/cli@${REMOTION_VERSION}`, `@remotion/effects@${REMOTION_VERSION}`]
        : [`@remotion/renderer@${REMOTION_VERSION}`];
      await runChecked(sandbox, 'npm', ['install', '--no-audit', '--no-fund', '--no-save', ...packages], 'Installing the Remotion renderer');
      if (needsBrowser) {
        await runChecked(sandbox, 'npx', ['remotion', 'browser', 'ensure'], 'Preparing the Remotion browser');
      }
      await sandbox.updateNetworkPolicy('deny-all');
    }
    return sandbox;
  } catch (error) {
    await sandbox.stop().catch(() => undefined);
    throw error;
  }
}

export async function renderInVercelSandbox(input: {
  bundleDirectory: string;
  inputProps: RenderProps;
  outputPath: string;
  frameRange?: RenderFrameRange;
  audioOutputPath?: string;
}) {
  if (Boolean(input.frameRange) !== Boolean(input.audioOutputPath)) {
    throw new Error('Chunk rendering requires both a frame range and a separate audio output path.');
  }
  const sandbox = await createRenderSandbox(true);

  try {
    // Render with half the sandbox CPUs and overlap encoding with frame capture to reduce chunk latency.
    const renderScript = Buffer.from([
      "import { readFile } from 'node:fs/promises';",
      "import { renderMedia, selectComposition } from '@remotion/renderer';",
      `const input = JSON.parse(await readFile('${SANDBOX_ROOT}/render-input.json', 'utf8'));`,
      `const serveUrl = '${SANDBOX_ROOT}/bundle';`,
      "const composition = await selectComposition({ serveUrl, id: 'EducationalReel', inputProps: input.inputProps });",
      'const isChunk = Array.isArray(input.frameRange);',
      `await renderMedia({ composition, serveUrl, codec: isChunk ? 'h264-ts' : 'h264', outputLocation: isChunk ? '${SANDBOX_ROOT}/render.ts' : '${SANDBOX_ROOT}/render.mp4', inputProps: input.inputProps, audioCodec: 'aac', disableSharedMemoryCapture: false, concurrency: '50%', disallowParallelEncoding: false, ...(isChunk ? { frameRange: input.frameRange, compositionStart: 0, separateAudioTo: '${SANDBOX_ROOT}/render.aac', forSeamlessAacConcatenation: true, enforceAudioTrack: true, numberOfGifLoops: null } : {}) });`,
    ].join('\n'));
    await runChecked(sandbox, 'mkdir', ['-p', SANDBOX_ROOT, `${SANDBOX_ROOT}/bundle`], 'Preparing the render workspace', '/tmp');
    const files = await collectBundleFiles(input.bundleDirectory);
    files.push(
      { path: `${SANDBOX_ROOT}/render-input.json`, content: Buffer.from(JSON.stringify({ inputProps: input.inputProps, frameRange: input.frameRange })) },
      { path: `${SANDBOX_ROOT}/render.mjs`, content: renderScript },
    );
    await sandbox.writeFiles(files);
    await runChecked(sandbox, 'node', [`${SANDBOX_ROOT}/render.mjs`], 'Rendering the Reel');

    const rendered = await sandbox.readFileToBuffer({ path: input.frameRange ? `${SANDBOX_ROOT}/render.ts` : `${SANDBOX_ROOT}/render.mp4` });
    if (!rendered?.byteLength) throw new Error('The render sandbox returned an empty video.');
    await writeFile(input.outputPath, rendered);
    if (input.audioOutputPath) {
      const renderedAudio = await sandbox.readFileToBuffer({ path: `${SANDBOX_ROOT}/render.aac` });
      if (!renderedAudio?.byteLength) throw new Error('The render sandbox returned an empty audio chunk.');
      await writeFile(input.audioOutputPath, renderedAudio);
    }
  } finally {
    await sandbox.stop().catch(() => undefined);
  }
}

export async function combineChunksInVercelSandbox(input: {
  videoFiles: string[];
  audioFiles: string[];
  outputPath: string;
  fps: number;
  framesPerChunk: number;
  compositionDurationInFrames: number;
}) {
  if (!input.videoFiles.length || input.videoFiles.length !== input.audioFiles.length) {
    throw new Error('The render chunks are incomplete and cannot be combined.');
  }
  const sandbox = await createRenderSandbox(false);
  try {
    await runChecked(sandbox, 'mkdir', ['-p', `${SANDBOX_ROOT}/chunks`], 'Preparing the chunk workspace', '/tmp');
    const videoFiles = input.videoFiles.map((_, index) => `${SANDBOX_ROOT}/chunks/video-${String(index).padStart(3, '0')}.ts`);
    const audioFiles = input.audioFiles.map((_, index) => `${SANDBOX_ROOT}/chunks/audio-${String(index).padStart(3, '0')}.aac`);
    const files = await Promise.all([
      ...input.videoFiles.map(async (filePath, index) => ({ path: videoFiles[index], content: await readFile(filePath) })),
      ...input.audioFiles.map(async (filePath, index) => ({ path: audioFiles[index], content: await readFile(filePath) })),
    ]);
    const combineScript = Buffer.from([
      "import { readFile } from 'node:fs/promises';",
      "import { combineChunks } from '@remotion/renderer';",
      `const input = JSON.parse(await readFile('${SANDBOX_ROOT}/combine-input.json', 'utf8'));`,
      `await combineChunks({ videoFiles: input.videoFiles, audioFiles: input.audioFiles, outputLocation: '${SANDBOX_ROOT}/combined.mp4', codec: 'h264', fps: input.fps, framesPerChunk: input.framesPerChunk, preferLossless: false, compositionDurationInFrames: input.compositionDurationInFrames, audioCodec: 'aac', sampleRate: 48000 });`,
    ].join('\n'));
    files.push(
      { path: `${SANDBOX_ROOT}/combine-input.json`, content: Buffer.from(JSON.stringify({
        videoFiles,
        audioFiles,
        fps: input.fps,
        framesPerChunk: input.framesPerChunk,
        compositionDurationInFrames: input.compositionDurationInFrames,
      })) },
      { path: `${SANDBOX_ROOT}/combine.mjs`, content: combineScript },
    );
    await sandbox.writeFiles(files);
    await runChecked(sandbox, 'node', [`${SANDBOX_ROOT}/combine.mjs`], 'Combining the rendered Reel chunks');
    const combined = await sandbox.readFileToBuffer({ path: `${SANDBOX_ROOT}/combined.mp4` });
    if (!combined?.byteLength) throw new Error('The render sandbox returned an empty combined video.');
    await writeFile(input.outputPath, combined);
  } finally {
    await sandbox.stop().catch(() => undefined);
  }
}

export function shouldUseVercelSandbox() {
  const requested = process.env.REMOTION_RENDERER?.trim().toLowerCase();
  if (requested === 'sandbox') return true;
  if (process.env.VERCEL === '1' || process.env.VERCEL_ENV) return true;
  if (requested === 'local') return false;
  return process.env.NODE_ENV === 'production';
}
