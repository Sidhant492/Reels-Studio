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
  status?: string;
  revisionId?: string | null;
  jobId?: string | null;
  mediaAssets?: SavedMediaAsset[];
  review?: SavedRevisionReview | null;
  latestChangeRequest?: string | null;
};

export const DEFAULT_PREFERENCES: UserPreferences = {
  audience: 'Indian school and early college students',
  tone: 'clear, friendly, and engaging',
  defaultVoiceId: '',
};

const PREFERENCES_KEY = 'reelstudio.preferences.v1';
const PROJECTS_KEY = 'reelstudio.projects.v1';

function scopedKey(key: string) {
  if (typeof document === 'undefined') return key;
  const userId = document.querySelector<HTMLElement>('.app-shell')?.dataset.userId;
  return userId ? `${key}:${userId}` : key;
}

function readScopedValue(key: string) {
  const currentKey = scopedKey(key);
  const current = window.localStorage.getItem(currentKey);
  if (current !== null || currentKey === key) return current;

  const legacy = window.localStorage.getItem(key);
  if (legacy !== null) {
    window.localStorage.setItem(currentKey, legacy);
    window.localStorage.removeItem(key);
  }
  return legacy;
}

function normalizeMediaUrl(url: string, id: string, kind: 'audio' | 'video') {
  if (url.startsWith('/generated/')) return `/api/media/${encodeURIComponent(id)}?kind=${kind}`;
  return url;
}

export function readPreferences(): UserPreferences {
  if (typeof window === 'undefined') return DEFAULT_PREFERENCES;
  try {
    const saved = JSON.parse(readScopedValue(PREFERENCES_KEY) || '{}') as Partial<UserPreferences>;
    return { ...DEFAULT_PREFERENCES, ...saved };
  } catch {
    return DEFAULT_PREFERENCES;
  }
}

export function savePreferences(preferences: UserPreferences): boolean {
  try {
    window.localStorage.setItem(scopedKey(PREFERENCES_KEY), JSON.stringify(preferences));
    return true;
  } catch {
    return false;
  }
}

export function readProjects(): SavedProject[] {
  if (typeof window === 'undefined') return [];
  try {
    const saved = JSON.parse(readScopedValue(PROJECTS_KEY) || '[]') as SavedProject[];
    if (!Array.isArray(saved)) return [];
    const projects = saved
      .filter((project) => project && typeof project.id === 'string' && typeof project.videoUrl === 'string')
      .map((project) => ({
        ...project,
        videoUrl: normalizeMediaUrl(project.videoUrl, project.id, 'video'),
        audioUrl: typeof project.audioUrl === 'string' ? normalizeMediaUrl(project.audioUrl, project.id, 'audio') : '',
      }));
    window.localStorage.setItem(scopedKey(PROJECTS_KEY), JSON.stringify(projects));
    return projects;
  } catch {
    return [];
  }
}

export function removeProjects(ids: string[]) {
  const removed = new Set(ids);
  const remaining = readProjects().filter((project) => !removed.has(project.id));
  window.localStorage.setItem(scopedKey(PROJECTS_KEY), JSON.stringify(remaining));
}
