'use client';

import { useEffect, useState, type FormEvent } from 'react';
import Link from 'next/link';
import { DEFAULT_PREFERENCES, readPreferences, savePreferences, saveProject, type SavedProject } from '@/lib/client-storage';

type Voice = { voice_id: string; name: string; labels?: Record<string, string> };
type Reel = Omit<SavedProject, 'topic' | 'createdAt'>;

function SolarIllustration() {
  return (
    <svg className="solar-illustration" viewBox="0 0 300 520" role="img" aria-label="Illustration of sunlight reaching solar panels on a home">
      <rect width="300" height="520" fill="#dff2ff" />
      <circle cx="50" cy="110" r="31" fill="#ffca42" />
      <g stroke="#ffca42" strokeWidth="6" strokeLinecap="round">
        <path d="M50 63V48M50 172v-15M3 110h15M82 110h15M17 77l11 11M72 132l11 11M83 77 72 88M28 132l-11 11" />
      </g>
      <path d="M0 335c39-22 69-19 105 0 42-22 75-20 112 2 31-17 57-18 83-5v188H0z" fill="#a9d98d" />
      <path d="M0 385c48-18 89-15 131 5 53-28 104-23 169 4v126H0z" fill="#80bf69" />
      <path d="M67 275 163 206l106 69v129H67z" fill="#fff4dd" />
      <path d="m54 281 110-89 121 82-14 19-107-68-96 77z" fill="#b95635" />
      <path d="m95 269 65-48 83 56-9 49-103-1z" fill="#2d628e" />
      <g stroke="#c8e4f6" strokeWidth="2">
        <path d="m117 254 77 3M108 270l100 3M101 287l105 3M130 244l-19 65M157 246l-18 64M183 248l-15 64M207 251l-13 60" />
      </g>
      <rect x="91" y="319" width="35" height="53" rx="2" fill="#a9d4e8" />
      <rect x="220" y="320" width="27" height="32" rx="2" fill="#a9d4e8" />
      <path d="M0 420c40-14 65-9 99 1v99H0zM229 412c26-9 46-7 71 2v106h-71z" fill="#4e9d53" />
      <path d="M0 488h300v32H0z" fill="#4c9344" />
      <g stroke="#79b762" strokeWidth="4" strokeLinecap="round">
        <path d="M22 457v-22M35 464v-30M262 456v-25M280 460v-29" />
      </g>
    </svg>
  );
}

export default function Home() {
  const [topic, setTopic] = useState('Explain how solar panels work to a Class 10 student');
  const [voices, setVoices] = useState<Voice[]>([]);
  const [voiceId, setVoiceId] = useState('');
  const [audience, setAudience] = useState(DEFAULT_PREFERENCES.audience);
  const [tone, setTone] = useState(DEFAULT_PREFERENCES.tone);
  const [status, setStatus] = useState('Loading available voices…');
  const [busy, setBusy] = useState(false);
  const [reel, setReel] = useState<Reel | null>(null);
  const [error, setError] = useState('');

  useEffect(() => {
    const preferences = readPreferences();
    setAudience(preferences.audience);
    setTone(preferences.tone);

    fetch('/api/voices').then(async (response) => {
      const data = await response.json();
      if (!response.ok) throw new Error(data.error || 'Could not load voices.');
      const allVoices = data.voices as Voice[];
      setVoices(allVoices);
      const preferred = allVoices.find((voice) => voice.voice_id === preferences.defaultVoiceId);
      const recommended = allVoices.find((voice) => /india|indian/i.test(voice.name + ' ' + Object.values(voice.labels || {}).join(' ')));
      const selected = preferred || recommended || allVoices[0];
      setVoiceId(selected?.voice_id || '');
      setStatus(selected ? 'Suggested Indian voice selected.' : 'Choose a voice from your available ElevenLabs voices.');
    }).catch((cause: Error) => setStatus(cause.message));
  }, []);

  function handleVoiceChange(nextVoiceId: string) {
    setVoiceId(nextVoiceId);
    const preferences = readPreferences();
    savePreferences({ ...preferences, defaultVoiceId: nextVoiceId });
  }

  async function generate(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setBusy(true);
    setError('');
    setReel(null);
    setStatus('Creating your Reel. This can take a few minutes…');
    try {
      const response = await fetch('/api/generate', {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ topic, voiceId, audience, tone }),
      });
      const data = await response.json();
      if (!response.ok) throw new Error(data.error || 'Reel generation failed.');
      const result = data as Reel;
      setReel(result);
      const savedProject: SavedProject = { ...result, topic, createdAt: new Date().toISOString() };
      saveProject(savedProject);
      setStatus('Your Reel is ready to review.');
    } catch (cause) {
      const message = cause instanceof Error ? cause.message : 'Something went wrong.';
      setError(message);
      setStatus('Generation stopped.');
    } finally {
      setBusy(false);
    }
  }

  return (
    <>
      <section className="page-intro">
        <div className="eyebrow">EDUCATIONAL REELS</div>
        <h1>Make a lesson in minutes.</h1>
        <p>Turn a topic into a clear, narrated Reel for your class.</p>
      </section>

      <div className="editor-grid">
        <section className="editor-column" aria-labelledby="idea-heading">
          <div className="section-title">
            <span className="section-number">01</span>
            <div><h2 id="idea-heading">Start with an idea</h2><p>What should your Reel explain?</p></div>
          </div>

          <form className="prompt-form" onSubmit={generate}>
            <label htmlFor="topic">Topic or prompt</label>
            <textarea
              id="topic"
              value={topic}
              onChange={(event) => setTopic(event.target.value)}
              maxLength={800}
              required
              placeholder="For example, how do solar panels work?"
            />

            <div className="settings-row">
              <div className="field-group voice-field">
                <label htmlFor="voice">Narration voice</label>
                <select id="voice" value={voiceId} onChange={(event) => handleVoiceChange(event.target.value)} disabled={!voices.length}>
                  <option value="">Select a voice</option>
                  {voices.map((voice) => (
                    <option key={voice.voice_id} value={voice.voice_id}>
                      {voice.name}{voice.labels?.gender ? ' · ' + voice.labels.gender : ''}
                    </option>
                  ))}
                </select>
                <span>Choose an Indian male or female voice from your library.</span>
              </div>
              <div className="field-group duration-field">
                <span className="field-label">Length</span>
                <div className="static-select"><span>60–90 sec</span><span aria-hidden="true">⌄</span></div>
                <span>Portrait format · 9:16</span>
              </div>
            </div>

            <div className="generation-note">
              <span className="note-icon" aria-hidden="true">i</span>
              <span>We check the script length before generating the voiceover.</span>
            </div>

            <button className="generate-button" type="submit" disabled={busy || !voiceId || topic.trim().length < 4}>
              <span>{busy ? 'Creating your Reel…' : 'Generate Reel'}</span>
              {busy ? <span className="spinner" aria-hidden="true" /> : <span aria-hidden="true">↑</span>}
            </button>
            <p className="voice-status" role="status" aria-live="polite">{status}</p>
            {error && <div className="error-box" role="alert">{error}</div>}
          </form>

          {reel && reel.scenes?.length > 0 && (
            <section className="storyboard" aria-labelledby="storyboard-heading">
              <div className="storyboard-heading">
                <div><span className="section-number">02</span><h2 id="storyboard-heading">Storyboard</h2></div>
                <span className="scene-count">{reel.scenes.length} scenes</span>
              </div>
              <ol className="scene-list">
                {reel.scenes.map((scene, index) => (
                  <li key={scene.heading + '-' + index}>
                    <span className="scene-index">{String(index + 1).padStart(2, '0')}</span>
                    <div className="scene-copy"><strong>{scene.heading}</strong><span>{scene.onScreenText || scene.narration}</span></div>
                    <span className="scene-time">~{Math.max(1, Math.round(scene.endSeconds - scene.startSeconds))} sec</span>
                  </li>
                ))}
              </ol>
            </section>
          )}
        </section>

        <aside className="preview-column" aria-label="Reel preview">
          <div className="preview-heading">
            <div><span className="section-number">03</span><div><h2>Reel preview</h2><p>Portrait · 9:16</p></div></div>
            {reel && <span className="ready-pill">Ready to review</span>}
          </div>

          {reel ? (
            <div className="result">
              <video className="result-video" src={reel.videoUrl} controls playsInline />
              <div className="result-meta">
                <div><h3>{reel.title}</h3><span>{reel.durationSeconds}s · MP4 · 1080 × 1920</span></div>
                <div className="result-actions"><Link className="text-link" href={'/projects/' + reel.id}>Review project</Link><a className="download-button" href={reel.videoUrl} download>Download <span aria-hidden="true">↓</span></a></div>
              </div>
              <audio className="audio-player" controls src={reel.audioUrl} aria-label="Generated narration audio" />
              <details className="script-details"><summary>Read narration script</summary><p>{reel.script}</p></details>
            </div>
          ) : (
            <div className="preview-card">
              <div className="preview-reel">
                <SolarIllustration />
                <div className="sample-label">EXAMPLE PREVIEW</div>
                <div className="preview-title">How do solar panels work?</div>
                <div className="preview-caption">Sunlight becomes electricity.</div>
                <div className="preview-progress"><span /></div>
              </div>
              <p className="preview-footnote">{busy ? 'Preparing your script, voiceover and animation…' : 'Your generated Reel will appear here.'}</p>
            </div>
          )}
        </aside>
      </div>

      <footer className="page-footer">
        <span>Clear ideas. Thoughtful visuals. Made for learning.</span>
        <span>60–90 seconds&nbsp; · &nbsp;Vertical video</span>
      </footer>
    </>
  );
}


