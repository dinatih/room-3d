export type Sims4Category = 'idle' | 'walk' | 'run' | 'dance' | 'wave' | 'talk' | 'custom';

export interface Sims4ClipMeta {
  id: string;
  name: string;
  label: string;
  category: Sims4Category;
  sourceClip: string;
  ticks: number;
  fps: number;
  duration: number;
  animatedBones: number;
}

export interface Sims4ReferenceMeta {
  rigName: string;
  rigInstance: string;
  boneCount: number;
  restHeightMeters: number;
  restHeightCm: number;
  coordinateSystem: string;
  glbSizeBytes: number;
  clips: Sims4ClipMeta[];
}

export interface Sims4LoadedInfo {
  clipNames: string[];
  clipDurations: Record<string, number>;
  boneCount: number;
  measuredHeightCm: number;
  rawHeightMeters: number;
}

export const SIMS4_GLB_PATH = '/models/sims4_reference_animations.glb';
export const SIMS4_META_PATH = '/models/sims4_reference_animations.meta.json';

export const SIMS4_CATEGORY_LABELS: Record<Sims4Category | 'all', string> = {
  all: 'Toutes',
  idle: 'Attente',
  walk: 'Marche',
  run: 'Course',
  dance: 'Danse',
  wave: 'Salut',
  talk: 'Discussion',
  custom: 'Autres',
};

/** Convert a Sims 4 GLB animation name (e.g. 'dance_arm_swing') to the registered room-3d animation ID ('sims4-dance-arm-swing'). */
export function sims4ClipToProjectAnimId(clipName: string): string {
  return `sims4-${clipName.replace(/_/g, '-').toLowerCase()}`;
}

/** Suggested matching non-Sims4 project animation id by category */
export const SIMS4_CATEGORY_TO_PROJECT_ANIM: Record<Sims4Category, string> = {
  idle: 'idle',
  walk: 'walking',
  run: 'running',
  dance: 'dance',
  wave: 'waving',
  talk: 'talking',
  custom: 'idle',
};
