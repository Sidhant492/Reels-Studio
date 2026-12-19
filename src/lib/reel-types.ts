export type UserPreferences = {
  audience: string;
  tone: string;
  defaultVoiceId: string;
};

export type SavedScene = {
  sceneId?: string;
  heading: string;
  narration: string;
  onScreenText: string;
  visualType?: string;
  visualLabels?: string[];
  startSeconds: number;
  endSeconds: number;
};

export type SavedMediaAsset = {
  id: string;
  kind: 'audio' | 'video' | 'thumbnail' | 'captions';
  storageProvider: string;
  contentType: string;
  byteSize: number;
  sha256: string;
  durationSeconds: number | null;
  width: number | null;
  height: number | null;
  codec: string | null;
  url: string;
  createdAt: string;
};

export type SavedRevisionReview = {
  status: 'pending' | 'approved' | 'changes_requested';
  reviewedBy: string | null;
  reviewedAt: string | null;
  comment: string | null;
};

export type SavedInstagramPublication = {
  status: 'queued' | 'processing' | 'publishing' | 'published' | 'failed' | 'uncertain';
  caption: string;
  instagramMediaId: string | null;
  publishedAt: string | null;
  permalink: string | null;
  errorMessage: string | null;
};
export type SavedProject = {
  id: string;
  title: string;
  script: string;
  topic: string;
  audience?: string;
  tone?: string;
  scenes: SavedScene[];
  durationSeconds: number;
  audioUrl: string;
  videoUrl: string;
  createdAt: string;
  updatedAt?: string;
  status?: string;
  revisionId?: string | null;
  jobId?: string | null;
  mediaAssets?: SavedMediaAsset[];
  review?: SavedRevisionReview | null;
  instagramCaption?: string | null;
  latestChangeRequest?: string | null;
  instagramPublication?: SavedInstagramPublication | null;
};

export const DEFAULT_PREFERENCES: UserPreferences = {
  audience: 'Indian school and early college students',
  tone: 'clear, friendly, and engaging',
  defaultVoiceId: '',
};

export const PREFERENCE_TONES = [
  'clear, friendly, and engaging',
  'warm and encouraging',
  'concise and focused',
  'curious and conversational',
] as const;
