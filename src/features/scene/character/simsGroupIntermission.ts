import type { AgentInstruction } from '../ai/aiTypes';
import type { createSimsDuoScenes } from './simsDuoScenes';
import type { StudioSimId } from './simsProfiles';
import type { Needs } from './simsaLife';

const URGENT_TOILET_NEED = 0.85;

export function createSimsGroupIntermission(id: StudioSimId, scenes: ReturnType<typeof createSimsDuoScenes>, needs: Needs) {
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
