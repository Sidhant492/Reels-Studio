import { serve } from 'inngest/next';
import { generationFunctions } from '@/lib/generation-workflow';
import { instagramPublicationFunctions } from '@/lib/instagram-workflow';
import { inngest } from '@/lib/inngest';

export const runtime = 'nodejs';
// The 60s Inngest checkpoint budget leaves room for an in-flight render step.
export const maxDuration = 300;

export const { GET, POST, PUT } = serve({ client: inngest, functions: [...generationFunctions, ...instagramPublicationFunctions] });
