/**
 * studioCollisions.ts — Collisions réelles swept (segment prev -> next) dérivées
 * directement des sources uniques du studio :
 *   - wallData.ts (murs, piliers, mur diagonal, panneaux jardin)
 *   - roofData.ts (dalle plafond + auvent)
 *   - doorObstacles.ts (battants mobiles selon angle réel + volet roulant)
 *   - sims4/routing/obstacles.ts (polygones furnitureObstacles)
 *   - skyBounds.ts (dôme céleste)
 */
import {
  DIAG_WALL_DEFS,
  DiagWall,
  GARDEN_PANEL_DEFS,
  PILLAR_DEFS,
  PILLAR_KITE_NE,
  PILLAR_KITE_SW,
  WALL_DEFS,
  WALL_H,
  WALL_THICKNESS,
  type PillarDef,
} from '../wallData';
import { CEILING_CANOPY, CEILING_Y } from '../building/roofData';
import { SLAB_FOOTPRINT } from '../environmentData';
import { DOOR_CONFIGS, doorCollisionState, doorPolygon, glassShutterState } from '../doorObstacles';
import { furnitureObstacles } from '../sims4/routing/obstacles';
import type { DoorKey } from '../sims4/routing/doorRequests';
import { SKY_CENTER, SKY_RADIUS } from '../skyBounds';
import { GROUND_CONTACT_Y, PLANE_RADIUS_CM } from './gliderPhysics';
import { COLLISION_LABELS, type CollisionHit, type CollisionKind, type Vec3 } from './types';

export interface BoxCollider {
  kind: CollisionKind;
  label: string;
  minX: number;
  maxX: number;
  minY: number;
  maxY: number;
  minZ: number;
  maxZ: number;
}

export interface PolyCollider {
  kind: CollisionKind;
  label: string;
  yMin: number;
  yMax: number;
  polygon: readonly { x: number; z: number }[];
}

export interface CollisionWorldSnapshot {
  doors: Record<DoorKey, number>;
  glassShutterClearHeight: number;
  furniture: readonly PolyCollider[];
}

const SLAB_THICKNESS = 22; // cm (épaisseur dalle béton pour éviter un rebond à l'extérieur)
const GLASS_START_X = 95;
const GLASS_END_X = 260;
const GLASS_SILL_Y = 20;

function polygonFromTuple(points: readonly [number, number][]): { x: number; z: number }[] {
  return points.map(([x, z]) => ({ x, z }));
}

function buildStaticColliders(): { boxes: BoxCollider[]; polys: PolyCollider[] } {
  const boxes: BoxCollider[] = [];
  const polys: PolyCollider[] = [];

  for (const wall of WALL_DEFS) {
    if (wall.segKind === 'door' || wall.segKind === 'none') continue;
    const h = wall.h ?? WALL_H;
    const yBase = wall.yBase ?? 0;
    const halfT = (wall.t ?? WALL_THICKNESS) / 2;
    if (wall.axis === 'z') {
      boxes.push({
        kind: 'wall',
        label: COLLISION_LABELS.wall,
        minX: wall.xc - halfT,
        maxX: wall.xc + halfT,
        minY: yBase,
        maxY: yBase + h,
        minZ: Math.min(wall.z1, wall.z2),
        maxZ: Math.max(wall.z1, wall.z2),
      });
    } else {
      boxes.push({
        kind: 'wall',
        label: COLLISION_LABELS.wall,
        minX: Math.min(wall.x1, wall.x2),
        maxX: Math.max(wall.x1, wall.x2),
        minY: yBase,
        maxY: yBase + h,
        minZ: wall.zc - halfT,
        maxZ: wall.zc + halfT,
      });
    }
  }

  for (const pillar of PILLAR_DEFS as readonly PillarDef[]) {
    const w = pillar.w ?? WALL_THICKNESS;
    const d = pillar.d ?? WALL_THICKNESS;
    const rot = pillar.rot ?? 0;
    if (Math.abs(rot) > 1e-4) {
      const c = Math.cos(rot);
      const s = Math.sin(rot);
      const hw = w / 2;
      const hd = d / 2;
      polys.push({
        kind: 'pillar',
        label: `Pilier (${pillar.id})`,
        yMin: 0,
        yMax: WALL_H,
        polygon: [
          { x: pillar.x + (-hw * c - hd * s), z: pillar.z + (hw * s - hd * c) },
          { x: pillar.x + (hw * c - hd * s), z: pillar.z + (-hw * s - hd * c) },
          { x: pillar.x + (hw * c + hd * s), z: pillar.z + (-hw * s + hd * c) },
          { x: pillar.x + (-hw * c + hd * s), z: pillar.z + (hw * s + hd * c) },
        ],
      });
    } else {
      boxes.push({
        kind: 'pillar',
        label: `Pilier (${pillar.id})`,
        minX: pillar.x - w / 2,
        maxX: pillar.x + w / 2,
        minY: 0,
        maxY: WALL_H,
        minZ: pillar.z - d / 2,
        maxZ: pillar.z + d / 2,
      });
    }
  }

  for (const diag of DIAG_WALL_DEFS) {
    const p1 = DiagWall.p(diag.d1, 0);
    const p2 = DiagWall.p(diag.d2, 0);
    const p3 = DiagWall.p(diag.d2, DiagWall.depth);
    const p4 = DiagWall.p(diag.d1, DiagWall.depth);
    polys.push({
      kind: 'wall',
      label: 'Mur diagonal',
      yMin: 0,
      yMax: WALL_H,
      polygon: [p1, p2, p3, p4],
    });
  }

  polys.push(
    { kind: 'pillar', label: 'Angle NE', yMin: 0, yMax: WALL_H, polygon: polygonFromTuple(PILLAR_KITE_NE) },
    { kind: 'pillar', label: 'Angle SO', yMin: 0, yMax: WALL_H, polygon: polygonFromTuple(PILLAR_KITE_SW) },
  );

  for (const panel of GARDEN_PANEL_DEFS) {
    boxes.push({
      kind: 'wall',
      label: 'Clôture jardin',
      minX: panel.cx - panel.w / 2,
      maxX: panel.cx + panel.w / 2,
      minY: panel.cy - panel.h / 2,
      maxY: panel.cy + panel.h / 2,
      minZ: panel.cz - panel.d / 2,
      maxZ: panel.cz + panel.d / 2,
    });
  }

  // Auvent extérieur au-dessus de la baie vitrée
  boxes.push({
    kind: 'ceiling',
    label: 'Auvent',
    minX: CEILING_CANOPY.x - CEILING_CANOPY.width / 2,
    maxX: CEILING_CANOPY.x + CEILING_CANOPY.width / 2,
    minY: CEILING_Y,
    maxY: CEILING_Y + CEILING_CANOPY.height,
    minZ: CEILING_CANOPY.z - CEILING_CANOPY.depth / 2,
    maxZ: CEILING_CANOPY.z + CEILING_CANOPY.depth / 2,
  });

  return { boxes, polys };
}

const STATIC_COLLIDERS = buildStaticColliders();

export function getStaticBoxColliders(): readonly BoxCollider[] {
  return STATIC_COLLIDERS.boxes;
}

export function isPointInSlab(x: number, z: number): boolean {
  let inside = false;
  for (let i = 0, j = SLAB_FOOTPRINT.length - 1; i < SLAB_FOOTPRINT.length; j = i++) {
    const [xi, zi] = SLAB_FOOTPRINT[i];
    const [xj, zj] = SLAB_FOOTPRINT[j];
    if ((zi > z) !== (zj > z) && x < (xj - xi) * (z - zi) / (zj - zi) + xi) {
      inside = !inside;
    }
  }
  return inside;
}

/** Test segment vs AABB gonflée du rayon r (méthode slab). Retourne t ∈ [0, 1] ou null. */
function intersectSegmentBox(
  p0: Vec3,
  p1: Vec3,
  box: BoxCollider,
  r: number,
): { t: number; normal: Vec3 } | null {
  const minX = box.minX - r, maxX = box.maxX + r;
  const minY = box.minY - r, maxY = box.maxY + r;
  const minZ = box.minZ - r, maxZ = box.maxZ + r;

  let tMin = 0;
  let tMax = 1;
  let nx = 0, ny = 0, nz = 0;

  const dx = p1.x - p0.x;
  const dy = p1.y - p0.y;
  const dz = p1.z - p0.z;

  const axes: [number, number, number, number, number, number, number][] = [
    [p0.x, dx, minX, maxX, 1, 0, 0],
    [p0.y, dy, minY, maxY, 0, 1, 0],
    [p0.z, dz, minZ, maxZ, 0, 0, 1],
  ];

  for (const [origin, dir, lo, hi, ax, ay, az] of axes) {
    if (Math.abs(dir) < 1e-8) {
      if (origin < lo || origin > hi) return null;
      continue;
    }
    let t1 = (lo - origin) / dir;
    let t2 = (hi - origin) / dir;
    let sign = -1;
    if (t1 > t2) {
      const tmp = t1;
      t1 = t2;
      t2 = tmp;
      sign = 1;
    }
    if (t1 > tMin) {
      tMin = t1;
      nx = ax * sign;
      ny = ay * sign;
      nz = az * sign;
    }
    tMax = Math.min(tMax, t2);
    if (tMin > tMax) return null;
  }

  return { t: tMin, normal: { x: nx, y: ny, z: nz } };
}

function pointInPolyXZ(x: number, z: number, poly: readonly { x: number; z: number }[]): boolean {
  let inside = false;
  for (let i = 0, j = poly.length - 1; i < poly.length; j = i++) {
    const xi = poly[i].x, zi = poly[i].z;
    const xj = poly[j].x, zj = poly[j].z;
    if ((zi > z) !== (zj > z) && x < (xj - xi) * (z - zi) / (zj - zi) + xi) {
      inside = !inside;
    }
  }
  return inside;
}

function distSqPointToSegment2D(
  px: number,
  pz: number,
  ax: number,
  az: number,
  bx: number,
  bz: number,
): number {
  const vx = bx - ax;
  const vz = bz - az;
  const lenSq = vx * vx + vz * vz;
  if (lenSq < 1e-8) return (px - ax) * (px - ax) + (pz - az) * (pz - az);
  const t = Math.max(0, Math.min(1, ((px - ax) * vx + (pz - az) * vz) / lenSq));
  const cx = ax + vx * t;
  const cz = az + vz * t;
  return (px - cx) * (px - cx) + (pz - cz) * (pz - cz);
}

/**
 * Test segment vs prisme polygonal 2D (XZ) extrudé sur [yMin, yMax], gonflé du rayon r.
 * Utilise un échantillonnage continu adaptatif le long du segment (pas ≤ r/2).
 */
function intersectSegmentPoly(
  p0: Vec3,
  p1: Vec3,
  poly: PolyCollider,
  r: number,
): { t: number; normal: Vec3 } | null {
  const minY = poly.yMin - r;
  const maxY = poly.yMax + r;
  if ((p0.y < minY && p1.y < minY) || (p0.y > maxY && p1.y > maxY)) return null;

  const segLen = Math.hypot(p1.x - p0.x, p1.y - p0.y, p1.z - p0.z);
  const steps = Math.max(1, Math.ceil(segLen / Math.max(2, r * 0.5)));
  const rSq = r * r;

  for (let i = 0; i <= steps; i++) {
    const t = i / steps;
    const x = p0.x + (p1.x - p0.x) * t;
    const y = p0.y + (p1.y - p0.y) * t;
    const z = p0.z + (p1.z - p0.z) * t;
    if (y < minY || y > maxY) continue;
    if (pointInPolyXZ(x, z, poly.polygon)) {
      const dx = p1.x - p0.x;
      const dz = p1.z - p0.z;
      const len = Math.hypot(dx, dz) || 1;
      return { t, normal: { x: -dx / len, y: 0, z: -dz / len } };
    }
    for (let k = 0; k < poly.polygon.length; k++) {
      const a = poly.polygon[k];
      const b = poly.polygon[(k + 1) % poly.polygon.length];
      if (distSqPointToSegment2D(x, z, a.x, a.z, b.x, b.z) <= rSq) {
        const ex = b.x - a.x;
        const ez = b.z - a.z;
        const elen = Math.hypot(ex, ez) || 1;
        let nx = -ez / elen;
        let nz = ex / elen;
        if (nx * (p1.x - p0.x) + nz * (p1.z - p0.z) > 0) {
          nx = -nx;
          nz = -nz;
        }
        return { t, normal: { x: nx, y: 0, z: nz } };
      }
    }
  }
  return null;
}

export function captureLiveCollisionSnapshot(): CollisionWorldSnapshot {
  const furniture: PolyCollider[] = [];
  for (const obs of furnitureObstacles.values()) {
    furniture.push({
      kind: 'furniture',
      label: obs.owner ?? obs.id,
      yMin: obs.yMin,
      yMax: obs.yMax,
      polygon: obs.polygon,
    });
  }
  return {
    doors: {
      living: doorCollisionState.living.angle,
      bath: doorCollisionState.bath.angle,
      entry: doorCollisionState.entry.angle,
      glassRight: doorCollisionState.glassRight.angle,
      glassLeft: doorCollisionState.glassLeft.angle,
      shower: doorCollisionState.shower.angle,
      eglantineShower: doorCollisionState.eglantineShower.angle,
    },
    glassShutterClearHeight: glassShutterState.clearHeight,
    furniture,
  };
}

/** Vérifie si le segment prev -> next percute un élément solide du studio. */
export function checkStudioCollision(
  prev: Vec3,
  next: Vec3,
  snapshot: CollisionWorldSnapshot,
  radius = PLANE_RADIUS_CM,
): CollisionHit | null {
  let bestT = Infinity;
  let bestHit: CollisionHit | null = null;

  const consider = (t: number, kind: CollisionKind, label: string, normal: Vec3) => {
    if (t < bestT) {
      bestT = t;
      bestHit = {
        kind,
        label,
        point: {
          x: prev.x + (next.x - prev.x) * t,
          y: prev.y + (next.y - prev.y) * t,
          z: prev.z + (next.z - prev.z) * t,
        },
        normal,
      };
    }
  };

  // 1. Murs, piliers orthogonaux, clôtures, auvent
  for (const box of STATIC_COLLIDERS.boxes) {
    const res = intersectSegmentBox(prev, next, box, radius);
    if (res) consider(res.t, box.kind, box.label, res.normal);
  }

  // 2. Mur diagonal & piliers inclinés
  for (const poly of STATIC_COLLIDERS.polys) {
    const res = intersectSegmentPoly(prev, next, poly, radius);
    if (res) consider(res.t, poly.kind, poly.label, res.normal);
  }

  // 3. Portes dynamiques (selon angle réel)
  const doorLabels: Record<DoorKey, string> = {
    living: 'Porte séjour',
    bath: 'Porte SDB',
    entry: 'Porte d’entrée',
    glassRight: 'Baie vitrée (droite)',
    glassLeft: 'Baie vitrée (gauche)',
    shower: 'Porte douche',
    eglantineShower: 'Porte douche (Églantine)',
  };
  (Object.keys(DOOR_CONFIGS) as DoorKey[]).forEach(key => {
    const cfg = DOOR_CONFIGS[key];
    const poly: PolyCollider = {
      kind: 'door',
      label: doorLabels[key],
      yMin: cfg.yMin,
      yMax: cfg.yMax,
      polygon: doorPolygon(key, snapshot.doors[key] ?? 0),
    };
    const res = intersectSegmentPoly(prev, next, poly, radius);
    if (res) consider(res.t, 'door', doorLabels[key], res.normal);
  });

  // 4. Volet roulant et allège de la baie vitrée Nord (Z ≈ 0)
  const crossesGlassZ = (prev.z >= -radius && next.z <= radius) || (prev.z <= radius && next.z >= -radius);
  if (crossesGlassZ) {
    const dz = next.z - prev.z;
    const t = Math.abs(dz) > 1e-6 ? Math.max(0, Math.min(1, -prev.z / dz)) : 0;
    const xAt = prev.x + (next.x - prev.x) * t;
    const yAt = prev.y + (next.y - prev.y) * t;
    if (xAt >= GLASS_START_X - radius && xAt <= GLASS_END_X + radius) {
      if (yAt + radius > snapshot.glassShutterClearHeight && yAt - radius < WALL_H) {
        consider(t, 'shutter', COLLISION_LABELS.shutter, { x: 0, y: 0, z: prev.z >= 0 ? 1 : -1 });
      } else if (yAt - radius < GLASS_SILL_Y && yAt + radius > 0) {
        consider(t, 'wall', 'Allège baie vitrée', { x: 0, y: 1, z: 0 });
      }
    }
  }

  // 5. Dalle plafond intérieure (SLAB_FOOTPRINT, CEILING_Y..CEILING_Y + SLAB_THICKNESS)
  const minCeiling = CEILING_Y - radius;
  const maxCeiling = CEILING_Y + SLAB_THICKNESS + radius;
  if (!(prev.y < minCeiling && next.y < minCeiling) && !(prev.y > maxCeiling && next.y > maxCeiling)) {
    const steps = Math.max(1, Math.ceil(Math.abs(next.y - prev.y) / 4));
    for (let i = 0; i <= steps; i++) {
      const t = i / steps;
      const x = prev.x + (next.x - prev.x) * t;
      const y = prev.y + (next.y - prev.y) * t;
      const z = prev.z + (next.z - prev.z) * t;
      if (y >= minCeiling && y <= maxCeiling && isPointInSlab(x, z)) {
        consider(t, 'ceiling', COLLISION_LABELS.ceiling, { x: 0, y: prev.y < CEILING_Y ? -1 : 1, z: 0 });
        break;
      }
    }
  }

  // 6. Mobilier majeur (furnitureObstacles)
  for (const furn of snapshot.furniture) {
    const res = intersectSegmentPoly(prev, next, furn, radius);
    if (res) consider(res.t, 'furniture', furn.label, res.normal);
  }

  // 7. Sol
  if (next.y <= GROUND_CONTACT_Y) {
    const dy = next.y - prev.y;
    const t = Math.abs(dy) > 1e-6 ? Math.max(0, Math.min(1, (GROUND_CONTACT_Y - prev.y) / dy)) : 0;
    consider(t, 'floor', COLLISION_LABELS.floor, { x: 0, y: 1, z: 0 });
  }

  return bestHit;
}

/** Contraint l'avion dans le dôme céleste. Retourne vrai en cas de contact. */
export function clampToSkyDome(pos: Vec3, radius = PLANE_RADIUS_CM): boolean {
  const dx = pos.x - SKY_CENTER[0];
  const dy = pos.y - SKY_CENTER[1];
  const dz = pos.z - SKY_CENTER[2];
  const dist = Math.hypot(dx, dy, dz);
  const maxDist = SKY_RADIUS - radius;
  if (dist >= maxDist && dist > 1e-6) {
    const scale = maxDist / dist;
    pos.x = SKY_CENTER[0] + dx * scale;
    pos.y = SKY_CENTER[1] + dy * scale;
    pos.z = SKY_CENTER[2] + dz * scale;
    return true;
  }
  return false;
}
