import { randomUUID } from 'node:crypto';
import { inngest } from './inngest';
import {
  createInstagramPublication,
  claimInstagramPublication,
  createInstagramContainerForWorkspace,
  getInstagramPermalinkForWorkspace,
  getInstagramContainerStatusForWorkspace,
  markInstagramPublicationFailed,
  publishInstagramForWorkspace,
  setInstagramPublicationStatus,
} from './instagram';

type InstagramPublicationEvent = { workspaceId: string; reelId: string; revisionId: string };

export async function enqueueApprovedInstagramPublication(input: InstagramPublicationEvent & { requestedBy: string; caption?: string }) {
  const result = await createInstagramPublication(input);
  if (result.kind !== 'ok' || !result.publication) return result;
  if (result.publication.status !== 'queued') return result;
  try {
    await inngest.send({
      id: `instagram-publish-${input.revisionId}-${randomUUID()}`,
      name: 'reel/instagram.publish-requested',
      data: { workspaceId: input.workspaceId, reelId: input.reelId, revisionId: input.revisionId },
    });
  } catch (error) {
    await markInstagramPublicationFailed({ ...input, error });
    throw error;
  }
  return result;
}

export const publishApprovedInstagramReelWorkflow = inngest.createFunction(
  {
    id: 'publish-approved-instagram-reel',
    triggers: { event: 'reel/instagram.publish-requested' },
    retries: 0,
    concurrency: { limit: 1, key: 'event.data.revisionId' },
    onFailure: async ({ error, event, step }) => {
      const original = (event.data as { event?: { data?: InstagramPublicationEvent } }).event;
      const data = original?.data;
      if (!data || typeof data.workspaceId !== 'string' || typeof data.reelId !== 'string' || typeof data.revisionId !== 'string') return;
      await step.run('record-instagram-publish-failure', () => markInstagramPublicationFailed({ ...data, error: error || new Error('Instagram publish workflow failed.') }));
    },
  },
  async ({ event, step }) => {
    const data = event.data as InstagramPublicationEvent;
    const claimed = await step.run('claim-instagram-publication', () => claimInstagramPublication(data));
    if (!claimed) return { status: 'not_queued', revisionId: data.revisionId };

    const containerId = await step.run('create-instagram-container', () => createInstagramContainerForWorkspace(data));
    await step.run('save-instagram-container', () => setInstagramPublicationStatus({ ...data, status: 'processing', containerId }));

    let ready = false;
    for (let attempt = 0; attempt < 5; attempt += 1) {
      const status = await step.run(`check-instagram-container-${attempt + 1}`, () => getInstagramContainerStatusForWorkspace({
        ...data,
        containerId,
      }));
      if (status === 'FINISHED') {
        ready = true;
        break;
      }
      if (status === 'ERROR' || status === 'EXPIRED') throw new Error(`Instagram media container ${status.toLowerCase()}.`);
      if (status !== 'IN_PROGRESS') throw new Error('Instagram returned an unknown media container status.');
      if (attempt < 4) await step.sleep(`wait-for-instagram-container-${attempt + 1}`, '60s');
    }
    if (!ready) throw new Error('Instagram media processing did not finish before the publishing window ended.');

    await step.run('mark-instagram-publish-attempted', () => setInstagramPublicationStatus({ ...data, status: 'publishing' }));
    const instagramMediaId = await step.run('publish-instagram-container', () => publishInstagramForWorkspace({
      ...data,
      containerId,
    }));
    const permalink = await step.run('read-instagram-permalink', async () => {
      try {
        return await getInstagramPermalinkForWorkspace({ workspaceId: data.workspaceId, mediaId: instagramMediaId });
      } catch {
        return null;
      }
    });
    await step.run('record-instagram-published', () => setInstagramPublicationStatus({
      ...data,
      status: 'published',
      instagramMediaId,
      permalink,
      errorMessage: null,
    }));
    return { status: 'published', revisionId: data.revisionId, instagramMediaId, permalink };
  },
);

export const instagramPublicationFunctions = [publishApprovedInstagramReelWorkflow];
