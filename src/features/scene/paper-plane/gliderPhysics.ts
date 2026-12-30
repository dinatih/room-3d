/**
 * gliderPhysics.ts — Physique de planeur en papier (1 unité = 1 cm).
 *
 * Modèle pur sans dépendance React/DOM : testable directement via node --test.
 * - Lancer initial sans moteur infini.
 * - Portance quadratique L ~ v² dirigée selon l'axe haut local de l'avion.
 * - Conversion gravité/pente <-> vitesse (piquer accélère, cabrer ralentit).
 * - Décrochage doux sous STALL_SPEED : le nez plonge naturellement pour reprendre de la vitesse.
 * - Courants d'air locaux intégrés à la vitesse relative air.
 */
import * as THREE from 'three';
import type { AirCurrent, Vec3 } from './types';

export const PLANE_LENGTH_CM = 40;
export const PLANE_RADIUS_CM = 9;
export const GROUND_CONTACT_Y = 5;

export const GLIDER_GRAVITY = 135; // cm/s² (ressenti souple en intérieur)
export const CRUISE_SPEED = 185; // cm/s : portance ≈ gravité
export const STALL_SPEED = 85; // cm/s : début du décrochage doux
export const MIN_FLY_SPEED = 45; // cm/s : vitesse plancher de glisse
export const MAX_FLY_SPEED = 360; // cm/s

export const LAUNCH_SPEED_MIN = 155; // cm/s (puissance 0)
export const LAUNCH_SPEED_MAX = 290; // cm/s (puissance 1)

export const PITCH_RATE = 2.05; // rad/s
export const ROLL_RATE = 2.75; // rad/s
export const ROLL_TO_YAW = 1.65; // rad/s par unité d'inclinaison
export const DIHEDRAL_LEVEL_RATE = 0.55; // rappel doux vers l'horizontale quand aucune commande

const LIFT_COEFF = GLIDER_GRAVITY / (CRUISE_SPEED * CRUISE_SPEED);
const PARASITE_DRAG = 0.00052; // décélération quadratique (~18 cm/s² à 185 cm/s)
const INDUCED_DRAG = 1800; // décélération accrue à basse vitesse
const ENERGY_TRANSFER = 0.92; // transfert potentiel <-> cinétique en piqué / cabré
const WIND_DRIFT_BLEND = 0.85; // influence du vent sur la trajectoire monde
const CAPTURE_SPEED_BOOST = 42; // impulsion légère au passage d'un anneau / cible

export interface GliderState {
  pos: THREE.Vector3;
  quat: THREE.Quaternion;
  speed: number;
  verticalSpeed: number;
  stalling: boolean;
}

export interface GliderInput {
  pitch: number; // -1 (piquer) .. +1 (cabrer)
  roll: number; // +1 (gauche) .. -1 (droite)
}

export function launchSpeedFromPower(power: number): number {
  const p = THREE.MathUtils.clamp(power, 0, 1);
  return THREE.MathUtils.lerp(LAUNCH_SPEED_MIN, LAUNCH_SPEED_MAX, p);
}

export function createGliderState(
  pos: readonly [number, number, number],
  yaw: number,
  pitch: number,
  speed = launchSpeedFromPower(0.65),
): GliderState {
  const quat = new THREE.Quaternion().setFromEuler(new THREE.Euler(pitch, yaw, 0, 'YXZ'));
  return {
    pos: new THREE.Vector3(pos[0], pos[1], pos[2]),
    quat,
    speed,
    verticalSpeed: 0,
    stalling: false,
  };
}

export function applyCaptureBoost(state: GliderState, boost = CAPTURE_SPEED_BOOST): void {
  state.speed = Math.min(MAX_FLY_SPEED, state.speed + boost);
  if (state.speed >= STALL_SPEED) {
    state.stalling = false;
  }
}

export function computeYawFromQuat(quat: THREE.Quaternion): number {
  const forward = new THREE.Vector3(0, 0, -1).applyQuaternion(quat);
  return Math.atan2(-forward.x, -forward.z);
}

const _worldUp = new THREE.Vector3(0, 1, 0);
const _angularStep = new THREE.Vector3();
const _rotStep = new THREE.Quaternion();
const _forward = new THREE.Vector3();
const _up = new THREE.Vector3();
const _right = new THREE.Vector3();

/** Avance l'état du planeur d'un pas dt (en secondes). Retourne la nouvelle position. */
export function stepGlider(
  state: GliderState,
  input: GliderInput,
  dt: number,
  wind?: Vec3 | null,
): void {
  if (dt <= 0) return;

  const pitchIn = THREE.MathUtils.clamp(input.pitch, -1, 1);
  const rollIn = THREE.MathUtils.clamp(input.roll, -1, 1);

  // Attitude : tangage & roulis dans le repère propre de l'avion.
  _angularStep.set(pitchIn * PITCH_RATE * dt, 0, rollIn * ROLL_RATE * dt);
  const angle = _angularStep.length();
  if (angle > 0) {
    _rotStep.setFromAxisAngle(_angularStep.divideScalar(angle), angle);
    state.quat.multiply(_rotStep).normalize();
  }

  // Effet dièdre : léger rappel naturel de l'inclinaison quand le joueur relâche.
  if (Math.abs(rollIn) < 0.05) {
    const rightY = _right.set(1, 0, 0).applyQuaternion(state.quat).y;
    const levelAngle = rightY * DIHEDRAL_LEVEL_RATE * dt;
    if (Math.abs(levelAngle) > 1e-6) {
      _forward.set(0, 0, -1).applyQuaternion(state.quat);
      _rotStep.setFromAxisAngle(_forward, -levelAngle);
      state.quat.premultiply(_rotStep).normalize();
    }
  }

  // Virage coordonné proportionnel à l'inclinaison réelle de l'aile droite.
  const bank = _right.set(1, 0, 0).applyQuaternion(state.quat).y;
  _rotStep.setFromAxisAngle(_worldUp, bank * ROLL_TO_YAW * dt);
  state.quat.premultiply(_rotStep).normalize();

  _forward.set(0, 0, -1).applyQuaternion(state.quat);
  _up.set(0, 1, 0).applyQuaternion(state.quat);

  const windX = wind?.x ?? 0;
  const windY = wind?.y ?? 0;
  const windZ = wind?.z ?? 0;

  // Vent de face positif augmente la vitesse air (donc portance).
  const headwind = -(windX * _forward.x + windY * _forward.y + windZ * _forward.z);
  const airspeed = Math.max(MIN_FLY_SPEED, state.speed + headwind * 0.35);

  // Décrochage doux si la vitesse air passe sous STALL_SPEED.
  state.stalling = airspeed < STALL_SPEED;
  if (state.stalling) {
    const stallRatio = THREE.MathUtils.clamp((STALL_SPEED - airspeed) / STALL_SPEED, 0, 1);
    const noseDrop = (0.35 + stallRatio * 1.15) * dt;
    _right.set(1, 0, 0).applyQuaternion(state.quat);
    _rotStep.setFromAxisAngle(_right, -noseDrop);
    state.quat.premultiply(_rotStep).normalize();
    _forward.set(0, 0, -1).applyQuaternion(state.quat);
    _up.set(0, 1, 0).applyQuaternion(state.quat);
  }

  // Énergie : gravité projetée sur l'axe avant + traînée parasite et induite.
  const slopeAccel = -_forward.y * GLIDER_GRAVITY * ENERGY_TRANSFER;
  const dragAccel = PARASITE_DRAG * airspeed * airspeed + INDUCED_DRAG / Math.max(airspeed, MIN_FLY_SPEED);
  state.speed = THREE.MathUtils.clamp(
    state.speed + (slopeAccel - dragAccel) * dt,
    MIN_FLY_SPEED,
    MAX_FLY_SPEED,
  );

  // Portance dirigée selon la normale d'aile, atténuée en décrochage.
  const stallLiftFactor = state.stalling
    ? THREE.MathUtils.clamp(airspeed / STALL_SPEED, 0.25, 1)
    : 1;
  const liftAccel = Math.min(LIFT_COEFF * airspeed * airspeed * stallLiftFactor, GLIDER_GRAVITY * 1.45);
  const netVertAccel = liftAccel * Math.max(0.15, _up.y) - GLIDER_GRAVITY;

  // Intégration du taux de chute aérodynamique (plafonnée pour garder un pilotage agréable).
  const targetVy = _forward.y * state.speed + THREE.MathUtils.clamp(netVertAccel * 0.45, -95, 45) + windY * WIND_DRIFT_BLEND;
  state.verticalSpeed = targetVy;

  state.pos.x += (_forward.x * state.speed + windX * WIND_DRIFT_BLEND) * dt;
  state.pos.y += targetVy * dt;
  state.pos.z += (_forward.z * state.speed + windZ * WIND_DRIFT_BLEND) * dt;
}

/**
 * Calcule une courbe de prévision de lancer (sans entrée joueur) pour la visée.
 */
export function simulateLaunchPreview(
  spawnPos: readonly [number, number, number],
  yaw: number,
  pitch: number,
  power: number,
  sampleWind?: (pos: Vec3) => Vec3 | null,
  steps = 26,
  stepDt = 0.05,
): Vec3[] {
  const sim = createGliderState(spawnPos, yaw, pitch, launchSpeedFromPower(power));
  const points: Vec3[] = [{ x: sim.pos.x, y: sim.pos.y, z: sim.pos.z }];
  for (let i = 0; i < steps; i++) {
    const wind = sampleWind ? sampleWind(sim.pos) : null;
    stepGlider(sim, { pitch: 0, roll: 0 }, stepDt, wind);
    points.push({ x: sim.pos.x, y: sim.pos.y, z: sim.pos.z });
    if (sim.pos.y <= GROUND_CONTACT_Y) break;
  }
  return points;
}

export function findAirCurrentKindAt(
  currents: readonly AirCurrent[],
  pos: Vec3,
): AirCurrent['kind'] | null {
  let strongest: AirCurrent | null = null;
  let bestStrength = 0;
  for (const current of currents) {
    const dx = pos.x - current.origin[0];
    const dy = pos.y - current.origin[1];
    const dz = pos.z - current.origin[2];
    const along = dx * current.dir[0] + dy * current.dir[1] + dz * current.dir[2];
    if (along < -20 || along > current.length) continue;
    const px = dx - current.dir[0] * along;
    const py = dy - current.dir[1] * along;
    const pz = dz - current.dir[2] * along;
    const radial = Math.hypot(px, py, pz);
    if (radial > current.radius) continue;
    const power = current.strength * (1 - along / current.length) * (1 - radial / current.radius);
    if (power > bestStrength) {
      bestStrength = power;
      strongest = current;
    }
  }
  return strongest?.kind ?? null;
}
