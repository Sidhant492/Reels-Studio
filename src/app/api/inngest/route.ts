import { serve } from 'inngest/next';
import { generationFunctions } from '@/lib/generation-workflow';
import { inngest } from '@/lib/inngest';

export const runtime = 'nodejs';
// Keep in sync with the render sandbox's 240-second cap, leaving time to save outputs and return.
export const maxDuration = 300;

export const { GET, POST, PUT } = serve({ client: inngest, functions: generationFunctions });
