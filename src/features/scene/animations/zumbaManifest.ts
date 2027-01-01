import type { AnimationDefinition } from './animationRegistry';
import rawDefinitions from './zumbaManifest.json';

export const ZUMBA_DEFINITIONS = rawDefinitions as AnimationDefinition[];

const zumbaIds = new Set(ZUMBA_DEFINITIONS.map(def => def.id));

export const isZumbaAnimation = (id: string) => zumbaIds.has(id);
