import { serve } from 'inngest/next';
import { generationFunctions } from '@/lib/generation-workflow';
import { inngest } from '@/lib/inngest';

export const runtime = 'nodejs';
export const maxDuration = 300;

export const { GET, POST, PUT } = serve({ client: inngest, functions: generationFunctions });
