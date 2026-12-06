export type Sims4DogRigKind = 'alrig' | 'adrig';

export const SIMS4_DOG_CATALOG_PATH = '/animations/sims4/dog_catalog.json';
export const SIMS4_DOG_AL_REFERENCE_GLB_PATH = '/models/sims4_dog_al_reference.glb';
export const SIMS4_DOG_AD_REFERENCE_GLB_PATH = '/models/sims4_dog_ad_reference.glb';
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
  rig: Sims4DogRigKind;
}

export const SIMS4_DOG_ESSENTIAL_PRESETS: readonly Sims4DogPreset[] = [
  { value: 'al_CAS_idle_stand_x', label: 'Attente debout (CAS Idle · petit)', rig: 'alrig' },
  { value: 'al_idle_breathe_x', label: 'Respiration debout (petit)', rig: 'alrig' },
  { value: 'al_loco_walk', label: 'Marche (cycle complet · petit)', rig: 'alrig' },
  { value: 'al_loco_trot', label: 'Trot (cycle complet · petit)', rig: 'alrig' },
  { value: 'al_loco_run', label: 'Course / Galop (cycle complet · petit)', rig: 'alrig' },
  { value: 'al_CAS_idle_sitOnGround_x', label: 'Assis au sol (petit)', rig: 'alrig' },
  { value: 'al_sleep_curl_loop_x', label: 'Sommeil en boule (petit)', rig: 'alrig' },
  { value: 'al_sleep_laze_loop_x', label: 'Sommeil détendu (petit)', rig: 'alrig' },
  { value: 'al_sniff_low_x', label: 'Renifler au sol (petit)', rig: 'alrig' },
  { value: 'al_shakeOff_x', label: 'Se secouer (petit)', rig: 'alrig' },
  { value: 'al_pee_male_x', label: 'Uriner (petit)', rig: 'alrig' },
  { value: 'al2o_bowl_eat_loop1_x', label: 'Manger à la gamelle (petit)', rig: 'alrig' },
  { value: 'al_tricksAndTraining_sit_succeed_x', label: 'Tour — Assis (petit)', rig: 'alrig' },
  { value: 'al_tricksAndTraining_lieDown_succeed_x', label: 'Tour — Couché (petit)', rig: 'alrig' },
  { value: 'al_tricksAndTraining_rollOver_succeed_x', label: 'Tour — Roulade (petit)', rig: 'alrig' },
  { value: 'al_tricksAndTraining_playDead_succeed_x', label: 'Tour — Faire le mort (petit)', rig: 'alrig' },
  { value: 'al_tricksAndTraining_speak_succeed_x', label: 'Tour — Aboyer (petit)', rig: 'alrig' },
  { value: 'ad_CAS_idle_stand_x', label: 'Attente debout (CAS Idle · grand)', rig: 'adrig' },
  { value: 'ad_loco_walk', label: 'Marche (cycle complet · grand)', rig: 'adrig' },
  { value: 'ad_loco_trot', label: 'Trot (cycle complet · grand)', rig: 'adrig' },
  { value: 'ad_loco_run', label: 'Course / Galop (cycle complet · grand)', rig: 'adrig' },
  { value: 'ad_CAS_idle_sitOnGround_x', label: 'Assis au sol (grand)', rig: 'adrig' },
  { value: 'ad_sleep_curl_loop_x', label: 'Sommeil en boule (grand)', rig: 'adrig' },
  { value: 'ad2o_bowl_eat_loop1_x', label: 'Manger à la gamelle (grand)', rig: 'adrig' },
];

export function inferSims4DogRig(clipName: string): Sims4DogRigKind {
  return clipName.startsWith('ad') || clipName.includes('2ad_') ? 'adrig' : 'alrig';
}

export function getSims4DogCacheUrl(clipName: string, rig: Sims4DogRigKind, comparison = true): string {
  const prefix = comparison ? 'comparison/' : '';
  return `/animations/sims4/cache/${prefix}${encodeURIComponent(clipName)}.${rig}.glb`;
}
