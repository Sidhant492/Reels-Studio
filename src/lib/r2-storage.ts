import { randomUUID } from 'node:crypto';
import { createReadStream, createWriteStream } from 'node:fs';
import { stat } from 'node:fs/promises';
import { pipeline } from 'node:stream/promises';
import type { S3Client } from '@aws-sdk/client-s3';
import { getRenderChunkArtifactNames, MAX_RENDER_CHUNKS } from './render-chunks';

export const MEDIA_URL_TTL_SECONDS = 300;

export type GenerationArtifactName =
  | 'speech.json'
  | 'audio.mp3'
  | 'video.mp4'
  | `render-video-${string}.ts`
  | `render-audio-${string}.aac`;
const GENERATION_ARTIFACT_CONTENT_TYPES: Record<'speech.json' | 'audio.mp3' | 'video.mp4', string> = {
  'speech.json': 'application/json',
  'audio.mp3': 'audio/mpeg',
  'video.mp4': 'video/mp4',
};

function getGenerationArtifactContentType(name: GenerationArtifactName) {
  if (Object.hasOwn(GENERATION_ARTIFACT_CONTENT_TYPES, name)) {
    return GENERATION_ARTIFACT_CONTENT_TYPES[name as keyof typeof GENERATION_ARTIFACT_CONTENT_TYPES];
  }

  const videoMatch = /^render-video-(\d{3})\.ts$/.exec(name);
  const audioMatch = /^render-audio-(\d{3})\.aac$/.exec(name);
  const match = videoMatch || audioMatch;
  if (!match || Number(match[1]) >= MAX_RENDER_CHUNKS) throw new Error('Invalid generation artifact name.');
  return videoMatch ? 'video/mp2t' : 'audio/aac';
}

type R2Config = {
  accountId: string;
  bucketName: string;
  accessKeyId: string;
  secretAccessKey: string;
};

let client: S3Client | null = null;

function getR2Config(): R2Config | null {
  const values = {
    accountId: process.env.R2_ACCOUNT_ID?.trim() || '',
    bucketName: process.env.R2_BUCKET_NAME?.trim() || '',
    accessKeyId: process.env.R2_ACCESS_KEY_ID?.trim() || '',
    secretAccessKey: process.env.R2_SECRET_ACCESS_KEY?.trim() || '',
  };
  const configured = Object.values(values).filter(Boolean).length;
  if (configured === 0) return null;
  if (configured !== Object.keys(values).length) {
    throw new Error('R2 storage is partially configured. Set R2_ACCOUNT_ID, R2_BUCKET_NAME, R2_ACCESS_KEY_ID, and R2_SECRET_ACCESS_KEY.');
  }
  if (!/^[0-9a-f]{32}$/i.test(values.accountId)) throw new Error('R2_ACCOUNT_ID is invalid.');
  if (!/^[a-z0-9][a-z0-9.-]{1,61}[a-z0-9]$/i.test(values.bucketName)) throw new Error('R2_BUCKET_NAME is invalid.');
  return values;
}

async function getClient(config: R2Config) {
  if (!client) {
    const { S3Client: Client } = await import('@aws-sdk/client-s3');
    client = new Client({
      region: 'auto',
      endpoint: `https://${config.accountId}.r2.cloudflarestorage.com`,
      credentials: { accessKeyId: config.accessKeyId, secretAccessKey: config.secretAccessKey },
    });
  }
  return client;
}

async function deleteObjectWithRetry(config: R2Config, objectKey: string) {
  const [{ DeleteObjectCommand }, s3] = await Promise.all([import('@aws-sdk/client-s3'), getClient(config)]);
  let lastError: unknown;
  for (let attempt = 0; attempt < 3; attempt += 1) {
    try {
      await s3.send(new DeleteObjectCommand({ Bucket: config.bucketName, Key: objectKey }));
      return;
    } catch (error) {
      lastError = error;
      if (attempt < 2) await new Promise<void>((resolve) => setTimeout(resolve, 200 * (attempt + 1)));
    }
  }
  if (lastError instanceof Error) throw lastError;
  throw new Error('R2 object cleanup failed.');
}

function isMissingObjectError(error: unknown) {
  if (!error || typeof error !== 'object') return false;
  const candidate = error as { name?: unknown; Code?: unknown; $metadata?: { httpStatusCode?: number } };
  return candidate.name === 'NoSuchKey' || candidate.name === 'NotFound'
    || candidate.Code === 'NoSuchKey' || candidate.$metadata?.httpStatusCode === 404;
}

export function hasR2StorageConfigured() {
  return getR2Config() !== null;
}

export function assertGenerationStorageAvailable() {
  const config = getR2Config();
  if (!config && (process.env.NODE_ENV === 'production' || process.env.VERCEL === '1')) {
    throw new Error('Private R2 storage is required for hosted generation. Configure the four R2 environment variables.');
  }
}

export async function verifyGenerationStorageWritable() {
  assertGenerationStorageAvailable();
  const config = getR2Config();
  if (!config) return;

  const [{ GetObjectCommand, PutObjectCommand }, s3] = await Promise.all([
    import('@aws-sdk/client-s3'),
    getClient(config),
  ]);
  const objectKey = getMediaObjectKey(randomUUID(), 'video');
  const body = Buffer.from('reel-studio-r2-read-write-check');
  let writeSucceeded = false;
  let readSucceeded = false;
  let cleanupSucceeded = false;

  try {
    await s3.send(new PutObjectCommand({
      Bucket: config.bucketName,
      Key: objectKey,
      Body: body,
      ContentLength: body.byteLength,
      ContentType: 'application/octet-stream',
      CacheControl: 'private, no-store',
    }));
    writeSucceeded = true;

    const response = await s3.send(new GetObjectCommand({ Bucket: config.bucketName, Key: objectKey }));
    const readBack = await response.Body?.transformToByteArray();
    readSucceeded = Boolean(readBack && Buffer.from(readBack).equals(body));
  } catch {
    // Keep provider errors private; routes return a stable storage error to clients.
  }

  if (writeSucceeded) {
    try {
      await deleteObjectWithRetry(config, objectKey);
      cleanupSucceeded = true;
    } catch (error) {
      console.error('R2 read/write preflight probe cleanup failed.', {
        objectKey,
        errorName: error instanceof Error ? error.name : 'UnknownError',
      });
    }
  }

  if (!writeSucceeded || !readSucceeded || !cleanupSucceeded) {
    throw new Error('R2 media access could not be verified. Check the bucket and Object Read & Write credentials.');
  }
}

export function getMediaObjectKey(mediaId: string, kind: 'audio' | 'video') {
  return `generated/${mediaId}.${kind === 'audio' ? 'mp3' : 'mp4'}`;
}

export function getGenerationArtifactObjectKey(jobId: string, name: GenerationArtifactName) {
  if (!/^[0-9a-f]{24}$/i.test(jobId)) throw new Error('Invalid generation job identifier.');
  getGenerationArtifactContentType(name);
  return `generation-artifacts/${jobId}/${name}`;
}

export async function uploadGenerationArtifact(jobId: string, name: GenerationArtifactName, filePath: string) {
  const config = getR2Config();
  if (!config) {
    assertGenerationStorageAvailable();
    return null;
  }

  const objectKey = getGenerationArtifactObjectKey(jobId, name);
  const info = await stat(filePath);
  const [{ PutObjectCommand }, s3] = await Promise.all([import('@aws-sdk/client-s3'), getClient(config)]);
  await s3.send(new PutObjectCommand({
    Bucket: config.bucketName,
    Key: objectKey,
    Body: createReadStream(filePath),
    ContentLength: info.size,
    ContentType: getGenerationArtifactContentType(name),
    CacheControl: 'private, no-store',
  }));
  return objectKey;
}

export async function downloadGenerationArtifact(jobId: string, name: GenerationArtifactName, destinationPath: string) {
  const config = getR2Config();
  if (!config) {
    assertGenerationStorageAvailable();
    return false;
  }

  const objectKey = getGenerationArtifactObjectKey(jobId, name);
  const [{ GetObjectCommand }, s3] = await Promise.all([import('@aws-sdk/client-s3'), getClient(config)]);
  let response;
  try {
    response = await s3.send(new GetObjectCommand({ Bucket: config.bucketName, Key: objectKey }));
  } catch (error) {
    if (isMissingObjectError(error)) return false;
    throw error;
  }
  if (!response.Body) throw new Error('The saved generation artifact is empty.');
  await pipeline(response.Body as NodeJS.ReadableStream, createWriteStream(destinationPath));
  return true;
}

export async function deleteGenerationArtifacts(jobId: string) {
  const config = getR2Config();
  if (!config) {
    assertGenerationStorageAvailable();
    return;
  }

  const names: GenerationArtifactName[] = ['speech.json', 'audio.mp3', 'video.mp4'];
  for (let index = 0; index < MAX_RENDER_CHUNKS; index += 1) {
    const chunkNames = getRenderChunkArtifactNames(index);
    names.push(chunkNames.video, chunkNames.audio);
  }
  const results = await Promise.allSettled(names.map((name) => (
    deleteObjectWithRetry(config, getGenerationArtifactObjectKey(jobId, name))
  )));
  const failed = results.filter((result) => result.status === 'rejected');
  if (failed.length) throw new Error('Some temporary generation artifacts could not be removed from R2.');
}

export async function uploadPrivateMedia(input: {
  filePath: string;
  mediaId: string;
  kind: 'audio' | 'video';
  contentType: string;
  byteSize: number;
}) {
  assertGenerationStorageAvailable();
  const config = getR2Config();
  if (!config) {
    return { provider: 'local' as const, objectKey: getMediaObjectKey(input.mediaId, input.kind) };
  }

  const objectKey = getMediaObjectKey(input.mediaId, input.kind);
  const [{ PutObjectCommand }, s3] = await Promise.all([import('@aws-sdk/client-s3'), getClient(config)]);
  await s3.send(new PutObjectCommand({
    Bucket: config.bucketName,
    Key: objectKey,
    Body: createReadStream(input.filePath),
    ContentLength: input.byteSize,
    ContentType: input.contentType,
    CacheControl: 'private, no-store',
  }));
  return { provider: 'r2' as const, objectKey };
}

export async function removePrivateMediaObject(objectKey: string) {
  const config = getR2Config();
  if (!config || !/^generated\/[0-9a-f-]{36}\.(mp3|mp4)$/i.test(objectKey)) return;
  await deleteObjectWithRetry(config, objectKey);
}

export async function downloadPrivateMediaObject(objectKey: string, destinationPath: string) {
  const config = getR2Config();
  if (!config || !/^generated\/[0-9a-f-]{36}\.(mp3|mp4)$/i.test(objectKey)) {
    throw new Error('The private R2 media object could not be resolved.');
  }
  const [{ GetObjectCommand }, s3] = await Promise.all([import('@aws-sdk/client-s3'), getClient(config)]);
  const response = await s3.send(new GetObjectCommand({ Bucket: config.bucketName, Key: objectKey }));
  if (!response.Body) throw new Error('The private R2 media object is empty.');
  await pipeline(response.Body as NodeJS.ReadableStream, createWriteStream(destinationPath));
}

export async function createPrivateMediaUrl(objectKey: string, expiresInSeconds = MEDIA_URL_TTL_SECONDS) {
  const config = getR2Config();
  if (!config || !/^generated\/[0-9a-f-]{36}\.(mp3|mp4)$/i.test(objectKey)) {
    throw new Error('Private R2 storage is not configured for this media asset.');
  }
  if (!Number.isInteger(expiresInSeconds) || expiresInSeconds < 1 || expiresInSeconds > 7 * 24 * 60 * 60) {
    throw new Error('Private media URL expiry must be between 1 second and 7 days.');
  }
  const [{ GetObjectCommand }, { getSignedUrl }, s3] = await Promise.all([
    import('@aws-sdk/client-s3'),
    import('@aws-sdk/s3-request-presigner'),
    getClient(config),
  ]);
  const url = await getSignedUrl(
    s3,
    new GetObjectCommand({ Bucket: config.bucketName, Key: objectKey }),
    { expiresIn: expiresInSeconds },
  );
  return { url, expiresAt: new Date(Date.now() + expiresInSeconds * 1000).toISOString() };
}
