import type { AnimationDefinition } from './animationRegistry';
import type { Sims4RigAnchor } from '../../sims4-comparison/sims4Types';
import rawDefinitions from './sims4YogaManifest.json';

type Sims4YogaDefinition = AnimationDefinition & { matPlacement: Sims4RigAnchor };

/** Le tapis de référence Sims 4 est allongé sur X, le modèle du Studio sur Z. */
export const SIMS4_YOGA_MAT_MODEL_YAW = Math.PI / 2;

/** Les placements CLIP sont exprimés en mètres dans le repère natif de yogaMat. */
export const SIMS4_YOGA_DEFINITIONS = rawDefinitions as Sims4YogaDefinition[];

const placements = new Map(SIMS4_YOGA_DEFINITIONS.map(({ id, matPlacement }) => [id, matPlacement]));

export const getSims4YogaMatPlacement = (id: string) => placements.get(id);
