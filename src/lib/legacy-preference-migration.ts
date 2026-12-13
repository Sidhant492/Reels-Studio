import { DEFAULT_PREFERENCES, PREFERENCE_TONES, type UserPreferences } from './reel-types';

const PREFERENCES_KEY = 'reelstudio.preferences.v1';

function scopedPreferencesKey() {
  if (typeof document === 'undefined') return PREFERENCES_KEY;
  const userId = document.querySelector<HTMLElement>('.app-shell')?.dataset.userId;
  return userId ? `${PREFERENCES_KEY}:${userId}` : PREFERENCES_KEY;
}

function readLegacyPreferences(): UserPreferences | null {
  if (typeof window === 'undefined') return null;
  try {
    const key = scopedPreferencesKey();
    let raw = window.localStorage.getItem(key);
    if (raw === null && key !== PREFERENCES_KEY) {
      raw = window.localStorage.getItem(PREFERENCES_KEY);
      if (raw !== null) {
        window.localStorage.setItem(key, raw);
        window.localStorage.removeItem(PREFERENCES_KEY);
      }
    }
    if (raw === null) return null;
    const saved = JSON.parse(raw) as Partial<UserPreferences>;
    const audience = typeof saved.audience === 'string' ? saved.audience.trim().slice(0, 200) : '';
    if (!audience) return null;
    return {
      audience,
      tone: typeof saved.tone === 'string' && PREFERENCE_TONES.includes(saved.tone as (typeof PREFERENCE_TONES)[number])
        ? saved.tone
        : DEFAULT_PREFERENCES.tone,
      defaultVoiceId: typeof saved.defaultVoiceId === 'string' ? saved.defaultVoiceId.slice(0, 100) : '',
    };
  } catch {
    return null;
  }
}

export async function loadAccountPreferences(voiceIds: string[]) {
  const response = await fetch('/api/preferences', { cache: 'no-store' });
  const data = await response.json();
  if (!response.ok) throw new Error(data.message || data.error || 'Could not load your saved preferences.');
  const preferences = { ...DEFAULT_PREFERENCES, ...data.preferences } as UserPreferences;
  if (data.hasSavedPreferences) {
    return { ...preferences, defaultVoiceId: voiceIds.includes(preferences.defaultVoiceId) ? preferences.defaultVoiceId : '' };
  }

  const legacy = readLegacyPreferences();
  if (!legacy) return preferences;
  const migration = {
    ...legacy,
    defaultVoiceId: voiceIds.includes(legacy.defaultVoiceId) ? legacy.defaultVoiceId : '',
  };
  const saveResponse = await fetch('/api/preferences', {
    method: 'PUT',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify(migration),
  });
  const savedData = await saveResponse.json();
  if (!saveResponse.ok) return preferences;
  try {
    window.localStorage.removeItem(scopedPreferencesKey());
    window.localStorage.removeItem(PREFERENCES_KEY);
  } catch {
    // The server copy is authoritative; a failed local cleanup is harmless.
  }
  return { ...DEFAULT_PREFERENCES, ...savedData.preferences } as UserPreferences;
}
