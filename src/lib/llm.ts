import type { LlmCallUsage, LlmProvider, LlmUsage } from './types';

const OPENROUTER_FREE_MODELS = [
  'meta/muse-ember-1.1:free',
  'google/gemma-4-26b-a4b-it:free',
  'z-ai/glm-5.3:free',
];
const OPENROUTER_MAX_REQUEST_TIMEOUT_MS = 20_000;
const DEFAULT_GEMINI_MODEL = 'gemini-3.5-flash-lite';
const GEMINI_FALLBACK_TIMEOUT_MS = 15_000;
const MAX_GEMINI_FALLBACK_MODELS = 1;

type JsonSchema = Record<string, unknown>;

export class LlmProviderError extends Error {
  constructor(message: string, readonly usage: LlmUsage) {
    super(message);
    this.name = 'LlmProviderError';
  }
}

function readTokenCount(value: unknown): number | null {
  return typeof value === 'number' && Number.isFinite(value) && value >= 0
    ? Math.floor(value)
    : null;
}

export function emptyLlmUsage(): LlmUsage {
  return {
    llmProvider: null,
    llmModel: null,
    llmInputTokens: null,
    llmOutputTokens: null,
    llmTokens: null,
    llmCalls: [],
    usageComplete: false,
  };
}

export function mergeLlmUsage(usages: LlmUsage[]): LlmUsage {
  const calls = usages.flatMap((usage) => usage.llmCalls);
  if (calls.length === 0) return emptyLlmUsage();

  const providers = [...new Set(calls.map((call) => call.provider))];
  const inputTokens = calls.every((call) => call.inputTokens !== null)
    ? calls.reduce((sum, call) => sum + Number(call.inputTokens), 0)
    : null;
  const outputTokens = calls.every((call) => call.outputTokens !== null)
    ? calls.reduce((sum, call) => sum + Number(call.outputTokens), 0)
    : null;
  return {
    llmProvider: providers.length === 1 ? providers[0] : 'mixed',
    llmModel: calls[calls.length - 1].model,
    llmInputTokens: inputTokens,
    llmOutputTokens: outputTokens,
    llmTokens: inputTokens !== null && outputTokens !== null ? inputTokens + outputTokens : null,
    llmCalls: calls,
    usageComplete: calls.every((call) => call.usageComplete),
  };
}

function configuredOpenRouterModels(): string[] {
  const configured = process.env.OPENROUTER_FREE_MODELS?.trim();
  const models = configured
    ? configured.split(',').map((model) => model.trim()).filter(Boolean)
    : OPENROUTER_FREE_MODELS;
  if (models.length !== 3 || new Set(models).size !== 3 || models.some((model) => !model.endsWith(':free'))) {
    throw new Error('OPENROUTER_FREE_MODELS must contain exactly three distinct model IDs ending in :free.');
  }
  return models;
}

function configuredGeminiFallbackModels(primaryModel: string): string[] {
  const defaultModels = primaryModel === 'gemini-3.1-flash-lite'
    ? [DEFAULT_GEMINI_MODEL]
    : ['gemini-3.1-flash-lite'];
  const configured = process.env.GEMINI_FALLBACK_MODELS?.trim();
  const models = configured
    ? configured.split(',').map((model) => model.trim()).filter(Boolean)
    : defaultModels;
  if (models.length > MAX_GEMINI_FALLBACK_MODELS || new Set(models).size !== models.length
    || models.some((model) => !/^[a-zA-Z0-9][a-zA-Z0-9._-]{0,99}$/.test(model))) {
    throw new Error('GEMINI_FALLBACK_MODELS must contain at most one Gemini model ID.');
  }
  return models.filter((model) => model !== primaryModel);
}

function shouldTryGeminiFallback(error: unknown, usageRecorded: boolean): boolean {
  if (usageRecorded) return true;
  if (!(error instanceof Error)) return false;
  if (error.name === 'AbortError' || error.name === 'TimeoutError' || error instanceof TypeError) return true;
  if (error instanceof SyntaxError) return true;
  return /Gemini request failed \((?:408|429|5\d\d)\):/.test(error.message);
}

function asObject(value: unknown): Record<string, unknown> | null {
  return value && typeof value === 'object' && !Array.isArray(value)
    ? value as Record<string, unknown>
    : null;
}

async function requestGemini(input: {
  model: string;
  prompt: string;
  schema: JsonSchema;
  temperature: number;
  maxOutputTokens: number;
  timeoutMs?: number;
}): Promise<{ text: string; usage: LlmCallUsage }> {
  const apiKey = process.env.GEMINI_API_KEY;
  if (!apiKey) throw new Error('Gemini API key is not configured.');
  const response = await fetch(
    'https://generativelanguage.googleapis.com/v1beta/models/'
      + encodeURIComponent(input.model)
      + ':generateContent?key='
      + encodeURIComponent(apiKey),
    {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({
        contents: [{ role: 'user', parts: [{ text: input.prompt }] }],
        generationConfig: {
          responseMimeType: 'application/json',
          responseJsonSchema: input.schema,
          maxOutputTokens: input.maxOutputTokens,
          temperature: input.temperature,
        },
      }),
      signal: AbortSignal.timeout(input.timeoutMs || 90_000),
    },
  );

  if (!response.ok) {
    throw new Error('Gemini request failed (' + response.status + '): ' + (await response.text()).slice(0, 500));
  }
  const payload = asObject(await response.json());
  const candidates = Array.isArray(payload?.candidates) ? payload.candidates : [];
  const candidate = asObject(candidates[0]);
  const content = asObject(candidate?.content);
  const parts = Array.isArray(content?.parts) ? content.parts : [];
  const text = parts.map((part) => asObject(part)?.text).filter((part): part is string => typeof part === 'string').join('');
  const metadata = asObject(payload?.usageMetadata);
  const inputTokens = readTokenCount(metadata?.promptTokenCount);
  const outputTokens = readTokenCount(metadata?.candidatesTokenCount);
  const totalTokens = readTokenCount(metadata?.totalTokenCount)
    ?? (inputTokens !== null && outputTokens !== null ? inputTokens + outputTokens : null);
  return {
    text,
    usage: {
      provider: 'gemini',
      model: input.model,
      inputTokens,
      outputTokens,
      totalTokens,
      usageComplete: inputTokens !== null && outputTokens !== null,
    },
  };
}

async function requestOpenRouter(input: {
  model: string;
  prompt: string;
  temperature: number;
  maxOutputTokens: number;
  timeoutMs?: number;
}): Promise<{ text: string; usage: LlmCallUsage }> {
  const apiKey = process.env.OPENROUTER_API_KEY;
  if (!apiKey) throw new Error('OpenRouter API key is not configured.');
  if (!input.model.endsWith(':free')) throw new Error('Refusing to call an OpenRouter model that is not marked free.');

  const response = await fetch('https://openrouter.ai/api/v1/chat/completions', {
    method: 'POST',
    headers: {
      authorization: 'Bearer ' + apiKey,
      'content-type': 'application/json',
      'HTTP-Referer': process.env.OPENROUTER_SITE_URL || 'https://reels-studio-xi-opal.vercel.app',
      'X-Title': 'ReelStudio',
    },
    body: JSON.stringify({
      model: input.model,
      messages: [{ role: 'user', content: input.prompt }],
      response_format: { type: 'json_object' },
      temperature: input.temperature,
      max_tokens: input.maxOutputTokens,
    }),
    signal: AbortSignal.timeout(Math.min(input.timeoutMs || 90_000, OPENROUTER_MAX_REQUEST_TIMEOUT_MS)),
  });

  if (!response.ok) {
    throw new Error('OpenRouter request failed for ' + input.model + ' (' + response.status + '): ' + (await response.text()).slice(0, 500));
  }
  const payload = asObject(await response.json());
  const choices = Array.isArray(payload?.choices) ? payload.choices : [];
  const choice = asObject(choices[0]);
  const message = asObject(choice?.message);
  const text = typeof message?.content === 'string' ? message.content : '';
  const metadata = asObject(payload?.usage);
  const inputTokens = readTokenCount(metadata?.prompt_tokens);
  const outputTokens = readTokenCount(metadata?.completion_tokens);
  const totalTokens = readTokenCount(metadata?.total_tokens)
    ?? (inputTokens !== null && outputTokens !== null ? inputTokens + outputTokens : null);
  return {
    text,
    usage: {
      provider: 'openrouter',
      model: input.model,
      inputTokens,
      outputTokens,
      totalTokens,
      usageComplete: inputTokens !== null && outputTokens !== null,
    },
  };
}

export async function requestStructuredJson<T>(input: {
  prompt: string;
  geminiModel: string;
  schema: JsonSchema;
  temperature: number;
  maxOutputTokens: number;
  timeoutMs?: number;
  validate: (value: unknown) => T;
}): Promise<{ value: T; usage: LlmUsage }> {
  const calls: LlmCallUsage[] = [];
  const failures: string[] = [];

  const validateResponse = (text: string) => input.validate(JSON.parse(text.trim()) as unknown);
  if (process.env.GEMINI_API_KEY) {
    let geminiModels = [input.geminiModel];
    try {
      geminiModels = [...geminiModels, ...configuredGeminiFallbackModels(input.geminiModel)];
    } catch (error) {
      failures.push(error instanceof Error ? error.message : 'Gemini fallback configuration is invalid.');
    }

    for (const [index, model] of geminiModels.entries()) {
      let usageRecorded = false;
      try {
        const response = await requestGemini({
          model,
          prompt: input.prompt,
          schema: input.schema,
          temperature: input.temperature,
          maxOutputTokens: input.maxOutputTokens,
          timeoutMs: index === 0
            ? input.timeoutMs
            : Math.min(input.timeoutMs || GEMINI_FALLBACK_TIMEOUT_MS, GEMINI_FALLBACK_TIMEOUT_MS),
        });
        calls.push(response.usage);
        usageRecorded = true;
        const value = validateResponse(response.text);
        return { value, usage: mergeLlmUsage([{ ...emptyLlmUsage(), llmCalls: calls }]) };
      } catch (error) {
        if (!usageRecorded) {
          calls.push({
            provider: 'gemini',
            model,
            inputTokens: null,
            outputTokens: null,
            totalTokens: null,
            usageComplete: false,
          });
        }
        failures.push(error instanceof Error ? error.message : 'Gemini request failed for ' + model + '.');
        if (index === 0 && geminiModels.length > 1 && !shouldTryGeminiFallback(error, usageRecorded)) break;
      }
    }
  } else {
    failures.push('Gemini API key is not configured.');
  }

  if (process.env.OPENROUTER_API_KEY) {
    let models: string[];
    try {
      models = configuredOpenRouterModels();
    } catch (error) {
      throw new LlmProviderError(error instanceof Error ? error.message : 'OpenRouter model configuration is invalid.', mergeLlmUsage([{ ...emptyLlmUsage(), llmCalls: calls }]));
    }

    for (const model of models) {
      try {
        const response = await requestOpenRouter({
          model,
          prompt: input.prompt,
          temperature: input.temperature,
          maxOutputTokens: input.maxOutputTokens,
          timeoutMs: input.timeoutMs,
        });
        calls.push(response.usage);
        const value = validateResponse(response.text);
        return { value, usage: mergeLlmUsage([{ ...emptyLlmUsage(), llmCalls: calls }]) };
      } catch (error) {
        failures.push(error instanceof Error ? error.message : 'OpenRouter request failed for ' + model + '.');
      }
    }
  } else {
    failures.push('OpenRouter API key is not configured.');
  }

  throw new LlmProviderError(failures.join(' '), mergeLlmUsage([{ ...emptyLlmUsage(), llmCalls: calls }]));
}
