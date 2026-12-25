import { DUO_ANIMATIONS, getAllDuoAnimationIds } from '../animations/duoAnimations';

export interface LeisureSlotPool {
  animationsRandom?: string | string[];
  duoPool?: string[];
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

const YOGA_POOL: LeisureSlotPool = { animationsRandom: 'yoga' };
const DANCE_POOL: LeisureSlotPool = { animationsRandom: 'dance' };
const DANCE_TIGHT_POOL: LeisureSlotPool = { animationsRandom: 'dance-tight' };

export const LEISURE_SLOT_POOLS: Record<string, LeisureSlotPool> = {
  'garden-conversation:chat': { duoPool: ['conversation'] },
  'garden-fresh-air:breathe': DANCE_POOL,
  'building-b-corridor-end:watchdog': DANCE_POOL,
  'building-b-corridor:trash': DANCE_POOL,
  'building-b-garden:admire': DANCE_POOL,
  'west-neighbor-flat:yoga': YOGA_POOL,
  'west-neighbor-flat:yoga-2': YOGA_POOL,
  'west-neighbor-flat:yoga-3': YOGA_POOL,
  'west-neighbor-flat:yoga-4': YOGA_POOL,
  'west-neighbor-flat:yoga-5': YOGA_POOL,
  'west-neighbor-flat:yoga-6': YOGA_POOL,
  'west-neighbor-flat:yoga-7': YOGA_POOL,
  'west-neighbor-flat:yoga-8': YOGA_POOL,
  'est-neighbor-flat:salsa-samba': { animationsRandom: ['salsa', 'samba'] },
  'est-neighbor-flat:bachata-2': { animationsRandom: ['bachata'] },
  'est-neighbor-flat:combat-3': { animationsRandom: 'combat' },
  'est-neighbor-flat:locomotion-4': { animationsRandom: 'locomotion' },
  'est-neighbor-flat:interactions-5': { animationsRandom: 'interactions' },
  'est-neighbor-flat:poses-6': { animationsRandom: 'poses-idles' },
  'est-neighbor-flat:hip-hop-breakdance': { animationsRandom: ['hiphop', 'breakdance'] },
  'est-neighbor-flat:pnz': { animationsRandom: ['reggaeton', 'musical-theater', 'zumba', 'oriental'] },
  'rain-dance:dance-in-rain': { animationsRandom: 'dance-from-npz' },
  'duo-zone:duo-random': {
    get duoPool() {
      return getAllDuoAnimationIds();
    },
  },
  'hugs-point:hugs-trio': { duoPool: ['pop_dance', 'eye_to_eye', 'kiss_man_woman', 'kiss'] },
  'inyeong-cha-hugs-point:hugs-6': { duoPool: INYEONG_CHA_DUO_IDS },
  'combat-point:combat-session': {
    get duoPool() {
      return DUO_ANIMATIONS.filter(def => def.isCombat).map(def => def.id);
    },
  },
  'dance-bed-east-north:dance': DANCE_TIGHT_POOL,
  'dance-mirror-south:dance': DANCE_TIGHT_POOL,
};

export function getLeisureSlotPool(objectId?: string, slotId?: string): LeisureSlotPool | undefined {
  if (!objectId || !slotId) return undefined;
  return LEISURE_SLOT_POOLS[`${objectId}:${slotId}`];
}
