import { createReadStream } from 'node:fs';
import { stat } from 'node:fs/promises';
import { Readable } from 'node:stream';
import { getPrivateMediaPath, ensurePrivateMediaStorage } from '@/lib/media-storage';
import { createPrivateMediaUrl } from '@/lib/r2-storage';
import { getWorkspaceMediaAsset } from '@/lib/reel-repository';
import { getWorkspaceAccess, workspaceAccessError } from '@/lib/workspace';

export const runtime = 'nodejs';

type RouteContext = { params: Promise<{ id: string }> };

function rangeNotSatisfiable(size: number) {
  return new Response(null, {
    status: 416,
    headers: { 'content-range': `bytes */${size}`, 'cache-control': 'private, no-store' },
  });
}

async function serveMedia(request: Request, context: RouteContext) {
  const access = await getWorkspaceAccess(new Headers(request.headers));
  if (access.status !== 'ok') return workspaceAccessError(access);

  const { id } = await context.params;
  const kindValue = new URL(request.url).searchParams.get('kind');
  if (kindValue !== 'audio' && kindValue !== 'video') return new Response('Not found.', { status: 404 });
  const kind = kindValue;

  try {
    const asset = await getWorkspaceMediaAsset(access.context.workspace.id, id, kind);
    if (!asset) return new Response('Not found.', { status: 404 });
    if (asset.storage?.provider === 'r2' && typeof asset.storage.objectKey === 'string') {
      const signed = await createPrivateMediaUrl(asset.storage.objectKey);
      return new Response(null, {
        status: 307,
        headers: {
          location: signed.url,
          'cache-control': 'private, no-store',
          'referrer-policy': 'no-referrer',
        },
      });
    }
    if (asset.storage?.provider !== 'local') return new Response('Not found.', { status: 404 });
    await ensurePrivateMediaStorage();
    const filePath = getPrivateMediaPath(asset.mediaId, kind);
    if (!filePath) return new Response('Not found.', { status: 404 });
    const file = await stat(filePath);
    let start = 0;
    let end = file.size - 1;
    let status = 200;
    const range = request.headers.get('range');

    if (range) {
      const match = /^bytes=(\d*)-(\d*)$/.exec(range);
      if (!match || (!match[1] && !match[2])) return rangeNotSatisfiable(file.size);
      if (!match[1]) {
        const suffixLength = Number(match[2]);
        if (!Number.isSafeInteger(suffixLength) || suffixLength <= 0) return rangeNotSatisfiable(file.size);
        start = Math.max(0, file.size - suffixLength);
      } else {
        start = Number(match[1]);
        if (match[2]) end = Number(match[2]);
      }
      if (!Number.isSafeInteger(start) || !Number.isSafeInteger(end) || start < 0 || start >= file.size || end < start) {
        return rangeNotSatisfiable(file.size);
      }
      end = Math.min(end, file.size - 1);
      status = 206;
    }

    const stream = createReadStream(filePath, { start, end });
    return new Response(Readable.toWeb(stream) as ReadableStream<Uint8Array>, {
      status,
      headers: {
        'accept-ranges': 'bytes',
        'cache-control': 'private, no-store',
        'content-length': String(end - start + 1),
        'content-type': kind === 'audio' ? 'audio/mpeg' : 'video/mp4',
        ...(status === 206 ? { 'content-range': `bytes ${start}-${end}/${file.size}` } : {}),
        'x-content-type-options': 'nosniff',
      },
    });
  } catch {
    return new Response('Not found.', { status: 404 });
  }
}

export async function GET(request: Request, context: RouteContext) {
  return serveMedia(request, context);
}
