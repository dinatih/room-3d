export const SIMS4_DOG_CATALOG_PATH = '/animations/sims4/dog_catalog.json';
export const SIMS4_DOG_AL_REFERENCE_GLB_PATH = '/models/sims4_dog_al_reference.glb';
export const USHIRO_ALRIG_GLB_PATH = '/characters/ushiro/ushiro_alrig.glb';
export const ULOTTE_ALRIG_GLB_PATH = '/characters/dachshund-sculpt/dog_alrig.glb';

export interface Sims4DogCatalogJson {
  schemaVersion: number;
  rigs: Record<string, { name: string; instanceHex: string }>;
  prefixes: string[];
  categories: string[];
  categoryCounts: number[];
  packages: string[];
  clips: Array<[string, number, number, number, number, number, number, number, number]>;
}

export interface Sims4DogCatalogClip {
  name: string;
  prefix: string;
  category: string;
  ticks: number;
  duration: number;
}

export interface Sims4DogPreset {
  value: string;
  label: string;
}

export const SIMS4_DOG_ESSENTIAL_PRESETS: readonly Sims4DogPreset[] = [
  { value: 'al_CAS_idle_stand_x', label: 'Attente debout (CAS Idle)' },
  { value: 'al_idle_breathe_x', label: 'Respiration debout' },
  { value: 'al_loco_walk', label: 'Marche (cycle complet)' },
  { value: 'al_loco_trot', label: 'Trot (cycle complet)' },
  { value: 'al_loco_run', label: 'Course / Galop (cycle complet)' },
  { value: 'al_CAS_idle_sitOnGround_x', label: 'Assis au sol' },
  { value: 'al_sleep_curl_loop_x', label: 'Sommeil en boule' },
  { value: 'al_sleep_laze_loop_x', label: 'Sommeil détendu' },
  { value: 'al_sniff_low_x', label: 'Renifler au sol' },
  { value: 'al_shakeOff_x', label: 'Se secouer' },
  { value: 'al_pee_male_x', label: 'Uriner' },
  { value: 'al2o_bowl_eat_loop1_x', label: 'Manger à la gamelle' },
  { value: 'al_tricksAndTraining_sit_succeed_x', label: 'Tour — Assis' },
  { value: 'al_tricksAndTraining_lieDown_succeed_x', label: 'Tour — Couché' },
  { value: 'al_tricksAndTraining_rollOver_succeed_x', label: 'Tour — Roulade' },
  { value: 'al_tricksAndTraining_playDead_succeed_x', label: 'Tour — Faire le mort' },
  { value: 'al_tricksAndTraining_speak_succeed_x', label: 'Tour — Aboyer' },
];

export function getSims4DogCacheUrl(clipName: string, comparison = true): string {
  const prefix = comparison ? 'comparison/' : '';
  return `/animations/sims4/cache/${prefix}${encodeURIComponent(clipName)}.alrig.glb`;
}
