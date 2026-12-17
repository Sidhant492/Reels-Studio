import { Composition } from 'remotion';
import type { TimedScene } from '@/lib/types';
import { EducationalReel } from './Reel';
import { IncidentDashboardPrototype } from './IncidentDashboardPrototype';

type ReelProps = {
  title: string;
  scenes: TimedScene[];
  audioSrc: string;
  durationSeconds: number;
};

export const RemotionRoot = () => (
  <>
    <Composition<any, ReelProps>
      id="EducationalReel"
      component={EducationalReel}
      width={1080}
      height={1920}
      fps={30}
      durationInFrames={2700}
      defaultProps={{ title: 'A curious question', scenes: [], audioSrc: '', durationSeconds: 90 }}
      calculateMetadata={({ props }) => ({ durationInFrames: Math.ceil(props.durationSeconds * 30) })}
    />
    <Composition
      id="IncidentDashboardPrototype"
      component={IncidentDashboardPrototype}
      width={1080}
      height={1920}
      fps={30}
      durationInFrames={360}
    />
  </>
);
