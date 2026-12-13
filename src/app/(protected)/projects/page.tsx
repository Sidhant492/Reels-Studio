'use client';

import Link from 'next/link';
import { useEffect, useMemo, useState } from 'react';
import { readLegacyProjectsForMigration, removeMigratedLegacyProjects } from '@/lib/legacy-project-migration';
import type { SavedProject } from '@/lib/reel-types';

type JobProgress = { currentStep: string | null; completedSteps: number; totalSteps: number };

export default function ProjectsPage() {
  const [projects, setProjects] = useState<SavedProject[]>([]);
  const [query, setQuery] = useState('');
  const [loading, setLoading] = useState(true);
  const [loadingMore, setLoadingMore] = useState(false);
  const [nextCursor, setNextCursor] = useState<string | null>(null);
  const [totalCount, setTotalCount] = useState(0);
  const [error, setError] = useState('');
  const [jobProgress, setJobProgress] = useState<Record<string, JobProgress>>({});

  useEffect(() => {
    let cancelled = false;

    async function loadProjects() {
      setLoading(true);
      setError('');
      try {
        const localProjects = readLegacyProjectsForMigration();
        if (localProjects.length) {
          for (let index = 0; index < localProjects.length; index += 50) {
            const batch = localProjects.slice(index, index + 50);
            try {
              const importResponse = await fetch('/api/reels/import', {
                method: 'POST',
                headers: { 'content-type': 'application/json' },
                body: JSON.stringify({ projects: batch }),
              });
              if (importResponse.ok) removeMigratedLegacyProjects(batch.map((project) => project.id));
              else {
                if (!cancelled) setError('Some older browser-saved Reels could not be moved into this workspace yet.');
                break;
              }
            } catch {
              if (!cancelled) setError('Some older browser-saved Reels could not be moved into this workspace yet.');
              break;
            }
          }
        }

        const response = await fetch('/api/reels?limit=50', { cache: 'no-store' });
        const data = await response.json();
        if (!response.ok) throw new Error(data.message || data.error || 'Could not load workspace Reels.');
        const workspaceProjects = data.reels as SavedProject[];
        if (!cancelled) {
          setProjects(workspaceProjects);
          setNextCursor(typeof data.nextCursor === 'string' ? data.nextCursor : null);
          setTotalCount(Number.isFinite(data.totalCount) ? data.totalCount : workspaceProjects.length);
        }
      } catch (cause) {
        if (!cancelled) {
          setError(cause instanceof Error ? cause.message : 'Could not load workspace Reels.');
          setProjects([]);
        }
      } finally {
        if (!cancelled) setLoading(false);
      }
    }

    void loadProjects();
    return () => { cancelled = true; };
  }, []);

  useEffect(() => {
    const runningProjects = projects.filter((project) => project.status === 'generating' && project.jobId);
    if (!runningProjects.length) return;

    let cancelled = false;
    let timer: ReturnType<typeof setTimeout> | null = null;

    async function refreshProject(project: SavedProject) {
      const response = await fetch('/api/reels/' + encodeURIComponent(project.id), { cache: 'no-store' });
      const data = await response.json() as { reel?: SavedProject };
      if (response.ok && data.reel && !cancelled) {
        setProjects((current) => {
          const previous = current.find((item) => item.id === project.id);
          if (previous && previous.status === data.reel!.status && previous.updatedAt === data.reel!.updatedAt) return current;
          return current.map((item) => item.id === project.id ? data.reel! : item);
        });
      }
    }

    async function poll() {
      await Promise.all(runningProjects.map(async (project) => {
        try {
          const response = await fetch('/api/jobs/' + encodeURIComponent(project.jobId!), { cache: 'no-store' });
          const data = await response.json() as { job?: { status?: string; currentStep?: string | null; progress?: { completedSteps?: number; totalSteps?: number } } };
          if (cancelled) return;
          if (response.status === 404) {
            await refreshProject(project).catch(() => undefined);
            return;
          }
          if (!response.ok || !data.job) return;
          if (['succeeded', 'failed', 'cancelled'].includes(data.job.status || '')) {
            await refreshProject(project).catch(() => undefined);
            return;
          }
          const next: JobProgress = {
            currentStep: data.job.currentStep || null,
            completedSteps: data.job.progress?.completedSteps || 0,
            totalSteps: data.job.progress?.totalSteps || 0,
          };
          setJobProgress((current) => {
            const old = current[project.id];
            if (old && old.currentStep === next.currentStep && old.completedSteps === next.completedSteps && old.totalSteps === next.totalSteps) return current;
            return { ...current, [project.id]: next };
          });
        } catch {
          // A later poll retries transient network and service errors.
        }
      }));
      if (!cancelled) timer = setTimeout(() => void poll(), 15_000);
    }

    void poll();
    return () => {
      cancelled = true;
      if (timer) clearTimeout(timer);
    };
  }, [projects]);

  async function loadOlderReels() {
    if (!nextCursor || loadingMore) return;
    setLoadingMore(true);
    setError('');
    try {
      const params = new URLSearchParams({ limit: '50', cursor: nextCursor });
      const response = await fetch(`/api/reels?${params.toString()}`, { cache: 'no-store' });
      const data = await response.json();
      if (!response.ok) throw new Error(data.message || data.error || 'Could not load older Reels.');
      const olderProjects = data.reels as SavedProject[];
      setProjects((current) => {
        const existingIds = new Set(current.map((project) => project.id));
        return [...current, ...olderProjects.filter((project) => !existingIds.has(project.id))];
      });
      setNextCursor(typeof data.nextCursor === 'string' ? data.nextCursor : null);
      setTotalCount(Number.isFinite(data.totalCount) ? data.totalCount : totalCount);
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : 'Could not load older Reels.');
    } finally {
      setLoadingMore(false);
    }
  }

  const filteredProjects = useMemo(() => {
    const normalized = query.trim().toLowerCase();
    return projects.filter((project) => !normalized || (project.title + ' ' + project.topic).toLowerCase().includes(normalized));
  }, [projects, query]);
  const displayTotal = Math.max(totalCount, projects.length);

  return (
    <>
      <section className="page-intro page-intro-row">
        <div>
          <div className="eyebrow">YOUR WORKSPACE</div>
          <h1>Your reels.</h1>
          <p>Every lesson your team creates, ready to revisit and share.</p>
        </div>
        <Link className="primary-link" href="/">Create a Reel <span aria-hidden="true">↑</span></Link>
      </section>

      {error && <div className="error-box" role="alert">{error}</div>}

      <div className="page-toolbar">
        <div className="count-label"><strong>{displayTotal}</strong> {displayTotal === 1 ? 'Reel' : 'Reels'} <span>{projects.length < displayTotal ? `${projects.length} loaded · Saved in this workspace` : 'Saved in this workspace'}</span></div>
        <label className="search-box">
          <span className="sr-only">Search projects</span>
          <svg viewBox="0 0 24 24" aria-hidden="true"><circle cx="10.8" cy="10.8" r="6.2" /><path d="m15.5 15.5 4.2 4.2" /></svg>
          <input value={query} onChange={(event) => setQuery(event.target.value)} placeholder="Search your reels" />
        </label>
      </div>

      {loading ? (
        <div className="loading-state">Loading workspace Reels…</div>
      ) : filteredProjects.length ? (
        <div className="project-grid">
          {filteredProjects.map((project) => (
            <article className="project-card" key={project.id}>
              <div className="project-media">
                {project.videoUrl ? (
                  <video src={project.videoUrl} controls playsInline preload="metadata" aria-label={'Preview of ' + project.title} />
                ) : (
                  <div className="project-media-unavailable">{project.status === 'generating' ? 'Generation in progress' : 'Video not available'}</div>
                )}
              </div>
              <div className="project-card-body">
                <div className="project-card-topline"><span className="format-chip">REEL · 9:16</span><span>{project.status === 'deleting' ? 'Deletion pending' : project.status === 'generating' ? `${jobProgress[project.id]?.currentStep?.replaceAll('_', ' ') || 'Queued'} · ${jobProgress[project.id]?.completedSteps || 0}/${jobProgress[project.id]?.totalSteps || 0} stages` : project.durationSeconds ? project.durationSeconds + 's' : project.status}</span></div>
                <h2>{project.title}</h2>
                <p>{project.topic}</p>
                <div className="project-card-footer">
              <span>{project.createdAt ? new Intl.DateTimeFormat('en-IN', { dateStyle: 'medium' }).format(new Date(project.createdAt)) : 'Date unavailable'}</span>
                  <Link href={'/projects/' + project.id}>Review</Link>
                  {project.videoUrl && <a href={project.videoUrl} download>Download <span aria-hidden="true">↓</span></a>}
                </div>
              </div>
            </article>
          ))}
        </div>
      ) : (
        <section className="empty-state">
          <div className="empty-state-icon" aria-hidden="true"><svg viewBox="0 0 40 40"><rect x="8" y="5" width="24" height="30" rx="4" /><path d="M14 13h12M14 19h12M14 25h7" /></svg></div>
          <h2>{projects.length ? 'No reels match that search.' : 'Your first lesson is waiting.'}</h2>
          <p>{projects.length ? 'Try another topic or clear your search.' : 'Generated Reels will be saved here for your workspace.'}</p>
          {projects.length ? <button className="secondary-button" type="button" onClick={() => setQuery('')}>Clear search</button> : <Link className="primary-link" href="/">Create your first Reel <span aria-hidden="true">↑</span></Link>}
        </section>
      )}

      {nextCursor && !loading && (
        <div className="load-more-row">
          <button className="secondary-button" type="button" onClick={loadOlderReels} disabled={loadingMore}>
            {loadingMore ? 'Loading older Reels…' : 'Load older Reels'}
          </button>
          <span>{projects.length} of {displayTotal} loaded</span>
        </div>
      )}

      <p className="storage-note"><span aria-hidden="true">i</span> Workspace Reels, preferences, revisions, and job reports are saved to your authenticated workspace.</p>
    </>
  );
}
