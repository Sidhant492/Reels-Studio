import { randomUUID } from 'node:crypto';
import { getWorkspaceMediaAssetById } from '@/lib/reel-repository';
import { createPrivateMediaUrl, MEDIA_URL_TTL_SECONDS } from '@/lib/r2-storage';
import { v1Error, v1Json, v1WorkspaceAccessError } from '@/lib/api-v1';
import { getWorkspaceAccess } from '@/lib/workspace';

export const runtime = 'nodejs';

type RouteContext = { params: Promise<{ reelId: string; assetId: string }> };

export async function GET(request: Request, context: RouteContext) {
  const requestId = randomUUID();
  const access = await getWorkspaceAccess(new Headers(request.headers), requestId, '/api/v1/reels/:reelId/assets/:assetId/url GET');
  if (access.status !== 'ok') return v1WorkspaceAccessError(access, requestId);
  const { reelId, assetId } = await context.params;

  try {
    const asset = await getWorkspaceMediaAssetById(access.context.workspace.id, reelId, assetId);
    if (!asset) return v1Error(requestId, 'ASSET_NOT_FOUND', 'Media asset not found in this Reel.', 404);

    if (asset.storage?.provider === 'r2' && typeof asset.storage.objectKey === 'string') {
      const signed = await createPrivateMediaUrl(asset.storage.objectKey);
      return v1Json({
        assetId: String(asset._id),
        url: signed.url,
        expiresAt: signed.expiresAt,
        expiresInSeconds: MEDIA_URL_TTL_SECONDS,
      }, 200, { 'referrer-policy': 'no-referrer' });
    }

    return v1Json({
      assetId: String(asset._id),
      url: `/api/media/${asset.mediaId}?kind=${asset.kind}`,
      expiresAt: null,
      accessMode: 'authenticated',
    });
  } catch {
    return v1Error(requestId, 'MEDIA_URL_UNAVAILABLE', 'Could not create a private media URL.', 503);
  }
}
