import { createHash, timingSafeEqual } from 'node:crypto';
import { betterAuth } from 'better-auth';
import { mongodbAdapter } from '@better-auth/mongo-adapter';
import { getMongoClient, getMongoDb } from './mongodb';
import { ensureWorkspaceMembership } from './workspace-data';

export type AuthSetupState = {
  configured: boolean;
  missing: string[];
  issues: string[];
};

export function getAuthSetupState(): AuthSetupState {
  const missing: string[] = [];
  const issues: string[] = [];
  const required = [
    'MONGODB_URI',
    'BETTER_AUTH_SECRET',
    'BETTER_AUTH_URL',
    'REELSTUDIO_OWNER_EMAIL',
    'REELSTUDIO_ALLOWED_EMAILS',
    'REELSTUDIO_SIGNUP_INVITE_CODE',
  ];

  for (const key of required) {
    if (!process.env[key]?.trim()) missing.push(key);
  }

  const secret = process.env.BETTER_AUTH_SECRET?.trim() || '';
  if (secret && secret.length < 32) issues.push('BETTER_AUTH_SECRET must contain at least 32 characters.');

  const inviteCode = process.env.REELSTUDIO_SIGNUP_INVITE_CODE?.trim() || '';
  if (inviteCode && inviteCode.length < 16) issues.push('REELSTUDIO_SIGNUP_INVITE_CODE must contain at least 16 characters.');

  const ownerEmail = process.env.REELSTUDIO_OWNER_EMAIL?.trim().toLowerCase() || '';
  const allowedEmails = (process.env.REELSTUDIO_ALLOWED_EMAILS || '')
    .split(',')
    .map((email) => email.trim().toLowerCase())
    .filter(Boolean);
  if (ownerEmail && !allowedEmails.includes(ownerEmail)) {
    issues.push('REELSTUDIO_ALLOWED_EMAILS must include REELSTUDIO_OWNER_EMAIL.');
  }

  const baseUrl = process.env.BETTER_AUTH_URL?.trim() || '';
  if (baseUrl) {
    try {
      const parsed = new URL(baseUrl);
      if (!['http:', 'https:'].includes(parsed.protocol)) issues.push('BETTER_AUTH_URL must use http or https.');
      if (parsed.pathname !== '/' || parsed.search || parsed.hash) issues.push('BETTER_AUTH_URL must contain only the app origin, without a path.');
    } catch {
      issues.push('BETTER_AUTH_URL must be a valid absolute URL.');
    }
  }

  const slug = process.env.REELSTUDIO_WORKSPACE_SLUG?.trim() || '';
  if (slug && !/^[a-z0-9-]{3,48}$/i.test(slug)) {
    issues.push('REELSTUDIO_WORKSPACE_SLUG must be 3–48 letters, numbers, or hyphens.');
  }

  return { configured: missing.length === 0 && issues.length === 0, missing, issues };
}

export function isAllowedSignupEmail(email: string) {
  const normalized = email.trim().toLowerCase();
  return (process.env.REELSTUDIO_ALLOWED_EMAILS || '')
    .split(',')
    .map((item) => item.trim().toLowerCase())
    .filter(Boolean)
    .includes(normalized);
}

export function isValidSignupInviteCode(value: string | null | undefined) {
  const expected = process.env.REELSTUDIO_SIGNUP_INVITE_CODE?.trim() || '';
  const supplied = value?.trim() || '';
  if (!expected || expected.length < 16 || !supplied) return false;
  const expectedHash = createHash('sha256').update(expected).digest();
  const suppliedHash = createHash('sha256').update(supplied).digest();
  return timingSafeEqual(expectedHash, suppliedHash);
}

function createAuthInstance(
  client: Awaited<ReturnType<typeof getMongoClient>>,
  db: Awaited<ReturnType<typeof getMongoDb>>,
  baseURL: URL,
  ownerEmail: string,
) {
  return betterAuth({
    appName: 'ReelStudio',
    baseURL: baseURL.origin,
    secret: process.env.BETTER_AUTH_SECRET!.trim(),
    trustedOrigins: [baseURL.origin],
    database: mongodbAdapter(db, {
      client,
      transaction: process.env.BETTER_AUTH_MONGO_TRANSACTIONS !== 'false',
    }),
    emailAndPassword: {
      enabled: true,
      minPasswordLength: 12,
      maxPasswordLength: 128,
    },
    session: {
      expiresIn: 60 * 60 * 24 * 14,
      updateAge: 60 * 60 * 24,
    },
    databaseHooks: {
      user: {
        create: {
          before: async (user) => {
            const email = user.email.trim().toLowerCase();
            if (!isAllowedSignupEmail(email)) return false;
            const db = await getMongoDb();
            const workspace = await db.collection('workspaces').findOne({
              slug: process.env.REELSTUDIO_WORKSPACE_SLUG?.trim().toLowerCase() || 'reelstudio-team',
            });
            if (!workspace && email !== ownerEmail) return false;
          },
          after: async (user) => {
            await ensureWorkspaceMembership({
              id: user.id,
              email: user.email,
              name: user.name,
            });
          },
        },
      },
    },
  });
}

let authInstance: ReturnType<typeof createAuthInstance> | undefined;

export async function getAuth(): Promise<ReturnType<typeof createAuthInstance>> {
  const setup = getAuthSetupState();
  if (!setup.configured) {
    throw new Error('Authentication setup is incomplete. Check the names listed by /api/auth/status.');
  }
  if (authInstance) return authInstance;

  const [client, db] = await Promise.all([getMongoClient(), getMongoDb()]);
  const baseURL = new URL(process.env.BETTER_AUTH_URL!.trim());
  const ownerEmail = process.env.REELSTUDIO_OWNER_EMAIL!.trim().toLowerCase();

  authInstance = createAuthInstance(client, db, baseURL, ownerEmail);

  return authInstance;
}
