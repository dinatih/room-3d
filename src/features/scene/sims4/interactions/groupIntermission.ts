import type { SimInstruction } from '../objects/types';
import type { createSocialScenes } from './multiActorScenes';
import type { SimId } from '../autonomy/simInfo';
import { URGENT_BLADDER_MOTIVE, type Motives } from '../autonomy/life';

export function createSimsGroupIntermission(id: SimId, scenes: ReturnType<typeof createSocialScenes>, needs: Motives) {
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
