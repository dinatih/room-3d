import { useFrame } from '@react-three/fiber';
import { MAX_SIMS_FRAME_DELTA } from './sims4/autonomy/simsProfiles';
import { advanceSimulationClock, simulationClock } from './simulationTime';
import { cameraState } from './cameraState';
import { isAppIdle } from './idleState';

export function SimulationClock({ onFrame, paused = false }: { onFrame?: () => false | number | void; paused?: boolean }) {
  useFrame((_, delta) => {
    if (!document.hidden && cameraState.isSceneLaunched && !isAppIdle() && !paused) {
      const limit = onFrame?.();
      if (limit === false) return;
      const elapsed = simulationClock.simsTrial ? Math.min(delta, MAX_SIMS_FRAME_DELTA) : delta;
      advanceSimulationClock(elapsed, typeof limit === 'number' ? limit : undefined);
    }
  }, -1);
  return null;
}
