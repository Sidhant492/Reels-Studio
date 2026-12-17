import { readdir, readFile } from 'node:fs/promises';
import path from 'node:path';
import type { Sandbox as VercelSandbox } from '@vercel/sandbox';

type RenderProps = {
  title: string;
  scenes: unknown[];
  audioSrc: string;
  durationSeconds: number;
};

const REMOTION_VERSION = '4.0.548';
const REMOTION_SANDBOX_IMAGE = 'vercel/sandbox/node:22';
const SANDBOX_ROOT = '/tmp/reel-render';
const SANDBOX_SESSION_MAX_MS = 240_000;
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

export async function renderInVercelSandbox(input: {
  bundleDirectory: string;
  inputProps: RenderProps;
  outputPath: string;
}) {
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
    const packageJson = Buffer.from(JSON.stringify({ private: true, type: 'module' }));
    const renderScript = Buffer.from([
      "import { readFile } from 'node:fs/promises';",
      "import { renderMedia, selectComposition } from '@remotion/renderer';",
      `const input = JSON.parse(await readFile('${SANDBOX_ROOT}/render-input.json', 'utf8'));`,
      `const serveUrl = '${SANDBOX_ROOT}/bundle';`,
      "const composition = await selectComposition({ serveUrl, id: 'EducationalReel', inputProps: input.inputProps });",
      `await renderMedia({ composition, serveUrl, codec: 'h264', outputLocation: '${SANDBOX_ROOT}/render.mp4', inputProps: input.inputProps, audioCodec: 'aac', disableSharedMemoryCapture: true, concurrency: 1, disallowParallelEncoding: true });`,
    ].join('\n'));
    await runChecked(sandbox, 'mkdir', ['-p', SANDBOX_ROOT, `${SANDBOX_ROOT}/bundle`], 'Preparing the render workspace', '/tmp');
    if (!snapshotId) {
      await sandbox.writeFiles([{ path: `${SANDBOX_ROOT}/package.json`, content: packageJson }]);
      await runChecked(sandbox, 'npm', [
        'install', '--no-audit', '--no-fund', '--no-save',
        `@remotion/renderer@${REMOTION_VERSION}`,
        `@remotion/cli@${REMOTION_VERSION}`,
        `@remotion/effects@${REMOTION_VERSION}`,
      ], 'Installing the Remotion renderer');
      await runChecked(sandbox, 'npx', ['remotion', 'browser', 'ensure'], 'Preparing the Remotion browser');

      // Finish package and browser setup before copying private media into this VM.
      await sandbox.updateNetworkPolicy('deny-all');
    }
    const files = await collectBundleFiles(input.bundleDirectory);
    files.push(
      { path: `${SANDBOX_ROOT}/render-input.json`, content: Buffer.from(JSON.stringify({ inputProps: input.inputProps })) },
      { path: `${SANDBOX_ROOT}/render.mjs`, content: renderScript },
    );
    await sandbox.writeFiles(files);
    await runChecked(sandbox, 'node', [`${SANDBOX_ROOT}/render.mjs`], 'Rendering the Reel');

    const rendered = await sandbox.readFileToBuffer({ path: `${SANDBOX_ROOT}/render.mp4` });
    if (!rendered?.byteLength) throw new Error('The render sandbox returned an empty video.');
    const { writeFile } = await import('node:fs/promises');
    await writeFile(input.outputPath, rendered);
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
