import { SIMS4_EXTRA_PRESETS } from '../../../sims4-comparison/sims4Characters';
import { SIMS4_LUCIA_GLB_PATH, SIMS4_LUCIA_HEIGHT_CM, SIMS4_LUCIA_SCALE } from '../../../sims4-comparison/sims4Lucia';
import { SIMS4_MARISSA_SCALE } from '../../../sims4-comparison/sims4Marissa';
import { SIMS4_REAL_SIM_GLB_PATH } from '../../../sims4-comparison/sims4Types';
import { SIMS4_AURIG_DEFAULT_ROOT_Y } from '../aurigRuntime';
import type { OutfitCategory } from '../tuning';

export const MAX_SIMS_FRAME_DELTA = 0.1;
const DINATIH_STANDARD_SCALE = 100 * SIMS4_AURIG_DEFAULT_ROOT_Y / 0.9799902483156456;

export interface SimInfoConfig {
  id: SimId;
  glbPath: string;
  height?: number;
  realScale: number;
  defaultScale: number;
  label: string;
  spawnZone: ExtraSim['spawnZone'];
  walkClip?: string;
}

export function simScale(actor: SimInfoConfig, useRealHeight: boolean): number {
  return useRealHeight ? actor.realScale : actor.defaultScale;
}

export const SIMSA_ACTOR: SimInfoConfig = {
  id: 'simsa',
  glbPath: SIMS4_REAL_SIM_GLB_PATH,
  realScale: 100,
  defaultScale: 100,
  label: 'Simsa',
  spawnZone: 'living',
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
  { id: 'mariea-sim', glbPath: SIMS4_EXTRA_PRESETS.mariea.glbPath, height: SIMS4_EXTRA_PRESETS.mariea.height, realScale: SIMS4_EXTRA_PRESETS.mariea.scale, defaultScale: 100, label: SIMS4_EXTRA_PRESETS.mariea.label, spawnZone: SIMS4_EXTRA_PRESETS.mariea.spawnZone },
  { id: 'jennya-sim', glbPath: SIMS4_EXTRA_PRESETS.jennya.glbPath, height: SIMS4_EXTRA_PRESETS.jennya.height, realScale: SIMS4_EXTRA_PRESETS.jennya.scale, defaultScale: 100, label: SIMS4_EXTRA_PRESETS.jennya.label, spawnZone: SIMS4_EXTRA_PRESETS.jennya.spawnZone },
  { id: 'coralia-sim', glbPath: SIMS4_EXTRA_PRESETS.coralia.glbPath, height: SIMS4_EXTRA_PRESETS.coralia.height, realScale: SIMS4_EXTRA_PRESETS.coralia.scale, defaultScale: 100, label: SIMS4_EXTRA_PRESETS.coralia.label, spawnZone: SIMS4_EXTRA_PRESETS.coralia.spawnZone },
  { id: 'julia-sim', glbPath: SIMS4_EXTRA_PRESETS.julia.glbPath, height: SIMS4_EXTRA_PRESETS.julia.height, realScale: SIMS4_EXTRA_PRESETS.julia.scale, defaultScale: 100, label: SIMS4_EXTRA_PRESETS.julia.label, spawnZone: SIMS4_EXTRA_PRESETS.julia.spawnZone },
] as const;
export type ExtraSim = typeof EXTRA_SIMS[number];
export type SimId = 'simsa' | ExtraSim['id'];
const PRIORITY_SIM_IDS: readonly SimId[] = ['marissa-sim', 'rosanna-sim', 'cha-sim', 'dinatih', 'simsa'];
export const SIM_IDS: readonly SimId[] = [
  ...PRIORITY_SIM_IDS,
  ...EXTRA_SIMS.filter(sim => !PRIORITY_SIM_IDS.includes(sim.id)).map(sim => sim.id),
];
export const EXTRA_CHARACTER_IDS = new Set<SimId>([
  'angelina-sim',
  'sandra-sim',
  'safa-sim',
  'rajaa-sim',
  'lgbta-sim',
  'romana-sim',
  'mariea-sim',
  'jennya-sim',
  'coralia-sim',
  'julia-sim',
]);
export const BASE_SIM_IDS: readonly SimId[] = SIM_IDS.filter(id => !EXTRA_CHARACTER_IDS.has(id));
export const EXTRA_SIM_IDS: readonly SimId[] = SIM_IDS.filter(id => EXTRA_CHARACTER_IDS.has(id));

export function getVisibleSims(enabled: boolean, characterCount: number, extraCharacters: boolean): SimId[] {
  if (!enabled || characterCount <= 0) return [];
  const base = BASE_SIM_IDS.slice(0, characterCount);
  return extraCharacters ? [...base, ...EXTRA_SIM_IDS] : base;
}
export const SIMS_LABELS: Record<SimId, string> = {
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
  'mariea-sim': EXTRA_SIMS[16].label,
  'jennya-sim': EXTRA_SIMS[17].label,
  'coralia-sim': EXTRA_SIMS[18].label,
  'julia-sim': EXTRA_SIMS[19].label,
};

export const SIMS_APPEARANCE: Record<SimId, { emoji: string; color: string }> = {
  simsa: { emoji: '💎', color: '#22c55e' },
  dinatih: { emoji: '🍫', color: '#b91c1c' },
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
  'mariea-sim': { emoji: '🩺', color: '#14b8a6' },
  'jennya-sim': { emoji: '🍷', color: '#9f1239' },
  'coralia-sim': { emoji: '🏥', color: '#38bdf8' },
  'julia-sim': { emoji: '👩‍🍳', color: '#65a30d' },
};

export function isSimId(id: string): id is SimId {
  return Object.prototype.hasOwnProperty.call(SIMS_LABELS, id);
}

export const SIM_PROFILES = {
  simsa: { drink: 'Bottle', meal: 'cold', rest: 'sofa' },
  dinatih: { drink: 'Tumbler', meal: 'hot', rest: 'sofa' },
  'marissa-sim': { drink: 'Stemmed', meal: 'cold', rest: 'bed' },
  'rosanna-sim': { drink: 'Bottle', meal: 'hot', rest: 'sofa' },
  'delphina-sim': { drink: 'Stemmed', meal: 'cold', rest: 'bed' },
  'cha-sim': { drink: 'Tumbler', meal: 'hot', rest: 'sofa' },
  'sabira-sim': { drink: 'TumblerStraw', meal: 'cold', rest: 'bed' },
  'sara-sim': { drink: 'Bottle', meal: 'hot', rest: 'sofa' },
  'helena-sim': { drink: 'Stemmed', meal: 'cold', rest: 'bed' },
  'lucia-sim': { drink: 'Stemmed', meal: 'hot', rest: 'bed' },
  'inyeong-sim': { drink: 'Stemmed', meal: 'cold', rest: 'sofa' },
  'angelina-sim': { drink: 'Stemmed', meal: 'cold', rest: 'sofa' },
  'sandra-sim': { drink: 'Bottle', meal: 'hot', rest: 'bed' },
  'safa-sim': { drink: 'Tumbler', meal: 'cold', rest: 'sofa' },
  'rajaa-sim': { drink: 'Bottle', meal: 'hot', rest: 'bed' },
  'lgbta-sim': { drink: 'TumblerStraw', meal: 'cold', rest: 'sofa' },
  'romana-sim': { drink: 'Stemmed', meal: 'hot', rest: 'bed' },
  'mariea-sim': { drink: 'Tumbler', meal: 'hot', rest: 'bed' },
  'jennya-sim': { drink: 'Stemmed', meal: 'cold', rest: 'sofa' },
  'coralia-sim': { drink: 'Bottle', meal: 'cold', rest: 'sofa' },
  'julia-sim': { drink: 'Bottle', meal: 'hot', rest: 'sofa' },
} as const;

export const SIM_OUTFIT_GLBS: Partial<Record<SimId, Partial<Record<OutfitCategory, string>>>> = {
  dinatih: {
    EVERYDAY: '/models/dinatih_everyday.glb',
    SLEEP: '/models/dinatih_sleep.glb',
    UNDERWEAR: '/models/dinatih_underwear.glb',
    BATHING: '/models/dinatih_bathing.glb',
    NUDE: '/models/dinatih_nude.glb',
  },
};

export function currentOutfitForActor(context: {
  sleeping?: boolean;
  bathing?: boolean;
  underwear?: boolean;
  nude?: boolean;
  requested?: OutfitCategory;
}): OutfitCategory {
  if (context.requested) return context.requested;
  if (context.nude) return 'NUDE';
  if (context.sleeping) return 'SLEEP';
  if (context.bathing) return 'BATHING';
  if (context.underwear) return 'UNDERWEAR';
  return 'EVERYDAY';
}

export function resolveActorOutfitGlb(actorId: SimId, defaultGlb: string, outfit: OutfitCategory): string {
  const outfits = SIM_OUTFIT_GLBS[actorId];
  if (!outfits) return defaultGlb;
  if (outfits[outfit]) return outfits[outfit]!;
  return outfits.EVERYDAY ?? defaultGlb;
}
