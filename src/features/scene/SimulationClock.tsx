import { useFrame } from '@react-three/fiber';
import { advanceSimulationClock } from './ai/laraLifeStore';
import { cameraState } from './cameraState';
import { isAppIdle } from './idleState';

export function SimulationClock({ onFrame, paused = false }: { onFrame?: () => void; paused?: boolean }) {
  useFrame((_, delta) => {
    if (!document.hidden && cameraState.isSceneLaunched && !isAppIdle() && !paused) {
      onFrame?.();
      advanceSimulationClock(delta);
    }
  }, -1);
  return null;
}
