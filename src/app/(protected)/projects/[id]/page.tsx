'use client';

import Link from 'next/link';
import { useEffect, useRef, useState } from 'react';
import { useParams, useRouter } from 'next/navigation';
import type { SavedProject } from '@/lib/reel-types';

function formattedDate(date: string) {
  const value = new Date(date);
  return Number.isNaN(value.getTime()) ? 'Date unavailable' : new Intl.DateTimeFormat('en-IN', { dateStyle: 'medium' }).format(value);
}

type SceneVisualEdit = {
  sceneId: string;
  heading: string;
  onScreenText: string;
  visualType: 'process' | 'cycle' | 'compare' | 'concept';
  visualLabels: string[];
};
type PendingRevisionRequest = { idempotencyKey: string; topic: string; jobId?: string; sceneEdit?: SceneVisualEdit };
type PendingRenderRetry = { idempotencyKey: string; jobId?: string };
type SceneEditForm = Omit<SceneVisualEdit, 'visualLabels'> & { visualLabelsText: string };

function renderRetryStorageKey(reelId: string) {
  const userId = document.querySelector<HTMLElement>('.app-shell')?.dataset.userId || 'unknown-user';
  return `reelstudio.pending-render-retry.v1:${userId}:${reelId}`;
}

function readPendingRenderRetry(reelId: string): PendingRenderRetry | null {
  try {
    const raw = sessionStorage.getItem(renderRetryStorageKey(reelId));
    if (!raw) return null;
    const value = JSON.parse(raw) as Partial<PendingRenderRetry>;
    if (typeof value.idempotencyKey !== 'string' || value.idempotencyKey.length < 16 || value.idempotencyKey.length > 128
      || (value.jobId !== undefined && (typeof value.jobId !== 'string' || !/^[0-9a-f]{24}$/i.test(value.jobId)))) {
      sessionStorage.removeItem(renderRetryStorageKey(reelId));
      return null;
    }
    return { idempotencyKey: value.idempotencyKey, ...(value.jobId ? { jobId: value.jobId } : {}) };
  } catch {
    return null;
  }
}

function writePendingRenderRetry(reelId: string, value: PendingRenderRetry | null) {
  try {
    const key = renderRetryStorageKey(reelId);
    if (value) sessionStorage.setItem(key, JSON.stringify(value));
    else sessionStorage.removeItem(key);
  } catch {
    // The in-memory ref still protects retries until this page is closed.
  }
}

function revisionRequestStorageKey(reelId: string) {
  const userId = document.querySelector<HTMLElement>('.app-shell')?.dataset.userId || 'unknown-user';
  return `reelstudio.pending-revision.v1:${userId}:${reelId}`;
}

function readPendingRevisionRequest(reelId: string): PendingRevisionRequest | null {
  try {
    const raw = sessionStorage.getItem(revisionRequestStorageKey(reelId));
    if (!raw) return null;
    const value = JSON.parse(raw) as Partial<PendingRevisionRequest>;
    const jobId = value.jobId;
    const edit = value.sceneEdit as Partial<SceneVisualEdit> | undefined;
    const validEdit = !edit || (
      typeof edit.sceneId === 'string' && /^scene-\d{1,2}$/.test(edit.sceneId)
      && typeof edit.heading === 'string' && edit.heading.length >= 1 && edit.heading.length <= 100
      && typeof edit.onScreenText === 'string' && edit.onScreenText.length >= 1 && edit.onScreenText.length <= 160
      && ['process', 'cycle', 'compare', 'concept'].includes(String(edit.visualType))
      && Array.isArray(edit.visualLabels) && edit.visualLabels.length >= 2 && edit.visualLabels.length <= 4
      && edit.visualLabels.every((label) => typeof label === 'string' && label.length >= 1 && label.length <= 60)
    );
    if (typeof value.idempotencyKey !== 'string' || value.idempotencyKey.length < 16 || value.idempotencyKey.length > 128
      || typeof value.topic !== 'string' || value.topic.length < 4 || value.topic.length > 800
      || (jobId !== undefined && (typeof jobId !== 'string' || !/^[0-9a-f]{24}$/i.test(jobId))) || !validEdit) {
      sessionStorage.removeItem(revisionRequestStorageKey(reelId));
      return null;
    }
    return {
      idempotencyKey: value.idempotencyKey,
      topic: value.topic,
      ...(jobId ? { jobId } : {}),
      ...(edit ? { sceneEdit: edit as SceneVisualEdit } : {}),
    };
  } catch {
    return null;
  }
}

function writePendingRevisionRequest(reelId: string, value: PendingRevisionRequest | null) {
  try {
    const key = revisionRequestStorageKey(reelId);
    if (value) sessionStorage.setItem(key, JSON.stringify(value));
    else sessionStorage.removeItem(key);
  } catch {
    // The in-memory ref still protects retries until this page is closed.
  }
}

export default function ProjectReviewPage() {
  const params = useParams<{ id: string }>();
  const router = useRouter();
  const [project, setProject] = useState<SavedProject | null>(null);
  const [loaded, setLoaded] = useState(false);
  const [error, setError] = useState('');
  const [role, setRole] = useState('');
  const [reviewComment, setReviewComment] = useState('');
  const [reviewBusy, setReviewBusy] = useState(false);
  const [reviewError, setReviewError] = useState('');
  const [reviewMessage, setReviewMessage] = useState('');
  const [instagramBusy, setInstagramBusy] = useState(false);
  const [instagramCaption, setInstagramCaption] = useState('');
  const [instagramError, setInstagramError] = useState('');
  const [revisionTopic, setRevisionTopic] = useState('');
  const [revisionBusy, setRevisionBusy] = useState(false);
  const [revisionCancelBusy, setRevisionCancelBusy] = useState(false);
  const [revisionPending, setRevisionPending] = useState(false);
  const [revisionJobId, setRevisionJobId] = useState<string | null>(null);
  const [revisionError, setRevisionError] = useState('');
  const [revisionMessage, setRevisionMessage] = useState('');
  const [sceneEditForm, setSceneEditForm] = useState<SceneEditForm | null>(null);
  const [sceneEditBusy, setSceneEditBusy] = useState(false);
  const [deleteBusy, setDeleteBusy] = useState(false);
  const [deleteError, setDeleteError] = useState('');
  const [generationStatus, setGenerationStatus] = useState('');
  const [renderRetryRequest, setRenderRetryRequest] = useState<PendingRenderRetry | null>(null);
  const [renderRetryBusy, setRenderRetryBusy] = useState(false);
  const [renderRetryError, setRenderRetryError] = useState('');
  const [renderRetryMessage, setRenderRetryMessage] = useState('');
  const pendingRevisionRef = useRef<PendingRevisionRequest | null>(null);
  const pendingRenderRetryRef = useRef<PendingRenderRetry | null>(null);
  useEffect(() => {
    let cancelled = false;
    pendingRevisionRef.current = null;
    pendingRenderRetryRef.current = null;
    setRenderRetryRequest(null);
    setRenderRetryError('');
    setRenderRetryMessage('');
    setRevisionPending(false);
    setRevisionJobId(null);
    setRevisionError('');
    setRevisionMessage('');

    async function loadProject() {
      setRole(document.querySelector<HTMLElement>('.app-shell')?.dataset.role || '');
      setLoaded(false);
      setError('');
      try {
        const response = await fetch('/api/reels/' + encodeURIComponent(params.id), { cache: 'no-store' });
        const data = await response.json();
        if (!response.ok) throw new Error(data.message || data.error || 'Reel not found.');
        if (!cancelled) {
          const loadedProject = data.reel as SavedProject;
          const pendingRevision = readPendingRevisionRequest(params.id);
          const pendingRenderRetry = readPendingRenderRetry(params.id);
          setProject(loadedProject);
          setInstagramCaption(loadedProject.instagramPublication?.caption || loadedProject.instagramCaption || loadedProject.title || loadedProject.topic || '');
          if (pendingRenderRetry) {
            pendingRenderRetryRef.current = pendingRenderRetry;
            setRenderRetryRequest(pendingRenderRetry);
          }
          if (pendingRevision) {
            pendingRevisionRef.current = pendingRevision;
            setRevisionTopic(pendingRevision.topic);
            if (pendingRevision.sceneEdit) setSceneEditForm({ ...pendingRevision.sceneEdit, visualLabelsText: pendingRevision.sceneEdit.visualLabels.join(', ') });
            setRevisionPending(true);
            setRevisionJobId(pendingRevision.jobId || null);
          } else {
            setRevisionTopic(loadedProject.topic);
            setRevisionJobId(null);
          }
        }
      } catch (cause) {
        if (!cancelled) {
          setProject(null);
          const pendingRevision = readPendingRevisionRequest(params.id);
          if (pendingRevision) {
            pendingRevisionRef.current = pendingRevision;
            setRevisionTopic(pendingRevision.topic);
            if (pendingRevision.sceneEdit) setSceneEditForm({ ...pendingRevision.sceneEdit, visualLabelsText: pendingRevision.sceneEdit.visualLabels.join(', ') });
            setRevisionPending(true);
            setRevisionJobId(pendingRevision.jobId || null);
          } else {
            setRevisionTopic('');
            setRevisionJobId(null);
          }
          setError(cause instanceof Error ? cause.message : 'Could not load this Reel.');
        }
      } finally {
        if (!cancelled) setLoaded(true);
      }
    }

    void loadProject();
    return () => { cancelled = true; };
  }, [params.id]);

  useEffect(() => {
    const status = project?.instagramPublication?.status;
    if (!project?.id || !['queued', 'processing', 'publishing'].includes(status || '')) return;
    let cancelled = false;
    let timer: ReturnType<typeof setTimeout> | null = null;

    async function refreshPublication() {
      try {
        const response = await fetch('/api/reels/' + encodeURIComponent(project!.id), { cache: 'no-store' });
        const data = await response.json() as { reel?: SavedProject };
        if (response.ok && data.reel && !cancelled) setProject(data.reel);
      } catch {
        // Keep polling through temporary request failures.
      }
      if (!cancelled) timer = setTimeout(() => void refreshPublication(), 8_000);
    }

    timer = setTimeout(() => void refreshPublication(), 8_000);
    return () => {
      cancelled = true;
      if (timer) clearTimeout(timer);
    };
  }, [project?.id, project?.instagramPublication?.status]);


  useEffect(() => {
    if (!revisionPending || !revisionJobId) return;

    const jobId = revisionJobId;
    const reelId = params.id;
    let cancelled = false;
    let timer: ReturnType<typeof setTimeout> | null = null;
    const isCurrentJob = () => pendingRevisionRef.current?.jobId === jobId;
    const clearPendingRequest = () => {
      if (!isCurrentJob()) return;
      pendingRevisionRef.current = null;
      writePendingRevisionRequest(reelId, null);
      setRevisionJobId(null);
      setRevisionPending(false);
    };
    const scheduleCheck = () => {
      timer = setTimeout(() => void checkJob(), 15_000);
    };

    async function refreshProject() {
      const response = await fetch('/api/reels/' + encodeURIComponent(reelId), { cache: 'no-store' });
      const data = await response.json() as { reel?: SavedProject };
      return response.ok ? data.reel || null : null;
    }

    async function checkJob() {
      try {
        const response = await fetch('/api/jobs/' + encodeURIComponent(jobId), { cache: 'no-store' });
        const data = await response.json() as { job?: { status?: string }; message?: string };
        if (cancelled || !isCurrentJob()) return;

        if (response.status === 404) {
          const updatedProject = await refreshProject().catch(() => null);
          if (cancelled || !isCurrentJob()) return;
          if (!updatedProject) {
            setRevisionError('The job is missing. Retrying the Reel status check…');
            scheduleCheck();
            return;
          }
          setProject(updatedProject);
          if (updatedProject.topic) setRevisionTopic(updatedProject.topic);
          clearPendingRequest();
          setSceneEditForm(null);
          setRevisionError(updatedProject?.status === 'failed'
            ? 'The previous job record was missing, so the Reel was marked failed. You can submit a new revision.'
            : 'The previous revision job could not be found. Refresh the Reel and retry if it is still awaiting changes.');
          return;
        }
        if (!response.ok || !data.job) throw new Error(data.message || 'Could not check revision status.');

        if (data.job.status === 'succeeded') {
          const updatedProject = await refreshProject();
          if (cancelled || !isCurrentJob()) return;
          if (!updatedProject) {
            scheduleCheck();
            return;
          }
          clearPendingRequest();
          setSceneEditForm(null);
          setProject(updatedProject);
          setRevisionTopic(updatedProject.topic || '');
          setRevisionError('');
          setRevisionMessage('New revision generated. It is ready for review.');
          return;
        }

        if (data.job.status === 'failed' || data.job.status === 'cancelled') {
          const updatedProject = await refreshProject().catch(() => null);
          if (cancelled || !isCurrentJob()) return;
          if (updatedProject) setProject(updatedProject);
          clearPendingRequest();
          setSceneEditForm(null);
          setRevisionError(`The previous revision ${data.job.status}. You can submit again to generate a new revision.`);
          return;
        }

        setRevisionMessage(`Revision status: ${data.job.status || 'in progress'}. Checking again shortly.`);
        scheduleCheck();
      } catch {
        if (!cancelled) scheduleCheck();
      }
    }

    setRevisionMessage('Checking the previous revision status…');
    void checkJob();
    return () => {
      cancelled = true;
      if (timer) clearTimeout(timer);
    };
  }, [params.id, revisionJobId, revisionPending]);

  useEffect(() => {
    if (!project || project.status !== 'generating' || !project.jobId || revisionPending) return;
    const currentProject = project;
    const jobId = currentProject.jobId!;
    const reelId = currentProject.id;
    let cancelled = false;
    let timer: ReturnType<typeof setTimeout> | null = null;

    async function refreshProject() {
      const response = await fetch('/api/reels/' + encodeURIComponent(reelId), { cache: 'no-store' });
      const data = await response.json() as { reel?: SavedProject };
      if (response.ok && data.reel && !cancelled) {
        if (data.reel.status !== currentProject.status || data.reel.updatedAt !== currentProject.updatedAt || data.reel.jobId !== currentProject.jobId) {
          setProject(data.reel);
        }
        if (data.reel.status !== 'generating') setGenerationStatus('');
      }
    }

    async function poll() {
      try {
        const response = await fetch('/api/jobs/' + encodeURIComponent(jobId), { cache: 'no-store' });
        const data = await response.json() as { job?: { status?: string; currentStep?: string | null; progress?: { completedSteps?: number; totalSteps?: number } } };
        if (cancelled) return;
        if (response.status === 404) {
          await refreshProject();
        } else if (response.ok && data.job && ['succeeded', 'failed', 'cancelled'].includes(data.job.status || '')) {
          await refreshProject();
        } else if (response.ok && data.job) {
          const progress = data.job.progress;
          setGenerationStatus(`Generation ${data.job.status || 'in progress'}${data.job.currentStep ? ` · ${data.job.currentStep.replaceAll('_', ' ')}` : ''}${progress ? ` · ${progress.completedSteps || 0}/${progress.totalSteps || 0} stages` : ''}`);
        }
      } catch {
        // The next poll recovers from transient network errors.
      }
      if (!cancelled) timer = setTimeout(() => void poll(), 15_000);
    }

    setGenerationStatus('Checking generation status…');
    void poll();
    return () => {
      cancelled = true;
      if (timer) clearTimeout(timer);
    };
  }, [project, revisionPending]);

  useEffect(() => {
    const pending = renderRetryRequest;
    if (!project || !pending?.jobId || project.jobId !== pending.jobId || project.status === 'generating') return;
    pendingRenderRetryRef.current = null;
    writePendingRenderRetry(project.id, null);
    setRenderRetryRequest(null);
    if (project.status === 'failed') {
      setRenderRetryError('Rendering failed again. Your saved narration is still available, so you can retry the render.');
      setRenderRetryMessage('');
    } else {
      setRenderRetryError('');
      setRenderRetryMessage('Video rendering completed using the saved narration.');
    }
  }, [project?.id, project?.jobId, project?.status, renderRetryRequest?.jobId]);

  const canReview = role === 'owner' || role === 'reviewer';
  const canGenerateRevision = role === 'owner' || role === 'editor';
  const canEditScenes = Boolean(project?.revisionId && canGenerateRevision && project.status !== 'generating' && !revisionPending && !revisionBusy && !sceneEditBusy);
  const reviewStatus = project?.review?.status || 'pending';
  const reviewable = project ? ['needs_review', 'ready'].includes(project.status || '') : false;
  const hasRequestedFeedback = reviewStatus === 'changes_requested'
    || Boolean(project?.latestChangeRequest && project.status === 'failed');
  const canRevise = Boolean(project && canGenerateRevision && hasRequestedFeedback
    && (project.status === 'draft' || project.status === 'failed' || (project.status === 'generating' && revisionPending)));
  const reviewerNote = project?.review?.comment
    || (['draft', 'failed', 'generating'].includes(project?.status || '') ? project?.latestChangeRequest : null);
  const reviewStatusLabel = project?.status === 'failed'
    ? 'Generation failed'
    : reviewStatus === 'approved'
    ? 'Approved'
    : reviewStatus === 'changes_requested'
      ? 'Changes requested'
      : 'Awaiting review';
  const reviewStatusClass = project?.status === 'failed' ? 'review-status-failed' : 'review-status-' + reviewStatus;

  async function submitReview(decision: 'approve' | 'request_changes') {
    if (!project?.revisionId) return;
    setReviewBusy(true);
    setReviewError('');
    setReviewMessage('');
    try {
      const response = await fetch(
        '/api/reels/' + encodeURIComponent(project.id) + '/revisions/' + encodeURIComponent(project.revisionId) + '/review',
        {
          method: 'POST',
          headers: { 'content-type': 'application/json' },
          body: JSON.stringify({ decision, comment: reviewComment, ...(decision === 'approve' ? { caption: instagramCaption } : {}) }),
        },
      );
      const data = await response.json();
      if (!response.ok) throw new Error(data.message || 'Could not save the review.');
      setProject({ ...project, instagramCaption: decision === 'approve' ? instagramCaption.trim() || project.title : project.instagramCaption, status: data.reelStatus, review: data.review, instagramPublication: data.instagramPublication || project.instagramPublication });
      if (data.instagramPublication?.caption) setInstagramCaption(data.instagramPublication.caption);
      setReviewComment('');
      const publishStatus = data.instagramStatus as string | null;
      setReviewMessage(decision !== 'approve' ? 'Change request saved.' : publishStatus === 'not_connected' ? 'Approved. Connect Instagram in Settings to publish this Reel.' : publishStatus === 'media_unavailable' ? 'Approved. Add compatible R2 video storage before publishing this Reel to Instagram.' : publishStatus === 'dispatch_failed' ? 'Approved. Instagram could not be queued; retry publishing below.' : data.instagramPublication?.status === 'published' ? 'Approved and published to Instagram.' : 'Approved. Publishing to Instagram has started.');
    } catch (cause) {
      setReviewError(cause instanceof Error ? cause.message : 'Could not save the review.');
    } finally {
      setReviewBusy(false);
    }
  }

  async function publishApprovedReel() {
    if (!project?.revisionId || !project.id || instagramBusy) return;
    setInstagramBusy(true);
    setInstagramError('');
    try {
      const response = await fetch('/api/instagram/publications', {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ reelId: project.id, revisionId: project.revisionId, caption: instagramCaption }),
      });
      const data = await response.json();
      if (!response.ok) throw new Error(data.message || data.error || 'Could not publish this Reel.');
      setProject({ ...project, instagramCaption: data.publication?.caption || project.instagramCaption, instagramPublication: data.publication || project.instagramPublication });
      if (data.publication?.caption) setInstagramCaption(data.publication.caption);
    } catch (cause) {
      setInstagramError(cause instanceof Error ? cause.message : 'Could not publish this Reel.');
    } finally {
      setInstagramBusy(false);
    }
  }
  async function retryVideoRender() {
    if (!project?.id || renderRetryBusy) return;
    let pending = pendingRenderRetryRef.current;
    if (!pending) {
      pending = { idempotencyKey: crypto.randomUUID() };
      pendingRenderRetryRef.current = pending;
      setRenderRetryRequest(pending);
      writePendingRenderRetry(project.id, pending);
    }
    setRenderRetryBusy(true);
    setRenderRetryError('');
    setRenderRetryMessage('');
    try {
      let response: Response;
      try {
        response = await fetch('/api/reels/' + encodeURIComponent(project.id) + '/render', {
          method: 'POST',
          headers: { 'Idempotency-Key': pending.idempotencyKey },
        });
      } catch {
        setRenderRetryError('Connection lost before the render retry was confirmed. Retry this same request.');
        return;
      }

      const data = await response.json().catch(() => ({})) as Record<string, any>;
      if (response.ok && typeof data.id === 'string' && typeof data.status === 'string') {
        pendingRenderRetryRef.current = null;
        writePendingRenderRetry(project.id, null);
        setRenderRetryRequest(null);
        setProject(data as SavedProject);
        setRenderRetryMessage('Video rendering completed using the saved narration.');
        return;
      }
      if (typeof data.jobId === 'string' && ['queued', 'running'].includes(String(data.status))) {
        pending = { ...pending, jobId: data.jobId };
        pendingRenderRetryRef.current = pending;
        setRenderRetryRequest(pending);
        writePendingRenderRetry(project.id, pending);
        setProject((current) => current ? { ...current, status: 'generating', jobId: data.jobId } : current);
        if (response.status === 202) {
          setRenderRetryMessage('Render retry queued. It will reuse the saved narration without calling ElevenLabs.');
        } else {
          setRenderRetryError(data.message || 'The render retry is saved. Retry this same request if it does not start.');
        }
        return;
      }
      if (response.status === 409 && data.status === 'failed') {
        pendingRenderRetryRef.current = null;
        writePendingRenderRetry(project.id, null);
        setRenderRetryRequest(null);
      }
      throw new Error(data.message || data.error || 'Could not retry video rendering.');
    } catch (cause) {
      setRenderRetryError(cause instanceof Error ? cause.message : 'Could not retry video rendering.');
    } finally {
      setRenderRetryBusy(false);
    }
  }

  async function cancelRevision() {
    if (!revisionJobId || revisionCancelBusy) return;
    setRevisionCancelBusy(true);
    setRevisionError('');
    try {
      const response = await fetch('/api/v1/jobs/' + encodeURIComponent(revisionJobId) + '/cancel', { method: 'POST' });
      const data = await response.json() as { error?: string | { message?: string } };
      if (!response.ok) {
        const message = typeof data.error === 'string' ? data.error : data.error?.message;
        throw new Error(message || 'Could not cancel this revision.');
      }
      setRevisionMessage('Cancellation requested. The current generation stage will stop before the next stage.');
    } catch (cause) {
      setRevisionError(cause instanceof Error ? cause.message : 'Could not cancel this revision.');
    } finally {
      setRevisionCancelBusy(false);
    }
  }

  async function deleteProject() {
    const publishedNote = project?.instagramPublication?.status === 'published'
      ? ' The post will remain on Instagram.'
      : '';
    if (!project || deleteBusy || !window.confirm(`Permanently delete “${project.title}” and its revisions and media?${publishedNote}`)) return;
    setDeleteBusy(true);
    setDeleteError('');
    try {
      const response = await fetch('/api/reels/' + encodeURIComponent(project.id), { method: 'DELETE' });
      const data = await response.json();
      if (!response.ok) throw new Error(data.message || data.error || 'Could not delete this Reel.');
      router.push('/projects');
      router.refresh();
    } catch (cause) {
      setDeleteError(cause instanceof Error ? cause.message : 'Could not delete this Reel.');
    } finally {
      setDeleteBusy(false);
    }
  }

  async function submitRevision() {
    if (!project || revisionBusy || sceneEditBusy) return;
    setRevisionBusy(true);
    setRevisionError('');
    setRevisionMessage('');
    let pending = pendingRevisionRef.current || readPendingRevisionRequest(project.id);
    if (!pending) {
      pending = { idempotencyKey: crypto.randomUUID(), topic: revisionTopic.trim() };
      pendingRevisionRef.current = pending;
      writePendingRevisionRequest(project.id, pending);
    }

    const keepRequest = (jobId?: string) => {
      if (!pending) return;
      const next = jobId ? { ...pending, jobId } : pending;
      pending = next;
      pendingRevisionRef.current = next;
      writePendingRevisionRequest(project.id, next);
      setRevisionJobId(next.jobId || null);
      setRevisionPending(true);
    };
    const clearRequest = () => {
      pendingRevisionRef.current = null;
      writePendingRevisionRequest(project.id, null);
      setRevisionJobId(null);
      setRevisionPending(false);
    };

    try {
      let response: Response;
      try {
        response = await fetch('/api/reels/' + encodeURIComponent(project.id) + '/regenerate', {
          method: 'POST',
          headers: { 'content-type': 'application/json', 'Idempotency-Key': pending.idempotencyKey },
          body: JSON.stringify({ topic: pending.topic }),
        });
      } catch {
        keepRequest();
        setRevisionError('We lost the connection before confirming this revision. Retry to check the same request.');
        return;
      }

      let data: Record<string, any>;
      try {
        data = await response.json() as Record<string, any>;
      } catch {
        keepRequest();
        setRevisionError('We could not read the server response. Retry to check the same revision request.');
        return;
      }

      if (!response.ok) {
        const existingRequest = response.status === 409 && data.error === 'GENERATION_ALREADY_EXISTS';
        if (existingRequest && data.status !== 'failed' && data.status !== 'cancelled') {
          keepRequest(typeof data.jobId === 'string' ? data.jobId : undefined);
          setRevisionMessage('This revision already exists. We’re checking its status and will refresh the Reel when it is ready.');
        } else if (data.error === 'JOB_DISPATCH_FAILED' && typeof data.jobId === 'string') {
          keepRequest(data.jobId);
          setRevisionError('The revision is saved but the workflow could not be queued. Retry to dispatch this same job.');
          setRevisionMessage('Revision is waiting to be queued.');
        } else {
          clearRequest();
          if (existingRequest && data.status === 'failed') {
            try {
              const refresh = await fetch('/api/reels/' + encodeURIComponent(project.id), { cache: 'no-store' });
              const latest = await refresh.json().catch(() => null);
              if (refresh.ok && latest?.reel) setProject(latest.reel as SavedProject);
            } catch {
              // Keep the failed response actionable even if refreshing the Reel is unavailable.
            }
          }
          setRevisionError(existingRequest && data.status === 'failed'
            ? 'The revision failed. You can submit again to create another revision.'
            : data.message || data.error || 'Could not generate the revised Reel.');
        }
        return;
      }

      if (response.status === 202 && typeof data.jobId === 'string') {
        keepRequest(data.jobId);
        setRevisionMessage('The revised Reel is queued. We’ll refresh it here when generation is complete.');
        return;
      }

      clearRequest();
      const updatedProject = data as SavedProject;
      setProject(updatedProject);
      setRevisionTopic(updatedProject.topic || pending.topic);
      setRevisionMessage('New revision generated. It is ready for review.');
    } finally {
      setRevisionBusy(false);
    }
  }

  function beginSceneEdit(scene: SavedProject['scenes'][number]) {
    if (!scene.sceneId || !canEditScenes || revisionBusy) return;
    setRevisionError('');
    setRevisionMessage('');
    setSceneEditForm({
      sceneId: scene.sceneId,
      heading: scene.heading,
      onScreenText: scene.onScreenText || '',
      visualType: (['process', 'cycle', 'compare', 'concept'].includes(scene.visualType || '') ? scene.visualType : 'concept') as SceneVisualEdit['visualType'],
      visualLabelsText: (scene.visualLabels || []).join(', '),
    });
  }

  function updateSceneEditForm(changes: Partial<SceneEditForm>) {
    setSceneEditForm((current) => current ? { ...current, ...changes } : current);
  }

  async function submitSceneEdit() {
    if (!project?.revisionId || !sceneEditForm || sceneEditBusy) return;
    setSceneEditBusy(true);
    setRevisionError('');
    setRevisionMessage('');
    const form = sceneEditForm;
    const sceneEdit: SceneVisualEdit = {
      sceneId: form.sceneId,
      heading: form.heading.trim(),
      onScreenText: form.onScreenText.trim(),
      visualType: form.visualType,
      visualLabels: form.visualLabelsText.split(',').map((label) => label.trim()).filter(Boolean),
    };
    if (sceneEdit.heading.length < 1 || sceneEdit.heading.length > 100 || sceneEdit.onScreenText.length < 1 || sceneEdit.onScreenText.length > 160
      || sceneEdit.visualLabels.length < 2 || sceneEdit.visualLabels.length > 4
      || sceneEdit.visualLabels.some((label) => label.length > 60)) {
      setRevisionError('Use a heading, on-screen caption, and 2–4 visual labels (each up to 60 characters).');
      setSceneEditBusy(false);
      return;
    }

    let pending = pendingRevisionRef.current || readPendingRevisionRequest(project.id);
    if (!pending) {
      pending = { idempotencyKey: crypto.randomUUID(), topic: project.topic || 'Scene visual revision', sceneEdit };
      pendingRevisionRef.current = pending;
      writePendingRevisionRequest(project.id, pending);
    } else if (!pending.sceneEdit) {
      setRevisionError('Another revision request is still pending. Finish or cancel it before editing a scene.');
      setSceneEditBusy(false);
      return;
    }
    const current = pending;
    const keepRequest = (jobId?: string) => {
      const next = { ...current, ...(jobId ? { jobId } : {}) };
      pendingRevisionRef.current = next;
      writePendingRevisionRequest(project.id, next);
      setRevisionJobId(next.jobId || null);
      setRevisionPending(true);
    };
    const clearRequest = () => {
      pendingRevisionRef.current = null;
      writePendingRevisionRequest(project.id, null);
      setRevisionJobId(null);
      setRevisionPending(false);
    };

    try {
      let response: Response;
      try {
        response = await fetch(
          `/api/v1/reels/${encodeURIComponent(project.id)}/revisions/${encodeURIComponent(project.revisionId)}/scenes/${encodeURIComponent(sceneEdit.sceneId)}/render`,
          {
            method: 'POST',
            headers: { 'content-type': 'application/json', 'Idempotency-Key': current.idempotencyKey },
            body: JSON.stringify({
              heading: current.sceneEdit?.heading || sceneEdit.heading,
              onScreenText: current.sceneEdit?.onScreenText || sceneEdit.onScreenText,
              visualType: current.sceneEdit?.visualType || sceneEdit.visualType,
              visualLabels: current.sceneEdit?.visualLabels || sceneEdit.visualLabels,
            }),
          },
        );
      } catch {
        keepRequest();
        setRevisionError('Connection lost before the scene render was confirmed. Retry this same scene request.');
        return;
      }

      const data = await response.json().catch(() => ({})) as Record<string, any>;
      if (response.status === 202 && typeof data.jobId === 'string') {
        keepRequest(data.jobId);
        setRevisionMessage('The visual-only revision is queued. The saved narration will be reused.');
        return;
      }
      if (response.status === 409 || response.status === 503) {
        const details = data.error?.details as Record<string, unknown> | undefined;
        const jobId = typeof details?.jobId === 'string' ? details.jobId : undefined;
        const status = typeof details?.status === 'string' ? details.status : '';
        if (jobId && ['queued', 'running'].includes(status)) {
          keepRequest(jobId);
          setRevisionMessage('This scene render already exists. We’re checking its status.');
          return;
        }
      }
      if (!response.ok) {
        clearRequest();
        const message = typeof data.error === 'string' ? data.error : data.error?.message;
        throw new Error(message || 'Could not queue the scene render.');
      }
      clearRequest();
      const updatedProject = (data.reel || data) as SavedProject;
      setProject(updatedProject);
      setSceneEditForm(null);
      setRevisionMessage('The edited scene is ready for review.');
    } catch (cause) {
      setRevisionError(cause instanceof Error ? cause.message : 'Could not save the scene revision.');
    } finally {
      setSceneEditBusy(false);
    }
  }
  return (
    <>
      <div className="breadcrumb-row"><Link href="/projects"><span aria-hidden="true">‹</span> All projects</Link><span>REEL REVIEW</span></div>

      {!loaded ? (
        <div className="loading-state">Loading your Reel…</div>
      ) : project ? (
        <>
          <section className="page-intro page-intro-row detail-intro">
            <div>
              <div className="eyebrow">REEL REVIEW</div>
              <h1>{project.title}</h1>
              <p>{project.topic}</p>
            </div>
            <div className="detail-actions">
              <Link className="primary-link" href="/">Create another <span aria-hidden="true">↑</span></Link>
              {canGenerateRevision && <button className="secondary-button" type="button" onClick={() => void deleteProject()} disabled={deleteBusy || project.status === 'generating'}>
                {deleteBusy ? 'Deleting…' : project.status === 'deleting' ? 'Finish deleting' : 'Delete Reel'}
              </button>}
            </div>
          </section>
          {project.status === 'deleting' && <div className="error-box" role="status">Deletion cleanup is pending. Use “Finish deleting” to retry it.</div>}
          {generationStatus && <div className="loading-state" role="status">{generationStatus}</div>}
          {deleteError && <div className="error-box" role="alert">{deleteError}</div>}

          {project.revisionId && (
            <section className="review-panel" aria-label="Revision review">
              <div className="review-panel-top">
                <div>
                  <div className="eyebrow">REVISION REVIEW</div>
                  <h2>{reviewStatusLabel}</h2>
                </div>
                <span className={'review-status-pill ' + reviewStatusClass}>{reviewStatusLabel}</span>
              </div>
              {reviewerNote && (
                <div className="review-saved-comment">
                  <strong>Latest reviewer note</strong>
                  <p>{reviewerNote}</p>
                  {project.review?.reviewedAt && <span>Recorded {formattedDate(project.review.reviewedAt)}</span>}
                </div>
              )}
              {reviewStatus === 'pending' && canReview && reviewable && (
                <div className="review-controls">
                  <label htmlFor="review-instagram-caption">Instagram caption <span>Text shown below the posted Reel · optional</span></label>
                  <textarea
                    id="review-instagram-caption"
                    value={instagramCaption}
                    onChange={(event) => setInstagramCaption(event.target.value)}
                    maxLength={2200}
                    disabled={reviewBusy}
                    placeholder="Leave blank to use the Reel title. You can add hashtags too."
                  />
                  <div className="instagram-caption-meta">{instagramCaption.length}/2,200 characters. This is the Instagram post caption, separate from subtitles inside the video.</div>
                  <label htmlFor="review-comment">Review note <span>Required when requesting changes</span></label>
                  <textarea
                    id="review-comment"
                    value={reviewComment}
                    onChange={(event) => setReviewComment(event.target.value)}
                    maxLength={1000}
                    disabled={reviewBusy}
                    placeholder="Add feedback for the next revision"
                  />
                  <div className="review-actions">
                    <button className="primary-button" type="button" onClick={() => void submitReview('approve')} disabled={reviewBusy}>
                      {reviewBusy ? 'Saving…' : 'Approve Reel'}
                    </button>
                    <button className="secondary-button" type="button" onClick={() => void submitReview('request_changes')} disabled={reviewBusy || !reviewComment.trim()}>
                      Request changes
                    </button>
                  </div>
                </div>
              )}
              {reviewStatus === 'pending' && (!canReview || !reviewable) && !canRevise && (
                <p className="review-helper">An owner or reviewer can review this Reel after generation is complete.</p>
              )}
              {canRevise && (
                <div className="review-controls revision-controls">
                  <label htmlFor="revision-topic">Update the Reel prompt <span>Reviewer feedback is included automatically</span></label>
                  <textarea
                    id="revision-topic"
                    value={revisionTopic}
                    onChange={(event) => setRevisionTopic(event.target.value)}
                    maxLength={800}
                    disabled={revisionBusy || revisionPending}
                    placeholder="Update the prompt or keep the original topic"
                  />
                  <p className="review-helper">This creates a new version and preserves the previous video and reviewer note.</p>
                  <div className="review-actions">
                    <button className="primary-button" type="button" onClick={() => void submitRevision()} disabled={revisionBusy || sceneEditBusy || Boolean(revisionJobId) || (!revisionPending && revisionTopic.trim().length < 4)}>
                      {revisionBusy ? 'Queueing revision…' : revisionJobId ? 'Revision in progress' : revisionPending ? 'Retry same revision' : 'Generate revised Reel'}
                    </button>
                    {revisionPending && revisionJobId && (
                      <button className="secondary-button" type="button" onClick={() => void cancelRevision()} disabled={revisionCancelBusy}>
                        {revisionCancelBusy ? 'Cancelling…' : 'Cancel revision'}
                      </button>
                    )}
                  </div>
                  {revisionMessage && <p className="review-success" role="status">{revisionMessage}</p>}
                  {revisionError && <p className="auth-error" role="alert">{revisionError}</p>}
                </div>
              )}
              {reviewStatus === 'approved' && project.status === 'ready' && (
                <div className="instagram-publication-panel">
                  <strong>Instagram publishing</strong>
                  {project.instagramPublication && project.instagramPublication.status !== 'failed' ? (
                    <div className="instagram-caption-saved"><strong>Instagram caption</strong><p>{project.instagramPublication.caption || project.instagramCaption || project.title}</p></div>
                  ) : canGenerateRevision ? (
                    <div className="instagram-caption-field">
                      <label htmlFor="approved-instagram-caption">Instagram caption <span>Optional · up to 2,200 characters</span></label>
                      <textarea
                        id="approved-instagram-caption"
                        value={instagramCaption}
                        onChange={(event) => setInstagramCaption(event.target.value)}
                        maxLength={2200}
                        disabled={instagramBusy}
                        placeholder="Leave blank to use the Reel title. You can add hashtags too."
                      />
                      <div className="instagram-caption-meta">{instagramCaption.length}/2,200 characters. This is the Instagram post caption, separate from subtitles inside the video.</div>
                    </div>
                  ) : null}
                  {project.instagramPublication?.status === 'published' ? <p className="review-success">Published{project.instagramPublication.publishedAt ? ` on ${formattedDate(project.instagramPublication.publishedAt)}` : ''}{project.instagramPublication.permalink ? <> · <a href={project.instagramPublication.permalink} target="_blank" rel="noreferrer">View Reel</a></> : ''}</p>
                    : project.instagramPublication?.status === 'uncertain' ? <p className="auth-error">{project.instagramPublication.errorMessage || 'Instagram may have accepted the post. Check the account before retrying.'}</p>
                    : project.instagramPublication?.status === 'failed' ? <>
                      <p className="auth-error">{project.instagramPublication.errorMessage || 'Instagram publishing failed.'}</p>
                      {canGenerateRevision && <button className="secondary-button" type="button" onClick={() => void publishApprovedReel()} disabled={instagramBusy}>{instagramBusy ? 'Queueing…' : 'Retry Instagram publishing'}</button>}
                    </>
                    : project.instagramPublication ? <p className="review-helper">Publishing is in progress. This panel updates when Instagram confirms the Reel.</p>
                    : <>
                      <p className="review-helper">Approved Reels publish automatically when Instagram is connected. You can also publish this approved revision now.</p>
                      <div className="review-actions">
                        {canGenerateRevision && <button className="primary-button" type="button" onClick={() => void publishApprovedReel()} disabled={instagramBusy}>{instagramBusy ? 'Queueing…' : 'Publish to Instagram'}</button>}
                        <Link className="secondary-button link-button" href="/settings">Instagram settings</Link>
                      </div>
                    </>}
                  {instagramError && <p className="auth-error" role="alert">{instagramError}</p>}
                </div>
              )}
              {reviewMessage && <p className="review-success" role="status">{reviewMessage}</p>}
              {reviewError && <p className="auth-error" role="alert">{reviewError}</p>}
            </section>
          )}
          <div className="detail-grid">
            <section className="detail-media">
              <div className="detail-media-heading"><div><span className="section-number">01</span><div><h2>Video</h2><p>Portrait · 9:16 · {project.durationSeconds} sec</p></div></div></div>
              {project.videoUrl ? <video src={project.videoUrl} controls playsInline /> : <div className="project-media-unavailable">Video is not available for this Reel.</div>}
              {canGenerateRevision && project.audioUrl && (project.status === 'failed' || (renderRetryRequest && (!renderRetryRequest.jobId || project.jobId === renderRetryRequest.jobId))) && (
                <div className="review-controls">
                  <p className="review-helper">Retry video rendering from the saved narration. Gemini and ElevenLabs will not be called.</p>
                  <div className="review-actions">
                    <button className="primary-button" type="button" onClick={() => void retryVideoRender()} disabled={renderRetryBusy}>
                      {renderRetryBusy ? 'Queueing render…' : renderRetryRequest ? 'Retry same render request' : 'Render video again'}
                    </button>
                  </div>
                  {renderRetryMessage && <p className="review-success" role="status">{renderRetryMessage}</p>}
                  {renderRetryError && <p className="auth-error" role="alert">{renderRetryError}</p>}
                </div>
              )}
            </section>

            <aside className="detail-info">
              <div className="detail-media-heading"><div><span className="section-number">02</span><div><h2>Narration</h2><p>Listen to the generated voiceover.</p></div></div></div>
              {project.audioUrl ? <audio className="detail-audio" src={project.audioUrl} controls aria-label="Generated narration" /> : <div className="legacy-content-note">No audio file is available.</div>}
              {project.script ? (
                <details className="detail-script" open>
                  <summary>Read the full script</summary>
                  <p>{project.script}</p>
                </details>
              ) : (
                <div className="legacy-content-note">Script and storyboard weren’t retained with this earlier render. New Reels save both for review.</div>
              )}
              <div className="detail-actions">
                {project.videoUrl && <a className="primary-button" href={project.videoUrl} download>Download video <span aria-hidden="true">↓</span></a>}
                {project.audioUrl && <a className="secondary-button link-button" href={project.audioUrl} download>Download audio</a>}
              </div>
              <div className="detail-created">{project.createdAt ? 'Created ' + formattedDate(project.createdAt) : 'Earlier local render'}</div>
            </aside>
          </div>

          {project.scenes?.length > 0 && (
            <section className="detail-storyboard">
              <div className="storyboard-heading">
                <div><span className="section-number">03</span><h2>Storyboard</h2></div>
                <span className="scene-count">{project.scenes.length} scenes</span>
              </div>
              <ol className="scene-list">
                {project.scenes.map((scene, index) => (
                  <li key={scene.sceneId || scene.heading + '-' + index}>
                    <span className="scene-index">{String(index + 1).padStart(2, '0')}</span>
                    <div className="scene-copy"><strong>{scene.heading}</strong><span>{scene.onScreenText || scene.narration}</span></div>
                    <span className="scene-time">~{Math.max(1, Math.round(scene.endSeconds - scene.startSeconds))} sec</span>
                    {canEditScenes && scene.sceneId && (
                      <button className="scene-edit-trigger" type="button" onClick={() => beginSceneEdit(scene)}>
                        {sceneEditForm?.sceneId === scene.sceneId ? 'Editing' : 'Edit visuals'}
                      </button>
                    )}
                    {sceneEditForm && sceneEditForm.sceneId === scene.sceneId && (
                      <div className="scene-edit-panel">
                        <label>Scene heading<input value={sceneEditForm.heading} maxLength={100} disabled={revisionPending} onChange={(event) => updateSceneEditForm({ heading: event.target.value })} /></label>
                        <label>On-screen caption<textarea value={sceneEditForm.onScreenText} maxLength={160} disabled={revisionPending} onChange={(event) => updateSceneEditForm({ onScreenText: event.target.value })} /></label>
                        <label>Visual layout<select value={sceneEditForm.visualType} disabled={revisionPending} onChange={(event) => updateSceneEditForm({ visualType: event.target.value as SceneVisualEdit['visualType'] })}>
                          <option value="process">Process</option><option value="cycle">Cycle</option><option value="compare">Compare</option><option value="concept">Concept</option>
                        </select></label>
                        <label>Visual labels <span>Separate labels with commas</span><input value={sceneEditForm.visualLabelsText} disabled={revisionPending} onChange={(event) => updateSceneEditForm({ visualLabelsText: event.target.value })} /></label>
                        <p className="review-helper">Narration and timing stay unchanged; only this visual storyboard is rendered again.</p>
                        <div className="review-actions">
                          <button className="secondary-button" type="button" onClick={() => setSceneEditForm(null)} disabled={sceneEditBusy || revisionPending}>Close</button>
                          <button className="primary-button" type="button" onClick={() => void submitSceneEdit()} disabled={sceneEditBusy || revisionBusy || Boolean(revisionJobId)}>
                            {sceneEditBusy ? 'Queueing…' : revisionPending ? 'Retry same scene render' : 'Render updated scene'}
                          </button>
                        </div>
                        {revisionMessage && revisionPending && pendingRevisionRef.current?.sceneEdit?.sceneId === scene.sceneId && <p className="review-success" role="status">{revisionMessage}</p>}
                        {revisionError && pendingRevisionRef.current?.sceneEdit?.sceneId === scene.sceneId && <p className="auth-error" role="alert">{revisionError}</p>}
                      </div>
                    )}
                  </li>
                ))}
              </ol>
            </section>
          )}
        </>
      ) : (
        <section className="empty-state">
          {error && <div className="error-box" role="alert">{error}</div>}
          <h2>This Reel isn’t in your workspace.</h2>
          <p>Workspace Reels are stored in MongoDB and are only available to active workspace members.</p>
          <Link className="primary-link" href="/projects">Back to Projects</Link>
        </section>
      )}
    </>
  );
}
