import { MULTI_ACTOR_ANIMATIONS, getAllMultiActorAnimationIds } from '../../animations/multiActorAnimations';

export interface AffordancePool {
  animationsRandom?: string | string[];
  repeatCount?: number;
  repeatVariation?: boolean;
  multiActorPool?: string[];
  multiActorCount?: number;
}

// At 90°, p2 starts in the chest-bench; date_bearhug's walk crosses the fence and garden furniture.
const INYEONG_CHA_MULTI_ACTOR_IDS = [
  'slow_dance',
  'eye_to_eye',
  'farewell_kiss',
  'kiss_man_woman',
  'kiss',
  'pop_dance',
  'energetic_dance',
];

export const AFFORDANCE_POOLS: Record<string, AffordancePool> = {
  'garden-conversation:chat': { multiActorPool: ['conversation'], multiActorCount: 1 },
  'multi-actor-zone:multi-actor-random': {
    get multiActorPool() {
      return getAllMultiActorAnimationIds();
    },
    multiActorCount: 3,
  },
  'hugs-point:hugs-trio': { multiActorPool: ['pop_dance', 'eye_to_eye', 'kiss_man_woman', 'kiss'], multiActorCount: 3 },
  'inyeong-cha-hugs-point:hugs-6': { multiActorPool: INYEONG_CHA_MULTI_ACTOR_IDS, multiActorCount: 6 },
  'combat-point:combat-session': {
    get multiActorPool() {
      return MULTI_ACTOR_ANIMATIONS.filter(def => def.isCombat).map(def => def.id);
    },
    multiActorCount: 3,
  },
};

export function getAffordancePool(objectId?: string, slotId?: string): AffordancePool | undefined {
  if (!objectId || !slotId) return undefined;
  return AFFORDANCE_POOLS[`${objectId}:${slotId}`];
}
