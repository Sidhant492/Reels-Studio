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

export type ReelPlan = {
  title: string;
  script: string;
  scenes: ReelScene[];
  preflight: ReelPreflight;
  usage?: {
    geminiInputTokens: number;
    geminiOutputTokens: number;
    geminiTokens: number;
  };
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
