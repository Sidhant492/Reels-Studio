import { generateReel, type ReelGenerationInput } from '@/lib/pipeline';
import { claimWorkspaceGenerationJob, failGeneration, getWorkspaceGenerationInput } from '@/lib/reel-repository';
import { inngest } from '@/lib/inngest';

type GenerationEventData = { workspaceId: string; reelId: string; jobId: string };

export async function enqueueGenerationJob(data: GenerationEventData) {
  return inngest.send({
    id: `reel-generation-${data.jobId}`,
    name: 'reel/generation.requested',
    data,
  });
}

export async function enqueueGenerationCancellation(data: GenerationEventData) {
  return inngest.send({
    id: `reel-generation-cancel-${data.jobId}`,
    name: 'reel/generation.cancelled',
    data,
  });
}

export const generateReelWorkflow = inngest.createFunction(
  {
    id: 'generate-reel',
    triggers: { event: 'reel/generation.requested' },
    retries: 0,
    idempotency: 'event.data.jobId',
    // Leave start/finish timeouts unset: queued jobs should not expire while waiting for capacity.
    concurrency: { limit: 2, key: 'event.data.workspaceId' },
    cancelOn: [{
      event: 'reel/generation.cancelled',
      if: 'async.data.jobId == event.data.jobId',
    }],
    onFailure: async ({ error, event, step }) => {
      const original = (event.data as { event?: { data?: GenerationEventData } }).event;
      const data = original?.data;
      if (!data || typeof data.jobId !== 'string' || typeof data.workspaceId !== 'string') return;
      console.error(JSON.stringify({
        level: 'error',
        event: 'generation_workflow_failed',
        jobId: data.jobId,
        errorName: error instanceof Error ? error.name : 'UnknownError',
        timestamp: new Date().toISOString(),
      }));
      await step.run('record-generation-failure', () => failGeneration({
        workspaceId: data.workspaceId,
        reelId: data.reelId,
        jobId: data.jobId,
        step: null,
        error: error || new Error('The durable generation workflow failed.'),
        expectedStatuses: ['queued', 'running'],
      }));
    },
  },
  async ({ event, step }) => {
    const data = event.data as GenerationEventData;
    const claimed = await step.run('claim-generation-job', () => claimWorkspaceGenerationJob(data.workspaceId, data.jobId));
    if (!claimed) return { jobId: data.jobId, status: 'not_claimed' };
    const loadedInput = await step.run('load-generation-input', () => getWorkspaceGenerationInput(data.workspaceId, data.jobId));
    if (!loadedInput) return { jobId: data.jobId, status: 'not_active' };
    const input = loadedInput as unknown as ReelGenerationInput;
    if (input.approvedPlan) {
      input.approvedPlan.preflight.checkedAt = new Date(String(input.approvedPlan.preflight.checkedAt));
    }

    const durableStepRunner = async <T>(id: string, operation: () => Promise<T>) => (
      await step.run(id, operation) as unknown as T
    );
    await generateReel(input, durableStepRunner);
    return { jobId: data.jobId, status: 'succeeded' };
  },
);

export const generationFunctions = [generateReelWorkflow];
