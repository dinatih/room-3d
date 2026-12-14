import { SIMS4_EXTRA_PRESETS } from '../../sims4-comparison/sims4Characters';

export const MAX_SIMS_FRAME_DELTA = 0.1;

export const EXTRA_SIMS = [
  { id: 'sims-mannequin', model: 'mannequin', label: 'Mannequin auRig', spawnZone: 'corridor' },
  { id: 'dinatih', glbPath: '/models/dinatih_dressed.glb', height: 181, label: 'Dinatih', spawnZone: 'living' },
  { id: 'marissa-sim', glbPath: '/models/sims4_marissa.glb', height: 173.4, label: 'Marissa Sim', spawnZone: 'bedroom' },
  { id: 'rosanna-sim', glbPath: SIMS4_EXTRA_PRESETS.rosanna.glbPath, height: SIMS4_EXTRA_PRESETS.rosanna.height, label: SIMS4_EXTRA_PRESETS.rosanna.label, spawnZone: SIMS4_EXTRA_PRESETS.rosanna.spawnZone },
  { id: 'delphina-sim', glbPath: SIMS4_EXTRA_PRESETS.delphina.glbPath, height: SIMS4_EXTRA_PRESETS.delphina.height, label: SIMS4_EXTRA_PRESETS.delphina.label, spawnZone: SIMS4_EXTRA_PRESETS.delphina.spawnZone },
  { id: 'cha-sim', glbPath: SIMS4_EXTRA_PRESETS.cha.glbPath, height: SIMS4_EXTRA_PRESETS.cha.height, label: SIMS4_EXTRA_PRESETS.cha.label, spawnZone: SIMS4_EXTRA_PRESETS.cha.spawnZone },
  { id: 'sabira-sim', glbPath: SIMS4_EXTRA_PRESETS.sabira.glbPath, height: SIMS4_EXTRA_PRESETS.sabira.height, label: SIMS4_EXTRA_PRESETS.sabira.label, spawnZone: SIMS4_EXTRA_PRESETS.sabira.spawnZone },
  { id: 'sara-sim', glbPath: SIMS4_EXTRA_PRESETS.sara.glbPath, height: SIMS4_EXTRA_PRESETS.sara.height, label: SIMS4_EXTRA_PRESETS.sara.label, spawnZone: SIMS4_EXTRA_PRESETS.sara.spawnZone },
  { id: 'helena-sim', glbPath: SIMS4_EXTRA_PRESETS.helena.glbPath, height: SIMS4_EXTRA_PRESETS.helena.height, label: SIMS4_EXTRA_PRESETS.helena.label, spawnZone: SIMS4_EXTRA_PRESETS.helena.spawnZone },
  { id: 'inyeong-sim', glbPath: SIMS4_EXTRA_PRESETS.inyeong.glbPath, height: SIMS4_EXTRA_PRESETS.inyeong.height, label: SIMS4_EXTRA_PRESETS.inyeong.label, spawnZone: SIMS4_EXTRA_PRESETS.inyeong.spawnZone },
] as const;
export type ExtraSim = typeof EXTRA_SIMS[number];
export type StudioSimId = 'simsa' | 'lara-sim' | ExtraSim['id'];
export const SIMS_LABELS: Record<StudioSimId, string> = {
  simsa: 'Simsa',
  'lara-sim': 'Lara Sim',
  'sims-mannequin': EXTRA_SIMS[0].label,
  dinatih: EXTRA_SIMS[1].label,
  'marissa-sim': EXTRA_SIMS[2].label,
  'rosanna-sim': EXTRA_SIMS[3].label,
  'delphina-sim': EXTRA_SIMS[4].label,
  'cha-sim': EXTRA_SIMS[5].label,
  'sabira-sim': EXTRA_SIMS[6].label,
  'sara-sim': EXTRA_SIMS[7].label,
  'helena-sim': EXTRA_SIMS[8].label,
  'inyeong-sim': EXTRA_SIMS[9].label,
};

export const SIM_PROFILES = {
  simsa: { leisure: 'lounge', drink: 'Bottle', seat: 'Sud', table: 'sims-table', meal: 'cold', rest: 'sofa', restAt: 0.48, socialAt: 0.76 },
  'lara-sim': { leisure: 'bath', drink: 'Stemmed', seat: 'Nord', table: 'sims-table-west', meal: 'hot', rest: 'bed', restAt: 0.55, socialAt: 0.68 },
  'sims-mannequin': { leisure: 'garden', drink: 'TumblerStraw', seat: 'Nord', table: 'sims-table', meal: 'cold', rest: 'sofa', restAt: 0.46, socialAt: 0.84 },
  dinatih: { leisure: 'computer', drink: 'Tumbler', seat: 'Sud', table: 'sims-table', meal: 'hot', rest: 'sofa', restAt: 0.52, socialAt: 0.72 },
  'marissa-sim': { leisure: 'mirror', drink: 'Stemmed', seat: 'Nord', table: 'sims-table-west', meal: 'cold', rest: 'bed', restAt: 0.50, socialAt: 0.70 },
  'rosanna-sim': { leisure: 'lounge', drink: 'Bottle', seat: 'Sud', table: 'sims-table', meal: 'hot', rest: 'sofa', restAt: 0.54, socialAt: 0.66 },
  'delphina-sim': { leisure: 'garden', drink: 'Stemmed', seat: 'Nord', table: 'sims-table-west', meal: 'cold', rest: 'bed', restAt: 0.58, socialAt: 0.74 },
  'cha-sim': { leisure: 'computer', drink: 'Tumbler', seat: 'Sud', table: 'sims-table', meal: 'hot', rest: 'sofa', restAt: 0.49, socialAt: 0.78 },
  'sabira-sim': { leisure: 'bath', drink: 'TumblerStraw', seat: 'Nord', table: 'sims-table-west', meal: 'cold', rest: 'bed', restAt: 0.53, socialAt: 0.71 },
  'sara-sim': { leisure: 'mirror', drink: 'Bottle', seat: 'Sud', table: 'sims-table', meal: 'hot', rest: 'sofa', restAt: 0.56, socialAt: 0.69 },
  'helena-sim': { leisure: 'lounge', drink: 'Stemmed', seat: 'Nord', table: 'sims-table-west', meal: 'cold', rest: 'bed', restAt: 0.51, socialAt: 0.73 },
  'inyeong-sim': { leisure: 'computer', drink: 'Stemmed', seat: 'Sud', table: 'sims-table', meal: 'cold', rest: 'sofa', restAt: 0.47, socialAt: 0.67 },
} as const;
