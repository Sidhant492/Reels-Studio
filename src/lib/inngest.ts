import { Inngest } from 'inngest';

export const inngest = new Inngest({
  id: 'reel-studio',
  isDev: process.env.NODE_ENV !== 'production',
  // A checkpoint cannot interrupt an active render step, so keep this lower
  // than the Vercel route limit to leave room for one in-flight step to finish.
  checkpointing: { maxRuntime: '60s' },
});
