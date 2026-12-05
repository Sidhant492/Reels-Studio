'use client';

import Link from 'next/link';
import { useEffect, useMemo, useState } from 'react';
import { readProjects, type SavedProject } from '@/lib/client-storage';

export default function ProjectsPage() {
  const [projects, setProjects] = useState<SavedProject[]>([]);
  const [query, setQuery] = useState('');

  useEffect(() => setProjects(readProjects()), []);

  const filteredProjects = useMemo(() => {
    const normalized = query.trim().toLowerCase();
    return projects.filter((project) => !normalized || (project.title + ' ' + project.topic).toLowerCase().includes(normalized));
  }, [projects, query]);

  return (
    <>
      <section className="page-intro page-intro-row">
        <div>
          <div className="eyebrow">YOUR WORKSPACE</div>
          <h1>Your reels.</h1>
          <p>Every lesson you create, ready to revisit and share.</p>
        </div>
        <Link className="primary-link" href="/">Create a Reel <span aria-hidden="true">↑</span></Link>
      </section>

      <div className="page-toolbar">
        <div className="count-label"><strong>{projects.length}</strong> {projects.length === 1 ? 'Reel' : 'Reels'} <span>Saved in this browser for your account</span></div>
        <label className="search-box">
          <span className="sr-only">Search projects</span>
          <svg viewBox="0 0 24 24" aria-hidden="true"><circle cx="10.8" cy="10.8" r="6.2" /><path d="m15.5 15.5 4.2 4.2" /></svg>
          <input value={query} onChange={(event) => setQuery(event.target.value)} placeholder="Search your reels" />
        </label>
      </div>

      {filteredProjects.length ? (
        <div className="project-grid">
          {filteredProjects.map((project) => (
            <article className="project-card" key={project.id}>
              <div className="project-media">
                <video src={project.videoUrl} controls playsInline preload="metadata" aria-label={'Preview of ' + project.title} />
              </div>
              <div className="project-card-body">
                <div className="project-card-topline"><span className="format-chip">REEL · 9:16</span><span>{project.durationSeconds}s</span></div>
                <h2>{project.title}</h2>
                <p>{project.topic}</p>
                <div className="project-card-footer">
                  <span>{new Intl.DateTimeFormat('en-IN', { dateStyle: 'medium' }).format(new Date(project.createdAt))}</span>
                  <Link href={'/projects/' + project.id}>Review</Link><a href={project.videoUrl} download>Download <span aria-hidden="true">↓</span></a>
                </div>
              </div>
            </article>
          ))}
        </div>
      ) : (
        <section className="empty-state">
          <div className="empty-state-icon" aria-hidden="true"><svg viewBox="0 0 40 40"><rect x="8" y="5" width="24" height="30" rx="4" /><path d="M14 13h12M14 19h12M14 25h7" /></svg></div>
          <h2>{projects.length ? 'No reels match that search.' : 'Your first lesson is waiting.'}</h2>
          <p>{projects.length ? 'Try another topic or clear your search.' : 'Generated Reels will appear here so you can replay or download them.'}</p>
          {projects.length ? <button className="secondary-button" type="button" onClick={() => setQuery('')}>Clear search</button> : <><Link className="primary-link" href="/">Create your first Reel <span aria-hidden="true">↑</span></Link><Link className="text-link sample-project-link" href="/projects/sample">Preview an existing solar Reel</Link></>}
        </section>
      )}

      <p className="storage-note"><span aria-hidden="true">i</span> Project details are stored in this browser for your account. Video and audio files are streamed through workspace-protected routes.</p>
    </>
  );
}


