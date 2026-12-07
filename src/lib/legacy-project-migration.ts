import type { SavedProject } from './reel-types';

const PROJECTS_KEY = 'reelstudio.projects.v1';

function scopedProjectsKey() {
  if (typeof document === 'undefined') return PROJECTS_KEY;
  const userId = document.querySelector<HTMLElement>('.app-shell')?.dataset.userId;
  return userId ? `${PROJECTS_KEY}:${userId}` : PROJECTS_KEY;
}

export function readLegacyProjectsForMigration(): SavedProject[] {
  if (typeof window === 'undefined') return [];
  try {
    const key = scopedProjectsKey();
    let saved = window.localStorage.getItem(key);
    if (saved === null && key !== PROJECTS_KEY) {
      saved = window.localStorage.getItem(PROJECTS_KEY);
      if (saved !== null) {
        window.localStorage.setItem(key, saved);
        window.localStorage.removeItem(PROJECTS_KEY);
      }
    }
    const projects = JSON.parse(saved || '[]') as SavedProject[];
    return Array.isArray(projects)
      ? projects.filter((project) => project && typeof project.id === 'string' && typeof project.videoUrl === 'string')
      : [];
  } catch {
    return [];
  }
}

export function removeMigratedLegacyProjects(ids: string[]) {
  if (typeof window === 'undefined' || !ids.length) return;
  try {
    const removed = new Set(ids);
    const remaining = readLegacyProjectsForMigration().filter((project) => !removed.has(project.id));
    const key = scopedProjectsKey();
    if (remaining.length) window.localStorage.setItem(key, JSON.stringify(remaining));
    else window.localStorage.removeItem(key);
  } catch {
    // Keep the old data if the browser cannot update local storage.
  }
}
