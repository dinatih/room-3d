import { MILEY_HUG_DEFINITIONS } from './mileyHugManifest';

export interface MultiActorAnimation {
  id: string;
  label: string;
  icon: string;
  animA: string;
  animB: string;
  rotB?: number;
  offsetB?: [number, number, number];
  duration?: number;
}

export interface MultiActorAnimationDef extends MultiActorAnimation {
  duration: number;
  isCombat: boolean;
  tags?: string[];
  spontaneousHug?:
    | { posture: 'seated'; start?: number; positiveAffinity?: true }
    | { posture: 'standing'; frames?: [number, number]; positiveAffinity?: true };
}

const MILEY_DURATIONS = new Map(MILEY_HUG_DEFINITIONS.map(d => [d.id, d.duration]));

function multiActorDuration(animA: string, animB: string): number {
  const a = MILEY_DURATIONS.get(animA);
  const b = MILEY_DURATIONS.get(animB);
  if (a === undefined || b === undefined) {
    throw new Error(`MultiActor animation clip manquant dans MILEY_HUG_DEFINITIONS: ${animA} / ${animB}`);
  }
  return Math.min(a, b);
}

const RAW_MULTI_ACTOR_ANIMATIONS: ReadonlyArray<Omit<MultiActorAnimationDef, 'duration'>> = [
  {
    id: 'cuddle_kiss',
    label: 'Câlin & Baiser Assis',
    icon: '💋',
    isCombat: false,
    animA: 'miley-armature-cuddle-kiss-m',
    animB: 'miley-armature-cuddle-kiss-f',
    offsetB: [0, 0, -16],
    spontaneousHug: { posture: 'seated', start: 13.25, positiveAffinity: true },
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
    spontaneousHug: { posture: 'seated' },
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
    offsetB: [0, 0, 7],
    spontaneousHug: { posture: 'standing', positiveAffinity: true },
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
    // At 30 Hz these frames cover the final approach and embrace before the walk away.
    spontaneousHug: { posture: 'standing', frames: [80, 115] },
    tags: ['social', 'hug', 'couple'],
  },
  { id: 'b1', isCombat: true, label: 'B1', icon: '💥', animA: 'miley-armature-b1-fall-kicked-knockout', animB: 'miley-armature-b1-attack-back-somersault-flip', tags: ['combat', 'miley'] },
  { id: 'd1', isCombat: true, label: 'D1', icon: '🤺', animA: 'miley-armature-d1-attack-arms-block', animB: 'miley-armature-d1-dodge-sideways', tags: ['combat', 'miley'] },
  { id: 'd4', isCombat: true, label: 'D4', icon: '🤺', animA: 'miley-armature-d4-attack-reverse-front-snap-kick', animB: 'miley-armature-d4-dodge-roll-back', tags: ['combat', 'miley'] },
  { id: 'f2', isCombat: true, label: 'F2', icon: '🥊', animA: 'miley-armature-f2-attack-straight-punch02', animB: 'miley-armature-f2-fall-to-ground-face-up01', tags: ['combat', 'miley'] },
  { id: 'h1', isCombat: true, label: 'H1', icon: '👊', animA: 'miley-armature-h1-hit-punches', animB: 'miley-armature-h1-attack-punches', tags: ['combat', 'miley'] },
  { id: 'h2', isCombat: true, label: 'H2', icon: '👊', animA: 'miley-armature-h2-attack-side-kicks', animB: 'miley-armature-h2-hit-dodge', tags: ['combat', 'miley'] },
  { id: 'h4', isCombat: true, label: 'H4', icon: '👊', animA: 'miley-armature-h4-attack-rising-kick', animB: 'miley-armature-h4-hit-staggering', tags: ['combat', 'miley'] },
  { id: 'ko1', isCombat: true, label: 'Ko1', icon: '😵', animA: 'miley-armature-ko1-fall-to-ground-sprawl', animB: 'miley-armature-ko1-attack-uppercut', tags: ['combat', 'miley'] },
  { id: 'ko2', isCombat: true, label: 'Ko2', icon: '😵', animA: 'miley-armature-ko2-attack-hood-kicks', animB: 'miley-armature-ko2-fall-to-ground-axel-down', tags: ['combat', 'miley'] },
  { id: 'ko3', isCombat: true, label: 'Ko3', icon: '😵', animA: 'miley-armature-ko3-attack-hammer-fist', animB: 'miley-armature-ko3-fall-to-ground-side-up02', tags: ['combat', 'miley'] },
  { id: 'p1', isCombat: true, label: 'P1', icon: '😤', animA: 'miley-armature-p1-standoff-push-knockout', animB: 'miley-armature-p1-standoff-block-straight-punch', tags: ['combat', 'miley'] },
  { id: 'p2', isCombat: true, label: 'P2', icon: '😤', animA: 'miley-armature-p2-standoff-provokes-m1', animB: 'miley-armature-p2-standoff-provokes-m2', tags: ['combat', 'miley'] },
  { id: 's1', isCombat: true, label: 'S1', icon: '🥋', animA: 'miley-armature-s1-sparring-punch-m1', animB: 'miley-armature-s1-sparring-punch-m2', tags: ['combat', 'miley'] },
  { id: 's2', isCombat: true, label: 'S2', icon: '🥋', animA: 'miley-armature-s2-sparring-dodges01', animB: 'miley-armature-s2-sparring-kicks', tags: ['combat', 'miley'] },
  { id: 's3', isCombat: true, label: 'S3', icon: '🥋', animA: 'miley-armature-s3-sparring-dodges02', animB: 'miley-armature-s3-sparring-reverse-kicks', tags: ['combat', 'miley'] },
  { id: 's4', isCombat: true, label: 'S4', icon: '🥋', animA: 'miley-armature-s4-sparring-double-kicks-m1', animB: 'miley-armature-s4-sparring-double-kicks-m2', tags: ['combat', 'miley'] },
  { id: 's5', isCombat: true, label: 'S5', icon: '🥋', animA: 'miley-armature-s5-sparring-block-kick', animB: 'miley-armature-s5-sparring-block-hit', tags: ['combat', 'miley'] },
  { id: 't1', isCombat: true, label: 'T1', icon: '🤼', animA: 'miley-armature-t1-attack-thrown', animB: 'miley-armature-t1-hit-suplex', tags: ['combat', 'miley'] },
  { id: 't3', isCombat: true, label: 'T3', icon: '🤼', animA: 'miley-armature-t3-fall-shoulder-throw', animB: 'miley-armature-t3-attack-shoulder-throw', tags: ['combat', 'miley'] },
  { id: 't4', isCombat: true, label: 'T4', icon: '🤼', animA: 'miley-armature-t4-fall-belly-to-back-slam', animB: 'miley-armature-t4-attack-knee-strike', tags: ['combat', 'miley'] },
  { id: 't5', isCombat: true, label: 'T5', icon: '🤼', animA: 'miley-armature-t5-attack-headlock-takeover', animB: 'miley-armature-t5-fall-headlock-takeover', tags: ['combat', 'miley'] },
  { id: 'double_leg_takedown', isCombat: true, label: 'Double Leg Takedown', icon: '🤼', animA: 'best-double-leg-takedown-attacker', animB: 'best-double-leg-takedown-victim', rotB: Math.PI, offsetB: [0, 0, 150], tags: ['combat', 'mixamo'] },
  { id: 'double_leg_takedown_pair', isCombat: true, label: 'Double Leg Takedown (Court)', icon: '🤼', animA: 'double-leg-takedown-attacker', animB: 'double-leg-takedown-victim', rotB: Math.PI, offsetB: [0, 0, 150], tags: ['combat', 'mixamo'] },
  { id: 'release_hostage', isCombat: true, label: "Libération d'otage (Villain / Hostage)", icon: '🚨', animA: 'release-hostage-villain', animB: 'release-hostage-hostage', rotB: 0, offsetB: [0, 0, 40], tags: ['combat', 'mixamo'] },
  { id: 'fist_fight', isCombat: true, label: 'Combat de poings (Fist Fight B / A)', icon: '🥊', animA: 'fist-fight-b', animB: 'fist-fight-a', rotB: Math.PI, offsetB: [0, 0, 120], tags: ['combat', 'mixamo'] },
  { id: 'taken_hostage', isCombat: true, label: "Prise d'otage", icon: '🚨', animA: 'taken-hostage-victim', animB: 'taken-hostage-villain', offsetB: [0, 0, -80], tags: ['combat', 'mixamo'] },
  { id: 'shoulder_throw', isCombat: true, label: 'Projection épaule', icon: '🥋', animA: 'shoulder-throw-victim', animB: 'shoulder-throw-aggressor', tags: ['combat', 'mixamo'] },
  { id: 'hell_slammer', isCombat: true, label: 'Hell Slammer (Prise & Projection)', icon: '🤼', animA: 'hell-slammer-a', animB: 'hell-slammer-b', tags: ['combat', 'mixamo'] },
  { id: 'brutal_assassination', isCombat: true, label: 'Assassinat brutal', icon: '🗡️', animA: 'brutal-assassination', animB: 'brutal-assassination-1', rotB: 0, offsetB: [0, 0, -190], tags: ['combat', 'mixamo'] },
  { id: 'cpr', isCombat: false, label: 'Réanimation cardio-pulmonaire (CPR)', icon: '🫀', animA: 'administering-cpr', animB: 'receiving-cpr', tags: ['interaction', 'cpr', 'mixamo'] },
  { id: 'hostage_situation_idle', isCombat: true, label: "Prise d'otage (Idle)", icon: '🚨', animA: 'hostage-situation-idle-villain', animB: 'hostage-situation-idle-hostage', offsetB: [0, 0, 50], tags: ['combat', 'mixamo'] },
  { id: 'pull_pilot_from_seat', isCombat: true, label: 'Sortir le pilote du siège', icon: '🪑', animA: 'pull-pilot-from-seat', animB: 'pulled-from-seat', rotB: Math.PI, offsetB: [0, 0, 110], tags: ['combat', 'mixamo'] },
  { id: 'carrying_multi_actor', isCombat: false, label: 'Porter quelqu’un', icon: '🧍', animA: 'carrying-multi-actor', animB: 'being-carried', offsetB: [0, 0, 35], tags: ['interaction', 'mixamo'] },
  { id: 'conversation', isCombat: false, label: 'Discussion (Talking)', icon: '💬', animA: 'talking-multi-actor-a', animB: 'talking-multi-actor-b', rotB: Math.PI, offsetB: [0, 0, 100], tags: ['discussion', 'mixamo'] },
  { id: 'hokey_pokey', isCombat: false, label: 'Hokey Pokey', icon: '👯', animA: 'hokey-pokey', animB: 'hokey-pokey', offsetB: [-100, 0, 0], tags: ['dance', 'mixamo'] },
];

export const MULTI_ACTOR_ANIMATIONS: MultiActorAnimationDef[] = RAW_MULTI_ACTOR_ANIMATIONS.map(def => ({
  ...def,
  duration: multiActorDuration(def.animA, def.animB),
}));

export function getAllMultiActorAnimationIds(): string[] {
  return MULTI_ACTOR_ANIMATIONS.map(def => def.id);
}

export function getMultiActorAnimationDef(id?: string): MultiActorAnimationDef | undefined {
  return id ? MULTI_ACTOR_ANIMATIONS.find(def => def.id === id) : undefined;
}

export function getMultiActorAnimationForClip(id?: string): MultiActorAnimationDef | undefined {
  return id ? MULTI_ACTOR_ANIMATIONS.find(def => def.animA === id || def.animB === id) : undefined;
}

export function canCharacterPerformMultiActor(_characterId: string, _def: MultiActorAnimationDef): boolean {
  return true;
}

/** Participants réellement affichés dans un aperçu, sans modifier la fiche ouverte. */
export function resolveMultiActorPreviewParticipants(leaderId = 'dinatih', partnerId?: string): { leaderId: string; partnerId: string } {
  const partner = partnerId && partnerId !== leaderId
    ? partnerId
    : leaderId === 'dinatih' ? 'simsa' : 'dinatih';
  return { leaderId, partnerId: partner };
}
