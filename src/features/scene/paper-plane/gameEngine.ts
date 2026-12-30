/**
 * gameEngine.ts — Règles arcade : détection anneaux/cibles, scoring, combos,
 * évaluation d'atterrissage de précision sur LANDING_STRIPS, et records localStorage.
 */
import { LANDING_STRIPS } from '../LandingStrips';
import type { BestRecord, CourseDef, GameResult, LandingEvaluation, LandingGrade, RingDef, TargetDef, Vec3 } from './types';

export const RING_BASE_POINTS = 100;
export const COMBO_MAX = 8;
export const COMBO_WINDOW_SEC = 7.5;
export const RECORDS_STORAGE_KEY = 'room3d:paper-plane-records:v1';

/** Intersection segment prev -> next avec le disque de l'anneau (tolérance rayon). */
export function segmentPassesThroughRing(
  prev: Vec3,
  next: Vec3,
  ring: RingDef,
  radiusMargin = 6,
): boolean {
  const nx = ring.normal[0], ny = ring.normal[1], nz = ring.normal[2];
  const nLen = Math.hypot(nx, ny, nz);
  if (nLen < 1e-6) return false;
  const ux = nx / nLen, uy = ny / nLen, uz = nz / nLen;

  const d0 = (prev.x - ring.pos[0]) * ux + (prev.y - ring.pos[1]) * uy + (prev.z - ring.pos[2]) * uz;
  const d1 = (next.x - ring.pos[0]) * ux + (next.y - ring.pos[1]) * uy + (next.z - ring.pos[2]) * uz;

  // Traversée du plan (dans un sens ou l'autre, ou exactement sur le plan)
  if ((d0 > 0 && d1 > 0) || (d0 < 0 && d1 < 0)) return false;

  const denom = d0 - d1;
  const t = Math.abs(denom) > 1e-6 ? d0 / denom : 0.5;
  if (t < 0 || t > 1) return false;

  const hx = prev.x + (next.x - prev.x) * t;
  const hy = prev.y + (next.y - prev.y) * t;
  const hz = prev.z + (next.z - prev.z) * t;

  const dist = Math.hypot(hx - ring.pos[0], hy - ring.pos[1], hz - ring.pos[2]);
  return dist <= ring.radius + radiusMargin;
}

/** Intersection segment prev -> next avec une cible bonus sphérique. */
export function segmentHitsTarget(
  prev: Vec3,
  next: Vec3,
  target: TargetDef,
  planeRadius = 9,
): boolean {
  const vx = next.x - prev.x;
  const vy = next.y - prev.y;
  const vz = next.z - prev.z;
  const lenSq = vx * vx + vy * vy + vz * vz;
  let t = 0;
  if (lenSq > 1e-8) {
    t = ((target.pos[0] - prev.x) * vx + (target.pos[1] - prev.y) * vy + (target.pos[2] - prev.z) * vz) / lenSq;
    t = Math.max(0, Math.min(1, t));
  }
  const cx = prev.x + vx * t;
  const cy = prev.y + vy * t;
  const cz = prev.z + vz * t;
  const dist = Math.hypot(cx - target.pos[0], cy - target.pos[1], cz - target.pos[2]);
  return dist <= target.radius + planeRadius;
}

const LANDING_ALIGN_COS = Math.cos((32 * Math.PI) / 180);
const MAX_SAFE_VERTICAL_SPEED = 115; // cm/s vers le bas
const MAX_SAFE_LATERAL = 38; // cm (pistes de 26–30 cm de large + petite tolérance d'aile)
const MAX_ALONG_EXTRA = 35; // cm au-delà des extrémités

/**
 * Évalue si un contact au sol correspond à un atterrissage de précision valide
 * sur l'une des pistes de LANDING_STRIPS.
 */
export function evaluateLanding(
  pos: Vec3,
  yaw: number,
  verticalSpeed: number,
): LandingEvaluation | null {
  if (Math.abs(Math.min(0, verticalSpeed)) > MAX_SAFE_VERTICAL_SPEED) return null;

  const fwdX = -Math.sin(yaw);
  const fwdZ = -Math.cos(yaw);

  let best: LandingEvaluation | null = null;

  LANDING_STRIPS.forEach((strip, stripIndex) => {
    const sdX = Math.sin(strip.angleY);
    const sdZ = Math.cos(strip.angleY);
    const alignDot = Math.abs(fwdX * sdX + fwdZ * sdZ);
    if (alignDot < LANDING_ALIGN_COS) return;

    const dx = pos.x - strip.cx;
    const dz = pos.z - strip.cz;
    const lateral = Math.abs(-dx * sdZ + dz * sdX);
    const along = Math.abs(dx * sdX + dz * sdZ);

    if (lateral > MAX_SAFE_LATERAL || along > strip.length / 2 + MAX_ALONG_EXTRA) return;

    const absVy = Math.abs(Math.min(0, verticalSpeed));
    let grade: LandingGrade = 'touch';
    let score = 200;
    if (lateral <= strip.width * 0.5 && along <= strip.length * 0.3 && absVy <= 58) {
      grade = 'perfect';
      score = 500;
    } else if (lateral <= strip.width * 0.85 && along <= strip.length * 0.45 && absVy <= 85) {
      grade = 'good';
      score = 350;
    }

    if (!best || score > best.score || (score === best.score && lateral < best.lateralError)) {
      best = {
        stripIndex,
        grade,
        score,
        lateralError: lateral,
        centerError: along,
        verticalSpeed: absVy,
      };
    }
  });

  return best;
}

export function computeTimeBonus(course: CourseDef, elapsedSec: number, ringsPassed: number): number {
  if (ringsPassed < course.rings.length) return 0;
  const remaining = Math.max(0, course.parTimeSec - elapsedSec);
  return Math.round(remaining * 25);
}

const GRADE_ORDER: Record<LandingGrade, number> = { touch: 1, good: 2, perfect: 3 };

export function finalizeGameResult(
  course: CourseDef,
  stats: {
    ringScore: number;
    targetScore: number;
    ringsPassed: number;
    targetsHit: number;
    elapsedSec: number;
    landing: LandingEvaluation;
  },
  existingRecord: BestRecord | null,
): GameResult {
  const timeBonus = computeTimeBonus(course, stats.elapsedSec, stats.ringsPassed);
  const score = stats.ringScore + stats.targetScore + timeBonus + stats.landing.score;

  const isNewRecord = !existingRecord || score > existingRecord.bestScore;
  const bestRecord: BestRecord = existingRecord
    ? {
        bestScore: Math.max(existingRecord.bestScore, score),
        bestTimeSec:
          stats.ringsPassed === course.rings.length
            ? Math.min(existingRecord.bestTimeSec, stats.elapsedSec)
            : existingRecord.bestTimeSec,
        bestGrade:
          GRADE_ORDER[stats.landing.grade] > GRADE_ORDER[existingRecord.bestGrade]
            ? stats.landing.grade
            : existingRecord.bestGrade,
      }
    : {
        bestScore: score,
        bestTimeSec: stats.elapsedSec,
        bestGrade: stats.landing.grade,
      };

  return {
    courseId: course.id,
    score,
    ringScore: stats.ringScore,
    targetScore: stats.targetScore,
    timeBonus,
    landingScore: stats.landing.score,
    landingGrade: stats.landing.grade,
    elapsedSec: stats.elapsedSec,
    ringsPassed: stats.ringsPassed,
    totalRings: course.rings.length,
    targetsHit: stats.targetsHit,
    totalTargets: course.targets.length,
    isNewRecord,
    bestRecord,
  };
}

export function loadBestRecords(): Record<string, BestRecord> {
  if (typeof window === 'undefined') return {};
  try {
    const raw = window.localStorage.getItem(RECORDS_STORAGE_KEY);
    if (!raw) return {};
    const parsed = JSON.parse(raw) as unknown;
    return parsed && typeof parsed === 'object' ? (parsed as Record<string, BestRecord>) : {};
  } catch {
    return {};
  }
}

export function saveBestRecord(courseId: string, record: BestRecord): void {
  if (typeof window === 'undefined') return;
  try {
    const current = loadBestRecords();
    current[courseId] = record;
    window.localStorage.setItem(RECORDS_STORAGE_KEY, JSON.stringify(current));
  } catch {
    // Stockage plein ou indisponible — non bloquant pour le jeu.
  }
}
