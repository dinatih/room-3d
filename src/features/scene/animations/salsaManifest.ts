import type { AnimationDefinition } from './animationRegistry';
import rawManifest from './salsaManifest.json';

export interface SalsaPairDefinition {
  id: string;
  label: string;
  animA: string;
  animB: string;
  duration: number;
  offsetA: [number, number, number];
  rotA: number;
  offsetB: [number, number, number];
  rotB: number;
  tags: string[];
}

export const SALSA_DEFINITIONS = rawManifest.definitions as AnimationDefinition[];
export const SALSA_PAIRS = rawManifest.pairs as SalsaPairDefinition[];

const salsaIds = new Set(SALSA_DEFINITIONS.map(def => def.id));

export const isSalsaAnimation = (id: string) => salsaIds.has(id);
