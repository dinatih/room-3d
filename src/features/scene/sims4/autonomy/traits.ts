import type { Motive } from './life';

export type SimTraitId = 'active' | 'neat' | 'outgoing' | 'loner' | 'lazy' | 'foodie' | 'romantic';

export interface SimTraitDef {
  label: string;
  needDecay?: Partial<Record<Motive, number>>;
  autonomyBonus?: Readonly<Record<string, number>>;
}

export const SIM_TRAITS: Readonly<Record<SimTraitId, SimTraitDef>> = {
  active: {
    label: 'Actif',
    needDecay: { energy: 0.85, hygiene: 1.15 },
    autonomyBonus: { dance: 0.25, yoga: 0.25, zumba: 0.3, salsa: 0.2, garden: 0.2 },
  },
  neat: {
    label: 'Soigné',
    needDecay: { hygiene: 1.15 },
    autonomyBonus: {
      dishes: 0.35,
      cleanCounter: 0.3,
      cleanSink: 0.3,
      cleanBasin: 0.3,
      cleanShower: 0.35,
      cleanToilet: 0.35,
      cleanBathtub: 0.3,
      vacuumLiving: 0.35,
      vacuumBathroom: 0.3,
      vacuumCorridor: 0.3,
      vacuumWestNeighbor: 0.25,
      vacuumEastNeighbor: 0.25,
      shower: 0.2,
    },
  },
  outgoing: {
    label: 'Sociable',
    needDecay: { social: 1.25 },
    autonomyBonus: { social: 0.3, dance: 0.2, zumba: 0.2, salsa: 0.3, kissNGrindDance: 0.2, kissNGrindTease: 0.3 },
  },
  loner: {
    label: 'Solitaire',
    needDecay: { social: 0.65 },
    autonomyBonus: { garden: 0.2, yoga: 0.2, social: -0.15, salsa: -0.2 },
  },
  lazy: {
    label: 'Paresseux',
    needDecay: { energy: 1.2 },
    autonomyBonus: { rest: 0.3, sleep: 0.25, 'sofa-garden-east': 0.3, 'bed-west': 0.2, 'bed-east': 0.2, dance: -0.15, yoga: -0.15, zumba: -0.2, salsa: -0.2 },
  },
  foodie: {
    label: 'Gourmand',
    needDecay: { hunger: 1.1 },
    autonomyBonus: { oven: 0.25, eat: 0.25, fridge: 0.15 },
  },
  romantic: {
    label: 'Romantique',
    needDecay: { social: 1.1 },
    autonomyBonus: { social: 0.25, dance: 0.2, salsa: 0.3, kissNGrindDance: 0.2, kissNGrindKiss: 0.25, 'bathtub-garden': 0.15 },
  },
};

export const SIM_TRAIT_ASSIGNMENTS: Readonly<Record<string, readonly [SimTraitId, SimTraitId, SimTraitId]>> = {
  simsa: ['outgoing', 'neat', 'romantic'],
  dinatih: ['active', 'foodie', 'neat'],
  'marissa-sim': ['active', 'outgoing', 'romantic'],
  'rosanna-sim': ['lazy', 'foodie', 'romantic'],
  'delphina-sim': ['active', 'loner', 'neat'],
  'cha-sim': ['loner', 'foodie', 'neat'],
  'sabira-sim': ['neat', 'outgoing', 'romantic'],
  'sara-sim': ['neat', 'foodie', 'outgoing'],
  'helena-sim': ['lazy', 'loner', 'romantic'],
  'lucia-sim': ['active', 'foodie', 'outgoing'],
  'inyeong-sim': ['loner', 'neat', 'active'],
  'angelina-sim': ['lazy', 'romantic', 'outgoing'],
  'sandra-sim': ['active', 'foodie', 'outgoing'],
  'safa-sim': ['active', 'loner', 'foodie'],
  'rajaa-sim': ['neat', 'foodie', 'romantic'],
  'lgbta-sim': ['active', 'outgoing', 'romantic'],
  'romana-sim': ['neat', 'lazy', 'romantic'],
  'mariea-sim': ['neat', 'loner', 'active'],
  'jennya-sim': ['outgoing', 'foodie', 'romantic'],
  'coralia-sim': ['neat', 'outgoing', 'romantic'],
  'julia-sim': ['active', 'foodie', 'neat'],
};

export function getSimTraits(actor?: string): readonly SimTraitId[] {
  return actor ? SIM_TRAIT_ASSIGNMENTS[actor] ?? [] : [];
}

export function traitNeedDecayMultiplier(actor: string | undefined, need: Motive): number {
  let multiplier = 1;
  for (const trait of getSimTraits(actor)) {
    const factor = SIM_TRAITS[trait].needDecay?.[need];
    if (factor !== undefined) multiplier *= factor;
  }
  return multiplier;
}

export function traitAutonomyBonus(actor: string | undefined, id: string, objectId?: string): number {
  let bonus = 0;
  for (const trait of getSimTraits(actor)) {
    const table = SIM_TRAITS[trait].autonomyBonus;
    if (!table) continue;
    bonus += table[id] ?? (objectId ? table[objectId] ?? 0 : 0);
  }
  return bonus;
}

export function traitBuffForBroadcast(
  actor: string | undefined,
  kind: 'dancing' | 'fitness' | 'cooking' | 'call_to_meal' | 'upset' | 'hugging' | 'music' | 'dirty_fixture',
): 'inspired_music' | 'inspired_fitness' | 'delicious_aroma' | 'dirty_surroundings' | 'comforted' | 'upset' | undefined {
  const traits = getSimTraits(actor);
  switch (kind) {
    case 'dancing':
    case 'music':
      return traits.includes('loner') ? undefined : 'inspired_music';
    case 'fitness':
      return traits.includes('lazy') ? undefined : 'inspired_fitness';
    case 'cooking':
    case 'call_to_meal':
      return traits.includes('foodie') ? 'delicious_aroma' : undefined;
    case 'dirty_fixture':
      return traits.includes('neat') ? 'dirty_surroundings' : undefined;
    case 'hugging':
      return traits.includes('romantic') || traits.includes('outgoing') ? 'comforted' : undefined;
    case 'upset':
      return 'upset';
  }
}
