import { serve } from 'inngest/next';
import { generationFunctions } from '@/lib/generation-workflow';
import { instagramPublicationFunctions } from '@/lib/instagram-workflow';
import { inngest } from '@/lib/inngest';

export const runtime = 'nodejs';
// Checkpoint at 240s and allow the render sandbox up to 240s within the 300s route limit.
export const maxDuration = 300;

export const { GET, POST, PUT } = serve({ client: inngest, functions: [...generationFunctions, ...instagramPublicationFunctions] });
