import { MOTIVE_MAX, MOTIVE_SPAN } from './motives';
import { traitAutonomyBonus } from './traits';
import { effectiveChoreThreshold, isHouseholdCleaningLead, type HouseholdChore } from './household';
import type { SimId } from './simInfo';
import type { Motive, Motives } from './life';
import type { Emotion } from './buffs';

export interface AutonomyAdvertisement {
  need?: Motive;
  relief?: number;
  baseScore?: number;
  emotionBonus?: Partial<Record<Emotion, number>>;
}

export interface AutonomyCandidate {
  id: string;
  objectId?: string;
  available?: boolean;
  position?: { x: number; z: number };
  advertisement?: AutonomyAdvertisement;
  sentimentBonus?: number;
}

export interface ScoredAutonomyCandidate extends AutonomyCandidate {
  score: number;
  breakdown: {
    needScore: number;
    emotionBonus: number;
    traitBonus: number;
    sentimentBonus: number;
    baseScore: number;
    distancePenalty: number;
  };
}

/** Distance penalty in score units per meter (100 cm). */
const DISTANCE_PENALTY_PER_METRE = 0.08;

export const OBJECT_ADVERTISEMENTS: Readonly<Record<string, AutonomyAdvertisement>> = {
  fridge: { need: 'hunger', relief: 0.7, baseScore: 0.1 },
  oven: { need: 'hunger', relief: 1.0, baseScore: 0.15 },
  eat: { need: 'hunger', relief: 1.0, baseScore: 0.2 },
  shower: { need: 'hygiene', relief: 1.0, emotionBonus: { tense: 0.25, uncomfortable: 0.25 } },
  'eglantine-shower': { need: 'hygiene', relief: 1.0, emotionBonus: { tense: 0.25, uncomfortable: 0.25 } },
  'bathtub-garden': { need: 'hygiene', relief: 1.0, emotionBonus: { tense: 0.35, uncomfortable: 0.3, happy: 0.15 } },
  'vasque-sdb': { need: 'hygiene', relief: 0.4 },
  toilet: { need: 'bladder', relief: 1.0, baseScore: 0.1 },
  'eglantine-toilet': { need: 'bladder', relief: 1.0, baseScore: 0.1 },
  'bed-west': { need: 'energy', relief: 1.0, emotionBonus: { tense: 0.2, uncomfortable: 0.3 } },
  'bed-east': { need: 'energy', relief: 1.0, emotionBonus: { tense: 0.2, uncomfortable: 0.3 } },
  'sofa-garden-east': { need: 'energy', relief: 0.55, emotionBonus: { tense: 0.3, uncomfortable: 0.2 } },
  'bonfire-damien': { need: 'fun', relief: 0.65, baseScore: 0.15, emotionBonus: { happy: 0.25, tense: 0.25, uncomfortable: 0.2 } },
  bath: { need: 'hygiene', relief: 1.0, emotionBonus: { tense: 0.35, uncomfortable: 0.3, happy: 0.15 } },
  meal: { need: 'hunger', relief: 1.0, baseScore: 0.1 },
  social: { need: 'social', relief: 0.9, emotionBonus: { happy: 0.2, energized: 0.2 } },
  dance: { need: 'fun', relief: 0.95, baseScore: 0.15, emotionBonus: { energized: 0.45, happy: 0.2 } },
  kissNGrindDance: { need: 'fun', relief: 0.95, baseScore: 0.2, emotionBonus: { energized: 0.45, happy: 0.2 } },
  kissNGrindKiss: { need: 'social', relief: 0.9, baseScore: 0.15, emotionBonus: { happy: 0.25 } },
  kissNGrindTease: { need: 'social', relief: 0.75, baseScore: 0.2, emotionBonus: { happy: 0.2, energized: 0.2 } },
  spaMassage: { need: 'social', relief: 0.75, emotionBonus: { tense: 0.35, uncomfortable: 0.25 } },
  hairStyling: { need: 'social', relief: 0.7, baseScore: 0.08, emotionBonus: { happy: 0.25, energized: 0.15 } },
  yoga: { need: 'fun', relief: 0.65, baseScore: 0.2, emotionBonus: { energized: 0.35, tense: 0.3 } },
  zumba: { need: 'fun', relief: 0.75, baseScore: 0.22, emotionBonus: { energized: 0.4, happy: 0.2, tense: 0.25 } },
  salsa: { need: 'social', relief: 0.75, baseScore: 0.22, emotionBonus: { happy: 0.3, energized: 0.35 } },
  sleep: { need: 'energy', relief: 1.0, emotionBonus: { tense: 0.2, uncomfortable: 0.3 } },
  rest: { need: 'energy', relief: 0.6, baseScore: 0.15, emotionBonus: { tense: 0.25, uncomfortable: 0.25 } },
  garden: { need: 'fun', relief: 0.55, emotionBonus: { energized: 0.2, happy: 0.15 } },
  computer: { baseScore: 0.15 },
  mirror: { baseScore: 0.1 },
  autonomousInteraction: { baseScore: 0.2 },
  dishes: { baseScore: 0.3, emotionBonus: { energized: 0.15 } },
  cleanCounter: { baseScore: 0.25, emotionBonus: { energized: 0.15 } },
  cleanSink: { baseScore: 0.25, emotionBonus: { energized: 0.15 } },
  cleanBasin: { baseScore: 0.25, emotionBonus: { energized: 0.15 } },
  cleanShower: { baseScore: 0.3, emotionBonus: { energized: 0.15 } },
  cleanToilet: { baseScore: 0.35, emotionBonus: { energized: 0.15 } },
  cleanBathtub: { baseScore: 0.25, emotionBonus: { energized: 0.15 } },
  vacuumLiving: { baseScore: 0.3, emotionBonus: { energized: 0.2 } },
  vacuumBathroom: { baseScore: 0.25, emotionBonus: { energized: 0.2 } },
  vacuumCorridor: { baseScore: 0.25, emotionBonus: { energized: 0.2 } },
  vacuumWestNeighbor: { baseScore: 0.2, emotionBonus: { energized: 0.2 } },
  vacuumEastNeighbor: { baseScore: 0.2, emotionBonus: { energized: 0.2 } },
};

/**
 * Dedicated advertisement for household chores: gives the cleaning lead strong
 * proactive priority over leisure while keeping critical physiological needs above chores.
 */
export function choreAdvertisement(
  task: HouseholdChore,
  actor: SimId,
  { dirt, threshold }: { dirt: number; threshold: number },
  leadSleeping = false,
): AutonomyAdvertisement {
  if (isHouseholdCleaningLead(actor)) {
    const ratio = threshold > 0 ? Math.min(2, dirt / threshold) : 1;
    return { baseScore: 0.45 + 0.45 * ratio, emotionBonus: { energized: 0.25, happy: 0.1 } };
  }
  const required = effectiveChoreThreshold(task, actor, leadSleeping);
  const overflow = required > 0 ? Math.min(2, dirt / required) : 1;
  return { baseScore: 0.12 + 0.28 * overflow, emotionBonus: { energized: 0.15 } };
}

export function scoreAutonomyCandidate(
  candidate: AutonomyCandidate,
  needs: Motives,
  emotion: Emotion,
  from?: { x: number; z: number },
  actor?: string,
): ScoredAutonomyCandidate {
  const zero = { needScore: 0, emotionBonus: 0, traitBonus: 0, sentimentBonus: 0, baseScore: 0, distancePenalty: 0 };
  if (candidate.available === false) return { ...candidate, score: 0, breakdown: zero };
  const ad = candidate.advertisement
    ?? OBJECT_ADVERTISEMENTS[candidate.id]
    ?? (candidate.objectId ? OBJECT_ADVERTISEMENTS[candidate.objectId] : undefined);
  if (!ad) return { ...candidate, score: 0, breakdown: zero };

  // Sims 4 motives run -100 (critical) to +100 (full). Apply a non-linear distress boost
  // so low motives naturally outrank leisure/chores through the same scorer.
  const urgency = ad.need ? Math.max(0, Math.min(1, (MOTIVE_MAX - needs[ad.need]) / MOTIVE_SPAN)) : 0;
  const distress = urgency > 0.7 ? (urgency - 0.7) * 5 : 0;
  const needScore = (urgency + distress) * (ad.relief ?? 0);
  const emotionBonus = ad.emotionBonus?.[emotion] ?? 0;
  const traitBonus = traitAutonomyBonus(actor, candidate.id, candidate.objectId);
  const sentimentBonus = candidate.sentimentBonus ?? 0;
  const baseScore = ad.baseScore ?? 0;
  const distanceCm = from && candidate.position
    ? Math.hypot(candidate.position.x - from.x, candidate.position.z - from.z)
    : 0;
  const distancePenalty = (distanceCm / 100) * DISTANCE_PENALTY_PER_METRE;
  const score = Math.max(0, needScore + emotionBonus + traitBonus + sentimentBonus + baseScore - distancePenalty);

  return {
    ...candidate,
    score,
    breakdown: { needScore, emotionBonus, traitBonus, sentimentBonus, baseScore, distancePenalty },
  };
}

export function rankAutonomyCandidates(
  candidates: readonly AutonomyCandidate[],
  needs: Motives,
  emotion: Emotion,
  from?: { x: number; z: number },
  actor?: string,
): ScoredAutonomyCandidate[] {
  return candidates
    .map(candidate => scoreAutonomyCandidate(candidate, needs, emotion, from, actor))
    .filter(candidate => candidate.score > 0)
    .sort((a, b) => b.score - a.score);
}

/**
 * Tier used to avoid repeating autonomous activities back-to-back or ping-ponging:
 * 0 = unvisited in the current cycle, 1 = already visited (still eligible before previous),
 * 2 = immediately preceding autonomous activity (last resort only).
 */
export function autonomyVarietyTier(
  activity: string,
  previous?: string,
  visited?: ReadonlySet<string>,
): 0 | 1 | 2 {
  if (activity === previous) return 2;
  return visited?.has(activity) ? 1 : 0;
}

export function pickBestAutonomyCandidate(
  candidates: readonly AutonomyCandidate[],
  needs: Motives,
  emotion: Emotion,
  from?: { x: number; z: number },
  actor?: string,
): ScoredAutonomyCandidate | undefined {
  return rankAutonomyCandidates(candidates, needs, emotion, from, actor)[0];
}
