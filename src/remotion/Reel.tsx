import { AbsoluteFill, Audio, interpolate, spring, staticFile, useCurrentFrame, useVideoConfig } from 'remotion';
import type { TimedScene, VisualType } from '@/lib/types';
import { SceneVisual } from './SceneVisual';

type Props = { title: string; scenes: TimedScene[]; audioSrc: string; durationSeconds: number };

const typeAccents: Record<VisualType, string> = {
  process: '#55d9e8',
  cycle: '#79e2b3',
  compare: '#ffb85c',
  concept: '#bd9bff',
};

function captionParts(narration: string, labels: string[]) {
  const target = [...labels]
    .filter((label) => label.trim().length >= 3 && narration.toLocaleLowerCase().includes(label.toLocaleLowerCase()))
    .sort((left, right) => right.length - left.length)[0];
  if (!target) return [{ text: narration, emphasized: false }];
  const start = narration.toLocaleLowerCase().indexOf(target.toLocaleLowerCase());
  return [
    { text: narration.slice(0, start), emphasized: false },
    { text: narration.slice(start, start + target.length), emphasized: true },
    { text: narration.slice(start + target.length), emphasized: false },
  ].filter((part) => part.text.length > 0);
}

function visibleLabels(scene: TimedScene) {
  const labels = scene.visualLabels.filter((label) => label.trim().length > 0).slice(0, 4);
  if (labels.length === 0) return [scene.heading, scene.onScreenText || 'Key idea'];
  if (labels.length === 1) return [labels[0], scene.heading];
  return labels;
}

export const EducationalReel = ({ title, scenes, audioSrc, durationSeconds }: Props) => {
  const frame = useCurrentFrame();
  const { fps } = useVideoConfig();
  const seconds = frame / fps;
  const foundSceneIndex = scenes.findIndex((scene) => seconds < scene.endSeconds);
  const sceneIndex = foundSceneIndex < 0 ? scenes.length - 1 : foundSceneIndex;
  const scene = scenes[Math.min(sceneIndex, scenes.length - 1)];
  if (!scene) return null;

  const sceneCount = Math.max(1, scenes.length);
  const localFrame = Math.max(0, frame - Math.floor(scene.startSeconds * fps));
  const sceneProgress = interpolate(seconds, [scene.startSeconds, scene.endSeconds], [0, 1], {
    extrapolateLeft: 'clamp',
    extrapolateRight: 'clamp',
  });
  const accent = typeAccents[scene.visualType] || typeAccents.concept;
  const enter = spring({ frame: localFrame - 5, fps, config: { damping: 19, stiffness: 90 } });
  const progress = ((sceneIndex + sceneProgress) / sceneCount) * 100;
  const labels = visibleLabels(scene);
  const narration = captionParts(scene.narration, labels);
  const titleSize = title.length > 50 ? 56 : title.length > 34 ? 62 : 76;
  const narrationSize = scene.narration.length > 180 ? 30 : scene.narration.length > 135 ? 33 : 36;

  return (
    <AbsoluteFill
      style={{
        overflow: 'hidden',
        color: '#f2f6fb',
        backgroundColor: '#07111f',
        backgroundImage: `radial-gradient(ellipse at 80% 18%, ${accent}21 0%, transparent 34%), radial-gradient(ellipse at 8% 76%, #17364b66 0%, transparent 36%), linear-gradient(160deg, #07111f 0%, #091522 58%, #07101c 100%)`,
        fontFamily: "Inter, ui-sans-serif, system-ui, -apple-system, BlinkMacSystemFont, 'Segoe UI', sans-serif",
      }}
    >
      {audioSrc ? <Audio src={staticFile(audioSrc)} /> : null}
      <div style={{ position: 'absolute', inset: 0, opacity: 0.12, backgroundImage: 'radial-gradient(#88a6c0 0.8px, transparent 0.8px)', backgroundSize: '32px 32px', maskImage: 'linear-gradient(to bottom, black, transparent 76%)' }} />

      <div style={{ position: 'absolute', top: 70, left: 72, right: 72, display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
        <div style={{ display: 'flex', alignItems: 'center', gap: 13 }}>
          <div style={{ width: 34, height: 34, borderRadius: 11, display: 'grid', placeItems: 'center', border: `1px solid ${accent}66`, background: `${accent}18` }}>
            <div style={{ width: 11, height: 11, borderRadius: 4, background: accent, transform: 'rotate(45deg)' }} />
          </div>
          <span style={{ fontSize: 18, fontWeight: 700, color: '#c4d2e0', letterSpacing: 2.2 }}>EXPLAINER / {String(sceneIndex + 1).padStart(2, '0')}</span>
        </div>
        <span style={{ fontSize: 18, fontWeight: 600, color: '#8fa4b8', letterSpacing: 1.4 }}>{Math.floor(seconds)}s</span>
      </div>

      <div style={{ position: 'absolute', top: 155, left: 72, right: 72, opacity: enter, transform: `translateY(${(1 - enter) * 22}px)` }}>
        <div style={{ fontSize: titleSize, lineHeight: 1.05, fontWeight: 740, letterSpacing: -2.4, maxWidth: 930 }}>{title}</div>
        <div style={{ display: 'flex', alignItems: 'center', gap: 12, marginTop: 26 }}>
          <span style={{ width: 32, height: 2, background: accent }} />
          <span style={{ fontSize: 19, fontWeight: 700, color: accent, letterSpacing: 2 }}>{scene.heading.toLocaleUpperCase()}</span>
        </div>
      </div>

      <div style={{ position: 'absolute', top: 425, left: 90, right: 90, height: 700, opacity: enter, transform: `translateY(${(1 - enter) * 22}px)` }}>
        <SceneVisual key={scene.sceneId || sceneIndex} scene={scene} progress={sceneProgress} accent={accent} />
      </div>

      <div style={{ position: 'absolute', top: 1170, left: 80, right: 80, minHeight: 130, display: 'grid', placeItems: 'center', textAlign: 'center', opacity: enter, transform: `translateY(${(1 - enter) * 18}px)` }}>
        <div style={{ maxWidth: 900, fontSize: 44, lineHeight: 1.2, fontWeight: 700, letterSpacing: -0.8, color: '#e6eef7' }}>{scene.onScreenText}</div>
      </div>

      <div style={{ position: 'absolute', left: 64, right: 64, bottom: 145, minHeight: 196, boxSizing: 'border-box', padding: '24px 30px', display: 'flex', alignItems: 'center', gap: 20, borderRadius: 26, border: '1px solid #ffffff20', background: 'linear-gradient(115deg, #122236f2, #0b1725f2)', boxShadow: '0 24px 60px #0008', opacity: enter, transform: `translateY(${(1 - enter) * 18}px)` }}>
        <div style={{ width: 4, alignSelf: 'stretch', borderRadius: 4, background: accent, boxShadow: `0 0 22px ${accent}88` }} />
        <div style={{ fontSize: narrationSize, lineHeight: 1.34, fontWeight: 520, color: '#ecf2f8' }}>
          {narration.map((part, index) => (
            <span key={`${index}-${part.text}`} style={part.emphasized ? { color: accent, fontWeight: 760 } : undefined}>{part.text}</span>
          ))}
        </div>
      </div>

      <div style={{ position: 'absolute', bottom: 91, left: 72, right: 72, height: 5, borderRadius: 5, background: '#ffffff1a' }}>
        <div style={{ width: `${Math.min(100, Math.max(0, progress))}%`, height: '100%', borderRadius: 5, background: `linear-gradient(90deg, ${accent}99, ${accent})`, boxShadow: `0 0 14px ${accent}66` }} />
      </div>
      <div style={{ position: 'absolute', bottom: 49, left: 72, right: 72, display: 'flex', justifyContent: 'space-between', color: '#7f94a8', fontSize: 15, fontWeight: 650, letterSpacing: 1.5 }}>
        <span>SCENE {String(sceneIndex + 1).padStart(2, '0')} / {String(sceneCount).padStart(2, '0')}</span>
        <span>{Math.ceil(durationSeconds)} SEC EXPLAINER</span>
      </div>
    </AbsoluteFill>
  );
};
