export type VisualType = 'process' | 'cycle' | 'compare' | 'concept';

export type ReelScene = {
  heading: string;
  narration: string;
  onScreenText: string;
  visualType: VisualType;
  visualLabels: string[];
};

export type ReelPlan = {
  title: string;
  script: string;
  scenes: ReelScene[];
};

export type TimedScene = ReelScene & {
  startSeconds: number;
  endSeconds: number;
};

export type Alignment = {
  characters: string[];
  character_start_times_seconds: number[];
  character_end_times_seconds: number[];
};
