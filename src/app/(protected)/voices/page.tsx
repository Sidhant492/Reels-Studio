'use client';

import { useEffect, useMemo, useState } from 'react';
import { useRouter } from 'next/navigation';
import { DEFAULT_PREFERENCES, type UserPreferences } from '@/lib/reel-types';
import { loadAccountPreferences } from '@/lib/legacy-preference-migration';

type Voice = { voice_id: string; name: string; labels?: Record<string, string>; category?: string };
type Filter = 'all' | 'female' | 'male';

export default function VoicesPage() {
  const router = useRouter();
  const [voices, setVoices] = useState<Voice[]>([]);
  const [defaultVoiceId, setDefaultVoiceId] = useState('');
  const [query, setQuery] = useState('');
  const [filter, setFilter] = useState<Filter>('all');
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [preferences, setPreferences] = useState<UserPreferences>(DEFAULT_PREFERENCES);
  const [savingVoiceId, setSavingVoiceId] = useState('');

  useEffect(() => {
    void fetch('/api/voices', { cache: 'no-store' }).then(async (voicesResponse) => {
      const voicesData = await voicesResponse.json();
      if (!voicesResponse.ok) throw new Error(voicesData.message || voicesData.error || 'Could not load voices.');
      const loadedVoices = voicesData.voices as Voice[];
      const loadedPreferences = await loadAccountPreferences(loadedVoices.map((voice) => voice.voice_id));
      setPreferences(loadedPreferences);
      setDefaultVoiceId(loadedPreferences.defaultVoiceId);
      setVoices(loadedVoices);
    }).catch((cause: Error) => setError(cause.message)).finally(() => setLoading(false));
  }, []);

  const filteredVoices = useMemo(() => voices.filter((voice) => {
    const gender = (voice.labels?.gender || '').toLowerCase();
    const matchesFilter = filter === 'all' || gender === filter;
    const searchable = (voice.name + ' ' + Object.values(voice.labels || {}).join(' ') + ' ' + (voice.category || '')).toLowerCase();
    return matchesFilter && (!query.trim() || searchable.includes(query.trim().toLowerCase()));
  }), [voices, filter, query]);

  async function useVoice(voiceId: string) {
    setSavingVoiceId(voiceId);
    setError('');
    try {
      const response = await fetch('/api/preferences', {
        method: 'PUT',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ ...preferences, defaultVoiceId: voiceId }),
      });
      const data = await response.json();
      if (!response.ok) throw new Error(data.message || 'Could not save this default voice.');
      setPreferences({ ...DEFAULT_PREFERENCES, ...data.preferences });
      setDefaultVoiceId(voiceId);
      router.push('/');
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : 'Could not save this default voice.');
    } finally {
      setSavingVoiceId('');
    }
  }

  return (
    <>
      <section className="page-intro">
        <div className="eyebrow">VOICE LIBRARY</div>
        <h1>Find the right voice.</h1>
        <p>Choose a natural Indian voice for the way you teach.</p>
      </section>

      <div className="voice-toolbar">
        <div className="filter-pills" role="group" aria-label="Filter voices">
          {(['all', 'female', 'male'] as Filter[]).map((item) => (
            <button key={item} className={filter === item ? 'filter-pill selected' : 'filter-pill'} type="button" onClick={() => setFilter(item)}>
              {item === 'all' ? 'All voices' : item[0].toUpperCase() + item.slice(1)}
            </button>
          ))}
        </div>
        <label className="search-box">
          <span className="sr-only">Search voices</span>
          <svg viewBox="0 0 24 24" aria-hidden="true"><circle cx="10.8" cy="10.8" r="6.2" /><path d="m15.5 15.5 4.2 4.2" /></svg>
          <input value={query} onChange={(event) => setQuery(event.target.value)} placeholder="Search voices" />
        </label>
      </div>

      {error ? <div className="error-box" role="alert">{error}</div> : null}
      {loading ? <div className="loading-state">Loading voices…</div> : null}

      {!loading && !error && filteredVoices.length ? (
        <div className="voice-grid">
          {filteredVoices.map((voice) => {
            const gender = voice.labels?.gender || 'Voice';
            const accent = voice.labels?.accent || 'Indian';
            const selected = voice.voice_id === defaultVoiceId;
            return (
              <article className="voice-card" key={voice.voice_id}>
                <div className="voice-avatar" aria-hidden="true">{gender.toLowerCase() === 'female' ? 'F' : gender.toLowerCase() === 'male' ? 'M' : 'V'}</div>
                <div className="voice-card-main">
                  <div className="voice-card-title"><h2>{voice.name}</h2>{selected && <span className="default-badge">Default</span>}</div>
                  <p>{accent} accent <span>·</span> {gender}</p>
                  <div className="voice-tags"><span>{gender}</span><span>{accent}</span>{voice.category && <span>{voice.category}</span>}</div>
                </div>
                <button className={selected ? 'secondary-button selected-voice' : 'secondary-button'} type="button" onClick={() => void useVoice(voice.voice_id)} disabled={Boolean(savingVoiceId)}>
                  {savingVoiceId === voice.voice_id ? 'Saving…' : selected ? 'Use this voice' : 'Make default'}
                </button>
              </article>
            );
          })}
        </div>
      ) : null}

      {!loading && !error && filteredVoices.length === 0 && (
        <section className="empty-state compact-empty">
          <h2>{voices.length ? 'No voices found.' : 'No configured voices yet.'}</h2>
          <p>{voices.length ? 'Try a different name or filter.' : 'Add your Indian voice IDs to the local environment file to see them here.'}</p>
        </section>
      )}

      <aside className="voice-note"><span>i</span><p>Voice choices come from the Indian male and female voice IDs configured for this ReelStudio prototype. Voice cloning is not enabled.</p></aside>
    </>
  );
}
