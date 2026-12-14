export const MAX_SIMS_FRAME_DELTA = 0.1;

export const EXTRA_SIMS = [
  { id: 'sims-native', model: 'native', label: 'Lara Native auRig', spawnZone: 'garden' },
  { id: 'sims-mannequin', model: 'mannequin', label: 'Mannequin auRig', spawnZone: 'corridor' },
  { id: 'dinatih', glbPath: '/models/dinatih_dressed.glb', height: 181, label: 'Dinatih', spawnZone: 'living' },
  { id: 'marissa-sim', glbPath: '/models/sims4_marissa.glb', height: 173.4, label: 'Marissa Sim', spawnZone: 'bedroom' },
] as const;
export type ExtraSim = typeof EXTRA_SIMS[number];
export type StudioSimId = 'simsa' | 'lara-sim' | ExtraSim['id'];
export const SIMS_LABELS: Record<StudioSimId, string> = {
  simsa: 'Simsa',
  'lara-sim': 'Lara Sim',
  'sims-native': EXTRA_SIMS[0].label,
  'sims-mannequin': EXTRA_SIMS[1].label,
  dinatih: EXTRA_SIMS[2].label,
  'marissa-sim': EXTRA_SIMS[3].label,
};

export const SIM_PROFILES = {
  simsa: { leisure: 'lounge', drink: 'Bottle', seat: 'Sud', table: 'sims-table', meal: 'cold', rest: 'sofa', restAt: 0.48, socialAt: 0.76 },
  'lara-sim': { leisure: 'bath', drink: 'Stemmed', seat: 'Nord', table: 'sims-table-west', meal: 'hot', rest: 'bed', restAt: 0.55, socialAt: 0.68 },
  'sims-native': { leisure: 'mirror', drink: 'Tumbler', seat: 'Sud', table: 'sims-table-west', meal: 'hot', rest: 'bed', restAt: 0.55, socialAt: 0.75 },
  'sims-mannequin': { leisure: 'garden', drink: 'TumblerStraw', seat: 'Nord', table: 'sims-table', meal: 'cold', rest: 'sofa', restAt: 0.46, socialAt: 0.84 },
  dinatih: { leisure: 'computer', drink: 'Tumbler', seat: 'Sud', table: 'sims-table', meal: 'hot', rest: 'sofa', restAt: 0.52, socialAt: 0.72 },
  'marissa-sim': { leisure: 'mirror', drink: 'Stemmed', seat: 'Nord', table: 'sims-table-west', meal: 'cold', rest: 'bed', restAt: 0.50, socialAt: 0.70 },
} as const;
