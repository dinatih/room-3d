import preset from './sims4LuciaPreset.json';

export const SIMS4_LUCIA_GLB_PATH = '/models/sims4_lucia.glb';
export const SIMS4_LUCIA_HEIGHT_CM = 170.0;
// The CAS high ponytail reaches 190.49 cm in bind pose before scaling to Lucia's height.
export const SIMS4_LUCIA_SCALE = 100 * SIMS4_LUCIA_HEIGHT_CM / 190.49;
export const SIMS4_LUCIA_PRESET = preset;
