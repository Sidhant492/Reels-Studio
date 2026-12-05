export type UserPreferences = {
  audience: string;
  tone: string;
  defaultVoiceId: string;
};

export type SavedScene = {
  heading: string;
  narration: string;
  onScreenText: string;
  startSeconds: number;
  endSeconds: number;
};

export type SavedProject = {
  id: string;
  title: string;
  script: string;
  topic: string;
  scenes: SavedScene[];
  durationSeconds: number;
  audioUrl: string;
  videoUrl: string;
  createdAt: string;
};

export const DEFAULT_PREFERENCES: UserPreferences = {
  audience: 'Indian school and early college students',
  tone: 'clear, friendly, and engaging',
  defaultVoiceId: '',
};

const PREFERENCES_KEY = 'reelstudio.preferences.v1';
const PROJECTS_KEY = 'reelstudio.projects.v1';

export function readPreferences(): UserPreferences {
  if (typeof window === 'undefined') return DEFAULT_PREFERENCES;
  try {
    const saved = JSON.parse(window.localStorage.getItem(PREFERENCES_KEY) || '{}') as Partial<UserPreferences>;
    return { ...DEFAULT_PREFERENCES, ...saved };
  } catch {
    return DEFAULT_PREFERENCES;
  }
}

export function savePreferences(preferences: UserPreferences): boolean {
  try {
    window.localStorage.setItem(PREFERENCES_KEY, JSON.stringify(preferences));
    return true;
  } catch {
    return false;
  }
}

export function readProjects(): SavedProject[] {
  if (typeof window === 'undefined') return [];
  try {
    const saved = JSON.parse(window.localStorage.getItem(PROJECTS_KEY) || '[]') as SavedProject[];
    return Array.isArray(saved) ? saved.filter((project) => project && typeof project.id === 'string' && typeof project.videoUrl === 'string') : [];
  } catch {
    return [];
  }
}

export function saveProject(project: SavedProject): boolean {
  try {
    const existing = readProjects().filter((item) => item.id !== project.id);
    window.localStorage.setItem(PROJECTS_KEY, JSON.stringify([project, ...existing]));
    return true;
  } catch {
    return false;
  }
}
