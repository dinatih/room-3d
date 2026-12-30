export type GamePhase = 'intro' | 'aim' | 'flying' | 'crashed' | 'landing' | 'finished';

export type PaperViewMode = 'follow' | 'cockpit' | 'character';

export type CollisionKind =
  | 'wall'
  | 'pillar'
  | 'door'
  | 'shutter'
  | 'ceiling'
  | 'furniture'
  | 'floor'
  | 'sky';

export type LandingGrade = 'perfect' | 'good' | 'touch';

export type PaperColorKey = 'cream' | 'sky' | 'rose' | 'mint' | 'kraft';

export const PAPER_COLORS: readonly { key: PaperColorKey; label: string; hex: string; edgeHex: string }[] = [
  { key: 'cream', label: 'Ivoire', hex: '#f8f5ec', edgeHex: '#d6ccb8' },
  { key: 'sky', label: 'Azur', hex: '#d7eeff', edgeHex: '#7eb6e6' },
  { key: 'rose', label: 'Corail', hex: '#ffe0e3', edgeHex: '#e28895' },
  { key: 'mint', label: 'Menthe', hex: '#ddf7eb', edgeHex: '#69c29b' },
  { key: 'kraft', label: 'Kraft', hex: '#dfc49f', edgeHex: '#9c7849' },
] as const;

export interface Vec3 {
  x: number;
  y: number;
  z: number;
}

export interface Quat {
  x: number;
  y: number;
  z: number;
  w: number;
}

export interface RingDef {
  id: string;
  pos: [number, number, number];
  /** Vecteur normal unitaire indiquant l'axe de traversée. */
  normal: [number, number, number];
  radius: number;
  requiresGlassDoor?: boolean;
}

export interface TargetDef {
  id: string;
  pos: [number, number, number];
  radius: number;
  points: number;
}

export interface CourseDef {
  id: string;
  name: string;
  difficulty: 'Facile' | 'Moyen' | 'Difficile';
  description: string;
  parTimeSec: number;
  spawnPos: [number, number, number];
  spawnYaw: number;
  spawnPitch: number;
  recommendedStripIndex: number;
  rings: RingDef[];
  targets: TargetDef[];
  outdoorThermals: AirCurrent[];
}

export type AirCurrentKind = 'fan' | 'heater' | 'window' | 'thermal';

export interface AirCurrent {
  id: string;
  kind: AirCurrentKind;
  label: string;
  /** Origine du flux (centre de la grille ou centre de la base thermique). */
  origin: [number, number, number];
  /** Direction unitaire principale du flux. */
  dir: [number, number, number];
  length: number;
  radius: number;
  /** Vitesse maximale du vent en cm/s. */
  strength: number;
  /** Composante verticale additionnelle (ascendance chaude). */
  updraft: number;
}

export interface CollisionHit {
  kind: CollisionKind;
  label: string;
  point: Vec3;
  normal: Vec3;
}

export interface LandingEvaluation {
  stripIndex: number;
  grade: LandingGrade;
  score: number;
  lateralError: number;
  centerError: number;
  verticalSpeed: number;
}

export interface BestRecord {
  bestScore: number;
  bestTimeSec: number;
  bestGrade: LandingGrade;
}

export interface GameResult {
  courseId: string;
  score: number;
  ringScore: number;
  targetScore: number;
  timeBonus: number;
  landingScore: number;
  landingGrade: LandingGrade;
  elapsedSec: number;
  ringsPassed: number;
  totalRings: number;
  targetsHit: number;
  totalTargets: number;
  isNewRecord: boolean;
  bestRecord: BestRecord;
}

export interface PaperPlaneSnapshot {
  phase: GamePhase;
  viewMode: PaperViewMode;
  courseId: string;
  paperColor: PaperColorKey;
  speedKmh: number;
  altitudeM: number;
  elapsedSec: number;
  score: number;
  combo: number;
  ringsPassed: number;
  totalRings: number;
  targetsHit: number;
  totalTargets: number;
  stalling: boolean;
  inAirCurrent: AirCurrentKind | null;
  launchPower: number;
  aimYawDeg: number;
  aimPitchDeg: number;
  glassBlocked: boolean;
  muted: boolean;
  crashReason: string | null;
  crashKind: CollisionKind | null;
  result: GameResult | null;
  bestRecord: BestRecord | null;
  activeHint: string | null;
  introProgress: number;
}

export const COLLISION_LABELS: Record<CollisionKind, string> = {
  wall: 'Mur',
  pillar: 'Pilier',
  door: 'Porte fermée',
  shutter: 'Volet roulant',
  ceiling: 'Plafond',
  furniture: 'Meuble',
  floor: 'Sol',
  sky: 'Limite du ciel',
};

export const LANDING_GRADE_LABELS: Record<LandingGrade, string> = {
  perfect: 'Parfait',
  good: 'Bon',
  touch: 'Touché',
};
