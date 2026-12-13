import { Inngest } from 'inngest';

export const inngest = new Inngest({
  id: 'reel-studio',
  isDev: process.env.NODE_ENV !== 'production',
  checkpointing: { maxRuntime: '240s' },
});
