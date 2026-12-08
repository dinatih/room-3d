import preset from './sims4LaraPreset.json';
import type { Sims4ClothingIndexJson } from './sims4Types';

export const SIMS4_LARA_GLB_PATH = '/models/sims4_lara.glb';
export const SIMS4_LARA_HEIGHT_CM = 173.4;
// The CAS braid reaches 187.9 cm in bind pose before scaling to Lara Native's height.
export const SIMS4_LARA_SCALE = 100 * SIMS4_LARA_HEIGHT_CM / 187.9;

export type Sims4LaraLook = {
  morph: 'standard' | 'thin' | 'curvy' | 'fit';
  kind: 't' | 'f';
  top: string;
  bottom: string;
  fullBody: string;
  shoes: string;
  hair: string;
  glasses: boolean;
  gloves: boolean;
};

export const SIMS4_LARA_DEFAULT_LOOK: Sims4LaraLook = {
  ...preset, morph: 'standard', kind: 't', fullBody: '', glasses: true, gloves: true,
};

export function sims4LaraLookPath(look: Sims4LaraLook, categories: Sims4ClothingIndexJson['categories']): string {
  if (look.morph === 'standard' && look.kind === 't' && look.glasses && look.gloves
    && look.top === preset.top && look.bottom === preset.bottom && look.shoes === preset.shoes && look.hair === preset.hair) {
    return SIMS4_LARA_GLB_PATH;
  }

  const fullBody = look.kind === 'f';
  const main = fullBody ? categories.fullBody.indexOf(look.fullBody) : categories.top.indexOf(look.top);
  const bottom = fullBody ? -1 : categories.bottom.indexOf(look.bottom);
  const shoes = categories.shoes.indexOf(look.shoes);
  const hair = categories.hair.indexOf(look.hair);
  if (main < 0 || (!fullBody && bottom < 0) || shoes < 0 || hair < 0) {
    throw new Error('Une pièce sélectionnée est absente du catalogue Sims 4.');
  }
  return `/animations/sims4/cache/outfit_lara_${look.morph}_${look.kind}${main}_${bottom}_${shoes}_${hair}_${Number(look.glasses)}_${Number(look.gloves)}.glb`;
}

export async function fetchSims4Look(path: string) {
  const response = await fetch(path);
  if (!response.ok) throw new Error(`Le Studio n’a pas pu générer le modèle Sims 4 (${response.status}).`);
  const bytes = await response.arrayBuffer();
  if (bytes.byteLength < 12 || new DataView(bytes).getUint32(0, true) !== 0x46546c67) {
    throw new Error('Le Studio n’a pas reçu de modèle Sims 4.');
  }
}
