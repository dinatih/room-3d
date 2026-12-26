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

const DANCE_POOL: AffordancePool = { animationsRandom: 'dance' };
const DANCE_TIGHT_POOL: AffordancePool = { animationsRandom: 'dance-tight' };

export const AFFORDANCE_POOLS: Record<string, AffordancePool> = {
  'garden-conversation:chat': { multiActorPool: ['conversation'], multiActorCount: 1 },
  'garden-fresh-air:breathe': { animationsRandom: 'dance', repeatCount: 2, repeatVariation: false },
  'building-b-corridor-end:watchdog': DANCE_POOL,
  'building-b-corridor:trash': DANCE_POOL,
  'building-b-garden:admire': DANCE_POOL,
  'est-neighbor-flat:salsa-samba': { animationsRandom: ['salsa', 'samba'], repeatCount: 6, repeatVariation: true },
  'est-neighbor-flat:bachata-2': { animationsRandom: ['bachata'], repeatCount: 6, repeatVariation: true },
  'est-neighbor-flat:combat-3': { animationsRandom: 'combat', repeatCount: 6, repeatVariation: true },
  'est-neighbor-flat:locomotion-4': { animationsRandom: 'locomotion', repeatCount: 6, repeatVariation: true },
  'est-neighbor-flat:interactions-5': { animationsRandom: 'interactions', repeatCount: 6, repeatVariation: true },
  'est-neighbor-flat:poses-6': { animationsRandom: 'poses-idles', repeatCount: 6, repeatVariation: true },
  'est-neighbor-flat:hip-hop-breakdance': { animationsRandom: ['hiphop', 'breakdance'], repeatCount: 6, repeatVariation: true },
  'est-neighbor-flat:pnz': { animationsRandom: ['reggaeton', 'musical-theater', 'zumba', 'oriental'], repeatCount: 6, repeatVariation: true },
  'rain-dance:dance-in-rain': { animationsRandom: 'dance-from-npz', repeatCount: 4, repeatVariation: true },
  'multi-actor-zone:multi-actor-random': {
    get multiActorPool() {
      return getAllMultiActorAnimationIds();
    },
    multiActorCount: 3,
  },
  'hugs-point:hugs-trio': { multiActorPool: ['pop_dance', 'eye_to_eye', 'kiss_man_woman', 'kiss'], multiActorCount: 3 },
  'interx-affection-point:interx-random': { multiActorCount: 1 },
  'interx-affection-point:massage': { multiActorCount: 1 },
  'interx-affection-sequence-point:interx-random-10': { multiActorCount: 10 },
  'interx-affection-garden-point:interx-random': { multiActorCount: 1 },
  'interx-affection-garden-point:massage': { multiActorCount: 1 },
  'inyeong-cha-hugs-point:hugs-6': { multiActorPool: INYEONG_CHA_MULTI_ACTOR_IDS, multiActorCount: 6 },
  'combat-point:combat-session': {
    get multiActorPool() {
      return MULTI_ACTOR_ANIMATIONS.filter(def => def.isCombat).map(def => def.id);
    },
    multiActorCount: 3,
  },
  'dance-bed-east-north:dance': DANCE_TIGHT_POOL,
  'dance-mirror-south:dance': DANCE_TIGHT_POOL,
};

export function getAffordancePool(objectId?: string, slotId?: string): AffordancePool | undefined {
  if (!objectId || !slotId) return undefined;
  return AFFORDANCE_POOLS[`${objectId}:${slotId}`];
}
