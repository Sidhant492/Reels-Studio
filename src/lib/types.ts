export type VisualType = 'process' | 'cycle' | 'compare' | 'concept';

export type ReelScene = {
  heading: string;
  narration: string;
  onScreenText: string;
  visualType: VisualType;
  visualLabels: string[];
};

export type ReelPreflight = {
  status: 'passed';
  scriptWordCount: number;
  targetWordRange: { min: number; max: number };
  estimatedWordsPerMinute: number;
  estimatedDurationSeconds: number;
  attempts: number;
  checkedAt: Date;
};

export type LlmProvider = 'gemini' | 'openrouter';

export type LlmCallUsage = {
  provider: LlmProvider;
  model: string;
  inputTokens: number | null;
  outputTokens: number | null;
  totalTokens: number | null;
  usageComplete: boolean;
};

export type LlmUsage = {
  llmProvider: LlmProvider | 'mixed' | null;
  llmModel: string | null;
  llmInputTokens: number | null;
  llmOutputTokens: number | null;
  llmTokens: number | null;
  llmCalls: LlmCallUsage[];
  usageComplete: boolean;
};

export type ReelPlan = {
  title: string;
  script: string;
  scenes: ReelScene[];
  preflight: ReelPreflight;
  usage?: LlmUsage;
};

export type TimedScene = ReelScene & {
  sceneId?: string;
  startSeconds: number;
  endSeconds: number;
};

export type Alignment = {
  characters: string[];
  character_start_times_seconds: number[];
  character_end_times_seconds: number[];
};
