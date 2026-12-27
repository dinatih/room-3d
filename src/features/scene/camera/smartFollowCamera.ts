/**
 * smartFollowCamera.ts — Gestion intelligente de la caméra 3ᵉ personne (mode follow).
 *
 * Stratégie hybride :
 *   1. Si la tête ET le torse sont visibles depuis la pose désirée, revenir doucement à celle-ci.
 *   2. Sinon, tenter d'abord de monter vers une vue plongeante / top (jusqu'à ~83°) à distance constante.
 *   3. Si monter ne suffit pas (ex. plafond affiché, linteau, armoire haute), rapprocher la caméra
 *      (spring-arm) en choisissant l'angle le plus bas offrant un bon dégagement devant l'obstacle.
 *
 * Rotation horizontale (yaw) : 100 % manuelle.
 * Obstacles V2 : murs, mur diagonal, piliers (avec coupe Magazine), plafond si visible,
 * portes opaques (angle dynamique) et mobilier haut (furnitureObstacles).
 */

import * as THREE from 'three';
import {
  WALL_DEFS,
  DIAG_WALL_DEFS,
  PILLAR_DEFS,
  PILLAR_KITE_NE,
  PILLAR_KITE_SW,
  WALL_THICKNESS,
  WALL_H,
  DiagWall,
  type WallDef,
} from '../wallData';
import { DOOR_CONFIGS, doorCollisionState, doorPolygon } from '../doorObstacles';
import { furnitureObstacles } from '../sims4/routing/obstacles';
import type { Point } from '../sims4/routing/geometry';
import { MAGAZINE_CUT_HEIGHT } from '../photo/clipGeometryY';
import { CEILING_Y, roofHeightAt } from '../building/roofData';

const CAMERA_WALL_MARGIN_CM = 18;
const MIN_SMART_DISTANCE_CM = 50;
const MAX_SMART_PITCH_RAD = 1.45; // Même borne supérieure que les contrôles manuels (~83°)
const PITCH_SEARCH_STEP_RAD = THREE.MathUtils.degToRad(3);
const RETURN_HOLD_SEC = 0.5;
const RETURN_MARGIN_CM = 12;
const OBSTRUCT_SMOOTH_RATE = 14;
const RETURN_SMOOTH_RATE = 3.5;

const OPAQUE_DOOR_KEYS = ['living', 'bath', 'entry'] as const;

interface PrismObstacle {
  polygon: readonly Point[];
  normals: readonly Point[];
  yMin: number;
  yMax: number;
  isWall: boolean;
}

export interface SmartFollowState {
  initialized: boolean;
  effectivePitch: number;
  effectiveDistance: number;
  clearHoldTime: number;
  isAdjusted: boolean;
}

export function createSmartFollowState(pitch: number, distance: number): SmartFollowState {
  return {
    initialized: false,
    effectivePitch: pitch,
    effectiveDistance: distance,
    clearHoldTime: 0,
    isAdjusted: false,
  };
}

export interface SmartFollowLayers {
  wallStructure: boolean;
  pillarsOnly: boolean;
  doors: boolean;
  cutWalls?: boolean;
  structure: boolean;
  furniture: boolean;
  equipment: boolean;
}

interface Vec3Like {
  x: number;
  y: number;
  z: number;
}

/** Calcule les normales 2D sortantes d'un polygone convexe (quelle que soit son orientation). */
function computeOutwardNormals(polygon: readonly Point[]): Point[] {
  let signedArea2 = 0;
  for (let i = 0; i < polygon.length; i++) {
    const a = polygon[i];
    const b = polygon[(i + 1) % polygon.length];
    signedArea2 += a.x * b.z - b.x * a.z;
  }
  const sign = signedArea2 >= 0 ? 1 : -1;
  return polygon.map((a, i) => {
    const b = polygon[(i + 1) % polygon.length];
    const ex = b.x - a.x;
    const ez = b.z - a.z;
    // Dans le plan XZ : si aire > 0 (a→b sens trigonométrique math), (ez, -ex) est sortante.
    return { x: sign * ez, z: sign * -ex };
  });
}

function makePrism(polygon: readonly Point[], yMin: number, yMax: number, isWall: boolean): PrismObstacle {
  return { polygon, normals: computeOutwardNormals(polygon), yMin, yMax, isWall };
}

function rectCorners(cx: number, cz: number, w: number, d: number, rotY = 0): Point[] {
  const hw = w / 2;
  const hd = d / 2;
  if (rotY === 0) {
    return [
      { x: cx - hw, z: cz - hd },
      { x: cx + hw, z: cz - hd },
      { x: cx + hw, z: cz + hd },
      { x: cx - hw, z: cz + hd },
    ];
  }
  const c = Math.cos(rotY);
  const s = Math.sin(rotY);
  const rot = (lx: number, lz: number): Point => ({
    x: cx + lx * c + lz * s,
    z: cz - lx * s + lz * c,
  });
  return [rot(-hw, -hd), rot(hw, -hd), rot(hw, hd), rot(-hw, hd)];
}

function wallToPrism(def: WallDef): PrismObstacle {
  const t = def.t ?? WALL_THICKNESS;
  const h = def.h ?? WALL_H;
  const yMin = def.yBase ?? 0;
  const yMax = yMin + h;
  const polygon =
    def.axis === 'z'
      ? rectCorners(def.xc, (def.z1 + def.z2) / 2, t, def.z2 - def.z1)
      : rectCorners((def.x1 + def.x2) / 2, def.zc, def.x2 - def.x1, t);
  return makePrism(polygon, yMin, yMax, true);
}

/** Géométrie statique précalculée une seule fois à partir de wallData.ts. */
const STATIC_WALL_PRISMS: readonly PrismObstacle[] = [
  ...WALL_DEFS.filter(d => d.segKind !== 'door').map(wallToPrism),
  ...DIAG_WALL_DEFS.map(d => {
    const len = d.d2 - d.d1;
    const cx = (d.d1 + d.d2) / 2;
    const center = DiagWall.p(cx, DiagWall.depth / 2);
    return makePrism(
      rectCorners(center.x, center.z, len, DiagWall.depth, DiagWall.rotY + Math.PI / 2),
      0,
      WALL_H,
      true,
    );
  }),
];

const STATIC_PILLAR_PRISMS: readonly PrismObstacle[] = [
  ...PILLAR_DEFS.map(p => {
    const pp = p as { x: number; z: number; w?: number; d?: number; rot?: number };
    const w = pp.w ?? WALL_THICKNESS;
    const d = pp.d ?? WALL_THICKNESS;
    return makePrism(rectCorners(pp.x, pp.z, w, d, pp.rot ?? 0), 0, WALL_H, false);
  }),
  makePrism(PILLAR_KITE_NE.map(([x, z]) => ({ x, z })), 0, WALL_H, false),
  makePrism(PILLAR_KITE_SW.map(([x, z]) => ({ x, z })), 0, WALL_H, false),
];

/**
 * Intersection exacte d'un rayon 3D origin -> origin + dir (t in [0, 1]) avec un prisme vertical convexe.
 * Retourne le t d'entrée ∈ (0, 1], ou null si pas d'intersection ou si l'origine est déjà à l'intérieur.
 */
function intersectRayPrism(
  ox: number, oy: number, oz: number,
  dx: number, dy: number, dz: number,
  polygon: readonly Point[],
  normals: readonly Point[],
  yMin: number,
  yMax: number,
): number | null {
  let tMin = 0;
  let tMax = 1;

  // Clip vertical sur [yMin, yMax]
  if (Math.abs(dy) < 1e-8) {
    if (oy < yMin || oy > yMax) return null;
  } else {
    let ty1 = (yMin - oy) / dy;
    let ty2 = (yMax - oy) / dy;
    if (ty1 > ty2) {
      const tmp = ty1;
      ty1 = ty2;
      ty2 = tmp;
    }
    if (ty1 > tMin) tMin = ty1;
    if (ty2 < tMax) tMax = ty2;
    if (tMin > tMax) return null;
  }

  // Clip horizontal (Cyrus-Beck) sur chaque demi-plan sortant du polygone convexe
  for (let i = 0; i < polygon.length; i++) {
    const a = polygon[i];
    const n = normals[i];
    const num = n.x * (ox - a.x) + n.z * (oz - a.z);
    const den = n.x * dx + n.z * dz;

    if (Math.abs(den) < 1e-8) {
      if (num > 0) return null;
    } else {
      const t = -num / den;
      if (den < 0) {
        // Rayon entrant
        if (t > tMin) tMin = t;
      } else {
        // Rayon sortant
        if (t < tMax) tMax = t;
      }
      if (tMin > tMax) return null;
    }
  }

  // Ignorer si l'origine est déjà à l'intérieur de l'obstacle (ex. personnage contre un lit/bureau)
  if (tMin <= 1e-5) return null;
  return tMin;
}

/** Vérifie si un rayon du personnage vers la caméra croise le plafond (dalle ou auvent). */
function intersectRayCeiling(
  ox: number, oy: number, oz: number,
  dx: number, dy: number, dz: number,
): number | null {
  if (dy <= 1e-6 || oy >= CEILING_Y) return null;
  const t = (CEILING_Y - oy) / dy;
  if (t <= 1e-5 || t > 1) return null;
  const ix = ox + dx * t;
  const iz = oz + dz * t;
  return roofHeightAt(ix, iz) > 0 ? t : null;
}

interface ActiveDoorBox {
  polygon: Point[];
  normals: Point[];
  yMin: number;
  yMax: number;
}

interface ActiveFurnitureBox {
  polygon: readonly Point[];
  normals: Point[];
  yMin: number;
  yMax: number;
}

const _cachedFurnitureNormals = new WeakMap<readonly Point[], Point[]>();

function getFurnitureNormals(polygon: readonly Point[]): Point[] {
  let normals = _cachedFurnitureNormals.get(polygon);
  if (!normals) {
    normals = computeOutwardNormals(polygon);
    _cachedFurnitureNormals.set(polygon, normals);
  }
  return normals;
}

function collectActiveDoors(cutWalls: boolean): ActiveDoorBox[] {
  const result: ActiveDoorBox[] = [];
  for (const key of OPAQUE_DOOR_KEYS) {
    const config = DOOR_CONFIGS[key];
    const yMax = cutWalls ? Math.min(config.yMax, MAGAZINE_CUT_HEIGHT) : config.yMax;
    if (yMax <= config.yMin + 1) continue;
    const polygon = doorPolygon(key, doorCollisionState[key].angle);
    result.push({
      polygon,
      normals: computeOutwardNormals(polygon),
      yMin: config.yMin,
      yMax,
    });
  }
  return result;
}

function collectActiveFurniture(cutWalls: boolean): ActiveFurnitureBox[] {
  const result: ActiveFurnitureBox[] = [];
  for (const obstacle of furnitureObstacles.values()) {
    if (obstacle.polygon.length < 3) continue;
    const yMax = cutWalls ? Math.min(obstacle.yMax, MAGAZINE_CUT_HEIGHT) : obstacle.yMax;
    if (yMax <= obstacle.yMin + 1) continue;
    result.push({
      polygon: obstacle.polygon,
      normals: getFurnitureNormals(obstacle.polygon),
      yMin: obstacle.yMin,
      yMax,
    });
  }
  return result;
}

/**
 * Calcule la distance libre (cm) depuis les points `head` et `hips` vers la position caméra testée,
 * en testant un rayon prolongé de `margin` pour conserver la marge de sécurité devant l'obstacle.
 */
function measureMinClearance(
  head: Vec3Like,
  hips: Vec3Like,
  camX: number,
  camY: number,
  camZ: number,
  layers: SmartFollowLayers,
  doors: readonly ActiveDoorBox[],
  furniture: readonly ActiveFurnitureBox[],
  includeCeiling: boolean,
  margin: number,
): number {
  const maxYCap = layers.cutWalls ? MAGAZINE_CUT_HEIGHT : Infinity;
  let minAllowedDist = Infinity;

  for (let r = 0; r < 2; r++) {
    const origin = r === 0 ? head : hips;
    const vx = camX - origin.x;
    const vy = camY - origin.y;
    const vz = camZ - origin.z;
    const rayLen = Math.hypot(vx, vy, vz);
    if (rayLen <= 1e-4) continue;

    const extLen = rayLen + margin;
    const scale = extLen / rayLen;
    const dx = vx * scale;
    const dy = vy * scale;
    const dz = vz * scale;

    let earliestT = 2;

    if (layers.wallStructure) {
      for (let i = 0; i < STATIC_PILLAR_PRISMS.length; i++) {
        const p = STATIC_PILLAR_PRISMS[i];
        const yMax = Math.min(p.yMax, maxYCap);
        if (yMax <= p.yMin + 1) continue;
        const t = intersectRayPrism(origin.x, origin.y, origin.z, dx, dy, dz, p.polygon, p.normals, p.yMin, yMax);
        if (t !== null && t < earliestT) earliestT = t;
      }
      if (!layers.pillarsOnly) {
        for (let i = 0; i < STATIC_WALL_PRISMS.length; i++) {
          const w = STATIC_WALL_PRISMS[i];
          const yMax = Math.min(w.yMax, maxYCap);
          if (yMax <= w.yMin + 1) continue;
          const t = intersectRayPrism(origin.x, origin.y, origin.z, dx, dy, dz, w.polygon, w.normals, w.yMin, yMax);
          if (t !== null && t < earliestT) earliestT = t;
        }
      }
    }

    for (let i = 0; i < doors.length; i++) {
      const d = doors[i];
      const t = intersectRayPrism(origin.x, origin.y, origin.z, dx, dy, dz, d.polygon, d.normals, d.yMin, d.yMax);
      if (t !== null && t < earliestT) earliestT = t;
    }

    for (let i = 0; i < furniture.length; i++) {
      const f = furniture[i];
      const t = intersectRayPrism(origin.x, origin.y, origin.z, dx, dy, dz, f.polygon, f.normals, f.yMin, f.yMax);
      if (t !== null && t < earliestT) earliestT = t;
    }

    if (includeCeiling) {
      const t = intersectRayCeiling(origin.x, origin.y, origin.z, dx, dy, dz);
      if (t !== null && t < earliestT) earliestT = t;
    }

    if (earliestT <= 1) {
      const distToSafe = earliestT * extLen - margin;
      if (distToSafe < minAllowedDist) minAllowedDist = distToSafe;
    }
  }

  return minAllowedDist;
}

function cameraPosFor(focus: Vec3Like, yaw: number, pitch: number, dist: number): { x: number; y: number; z: number } {
  const cosP = Math.cos(pitch);
  const sinP = Math.sin(pitch);
  return {
    x: focus.x - Math.sin(yaw) * cosP * dist,
    y: Math.max(15, focus.y + sinP * dist),
    z: focus.z - Math.cos(yaw) * cosP * dist,
  };
}

/**
 * Résout la pose effective (pitch, distance) en mode 3ᵉ personne hybride.
 * Ne modifie jamais `desiredPitch`, `desiredDistance` ni `yaw`.
 */
export function solveSmartFollowCamera(
  head: Vec3Like,
  hips: Vec3Like,
  focus: Vec3Like,
  yaw: number,
  desiredPitch: number,
  desiredDistance: number,
  state: SmartFollowState,
  dtSec: number,
  isSnap: boolean,
  layers: SmartFollowLayers,
): { pitch: number; distance: number } {
  const cutWalls = layers.cutWalls ?? false;
  const doors = layers.doors ? collectActiveDoors(cutWalls) : [];
  const furniture = (layers.furniture || layers.equipment) ? collectActiveFurniture(cutWalls) : [];
  const includeCeiling = layers.structure && !cutWalls;

  const isClear = (pitch: number, dist: number, margin: number): boolean => {
    const cam = cameraPosFor(focus, yaw, pitch, dist);
    return measureMinClearance(head, hips, cam.x, cam.y, cam.z, layers, doors, furniture, includeCeiling, margin) === Infinity;
  };

  const safeDistanceAt = (pitch: number, maxDist: number): number => {
    const cam = cameraPosFor(focus, yaw, pitch, maxDist);
    const clearance = measureMinClearance(head, hips, cam.x, cam.y, cam.z, layers, doors, furniture, includeCeiling, CAMERA_WALL_MARGIN_CM);
    if (clearance === Infinity) return maxDist;
    return Math.max(MIN_SMART_DISTANCE_CM, Math.min(maxDist, clearance));
  };

  const desiredCheckMargin = CAMERA_WALL_MARGIN_CM + (state.isAdjusted ? RETURN_MARGIN_CM : 0);
  const desiredIsClear = isClear(desiredPitch, desiredDistance, desiredCheckMargin);

  let targetPitch = desiredPitch;
  let targetDistance = desiredDistance;
  let isBlocked = false;

  if (desiredIsClear) {
    if (state.isAdjusted) {
      state.clearHoldTime += dtSec;
      const heldDistance = Math.min(state.effectiveDistance, desiredDistance);
      if (state.clearHoldTime < RETURN_HOLD_SEC && !isSnap && isClear(state.effectivePitch, heldDistance, CAMERA_WALL_MARGIN_CM)) {
        // Maintenir brièvement la pose adaptée pour éviter le pompage autour d'un angle de mur
        targetPitch = state.effectivePitch;
        targetDistance = heldDistance;
      } else {
        state.isAdjusted = false;
        state.clearHoldTime = 0;
      }
    }
  } else {
    state.clearHoldTime = 0;
    isBlocked = true;

    // 1. Stratégie prioritaire : monter vers une vue plongeante / top en gardant la distance désirée
    let foundFullClear = false;
    if (desiredPitch < MAX_SMART_PITCH_RAD) {
      for (let p = desiredPitch + PITCH_SEARCH_STEP_RAD; p <= MAX_SMART_PITCH_RAD + 1e-4; p += PITCH_SEARCH_STEP_RAD) {
        const clampedP = Math.min(p, MAX_SMART_PITCH_RAD);
        if (isClear(clampedP, desiredDistance, CAMERA_WALL_MARGIN_CM)) {
          targetPitch = clampedP;
          targetDistance = desiredDistance;
          foundFullClear = true;
          break;
        }
      }
    }

    // 2. Repli : rapprocher la caméra (spring-arm) en privilégiant la meilleure visibilité
    if (!foundFullClear) {
      const baseDist = safeDistanceAt(desiredPitch, desiredDistance);
      let bestPitch = desiredPitch;
      let bestDist = baseDist;

      // Tester si monter offre nettement plus de recul (ex. angle étroit ou meuble bas devant)
      for (let p = desiredPitch + PITCH_SEARCH_STEP_RAD; p <= MAX_SMART_PITCH_RAD + 1e-4; p += PITCH_SEARCH_STEP_RAD) {
        const clampedP = Math.min(p, MAX_SMART_PITCH_RAD);
        const d = safeDistanceAt(clampedP, desiredDistance);
        if (d > bestDist + 25) {
          bestPitch = clampedP;
          bestDist = d;
        }
      }

      targetPitch = bestPitch;
      targetDistance = bestDist;
    }

    state.isAdjusted = true;
  }

  if (isSnap || !state.initialized) {
    state.effectivePitch = targetPitch;
    state.effectiveDistance = targetDistance;
    state.initialized = true;
  } else if (!state.isAdjusted && !isBlocked && Math.abs(state.effectivePitch - targetPitch) < 0.002 && Math.abs(state.effectiveDistance - targetDistance) < 0.5) {
    // Revenu à la pose utilisateur : réponses instantanées au drag / molette / clavier
    state.effectivePitch = targetPitch;
    state.effectiveDistance = targetDistance;
  } else {
    const pitchRate = isBlocked && targetPitch > state.effectivePitch ? OBSTRUCT_SMOOTH_RATE : RETURN_SMOOTH_RATE;
    const distRate = targetDistance < state.effectiveDistance ? OBSTRUCT_SMOOTH_RATE : RETURN_SMOOTH_RATE;
    state.effectivePitch += (targetPitch - state.effectivePitch) * (1 - Math.exp(-pitchRate * dtSec));
    state.effectiveDistance += (targetDistance - state.effectiveDistance) * (1 - Math.exp(-distRate * dtSec));
    // Deux poses dégagées peuvent encadrer un obstacle, notamment un linteau.
    if (!isClear(state.effectivePitch, state.effectiveDistance, 0)) {
      state.effectivePitch = targetPitch;
      state.effectiveDistance = targetDistance;
    }
  }

  return {
    pitch: state.effectivePitch,
    distance: state.effectiveDistance,
  };
}
