import type { SimInstruction } from '../objects/types';
import type { RouteWaitCode } from './routeService';

// Give steering and the asynchronous crowd detour several seconds to resume a step.
const STALL_SECONDS = 3;

export function createStallRecovery() {
  let current: SimInstruction | undefined;
  let elapsed = 0;
  let retried = false;
  return (instruction: SimInstruction, dt: number, moving: boolean, waitCode?: RouteWaitCode) => {
    if (instruction !== current) { current = instruction; elapsed = 0; retried = false; }
    if (moving) { elapsed = 0; return; }
    if (waitCode && waitCode !== 'step_rejected' && waitCode !== 'geometry_blocked') {
      // Only a geometry-rejected step needs recovery; doors, planning, yielding and room admission have their own waits.
      elapsed = 0;
      return;
    }
    elapsed += dt;
    if (elapsed < STALL_SECONDS) return;
    elapsed = 0;
    if (retried) return 'abandon';
    retried = true;
    return 'replan';
  };
}
