import type { ReelPlan, ReelScene, VisualType } from './types';

const DEFAULT_WORDS_PER_MINUTE = 141;
const MIN_ESTIMATED_SECONDS = 72;
const MAX_ESTIMATED_SECONDS = 81;
const MIN_ACCEPTED_SECONDS = 60;
const MAX_ACCEPTED_SECONDS = 90;
const MAX_PLAN_ATTEMPTS = 2;

const visualTypes: VisualType[] = ['process', 'cycle', 'compare', 'concept'];

function parseJson(text: string): unknown {
  return JSON.parse(text.trim());
}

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
    '- For the selected voice, use an estimated speaking rate of ' + wordsPerMinute + ' words per minute. This word range estimates about ' + estimatedMinSeconds + ' to ' + estimatedMaxSeconds + ' seconds of speech, leaving margin inside the required 60 to 90 second range.',
    '- Count only the narration formed by joining scene narration in order. Do not count the title, headings, on-screen text, or visual labels.',
    '- Explain one useful idea clearly, with a simple opening hook and a concise ending. Do not add filler to meet the word count.',
    '- Use 5 to 8 scenes. Each scene must have narration; joining scene narration in order must form the complete spoken script.',
    '- Make visual directions achievable with simple animated shapes, labels, and arrows. Do not request footage or external images.',
    '- Use visualType from: process, cycle, compare, concept. Provide 2 to 4 short visualLabels per scene.',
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

async function requestPlan(apiKey: string, model: string, prompt: string): Promise<{
  plan: Partial<ReelPlan>;
  usage: { promptTokenCount: number | null; candidatesTokenCount: number | null };
}> {
  const url = 'https://generativelanguage.googleapis.com/v1beta/models/'
    + encodeURIComponent(model)
    + ':generateContent?key='
    + encodeURIComponent(apiKey);

  const response = await fetch(url, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({
      contents: [{ role: 'user', parts: [{ text: prompt }] }],
      generationConfig: {
        responseMimeType: 'application/json',
        responseJsonSchema: {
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
      },
    }),
    signal: AbortSignal.timeout(90_000),
  });

  if (!response.ok) {
    const detail = await response.text();
    throw new Error('Gemini request failed (' + response.status + '): ' + detail.slice(0, 500));
  }

  const payload = await response.json() as {
    candidates?: Array<{ content?: { parts?: Array<{ text?: string }> } }>;
    usageMetadata?: { promptTokenCount?: number; candidatesTokenCount?: number };
  };
  const responseText = payload.candidates?.[0]?.content?.parts?.map((part) => part.text || '').join('');
  if (!responseText) throw new Error('Gemini returned an empty script. Try the prompt again.');
  return {
    plan: parseJson(responseText) as Partial<ReelPlan>,
    usage: {
      promptTokenCount: Number.isFinite(payload.usageMetadata?.promptTokenCount) ? Number(payload.usageMetadata?.promptTokenCount) : null,
      candidatesTokenCount: Number.isFinite(payload.usageMetadata?.candidatesTokenCount) ? Number(payload.usageMetadata?.candidatesTokenCount) : null,
    },
  };
}

export type GeminiTokenUsage = {
  geminiInputTokens: number | null;
  geminiOutputTokens: number | null;
  geminiTokens: number | null;
  usageComplete?: boolean;
};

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
  return { geminiInputTokens: null, geminiOutputTokens: null, geminiTokens: null, usageComplete: false };
}

function readGeminiTokenUsage(value: unknown): GeminiTokenUsage {
  if (!value || typeof value !== 'object') return emptyGeminiTokenUsage();
  const metadata = value as Record<string, unknown>;
  const readCount = (candidate: unknown) => typeof candidate === 'number' && Number.isFinite(candidate) && candidate >= 0
    ? Math.floor(candidate)
    : null;
  const inputTokens = readCount(metadata.promptTokenCount);
  const outputTokens = readCount(metadata.candidatesTokenCount);
  const totalTokens = readCount(metadata.totalTokenCount);
  return {
    geminiInputTokens: inputTokens,
    geminiOutputTokens: outputTokens,
    geminiTokens: totalTokens ?? (inputTokens !== null && outputTokens !== null ? inputTokens + outputTokens : null),
    usageComplete: inputTokens !== null && outputTokens !== null,
  };
}

export async function refineReelPrompt(input: {
  topic: string;
  audience: string;
  tone: string;
  currentPrompt?: string;
  instruction?: string;
}): Promise<ReelPromptRefinement> {
  const apiKey = process.env.GEMINI_API_KEY;
  if (!apiKey) throw new Error('GEMINI_API_KEY is missing. Add it to reel-studio/.env.local.');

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

  const url = 'https://generativelanguage.googleapis.com/v1beta/models/'
    + encodeURIComponent(model)
    + ':generateContent?key='
    + encodeURIComponent(apiKey);
  let response: Response;
  try {
    response = await fetch(url, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({
        contents: [{ role: 'user', parts: [{ text: prompt }] }],
        generationConfig: {
          responseMimeType: 'application/json',
          responseJsonSchema: {
            type: 'object',
            properties: {
              message: { type: 'string' },
              prompt: { type: 'string' },
            },
            required: ['message', 'prompt'],
          },
          maxOutputTokens: 512,
          temperature: 0.55,
        },
      }),
      signal: AbortSignal.timeout(45_000),
    });
  } catch {
    throw new GeminiPromptRefinementError('Gemini prompt refinement request failed or timed out.', emptyGeminiTokenUsage());
  }

  if (!response.ok) {
    const detail = await response.text().catch(() => '');
    throw new GeminiPromptRefinementError(
      'Gemini prompt refinement failed (' + response.status + '): ' + detail.slice(0, 500),
      emptyGeminiTokenUsage(),
    );
  }

  let payload: {
    candidates?: Array<{ content?: { parts?: Array<{ text?: string }> } }>;
    usageMetadata?: Record<string, unknown>;
  };
  try {
    const decoded: unknown = await response.json();
    if (!decoded || typeof decoded !== 'object' || Array.isArray(decoded)) {
      throw new Error('Invalid provider response shape.');
    }
    payload = decoded as typeof payload;
  } catch {
    throw new GeminiPromptRefinementError('Gemini returned an unreadable prompt refinement response.', emptyGeminiTokenUsage());
  }
  const usage = readGeminiTokenUsage(payload.usageMetadata);
  const responseText = payload.candidates?.[0]?.content?.parts?.map((part) => part.text || '').join('');
  if (!responseText) throw new GeminiPromptRefinementError('Gemini returned an empty prompt refinement.', usage);

  let value: Partial<ReelPromptRefinement>;
  try {
    const decoded: unknown = parseJson(responseText);
    if (!decoded || typeof decoded !== 'object' || Array.isArray(decoded)) {
      throw new Error('Invalid prompt response shape.');
    }
    value = decoded as Partial<ReelPromptRefinement>;
  } catch {
    throw new GeminiPromptRefinementError('Gemini returned an invalid prompt refinement response.', usage);
  }
  const message = typeof value.message === 'string' ? value.message.trim() : '';
  const refinedPrompt = typeof value.prompt === 'string' ? value.prompt.trim() : '';
  if (!message || message.length > 400 || refinedPrompt.length < 4 || refinedPrompt.length > 800) {
    throw new GeminiPromptRefinementError('Gemini returned an invalid refined prompt.', usage);
  }
  return { message, prompt: refinedPrompt, usage };
}
export class GeminiPlanGenerationError extends Error {
  constructor(message: string, readonly usage: GeminiTokenUsage) {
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
  const apiKey = process.env.GEMINI_API_KEY;
  if (!apiKey) throw new Error('GEMINI_API_KEY is missing. Add it to reel-studio/.env.local.');

  const model = process.env.GEMINI_MODEL || 'gemini-3.5-flash-lite';
  const wordsPerMinute = Number.isFinite(configuredWordsPerMinute)
    && configuredWordsPerMinute >= 80
    && configuredWordsPerMinute <= 220
    ? configuredWordsPerMinute
    : DEFAULT_WORDS_PER_MINUTE;
  const minWords = Math.ceil((wordsPerMinute * MIN_ESTIMATED_SECONDS) / 60);
  const maxWords = Math.floor((wordsPerMinute * MAX_ESTIMATED_SECONDS) / 60);
  let correction = '';
  let geminiInputTokens = 0;
  let geminiOutputTokens = 0;
  let hasCompleteUsage = true;
  let hasAnyUsage = false;
  const usageSnapshot = (complete = hasCompleteUsage): GeminiTokenUsage => ({
    geminiInputTokens: hasAnyUsage ? geminiInputTokens : null,
    geminiOutputTokens: hasAnyUsage ? geminiOutputTokens : null,
    geminiTokens: hasAnyUsage ? geminiInputTokens + geminiOutputTokens : null,
    usageComplete: complete && hasCompleteUsage,
  });

  for (let attempt = 1; attempt <= MAX_PLAN_ATTEMPTS; attempt += 1) {
    const prompt = buildPrompt(topic, audience, tone, minWords, maxWords, wordsPerMinute, correction, revisionInstructions);
    let response: Awaited<ReturnType<typeof requestPlan>>;
    try {
      response = await requestPlan(apiKey, model, prompt);
    } catch (error) {
      const message = error instanceof Error ? error.message : 'Gemini could not create a script.';
      throw new GeminiPlanGenerationError(message, usageSnapshot(false));
    }
    const value = response.plan;
    if (response.usage.promptTokenCount === null || response.usage.candidatesTokenCount === null) hasCompleteUsage = false;
    if (response.usage.promptTokenCount !== null) {
      geminiInputTokens += response.usage.promptTokenCount;
      hasAnyUsage = true;
    }
    if (response.usage.candidatesTokenCount !== null) {
      geminiOutputTokens += response.usage.candidatesTokenCount;
      hasAnyUsage = true;
    }

    if (typeof value.title !== 'string' || typeof value.script !== 'string'
      || !Array.isArray(value.scenes) || value.scenes.length < 3 || !value.scenes.every(isScene)) {
      throw new GeminiPlanGenerationError('Gemini returned a script in an unexpected format. Try again.', usageSnapshot());
    }

    const sceneScript = value.scenes.map((scene) => scene.narration.trim()).join(' ');
    const wordCount = countWords(sceneScript);
    const estimatedDurationSeconds = Math.round((wordCount / wordsPerMinute) * 60 * 10) / 10;
    const isInPreferredWordRange = wordCount >= minWords && wordCount <= maxWords;
    const isShortButWithinDurationLimit = wordCount < minWords
      && estimatedDurationSeconds >= MIN_ACCEPTED_SECONDS
      && estimatedDurationSeconds <= MAX_ACCEPTED_SECONDS;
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
        ...(hasCompleteUsage ? {
          usage: {
            geminiInputTokens,
            geminiOutputTokens,
            geminiTokens: geminiInputTokens + geminiOutputTokens,
          },
        } : {}),
      };
    }

    if (attempt === MAX_PLAN_ATTEMPTS) {
      throw new GeminiPlanGenerationError(
        'Gemini produced ' + wordCount + ' spoken words after ' + MAX_PLAN_ATTEMPTS
        + ' drafts (' + estimatedDurationSeconds + ' seconds estimated); it did not meet the preferred '
        + minWords + ' to ' + maxWords + ' words or the 60–90 second acceptance window'
        + '. ElevenLabs was not called, so no voiceover credits were used.',
        usageSnapshot(),
      );
    }

    correction = 'Preflight feedback: the previous draft contained ' + wordCount
      + ' spoken words. Rewrite it to contain ' + minWords + ' to ' + maxWords
      + ' spoken words while keeping the facts accurate and the narration concise.';
  }

  throw new GeminiPlanGenerationError('Gemini could not create a script within the target duration range.', usageSnapshot());
}
