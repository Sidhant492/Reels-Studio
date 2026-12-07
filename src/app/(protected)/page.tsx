'use client';

import { useEffect, useRef, useState, type FormEvent } from 'react';
import Link from 'next/link';
import { DEFAULT_PREFERENCES, type SavedProject } from '@/lib/reel-types';
import { loadAccountPreferences } from '@/lib/legacy-preference-migration';

type Voice = { voice_id: string; name: string; labels?: Record<string, string> };
type Reel = SavedProject;
type GenerationPayload = { topic: string; voiceId: string; audience: string; tone: string };
type PendingGeneration = { idempotencyKey: string; payload: GenerationPayload; jobId?: string };

function pendingGenerationStorageKey() {
  const userId = document.querySelector<HTMLElement>('.app-shell')?.dataset.userId || 'unknown-user';
  return `reelstudio.pending-generation.v1:${userId}`;
}

function readPendingGeneration(): PendingGeneration | null {
  try {
    const raw = sessionStorage.getItem(pendingGenerationStorageKey());
    if (!raw) return null;
    const value = JSON.parse(raw) as Partial<PendingGeneration>;
    const payload = value.payload;
    const jobId = value.jobId;
    if (typeof value.idempotencyKey !== 'string' || value.idempotencyKey.length < 16 || value.idempotencyKey.length > 128
      || !payload || typeof payload.topic !== 'string' || typeof payload.voiceId !== 'string'
      || typeof payload.audience !== 'string' || typeof payload.tone !== 'string'
      || (jobId !== undefined && (typeof jobId !== 'string' || !/^[0-9a-f]{24}$/i.test(jobId)))) {
      sessionStorage.removeItem(pendingGenerationStorageKey());
      return null;
    }
    return { idempotencyKey: value.idempotencyKey, payload, ...(jobId ? { jobId } : {}) };
  } catch {
    return null;
  }
}

function writePendingGeneration(value: PendingGeneration | null) {
  try {
    const key = pendingGenerationStorageKey();
    if (value) sessionStorage.setItem(key, JSON.stringify(value));
    else sessionStorage.removeItem(key);
  } catch {
    // The in-memory ref still protects retries until this page is closed.
  }
}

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
  const [cancelBusy, setCancelBusy] = useState(false);
  const [retryingSameGeneration, setRetryingSameGeneration] = useState(false);
  const [pendingJobId, setPendingJobId] = useState<string | null>(null);
  const [reel, setReel] = useState<Reel | null>(null);
  const [error, setError] = useState('');
  const pendingGenerationRef = useRef<PendingGeneration | null>(null);

  useEffect(() => {
    const pending = readPendingGeneration();
    if (pending) {
      pendingGenerationRef.current = pending;
      setRetryingSameGeneration(true);
      setPendingJobId(pending.jobId || null);
      setTopic(pending.payload.topic);
      setAudience(pending.payload.audience);
      setTone(pending.payload.tone);
      setVoiceId(pending.payload.voiceId);
      setStatus('A previous request may still be running. Retrying will reuse the same generation.');
    }

    void (async () => {
      try {
        const voicesResponse = await fetch('/api/voices', { cache: 'no-store' });
        const voicesData = await voicesResponse.json();
        if (!voicesResponse.ok) throw new Error(voicesData.message || voicesData.error || 'Could not load voices.');
        const allVoices = voicesData.voices as Voice[];
        setVoices(allVoices);
        const preferences = await loadAccountPreferences(allVoices.map((voice) => voice.voice_id));
        if (!pending) {
          setAudience(preferences.audience || DEFAULT_PREFERENCES.audience);
          setTone(preferences.tone || DEFAULT_PREFERENCES.tone);
        }
        const preferred = allVoices.find((voice) => voice.voice_id === preferences.defaultVoiceId);
        const recommended = allVoices.find((voice) => /india|indian/i.test(voice.name + ' ' + Object.values(voice.labels || {}).join(' ')));
        const selected = preferred || recommended || allVoices[0];
        if (!pending) setVoiceId(selected?.voice_id || '');
        setStatus(pending
          ? 'A previous request may still be running. Retrying will reuse the same generation.'
          : selected ? 'Suggested Indian voice selected.' : 'Choose a voice from your available ElevenLabs voices.');
      } catch (cause) {
        if (!pending) setStatus(cause instanceof Error ? cause.message : 'Could not load generation settings.');
      }
    })();
  }, []);

  useEffect(() => {
    if (!retryingSameGeneration || !pendingJobId) return;

    const jobId = pendingJobId;
    let cancelled = false;
    let timer: ReturnType<typeof setTimeout> | null = null;
    const isCurrentJob = () => pendingGenerationRef.current?.jobId === jobId;
    const clearPendingAttempt = () => {
      if (!isCurrentJob()) return;
      pendingGenerationRef.current = null;
      writePendingGeneration(null);
      setPendingJobId(null);
      setRetryingSameGeneration(false);
    };
    const scheduleCheck = () => {
      timer = setTimeout(() => void checkJob(), 15_000);
    };

    async function checkJob() {
      try {
        const response = await fetch(`/api/jobs/${encodeURIComponent(jobId)}`, { cache: 'no-store' });
        const data = await response.json() as { job?: { status?: string; reelId?: string }; message?: string };
        if (cancelled || !isCurrentJob()) return;

        if (response.status === 404) {
          clearPendingAttempt();
          setError('The previous generation could not be found. Submit again to start a new generation.');
          setStatus('Previous generation is unavailable.');
          return;
        }
        if (!response.ok || !data.job) throw new Error(data.message || 'Could not check generation status.');

        const job = data.job;
        if (job.status === 'succeeded' && job.reelId) {
          const reelResponse = await fetch(`/api/reels/${encodeURIComponent(job.reelId)}`, { cache: 'no-store' });
          const reelData = await reelResponse.json() as { reel?: Reel };
          if (cancelled || !isCurrentJob()) return;
          if (!reelResponse.ok || !reelData.reel) {
            scheduleCheck();
            return;
          }

          clearPendingAttempt();
          setReel(reelData.reel);
          setError('');
          setStatus('Your Reel is ready to review.');
          return;
        }

        if (job.status === 'failed' || job.status === 'cancelled') {
          clearPendingAttempt();
          setError(`The previous generation ${job.status}. Submit again to start a new generation.`);
          setStatus('Generation stopped. You can start a new Reel.');
          return;
        }

        setStatus(`Checking existing generation (${job.status || 'in progress'})…`);
        scheduleCheck();
      } catch {
        if (!cancelled) scheduleCheck();
      }
    }

    setStatus('Checking the previous generation status…');
    void checkJob();
    return () => {
      cancelled = true;
      if (timer) clearTimeout(timer);
    };
  }, [pendingJobId, retryingSameGeneration]);

  function handleVoiceChange(nextVoiceId: string) {
    setVoiceId(nextVoiceId);
  }

  async function cancelGeneration() {
    if (!pendingJobId || cancelBusy) return;
    setCancelBusy(true);
    setError('');
    try {
      const response = await fetch(`/api/v1/jobs/${encodeURIComponent(pendingJobId)}/cancel`, { method: 'POST' });
      const data = await response.json() as { error?: string | { message?: string } };
      if (!response.ok) {
        const message = typeof data.error === 'string' ? data.error : data.error?.message;
        throw new Error(message || 'Could not cancel this generation.');
      }
      setStatus('Cancellation requested. The current generation stage will stop before the next stage.');
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : 'Could not cancel this generation.');
    } finally {
      setCancelBusy(false);
    }
  }

  async function generate(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setBusy(true);
    setError('');
    setReel(null);
    setStatus('Creating your Reel. This can take a few minutes…');

    let pending = pendingGenerationRef.current || readPendingGeneration();
    if (!pending) {
      pending = {
        idempotencyKey: crypto.randomUUID(),
        payload: { topic: topic.trim(), voiceId, audience, tone },
      };
      pendingGenerationRef.current = pending;
      writePendingGeneration(pending);
    }

    const keepForSameAttempt = (jobId?: string) => {
      if (!pending) return;
      const next = jobId ? { ...pending, jobId } : pending;
      pending = next;
      pendingGenerationRef.current = next;
      writePendingGeneration(next);
      setPendingJobId(next.jobId || null);
      setRetryingSameGeneration(true);
    };
    const clearAttempt = () => {
      pendingGenerationRef.current = null;
      writePendingGeneration(null);
      setPendingJobId(null);
      setRetryingSameGeneration(false);
    };

    try {
      let response: Response;
      try {
        response = await fetch('/api/generate', {
          method: 'POST',
          headers: { 'content-type': 'application/json', 'Idempotency-Key': pending.idempotencyKey },
          body: JSON.stringify(pending.payload),
        });
      } catch {
        keepForSameAttempt();
        setError('We lost the connection before confirming the result. Retry to check the same generation; this will not create a second job.');
        setStatus('Generation result is unconfirmed.');
        return;
      }

      let data: Record<string, any>;
      try {
        data = await response.json() as Record<string, any>;
      } catch {
        keepForSameAttempt();
        setError('We could not read the server response. Retry to check the same generation; this will not create a second job.');
        setStatus('Generation result is unconfirmed.');
        return;
      }

      if (!response.ok) {
        const existingRequest = response.status === 409 && data.error === 'GENERATION_ALREADY_EXISTS';
        if (existingRequest && data.status !== 'failed' && data.status !== 'cancelled') {
          keepForSameAttempt(typeof data.jobId === 'string' ? data.jobId : undefined);
          setError('This generation already exists. We’re checking its status and will show the Reel when it is ready.');
          setStatus(`Existing generation status: ${data.status || 'unknown'}.`);
        } else if (data.error === 'JOB_DISPATCH_FAILED' && typeof data.jobId === 'string') {
          keepForSameAttempt(data.jobId);
          setError('The generation is saved but the workflow could not be queued. Retry to dispatch this same job.');
          setStatus('Generation is waiting to be queued.');
        } else {
          clearAttempt();
          setError(existingRequest && data.status === 'failed'
            ? 'The previous generation failed. Submit again to start a new generation.'
            : data.message || data.error || 'Reel generation failed.');
          setStatus('Generation stopped.');
        }
        return;
      }

      if (response.status === 202 && typeof data.jobId === 'string') {
        keepForSameAttempt(data.jobId);
        setError('');
        setStatus('Your Reel is queued. We’ll show it here when generation is complete.');
        return;
      }

      clearAttempt();
      setReel(data as Reel);
      setStatus('Your Reel is ready to review.');
    } catch {
      keepForSameAttempt();
      setError('We could not confirm the generation result. Retry to check the same request.');
      setStatus('Generation result is unconfirmed.');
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
              disabled={busy || retryingSameGeneration}
              maxLength={800}
              required
              placeholder="For example, how do solar panels work?"
            />

            <div className="settings-row">
              <div className="field-group voice-field">
                <label htmlFor="voice">Narration voice</label>
                <select id="voice" value={voiceId} onChange={(event) => handleVoiceChange(event.target.value)} disabled={!voices.length || busy || retryingSameGeneration}>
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
              <span>{retryingSameGeneration ? 'Retrying uses the original prompt and request key to avoid duplicate generation.' : 'We check the script length before generating the voiceover.'}</span>
            </div>

            <button className="generate-button" type="submit" disabled={busy || Boolean(pendingJobId) || (!retryingSameGeneration && (!voiceId || topic.trim().length < 4))}>
              <span>{busy ? 'Queueing your Reel…' : pendingJobId ? 'Generation in progress' : retryingSameGeneration ? 'Retry same generation' : 'Generate Reel'}</span>
              {busy ? <span className="spinner" aria-hidden="true" /> : <span aria-hidden="true">↑</span>}
            </button>
            {retryingSameGeneration && pendingJobId && (
              <button className="secondary-button link-button" type="button" onClick={() => void cancelGeneration()} disabled={cancelBusy}>
                {cancelBusy ? 'Cancelling…' : 'Cancel generation'}
              </button>
            )}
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


