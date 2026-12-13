import { mkdir, readdir, rename, stat, unlink } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';

const UUID_PATTERN = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
const OBJECT_ID_PATTERN = /^[0-9a-f]{24}$/i;
let storageReady: Promise<string> | undefined;

function isVercelRuntime() {
  return process.env.VERCEL === '1';
}

function getRuntimeDataDirectory() {
  return isVercelRuntime()
    ? path.join(tmpdir(), 'reelstudio')
    : path.join(process.cwd(), '.data');
}

export function getPrivateMediaDirectory() {
  return path.join(getRuntimeDataDirectory(), 'generated');
}

export function getPrivateMediaPath(id: string, kind: 'audio' | 'video') {
  if (!UUID_PATTERN.test(id)) return null;
  return path.join(getPrivateMediaDirectory(), `${id}.${kind === 'audio' ? 'mp3' : 'mp4'}`);
}

export function getGenerationArtifactDirectory(jobId: string) {
  if (!OBJECT_ID_PATTERN.test(jobId)) throw new Error('Invalid generation job identifier.');
  return path.join(getRuntimeDataDirectory(), 'generation-artifacts', jobId);
}

export async function ensurePrivateMediaStorage() {
  if (!storageReady) {
    storageReady = (async () => {
      const privateDir = getPrivateMediaDirectory();
      await mkdir(privateDir, { recursive: true });
      if (isVercelRuntime()) return privateDir;

      const publicDir = path.join(process.cwd(), 'public', 'generated');
      await mkdir(publicDir, { recursive: true });

      for (const name of await readdir(publicDir)) {
        if (!/^[0-9a-f-]{36}\.(mp3|mp4)$/i.test(name)) continue;
        const source = path.join(publicDir, name);
        const destination = path.join(privateDir, name);
        const existing = await stat(destination).catch(() => null);
        if (existing) {
          await unlink(source);
          continue;
        }
        await rename(source, destination);
      }

      return privateDir;
    })().catch((error) => {
      storageReady = undefined;
      throw error;
    });
  }
  return storageReady;
}
