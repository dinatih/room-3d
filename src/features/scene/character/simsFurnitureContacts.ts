import type { AnimationAction } from 'three';

export const FURNITURE_CONTACTS = {
  sofa: 'Dos · canapé Est',
  bath: 'Pieds · baignoire',
  counter: 'Main · plan de travail',
} as const;
export type FurnitureContact = keyof typeof FURNITURE_CONTACTS;
export type FurnitureContacts = {
  target: FurnitureContact;
  show: boolean;
  paused: boolean;
  offsets: Record<FurnitureContact, [number, number, number]>;
};
export const initialFurnitureContacts: FurnitureContacts = {
  target: 'sofa', show: false, paused: false,
  offsets: { sofa: [0, 0, 0], bath: [0, 0, 0], counter: [0, 0, 0] },
};

// Navigation enters from the front. The lounge pose turns so the head rests toward
// the raised armrest at the +Z end of the east sofa.
export const LOUNGE_YAW_OFFSET = -Math.PI / 2;

// Upholstery top in cm. The calibrated auRig posture rests at 0.332 m
// above the floor on the source rig, before either avatar is scaled.
export const SOFA_CUSHION_TOP = 48.4;
export const LOUNGE_SUPPORT_Y = 0.332;

export function loungeWeight(action: AnimationAction, entry: boolean, exit: boolean, seated: boolean) {
  if (seated) return 1;
  if (!entry && !exit) return 0;
  const progress = Math.min(1, action.time / action.getClip().duration);
  return entry ? progress : 1 - progress;
}
