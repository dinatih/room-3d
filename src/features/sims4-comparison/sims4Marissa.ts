import preset from './sims4MarissaPreset.json';

export const SIMS4_MARISSA_GLB_PATH = '/models/sims4_marissa.glb';
export const SIMS4_MARISSA_HEIGHT_CM = 173.4;
// Sims 4 fit mesh reaches 187.86 cm in bind pose before scaling to Marissa's height.
export const SIMS4_MARISSA_SCALE = 100 * SIMS4_MARISSA_HEIGHT_CM / 187.86;
export const SIMS4_MARISSA_PRESET = preset;
