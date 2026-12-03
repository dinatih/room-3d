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
export const SIMS4_REAL_SIM_GLB_PATH = '/models/sims4_real_sim.glb';
export const SIMS4_META_PATH = '/models/sims4_reference_animations.meta.json';
export const SIMS4_CATALOG_PATH = '/animations/sims4/catalog.json';
export const SIMS4_OBJECTS_INDEX_PATH = '/animations/sims4/objects_index.json';

export interface Sims4ObjectsIndexJson {
  totalA2oCategories: number;
  matchedCategories: number;
  categories: Record<string, { name: string; inst: string }>;
}

export type Sims4ActorPrefix = 'a' | 'a2a' | 'a2o';

export interface Sims4CatalogClip {
  name: string;
  prefix: Sims4ActorPrefix;
  category: string;
  ticks: number;
  duration: number;
}

export interface Sims4CatalogJson {
  schemaVersion: number;
  rig: {
    name: string;
    instanceHex: string;
  };
  prefixes: Sims4ActorPrefix[];
  categories: string[];
  categoryCounts: number[];
  packages: string[];
  clips: Array<[string, number, number, number, number, number, number, number, number]>;
}

export const SIMS4_PREFIX_LABELS: Record<Sims4ActorPrefix | 'all', string> = {
  all: 'Tous (adultes)',
  a: 'Solo (a_)',
  a2a: 'Duo / Social (a2a_)',
  a2o: 'Objets (a2o_)',
};

/** Path relative to public/ for on-demand Mixamo GLB loaded by useCharacterAnimations */
export function getSims4CacheMixamoPath(clipName: string): string {
  return `animations/sims4/cache/${clipName}.glb`;
}

/** URL for on-demand auRig animation-only GLB loaded by Sims4ReferenceCharacter */
export function getSims4CacheAurigUrl(clipName: string): string {
  return `/animations/sims4/cache/${encodeURIComponent(clipName)}.aurig.glb`;
}

/** URL for on-demand Sims 4 object prop GLB loaded strictly inside Sims4Comparison */
export function getSims4CacheObjectUrl(category: string): string {
  return `/animations/sims4/cache/obj_${encodeURIComponent(category)}.glb`;
}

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
