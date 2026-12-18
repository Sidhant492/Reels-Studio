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
  llmTokens: number;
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
  const [instagram, setInstagram] = useState<{ configured: boolean; connected: boolean; needsReconnect?: boolean; username: string | null; accountType: string | null; expiresAt: string | null } | null>(null);
  const [instagramError, setInstagramError] = useState('');
  const [instagramMessage, setInstagramMessage] = useState('');
  const [instagramBusy, setInstagramBusy] = useState(false);
  const [isWorkspaceOwner, setIsWorkspaceOwner] = useState(false);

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

  useEffect(() => {
    setIsWorkspaceOwner(document.querySelector<HTMLElement>('.app-shell')?.dataset.role === 'owner');
    const callbackStatus = new URLSearchParams(window.location.search).get('instagram');
    if (callbackStatus === 'connected') setInstagramMessage('Instagram account connected. Approved Reels will publish automatically.');
    else if (callbackStatus === 'cancelled') setInstagramMessage('Instagram connection was cancelled.');
    else if (callbackStatus) setInstagramError(callbackStatus === 'error'
      ? `Instagram connection failed. Use request ID ${new URLSearchParams(window.location.search).get('requestId') || 'unavailable'} when asking for help.`
      : 'Instagram could not confirm the account connection. Start again from Settings.');

    void fetch('/api/instagram/connection', { cache: 'no-store' })
      .then(async (response) => {
        const data = await response.json();
        if (!response.ok) throw new Error(data.message || 'Could not load Instagram connection status.');
        setInstagram(data);
      })
      .catch((cause) => setInstagramError(cause instanceof Error ? cause.message : 'Could not load Instagram connection status.'));
  }, []);

  async function disconnectInstagramAccount() {
    setInstagramBusy(true);
    setInstagramError('');
    setInstagramMessage('');
    try {
      const response = await fetch('/api/instagram/connection', { method: 'DELETE' });
      const data = await response.json();
      if (!response.ok) throw new Error(data.message || 'Could not disconnect Instagram.');
      setInstagram((current) => current ? { ...current, connected: false, needsReconnect: false, username: null, accountType: null, expiresAt: null } : current);
      setInstagramMessage('Instagram account disconnected.');
    } catch (cause) {
      setInstagramError(cause instanceof Error ? cause.message : 'Could not disconnect Instagram.');
    } finally {
      setInstagramBusy(false);
    }
  }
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
            <div className="setting-summary"><span>Accepted narration</span><strong>30–90 seconds</strong></div>
            <div className="setting-summary"><span>Resolution</span><strong>1080 × 1920</strong></div>
            <p className="fixed-format-note">The planner prefers 60–90 seconds. Narration under 30 seconds or over 90 seconds is rejected before voiceover when estimated from your script.</p>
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
              <div className="setting-summary"><span>LLM tokens</span><strong>{usage.llmTokens.toLocaleString('en-IN')}</strong></div>
              <div className="setting-summary"><span>ElevenLabs characters</span><strong>{usage.elevenlabsCharacters.toLocaleString('en-IN')}</strong></div>
              <div className="setting-summary"><span>Estimated cost</span><strong>{usage.estimatedCost === null ? usage.costEstimateStatus === 'empty' ? 'No provider usage' : usage.costEstimateStatus === 'partial' ? `Incomplete · jobs ${usage.costTrackedJobs}/${usage.generations}, prompt refinements ${usage.costTrackedPromptRequests}/${usage.promptRequests}, previews ${usage.costTrackedScriptPreviews}/${usage.scriptPreviews} tracked` : 'Rates not configured or usage incomplete' : `${usage.currency || 'USD'} ${usage.estimatedCost.toFixed(4)}`}</strong></div>
            </> : <p className="fixed-format-note">Usage report unavailable.</p>}
          </section>
        </aside>
      </form>

      <section className="settings-card instagram-settings-card">
        <div className="settings-card-heading"><div><span className="section-number">04</span><div><h2>Instagram publishing</h2><p>Connect a professional account to publish approved Reels automatically.</p></div></div></div>
        {instagram?.connected ? <>
          <div className="setting-summary"><span>Connected account</span><strong>@{instagram.username || 'Instagram professional account'}</strong></div>
          <div className="setting-summary"><span>Account type</span><strong>{instagram.accountType || 'Professional'}</strong></div>
          <p className="fixed-format-note">Publishing begins after an owner or reviewer approves a Reel. Videos are sent from private R2 storage through a temporary signed URL.</p>
          {isWorkspaceOwner && <button className="secondary-button" type="button" onClick={() => window.location.assign('/api/instagram/connect')} disabled={instagramBusy}>Reconnect Instagram</button>}
          {isWorkspaceOwner && <button className="secondary-button" type="button" onClick={() => void disconnectInstagramAccount()} disabled={instagramBusy}>{instagramBusy ? 'Disconnecting…' : 'Disconnect Instagram'}</button>}
        </> : <>
          <p className="fixed-format-note">Use an Instagram Business or Creator account and connect through Meta Unified Login. The app needs a Business Login for Business configuration with Instagram basic access and content publishing permission.</p>
          {instagram?.needsReconnect && <p className="fixed-format-note">The saved Instagram connection uses an older login flow. Reconnect it with the current Meta setup before publishing.</p>}
          {isWorkspaceOwner && <button className="primary-button" type="button" onClick={() => window.location.assign('/api/instagram/connect')} disabled={!instagram?.configured}>{instagram?.configured ? 'Connect Instagram' : 'Meta app setup required'}</button>}
          {!isWorkspaceOwner && <p className="fixed-format-note">Ask the workspace owner to connect Instagram.</p>}
        </>}
        {instagramMessage && <p className="saved-message" role="status">{instagramMessage}</p>}
        {instagramError && <div className="error-box" role="alert">{instagramError}</div>}
      </section>

      <footer className="page-footer">
        <span>Preferences apply to your account.</span>
        <span>Workspace usage is visible to active members.</span>
      </footer>
    </>
  );
}
