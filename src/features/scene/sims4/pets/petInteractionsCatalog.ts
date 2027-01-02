import { getAurigClipUrl, getDogClipUrl } from '../assetPaths';

export const PET_INTERACTIONS_CATALOG_URL = '/animations/sims4/pet_interactions.json';

export type PetRigId = 'auRig' | 'alRig' | 'cdRig';
export type PetInteractionPrefix = 'a2al' | 'al2a' | 'al2al' | 'a2cd';
export type PetInteractionCategory =
  | 'affection'
  | 'play'
  | 'care'
  | 'training'
  | 'carry'
  | 'walk'
  | 'dog2dog'
  | 'puppy'
  | 'vet'
  | 'thumbnail';
export type PetInteractionContext =
  | 'ground'
  | 'carry'
  | 'sofa'
  | 'bathtub'
  | 'ball'
  | 'vet'
  | 'thumbnail';

export interface PetParentEvent {
  time: number;
  action: 'attach' | 'detach';
  bone: string | null;
}

export interface PetInteractionPair {
  id: string;
  label: string;
  prefix: PetInteractionPrefix;
  sourceCategory: string;
  category: PetInteractionCategory;
  context: PetInteractionContext;
  sceneReady: boolean;
  rigX: PetRigId;
  rigY: PetRigId;
  clipX: string;
  clipY: string;
  duration: number;
  spacingCm: number;
  initPosX: [number, number, number];
  initYawX: number;
  initPosY: [number, number, number];
  initYawY: number;
  parentEvents?: PetParentEvent[];
}

export interface PetInteractionSequence {
  id: string;
  label: string;
  prefix: PetInteractionPrefix;
  category: PetInteractionCategory;
  context: PetInteractionContext;
  sceneReady: boolean;
  rigX: PetRigId;
  rigY: PetRigId;
  spacingCm: number;
  enter: string[];
  loops: string[];
  exit: string[];
  steps: string[];
}

export interface PetSoloClip {
  id: string;
  label: string;
  clip: string;
  category?: string;
  objectCategory?: string;
  sourceCategory?: string;
  prefix?: string;
  posture?: 'standing' | 'seated';
  duration: number;
  rig: PetRigId;
}

export interface PetInteractionsCatalog {
  schemaVersion: number;
  generatedBy: string;
  stats: {
    pairs: number;
    sequences: number;
    dogReactSolo: number;
    dogObjectClips: number;
    simSoloPetClips: number;
    sceneReadyPairs: number;
    dog2dogPairs: number;
  };
  allSpecies?: {
    totalClips: number;
    rigs: number;
    prefixCounts: Record<string, number>;
  };
  interactions: PetInteractionPair[];
  sequences: PetInteractionSequence[];
  dogReactSolo: PetSoloClip[];
  dogObjectClips: PetSoloClip[];
  simSoloPetClips: PetSoloClip[];
}

export const PET_CATEGORY_LABELS: Record<PetInteractionCategory | 'react' | 'simSolo' | 'object', string> = {
  affection: 'Affectueux',
  play: 'Jeu',
  care: 'Soins',
  training: 'Dressage & Tours',
  carry: 'Porter',
  walk: 'Laisse / Promenade',
  dog2dog: 'Chien ↔ Chien',
  puppy: 'Chiot',
  vet: 'Vétérinaire',
  thumbnail: 'Poses studio',
  react: 'Réactions chien',
  simSolo: 'Sim seul (animaux)',
  object: 'Chien ↔ Objet',
};

let catalogPromise: Promise<PetInteractionsCatalog> | null = null;
let cachedCatalog: PetInteractionsCatalog | null = null;

export function getCachedPetCatalog(): PetInteractionsCatalog | null {
  return cachedCatalog;
}

export function loadPetInteractionsCatalog(): Promise<PetInteractionsCatalog> {
  if (cachedCatalog) return Promise.resolve(cachedCatalog);
  if (!catalogPromise) {
    catalogPromise = fetch(PET_INTERACTIONS_CATALOG_URL)
      .then(res => {
        if (!res.ok) throw new Error(`Échec chargement ${PET_INTERACTIONS_CATALOG_URL} (${res.status})`);
        return res.json() as Promise<PetInteractionsCatalog>;
      })
      .then(data => {
        cachedCatalog = data;
        return data;
      })
      .catch(err => {
        catalogPromise = null;
        throw err;
      });
  }
  return catalogPromise;
}

export function getPetClipUrl(clipName: string, rig: PetRigId): string {
  return rig === 'auRig' ? getAurigClipUrl(clipName) : getDogClipUrl(clipName);
}

export function findPetPair(catalog: PetInteractionsCatalog, id: string): PetInteractionPair | undefined {
  return catalog.interactions.find(item => item.id === id);
}

export function findPetSequence(catalog: PetInteractionsCatalog, id: string): PetInteractionSequence | undefined {
  return catalog.sequences.find(item => item.id === id);
}

export function resolveInteractionSteps(
  catalog: PetInteractionsCatalog,
  interactionId: string,
): { label: string; context: PetInteractionContext; prefix: PetInteractionPrefix; spacingCm: number; steps: PetInteractionPair[]; isSequence: boolean } | null {
  const seq = findPetSequence(catalog, interactionId);
  if (seq) {
    const steps = seq.steps
      .map(stepId => findPetPair(catalog, stepId))
      .filter((pair): pair is PetInteractionPair => Boolean(pair));
    if (!steps.length) return null;
    return {
      label: seq.label,
      context: seq.context,
      prefix: seq.prefix,
      spacingCm: seq.spacingCm,
      steps,
      isSequence: true,
    };
  }
  const pair = findPetPair(catalog, interactionId);
  if (!pair) return null;
  return {
    label: pair.label,
    context: pair.context,
    prefix: pair.prefix,
    spacingCm: pair.spacingCm,
    steps: [pair],
    isSequence: false,
  };
}
