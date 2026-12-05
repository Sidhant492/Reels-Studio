import { Audio, staticFile, useCurrentFrame, useVideoConfig } from 'remotion';
import type { TimedScene } from '@/lib/types';

type Props = { title: string; scenes: TimedScene[]; audioSrc: string; durationSeconds: number };

const palette = ['#baf2e2', '#ffd8a8', '#d8c9ff', '#b9dcff'];

export const EducationalReel = ({ title, scenes, audioSrc }: Props) => {
  const frame = useCurrentFrame();
  const { fps } = useVideoConfig();
  const seconds = frame / fps;
  const firstSceneAfterThisTime = scenes.findIndex((scene) => seconds < scene.endSeconds);
  const sceneIndex = firstSceneAfterThisTime < 0 ? scenes.length - 1 : firstSceneAfterThisTime;
  const scene = scenes[Math.min(sceneIndex, scenes.length - 1)];
  const localFrame = Math.max(0, frame - Math.floor((scene?.startSeconds || 0) * fps));
  const activeIndex = scenes.indexOf(scene);
  const accent = palette[activeIndex % palette.length];
  const bob = Math.sin(localFrame / 12) * 8;

  if (!scene) return null;

  return (
    <div style={{ width: 1080, height: 1920, background: '#101827', color: '#f5f4ef', fontFamily: 'Arial, sans-serif', padding: '108px 84px', boxSizing: 'border-box', position: 'relative', overflow: 'hidden' }}>
      <Audio src={staticFile(audioSrc)} />
      <div style={{ position: 'absolute', inset: '-160px -120px auto auto', width: 700, height: 700, borderRadius: '50%', background: accent, opacity: 0.12, filter: 'blur(3px)' }} />
      <div style={{ fontSize: 31, color: '#a8b3c5', letterSpacing: 4, textTransform: 'uppercase' }}>A 60–90 second idea</div>
      <div style={{ marginTop: 48, fontSize: 77, lineHeight: 1.07, fontWeight: 800, maxWidth: 900 }}>{title}</div>
      <div style={{ marginTop: 150, minHeight: 670, borderRadius: 54, padding: 54, background: '#1c293b', border: '2px solid #35445b', display: 'flex', flexDirection: 'column', justifyContent: 'center' }}>
        <div style={{ fontSize: 38, color: accent, fontWeight: 700, marginBottom: 45 }}>{scene.heading}</div>
        <div style={{ display: 'flex', flexDirection: scene.visualType === 'process' ? 'row' : 'column', alignItems: 'center', justifyContent: 'center', gap: 24 }}>
          {scene.visualLabels.slice(0, 4).map((label, index) => (
            <div key={`${label}-${index}`} style={{ transform: `translateY(${index % 2 ? -bob : bob}px)`, padding: '30px 32px', minWidth: 180, maxWidth: 660, textAlign: 'center', borderRadius: scene.visualType === 'cycle' ? 100 : 28, color: '#101827', background: index === 0 ? accent : '#f5f4ef', fontSize: 35, fontWeight: 700, boxShadow: '0 18px 40px rgba(0,0,0,0.18)' }}>{label}</div>
          ))}
        </div>
        <div style={{ marginTop: 48, fontSize: 38, lineHeight: 1.25, color: '#dbe4ef', textAlign: 'center' }}>{scene.onScreenText}</div>
      </div>
      <div style={{ position: 'absolute', bottom: 170, left: 84, right: 84 }}>
        <div style={{ fontSize: 32, color: '#fff', lineHeight: 1.32, background: 'rgba(16,24,39,0.78)', padding: '20px 24px', borderRadius: 22, textAlign: 'center' }}>{scene.narration}</div>
        <div style={{ marginTop: 35, height: 8, borderRadius: 8, background: '#344257' }}>
          <div style={{ width: `${Math.min(100, ((activeIndex + 1) / scenes.length) * 100)}%`, height: 8, borderRadius: 8, background: accent }} />
        </div>
        <div style={{ marginTop: 24, fontSize: 24, color: '#95a3b7', textAlign: 'center' }}>Learn one idea at a time</div>
      </div>
    </div>
  );
};
