import { SIMS4_EXTRA_PRESETS } from '../../../sims4-comparison/sims4Characters';
import { SIMS4_LUCIA_GLB_PATH, SIMS4_LUCIA_HEIGHT_CM, SIMS4_LUCIA_SCALE } from '../../../sims4-comparison/sims4Lucia';
import { SIMS4_MARISSA_SCALE } from '../../../sims4-comparison/sims4Marissa';
import { SIMS4_REAL_SIM_GLB_PATH } from '../../../sims4-comparison/sims4Types';
import { SIMS4_AURIG_DEFAULT_ROOT_Y } from '../sims4AurigRuntime';
import type { OutfitCategory } from '../sims4Tuning';

export const MAX_SIMS_FRAME_DELTA = 0.1;
const DINATIH_STANDARD_SCALE = 100 * SIMS4_AURIG_DEFAULT_ROOT_Y / 0.9799902483156456;

export interface StudioActorConfig {
  id: StudioSimId;
  glbPath: string;
  height?: number;
  realScale: number;
  defaultScale: number;
  label: string;
  spawnZone: ExtraSim['spawnZone'];
  walkClip?: string;
}

export function studioActorScale(actor: StudioActorConfig, useRealHeight: boolean): number {
  return useRealHeight ? actor.realScale : actor.defaultScale;
}

export const SIMSA_ACTOR: StudioActorConfig = {
  id: 'simsa',
  glbPath: SIMS4_REAL_SIM_GLB_PATH,
  realScale: 100,
  defaultScale: 100,
  label: 'Simsa',
  spawnZone: 'living',
  walkClip: 'walk_female',
};

export const EXTRA_SIMS = [
  { id: 'dinatih', glbPath: '/models/dinatih_everyday.glb', height: 181, realScale: 100, defaultScale: DINATIH_STANDARD_SCALE, label: 'Dinatih', spawnZone: 'living' },
  { id: 'marissa-sim', glbPath: '/models/sims4_marissa.glb', height: 173.4, realScale: SIMS4_MARISSA_SCALE, defaultScale: 100, label: 'Marissa Sim', spawnZone: 'living' },
  { id: 'rosanna-sim', glbPath: SIMS4_EXTRA_PRESETS.rosanna.glbPath, height: SIMS4_EXTRA_PRESETS.rosanna.height, realScale: SIMS4_EXTRA_PRESETS.rosanna.scale, defaultScale: 100, label: SIMS4_EXTRA_PRESETS.rosanna.label, spawnZone: SIMS4_EXTRA_PRESETS.rosanna.spawnZone },
  { id: 'delphina-sim', glbPath: SIMS4_EXTRA_PRESETS.delphina.glbPath, height: SIMS4_EXTRA_PRESETS.delphina.height, realScale: SIMS4_EXTRA_PRESETS.delphina.scale, defaultScale: 100, label: SIMS4_EXTRA_PRESETS.delphina.label, spawnZone: SIMS4_EXTRA_PRESETS.delphina.spawnZone },
  { id: 'cha-sim', glbPath: SIMS4_EXTRA_PRESETS.cha.glbPath, height: SIMS4_EXTRA_PRESETS.cha.height, realScale: SIMS4_EXTRA_PRESETS.cha.scale, defaultScale: 100, label: SIMS4_EXTRA_PRESETS.cha.label, spawnZone: SIMS4_EXTRA_PRESETS.cha.spawnZone },
  { id: 'sabira-sim', glbPath: SIMS4_EXTRA_PRESETS.sabira.glbPath, height: SIMS4_EXTRA_PRESETS.sabira.height, realScale: SIMS4_EXTRA_PRESETS.sabira.scale, defaultScale: 100, label: SIMS4_EXTRA_PRESETS.sabira.label, spawnZone: SIMS4_EXTRA_PRESETS.sabira.spawnZone },
  { id: 'sara-sim', glbPath: SIMS4_EXTRA_PRESETS.sara.glbPath, height: SIMS4_EXTRA_PRESETS.sara.height, realScale: SIMS4_EXTRA_PRESETS.sara.scale, defaultScale: 100, label: SIMS4_EXTRA_PRESETS.sara.label, spawnZone: SIMS4_EXTRA_PRESETS.sara.spawnZone },
  { id: 'helena-sim', glbPath: SIMS4_EXTRA_PRESETS.helena.glbPath, height: SIMS4_EXTRA_PRESETS.helena.height, realScale: SIMS4_EXTRA_PRESETS.helena.scale, defaultScale: 100, label: SIMS4_EXTRA_PRESETS.helena.label, spawnZone: SIMS4_EXTRA_PRESETS.helena.spawnZone },
  { id: 'lucia-sim', glbPath: SIMS4_LUCIA_GLB_PATH, height: SIMS4_LUCIA_HEIGHT_CM, realScale: SIMS4_LUCIA_SCALE, defaultScale: 100, label: 'Lucia Sim', spawnZone: 'living' },
  { id: 'inyeong-sim', glbPath: SIMS4_EXTRA_PRESETS.inyeong.glbPath, height: SIMS4_EXTRA_PRESETS.inyeong.height, realScale: SIMS4_EXTRA_PRESETS.inyeong.scale, defaultScale: 100, label: SIMS4_EXTRA_PRESETS.inyeong.label, spawnZone: SIMS4_EXTRA_PRESETS.inyeong.spawnZone },
  { id: 'angelina-sim', glbPath: SIMS4_EXTRA_PRESETS.angelina.glbPath, height: SIMS4_EXTRA_PRESETS.angelina.height, realScale: SIMS4_EXTRA_PRESETS.angelina.scale, defaultScale: 100, label: SIMS4_EXTRA_PRESETS.angelina.label, spawnZone: SIMS4_EXTRA_PRESETS.angelina.spawnZone },
  { id: 'sandra-sim', glbPath: SIMS4_EXTRA_PRESETS.sandra.glbPath, height: SIMS4_EXTRA_PRESETS.sandra.height, realScale: SIMS4_EXTRA_PRESETS.sandra.scale, defaultScale: 100, label: SIMS4_EXTRA_PRESETS.sandra.label, spawnZone: SIMS4_EXTRA_PRESETS.sandra.spawnZone },
  { id: 'safa-sim', glbPath: SIMS4_EXTRA_PRESETS.safa.glbPath, height: SIMS4_EXTRA_PRESETS.safa.height, realScale: SIMS4_EXTRA_PRESETS.safa.scale, defaultScale: 100, label: SIMS4_EXTRA_PRESETS.safa.label, spawnZone: SIMS4_EXTRA_PRESETS.safa.spawnZone },
  { id: 'rajaa-sim', glbPath: SIMS4_EXTRA_PRESETS.rajaa.glbPath, height: SIMS4_EXTRA_PRESETS.rajaa.height, realScale: SIMS4_EXTRA_PRESETS.rajaa.scale, defaultScale: 100, label: SIMS4_EXTRA_PRESETS.rajaa.label, spawnZone: SIMS4_EXTRA_PRESETS.rajaa.spawnZone },
  { id: 'lgbta-sim', glbPath: SIMS4_EXTRA_PRESETS.lgbta.glbPath, height: SIMS4_EXTRA_PRESETS.lgbta.height, realScale: SIMS4_EXTRA_PRESETS.lgbta.scale, defaultScale: 100, label: SIMS4_EXTRA_PRESETS.lgbta.label, spawnZone: SIMS4_EXTRA_PRESETS.lgbta.spawnZone },
  { id: 'romana-sim', glbPath: SIMS4_EXTRA_PRESETS.romana.glbPath, height: SIMS4_EXTRA_PRESETS.romana.height, realScale: SIMS4_EXTRA_PRESETS.romana.scale, defaultScale: 100, label: SIMS4_EXTRA_PRESETS.romana.label, spawnZone: SIMS4_EXTRA_PRESETS.romana.spawnZone },
] as const;
export type ExtraSim = typeof EXTRA_SIMS[number];
export type StudioSimId = 'simsa' | ExtraSim['id'];
export const STUDIO_SIMS: readonly StudioSimId[] = ['simsa', ...EXTRA_SIMS.map(sim => sim.id)];
export const EXTRA_CHARACTER_IDS = new Set<StudioSimId>([
  'angelina-sim',
  'sandra-sim',
  'safa-sim',
  'rajaa-sim',
  'lgbta-sim',
  'romana-sim',
]);
export const BASE_STUDIO_SIMS: readonly StudioSimId[] = STUDIO_SIMS.filter(id => !EXTRA_CHARACTER_IDS.has(id));
export const EXTRA_CHARACTER_SIMS: readonly StudioSimId[] = STUDIO_SIMS.filter(id => EXTRA_CHARACTER_IDS.has(id));

export function getVisibleSims(enabled: boolean, characterCount: number, extraCharacters: boolean): StudioSimId[] {
  if (!enabled || characterCount <= 0) return [];
  const base = BASE_STUDIO_SIMS.slice(0, characterCount);
  return extraCharacters ? [...base, ...EXTRA_CHARACTER_SIMS] : base;
}
export const SIMS_LABELS: Record<StudioSimId, string> = {
  simsa: 'Simsa',
  dinatih: EXTRA_SIMS[0].label,
  'marissa-sim': EXTRA_SIMS[1].label,
  'rosanna-sim': EXTRA_SIMS[2].label,
  'delphina-sim': EXTRA_SIMS[3].label,
  'cha-sim': EXTRA_SIMS[4].label,
  'sabira-sim': EXTRA_SIMS[5].label,
  'sara-sim': EXTRA_SIMS[6].label,
  'helena-sim': EXTRA_SIMS[7].label,
  'lucia-sim': EXTRA_SIMS[8].label,
  'inyeong-sim': EXTRA_SIMS[9].label,
  'angelina-sim': EXTRA_SIMS[10].label,
  'sandra-sim': EXTRA_SIMS[11].label,
  'safa-sim': EXTRA_SIMS[12].label,
  'rajaa-sim': EXTRA_SIMS[13].label,
  'lgbta-sim': EXTRA_SIMS[14].label,
  'romana-sim': EXTRA_SIMS[15].label,
};

export const SIMS_APPEARANCE: Record<StudioSimId, { emoji: string; color: string }> = {
  simsa: { emoji: '💎', color: '#22c55e' },
  dinatih: { emoji: '🍫', color: '#357abd' },
  'marissa-sim': { emoji: '💇‍♀️', color: '#ff6b9d' },
  'rosanna-sim': { emoji: '🏀', color: '#ff8844' },
  'delphina-sim': { emoji: '🐕️', color: '#00ff88' },
  'cha-sim': { emoji: '🦸', color: '#00ccff' },
  'sabira-sim': { emoji: '🌸', color: '#ffff44' },
  'sara-sim': { emoji: '🧗‍♀️', color: '#ff4444' },
  'helena-sim': { emoji: '🐆', color: '#f39c12' },
  'lucia-sim': { emoji: '🌴', color: '#ff7675' },
  'inyeong-sim': { emoji: '🇰🇷', color: '#e11d48' },
  'angelina-sim': { emoji: '💙', color: '#0088ff' },
  'sandra-sim': { emoji: '🔥', color: '#dc2626' },
  'safa-sim': { emoji: '🏜️', color: '#d6c3a1' },
  'rajaa-sim': { emoji: '🪖', color: '#4b5320' },
  'lgbta-sim': { emoji: '🏳️‍🌈', color: '#ff00cc' },
  'romana-sim': { emoji: '🍷', color: '#800020' },
};

export function isStudioSimId(id: string): id is StudioSimId {
  return Object.prototype.hasOwnProperty.call(SIMS_LABELS, id);
}

export const SIM_PROFILES = {
  simsa: { leisure: 'lounge', drink: 'Bottle', seat: 'Sud', table: 'sims-table', meal: 'cold', rest: 'sofa', restAt: 0.48, socialAt: 0.76 },
  dinatih: { leisure: 'computer', drink: 'Tumbler', seat: 'Sud', table: 'sims-table', meal: 'hot', rest: 'sofa', restAt: 0.52, socialAt: 0.72 },
  'marissa-sim': { leisure: 'dance', drink: 'Stemmed', seat: 'Nord', table: 'sims-table-west', meal: 'cold', rest: 'bed', restAt: 0.50, socialAt: 0.70 },
  'rosanna-sim': { leisure: 'lounge', drink: 'Bottle', seat: 'Sud', table: 'sims-table', meal: 'hot', rest: 'sofa', restAt: 0.54, socialAt: 0.66 },
  'delphina-sim': { leisure: 'garden', drink: 'Stemmed', seat: 'Nord', table: 'sims-table-west', meal: 'cold', rest: 'bed', restAt: 0.58, socialAt: 0.74 },
  'cha-sim': { leisure: 'computer', drink: 'Tumbler', seat: 'Sud', table: 'sims-table', meal: 'hot', rest: 'sofa', restAt: 0.49, socialAt: 0.78 },
  'sabira-sim': { leisure: 'bath', drink: 'TumblerStraw', seat: 'Nord', table: 'sims-table-west', meal: 'cold', rest: 'bed', restAt: 0.53, socialAt: 0.71 },
  'sara-sim': { leisure: 'mirror', drink: 'Bottle', seat: 'Sud', table: 'sims-table', meal: 'hot', rest: 'sofa', restAt: 0.56, socialAt: 0.69 },
  'helena-sim': { leisure: 'lounge', drink: 'Stemmed', seat: 'Nord', table: 'sims-table-west', meal: 'cold', rest: 'bed', restAt: 0.51, socialAt: 0.73 },
  'lucia-sim': { leisure: 'garden', drink: 'Stemmed', seat: 'Nord', table: 'sims-table-west', meal: 'hot', rest: 'bed', restAt: 0.55, socialAt: 0.68 },
  'inyeong-sim': { leisure: 'computer', drink: 'Stemmed', seat: 'Sud', table: 'sims-table', meal: 'cold', rest: 'sofa', restAt: 0.47, socialAt: 0.67 },
  'angelina-sim': { leisure: 'lounge', drink: 'Stemmed', seat: 'Nord', table: 'sims-table-west', meal: 'cold', rest: 'sofa', restAt: 0.52, socialAt: 0.70 },
  'sandra-sim': { leisure: 'dance', drink: 'Bottle', seat: 'Sud', table: 'sims-table', meal: 'hot', rest: 'bed', restAt: 0.54, socialAt: 0.68 },
  'safa-sim': { leisure: 'garden', drink: 'Tumbler', seat: 'Nord', table: 'sims-table-west', meal: 'cold', rest: 'sofa', restAt: 0.50, socialAt: 0.72 },
  'rajaa-sim': { leisure: 'mirror', drink: 'Bottle', seat: 'Sud', table: 'sims-table', meal: 'hot', rest: 'bed', restAt: 0.57, socialAt: 0.69 },
  'lgbta-sim': { leisure: 'dance', drink: 'TumblerStraw', seat: 'Nord', table: 'sims-table-west', meal: 'cold', rest: 'sofa', restAt: 0.49, socialAt: 0.75 },
  'romana-sim': { leisure: 'bath', drink: 'Stemmed', seat: 'Sud', table: 'sims-table', meal: 'hot', rest: 'bed', restAt: 0.53, socialAt: 0.71 },
} as const;

export const SIM_OUTFIT_GLBS: Partial<Record<StudioSimId, Partial<Record<OutfitCategory, string>>>> = {
  dinatih: {
    EVERYDAY: '/models/dinatih_everyday.glb',
    SLEEP: '/models/dinatih_sleep.glb',
    UNDERWEAR: '/models/dinatih_underwear.glb',
  },
};
