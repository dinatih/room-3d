import { DUO_ANIMATIONS, getAllDuoAnimationIds } from '../../animations/duoAnimations';

export interface LeisureSlotPool {
  animationsRandom?: string | string[];
  repeatCount?: number;
  repeatVariation?: boolean;
  duoPool?: string[];
  duoCount?: number;
}

// At 90°, p2 starts in the chest-bench; date_bearhug's walk crosses the fence and garden furniture.
const INYEONG_CHA_DUO_IDS = [
  'slow_dance',
  'eye_to_eye',
  'farewell_kiss',
  'kiss_man_woman',
  'kiss',
  'pop_dance',
  'energetic_dance',
];

const DANCE_POOL: LeisureSlotPool = { animationsRandom: 'dance' };
const DANCE_TIGHT_POOL: LeisureSlotPool = { animationsRandom: 'dance-tight' };

export const LEISURE_SLOT_POOLS: Record<string, LeisureSlotPool> = {
  'garden-conversation:chat': { duoPool: ['conversation'], duoCount: 1 },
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
  'duo-zone:duo-random': {
    get duoPool() {
      return getAllDuoAnimationIds();
    },
    duoCount: 3,
  },
  'hugs-point:hugs-trio': { duoPool: ['pop_dance', 'eye_to_eye', 'kiss_man_woman', 'kiss'], duoCount: 3 },
  'interx-affection-point:interx-random': { duoCount: 1 },
  'interx-affection-point:massage': { duoCount: 1 },
  'interx-affection-sequence-point:interx-random-10': { duoCount: 10 },
  'interx-affection-garden-point:interx-random': { duoCount: 1 },
  'interx-affection-garden-point:massage': { duoCount: 1 },
  'inyeong-cha-hugs-point:hugs-6': { duoPool: INYEONG_CHA_DUO_IDS, duoCount: 6 },
  'combat-point:combat-session': {
    get duoPool() {
      return DUO_ANIMATIONS.filter(def => def.isCombat).map(def => def.id);
    },
    duoCount: 3,
  },
  'dance-bed-east-north:dance': DANCE_TIGHT_POOL,
  'dance-mirror-south:dance': DANCE_TIGHT_POOL,
};

export function getLeisureSlotPool(objectId?: string, slotId?: string): LeisureSlotPool | undefined {
  if (!objectId || !slotId) return undefined;
  return LEISURE_SLOT_POOLS[`${objectId}:${slotId}`];
}
