'use client';

import { useEffect, useState, type FormEvent } from 'react';
import { DEFAULT_PREFERENCES, type UserPreferences } from '@/lib/reel-types';
import { loadAccountPreferences } from '@/lib/legacy-preference-migration';

type Voice = { voice_id: string; name: string; labels?: Record<string, string> };
type UsageReport = {
  periodDays: number;
  generations: number;
  promptRequests: number;
  scriptPreviews: number;
  succeeded: number;
  failed: number;
  geminiTokens: number;
  elevenlabsCharacters: number;
  estimatedCost: number | null;
  costTrackedJobs: number;
  costTrackedPromptRequests: number;
  costTrackedScriptPreviews: number;
  costEstimateStatus: 'empty' | 'complete' | 'partial' | 'unavailable';
  currency: string | null;
};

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
  const [saving, setSaving] = useState(false);
  const [preferencesLoading, setPreferencesLoading] = useState(true);
  const [usage, setUsage] = useState<UsageReport | null>(null);

  useEffect(() => {
    void (async () => {
      const [voicesResult, usageResult] = await Promise.allSettled([
        fetch('/api/voices', { cache: 'no-store' }),
        fetch('/api/usage?periodDays=30', { cache: 'no-store' }),
      ]);
      if (voicesResult.status === 'rejected') throw voicesResult.reason;
      const voicesResponse = voicesResult.value;
      const usageResponse = usageResult.status === 'fulfilled' ? usageResult.value : null;
      const voicesData = await voicesResponse.json();
      if (!voicesResponse.ok) throw new Error(voicesData.message || voicesData.error || 'Could not load voices.');
      const loadedVoices = voicesData.voices as Voice[];
      setVoices(loadedVoices);
      setPreferences(await loadAccountPreferences(loadedVoices.map((voice) => voice.voice_id)));
      if (usageResponse?.ok) {
        const usageData = await usageResponse.json();
        setUsage(usageData as UsageReport);
      }
      setPreferencesLoading(false);
    })().catch(() => {
      setError('Could not load your account settings.');
      setPreferencesLoading(false);
    });
  }, []);

  function update<K extends keyof UserPreferences>(key: K, value: UserPreferences[K]) {
    setPreferences((current) => ({ ...current, [key]: value }));
    setSaved(false);
  }

  async function save(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setSaving(true);
    setSaved(false);
    setError('');
    try {
      const response = await fetch('/api/preferences', {
        method: 'PUT',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify(preferences),
      });
      const data = await response.json();
      if (!response.ok) throw new Error(data.message || data.error || 'Could not save preferences.');
      setPreferences({ ...DEFAULT_PREFERENCES, ...data.preferences });
      setSaved(true);
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : 'Could not save preferences.');
    } finally {
      setSaving(false);
    }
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
              <input id="default-audience" value={preferences.audience} onChange={(event) => update('audience', event.target.value)} maxLength={200} />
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
              {saved && <span className="saved-message" role="status">Preferences saved to your account.</span>}
              <button className="primary-button" type="submit" disabled={saving || preferencesLoading}>{preferencesLoading ? 'Loading…' : saving ? 'Saving…' : 'Save preferences'}</button>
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
            <div><h2>Workspace data</h2><p>Your preferences are saved to your account, and Reel details and media reports are stored in the authenticated workspace.</p></div>
          </section>

          <section className="settings-card output-card">
            <div className="settings-card-heading"><div><span className="section-number">03</span><div><h2>Usage · last 30 days</h2><p>Workspace generation and prompt preparation usage.</p></div></div></div>
            {usage ? <>
              <div className="setting-summary"><span>Generations</span><strong>{usage.generations} <small>({usage.succeeded} completed · {usage.failed} failed)</small></strong></div>
              <div className="setting-summary"><span>Prompt refinements</span><strong>{usage.promptRequests.toLocaleString('en-IN')}</strong></div>
              <div className="setting-summary"><span>Script previews</span><strong>{usage.scriptPreviews.toLocaleString('en-IN')}</strong></div>
              <div className="setting-summary"><span>Gemini tokens</span><strong>{usage.geminiTokens.toLocaleString('en-IN')}</strong></div>
              <div className="setting-summary"><span>ElevenLabs characters</span><strong>{usage.elevenlabsCharacters.toLocaleString('en-IN')}</strong></div>
              <div className="setting-summary"><span>Estimated cost</span><strong>{usage.estimatedCost === null ? usage.costEstimateStatus === 'empty' ? 'No provider usage' : usage.costEstimateStatus === 'partial' ? `Incomplete · jobs ${usage.costTrackedJobs}/${usage.generations}, prompt refinements ${usage.costTrackedPromptRequests}/${usage.promptRequests}, previews ${usage.costTrackedScriptPreviews}/${usage.scriptPreviews} tracked` : 'Rates not configured or usage incomplete' : `${usage.currency || 'USD'} ${usage.estimatedCost.toFixed(4)}`}</strong></div>
            </> : <p className="fixed-format-note">Usage report unavailable.</p>}
          </section>
        </aside>
      </form>

      <footer className="page-footer">
        <span>Preferences apply to your account.</span>
        <span>Workspace usage is visible to active members.</span>
      </footer>
    </>
  );
}
