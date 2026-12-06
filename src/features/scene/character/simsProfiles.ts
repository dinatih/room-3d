export const EXTRA_SIMS = [
  { id: 'sims-native', model: 'native', label: 'Lara Native auRig', zone: 'garden' },
  { id: 'sims-mannequin-blue', model: 'mannequin', label: 'Mannequin bleu auRig', zone: 'corridor', color: '#487ce8' },
  { id: 'sims-mannequin-red', model: 'mannequin', label: 'Mannequin rouge auRig', zone: 'living', color: '#ed444e' },
] as const;
export type ExtraSim = typeof EXTRA_SIMS[number];
export type StudioSimId = 'simsa' | 'lara-sim' | ExtraSim['id'];

export const SIM_PROFILES = {
  simsa: { leisure: 'lounge', drink: 'Bottle', seat: 'Sud', restAt: 0.48, socialAt: 0.76 },
  'lara-sim': { leisure: 'bath', drink: 'Stemmed', seat: 'Nord', restAt: 0.55, socialAt: 0.68 },
  'sims-native': { leisure: 'mirror', drink: 'Tumbler', seat: 'Sud', restAt: 0.55, socialAt: 0.75 },
  'sims-mannequin-blue': { leisure: 'garden', drink: 'TumblerStraw', seat: 'Nord', restAt: 0.46, socialAt: 0.84 },
  'sims-mannequin-red': { leisure: 'cleanCounter', drink: 'NectarBottle', seat: 'Sud', restAt: 0.62, socialAt: 0.70 },
} as const;
