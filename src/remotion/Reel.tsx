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

type BackgroundTheme = { base: string; glow: string; secondary: string; dots: string; gradient: string };

const backgroundThemes: Record<string, BackgroundTheme> = {
  science: { base: '#071720', glow: '#12bfd0', secondary: '#176f68', dots: '#a6f3f1', gradient: 'linear-gradient(155deg, #071720 0%, #0b2029 54%, #08131e 100%)' },
  space: { base: '#0b0920', glow: '#8b6cff', secondary: '#d74fba', dots: '#d9c9ff', gradient: 'linear-gradient(155deg, #0b0920 0%, #17112f 54%, #090d1d 100%)' },
  nature: { base: '#081912', glow: '#53c989', secondary: '#c0a84e', dots: '#c5f0c8', gradient: 'linear-gradient(155deg, #081912 0%, #10251d 54%, #0a1515 100%)' },
  history: { base: '#1b100d', glow: '#e3a14f', secondary: '#a84f39', dots: '#f2d4a6', gradient: 'linear-gradient(155deg, #1b100d 0%, #2a1914 54%, #171018 100%)' },
  health: { base: '#1b0d18', glow: '#ee718d', secondary: '#9b5dc4', dots: '#f5c8d5', gradient: 'linear-gradient(155deg, #1b0d18 0%, #281426 54%, #111124 100%)' },
  technology: { base: '#071421', glow: '#4eafff', secondary: '#5966e8', dots: '#c2e7ff', gradient: 'linear-gradient(155deg, #071421 0%, #101f36 54%, #080f20 100%)' },
  mathematics: { base: '#120d20', glow: '#b38aff', secondary: '#e0b45b', dots: '#e3d5ff', gradient: 'linear-gradient(155deg, #120d20 0%, #20172e 54%, #11111f 100%)' },
  business: { base: '#1a1010', glow: '#f0a347', secondary: '#d15c5c', dots: '#f6d6aa', gradient: 'linear-gradient(155deg, #1a1010 0%, #2a1b1b 54%, #12111b 100%)' },
  general: { base: '#07111f', glow: '#55a9dc', secondary: '#7659c8', dots: '#b9d7eb', gradient: 'linear-gradient(155deg, #07111f 0%, #111b2b 54%, #080f1c 100%)' },
};

const themeKeywords: Array<[keyof typeof backgroundThemes, string[]]> = [
  ['space', ['space', 'planet', 'solar system', 'moon', 'mars', 'universe', 'galaxy', 'astronomy', 'black hole', 'orbit', 'star']],
  ['nature', ['forest', 'tree', 'river', 'ocean', 'climate', 'environment', 'ecosystem', 'wildlife', 'pollution', 'nature', 'plant', 'solar panel', 'renewable energy']],
  ['history', ['history', 'ancient', 'civilization', 'harappa', 'indus valley', 'empire', 'archaeology', 'kingdom', 'historical', 'culture', 'freedom movement']],
  ['health', ['health', 'human body', 'heart', 'brain', 'medicine', 'disease', 'exercise', 'sleep', 'eye', 'nutrition', 'tears', 'digestion']],
  ['technology', ['technology', 'computer', 'internet', 'artificial intelligence', 'machine', 'engineering', 'battery', 'circuit', 'robot', 'electricity', 'software', 'mobile']],
  ['mathematics', ['math', 'mathematics', 'equation', 'number', 'geometry', 'algebra', 'statistics', 'probability', 'calculus', 'formula']],
  ['business', ['business', 'market', 'trade', 'economy', 'money', 'finance', 'gst', 'tax', 'banking', 'investment']],
  ['science', ['science', 'chemistry', 'chemical', 'atom', 'molecule', 'cell', 'physics', 'force', 'energy', 'experiment', 'reaction', 'electric charge']],
  ['health', ['food', 'cooking', 'recipe', 'onion', 'protein', 'vitamin']],
];

function backgroundFor(title: string, scenes: TimedScene[]): BackgroundTheme {
  const content = ` ${[title, ...scenes.flatMap((scene) => [scene.heading, scene.onScreenText, scene.narration, ...scene.visualLabels])]
    .join(' ').toLocaleLowerCase().replace(/[^a-z0-9]+/g, ' ')} `;
  for (const [theme, keywords] of themeKeywords) {
    if (keywords.some((keyword) => content.includes(` ${keyword} `))) return backgroundThemes[theme];
  }
  let hash = 0;
  for (const character of title.toLocaleLowerCase()) hash = (hash * 31 + character.charCodeAt(0)) | 0;
  const fallbackThemes = ['general', 'technology', 'nature', 'mathematics', 'history'] as const;
  const fallbackIndex = ((hash % fallbackThemes.length) + fallbackThemes.length) % fallbackThemes.length;
  return backgroundThemes[fallbackThemes[fallbackIndex]];
}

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
  const backgroundTheme = backgroundFor(title, scenes);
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
        backgroundColor: backgroundTheme.base,
        backgroundImage: `radial-gradient(ellipse at 82% 16%, ${backgroundTheme.glow}38 0%, transparent 37%), radial-gradient(ellipse at 9% 76%, ${backgroundTheme.secondary}48 0%, transparent 39%), ${backgroundTheme.gradient}`,
        fontFamily: "Inter, ui-sans-serif, system-ui, -apple-system, BlinkMacSystemFont, 'Segoe UI', sans-serif",
      }}
    >
      {audioSrc ? <Audio src={staticFile(audioSrc)} /> : null}
      <div style={{ position: 'absolute', inset: 0, opacity: 0.12, backgroundImage: `radial-gradient(${backgroundTheme.dots} 0.8px, transparent 0.8px)`, backgroundSize: '32px 32px', maskImage: 'linear-gradient(to bottom, black, transparent 76%)' }} />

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
