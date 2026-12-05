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
  const isSample = params.id === 'sample';

  useEffect(() => {
    const saved = readProjects().find((item) => item.id === params.id);
    setProject(saved || (params.id === 'sample' ? existingSolarPreview : null));
    setLoaded(true);
  }, [params.id]);

  return (
    <>
      <div className="breadcrumb-row"><Link href="/projects"><span aria-hidden="true">‹</span> All projects</Link><span>{isSample ? 'DESIGN PREVIEW' : 'REEL REVIEW'}</span></div>

      {!loaded ? (
        <div className="loading-state">Loading your Reel…</div>
      ) : project ? (
        <>
          <section className="page-intro page-intro-row detail-intro">
            <div>
              <div className="eyebrow">{isSample ? 'DESIGN PREVIEW · EXISTING SOLAR REEL' : 'REEL REVIEW'}</div>
              <h1>{project.title}</h1>
              <p>{project.topic}</p>
            </div>
            <Link className="primary-link" href="/">Create another <span aria-hidden="true">↑</span></Link>
          </section>

          <div className="detail-grid">
            <section className="detail-media">
              <div className="detail-media-heading"><div><span className="section-number">01</span><div><h2>Video</h2><p>Portrait · 9:16 · {project.durationSeconds} sec</p></div></div></div>
              <video src={project.videoUrl} controls playsInline />
            </section>

            <aside className="detail-info">
              <div className="detail-media-heading"><div><span className="section-number">02</span><div><h2>Narration</h2><p>Listen to the generated voiceover.</p></div></div></div>
              <audio className="detail-audio" src={project.audioUrl} controls aria-label="Generated narration" />
              {project.script ? (
                <details className="detail-script" open>
                  <summary>Read the full script</summary>
                  <p>{project.script}</p>
                </details>
              ) : (
                <div className="legacy-content-note">Script and storyboard weren’t retained with this earlier render. New Reels save both for review.</div>
              )}
              <div className="detail-actions">
                <a className="primary-button" href={project.videoUrl} download>Download video <span aria-hidden="true">↓</span></a>
                <a className="secondary-button link-button" href={project.audioUrl} download>Download audio</a>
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
                  <li key={scene.heading + '-' + index}>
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
          <h2>This Reel isn’t in this browser.</h2>
          <p>Project details are stored locally in the browser where the Reel was created.</p>
          <Link className="primary-link" href="/projects">Back to Projects</Link>
        </section>
      )}
    </>
  );
}
