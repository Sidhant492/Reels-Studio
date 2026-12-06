'use client';

import Link from 'next/link';
import { useEffect, useState } from 'react';
import { useParams } from 'next/navigation';
import { readProjects, type SavedProject } from '@/lib/client-storage';

const existingSolarPreview: SavedProject = {
  id: 'sample',
  title: 'Solar panel explainer',
  topic: 'How solar panels turn sunlight into electricity',
  script: '',
  scenes: [],
  durationSeconds: 78.8,
  audioUrl: '/api/media/56dc6d42-baab-44f2-a6f7-744bb70619ab?kind=audio',
  videoUrl: '/api/media/56dc6d42-baab-44f2-a6f7-744bb70619ab?kind=video',
  createdAt: '',
};

function formattedDate(date: string) {
  const value = new Date(date);
  return Number.isNaN(value.getTime()) ? 'Date unavailable' : new Intl.DateTimeFormat('en-IN', { dateStyle: 'medium' }).format(value);
}

export default function ProjectReviewPage() {
  const params = useParams<{ id: string }>();
  const [project, setProject] = useState<SavedProject | null>(null);
  const [loaded, setLoaded] = useState(false);
  const [error, setError] = useState('');
  const [role, setRole] = useState('');
  const [reviewComment, setReviewComment] = useState('');
  const [reviewBusy, setReviewBusy] = useState(false);
  const [reviewError, setReviewError] = useState('');
  const [reviewMessage, setReviewMessage] = useState('');
  const isSample = params.id === 'sample';

  useEffect(() => {
    let cancelled = false;

    async function loadProject() {
      setRole(document.querySelector<HTMLElement>('.app-shell')?.dataset.role || '');
      setLoaded(false);
      setError('');
      if (params.id === 'sample') {
        setProject(existingSolarPreview);
        setLoaded(true);
        return;
      }

      try {
        const response = await fetch('/api/reels/' + encodeURIComponent(params.id), { cache: 'no-store' });
        const data = await response.json();
        if (!response.ok) throw new Error(data.message || data.error || 'Reel not found.');
        if (!cancelled) setProject(data.reel as SavedProject);
      } catch (cause) {
        const localProject = readProjects().find((item) => item.id === params.id);
        if (!cancelled) {
          setProject(localProject || null);
          setError(cause instanceof Error ? cause.message : 'Could not load this Reel.');
        }
      } finally {
        if (!cancelled) setLoaded(true);
      }
    }

    void loadProject();
    return () => { cancelled = true; };
  }, [params.id]);

  const canReview = role === 'owner' || role === 'reviewer';
  const reviewStatus = project?.review?.status || 'pending';
  const reviewable = project ? ['needs_review', 'ready'].includes(project.status || '') : false;
  const reviewStatusLabel = reviewStatus === 'approved'
    ? 'Approved'
    : reviewStatus === 'changes_requested'
      ? 'Changes requested'
      : 'Awaiting review';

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
          body: JSON.stringify({ decision, comment: reviewComment }),
        },
      );
      const data = await response.json();
      if (!response.ok) throw new Error(data.message || 'Could not save the review.');
      setProject({ ...project, status: data.reelStatus, review: data.review });
      setReviewComment('');
      setReviewMessage(decision === 'approve' ? 'Approval saved.' : 'Change request saved.');
    } catch (cause) {
      setReviewError(cause instanceof Error ? cause.message : 'Could not save the review.');
    } finally {
      setReviewBusy(false);
    }
  }
  return (
    <>
      <div className="breadcrumb-row"><Link href="/projects"><span aria-hidden="true">‹</span> All projects</Link><span>{isSample ? 'DESIGN PREVIEW' : 'REEL REVIEW'}</span></div>

      {!loaded ? (
        <div className="loading-state">Loading your Reel…</div>
      ) : project ? (
        <>
          {error && !isSample && <div className="legacy-content-note">Showing this browser’s saved copy because the workspace record could not be loaded.</div>}
          <section className="page-intro page-intro-row detail-intro">
            <div>
              <div className="eyebrow">{isSample ? 'DESIGN PREVIEW · EXISTING SOLAR REEL' : 'REEL REVIEW'}</div>
              <h1>{project.title}</h1>
              <p>{project.topic}</p>
            </div>
            <Link className="primary-link" href="/">Create another <span aria-hidden="true">↑</span></Link>
          </section>

          {!isSample && project.revisionId && (
            <section className="review-panel" aria-label="Revision review">
              <div className="review-panel-top">
                <div>
                  <div className="eyebrow">REVISION REVIEW</div>
                  <h2>{reviewStatusLabel}</h2>
                </div>
                <span className={'review-status-pill review-status-' + reviewStatus}>{reviewStatusLabel}</span>
              </div>
              {project.review?.comment && (
                <div className="review-saved-comment">
                  <strong>Reviewer note</strong>
                  <p>{project.review.comment}</p>
                  {project.review.reviewedAt && <span>Recorded {formattedDate(project.review.reviewedAt)}</span>}
                </div>
              )}
              {reviewStatus === 'pending' && canReview && reviewable && (
                <div className="review-controls">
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
              {reviewStatus === 'pending' && (!canReview || !reviewable) && (
                <p className="review-helper">An owner or reviewer can review this Reel after generation is complete.</p>
              )}
              {reviewMessage && <p className="review-success" role="status">{reviewMessage}</p>}
              {reviewError && <p className="auth-error" role="alert">{reviewError}</p>}
            </section>
          )}
          <div className="detail-grid">
            <section className="detail-media">
              <div className="detail-media-heading"><div><span className="section-number">01</span><div><h2>Video</h2><p>Portrait · 9:16 · {project.durationSeconds} sec</p></div></div></div>
              {project.videoUrl ? <video src={project.videoUrl} controls playsInline /> : <div className="project-media-unavailable">Video is not available for this Reel.</div>}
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
                  </li>
                ))}
              </ol>
            </section>
          )}
        </>
      ) : (
        <section className="empty-state">
          <h2>This Reel isn’t in your workspace.</h2>
          <p>Workspace Reels are stored in MongoDB and are only available to active workspace members.</p>
          <Link className="primary-link" href="/projects">Back to Projects</Link>
        </section>
      )}
    </>
  );
}
