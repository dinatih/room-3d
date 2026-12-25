import type { AgentInstruction } from '../objects/types';
import type { createSimsMultiActorScenes } from './multiActorScenes';
import type { StudioSimId } from '../autonomy/simInfo';
import { URGENT_TOILET_NEED, type Needs } from '../autonomy/life';

export function createSimsGroupIntermission(id: StudioSimId, scenes: ReturnType<typeof createSimsMultiActorScenes>, needs: Needs) {
  let visited = false;
  return {
    duringConversation() {
      if (needs.toilet >= URGENT_TOILET_NEED) scenes.requestBreak(id);
    },
    boundary(toilet: () => AgentInstruction[], configure: (steps: AgentInstruction[]) => void, rejoin: () => boolean, wait: () => void) {
      if (scenes.isOnBreak(id)) {
        if (visited && needs.toilet < URGENT_TOILET_NEED) {
          visited = false;
          scenes.returnFromBreak(id);
          if (rejoin()) return true;
        } else {
          const route = toilet();
          if (route.length) { visited = true; configure(route); }
          else wait();
          return true;
        }
      } else visited = false;
      if (!scenes.isJoining(id)) return false;
      wait();
      return true;
    },
  };
}
