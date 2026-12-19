import { createCipheriv, createDecipheriv, createHash, createHmac, randomBytes, timingSafeEqual } from 'node:crypto';
import { ObjectId } from 'mongodb';
import { getMongoDb } from './mongodb';
import { createPrivateMediaUrl } from './r2-storage';

const UNIFIED_LOGIN_URL = 'https://www.facebook.com/dialog/oauth';
const META_GRAPH_URL = 'https://graph.facebook.com';
const CONTAINER_URL_TTL_SECONDS = 24 * 60 * 60;

export type InstagramPublicationStatus = 'queued' | 'processing' | 'publishing' | 'published' | 'failed' | 'uncertain';
export type InstagramPublicationSummary = {
  status: InstagramPublicationStatus;
  caption: string;
  instagramMediaId: string | null;
  publishedAt: string | null;
  permalink: string | null;
  errorMessage: string | null;
};

type InstagramOAuthState = { workspaceId: string; userId: string; expiresAt: number; nonce: string };
type InstagramConnectionDocument = Record<string, any>;
type InstagramPublicationDocument = Record<string, any>;

class InstagramAccountMismatchError extends Error {
  constructor() {
    super('The Instagram account connected when this Reel was queued has changed. Reconnect that account before retrying the publish.');
    this.name = 'InstagramAccountMismatchError';
  }
}

let indexesPromise: Promise<void> | undefined;

async function ensureInstagramIndexes() {
  if (!indexesPromise) {
    indexesPromise = (async () => {
      const db = await getMongoDb();
      await Promise.all([
        db.collection('instagram_connections').createIndex({ workspaceId: 1 }, { unique: true }),
        db.collection('instagram_publications').createIndex({ workspaceId: 1, revisionId: 1 }, { unique: true }),
        db.collection('instagram_publications').createIndex({ workspaceId: 1, reelId: 1, createdAt: -1 }),
      ]);
    })().catch((error) => {
      indexesPromise = undefined;
      throw error;
    });
  }
  await indexesPromise;
}

function appConfig() {
  const appId = process.env.INSTAGRAM_APP_ID?.trim() || '';
  const appSecret = process.env.INSTAGRAM_APP_SECRET?.trim() || '';
  const configId = process.env.INSTAGRAM_CONFIG_ID?.trim() || '';
  const configuredRedirect = process.env.INSTAGRAM_REDIRECT_URI?.trim() || '';
  const appUrl = process.env.BETTER_AUTH_URL?.trim() || '';
  const redirectUri = configuredRedirect || (appUrl ? new URL('/api/instagram/callback', appUrl).toString() : '');
  const versionValue = process.env.INSTAGRAM_GRAPH_API_VERSION?.trim() || 'v27.0';
  const apiVersion = /^v\d+\.\d+$/.test(versionValue) ? versionValue : 'v27.0';
  return { appId, appSecret, configId, redirectUri, apiVersion };
}

export function isInstagramAppConfigured() {
  const config = appConfig();
  try {
    return Boolean(config.appId && config.appSecret && config.configId
      && config.redirectUri && new URL(config.redirectUri).protocol === 'https:');
  } catch {
    return false;
  }
}

function stateSigningKey() {
  const secret = process.env.BETTER_AUTH_SECRET?.trim();
  if (!secret) throw new Error('BETTER_AUTH_SECRET is required for Instagram OAuth.');
  return createHash('sha256').update('reel-studio-instagram-oauth-state:v1\0').update(secret).digest();
}

function tokenEncryptionKey() {
  const secret = process.env.INSTAGRAM_TOKEN_ENCRYPTION_KEY?.trim() || process.env.BETTER_AUTH_SECRET?.trim();
  if (!secret) throw new Error('Configure INSTAGRAM_TOKEN_ENCRYPTION_KEY or BETTER_AUTH_SECRET to protect Instagram tokens.');
  return createHash('sha256').update('reel-studio-instagram-token:v1\0').update(secret).digest();
}

function encryptToken(token: string) {
  const iv = randomBytes(12);
  const cipher = createCipheriv('aes-256-gcm', tokenEncryptionKey(), iv);
  const ciphertext = Buffer.concat([cipher.update(token, 'utf8'), cipher.final()]);
  return { encryptedToken: ciphertext.toString('base64'), tokenIv: iv.toString('base64'), tokenTag: cipher.getAuthTag().toString('base64') };
}

function decryptToken(connection: InstagramConnectionDocument) {
  const decipher = createDecipheriv('aes-256-gcm', tokenEncryptionKey(), Buffer.from(String(connection.tokenIv), 'base64'));
  decipher.setAuthTag(Buffer.from(String(connection.tokenTag), 'base64'));
  return Buffer.concat([
    decipher.update(Buffer.from(String(connection.encryptedToken), 'base64')),
    decipher.final(),
  ]).toString('utf8');
}

export function createInstagramOAuthState(input: { workspaceId: string; userId: string }) {
  const payload: InstagramOAuthState = {
    ...input,
    expiresAt: Date.now() + 10 * 60 * 1000,
    nonce: randomBytes(24).toString('base64url'),
  };
  const encoded = Buffer.from(JSON.stringify(payload)).toString('base64url');
  const signature = createHmac('sha256', stateSigningKey()).update(encoded).digest('base64url');
  return `${encoded}.${signature}`;
}

export function verifyInstagramOAuthState(value: string) {
  const [encoded, signature, extra] = value.split('.');
  if (!encoded || !signature || extra) return null;
  try {
    const expected = createHmac('sha256', stateSigningKey()).update(encoded).digest();
    const actual = Buffer.from(signature, 'base64url');
    if (actual.length !== expected.length || !timingSafeEqual(actual, expected)) return null;
    const payload = JSON.parse(Buffer.from(encoded, 'base64url').toString('utf8')) as Partial<InstagramOAuthState>;
    if (typeof payload.workspaceId !== 'string' || !ObjectId.isValid(payload.workspaceId)
      || typeof payload.userId !== 'string' || !payload.userId
      || typeof payload.expiresAt !== 'number' || payload.expiresAt < Date.now()
      || typeof payload.nonce !== 'string') return null;
    return payload as InstagramOAuthState;
  } catch {
    return null;
  }
}

export function createInstagramAuthorizationUrl(state: string) {
  const config = appConfig();
  if (!config.appId || !config.configId || !config.redirectUri) throw new Error('Instagram Unified Login configuration is incomplete.');
  const url = new URL(UNIFIED_LOGIN_URL);
  url.searchParams.set('client_id', config.appId);
  url.searchParams.set('config_id', config.configId);
  url.searchParams.set('redirect_uri', config.redirectUri);
  url.searchParams.set('response_type', 'code');
  url.searchParams.set('state', state);
  url.searchParams.set('display', 'popup');
  url.searchParams.set('prompt', 'login');
  return url;
}

function providerError(payload: unknown, status: number) {
  const data = payload && typeof payload === 'object' ? payload as Record<string, any> : {};
  const detail = data.error && typeof data.error === 'object' ? data.error as Record<string, any> : data;
  const code = Number(detail.code || data.code);
  const subcode = Number(detail.error_subcode || data.error_subcode);
  const providerType = typeof detail.type === 'string' ? detail.type : typeof data.type === 'string' ? data.type : null;
  const traceId = typeof detail.fbtrace_id === 'string' ? detail.fbtrace_id : typeof data.fbtrace_id === 'string' ? data.fbtrace_id : null;
  return Object.assign(new Error(`Instagram API request failed${Number.isFinite(code) && code ? ` (code ${code})` : ` (HTTP ${status})`}.`), {
    providerCode: Number.isFinite(code) ? code : null,
    providerSubcode: Number.isFinite(subcode) ? subcode : null,
    providerType,
    providerTraceId: traceId,
    httpStatus: status,
  });
}

async function withInstagramStage<T>(stage: string, action: () => T | Promise<T>): Promise<T> {
  try {
    return await action();
  } catch (error) {
    if (error && typeof error === 'object') {
      Object.assign(error, { instagramStage: stage });
      throw error;
    }
    throw Object.assign(new Error('Instagram connection failed.'), { instagramStage: stage });
  }
}

async function requestJson(url: URL, init: RequestInit = {}) {
  const response = await fetch(url, { ...init, cache: 'no-store', signal: init.signal || AbortSignal.timeout(30_000) });
  const payload = await response.json().catch(() => null);
  if (!response.ok) throw providerError(payload, response.status);
  return payload as Record<string, any>;
}

function normalizeSystemUserToken(payload: Record<string, any>) {
  const candidate = Array.isArray(payload.data) ? payload.data[0] as Record<string, any> | undefined : payload;
  const accessToken = candidate?.access_token;
  const expiresIn = Number(candidate?.expires_in);
  if (typeof accessToken !== 'string' || !accessToken) {
    throw new Error('Instagram returned an incomplete access token response.');
  }
  return {
    accessToken,
    expiresAt: Number.isFinite(expiresIn) && expiresIn > 0 ? new Date(Date.now() + expiresIn * 1000) : null,
  };
}

async function exchangeAuthorizationCode(code: string) {
  const config = appConfig();
  if (!config.appId || !config.appSecret) throw new Error('Meta app configuration is incomplete.');
  const url = new URL(`/${config.apiVersion}/oauth/access_token`, META_GRAPH_URL);
  url.searchParams.set('client_id', config.appId);
  url.searchParams.set('client_secret', config.appSecret);
  url.searchParams.set('redirect_uri', config.redirectUri);
  url.searchParams.set('code', code);
  return normalizeSystemUserToken(await requestJson(url));
}

async function getUnifiedInstagramAccount(accessToken: string, version: string) {
  const headers = { authorization: `Bearer ${accessToken}` };
  const businessUrl = new URL(`/${version}/me`, META_GRAPH_URL);
  businessUrl.searchParams.set('fields', 'client_business_id');
  const accountsUrl = new URL(`/${version}/me/assigned_instagram_accounts`, META_GRAPH_URL);
  accountsUrl.searchParams.set('fields', 'id,username');
  const [business, accounts] = await Promise.all([
    withInstagramStage('business_lookup', () => requestJson(businessUrl, { headers })),
    withInstagramStage('instagram_account_lookup', () => requestJson(accountsUrl, { headers })),
  ]);
  const instagramAccounts = Array.isArray(accounts.data) ? accounts.data : [];
  if (instagramAccounts.length !== 1) {
    throw Object.assign(new Error(instagramAccounts.length
      ? 'Share exactly one Instagram account with ReelStudio in the Meta login configuration.'
      : 'The Meta login did not share an Instagram professional account with ReelStudio.'), {
      instagramStage: 'account_validation',
      instagramAccountCount: instagramAccounts.length,
    });
  }
  const account = instagramAccounts[0] as Record<string, any>;
  const userId = typeof account.id === 'string' ? account.id : '';
  const businessId = typeof business.client_business_id === 'string' ? business.client_business_id : '';
  if (!userId || !businessId) throw Object.assign(new Error('Meta did not return the connected business and Instagram account IDs.'), {
    instagramStage: 'account_validation',
    businessIdPresent: Boolean(businessId),
  });
  return {
    userId,
    username: typeof account.username === 'string' ? account.username : '',
    accountType: 'Professional',
    businessId,
  };
}

export async function saveInstagramConnection(input: { workspaceId: string; userId: string; code: string }) {
  await withInstagramStage('database_prepare', ensureInstagramIndexes);
  const config = await withInstagramStage('app_configuration', appConfig);
  const token = await withInstagramStage('token_exchange', () => exchangeAuthorizationCode(input.code));
  const profile = await getUnifiedInstagramAccount(token.accessToken, config.apiVersion);
  const encrypted = await withInstagramStage('token_encryption', () => encryptToken(token.accessToken));
  const now = new Date();
  await withInstagramStage('connection_persistence', async () => {
    await (await getMongoDb()).collection('instagram_connections').updateOne(
      { workspaceId: new ObjectId(input.workspaceId) },
      {
        $set: {
          instagramUserId: profile.userId,
          username: profile.username,
          accountType: profile.accountType,
          businessId: profile.businessId,
          configId: config.configId,
          authFlow: 'unified_login',
          ...encrypted,
          tokenIssuedAt: now,
          expiresAt: token.expiresAt,
          connectedBy: input.userId,
          updatedAt: now,
        },
        $setOnInsert: { createdAt: now },
      },
      { upsert: true },
    );
  });
  return { username: profile.username, accountType: profile.accountType, expiresAt: token.expiresAt?.toISOString() || null };
}

export async function getInstagramConnectionStatus(workspaceId: string) {
  await ensureInstagramIndexes();
  const connection = await (await getMongoDb()).collection('instagram_connections').findOne({ workspaceId: new ObjectId(workspaceId) });
  const isUnifiedConnection = connection?.authFlow === 'unified_login'
    && typeof connection.businessId === 'string'
    && typeof connection.configId === 'string';
  if (!connection) return { configured: isInstagramAppConfigured(), connected: false, needsReconnect: false, username: null, accountType: null, expiresAt: null };
  const expiresAt = connection.expiresAt instanceof Date ? connection.expiresAt : connection.expiresAt ? new Date(connection.expiresAt) : null;
  const expired = Boolean(expiresAt && (!Number.isFinite(expiresAt.getTime()) || expiresAt.getTime() <= Date.now()));
  const connected = Boolean(isUnifiedConnection && !expired);
  return {
    configured: isInstagramAppConfigured(),
    connected,
    needsReconnect: !connected,
    username: connected && typeof connection.username === 'string' ? connection.username : null,
    accountType: connected && typeof connection.accountType === 'string' ? connection.accountType : null,
    expiresAt: connected && expiresAt ? expiresAt.toISOString() : null,
  };
}

export async function disconnectInstagram(workspaceId: string) {
  await ensureInstagramIndexes();
  await (await getMongoDb()).collection('instagram_connections').deleteOne({ workspaceId: new ObjectId(workspaceId) });
}

async function getUsableAccessToken(workspaceId: string, expectedInstagramUserId?: string) {
  await ensureInstagramIndexes();
  const db = await getMongoDb();
  const collection = db.collection('instagram_connections');
  const workspaceObjectId = new ObjectId(workspaceId);
  const connection = await collection.findOne({ workspaceId: workspaceObjectId }) as InstagramConnectionDocument | null;
  if (!connection) throw new Error('Instagram account is not connected to this workspace.');
  if (connection.authFlow !== 'unified_login' || !connection.businessId || !connection.configId) {
    throw new Error('Reconnect Instagram using the current Meta Unified Login setup.');
  }
  if (expectedInstagramUserId && String(connection.instagramUserId || '') !== expectedInstagramUserId) throw new InstagramAccountMismatchError();
  if (connection.expiresAt) {
    const expiresAt = connection.expiresAt instanceof Date ? connection.expiresAt : new Date(connection.expiresAt);
    if (!Number.isFinite(expiresAt.getTime()) || expiresAt.getTime() <= Date.now()) throw new Error('Instagram access expired. Reconnect the account in Settings.');
  }
  return decryptToken(connection);
}

function summarizePublication(publication: InstagramPublicationDocument | null): InstagramPublicationSummary | null {
  if (!publication) return null;
  return {
    status: publication.status as InstagramPublicationStatus,
    caption: String(publication.caption || ''),
    instagramMediaId: typeof publication.instagramMediaId === 'string' ? publication.instagramMediaId : null,
    publishedAt: publication.publishedAt instanceof Date ? publication.publishedAt.toISOString() : null,
    permalink: typeof publication.permalink === 'string' ? publication.permalink : null,
    errorMessage: typeof publication.errorMessage === 'string' ? publication.errorMessage : null,
  };
}

export async function getWorkspaceInstagramPublication(workspaceId: string, reelId: string, revisionId: string) {
  if (![workspaceId, reelId, revisionId].every(ObjectId.isValid)) return null;
  await ensureInstagramIndexes();
  const publication = await (await getMongoDb()).collection('instagram_publications').findOne({
    workspaceId: new ObjectId(workspaceId),
    reelId: new ObjectId(reelId),
    revisionId: new ObjectId(revisionId),
  }) as InstagramPublicationDocument | null;
  return summarizePublication(publication);
}

export async function createInstagramPublication(input: { workspaceId: string; reelId: string; revisionId: string; requestedBy: string; caption?: string }) {
  await ensureInstagramIndexes();
  const db = await getMongoDb();
  const workspaceId = new ObjectId(input.workspaceId);
  const reelId = new ObjectId(input.reelId);
  const revisionId = new ObjectId(input.revisionId);
  const connection = await db.collection('instagram_connections').findOne({ workspaceId }) as InstagramConnectionDocument | null;
  const connectedInstagramUserId = typeof connection?.instagramUserId === 'string' ? connection.instagramUserId : '';
  if (!connectedInstagramUserId) return { kind: 'not_connected' as const };
  const reel = await db.collection('reels').findOne({ _id: reelId, workspaceId, currentRevisionId: revisionId, status: 'ready' });
  const revision = reel && await db.collection('reel_revisions').findOne({ _id: revisionId, workspaceId, reelId, 'review.status': 'approved' });
  if (!reel || !revision) return { kind: 'not_approved' as const };
  const video = await db.collection('media_assets').findOne({ workspaceId, reelId, revisionId, kind: 'video', deletedAt: null });
  if (!video || video.storage?.provider !== 'r2' || typeof video.storage?.objectKey !== 'string'
    || video.contentType !== 'video/mp4' || Number(video.byteSize) > 300 * 1024 * 1024
    || Number(video.durationSeconds) < 3 || Number(video.durationSeconds) > 15 * 60
    || !['h264', 'avc'].includes(String(video.codec || '').toLowerCase())) return { kind: 'media_unavailable' as const };
  const now = new Date();
  const caption = typeof input.caption === 'string' && input.caption.trim()
    ? input.caption.trim().slice(0, 2200)
    : String(revision.title || reel.title || reel.topic || 'Educational Reel').slice(0, 2200);
  const collection = db.collection('instagram_publications');
  let publication = await collection.findOne({ workspaceId, revisionId }) as InstagramPublicationDocument | null;
  if (publication && publication.status !== 'failed') return { kind: 'ok' as const, publication: summarizePublication(publication) };

  const revisionCaptionUpdate = await db.collection('reel_revisions').updateOne(
    { _id: revisionId, workspaceId, reelId, 'review.status': 'approved' },
    { $set: { instagramCaption: caption } },
  );
  if (!revisionCaptionUpdate.matchedCount) return { kind: 'not_approved' as const };

  if (publication) {
    const retryInstagramUserId = typeof publication.instagramUserId === 'string' && publication.instagramUserId
      ? publication.instagramUserId
      : publication.publishAttemptedAt || publication.instagramMediaId
        ? ''
        : connectedInstagramUserId;
    const retryFields: Record<string, unknown> = {
      status: 'queued', caption, requestedBy: input.requestedBy, errorMessage: null, updatedAt: now, containerId: null, publishAttemptedAt: null,
    };
    if (retryInstagramUserId) retryFields.instagramUserId = retryInstagramUserId;
    await collection.updateOne(
      { _id: publication._id, status: 'failed' },
      { $set: retryFields },
    );
    publication = await collection.findOne({ _id: publication._id }) as InstagramPublicationDocument | null;
  } else {
    try {
      const result = await collection.insertOne({
        workspaceId,
        reelId,
        revisionId,
        instagramUserId: connectedInstagramUserId,
        requestedBy: input.requestedBy,
        videoObjectKey: video.storage.objectKey,
        caption,
        status: 'queued',
        createdAt: now,
        updatedAt: now,
        containerId: null,
        instagramMediaId: null,
        permalink: null,
        publishedAt: null,
        publishAttemptedAt: null,
        errorMessage: null,
      });
      publication = await collection.findOne({ _id: result.insertedId }) as InstagramPublicationDocument | null;
    } catch (error) {
      if ((error as { code?: number })?.code !== 11000) throw error;
      publication = await collection.findOne({ workspaceId, revisionId }) as InstagramPublicationDocument | null;
    }
  }
  if (!publication) throw new Error('Instagram publication could not be saved.');
  if (typeof publication.caption === 'string' && publication.caption !== caption) {
    await db.collection('reel_revisions').updateOne(
      { _id: revisionId, workspaceId, reelId, 'review.status': 'approved' },
      { $set: { instagramCaption: publication.caption } },
    );
  }
  return { kind: 'ok' as const, publication: summarizePublication(publication) };
}

async function getInstagramPublicationContext(workspaceId: string, reelId: string, revisionId: string) {
  const db = await getMongoDb();
  const workspaceObjectId = new ObjectId(workspaceId);
  const reelObjectId = new ObjectId(reelId);
  const revisionObjectId = new ObjectId(revisionId);
  const publication = await db.collection('instagram_publications').findOne({ workspaceId: workspaceObjectId, reelId: reelObjectId, revisionId: revisionObjectId });
  if (!publication || !['queued', 'processing', 'publishing'].includes(String(publication.status))) return null;
  const targetInstagramUserId = typeof publication.instagramUserId === 'string' ? publication.instagramUserId : '';
  if (!targetInstagramUserId) throw new InstagramAccountMismatchError();
  const connection = await db.collection('instagram_connections').findOne({ workspaceId: workspaceObjectId });
  if (!connection || String(connection.instagramUserId || '') !== targetInstagramUserId) throw new InstagramAccountMismatchError();
  return {
    accessToken: await getUsableAccessToken(workspaceId, targetInstagramUserId),
    instagramUserId: targetInstagramUserId,
    videoObjectKey: String(publication.videoObjectKey),
    caption: String(publication.caption),
    apiVersion: appConfig().apiVersion,
  };
}

export async function claimInstagramPublication(input: { workspaceId: string; reelId: string; revisionId: string }) {
  await ensureInstagramIndexes();
  const db = await getMongoDb();
  const workspaceId = new ObjectId(input.workspaceId);
  const reelId = new ObjectId(input.reelId);
  const revisionId = new ObjectId(input.revisionId);
  const revision = await db.collection('reel_revisions').findOne({ _id: revisionId, reelId, workspaceId, 'review.status': 'approved' });
  if (!revision) return false;
  const reelLock = await db.collection('reels').updateOne(
    { _id: reelId, workspaceId, currentRevisionId: revisionId, status: 'ready', instagramPublishingRevisionId: { $exists: false } },
    { $set: { instagramPublishingRevisionId: revisionId, instagramPublishStartedAt: new Date() } },
  );
  if (!reelLock.matchedCount) return false;
  const publicationClaim = await db.collection('instagram_publications').updateOne(
    { workspaceId, reelId, revisionId, status: 'queued' },
    { $set: { status: 'processing', updatedAt: new Date() }, $inc: { attempts: 1 } },
  );
  if (!publicationClaim.matchedCount) {
    await db.collection('reels').updateOne(
      { _id: reelId, workspaceId, instagramPublishingRevisionId: revisionId },
      { $unset: { instagramPublishingRevisionId: '', instagramPublishStartedAt: '' } },
    );
    return false;
  }
  return true;
}
export async function setInstagramPublicationStatus(input: {
  workspaceId: string;
  reelId: string;
  revisionId: string;
  status: InstagramPublicationStatus;
  containerId?: string | null;
  instagramMediaId?: string | null;
  permalink?: string | null;
  errorMessage?: string | null;
}) {
  const workspaceId = new ObjectId(input.workspaceId);
  const reelId = new ObjectId(input.reelId);
  const revisionId = new ObjectId(input.revisionId);
  const now = new Date();
  const set: Record<string, unknown> = { status: input.status, updatedAt: now };
  if (input.containerId !== undefined) set.containerId = input.containerId;
  if (input.instagramMediaId !== undefined) set.instagramMediaId = input.instagramMediaId;
  if (input.permalink !== undefined) set.permalink = input.permalink;
  if (input.errorMessage !== undefined) set.errorMessage = input.errorMessage;
  if (input.status === 'publishing') set.publishAttemptedAt = now;
  if (input.status === 'published') set.publishedAt = now;
  const db = await getMongoDb();
  const result = await db.collection('instagram_publications').updateOne(
    { workspaceId, reelId, revisionId },
    { $set: set },
  );
  if (!result.matchedCount) throw new Error('Instagram publication record is missing.');
  if (input.status === 'published') {
    await db.collection('reels').updateOne(
      { _id: reelId, workspaceId, currentRevisionId: revisionId, instagramPublishingRevisionId: revisionId },
      { $unset: { instagramPublishingRevisionId: '', instagramPublishStartedAt: '' } },
    );
  }
}

export async function markInstagramPublicationFailed(input: { workspaceId: string; reelId: string; revisionId: string; error: unknown }) {
  const db = await getMongoDb();
  const workspaceId = new ObjectId(input.workspaceId);
  const reelId = new ObjectId(input.reelId);
  const revisionId = new ObjectId(input.revisionId);
  const publication = await db.collection('instagram_publications').findOne({ workspaceId, reelId, revisionId });
  if (!publication || ['published', 'uncertain'].includes(String(publication.status))) return;
  const uncertain = publication.status === 'publishing' || publication.publishAttemptedAt instanceof Date;
  const errorName = input.error instanceof Error ? input.error.name : 'ProviderError';
  const errorMessage = input.error instanceof InstagramAccountMismatchError
    ? input.error.message
    : uncertain
      ? 'Instagram may have accepted the post, but confirmation was not received. Check Instagram before retrying.'
      : `Instagram publishing failed (${errorName}).`;
  await db.collection('instagram_publications').updateOne(
    { _id: publication._id, status: { $nin: ['published', 'uncertain'] } },
    { $set: {
      status: uncertain ? 'uncertain' : 'failed',
      errorMessage,
      updatedAt: new Date(),
    } },
  );
  await db.collection('reels').updateOne(
    { _id: reelId, workspaceId, currentRevisionId: revisionId, instagramPublishingRevisionId: revisionId },
    { $unset: { instagramPublishingRevisionId: '', instagramPublishStartedAt: '' } },
  );
}

async function publishInstagramContainer(input: { accessToken: string; apiVersion: string; instagramUserId: string; caption: string; videoUrl: string }) {
  const url = new URL(`/${input.apiVersion}/${encodeURIComponent(input.instagramUserId)}/media`, META_GRAPH_URL);
  const response = await requestJson(url, {
    method: 'POST',
    headers: { authorization: `Bearer ${input.accessToken}`, 'content-type': 'application/json' },
    body: JSON.stringify({ media_type: 'REELS', video_url: input.videoUrl, caption: input.caption, share_to_feed: true, is_ai_generated: true }),
  });
  if (typeof response.id !== 'string' || !response.id) throw new Error('Instagram did not return a Reel container ID.');
  return response.id;
}

async function getInstagramContainerStatus(input: { accessToken: string; apiVersion: string; containerId: string }) {
  const url = new URL(`/${input.apiVersion}/${encodeURIComponent(input.containerId)}`, META_GRAPH_URL);
  url.searchParams.set('fields', 'status_code');
  const response = await requestJson(url, { headers: { authorization: `Bearer ${input.accessToken}` } });
  return String(response.status_code || '');
}

async function publishInstagramContainerNow(input: { accessToken: string; apiVersion: string; instagramUserId: string; containerId: string }) {
  const url = new URL(`/${input.apiVersion}/${encodeURIComponent(input.instagramUserId)}/media_publish`, META_GRAPH_URL);
  const response = await requestJson(url, {
    method: 'POST',
    headers: { authorization: `Bearer ${input.accessToken}`, 'content-type': 'application/json' },
    body: JSON.stringify({ creation_id: input.containerId }),
  });
  if (typeof response.id !== 'string' || !response.id) throw new Error('Instagram did not confirm the published Reel ID.');
  return response.id;
}

async function getInstagramPermalink(input: { accessToken: string; apiVersion: string; mediaId: string }) {
  const url = new URL(`/${input.apiVersion}/${encodeURIComponent(input.mediaId)}`, META_GRAPH_URL);
  url.searchParams.set('fields', 'permalink');
  const response = await requestJson(url, { headers: { authorization: `Bearer ${input.accessToken}` } });
  return typeof response.permalink === 'string' ? response.permalink : null;
}

async function createInstagramVideoUrl(objectKey: string) {
  const signed = await createPrivateMediaUrl(objectKey, CONTAINER_URL_TTL_SECONDS);
  return signed.url;
}

export async function createInstagramContainerForWorkspace(input: { workspaceId: string; reelId: string; revisionId: string }) {
  const context = await getInstagramPublicationContext(input.workspaceId, input.reelId, input.revisionId);
  if (!context) throw new Error('Instagram publication is no longer queued.');
  const videoUrl = await createInstagramVideoUrl(context.videoObjectKey);
  return publishInstagramContainer({ ...context, videoUrl });
}

export async function getInstagramContainerStatusForWorkspace(input: { workspaceId: string; reelId: string; revisionId: string; containerId: string }) {
  const context = await getInstagramPublicationContext(input.workspaceId, input.reelId, input.revisionId);
  if (!context) throw new Error('Instagram publication is no longer active.');
  return getInstagramContainerStatus({ accessToken: context.accessToken, apiVersion: context.apiVersion, containerId: input.containerId });
}

export async function publishInstagramForWorkspace(input: { workspaceId: string; reelId: string; revisionId: string; containerId: string }) {
  const context = await getInstagramPublicationContext(input.workspaceId, input.reelId, input.revisionId);
  if (!context) throw new Error('Instagram publication is no longer active.');
  await setInstagramPublicationStatus({ ...input, status: 'publishing' });
  return publishInstagramContainerNow({
    accessToken: context.accessToken,
    apiVersion: context.apiVersion,
    instagramUserId: context.instagramUserId,
    containerId: input.containerId,
  });
}

export async function getInstagramPermalinkForWorkspace(input: { workspaceId: string; reelId: string; revisionId: string; mediaId: string }) {
  const context = await getInstagramPublicationContext(input.workspaceId, input.reelId, input.revisionId);
  if (!context) throw new Error('Instagram publication is no longer active.');
  return getInstagramPermalink({ accessToken: context.accessToken, apiVersion: context.apiVersion, mediaId: input.mediaId });
}
