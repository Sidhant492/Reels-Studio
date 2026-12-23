'use client';

import { useEffect, useRef, useState, type FormEvent } from 'react';
import Link from 'next/link';
import { DEFAULT_PREFERENCES, type SavedProject } from '@/lib/reel-types';
import { loadAccountPreferences } from '@/lib/legacy-preference-migration';

type Voice = { voice_id: string; name: string; labels?: Record<string, string> };
type SceneVisualType = 'process' | 'cycle' | 'compare' | 'concept';
const SCENE_VISUAL_TYPES: SceneVisualType[] = ['process', 'cycle', 'compare', 'concept'];
type Reel = SavedProject;
type GenerationPayload = { topic: string; generationPrompt?: string; planPreviewId?: string; mode?: 'ai' | 'manual'; voiceId: string; audience: string; tone: string };
type ScriptPreview = {
  sceneEditsSaved?: boolean;
  previewId: string;
  expiresAt: string;
  topic: string;
  generationPrompt: string;
  audience: string;
  tone: string;
  mode: 'ai' | 'manual';
  preview: {
    title: string;
    script: string;
    scenes: Array<{ heading: string; narration: string; onScreenText: string; visualType: SceneVisualType; visualLabels: string[] }>;
    preflight: { scriptWordCount: number; estimatedDurationSeconds: number; targetWordRange: { min: number; max: number } };
  };
};
type PendingGeneration = { idempotencyKey: string; payload: GenerationPayload; jobId?: string; dispatchFailed?: boolean; scriptPreview?: ScriptPreview };
type PromptMessage = { id: string; role: 'assistant' | 'user'; content: string };

function isScriptPreview(value: unknown): value is ScriptPreview {
  if (!value || typeof value !== 'object') return false;
  const preview = value as Partial<ScriptPreview>;
  return typeof preview.previewId === 'string' && /^[0-9a-f]{24}$/i.test(preview.previewId)
    && typeof preview.expiresAt === 'string'
    && typeof preview.topic === 'string' && typeof preview.generationPrompt === 'string'
    && typeof preview.audience === 'string' && typeof preview.tone === 'string'
    && (preview.mode === 'ai' || preview.mode === 'manual')
    && !!preview.preview && typeof preview.preview.title === 'string' && typeof preview.preview.script === 'string'
    && Array.isArray(preview.preview.scenes)
    && preview.preview.scenes.every((scene) => scene && typeof scene.heading === 'string' && typeof scene.narration === 'string'
      && typeof scene.onScreenText === 'string' && SCENE_VISUAL_TYPES.includes(scene.visualType)
      && Array.isArray(scene.visualLabels) && scene.visualLabels.every((label) => typeof label === 'string'))
    && typeof preview.preview.preflight?.scriptWordCount === 'number'
    && typeof preview.preview.preflight?.estimatedDurationSeconds === 'number';
}

function scriptPreviewStorageKey() {
  const userId = document.querySelector<HTMLElement>('.app-shell')?.dataset.userId || 'unknown-user';
  return `reelstudio.script-preview.v1:${userId}`;
}

function readScriptPreview(): ScriptPreview | null {
  try {
    const raw = sessionStorage.getItem(scriptPreviewStorageKey());
    if (!raw) return null;
    const preview: unknown = JSON.parse(raw);
    return isScriptPreview(preview) && Date.parse(preview.expiresAt) > Date.now() ? preview : null;
  } catch {
    return null;
  }
}

function writeScriptPreview(value: ScriptPreview | null) {
  try {
    const key = scriptPreviewStorageKey();
    if (value) sessionStorage.setItem(key, JSON.stringify(value));
    else sessionStorage.removeItem(key);
  } catch {
    // The server-side preview remains available during this page session.
  }
}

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
    const dispatchFailed = value.dispatchFailed;
    if (typeof value.idempotencyKey !== 'string' || value.idempotencyKey.length < 16 || value.idempotencyKey.length > 128
      || !payload || typeof payload.topic !== 'string' || typeof payload.voiceId !== 'string'
      || typeof payload.audience !== 'string' || typeof payload.tone !== 'string'
      || (payload.mode !== undefined && payload.mode !== 'ai' && payload.mode !== 'manual')
      || (payload.planPreviewId !== undefined && (typeof payload.planPreviewId !== 'string' || !/^[0-9a-f]{24}$/i.test(payload.planPreviewId)))
      || (dispatchFailed !== undefined && typeof dispatchFailed !== 'boolean')
      || (jobId !== undefined && (typeof jobId !== 'string' || !/^[0-9a-f]{24}$/i.test(jobId)))) {
      sessionStorage.removeItem(pendingGenerationStorageKey());
      return null;
    }
    const scriptPreview = isScriptPreview(value.scriptPreview) ? value.scriptPreview : undefined;
    return {
      idempotencyKey: value.idempotencyKey,
      payload,
      ...(jobId ? { jobId } : {}),
      ...(dispatchFailed !== undefined ? { dispatchFailed } : {}),
      ...(scriptPreview ? { scriptPreview } : {}),
    };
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
  const [generationMode, setGenerationMode] = useState<'ai' | 'manual'>('ai');
  const [manualScript, setManualScript] = useState('');
  const [manualVisualPrompt, setManualVisualPrompt] = useState('');
  const [manualVisualType, setManualVisualType] = useState<'process' | 'cycle' | 'compare' | 'concept'>('concept');
  const [estimatedWordsPerMinute, setEstimatedWordsPerMinute] = useState<number | null>(null);
  const [workingPrompt, setWorkingPrompt] = useState('');
  const [promptMessages, setPromptMessages] = useState<PromptMessage[]>([]);
  const [promptFeedback, setPromptFeedback] = useState('');
  const [promptBusy, setPromptBusy] = useState(false);
  const [promptFinalized, setPromptFinalized] = useState(false);
  const [promptError, setPromptError] = useState('');
  const [scriptPreview, setScriptPreview] = useState<ScriptPreview | null>(null);
  const [sceneEditsDirty, setSceneEditsDirty] = useState(false);
  const [sceneEditsSaving, setSceneEditsSaving] = useState(false);
  const [sceneEditError, setSceneEditError] = useState('');
  const [previewBusy, setPreviewBusy] = useState(false);
  const [previewError, setPreviewError] = useState('');
  const [voices, setVoices] = useState<Voice[]>([]);
  const [voiceId, setVoiceId] = useState('');
  const [audience, setAudience] = useState(DEFAULT_PREFERENCES.audience);
  const [tone, setTone] = useState(DEFAULT_PREFERENCES.tone);
  const [status, setStatus] = useState('Loading available voices…');
  const [busy, setBusy] = useState(false);
  const [cancelBusy, setCancelBusy] = useState(false);
  const [retryingSameGeneration, setRetryingSameGeneration] = useState(false);
  const [pendingJobId, setPendingJobId] = useState<string | null>(null);
  const [dispatchRetryAvailable, setDispatchRetryAvailable] = useState(false);
  const [reel, setReel] = useState<Reel | null>(null);
  const [error, setError] = useState('');
  const pendingGenerationRef = useRef<PendingGeneration | null>(null);

  useEffect(() => {
    const pending = readPendingGeneration();
    const savedPreview = pending ? null : readScriptPreview();
    if (pending) {
      pendingGenerationRef.current = pending;
      setRetryingSameGeneration(true);
      setPendingJobId(pending.jobId || null);
      setDispatchRetryAvailable(pending.dispatchFailed === true);
      setTopic(pending.payload.topic);
      const pendingMode = pending.payload.mode || pending.scriptPreview?.mode || 'ai';
      setGenerationMode(pendingMode);
      if (pendingMode === 'manual' && pending.scriptPreview) {
        setManualScript(pending.scriptPreview.preview.script);
        setManualVisualPrompt(pending.scriptPreview.generationPrompt === pending.payload.topic ? '' : pending.scriptPreview.generationPrompt);
        const firstSceneType = pending.scriptPreview.preview.scenes[0]?.visualType;
        if (firstSceneType === 'process' || firstSceneType === 'cycle' || firstSceneType === 'compare' || firstSceneType === 'concept') setManualVisualType(firstSceneType);
      }
      setWorkingPrompt(pending.payload.generationPrompt || pending.payload.topic);
      setPromptFinalized(true);
      setPromptMessages([{ id: 'restored-final-prompt', role: 'assistant', content: 'This approved prompt is saved with your pending generation. Retrying will use the same request.' }]);
      setAudience(pending.payload.audience);
      setTone(pending.payload.tone);
      setVoiceId(pending.payload.voiceId);
      setScriptPreview(pending.scriptPreview || null);
      setSceneEditsDirty(pending.scriptPreview?.mode === 'manual' && pending.scriptPreview.sceneEditsSaved === false);
      setSceneEditError('');
      setStatus('A previous request may still be running. Retrying will reuse the same generation.');
    } else if (savedPreview) {
      setGenerationMode(savedPreview.mode);
      setScriptPreview(savedPreview);
      setSceneEditsDirty(savedPreview.mode === 'manual' && savedPreview.sceneEditsSaved === false);
      setSceneEditError('');
      setTopic(savedPreview.topic);
      setWorkingPrompt(savedPreview.generationPrompt);
      if (savedPreview.mode === 'manual') {
        setManualScript(savedPreview.preview.script);
        setManualVisualPrompt(savedPreview.generationPrompt === savedPreview.topic ? '' : savedPreview.generationPrompt);
        const firstSceneType = savedPreview.preview.scenes[0]?.visualType;
        if (firstSceneType === 'process' || firstSceneType === 'cycle' || firstSceneType === 'compare' || firstSceneType === 'concept') setManualVisualType(firstSceneType);
      }
      setPromptFinalized(true);
      setAudience(savedPreview.audience);
      setTone(savedPreview.tone);
    }

    void (async () => {
      try {
        const voicesResponse = await fetch('/api/voices', { cache: 'no-store' });
        const voicesData = await voicesResponse.json();
        if (!voicesResponse.ok) throw new Error(voicesData.message || voicesData.error || 'Could not load voices.');
        const allVoices = voicesData.voices as Voice[];
        setVoices(allVoices);
        if (typeof voicesData.estimatedWordsPerMinute === 'number'
          && Number.isFinite(voicesData.estimatedWordsPerMinute)
          && voicesData.estimatedWordsPerMinute >= 80
          && voicesData.estimatedWordsPerMinute <= 264) {
          setEstimatedWordsPerMinute(voicesData.estimatedWordsPerMinute);
        }
        const preferences = await loadAccountPreferences(allVoices.map((voice) => voice.voice_id));
        if (!pending && !savedPreview) {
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
      setDispatchRetryAvailable(false);
    };
    const scheduleCheck = () => {
      timer = setTimeout(() => void checkJob(), 15_000);
    };
    const updateDispatchRetry = (available: boolean) => {
      const pending = pendingGenerationRef.current;
      if (pending?.jobId === jobId) {
        const next = { ...pending, dispatchFailed: available };
        pendingGenerationRef.current = next;
        writePendingGeneration(next);
      }
      setDispatchRetryAvailable(available);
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
          clearScriptPreview();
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

        if (job.status === 'queued') {
          updateDispatchRetry(true);
          setStatus('This saved job is still queued. Retry dispatch after Inngest is connected; the same request key will be reused.');
        } else {
          updateDispatchRetry(false);
          setStatus(`Checking existing generation (${job.status || 'in progress'})…`);
        }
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

  function clearScriptPreview() {
    setScriptPreview(null);
    setPreviewError('');
    setSceneEditsDirty(false);
    setSceneEditsSaving(false);
    setSceneEditError('');
    writeScriptPreview(null);
  }

  function updateManualScene(index: number, changes: Partial<ScriptPreview['preview']['scenes'][number]>) {
    if (!scriptPreview || scriptPreview.mode !== 'manual' || retryingSameGeneration) return;
    const next: ScriptPreview = {
      ...scriptPreview,
      sceneEditsSaved: false,
      preview: {
        ...scriptPreview.preview,
        scenes: scriptPreview.preview.scenes.map((scene, sceneIndex) => sceneIndex === index ? { ...scene, ...changes } : scene),
      },
    };
    setScriptPreview(next);
    writeScriptPreview(next);
    setSceneEditsDirty(true);
    setSceneEditError('');
  }

  async function saveManualSceneEdits() {
    if (!scriptPreview || scriptPreview.mode !== 'manual' || !sceneEditsDirty || sceneEditsSaving) return;
    const scenes = scriptPreview.preview.scenes.map((scene) => ({
      heading: scene.heading.trim(),
      onScreenText: scene.onScreenText.trim(),
      visualType: scene.visualType,
      visualLabels: scene.visualLabels.map((label) => label.trim()).filter(Boolean),
    }));
    const invalidIndex = scenes.findIndex((scene) => scene.heading.length < 1 || scene.heading.length > 100
      || scene.onScreenText.length < 1 || scene.onScreenText.length > 160
      || !SCENE_VISUAL_TYPES.includes(scene.visualType)
      || (scene.visualType === 'compare' ? scene.visualLabels.length !== 2 : scene.visualLabels.length < 2 || scene.visualLabels.length > 4)
      || scene.visualLabels.some((label) => label.length < 1 || label.length > 60));
    if (invalidIndex >= 0) {
      const invalidScene = scenes[invalidIndex];
      const labelCount = invalidScene.visualType === 'compare' ? 'exactly 2 comparison labels' : '2–4 labels';
      setSceneEditError(`Scene ${invalidIndex + 1} needs a heading, on-screen text, a layout, and ${labelCount} of up to 60 characters.`);
      return;
    }

    setSceneEditsSaving(true);
    setSceneEditError('');
    try {
      const response = await fetch('/api/generate/preview', {
        method: 'PATCH',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ previewId: scriptPreview.previewId, scenes }),
      });
      const data = await response.json() as { message?: string; error?: string };
      if (!response.ok) throw new Error(data.message || data.error || 'Could not save scene edits.');
      const saved: ScriptPreview = { ...scriptPreview, sceneEditsSaved: true };
      setScriptPreview(saved);
      writeScriptPreview(saved);
      setSceneEditsDirty(false);
      setStatus('Scene visuals are saved. Your narration remains unchanged.');
    } catch (cause) {
      setSceneEditError(cause instanceof Error ? cause.message : 'Could not save scene edits. Try again.');
    } finally {
      setSceneEditsSaving(false);
    }
  }

  function resetPromptReview() {
    setWorkingPrompt('');
    setPromptMessages([]);
    setPromptFeedback('');
    setPromptFinalized(false);
    setPromptError('');
    clearScriptPreview();
  }

  function handleTopicChange(nextTopic: string) {
    setTopic(nextTopic);
    resetPromptReview();
  }

  async function refinePrompt(instruction = '') {
    const normalizedTopic = topic.trim();
    const feedback = instruction.trim();
    const currentPrompt = workingPrompt.trim();
    if (normalizedTopic.length < 4) {
      setPromptError('Enter at least 4 characters for your idea before preparing a prompt.');
      return;
    }
    if ((currentPrompt && feedback.length < 2) || (!currentPrompt && feedback)) {
      setPromptError('Add a short instruction about what you would like Gemini to change.');
      return;
    }

    setPromptBusy(true);
    setPromptError('');
    try {
      const response = await fetch('/api/prompts/refine', {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({
          topic: normalizedTopic,
          audience,
          tone,
          ...(currentPrompt ? { currentPrompt } : {}),
          ...(feedback ? { instruction: feedback } : {}),
        }),
      });
      const data = await response.json() as { prompt?: unknown; message?: unknown; error?: unknown };
      if (!response.ok || typeof data.prompt !== 'string' || typeof data.message !== 'string') {
        throw new Error(typeof data.message === 'string' ? data.message : typeof data.error === 'string' ? data.error : 'Could not update the prompt.');
      }

      setWorkingPrompt(data.prompt);
      setPromptFinalized(false);
      clearScriptPreview();
      setPromptMessages((current) => [
        ...current,
        ...(feedback ? [{ id: crypto.randomUUID(), role: 'user' as const, content: feedback }] : []),
        { id: crypto.randomUUID(), role: 'assistant', content: data.message as string },
      ]);
      setPromptFeedback('');
    } catch (cause) {
      setPromptError(cause instanceof Error ? cause.message : 'Gemini could not update the prompt. Try again.');
    } finally {
      setPromptBusy(false);
    }
  }

  async function previewScript() {
    if (generationMode === 'ai' && (!promptFinalized || workingPrompt.trim().length < 4)) {
      setPromptError('Finalize the creative prompt before preparing the narration preview.');
      return;
    }
    if (generationMode === 'manual' && manualScript.trim().length < 40) {
      setPreviewError('Enter the exact narration you want spoken (at least 40 characters).');
      return;
    }
    if (generationMode === 'manual' && manualVisualPrompt.trim().length > 0 && manualVisualPrompt.trim().length < 4) {
      setPreviewError('Write at least 4 characters for the visual direction, or leave it blank.');
      return;
    }
    setPreviewBusy(true);
    setPreviewError('');
    setStatus(generationMode === 'manual'
      ? 'Checking your narration length and preparing scene cards. No language model or voiceover will be used yet.'
      : 'Gemini is preparing your narration and storyboard. No voiceover or video will start yet.');
    try {
      const response = await fetch('/api/generate/preview', {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({
          topic: topic.trim(),
          generationPrompt: (generationMode === 'manual' ? manualVisualPrompt.trim() || topic.trim() : workingPrompt.trim()),
          audience,
          tone,
          mode: generationMode,
          ...(generationMode === 'manual' ? { script: manualScript, visualType: manualVisualType } : {}),
        }),
      });
      const data = await response.json() as { previewId?: unknown; expiresAt?: unknown; topic?: unknown; generationPrompt?: unknown; audience?: unknown; tone?: unknown; mode?: unknown; preview?: unknown; message?: unknown; error?: unknown };
      const received = {
        sceneEditsSaved: true,
        previewId: data.previewId,
        expiresAt: data.expiresAt,
        topic: data.topic,
        generationPrompt: data.generationPrompt,
        audience: data.audience,
        tone: data.tone,
        mode: data.mode,
        preview: data.preview,
      };
      if (!response.ok || !isScriptPreview(received)) {
        throw new Error(typeof data.message === 'string' ? data.message : typeof data.error === 'string' ? data.error : 'Could not prepare the script preview.');
      }
      setScriptPreview(received);
      writeScriptPreview(received);
      setSceneEditsDirty(false);
      setSceneEditError('');
      setReel(null);
      setError('');
      setStatus(generationMode === 'manual'
        ? 'Review your narration and the scene cards. This preview used no language model or voiceover.'
        : 'Review the exact narration and storyboard before generating the voiceover.');
    } catch (cause) {
      setPreviewError(cause instanceof Error ? cause.message : generationMode === 'manual' ? 'Could not prepare the manual script preview. Try again.' : 'Gemini could not prepare a script preview. Try again.');
      setStatus('Script preview could not be prepared.');
    } finally {
      setPreviewBusy(false);
    }
  }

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

  async function generate() {
    const approvedPreview = scriptPreview;
    if (!retryingSameGeneration && approvedPreview?.mode === 'manual' && sceneEditsDirty) {
      setSceneEditError('Save your scene edits before generating so the Reel uses the version shown here.');
      return;
    }
    if (!retryingSameGeneration && (!approvedPreview || !voiceId || (generationMode === 'ai' && (!promptFinalized || workingPrompt.trim().length < 4)))) {
      setPreviewError(!approvedPreview ? 'Prepare and review the narration preview before generating a Reel.' : !voiceId ? 'Choose a voice before generating the Reel.' : 'Review and finalize Gemini’s prompt before generating a Reel.');
      return;
    }
    setBusy(true);
    setError('');
    setReel(null);
    setStatus('Generating your approved narration as a Reel. This can take a few minutes…');

    let pending = pendingGenerationRef.current || readPendingGeneration();
    if (!pending) {
      pending = {
        idempotencyKey: crypto.randomUUID(),
        payload: {
          topic: topic.trim(),
          generationPrompt: approvedPreview?.generationPrompt || (generationMode === 'manual' ? manualVisualPrompt.trim() || topic.trim() : workingPrompt.trim()),
          planPreviewId: approvedPreview?.previewId,
          mode: generationMode,
          voiceId,
          audience,
          tone,
        },
        ...(approvedPreview ? { scriptPreview: approvedPreview } : {}),
      };
      pendingGenerationRef.current = pending;
      writePendingGeneration(pending);
    }

    const keepForSameAttempt = (jobId?: string, dispatchFailed = pending?.dispatchFailed || false) => {
      if (!pending) return;
      const next = { ...pending, ...(jobId ? { jobId } : {}), dispatchFailed };
      pending = next;
      pendingGenerationRef.current = next;
      writePendingGeneration(next);
      setPendingJobId(next.jobId || null);
      setRetryingSameGeneration(true);
      setDispatchRetryAvailable(dispatchFailed);
    };
    const clearAttempt = () => {
      pendingGenerationRef.current = null;
      writePendingGeneration(null);
      setPendingJobId(null);
      setRetryingSameGeneration(false);
      setDispatchRetryAvailable(false);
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
          keepForSameAttempt(typeof data.jobId === 'string' ? data.jobId : undefined, false);
          setError('This generation already exists. We’re checking its status and will show the Reel when it is ready.');
          setStatus(`Existing generation status: ${data.status || 'unknown'}.`);
        } else if (data.error === 'JOB_DISPATCH_FAILED' && typeof data.jobId === 'string') {
          keepForSameAttempt(data.jobId, true);
          setError('The generation is saved but Inngest could not queue it. After connecting Inngest, retry dispatch here; this reuses the saved job.');
          setStatus('Generation is waiting to be queued.');
        } else if (data.error === 'SCRIPT_PREVIEW_REQUIRED' || data.error === 'SCRIPT_PREVIEW_EXPIRED' || data.error === 'SCRIPT_PREVIEW_INVALID') {
          clearAttempt();
          clearScriptPreview();
          setPreviewError(data.message || 'Prepare a fresh script preview before creating the Reel.');
          setStatus('Prepare and review a fresh script preview to continue.');
        } else {
          const uncertainOutcome = [401, 403, 404, 408, 425, 429].includes(response.status) || response.status >= 500;
          if (uncertainOutcome) {
            keepForSameAttempt(typeof data.jobId === 'string' ? data.jobId : undefined);
            setError(data.message || data.error || 'The server could not confirm this request.');
            setStatus('Request outcome is uncertain. Retrying will reuse the same generation key.');
          } else {
            clearAttempt();
            setError(existingRequest && data.status === 'failed'
              ? 'The previous generation failed. Submit again to start a new generation.'
              : data.message || data.error || 'Reel generation failed.');
            setStatus('Generation stopped.');
          }
        }
        return;
      }

      if (response.status === 202 && typeof data.jobId === 'string') {
        keepForSameAttempt(data.jobId, false);
        setError('');
        setStatus('Your Reel is queued. We’ll show it here when generation is complete.');
        return;
      }

      clearAttempt();
      clearScriptPreview();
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

  function handleCreateSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (retryingSameGeneration || scriptPreview) void generate();
    else void previewScript();
  }

  function changeGenerationMode(mode: 'ai' | 'manual') {
    if (mode === generationMode) return;
    setGenerationMode(mode);
    setPromptError('');
    setPreviewError('');
    clearScriptPreview();
  }

  const manualWordCount = manualScript.trim() ? manualScript.trim().split(/\s+/).length : 0;
  const manualEstimatedDuration = estimatedWordsPerMinute
    ? Math.round((manualWordCount / estimatedWordsPerMinute) * 60)
    : null;

  return (
    <>
      <section className="page-intro">
        <div className="eyebrow">EDUCATIONAL REELS</div>
        <h1>Make a lesson in minutes.</h1>
        <p>Draft with AI or bring your exact narration, then create a clear, narrated Reel for your class.</p>
      </section>

      <div className="editor-grid">
        <section className="editor-column" aria-labelledby="idea-heading">
          <div className="section-title">
            <span className="section-number">01</span>
            <div><h2 id="idea-heading">Start with an idea</h2><p>What should your Reel explain?</p></div>
          </div>

          <form className="prompt-form" onSubmit={handleCreateSubmit}>
            <label htmlFor="topic">Starting idea</label>
            <textarea
              id="topic"
              value={topic}
              onChange={(event) => handleTopicChange(event.target.value)}
              disabled={busy || promptBusy || previewBusy || sceneEditsSaving || retryingSameGeneration}
              maxLength={800}
              required
              placeholder="For example, how do solar panels work?"
            />

            <div className="generation-mode-picker" role="group" aria-label="Choose how to prepare the narration">
              <button type="button" className={generationMode === 'ai' ? 'generation-mode-option active' : 'generation-mode-option'} onClick={() => changeGenerationMode('ai')} disabled={busy || previewBusy || sceneEditsSaving || retryingSameGeneration}>
                <strong>AI-assisted</strong><span>Draft narration with Gemini</span>
              </button>
              <button type="button" className={generationMode === 'manual' ? 'generation-mode-option active' : 'generation-mode-option'} onClick={() => changeGenerationMode('manual')} disabled={busy || previewBusy || sceneEditsSaving || retryingSameGeneration}>
                <strong>Use my script</strong><span>Skip Gemini for narration</span>
              </button>
            </div>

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
                <div className="static-select"><span>Preferred 60–90 sec</span><span aria-hidden="true">⌄</span></div>
                <span>30–90 sec accepted · Portrait format · 9:16</span>
              </div>
            </div>

            {generationMode === 'ai' ? <section className="prompt-workshop" aria-labelledby="prompt-workshop-title">
              <div className="prompt-workshop-heading">
                <div className="prompt-workshop-mark" aria-hidden="true">✦</div>
                <div>
                  <span className="prompt-workshop-kicker">GEMINI PROMPT REVIEW</span>
                  <h3 id="prompt-workshop-title">Shape the brief before you create</h3>
                  <p>Ask for a stronger hook, Indian context, or a different energy. No voiceover or video starts here.</p>
                </div>
                {promptFinalized && <span className="prompt-approved-pill">Finalized</span>}
              </div>

              {!workingPrompt ? (
                <div className="prompt-workshop-empty">
                  <p>Gemini will turn your idea, audience, and tone into a focused Reel prompt for you to review.</p>
                  <button
                    className="secondary-button prompt-workshop-button"
                    type="button"
                    onClick={() => void refinePrompt()}
                    disabled={promptBusy || previewBusy || busy || retryingSameGeneration || topic.trim().length < 4}
                  >
                    {promptBusy ? <><span className="small-spinner" aria-hidden="true" /> Drafting with Gemini…</> : 'Draft a prompt with Gemini'}
                  </button>
                </div>
              ) : (
                <>
                  <div className="prompt-message-list" role="log" aria-label="Prompt refinement conversation" aria-live="polite">
                    {promptMessages.map((message) => (
                      <div className={'prompt-message prompt-message-' + message.role} key={message.id}>
                        <span className="prompt-message-speaker">{message.role === 'assistant' ? 'Gemini' : 'You'}</span>
                        <p>{message.content}</p>
                      </div>
                    ))}
                    {promptBusy && <div className="prompt-message prompt-message-assistant prompt-thinking" role="status"><span className="small-spinner" aria-hidden="true" /> Gemini is refining your prompt…</div>}
                  </div>

                  <div className="prompt-editor-heading">
                    <label htmlFor="working-prompt">Working prompt</label>
                    <span>{workingPrompt.length}/800</span>
                  </div>
                  <textarea
                    className="working-prompt-editor"
                    id="working-prompt"
                    value={workingPrompt}
                    onChange={(event) => {
                      setWorkingPrompt(event.target.value);
                      setPromptFinalized(false);
                      clearScriptPreview();
                    }}
                    disabled={promptBusy || previewBusy || busy || retryingSameGeneration}
                    maxLength={800}
                    aria-describedby="working-prompt-help"
                  />
                  <p className="prompt-editor-help" id="working-prompt-help">Edit this brief or ask Gemini to revise it. Gemini will use it to draft the narration and scene plan for your review.</p>

                  {!promptFinalized ? (
                    <>
                      <div className="prompt-feedback">
                        <label htmlFor="prompt-feedback">What would you like to change?</label>
                        <textarea
                          className="prompt-feedback-editor"
                          id="prompt-feedback"
                          value={promptFeedback}
                          onChange={(event) => setPromptFeedback(event.target.value)}
                          disabled={promptBusy || previewBusy || busy || retryingSameGeneration}
                          maxLength={500}
                          placeholder="For example: Add a hook that feels familiar to Indian students and make the opening more energetic."
                        />
                        <div className="prompt-feedback-footer">
                          <span>{promptFeedback.length}/500</span>
                          <button
                            className="secondary-button prompt-workshop-button"
                            type="button"
                            onClick={() => void refinePrompt(promptFeedback)}
                            disabled={promptBusy || busy || retryingSameGeneration || promptFeedback.trim().length < 2}
                          >
                            {promptBusy ? <><span className="small-spinner" aria-hidden="true" /> Updating…</> : 'Ask Gemini to revise'}
                          </button>
                        </div>
                      </div>
                      <div className="prompt-workshop-actions">
                        <button className="prompt-reset-button" type="button" onClick={resetPromptReview} disabled={promptBusy || previewBusy || busy || retryingSameGeneration}>Start over</button>
                        <button
                          className="prompt-finalize-button"
                          type="button"
                          onClick={() => {
                            if (workingPrompt.trim().length >= 4) {
                              setPromptFinalized(true);
                              setPromptError('');
                            }
                          }}
                          disabled={promptBusy || previewBusy || busy || retryingSameGeneration || workingPrompt.trim().length < 4}
                        >
                          Finalize this prompt <span aria-hidden="true">✓</span>
                        </button>
                      </div>
                    </>
                  ) : (
                    <div className="prompt-finalized-state">
                      <span>Your creative brief is approved. Next, Gemini will draft the narration and scene plan for review.</span>
                      <button className="prompt-reset-button" type="button" onClick={() => { setPromptFinalized(false); clearScriptPreview(); }} disabled={busy || previewBusy || retryingSameGeneration}>Continue refining</button>
                    </div>
                  )}
                </>
              )}

              {promptError && <div className="error-box prompt-error" role="alert">{promptError}</div>}
            </section> : <section className="prompt-workshop manual-script-workshop" aria-labelledby="manual-script-title">
              <div className="prompt-workshop-heading">
                <div className="prompt-workshop-mark" aria-hidden="true">✎</div>
                <div>
                  <span className="prompt-workshop-kicker">MANUAL NARRATION</span>
                  <h3 id="manual-script-title">Bring your exact script</h3>
                  <p>Your text goes directly to the selected ElevenLabs voice. Gemini and OpenRouter are skipped.</p>
                </div>
              </div>

              <label htmlFor="manual-script">Exact narration to speak</label>
              <textarea
                className="manual-script-editor"
                id="manual-script"
                value={manualScript}
                onChange={(event) => {
                  setManualScript(event.target.value);
                  clearScriptPreview();
                }}
                disabled={busy || previewBusy || sceneEditsSaving || retryingSameGeneration}
                maxLength={10_000}
                required
                placeholder="Paste the narration exactly as you want it spoken. 30–90 seconds is accepted; 60–90 is preferred."
              />
              <div className="manual-script-meta">
                <span>{manualWordCount} words · {manualEstimatedDuration === null ? 'loading configured pace…' : `approx. ${manualEstimatedDuration} sec at ${estimatedWordsPerMinute} words/min`}</span>
                <span>{manualScript.length}/10,000 characters</span>
              </div>

              <div className="manual-visual-fields">
                <div className="field-group">
                  <label htmlFor="manual-visual-type">Scene layout</label>
                  <select id="manual-visual-type" value={manualVisualType} onChange={(event) => {
                    setManualVisualType(event.target.value as typeof manualVisualType);
                    clearScriptPreview();
                  }} disabled={busy || previewBusy || sceneEditsSaving || retryingSameGeneration}>
                    <option value="concept">Concept cards</option>
                    <option value="process">Process flow</option>
                    <option value="compare">Comparison</option>
                    <option value="cycle">Cycle</option>
                  </select>
                </div>
                <div className="field-group manual-visual-prompt-field">
                  <label htmlFor="manual-visual-prompt">Visual direction <span>optional</span></label>
                  <textarea
                    id="manual-visual-prompt"
                    value={manualVisualPrompt}
                    onChange={(event) => {
                      setManualVisualPrompt(event.target.value);
                      clearScriptPreview();
                    }}
                    disabled={busy || previewBusy || sceneEditsSaving || retryingSameGeneration}
                    maxLength={800}
                    placeholder="For example: clean diagrams, warm colors, and a memorable final takeaway."
                  />
                </div>
              </div>
              <p className="manual-render-note">Manual narration uses your selected diagram layout and labels derived from each narration segment. Your visual direction is saved with the Reel brief, but this mode does not call an AI model to interpret that free-form direction.</p>
            </section>}

            {scriptPreview && (
              <section className="script-preview" aria-labelledby="script-preview-title">
                <div className="script-preview-header">
                  <div>
                    <span className="prompt-workshop-kicker">{scriptPreview.mode === 'manual' ? 'MANUAL SCRIPT PREVIEW' : 'GEMINI SCRIPT PREVIEW'}</span>
                    <h3 id="script-preview-title">Review exactly what will be narrated</h3>
                    <p>{scriptPreview.mode === 'manual' ? 'Your narration is used as supplied. No language model was called for this preview. ElevenLabs and video rendering start only after you continue.' : 'This approved script and scene plan are saved and will be used as-is. ElevenLabs and video rendering start only after you continue.'}</p>
                  </div>
                  <span className="script-duration-chip">~{Math.round(scriptPreview.preview.preflight.estimatedDurationSeconds)} sec</span>
                </div>
                <div className="script-preview-meta">
                  <span>{scriptPreview.preview.preflight.scriptWordCount} words</span>
                  <span>{scriptPreview.preview.scenes.length} scenes</span>
                  <span>Accepted 30–90 sec · preferred 60–90</span>
                </div>
                <div className="script-preview-brief">
                  <strong>{scriptPreview.mode === 'manual' ? 'Visual direction / brief' : 'Creative prompt used'}</strong>
                  <p>{scriptPreview.generationPrompt}</p>
                </div>
                <div className="script-preview-copy">
                  <div className="script-preview-copy-heading"><strong>Exact narration</strong><span>This text is sent to voiceover</span></div>
                  <pre>{scriptPreview.preview.script}</pre>
                </div>
                <div className="script-preview-scenes">
                  <h4>Scene plan</h4>
                  <ol>
                    {scriptPreview.preview.scenes.map((scene, index) => {
                      const labels = scene.visualLabels.map((label) => label.trim()).filter(Boolean);
                      const editableLabels = Array.from({ length: scene.visualType === 'compare' ? 2 : 4 }, (_, labelIndex) => scene.visualLabels[labelIndex] || '');
                      return (
                        <li key={scene.heading + '-' + index} className={scriptPreview.mode === 'manual' ? 'manual-scene-card' : ''}>
                          <span className="scene-index">{String(index + 1).padStart(2, '0')}</span>
                          {scriptPreview.mode === 'manual' ? (
                            <div className="manual-scene-editor-content">
                              <div className="manual-scene-fields">
                                <label htmlFor={`manual-scene-${index}-heading`}>Scene heading
                                  <input id={`manual-scene-${index}-heading`} value={scene.heading} maxLength={100} disabled={sceneEditsSaving || retryingSameGeneration} onChange={(event) => updateManualScene(index, { heading: event.target.value })} />
                                </label>
                                <label htmlFor={`manual-scene-${index}-onscreen`}>On-screen text
                                  <textarea id={`manual-scene-${index}-onscreen`} value={scene.onScreenText} maxLength={160} rows={3} disabled={sceneEditsSaving || retryingSameGeneration} onChange={(event) => updateManualScene(index, { onScreenText: event.target.value })} />
                                </label>
                                <label htmlFor={`manual-scene-${index}-layout`}>Animation layout
                                  <select id={`manual-scene-${index}-layout`} value={scene.visualType} disabled={sceneEditsSaving || retryingSameGeneration} onChange={(event) => {
                                    const visualType = event.target.value as SceneVisualType;
                                    updateManualScene(index, { visualType, ...(visualType === 'compare' ? { visualLabels: scene.visualLabels.slice(0, 2) } : {}) });
                                  }}>
                                    <option value="concept">Concept map</option>
                                    <option value="process">Process flow</option>
                                    <option value="compare">Comparison</option>
                                    <option value="cycle">Cycle</option>
                                  </select>
                                </label>
                                <fieldset className="manual-scene-label-fields">
                                  <legend>Diagram labels <span>{scene.visualType === 'compare' ? '2 comparison blocks' : '2–4 short text blocks'}</span></legend>
                                  {editableLabels.map((label, labelIndex) => (
                                    <label key={labelIndex} htmlFor={`manual-scene-${index}-label-${labelIndex}`}>Label {labelIndex + 1}
                                      <input id={`manual-scene-${index}-label-${labelIndex}`} value={label} maxLength={60} disabled={sceneEditsSaving || retryingSameGeneration} onChange={(event) => {
                                        const nextLabels = [...editableLabels];
                                        nextLabels[labelIndex] = event.target.value;
                                        updateManualScene(index, { visualLabels: nextLabels });
                                      }} />
                                    </label>
                                  ))}
                                </fieldset>
                              </div>
                              <aside className={`manual-scene-live-preview manual-scene-live-preview-${scene.visualType}`} aria-label={`Scene ${index + 1} visual preview`}>
                                <span className="manual-scene-preview-kicker">Scene visual · {scene.visualType}</span>
                                <strong className="manual-scene-preview-heading">{scene.heading || 'Scene heading'}</strong>
                                <p className="manual-scene-preview-caption">{scene.onScreenText || 'On-screen text will appear here.'}</p>
                                <div className={`manual-scene-preview-labels manual-scene-preview-layout-${scene.visualType}`}>
                                  {(scene.visualType === 'compare' ? labels.slice(0, 2) : labels).map((label, labelIndex) => <span className={scene.visualType === 'concept' && labelIndex === 0 ? 'manual-scene-preview-core' : ''} key={labelIndex}>{label}</span>)}
                                  {!labels.length && <span>Add diagram labels</span>}
                                  {scene.visualType === 'compare' && <b className="manual-scene-preview-vs" aria-hidden="true">VS</b>}
                                  {scene.visualType === 'cycle' && <b className="manual-scene-preview-cycle-mark" aria-hidden="true">↻</b>}
                                </div>
                                <span className="manual-scene-preview-footnote">Text and labels shown · Motion is applied during video render</span>
                              </aside>
                              <details className="manual-scene-narration">
                                <summary>Scene narration · unchanged to preserve voice timing</summary>
                                <p>{scene.narration}</p>
                              </details>
                            </div>
                          ) : (
                            <div><strong>{scene.heading}</strong><span className="script-scene-onscreen">On screen: {scene.onScreenText}</span><p>{scene.narration}</p></div>
                          )}
                        </li>
                      );
                    })}
                  </ol>
                </div>
                {previewError && <div className="error-box prompt-error" role="alert">{previewError}</div>}
                {sceneEditError && <div className="error-box prompt-error" role="alert">{sceneEditError}</div>}
                <div className="script-preview-actions">
                  <button className="prompt-reset-button" type="button" onClick={() => { setPromptFinalized(false); clearScriptPreview(); }} disabled={busy || previewBusy || sceneEditsSaving || retryingSameGeneration}>{scriptPreview.mode === 'manual' ? 'Edit script & visuals' : 'Edit creative prompt'}</button>
                  {scriptPreview.mode === 'manual' && <button className="primary-button scene-save-button" type="button" onClick={() => void saveManualSceneEdits()} disabled={!sceneEditsDirty || sceneEditsSaving || busy || retryingSameGeneration}>{sceneEditsSaving ? 'Saving scenes…' : sceneEditsDirty ? 'Save scene edits' : 'Scene edits saved'}</button>}
                  <button className="secondary-button" type="button" onClick={() => void previewScript()} disabled={busy || previewBusy || sceneEditsSaving || retryingSameGeneration}>
                    {previewBusy ? 'Preparing…' : 'Generate a fresh preview'}
                  </button>
                </div>
              </section>
            )}
            {previewError && !scriptPreview && <div className="error-box prompt-error" role="alert">{previewError}</div>}

            <div className="generation-note">
              <span className="note-icon" aria-hidden="true">i</span>
              <span>{sceneEditsDirty ? 'Save your scene edits before continuing. The exact narration and voice timing stay unchanged.' : retryingSameGeneration ? 'Retrying uses the saved script preview and request key to avoid duplicate generation.' : scriptPreview ? 'The approved script is ready. Continuing starts the selected voiceover and video rendering.' : generationMode === 'manual' ? 'Check the narration duration and scene layout before using any ElevenLabs credits.' : promptFinalized ? 'Next, Gemini prepares the exact narration and storyboard. No voiceover or video starts during this preview.' : 'Review and finalize the creative prompt first.'}</span>
            </div>

            <button className="generate-button" type="submit" disabled={busy || previewBusy || sceneEditsSaving || (scriptPreview?.mode === 'manual' && sceneEditsDirty) || (Boolean(pendingJobId) && !dispatchRetryAvailable) || (!retryingSameGeneration && (scriptPreview ? !voiceId : generationMode === 'manual' ? manualScript.trim().length < 40 : (!promptFinalized || workingPrompt.trim().length < 4)))}>
              <span>{busy ? 'Queueing your Reel…' : previewBusy ? 'Preparing narration preview…' : dispatchRetryAvailable ? 'Retry queue dispatch' : pendingJobId ? 'Generation in progress' : retryingSameGeneration ? 'Retry same generation' : sceneEditsDirty ? 'Save scene edits before generating' : scriptPreview ? voiceId ? 'Generate Reel from this script' : 'Choose a voice to continue' : generationMode === 'manual' ? 'Check my script & scenes' : promptFinalized ? 'Preview narration & scenes' : 'Finalize your prompt to continue'}</span>
              {busy || previewBusy ? <span className="spinner" aria-hidden="true" /> : <span aria-hidden="true">↑</span>}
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
              <p className="preview-footnote">{promptBusy ? 'Gemini is preparing your prompt…' : busy ? 'Preparing your script, voiceover and animation…' : 'Your generated Reel will appear here.'}</p>
            </div>
          )}
        </aside>
      </div>

      <footer className="page-footer">
        <span>Clear ideas. Thoughtful visuals. Made for learning.</span>
        <span>30–90 sec accepted&nbsp; · &nbsp;Vertical video</span>
      </footer>
    </>
  );
}


