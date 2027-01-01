import type { AnimationDefinition } from './animationRegistry';
import rawDefinitions from './sims4YogaManifest.json';

/** Clips `a2o_yoga_*` (Sims 4, auRig) utilisés dans le cours de yoga à la place du mocap MOYO. */
export const SIMS4_YOGA_DEFINITIONS: AnimationDefinition[] = rawDefinitions as AnimationDefinition[];
