import type { SimInstruction } from '../objects/types';
import type { createSimsMultiActorScenes } from './multiActorScenes';
import type { StudioSimId } from '../autonomy/simInfo';
import { URGENT_BLADDER_MOTIVE, type Needs } from '../autonomy/life';

export function createSimsGroupIntermission(id: StudioSimId, scenes: ReturnType<typeof createSimsMultiActorScenes>, needs: Needs) {
  let visited = false;
  return {
    duringConversation() {
      if (needs.bladder <= URGENT_BLADDER_MOTIVE) scenes.requestBreak(id);
    },
    boundary(toilet: () => SimInstruction[], configure: (steps: SimInstruction[]) => void, rejoin: () => boolean, wait: () => void) {
      if (scenes.isOnBreak(id)) {
        if (visited && needs.bladder > URGENT_BLADDER_MOTIVE) {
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
