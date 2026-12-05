'use client';

import { useEffect, useState, type FormEvent } from 'react';
import { DEFAULT_PREFERENCES, readPreferences, savePreferences, type UserPreferences } from '@/lib/client-storage';

type Voice = { voice_id: string; name: string; labels?: Record<string, string> };

const toneOptions = [
  'clear, friendly, and engaging',
  'warm and encouraging',
  'concise and focused',
  'curious and conversational',
];

export default function SettingsPage() {
  const [preferences, setPreferences] = useState<UserPreferences>(DEFAULT_PREFERENCES);
  const [voices, setVoices] = useState<Voice[]>([]);
  const [saved, setSaved] = useState(false);
  const [error, setError] = useState('');

  useEffect(() => {
    setPreferences(readPreferences());
    fetch('/api/voices').then(async (response) => {
      const data = await response.json();
      if (response.ok) setVoices(data.voices as Voice[]);
    }).catch(() => setVoices([]));
  }, []);

  function update<K extends keyof UserPreferences>(key: K, value: UserPreferences[K]) {
    setPreferences((current) => ({ ...current, [key]: value }));
    setSaved(false);
  }

  function save(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const didSave = savePreferences(preferences);
    setSaved(didSave);
    setError(didSave ? '' : 'Your browser could not save these preferences.');
  }

  return (
    <>
      <section className="page-intro">
        <div className="eyebrow">PREFERENCES</div>
        <h1>Make it yours.</h1>
        <p>Set defaults for the lessons you create.</p>
      </section>

      <form className="settings-layout" onSubmit={save}>
        <div className="settings-main">
          <section className="settings-card">
            <div className="settings-card-heading"><div><span className="section-number">01</span><div><h2>Creation defaults</h2><p>Used as a starting point for each new Reel.</p></div></div></div>
            <div className="settings-control">
              <label htmlFor="default-audience">Audience</label>
              <input id="default-audience" value={preferences.audience} onChange={(event) => update('audience', event.target.value)} maxLength={120} />
              <span>Example: Indian school and early college students</span>
            </div>
            <div className="settings-control">
              <label htmlFor="default-tone">Narration tone</label>
              <select id="default-tone" value={preferences.tone} onChange={(event) => update('tone', event.target.value)}>
                {toneOptions.map((tone) => <option key={tone} value={tone}>{tone}</option>)}
              </select>
            </div>
            <div className="settings-control">
              <label htmlFor="default-voice">Default voice</label>
              <select id="default-voice" value={preferences.defaultVoiceId} onChange={(event) => update('defaultVoiceId', event.target.value)}>
                <option value="">Automatically suggest an Indian voice</option>
                {voices.map((voice) => <option key={voice.voice_id} value={voice.voice_id}>{voice.name}</option>)}
              </select>
              <span>You can change the voice before generating each Reel.</span>
            </div>
            <div className="settings-form-actions">
              {saved && <span className="saved-message" role="status">Preferences saved in this browser.</span>}
              <button className="primary-button" type="submit">Save preferences</button>
            </div>
            {error && <div className="error-box" role="alert">{error}</div>}
          </section>
        </div>

        <aside className="settings-aside">
          <section className="settings-card output-card">
            <div className="settings-card-heading"><div><span className="section-number">02</span><div><h2>Reel format</h2><p>Optimized for social video.</p></div></div></div>
            <div className="setting-summary"><span>Aspect ratio</span><strong>9:16 portrait</strong></div>
            <div className="setting-summary"><span>Duration</span><strong>60–90 seconds</strong></div>
            <div className="setting-summary"><span>Resolution</span><strong>1080 × 1920</strong></div>
            <p className="fixed-format-note">These defaults are fixed for the current ReelStudio prototype.</p>
          </section>

          <section className="privacy-card">
            <div className="privacy-icon" aria-hidden="true">i</div>
            <div><h2>Local storage</h2><p>Your preferences and project list are stored in this browser. Generated audio and video files are saved in the project’s local generated folder.</p></div>
          </section>
        </aside>
      </form>

      <footer className="page-footer">
        <span>Settings apply to this browser only.</span>
        <span>Team accounts and shared workspaces are not enabled in this prototype.</span>
      </footer>
    </>
  );
}
