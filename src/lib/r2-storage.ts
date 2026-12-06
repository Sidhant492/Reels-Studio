import { randomUUID } from 'node:crypto';
import { createReadStream } from 'node:fs';
import type { S3Client } from '@aws-sdk/client-s3';

export const MEDIA_URL_TTL_SECONDS = 300;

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

  const [{ DeleteObjectCommand, PutObjectCommand }, s3] = await Promise.all([
    import('@aws-sdk/client-s3'),
    getClient(config),
  ]);
  const objectKey = getMediaObjectKey(randomUUID(), 'video');
  const body = Buffer.from('reel-studio-r2-write-check');
  let writeSucceeded = false;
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
  } catch {
    // Keep provider errors private; routes return a stable storage error to clients.
  }

  try {
    await s3.send(new DeleteObjectCommand({ Bucket: config.bucketName, Key: objectKey }));
    cleanupSucceeded = true;
  } catch {
    // A failed cleanup is treated as a failed preflight as well.
  }

  if (!writeSucceeded || !cleanupSucceeded) {
    throw new Error('R2 write access could not be verified. Check the bucket and Object Read & Write credentials.');
  }
}

export function getMediaObjectKey(mediaId: string, kind: 'audio' | 'video') {
  return `generated/${mediaId}.${kind === 'audio' ? 'mp3' : 'mp4'}`;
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
  const [{ DeleteObjectCommand }, s3] = await Promise.all([import('@aws-sdk/client-s3'), getClient(config)]);
  await s3.send(new DeleteObjectCommand({ Bucket: config.bucketName, Key: objectKey }));
}

export async function downloadPrivateMediaObject(objectKey: string, destinationPath: string) {
  const config = getR2Config();
  if (!config || !/^generated\/[0-9a-f-]{36}\.(mp3|mp4)$/i.test(objectKey)) {
    throw new Error('The private R2 media object could not be resolved.');
  }
  const [{ GetObjectCommand }, s3] = await Promise.all([import('@aws-sdk/client-s3'), getClient(config)]);
  const response = await s3.send(new GetObjectCommand({ Bucket: config.bucketName, Key: objectKey }));
  if (!response.Body) throw new Error('The private R2 media object is empty.');
  const { createWriteStream } = await import('node:fs');
  const { pipeline } = await import('node:stream/promises');
  await pipeline(response.Body as NodeJS.ReadableStream, createWriteStream(destinationPath));
}

export async function createPrivateMediaUrl(objectKey: string) {
  const config = getR2Config();
  if (!config || !/^generated\/[0-9a-f-]{36}\.(mp3|mp4)$/i.test(objectKey)) {
    throw new Error('Private R2 storage is not configured for this media asset.');
  }
  const [{ GetObjectCommand }, { getSignedUrl }, s3] = await Promise.all([
    import('@aws-sdk/client-s3'),
    import('@aws-sdk/s3-request-presigner'),
    getClient(config),
  ]);
  const url = await getSignedUrl(
    s3,
    new GetObjectCommand({ Bucket: config.bucketName, Key: objectKey }),
    { expiresIn: MEDIA_URL_TTL_SECONDS },
  );
  return { url, expiresAt: new Date(Date.now() + MEDIA_URL_TTL_SECONDS * 1000).toISOString() };
}
