import type { ObjectId } from 'mongodb';
import { getMongoDb } from './mongodb';

type WorkspaceUser = { id: string; email: string; name: string };

function workspaceSlug() {
  return process.env.REELSTUDIO_WORKSPACE_SLUG?.trim().toLowerCase() || 'reelstudio-team';
}

function ownerEmail() {
  return process.env.REELSTUDIO_OWNER_EMAIL?.trim().toLowerCase() || '';
}

export async function ensureWorkspaceIndexes() {
  const db = await getMongoDb();
  await Promise.all([
    db.collection('workspaces').createIndex({ slug: 1 }, { unique: true }),
    db.collection('workspace_members').createIndex({ workspaceId: 1, userId: 1 }, { unique: true }),
    db.collection('workspace_members').createIndex({ userId: 1, status: 1 }),
  ]);
}

export async function ensureWorkspaceMembership(user: WorkspaceUser) {
  await ensureWorkspaceIndexes();
  const db = await getMongoDb();
  const workspaces = db.collection('workspaces');
  const slug = workspaceSlug();
  const isOwner = user.email.trim().toLowerCase() === ownerEmail();
  let workspace = await workspaces.findOne({ slug });

  if (!workspace && isOwner) {
    const now = new Date();
    try {
      await workspaces.insertOne({
        name: process.env.REELSTUDIO_WORKSPACE_NAME?.trim() || 'Learning workspace',
        slug,
        createdBy: user.id,
        createdAt: now,
        updatedAt: now,
      });
    } catch (error) {
      if ((error as { code?: number })?.code !== 11000) throw error;
    }
    workspace = await workspaces.findOne({ slug });
  }

  if (!workspace) {
    throw new Error('The workspace owner must create the workspace before other team members can join.');
  }

  const now = new Date();
  const members = db.collection('workspace_members');
  if (isOwner) {
    await members.updateOne(
      { workspaceId: workspace._id as ObjectId, userId: user.id },
      {
        $set: { role: 'owner', status: 'active', addedBy: user.id, updatedAt: now },
        $setOnInsert: { workspaceId: workspace._id, userId: user.id, createdAt: now },
      },
      { upsert: true },
    );
  } else {
    await members.updateOne(
      { workspaceId: workspace._id as ObjectId, userId: user.id },
      {
        $setOnInsert: {
          workspaceId: workspace._id,
          userId: user.id,
          role: 'editor',
          status: 'active',
          addedBy: workspace.createdBy,
          createdAt: now,
          updatedAt: now,
        },
      },
      { upsert: true },
    );
  }

  return workspace;
}
