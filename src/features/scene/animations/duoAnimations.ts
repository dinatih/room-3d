import { MILEY_HUG_DEFINITIONS } from './mileyHugManifest';

export interface DuoAnimationDef {
  id: string;
  label: string;
  icon: string;
  isCombat: boolean;
  animA: string;
  animB: string;
  rotB?: number;
  offsetB?: [number, number, number];
  duration: number;
  tags?: string[];
}

const MILEY_DURATIONS = new Map(MILEY_HUG_DEFINITIONS.map(d => [d.id, d.duration]));

function duoDuration(animA: string, animB: string): number {
  const a = MILEY_DURATIONS.get(animA);
  const b = MILEY_DURATIONS.get(animB);
  if (a === undefined || b === undefined) {
    throw new Error(`Duo animation clip manquant dans MILEY_HUG_DEFINITIONS: ${animA} / ${animB}`);
  }
  return Math.min(a, b);
}

const RAW_DUO_ANIMATIONS: ReadonlyArray<Omit<DuoAnimationDef, 'duration'>> = [
  {
    id: 'cuddle_kiss',
    label: 'Câlin & Baiser Assis',
    icon: '💋',
    isCombat: false,
    animA: 'miley-armature-cuddle-kiss-m',
    animB: 'miley-armature-cuddle-kiss-f',
    offsetB: [0, 0, -16],
    tags: ['social', 'romance', 'sitting', 'couple'],
  },
  {
    id: 'sit-cuddle',
    label: 'Câlin Assis',
    icon: '🤗',
    isCombat: false,
    animA: 'miley-armature-sit-cuddle-hug-m',
    animB: 'miley-armature-sit-cuddle-hug-f',
    offsetB: [0, 0, 20],
    tags: ['social', 'hug', 'sitting', 'couple'],
  },
  {
    id: 'pop_dance',
    label: 'Pop Dance',
    icon: '🕺',
    isCombat: false,
    animA: 'miley-armature-couple-pop-dance-m',
    animB: 'miley-armature-couple-pop-dance-f',
    offsetB: [-30, 0, -5],
    tags: ['dance', 'couple'],
  },
  {
    id: 'energetic_dance',
    label: 'Energetic Dance',
    icon: '🕺',
    isCombat: false,
    animA: 'miley-armature-energetic-dance-m',
    animB: 'miley-armature-energetic-dance-f',
    offsetB: [-100, 0, 0],
    tags: ['dance', 'couple'],
  },
  {
    id: 'slow_dance',
    label: 'Slow Dance',
    icon: '💃',
    isCombat: false,
    animA: 'miley-armature-slow-dance-m',
    animB: 'miley-armature-slow-dance-f',
    offsetB: [0, 0, 30],
    tags: ['dance', 'romance', 'couple'],
  },
  {
    id: 'eye_to_eye',
    label: 'Eye to Eye Kiss',
    icon: '🤗',
    isCombat: false,
    animA: 'miley-armature-eye-to-eye-hug-kiss-f',
    animB: 'miley-armature-eye-to-eye-hug-kiss-m',
    offsetB: [0, 0, 17],
    tags: ['social', 'romance', 'hug', 'couple'],
  },
  {
    id: 'kiss_man_woman',
    label: 'Baiser Homme / Femme',
    icon: '💋',
    isCombat: false,
    animA: 'kiss-from-woman',
    animB: 'kiss-from-man',
    rotB: Math.PI,
    offsetB: [0, 0, 60],
    tags: ['social', 'romance', 'kiss', 'couple'],
  },
  {
    id: 'kiss',
    label: 'Baiser',
    icon: '💏',
    isCombat: false,
    animA: 'kiss',
    animB: 'kiss-1',
    rotB: Math.PI,
    offsetB: [0, 0, 52.5],
    tags: ['social', 'romance', 'kiss', 'couple'],
  },
  {
    id: 'farewell_kiss',
    label: 'Farewell Kiss',
    icon: '👋',
    isCombat: false,
    animA: 'miley-armature-farewell-kiss-m',
    animB: 'miley-armature-farewell-kiss-f',
    offsetB: [2, 0, 10],
    tags: ['social', 'romance', 'couple'],
  },
  {
    id: 'date_bearhug',
    label: 'Date Bearhug',
    icon: '🐻',
    isCombat: false,
    animA: 'miley-armature-date-bearhug-m',
    animB: 'miley-armature-date-bearhug-f',
    // Both clips travel towards the embrace before walking off together.
    offsetB: [-4, 0, 604],
    tags: ['social', 'hug', 'couple'],
  },
];

export const DUO_ANIMATIONS: DuoAnimationDef[] = RAW_DUO_ANIMATIONS.map(def => ({
  ...def,
  duration: duoDuration(def.animA, def.animB),
}));

export function getAllDuoAnimationIds(): string[] {
  return DUO_ANIMATIONS.map(def => def.id);
}

export function getDuoAnimationDef(id?: string): DuoAnimationDef | undefined {
  return id ? DUO_ANIMATIONS.find(def => def.id === id) : undefined;
}

export function getDuoAnimationForClip(id?: string): DuoAnimationDef | undefined {
  return id ? DUO_ANIMATIONS.find(def => def.animA === id || def.animB === id) : undefined;
}

/** Dans l'appartement, Xbot participe uniquement aux duos de combat. */
export function canCharacterPerformDuo(characterId: string, def: DuoAnimationDef): boolean {
  return characterId !== 'xbot' || def.isCombat;
}

/** Participants réellement affichés dans un aperçu, sans modifier la fiche ouverte. */
export function resolveDuoPreviewParticipants(leaderId = 'native', partnerId?: string): { leaderId: string; partnerId: string } {
  const partner = partnerId && partnerId !== leaderId
    ? partnerId
    : leaderId === 'native' ? 'rosanna' : 'native';
  return { leaderId, partnerId: partner };
}
