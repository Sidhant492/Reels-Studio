import { AbsoluteFill, interpolate, spring, useCurrentFrame, useVideoConfig } from 'remotion';

const font = "Inter, ui-sans-serif, system-ui, -apple-system, BlinkMacSystemFont, 'Segoe UI', sans-serif";
const colors = {
  background: '#07111f',
  text: '#f1f6fc',
  muted: '#91a5ba',
  cyan: '#55d9e8',
  amber: '#ffb85c',
  red: '#ff6979',
  green: '#79e2b3',
};

const riseIn = (frame: number, start: number) => ({
  opacity: interpolate(frame, [start, start + 16], [0, 1], { extrapolateRight: 'clamp' }),
  transform: `translateY(${interpolate(frame, [start, start + 18], [30, 0], { extrapolateRight: 'clamp' })}px)`,
});

const ServiceNode = ({
  x,
  title,
  subtitle,
  value,
  color,
  delay,
}: {
  x: number;
  title: string;
  subtitle: string;
  value: string;
  color: string;
  delay: number;
}) => {
  const frame = useCurrentFrame();
  const { fps } = useVideoConfig();
  const animation = spring({ frame: frame - delay, fps, config: { damping: 18, stiffness: 100 } });

  return (
    <div
      style={{
        position: 'absolute',
        left: x,
        top: 0,
        width: 274,
        height: 174,
        boxSizing: 'border-box',
        padding: '24px 22px',
        borderRadius: 24,
        border: `1px solid ${color}55`,
        background: `linear-gradient(145deg, ${color}18, #101c2b 62%)`,
        boxShadow: `0 18px 45px #0005, inset 0 1px 0 ${color}22`,
        opacity: animation,
        transform: `translateY(${(1 - animation) * 24}px) scale(${0.96 + animation * 0.04})`,
      }}
    >
      <div style={{ display: 'flex', alignItems: 'center', gap: 12 }}>
        <span
          style={{
            width: 12,
            height: 12,
            borderRadius: '50%',
            background: color,
            boxShadow: `0 0 18px ${color}aa`,
          }}
        />
        <span style={{ font: `600 19px ${font}`, letterSpacing: 1.2, color: colors.muted }}>{subtitle}</span>
      </div>
      <div style={{ marginTop: 21, font: `650 27px ${font}`, color: colors.text }}>{title}</div>
      <div style={{ marginTop: 10, font: `600 20px ${font}`, color }}>{value}</div>
    </div>
  );
};

const Caption = ({ text, emphasis }: { text: string; emphasis: string }) => (
  <div
    style={{
      position: 'absolute',
      left: 64,
      right: 64,
      bottom: 118,
      minHeight: 164,
      boxSizing: 'border-box',
      padding: '27px 32px',
      borderRadius: 28,
      border: '1px solid #ffffff20',
      background: 'linear-gradient(115deg, #122236f2, #0b1725f2)',
      boxShadow: '0 24px 60px #0008',
      display: 'flex',
      alignItems: 'center',
      gap: 22,
    }}
  >
    <div
      style={{
        width: 4,
        alignSelf: 'stretch',
        borderRadius: 4,
        background: colors.cyan,
        boxShadow: `0 0 24px ${colors.cyan}99`,
      }}
    />
    <div style={{ font: `550 34px/1.28 ${font}`, letterSpacing: -0.7, color: colors.text }}>
      {text.split(emphasis).map((part, index, parts) => (
        <span key={`${part}-${index}`}>
          {part}
          {index < parts.length - 1 && (
            <span style={{ color: colors.cyan, fontWeight: 750 }}>{emphasis}</span>
          )}
        </span>
      ))}
    </div>
  </div>
);

export const IncidentDashboardPrototype = () => {
  const frame = useCurrentFrame();
  const { fps } = useVideoConfig();
  const titleSpring = spring({ frame: frame - 7, fps, config: { damping: 18, stiffness: 90 } });
  const graphReveal = interpolate(frame, [35, 58], [0, 1], { extrapolateRight: 'clamp' });
  const chartColor = frame > 240 ? colors.green : frame > 122 ? colors.amber : colors.cyan;
  const currentCaption = frame < 78
    ? { text: 'Traffic moves normally.', emphasis: 'normally' }
    : frame < 156
      ? { text: 'Requests begin to queue.', emphasis: 'queue' }
      : frame < 244
        ? { text: 'Latency spikes across the API.', emphasis: 'spikes' }
        : { text: 'Workers catch up. Service recovers.', emphasis: 'recovers' };
  const captionStyle = {
    position: 'absolute' as const,
    inset: 0,
    opacity: interpolate(frame, [0, 8, 346, 360], [0, 1, 1, 0], { extrapolateRight: 'clamp' }),
    transform: `translateY(${interpolate(frame, [0, 12], [24, 0], { extrapolateRight: 'clamp' })}px)`,
  };
  const value = frame < 78 ? '184 ms' : frame < 156 ? '640 ms' : frame < 244 ? '2.8 s' : '210 ms';
  const pulseOpacity = interpolate(Math.sin(frame / 7), [-1, 1], [0.42, 1]);

  return (
    <AbsoluteFill
      style={{
        overflow: 'hidden',
        backgroundColor: colors.background,
        backgroundImage:
          'radial-gradient(ellipse at 78% 16%, #123b4c80 0%, transparent 34%), radial-gradient(ellipse at 4% 72%, #15324766 0%, transparent 34%), linear-gradient(160deg, #07111f 0%, #091522 56%, #07101c 100%)',
        color: colors.text,
        fontFamily: font,
      }}
    >
      <div
        style={{
          position: 'absolute',
          inset: 0,
          opacity: 0.16,
          backgroundImage: 'radial-gradient(#7a9bb8 0.8px, transparent 0.8px)',
          backgroundSize: '30px 30px',
          maskImage: 'linear-gradient(to bottom, black, transparent 65%)',
        }}
      />
      <div style={{ position: 'absolute', top: 0, left: 0, right: 0, height: 2, background: `linear-gradient(90deg, transparent, ${colors.cyan}99, transparent)` }} />

      <div style={{ position: 'absolute', top: 76, left: 70, right: 70, display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
        <div style={{ display: 'flex', alignItems: 'center', gap: 14 }}>
          <div style={{ width: 38, height: 38, borderRadius: 12, display: 'grid', placeItems: 'center', background: '#55d9e81b', border: `1px solid ${colors.cyan}66` }}>
            <div style={{ width: 12, height: 12, borderRadius: 4, background: colors.cyan, transform: 'rotate(45deg)' }} />
          </div>
          <span style={{ font: `650 17px ${font}`, color: '#dce8f4', letterSpacing: 2.4 }}>SYSTEMS IN MOTION</span>
        </div>
        <span style={{ font: `600 16px ${font}`, color: colors.muted, letterSpacing: 1.8 }}>09:14 UTC</span>
      </div>

      <div style={{ position: 'absolute', left: 70, top: 178, right: 70, opacity: titleSpring, transform: `translateY(${(1 - titleSpring) * 24}px)` }}>
        <div style={{ display: 'flex', alignItems: 'center', gap: 12, marginBottom: 23 }}>
          <span style={{ width: 34, height: 2, background: colors.cyan }} />
          <span style={{ font: `650 17px ${font}`, color: colors.cyan, letterSpacing: 2.2 }}>A REQUEST’S JOURNEY</span>
        </div>
        <div style={{ font: `650 64px/1.05 ${font}`, letterSpacing: -2.6, maxWidth: 830 }}>Why websites<br />slow down</div>
        <div style={{ marginTop: 25, color: colors.muted, font: `450 24px/1.45 ${font}`, maxWidth: 800 }}>
          One overloaded queue can turn a healthy service into a bottleneck.
        </div>
      </div>

      <div style={{ position: 'absolute', left: 64, right: 64, top: 536, height: 530, border: '1px solid #ffffff1a', borderRadius: 30, padding: 32, boxSizing: 'border-box', background: 'linear-gradient(145deg, #132236ef, #0d1928f5)', boxShadow: '0 30px 90px #0007', opacity: graphReveal, transform: `translateY(${(1 - graphReveal) * 28}px)` }}>
        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start' }}>
          <div>
            <div style={{ color: colors.muted, font: `650 17px ${font}`, letterSpacing: 2 }}>API RESPONSE TIME</div>
            <div style={{ display: 'flex', gap: 15, alignItems: 'baseline', marginTop: 12 }}>
              <span style={{ font: `650 49px ${font}`, letterSpacing: -1.5 }}>{value}</span>
              <span style={{ color: chartColor, font: `600 17px ${font}` }}>LIVE</span>
            </div>
          </div>
          <div style={{ display: 'flex', alignItems: 'center', gap: 10, padding: '11px 14px', border: `1px solid ${chartColor}55`, borderRadius: 999, color: chartColor, font: `600 15px ${font}`, background: `${chartColor}12` }}>
            <span style={{ width: 8, height: 8, borderRadius: '50%', background: chartColor, opacity: pulseOpacity }} />
            {frame < 78 ? 'HEALTHY' : frame < 244 ? 'DEGRADED' : 'RECOVERED'}
          </div>
        </div>
        <div style={{ position: 'absolute', left: 28, right: 28, top: 156, bottom: 30 }}>
          <svg width="100%" height="100%" viewBox="0 0 920 286" preserveAspectRatio="none">
            {[0, 1, 2, 3].map((line) => (
              <g key={line}>
                <line x1="58" x2="900" y1={30 + line * 68} y2={30 + line * 68} stroke="#ffffff12" strokeWidth="1" />
                <text x="0" y={35 + line * 68} fill="#8195aa" fontSize="13" fontFamily={font}>{3 - line}s</text>
              </g>
            ))}
            {[0, 1, 2, 3, 4].map((tick) => (
              <line key={tick} x1={58 + tick * 210} x2={58 + tick * 210} y1="26" y2="246" stroke="#ffffff0c" strokeWidth="1" />
            ))}
            <path d="M58 220 C135 218 161 211 218 216 S305 220 352 209 S417 183 458 179 C493 174 501 79 548 61 C584 48 597 124 632 132 C679 143 688 166 726 171 S785 178 814 198 C845 214 866 221 900 218" fill={`${chartColor}12`} stroke="none" />
            <path d="M58 220 C135 218 161 211 218 216 S305 220 352 209 S417 183 458 179 C493 174 501 79 548 61 C584 48 597 124 632 132 C679 143 688 166 726 171 S785 178 814 198 C845 214 866 221 900 218" fill="none" stroke={chartColor} strokeWidth="5" strokeLinecap="round" strokeLinejoin="round" pathLength="1000" strokeDasharray="1000" strokeDashoffset={1000 - interpolate(frame, [50, 275], [0, 1000], { extrapolateLeft: 'clamp', extrapolateRight: 'clamp' })} style={{ filter: `drop-shadow(0 0 9px ${chartColor}88)` }} />
            <circle cx="548" cy="61" r="13" fill="#ffb85c22" stroke={colors.amber} strokeWidth="2" opacity={interpolate(frame, [116, 128, 172, 188], [0, 1, 1, 0], { extrapolateRight: 'clamp' })} />
            <circle cx="548" cy="61" r="5" fill={colors.amber} opacity={interpolate(frame, [116, 128], [0, 1], { extrapolateRight: 'clamp' })} />
            <text x="58" y="275" fill="#8195aa" fontSize="13" fontFamily={font}>09:14</text>
            <text x="840" y="275" fill="#8195aa" fontSize="13" fontFamily={font}>09:18</text>
          </svg>
          <div style={{ position: 'absolute', left: 478, top: 8, padding: '10px 13px', borderRadius: 10, color: colors.amber, background: '#2b2118', border: '1px solid #ffb85c55', font: `650 13px ${font}`, letterSpacing: 0.8, opacity: interpolate(frame, [123, 135, 177, 188], [0, 1, 1, 0], { extrapolateRight: 'clamp' }), transform: `translateY(${interpolate(frame, [123, 135], [8, 0], { extrapolateRight: 'clamp' })}px)` }}>QUEUE BUILDS UP</div>
        </div>
      </div>

      <div style={{ position: 'absolute', top: 1125, left: 70, right: 70, display: 'flex', justifyContent: 'space-between', alignItems: 'center', ...riseIn(frame, 78) }}>
        <span style={{ color: colors.muted, font: `650 16px ${font}`, letterSpacing: 2 }}>FOLLOW THE REQUEST</span>
        <span style={{ color: '#62788f', font: `500 14px ${font}`, letterSpacing: 1.4 }}>TRAFFIC → RESPONSE</span>
      </div>

      <div style={{ position: 'absolute', top: 1170, left: 58, width: 964, height: 174 }}>
        <ServiceNode x={0} title="API Gateway" subtitle="ENTRY POINT" value="Requests accepted" color={colors.cyan} delay={84} />
        <ServiceNode x={345} title="Request Queue" subtitle="WAITING" value={frame < 108 ? '12 in line' : frame < 244 ? '248 in line' : '18 in line'} color={frame < 108 ? colors.cyan : frame < 244 ? colors.amber : colors.green} delay={101} />
        <ServiceNode x={690} title="Worker Pool" subtitle="PROCESSING" value={frame < 156 ? '12 active' : frame < 244 ? 'At capacity' : 'Catching up'} color={frame < 156 ? colors.cyan : frame < 244 ? colors.red : colors.green} delay={118} />
      </div>

      <div style={{ position: 'absolute', top: 1247, left: 321, width: 46, height: 2, background: `linear-gradient(90deg, ${colors.cyan}, ${frame < 244 ? colors.amber : colors.green})`, opacity: interpolate(frame, [103, 118], [0, 1], { extrapolateRight: 'clamp' }) }} />
      <div style={{ position: 'absolute', top: 1241, left: 357, width: 13, height: 13, borderTop: `2px solid ${frame < 244 ? colors.amber : colors.green}`, borderRight: `2px solid ${frame < 244 ? colors.amber : colors.green}`, transform: 'rotate(45deg)', opacity: interpolate(frame, [103, 118], [0, 1], { extrapolateRight: 'clamp' }) }} />
      <div style={{ position: 'absolute', top: 1247, left: 666, width: 44, height: 2, background: `linear-gradient(90deg, ${colors.amber}, ${frame < 244 ? colors.red : colors.green})`, opacity: interpolate(frame, [119, 134], [0, 1], { extrapolateRight: 'clamp' }) }} />
      <div style={{ position: 'absolute', top: 1241, left: 699, width: 13, height: 13, borderTop: `2px solid ${frame < 244 ? colors.red : colors.green}`, borderRight: `2px solid ${frame < 244 ? colors.red : colors.green}`, transform: 'rotate(45deg)', opacity: interpolate(frame, [119, 134], [0, 1], { extrapolateRight: 'clamp' }) }} />

      <div style={captionStyle}>
        <Caption text={currentCaption.text} emphasis={currentCaption.emphasis} />
      </div>

      <div style={{ position: 'absolute', bottom: 50, left: 72, right: 72, display: 'flex', justifyContent: 'space-between', color: '#75889c', font: `600 13px ${font}`, letterSpacing: 1.4 }}>
        <span>HOW A BOTTLENECK FORMS</span>
        <span>HEALTHY → DEGRADED → RECOVERED</span>
      </div>
    </AbsoluteFill>
  );
};
