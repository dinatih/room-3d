/**
 * airCurrents.ts — Sources de souffle et ascendances dérivées des objets réels du studio.
 *
 * - Air Performer (séjour) : souffle directionnel si allumé.
 * - Cecotec ReadyWarm 5350 (SDB) : ascendance chaude si allumé.
 * - Baie vitrée Nord : légère ascendance solaire + courant traversant si battant ouvert.
 * - Thermiques extérieurs définis par le circuit.
 */
import { BATH_WEST_WALL } from '../wallData';
import type { AirCurrent, Vec3 } from './types';

export interface AirCurrentSceneInputs {
  airPerformerPos: { x: number; z: number; ry: number };
  airPerformerPower: boolean;
  airPerformerSpeed: number; // 1..10
  cecotecPower: boolean;
  cecotecSwitch: boolean;
  cecotecMode: string;
  glassOpen: boolean;
  glassShutterClearHeight: number;
  outdoorThermals: readonly AirCurrent[];
}

// Centre baie vitrée Nord (GLASS_START = 95, GLASS_END = 260)
const GLASS_CENTER_X = 177.5;
// Position du chauffage mural Cecotec (cf. BathroomPlacements.tsx)
const HEATER_ORIGIN_X = BATH_WEST_WALL + 22;
const HEATER_ORIGIN_Y = 175;
const HEATER_ORIGIN_Z = 560;

export function getActiveAirCurrents(scene: AirCurrentSceneInputs): AirCurrent[] {
  const currents: AirCurrent[] = [];

  if (scene.airPerformerPower) {
    const speedRatio = Math.max(0.2, Math.min(1, scene.airPerformerSpeed / 10));
    const dirX = Math.sin(scene.airPerformerPos.ry);
    const dirZ = Math.cos(scene.airPerformerPos.ry);
    currents.push({
      id: 'air-performer',
      kind: 'fan',
      label: 'Air Performer',
      origin: [scene.airPerformerPos.x, 95, scene.airPerformerPos.z],
      dir: [dirX, 0.22, dirZ],
      length: 190 + speedRatio * 140,
      radius: 78,
      strength: 55 + speedRatio * 110,
      updraft: 32 + speedRatio * 42,
    });
  }

  if (scene.cecotecPower && scene.cecotecSwitch) {
    const mult = scene.cecotecMode === 'max' ? 1.2 : scene.cecotecMode === 'fan' ? 0.65 : 0.9;
    currents.push({
      id: 'cecotec-heater',
      kind: 'heater',
      label: 'ReadyWarm 5350',
      origin: [HEATER_ORIGIN_X, HEATER_ORIGIN_Y, HEATER_ORIGIN_Z],
      dir: [0.35, 0.94, 0],
      length: 120,
      radius: 58,
      strength: 50 * mult,
      updraft: 72 * mult,
    });
  }

  // Thermique douce côté jardin juste devant la baie vitrée (toujours active pour faciliter la rentrée).
  currents.push({
    id: 'glass-sun-thermal',
    kind: 'window',
    label: 'Thermique baie',
    origin: [GLASS_CENTER_X, 30, -85],
    dir: [0, 1, 0],
    length: 250,
    radius: 105,
    strength: 38,
    updraft: 58,
  });

  if (scene.glassOpen && scene.glassShutterClearHeight > 70) {
    // Courant d'air léger traversant la baie ouverte pour aider à sortir ou rentrer.
    currents.push({
      id: 'glass-breeze',
      kind: 'window',
      label: 'Courant baie vitrée',
      origin: [GLASS_CENTER_X, 120, 60],
      dir: [0, 0.08, -1],
      length: 140,
      radius: 72,
      strength: 45,
      updraft: 18,
    });
  }

  for (const thermal of scene.outdoorThermals) {
    currents.push(thermal);
  }

  return currents;
}

/** Échantillonne le vecteur vent cumulé (cm/s) à une position donnée. */
export function sampleWind(
  currents: readonly AirCurrent[],
  pos: Vec3,
  out: Vec3 = { x: 0, y: 0, z: 0 },
): { wind: Vec3; kind: AirCurrent['kind'] | null } {
  out.x = 0;
  out.y = 0;
  out.z = 0;
  let dominant: AirCurrent['kind'] | null = null;
  let maxContrib = 0;

  for (const current of currents) {
    const dirLen = Math.hypot(current.dir[0], current.dir[1], current.dir[2]);
    if (dirLen <= 1e-6) continue;
    const nx = current.dir[0] / dirLen;
    const ny = current.dir[1] / dirLen;
    const nz = current.dir[2] / dirLen;

    const dx = pos.x - current.origin[0];
    const dy = pos.y - current.origin[1];
    const dz = pos.z - current.origin[2];
    const along = dx * nx + dy * ny + dz * nz;
    if (along < -18 || along > current.length) continue;

    const px = dx - nx * along;
    const py = dy - ny * along;
    const pz = dz - nz * along;
    const radial = Math.hypot(px, py, pz);
    if (radial > current.radius) continue;

    const axialFalloff = 1 - Math.max(0, along) / current.length;
    const radialFalloff = 1 - radial / current.radius;
    const weight = axialFalloff * (0.35 + 0.65 * radialFalloff);

    const wx = nx * current.strength * weight;
    const wy = (ny * current.strength + current.updraft) * weight;
    const wz = nz * current.strength * weight;
    out.x += wx;
    out.y += wy;
    out.z += wz;

    const mag = Math.hypot(wx, wy, wz);
    if (mag > maxContrib) {
      maxContrib = mag;
      dominant = current.kind;
    }
  }

  return { wind: out, kind: dominant };
}
