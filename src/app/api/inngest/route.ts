import { serve } from 'inngest/next';
import { generationFunctions } from '@/lib/generation-workflow';
import { instagramPublicationFunctions } from '@/lib/instagram-workflow';
import { inngest } from '@/lib/inngest';

export const runtime = 'nodejs';
// Inngest checkpointing returns at 240s; the render sandbox is capped at 180s under this 300s limit.
export const maxDuration = 300;

export const { GET, POST, PUT } = serve({ client: inngest, functions: [...generationFunctions, ...instagramPublicationFunctions] });
