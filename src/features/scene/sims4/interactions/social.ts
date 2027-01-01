import type { SimId } from '../autonomy/simInfo';

export const SIMS_HAIRSTYLES = {
  braid: { label: 'Tresse sur le côté', part: 'yfHair_EP02BraidSide_NeutralBlack' },
  bun: { label: 'Chignon haut', part: 'yfHair_BunLargeHigh_NeutralBlack' },
} as const;
export type SimsHairStyle = keyof typeof SIMS_HAIRSTYLES;
export type SimsHairChoice = { style: SimsHairStyle; path: string };
export const SIMS_DANCE_TEMPOS = { slow: 0.8, normal: 1, fast: 1.2 };
export type SimsDanceTempo = keyof typeof SIMS_DANCE_TEMPOS;

export type SimsSocialInteraction = { host: SimId; guest: SimId } & (
  | { kind: 'mutualMassage'; receiver: SimId }
  | { kind: 'hairStyling'; hair: SimsHairChoice; reviewing: boolean }
  | { kind: 'danceTogether'; accepted: boolean; tempo: SimsDanceTempo }
);

export type SimsSocialDecision =
  | { type: 'kissNGrind'; host: SimId; action: 'accept' | 'decline' | 'finish' }
  | { type: 'massage'; action: 'swap' | 'extend' | 'finish' }
  | { type: 'hair'; action: 'keep' | 'discard' }
  | { type: 'hair'; action: 'retouch'; hair: SimsHairChoice }
  | { type: 'dance'; action: 'accept' | 'decline' }
  | { type: 'dance'; action: 'tempo'; tempo: SimsDanceTempo };
