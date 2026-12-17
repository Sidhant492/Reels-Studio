import { interpolate, spring, useCurrentFrame, useVideoConfig } from 'remotion';
import type { CSSProperties } from 'react';
import type { TimedScene } from '@/lib/types';

type SceneVisualProps = { scene: TimedScene; progress: number; accent: string };
type LabelNodeProps = { label: string; index: number; active: boolean; accent: string; style?: CSSProperties; compact?: boolean };

const font = "Inter, ui-sans-serif, system-ui, -apple-system, BlinkMacSystemFont, 'Segoe UI', sans-serif";
const muted = '#8da2b8';
const border = '#d7e4f014';

function labelsFor(scene: TimedScene) {
  const labels = scene.visualLabels.filter((label) => label.trim().length > 0).slice(0, 4);
  if (labels.length === 0) return [scene.heading, scene.onScreenText || 'Key idea'];
  if (labels.length === 1) return [labels[0], scene.heading];
  return labels;
}

const LabelNode = ({ label, index, active, accent, style, compact = false }: LabelNodeProps) => {
  const frame = useCurrentFrame();
  const { fps } = useVideoConfig();
  const entry = spring({ frame: frame - 9 - index * 5, fps, config: { damping: 18, stiffness: 95 } });
  const fontSize = label.length > 26 ? 20 : label.length > 17 ? 24 : compact ? 27 : 31;
  return (
    <div style={{
      position: 'absolute',
      boxSizing: 'border-box',
      display: 'flex',
      flexDirection: 'column',
      alignItems: 'center',
      justifyContent: 'center',
      gap: 14,
      padding: compact ? '18px 16px' : '22px 20px',
      borderRadius: compact ? 22 : 28,
      border: `1px solid ${active ? `${accent}aa` : border}`,
      background: active ? `linear-gradient(145deg, ${accent}25, #122136f7 72%)` : 'linear-gradient(145deg, #142338f2, #0d1928f5)',
      boxShadow: active ? `0 18px 45px #0006, 0 0 34px ${accent}18, inset 0 1px 0 ${accent}24` : '0 16px 38px #0005, inset 0 1px 0 #ffffff0b',
      opacity: entry,
      transform: `translateY(${(1 - entry) * 22}px) scale(${0.95 + entry * 0.05})`,
      ...style,
    }}>
      <span style={{ width: compact ? 38 : 46, height: compact ? 38 : 46, borderRadius: '50%', display: 'grid', placeItems: 'center', color: active ? '#06111d' : accent, background: active ? accent : `${accent}1d`, border: `1px solid ${accent}66`, font: `750 ${compact ? 16 : 18}px ${font}` }}>{String(index + 1).padStart(2, '0')}</span>
      <span style={{ color: '#f0f5fb', textAlign: 'center', font: `650 ${fontSize}px/1.16 ${font}`, letterSpacing: -0.45, overflowWrap: 'anywhere' }}>{label}</span>
    </div>
  );
};

function ProcessVisual({ scene, progress, accent }: SceneVisualProps) {
  const labels = labelsFor(scene);
  const count = Math.max(2, labels.length);
  const activeIndex = Math.min(count - 1, Math.floor(progress * count));
  const width = 900 / count;
  return (
    <div style={{ position: 'absolute', inset: '0 0 auto', height: 390 }}>
      <svg viewBox="0 0 900 390" width="100%" height="100%" style={{ position: 'absolute', inset: 0, overflow: 'visible' }}>
        {Array.from({ length: count - 1 }, (_, index) => {
          const x = width * (index + 1);
          const visible = interpolate(progress, [index / count + 0.03, index / count + 0.16], [0, 1], { extrapolateLeft: 'clamp', extrapolateRight: 'clamp' });
          return <g key={index} opacity={visible}>
            <line x1={x - 19} x2={x + 18} y1="195" y2="195" stroke={accent} strokeWidth="3" />
            <path d={`M${x + 9} 186 L${x + 19} 195 L${x + 9} 204`} fill="none" stroke={accent} strokeWidth="3" strokeLinecap="round" strokeLinejoin="round" />
          </g>;
        })}
      </svg>
      {labels.map((label, index) => (
        <LabelNode key={`${index}-${label}`} label={label} index={index} active={index <= activeIndex} accent={accent} style={{ left: `${(index * 100) / count + 1}%`, top: 83, width: `calc(${100 / count}% - 32px)`, height: 224 }} compact />
      ))}
      <div style={{ position: 'absolute', left: 0, right: 0, top: 337, textAlign: 'center', color: muted, font: `600 16px ${font}`, letterSpacing: 2 }}>STEP {String(activeIndex + 1).padStart(2, '0')} OF {String(count).padStart(2, '0')}</div>
    </div>
  );
}

function CycleVisual({ scene, progress, accent }: SceneVisualProps) {
  const labels = labelsFor(scene);
  const positions = labels.map((_, index) => {
    const angle = -Math.PI / 2 + (index * Math.PI * 2) / labels.length;
    return {
      left: 450 + Math.cos(angle) * 215 - 125,
      top: 350 + Math.sin(angle) * 215 - 74,
    };
  });
  const activeIndex = Math.min(labels.length - 1, Math.floor(progress * Math.max(1, labels.length)));
  return (
    <div style={{ position: 'absolute', inset: 0 }}>
      <svg viewBox="0 0 900 700" width="100%" height="100%" style={{ position: 'absolute', inset: 0 }}>
        <defs><marker id="cycle-arrow" markerWidth="9" markerHeight="9" refX="6" refY="4.5" orient="auto"><path d="M0,0 L8,4.5 L0,9" fill="none" stroke={accent} strokeWidth="1.6" /></marker></defs>
        <circle cx="450" cy="350" r="211" fill={`${accent}08`} stroke={`${accent}24`} strokeWidth="1" />
        <circle cx="450" cy="350" r="183" fill="none" stroke={`${accent}20`} strokeWidth="2" strokeDasharray="6 12" />
        <path d="M451 139 A211 211 0 0 1 659 323" fill="none" stroke={`${accent}8a`} strokeWidth="3" markerEnd="url(#cycle-arrow)" />
        <path d="M661 354 A211 211 0 0 1 466 560" fill="none" stroke={`${accent}8a`} strokeWidth="3" markerEnd="url(#cycle-arrow)" />
        <path d="M435 560 A211 211 0 0 1 242 379" fill="none" stroke={`${accent}8a`} strokeWidth="3" markerEnd="url(#cycle-arrow)" />
        <path d="M240 346 A211 211 0 0 1 434 140" fill="none" stroke={`${accent}8a`} strokeWidth="3" markerEnd="url(#cycle-arrow)" />
        <circle cx="450" cy="139" r="6" fill={accent} opacity={progress > 0.08 ? 1 : 0.35} />
      </svg>
      {labels.map((label, index) => (
        <LabelNode key={`${index}-${label}`} label={label} index={index} active={index === activeIndex} accent={accent} compact style={{ ...positions[index], width: 250, height: 148 }} />
      ))}
    </div>
  );
}

function CompareVisual({ scene, progress, accent }: SceneVisualProps) {
  const labels = labelsFor(scene).slice(0, 2);
  const activeIndex = Math.min(1, Math.floor(progress * 2));
  const panels = [
    { left: 28, label: labels[0] || 'Option A', index: 0, tone: accent },
    { left: 492, label: labels[1] || 'Option B', index: 1, tone: '#a7c2e2' },
  ];
  return (
    <div style={{ position: 'absolute', inset: '90px 0 auto', height: 520 }}>
      {panels.map((panel) => (
        <div key={panel.index} style={{ position: 'absolute', left: panel.left, top: 0, width: 380, height: 500, boxSizing: 'border-box', padding: '32px 24px', display: 'flex', flexDirection: 'column', alignItems: 'center', justifyContent: 'center', gap: 26, borderRadius: 32, border: `1px solid ${activeIndex === panel.index ? `${panel.tone}aa` : border}`, background: `linear-gradient(150deg, ${panel.tone}${activeIndex === panel.index ? '24' : '10'}, #101d2df7 70%)`, boxShadow: activeIndex === panel.index ? `0 24px 50px #0006, 0 0 42px ${panel.tone}1a` : '0 18px 42px #0004', opacity: interpolate(progress, [panel.index * 0.3, panel.index * 0.3 + 0.3], [0.66, 1], { extrapolateLeft: 'clamp', extrapolateRight: 'clamp' }), transform: `translateY(${interpolate(progress, [panel.index * 0.3, panel.index * 0.3 + 0.3], [12, 0], { extrapolateLeft: 'clamp', extrapolateRight: 'clamp' })}px)` }}>
          <span style={{ width: 88, height: 88, borderRadius: 28, display: 'grid', placeItems: 'center', color: panel.tone, background: `${panel.tone}1b`, border: `1px solid ${panel.tone}66`, font: `750 31px ${font}` }}>{panel.index === 0 ? 'A' : 'B'}</span>
          <span style={{ maxWidth: 320, color: '#f3f6fa', textAlign: 'center', font: `700 ${panel.label.length > 20 ? 29 : 36}px/1.12 ${font}`, letterSpacing: -0.8, overflowWrap: 'anywhere' }}>{panel.label}</span>
          <span style={{ width: 72, height: 3, borderRadius: 3, background: panel.tone, opacity: 0.85 }} />
        </div>
      ))}
      <div style={{ position: 'absolute', left: 415, top: 218, width: 70, height: 70, borderRadius: '50%', display: 'grid', placeItems: 'center', color: '#dce8f4', background: '#0c1826', border: '1px solid #ffffff27', boxShadow: '0 12px 30px #0007', font: `750 17px ${font}`, letterSpacing: 1 }}>VS</div>
    </div>
  );
}

function ConceptVisual({ scene, progress, accent }: SceneVisualProps) {
  const labels = labelsFor(scene);
  const supporting = labels.slice(1);
  const satellitePositions = supporting.length === 1
    ? [{ left: 325, top: 15 }]
    : supporting.length === 2
      ? [{ left: 32, top: 75 }, { left: 628, top: 75 }]
      : [{ left: 32, top: 75 }, { left: 628, top: 75 }, { left: 330, top: 520 }];
  return (
    <div style={{ position: 'absolute', inset: 0 }}>
      <svg viewBox="0 0 900 700" width="100%" height="100%" style={{ position: 'absolute', inset: 0 }}>
        {satellitePositions.map((position, index) => {
          const x = position.left + 120;
          const y = position.top + 70;
          const targetX = y > 350 ? 450 : x < 450 ? 360 : x > 450 ? 540 : 450;
          const targetY = y > 350 ? 435 : x === 450 ? 265 : 280;
          const alpha = interpolate(progress, [index * 0.12, index * 0.12 + 0.22], [0.18, 0.92], { extrapolateLeft: 'clamp', extrapolateRight: 'clamp' });
          return <g key={index} opacity={alpha}>
            <line x1={x} y1={y} x2={targetX} y2={targetY} stroke={accent} strokeWidth="3" strokeDasharray="9 10" />
            <circle cx={x} cy={y} r="7" fill={accent} />
          </g>;
        })}
        <circle cx="450" cy="350" r="164" fill={`${accent}0a`} stroke={`${accent}24`} strokeWidth="2" />
      </svg>
      {supporting.map((label, index) => (
        <LabelNode key={`${index}-${label}`} label={label} index={index + 1} active={progress > (index + 1) / (supporting.length + 1)} accent={accent} compact style={{ ...satellitePositions[index], width: 240, height: 140 }} />
      ))}
      <div style={{ position: 'absolute', left: 318, top: 265, width: 264, height: 170, boxSizing: 'border-box', padding: 22, borderRadius: 42, border: `2px solid ${accent}bb`, display: 'flex', flexDirection: 'column', alignItems: 'center', justifyContent: 'center', gap: 11, background: `radial-gradient(circle at 50% 10%, ${accent}35, #101c2cf7 68%)`, boxShadow: `0 0 65px ${accent}27, 0 24px 55px #0008`, transform: `scale(${interpolate(progress, [0, 0.22], [0.88, 1], { extrapolateRight: 'clamp' })})` }}>
        <span style={{ color: accent, font: `700 14px ${font}`, letterSpacing: 2 }}>CORE IDEA</span>
        <span style={{ color: '#f3f6fb', textAlign: 'center', font: `740 ${labels[0]?.length > 17 ? 23 : 29}px/1.12 ${font}`, letterSpacing: -0.6, overflowWrap: 'anywhere' }}>{labels[0] || scene.heading}</span>
      </div>
    </div>
  );
}

export const SceneVisual = ({ scene, progress, accent }: SceneVisualProps) => {
  switch (scene.visualType) {
    case 'process':
      return <ProcessVisual scene={scene} progress={progress} accent={accent} />;
    case 'cycle':
      return <CycleVisual scene={scene} progress={progress} accent={accent} />;
    case 'compare':
      return <CompareVisual scene={scene} progress={progress} accent={accent} />;
    default:
      return <ConceptVisual scene={scene} progress={progress} accent={accent} />;
  }
};
