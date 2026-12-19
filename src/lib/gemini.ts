import type { LlmUsage, ReelPlan, ReelScene, VisualType } from './types';
import { emptyLlmUsage, mergeLlmUsage, requestStructuredJson, LlmProviderError } from './llm';

const DEFAULT_WORDS_PER_MINUTE = 141;
const MIN_ESTIMATED_SECONDS = 72;
const MAX_ESTIMATED_SECONDS = 81;
const MIN_ACCEPTED_SECONDS = 30;
const MAX_ACCEPTED_SECONDS = 90;
const MAX_PLAN_ATTEMPTS = 2;

const visualTypes: VisualType[] = ['process', 'cycle', 'compare', 'concept'];

function isScene(value: unknown): value is ReelScene {
  if (!value || typeof value !== 'object') return false;
  const scene = value as Record<string, unknown>;
  return typeof scene.heading === 'string'
    && typeof scene.narration === 'string'
    && typeof scene.onScreenText === 'string'
    && typeof scene.visualType === 'string'
    && visualTypes.includes(scene.visualType as VisualType)
    && Array.isArray(scene.visualLabels)
    && scene.visualLabels.every((label) => typeof label === 'string');
}

function countWords(text: string): number {
  return text.trim().split(/\s+/).filter(Boolean).length;
}

function buildPrompt(
  topic: string,
  audience: string,
  tone: string,
  minWords: number,
  maxWords: number,
  wordsPerMinute: number,
  correction?: string,
  revisionInstructions?: string,
): string {
  const estimatedMinSeconds = Math.round((minWords / wordsPerMinute) * 60);
  const estimatedMaxSeconds = Math.round((maxWords / wordsPerMinute) * 60);
  const lines = [
    'Create a fact-aware educational Instagram Reel plan for Indian students.',
    '',
    'Topic: ' + topic,
    'Audience: ' + audience,
    'Tone: ' + tone,
    '',
    'Requirements:',
    '- The complete spoken narration must contain ' + minWords + ' to ' + maxWords + ' words. Aim near the midpoint.',
    '- For the selected voice, use an estimated speaking rate of ' + wordsPerMinute + ' words per minute. This word range estimates about ' + estimatedMinSeconds + ' to ' + estimatedMaxSeconds + ' seconds of speech, aiming for 60 to 90 seconds. Narration estimated between 30 and 90 seconds is accepted.',
    '- Count only the narration formed by joining scene narration in order. Do not count the title, headings, on-screen text, or visual labels.',
    '- Explain one useful idea clearly, with a simple opening hook and a concise ending. Do not add filler to meet the word count.',
    '- Use 5 to 8 scenes. Each scene must have narration; joining scene narration in order must form the complete spoken script.',
    '- Make each scene visual achievable with animated diagrams, labels, and arrows. Do not request footage or external images.',
    '- Choose visualType by the relationship being explained, not by rotation: process for ordered steps or a mechanism, cycle for a recurring loop, compare for two alternatives, and concept for one central idea with supporting parts.',
    '- Provide 2 to 4 visualLabels that name concrete entities, stages, forces, or outcomes from this exact topic. Use short phrases, not arbitrary words copied from the start of narration.',
    '- For process, list the labels in causal order. For cycle, list the recurring stages in order. For compare, provide exactly two labels, one for each side. For concept, put the core idea first, followed by its supporting parts.',
    '- Keep visualLabels specific and consistent with the narration. Do not use generic labels such as "key idea", "step one", or unrelated keywords.',
    '- Keep onScreenText short enough to read on a phone.',
    '- Do not invent statistics, citations, or facts. Flag uncertainty in the narration when appropriate.',
    revisionInstructions
      ? 'Revision instructions: Address this reviewer feedback while preserving factual accuracy and all Reel requirements: ' + revisionInstructions
      : '',
    correction || '',
    '',
    'Return only valid JSON matching: {"title": string, "script": string, "scenes": [{"heading": string, "narration": string, "onScreenText": string, "visualType": "process"|"cycle"|"compare"|"concept", "visualLabels": string[]}]}.',
  ];
  return lines.join('\n');
}

async function requestPlan(model: string, prompt: string): Promise<{ plan: Partial<ReelPlan>; usage: LlmUsage }> {
  const result = await requestStructuredJson({
    prompt,
    geminiModel: model,
    schema: {
      type: 'object',
      properties: {
        title: { type: 'string' },
        script: { type: 'string' },
        scenes: {
          type: 'array',
          items: {
            type: 'object',
            properties: {
              heading: { type: 'string' },
              narration: { type: 'string' },
              onScreenText: { type: 'string' },
              visualType: { type: 'string', enum: ['process', 'cycle', 'compare', 'concept'] },
              visualLabels: { type: 'array', items: { type: 'string' } },
            },
            required: ['heading', 'narration', 'onScreenText', 'visualType', 'visualLabels'],
          },
        },
      },
      required: ['title', 'script', 'scenes'],
    },
    temperature: 0.5,
    maxOutputTokens: 4096,
    // Two plan drafts stay under 240s at worst with one 15s Gemini fallback and three 20s OpenRouter attempts.
    timeoutMs: 45_000,
    validate(value) {
      if (!value || typeof value !== 'object' || Array.isArray(value)) throw new Error('The model did not return a JSON object.');
      const plan = value as Partial<ReelPlan>;
      if (typeof plan.title !== 'string' || typeof plan.script !== 'string'
        || !Array.isArray(plan.scenes) || plan.scenes.length < 3 || !plan.scenes.every(isScene)) {
        throw new Error('The model returned a script in an unexpected format.');
      }
      return plan;
    },
  });
  return { plan: result.value, usage: result.usage };
}

export type GeminiTokenUsage = LlmUsage;

export type ReelPromptRefinement = {
  message: string;
  prompt: string;
  usage: GeminiTokenUsage;
};

export class GeminiPromptRefinementError extends Error {
  constructor(message: string, readonly usage: GeminiTokenUsage) {
    super(message);
    this.name = 'GeminiPromptRefinementError';
  }
}

function emptyGeminiTokenUsage(): GeminiTokenUsage {
  return emptyLlmUsage();
}

export async function refineReelPrompt(input: {
  topic: string;
  audience: string;
  tone: string;
  currentPrompt?: string;
  instruction?: string;
}): Promise<ReelPromptRefinement> {
  const model = process.env.GEMINI_MODEL || 'gemini-3.5-flash-lite';
  const prompt = [
    'You are a thoughtful prompt editor for an educational vertical Reel creator used by Indian educators and students.',
    'Help the user prepare a concise, specific creative brief for a 60–90 second, 9:16 educational Reel.',
    'Return a ready-to-use prompt, not a script, storyboard, or explanation of your reasoning.',
    'The prompt should preserve the user’s idea, audience, and tone. Include a clear opening hook and a useful learning takeaway.',
    'Use Indian examples or a hook for Indian viewers when the user asks for it. Do not force slang, stereotypes, or references that do not fit.',
    'If the user asks for a “spicy” or more exciting style, make the hook energetic and memorable while keeping it age-appropriate and factually responsible.',
    'Do not invent facts, statistics, sources, or citations. Keep factual claims accurate and suitable for students.',
    'Keep the final prompt under 800 characters so it can be sent to the Reel generator.',
    '',
    'Original idea: ' + input.topic,
    'Audience: ' + input.audience,
    'Narration tone: ' + input.tone,
    input.currentPrompt ? 'Current working prompt: ' + input.currentPrompt : 'There is no working prompt yet; create a first draft from the original idea.',
    input.instruction ? 'Latest user feedback: ' + input.instruction : 'No additional feedback has been provided yet.',
    '',
    'Apply the latest feedback while retaining useful requirements already present in the current prompt. If this is the first draft, turn the original idea into a clear, actionable creative brief.',
    'Return JSON with exactly two string fields: "message" (a brief, conversational note on what you drafted or changed) and "prompt" (the updated ready-to-use prompt).',
  ].join('\n');

  try {
    const result = await requestStructuredJson({
      prompt,
      geminiModel: model,
      schema: {
        type: 'object',
        properties: { message: { type: 'string' }, prompt: { type: 'string' } },
        required: ['message', 'prompt'],
      },
      maxOutputTokens: 512,
      temperature: 0.55,
      timeoutMs: 45_000,
      validate(value) {
        if (!value || typeof value !== 'object' || Array.isArray(value)) throw new Error('Invalid prompt response shape.');
        const candidate = value as Partial<ReelPromptRefinement>;
        const message = typeof candidate.message === 'string' ? candidate.message.trim() : '';
        const refinedPrompt = typeof candidate.prompt === 'string' ? candidate.prompt.trim() : '';
        if (!message || message.length > 400 || refinedPrompt.length < 4 || refinedPrompt.length > 800) {
          throw new Error('The model returned an invalid refined prompt.');
        }
        return { message, prompt: refinedPrompt };
      },
    });
    return { ...result.value, usage: result.usage };
  } catch (error) {
    throw new GeminiPromptRefinementError(
      error instanceof Error ? error.message : 'No configured language model could refine the prompt.',
      error instanceof LlmProviderError ? error.usage : emptyGeminiTokenUsage(),
    );
  }
}
export class GeminiPlanGenerationError extends Error {
  constructor(message: string, readonly usage: GeminiTokenUsage, readonly providerUnavailable = false) {
    super(message);
    this.name = 'GeminiPlanGenerationError';
  }
}

export async function createReelPlan(
  topic: string,
  audience: string,
  tone: string,
  configuredWordsPerMinute = DEFAULT_WORDS_PER_MINUTE,
  revisionInstructions?: string,
): Promise<ReelPlan> {
  const model = process.env.GEMINI_MODEL || 'gemini-3.5-flash-lite';
  const wordsPerMinute = Number.isFinite(configuredWordsPerMinute)
    && configuredWordsPerMinute >= 80
    && configuredWordsPerMinute <= 220
    ? configuredWordsPerMinute
    : DEFAULT_WORDS_PER_MINUTE;
  const minWords = Math.ceil((wordsPerMinute * MIN_ESTIMATED_SECONDS) / 60);
  const maxWords = Math.floor((wordsPerMinute * MAX_ESTIMATED_SECONDS) / 60);
  let correction = '';
  const llmUsages: LlmUsage[] = [];
  const usageSnapshot = (complete = true): GeminiTokenUsage => {
    const usage = mergeLlmUsage(llmUsages);
    return { ...usage, usageComplete: complete && usage.usageComplete };
  };

  for (let attempt = 1; attempt <= MAX_PLAN_ATTEMPTS; attempt += 1) {
    const prompt = buildPrompt(topic, audience, tone, minWords, maxWords, wordsPerMinute, correction, revisionInstructions);
    let response: Awaited<ReturnType<typeof requestPlan>>;
    try {
      response = await requestPlan(model, prompt);
    } catch (error) {
      if (error instanceof LlmProviderError) llmUsages.push(error.usage);
      const message = error instanceof Error ? error.message : 'No configured language model could create a script.';
      throw new GeminiPlanGenerationError(message, usageSnapshot(false), true);
    }
    const value = response.plan;
    llmUsages.push(response.usage);

    if (typeof value.title !== 'string' || typeof value.script !== 'string'
      || !Array.isArray(value.scenes) || value.scenes.length < 3 || !value.scenes.every(isScene)) {
      throw new GeminiPlanGenerationError('The model returned a script in an unexpected format. Try again.', usageSnapshot());
    }

    const sceneScript = value.scenes.map((scene) => scene.narration.trim()).join(' ');
    const wordCount = countWords(sceneScript);
    const preciseDurationSeconds = (wordCount / wordsPerMinute) * 60;
    const estimatedDurationSeconds = Math.round(preciseDurationSeconds * 10) / 10;
    const isInPreferredWordRange = wordCount >= minWords && wordCount <= maxWords;
    const isShortButWithinDurationLimit = wordCount < minWords
      && preciseDurationSeconds >= MIN_ACCEPTED_SECONDS
      && preciseDurationSeconds <= MAX_ACCEPTED_SECONDS;
    if (isInPreferredWordRange || isShortButWithinDurationLimit) {
      return {
        title: value.title,
        script: sceneScript,
        scenes: value.scenes,
        preflight: {
          status: 'passed',
          scriptWordCount: wordCount,
          targetWordRange: { min: minWords, max: maxWords },
          estimatedWordsPerMinute: wordsPerMinute,
          estimatedDurationSeconds,
          attempts: attempt,
          checkedAt: new Date(),
        },
        usage: usageSnapshot(),
      };
    }

    if (attempt === MAX_PLAN_ATTEMPTS) {
      throw new GeminiPlanGenerationError(
        'The model produced ' + wordCount + ' spoken words after ' + MAX_PLAN_ATTEMPTS
        + ' drafts (' + estimatedDurationSeconds + ' seconds estimated); it did not meet the preferred '
        + minWords + ' to ' + maxWords + ' words or the accepted 30–90 second duration range'
        + '. ElevenLabs was not called, so no voiceover credits were used.',
        usageSnapshot(),
      );
    }

    correction = 'Preflight feedback: the previous draft contained ' + wordCount
      + ' spoken words. Rewrite it to contain ' + minWords + ' to ' + maxWords
      + ' spoken words while keeping the facts accurate and the narration concise.';
  }

  throw new GeminiPlanGenerationError('The model could not create a script in the accepted 30–90 second duration range.', usageSnapshot());
}
