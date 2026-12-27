/**
 * Minimap.tsx — overlay canvas 2D, port de js/ui/minimap.js.
 *
 * Composant HTML pur rendu HORS du Canvas R3F (dans Studio.tsx).
 * Se synchronise avec la caméra via cameraState.onUpdate.
 * Styled using Bootstrap 5.3 and the red theme accent.
 */
import { useRef, useEffect, useState } from 'react';
import { createPortal } from 'react-dom';
import { cameraState } from '@features/scene/cameraState';
import { useIsMobile } from '@shared/hooks/useIsMobile';
import { DevToolsGroups } from '@features/scene/DevToolsOverlay';
import {
  drawFloorPlan,
  PLAN_X_MIN, PLAN_X_MAX, PLAN_Z_MIN, PLAN_Z_MAX,
} from './floorDraw';
import { LANDING_STRIPS } from './LandingStrips';
import { CHARACTERS } from './characterConfig';
import { useSceneStore } from './store/useSceneStore';
import { isAppIdle } from './idleState';
import { Group } from './sidepanel/Group';
import { drawFurniture } from './floorFurniture';
import { STUDIO_DOGS } from '../sims4-comparison/sims4DogTypes';

export const SMALL_W_DESKTOP = 140;
export const SMALL_W_MOBILE  = 115;

export interface MinimapProps {
  embedded?: boolean;
  showGroup?: boolean;
}

// ── Icône avion (plan 2D) ─────────────────────────────────────────────────────
function drawPlaneIcon(
  ctx: CanvasRenderingContext2D,
  px: number, pz: number, yaw: number,
  sc: number,
  fillColor: string, strokeColor: string,
  tx: (x: number) => number, tz: (z: number) => number,
) {
  ctx.save();
  ctx.translate(tx(px), tz(pz));
  ctx.rotate(-yaw);
  const PL = 10 * sc, PW = 9 * sc;
  ctx.fillStyle   = fillColor;
  ctx.strokeStyle = strokeColor;
  ctx.lineWidth   = 0.9 * sc;
  ctx.beginPath();
  ctx.moveTo(0, -PL);
  ctx.lineTo(-PW, PL);
  ctx.lineTo(0,  PL * 0.4);
  ctx.lineTo( PW, PL);
  ctx.closePath();
  ctx.fill();
  ctx.stroke();
  ctx.restore();
}

const floorPlanCache = new Map<string, HTMLCanvasElement>();

// ── Simulation physique de la queue de cheval de Lara (Inertie 2D) ───────────
interface HairNode {
  x: number;
  z: number;
  vx: number;
  vz: number;
}
const ponytailNodes: HairNode[] = [
  { x: 0, z: 0, vx: 0, vz: 0 },
  { x: 0, z: 0, vx: 0, vz: 0 },
  { x: 0, z: 0, vx: 0, vz: 0 },
];
let ponytailInitialized = false;
let lastCharacterMotion = { x: 0, z: 0, yaw: 0, time: 0 };
let ponytailLift = 0; // 0 = au repos (tresse verticale le long du dos), 1 = déployée à pleine vitesse

const ROBOT_CONFIGS: Array<{ id: string; name: string; color: string; accent: string; type: 'humanoid' | 'dog' | 'jumper' | 'rover' }> = [
  { id: 'unitree-h2', name: 'H2', color: '#991b1b', accent: '#ef4444', type: 'humanoid' },
  { id: 'unitree-g1', name: 'G1', color: '#1e293b', accent: '#3b82f6', type: 'humanoid' },
  { id: 'unitree-go2', name: 'Go2', color: '#0f172a', accent: '#0284c7', type: 'dog' },
  { id: 'unitree-as2w', name: 'As2-W', color: '#991b1b', accent: '#ef4444', type: 'dog' },
  { id: 'jumper-robot', name: 'Jumper', color: '#14532d', accent: '#22c55e', type: 'jumper' },
  { id: 'microduck', name: 'Microduck', color: '#f97316', accent: '#facc15', type: 'humanoid' },
  { id: 'raph-rover', name: 'Raph', color: '#991b1b', accent: '#ef4444', type: 'rover' },
];

const furniturePlanCache = new Map<string, { key: string; canvas: HTMLCanvasElement }>();

function getCachedFurnitureCanvas(w: number, h: number, tx0: number, tz0: number, S: number): HTMLCanvasElement {
  const f = useSceneStore.getState().furniture;
  const stateKey = `${w}x${h}:${f.bedDouble}:${f.sofaArmLeft}:${f.sofaArmRight}`;
  const sizeKey = `${w}x${h}`;
  let entry = furniturePlanCache.get(sizeKey);
  if (!entry || entry.key !== stateKey) {
    const canvas = entry?.canvas ?? document.createElement('canvas');
    canvas.width = w;
    canvas.height = h;
    const fctx = canvas.getContext('2d');
    if (fctx) {
      fctx.clearRect(0, 0, w, h);
      fctx.save();
      fctx.translate(tx0, tz0);
      fctx.scale(S, S);
      fctx.lineWidth = Math.max(2, 0.65 / S);
      drawFurniture(fctx);
      fctx.restore();
    }
    entry = { key: stateKey, canvas };
    furniturePlanCache.set(sizeKey, entry);
  }
  return entry.canvas;
}

function getCachedFloorPlan(w: number, h: number, showEquipment: boolean): HTMLCanvasElement {
  const key = `${w}x${h}:${showEquipment}`;
  let cached = floorPlanCache.get(key);
  if (!cached || cached.width !== w || cached.height !== h) {
    cached = document.createElement('canvas');
    cached.width = w;
    cached.height = h;
    const ctx = cached.getContext('2d');
    if (ctx) {
      drawFloorPlan(ctx, w, h, { showEquipment, showFurniture: false });
    }
    floorPlanCache.set(key, cached);
  }
  return cached;
}

function drawMinimap(
  canvas: HTMLCanvasElement,
  smallW: number,
  showEquipment: boolean,
  showFurniture: boolean,
) {
  const ctx = canvas.getContext('2d');
  if (!ctx) return;
  const W = canvas.width;
  const H = canvas.height;
  const S = Math.min(W / (PLAN_X_MAX - PLAN_X_MIN), H / (PLAN_Z_MAX - PLAN_Z_MIN));
  const sc = W / smallW;

  const offX = (W - (PLAN_X_MAX - PLAN_X_MIN) * S) / 2;
  const offZ = (H - (PLAN_Z_MAX - PLAN_Z_MIN) * S) / 2;

  const tx = (x: number) => offX + (x - PLAN_X_MIN) * S;
  const tz = (z: number) => offZ + (z - PLAN_Z_MIN) * S;

  // Fond du canvas (totalement transparent pour préserver le glassmorphism)
  ctx.clearRect(0, 0, W, H);

  // ── Pistes d'atterrissage (seulement si activées) ─────────────────────────
  if (cameraState.landingStripsVisible) {
    for (const strip of LANDING_STRIPS) {
      const sw = strip.width  * S;
      const sl = strip.length * S;
      ctx.save();
      ctx.translate(tx(strip.cx), tz(strip.cz));
      ctx.rotate(-strip.angleY);
      ctx.fillStyle = 'rgba(40,40,40,0.80)';
      ctx.fillRect(-sw / 2, -sl / 2, sw, sl);
      ctx.fillStyle = 'rgba(220,210,0,0.9)';
      ctx.fillRect(-1.2 * S, -sl / 2 * 0.85, 2.4 * S, sl * 0.85);
      ctx.fillStyle = 'rgba(255,255,255,0.75)';
      for (const side of [-1, 1] as const) {
        for (const xOff of [-1.5, -0.5, 0.5, 1.5]) {
          const bw = sw * 0.14, bh = sl * 0.055;
          ctx.fillRect(xOff * sw * 0.22 - bw / 2, side * sl * 0.44 - bh / 2, bw, bh);
        }
      }
      ctx.restore();
    }
  }

  // Plan partagé (mis en cache sur un canvas offscreen pour épargner le CPU à chaque frame)
  const cachedPlan = getCachedFloorPlan(W, H, showEquipment);
  if (showFurniture) {
    ctx.drawImage(getCachedFurnitureCanvas(W, H, tx(0), tz(0), S), 0, 0);
  }
  ctx.drawImage(cachedPlan, 0, 0);

  // ── Dimensions proportionnelles au monde réel (1 unité = 1 cm) ────────────
  // Rayon d'une tête humaine vue du dessus : ~11 cm (diamètre ~22 cm)
  const HEAD_RADIUS_WORLD = 11;
  const rNpc = Math.max(2.5 * sc, HEAD_RADIUS_WORLD * S);
  const R    = Math.max(3.2 * sc, HEAD_RADIUS_WORLD * S);

  // ── Other characters (NPCs) icons (y compris à l'extérieur) ─────────────────
  const { activeCharacterId, layers } = useSceneStore.getState();
  const showAnimals = layers.animals ?? true;
  
  if (layers.character) CHARACTERS.forEach(char => {
    if (char.id !== activeCharacterId) {
      const currentPos = cameraState.positions[char.id];
      if (!currentPos) return;
      const rawX = tx(currentPos.x);
      const rawZ = tz(currentPos.z);
      // Bornage doux pour garder le point visible sur le bord s'il est au loin hors champ
      const px = Math.max(rNpc + 2, Math.min(W - rNpc - 2, rawX));
      const pz = Math.max(rNpc + 2, Math.min(H - rNpc - 2, rawZ));
      const isOffscreen = rawX < rNpc || rawX > W - rNpc || rawZ < rNpc || rawZ > H - rNpc;

      ctx.save();
      ctx.translate(px, pz);
      ctx.beginPath(); 
      ctx.arc(0, 0, rNpc, 0, Math.PI * 2); 
      ctx.fillStyle   = 'rgba(37, 99, 235, 0.75)'; // Bleu franc et net
      ctx.fill(); 
      ctx.strokeStyle = isOffscreen ? 'rgba(234, 88, 12, 0.9)' : 'rgba(255, 255, 255, 0.9)';
      ctx.lineWidth   = Math.max(0.8, 0.6 * sc);
      ctx.stroke();
      ctx.restore();
    }
  });

  if (showAnimals) {
    for (const dogId of Object.keys(STUDIO_DOGS)) {
      const dogPos = cameraState.positions[dogId];
      if (!dogPos) continue;
      const rDog = Math.max(2.2 * sc, 8 * S);
      const rawX = tx(dogPos.x);
      const rawZ = tz(dogPos.z);
      const px = Math.max(rDog + 2, Math.min(W - rDog - 2, rawX));
      const pz = Math.max(rDog + 2, Math.min(H - rDog - 2, rawZ));
      const isOffscreen = rawX < rDog || rawX > W - rDog || rawZ < rDog || rawZ > H - rDog;

      ctx.save();
      ctx.translate(px, pz);
      ctx.rotate(-dogPos.yaw);
      ctx.fillStyle = dogId === 'ulotte' ? 'rgba(125, 68, 34, 0.9)' : 'rgba(255, 153, 0, 0.85)';
      ctx.strokeStyle = isOffscreen ? 'rgba(234, 88, 12, 0.9)' : 'rgba(255, 255, 255, 0.7)';
      ctx.lineWidth = Math.max(0.8, 1 * sc);
      ctx.beginPath();
      ctx.arc(0, 0, rDog, 0, Math.PI * 2);
      ctx.fill();
      ctx.stroke();
      // Petit museau pour indiquer la direction.
      ctx.fillStyle = 'white';
      ctx.beginPath();
      ctx.arc(0, rDog, rDog * 0.35, 0, Math.PI * 2);
      ctx.fill();
      ctx.restore();
    }

  // ── Oiseau Robin (Rouge-gorge) ──────────────────────────────────────────────
  const robinPos = cameraState.positions['robin'];
  if (robinPos) {
    const rBird = Math.max(1.8 * sc, 5.5 * S);
    const rawX = tx(robinPos.x);
    const rawZ = tz(robinPos.z);
    const px = Math.max(rBird + 2, Math.min(W - rBird - 2, rawX));
    const pz = Math.max(rBird + 2, Math.min(H - rBird - 2, rawZ));
    const isOffscreen = rawX < rBird || rawX > W - rBird || rawZ < rBird || rawZ > H - rBird;

    ctx.save();
    ctx.translate(px, pz);
    ctx.rotate(-robinPos.yaw);

    // Corps / ailes (brun chaud)
    ctx.fillStyle = '#b45309';
    ctx.strokeStyle = isOffscreen ? 'rgba(234, 88, 12, 0.9)' : 'rgba(255, 255, 255, 0.8)';
    ctx.lineWidth = Math.max(0.6, 0.7 * sc);
    ctx.beginPath();
    ctx.ellipse(0, 0, rBird * 1.25, rBird * 0.85, 0, 0, Math.PI * 2);
    ctx.fill();
    ctx.stroke();

    // Poitrail rouge-gorge caractéristique (orange/rouge vif)
    ctx.fillStyle = '#ea580c';
    ctx.beginPath();
    ctx.arc(0, rBird * 0.3, rBird * 0.65, 0, Math.PI * 2);
    ctx.fill();

    // Bec vers l'avant (+Y)
    ctx.fillStyle = '#f59e0b';
    ctx.beginPath();
    ctx.moveTo(-rBird * 0.28, rBird * 0.7);
    ctx.lineTo(0, rBird * 1.4);
    ctx.lineTo(rBird * 0.28, rBird * 0.7);
    ctx.closePath();
    ctx.fill();

    // Plumes de queue vers l'arrière (-Y)
    ctx.fillStyle = '#78350f';
    ctx.beginPath();
    ctx.moveTo(-rBird * 0.35, -rBird * 0.6);
    ctx.lineTo(0, -rBird * 1.45);
    ctx.lineTo(rBird * 0.35, -rBird * 0.6);
    ctx.closePath();
    ctx.fill();

    ctx.restore();
  }

  // ── Drone Black Hornet Nano ─────────────────────────────────────────────────
  const dronePos = cameraState.positions['drone'];
  if (dronePos) {
    const rDrone = Math.max(2.0 * sc, 7.0 * S);
    const rawX = tx(dronePos.x);
    const rawZ = tz(dronePos.z);
    const px = Math.max(rDrone + 2, Math.min(W - rDrone - 2, rawX));
    const pz = Math.max(rDrone + 2, Math.min(H - rDrone - 2, rawZ));
    const isOffscreen = rawX < rDrone || rawX > W - rDrone || rawZ < rDrone || rawZ > H - rDrone;

    ctx.save();
    ctx.translate(px, pz);
    ctx.rotate(-dronePos.yaw);

    // Fuselage du drone (noir furtif militaire)
    ctx.fillStyle = '#09090b';
    ctx.strokeStyle = isOffscreen ? 'rgba(234, 88, 12, 0.9)' : '#06b6d4';
    ctx.lineWidth = Math.max(0.8, 0.9 * sc);
    ctx.beginPath();
    ctx.ellipse(0, 0, rDrone * 0.65, rDrone * 1.35, 0, 0, Math.PI * 2);
    ctx.fill();
    ctx.stroke();

    // Pales du rotor principal (disque / halo cyan)
    ctx.strokeStyle = 'rgba(6, 182, 212, 0.65)';
    ctx.lineWidth = Math.max(0.6, 0.7 * sc);
    ctx.beginPath();
    ctx.arc(0, 0, rDrone * 1.2, 0, Math.PI * 2);
    ctx.stroke();

    // Rotor de queue
    ctx.strokeStyle = '#06b6d4';
    ctx.beginPath();
    ctx.moveTo(-rDrone * 0.45, -rDrone * 1.35);
    ctx.lineTo(rDrone * 0.45, -rDrone * 1.35);
    ctx.stroke();

    // Capteur optique / caméra avant (point LED cyan vif vers +Y)
    ctx.fillStyle = '#22d3ee';
    ctx.beginPath();
    ctx.arc(0, rDrone * 1.25, rDrone * 0.3, 0, Math.PI * 2);
    ctx.fill();

    ctx.restore();
  }

  // ── Robots autonomes ────────────────────────────────────────────────────
  for (const bot of ROBOT_CONFIGS) {
    const pos = cameraState.positions[bot.id];
    if (!pos) continue;

    const rBot = Math.max(2.2 * sc, 8.0 * S);
    const rawX = tx(pos.x);
    const rawZ = tz(pos.z);
    const px = Math.max(rBot + 2, Math.min(W - rBot - 2, rawX));
    const pz = Math.max(rBot + 2, Math.min(H - rBot - 2, rawZ));
    const isOffscreen = rawX < rBot || rawX > W - rBot || rawZ < rBot || rawZ > H - rBot;

    ctx.save();
    ctx.translate(px, pz);
    ctx.rotate(-pos.yaw);

    ctx.fillStyle = bot.color;
    ctx.strokeStyle = isOffscreen ? 'rgba(234, 88, 12, 0.9)' : bot.accent;
    ctx.lineWidth = Math.max(0.8, 1.0 * sc);

    if (bot.type === 'humanoid') {
      // Épaules et torse humanoïde
      ctx.beginPath();
      if (typeof ctx.roundRect === 'function') {
        ctx.roundRect(-rBot * 0.9, -rBot * 0.6, rBot * 1.8, rBot * 1.2, rBot * 0.3);
      } else {
        ctx.rect(-rBot * 0.9, -rBot * 0.6, rBot * 1.8, rBot * 1.2);
      }
      ctx.fill();
      ctx.stroke();

      // Visière / tête
      ctx.fillStyle = bot.accent;
      ctx.beginPath();
      ctx.arc(0, rBot * 0.5, rBot * 0.4, 0, Math.PI * 2);
      ctx.fill();
    } else if (bot.type === 'dog' || bot.type === 'rover') {
      // Châssis chien robot quadrupède
      ctx.beginPath();
      if (bot.type === 'rover') ctx.rect(-rBot * 0.65, -rBot, rBot * 1.3, rBot * 2);
      else ctx.ellipse(0, 0, rBot * 0.8, rBot * 1.1, 0, 0, Math.PI * 2);
      ctx.fill();
      ctx.stroke();

      // 4 pattes robotiques
      ctx.fillStyle = bot.accent;
      const legX = rBot * 0.75;
      const legZ = rBot * 0.75;
      const legR = rBot * 0.22;
      for (const [lx, lz] of [[-legX, legZ], [legX, legZ], [-legX, -legZ], [legX, -legZ]]) {
        ctx.beginPath();
        ctx.arc(lx, lz, legR, 0, Math.PI * 2);
        ctx.fill();
      }

      // Capteur LiDAR / Tête
      ctx.beginPath();
      ctx.arc(0, rBot * 0.95, rBot * 0.35, 0, Math.PI * 2);
      ctx.fill();
    } else {
      // Robot Jumper (corps compact + base motrice)
      ctx.beginPath();
      ctx.arc(0, 0, rBot * 0.9, 0, Math.PI * 2);
      ctx.fill();
      ctx.stroke();

      // Œil / dôme lumineux vers l'avant
      ctx.fillStyle = bot.accent;
      ctx.beginPath();
      ctx.arc(0, rBot * 0.55, rBot * 0.4, 0, Math.PI * 2);
      ctx.fill();
    }

    ctx.restore();
  }
}

  // ── Avion joueur ────────────────────────────────────────────────────────────
  if (cameraState.mode === 'plane') {
    drawPlaneIcon(
      ctx, cameraState.planeX, cameraState.planeZ, cameraState.planeYaw,
      sc, 'rgba(120,200,255,0.9)', 'rgba(255,255,255,0.9)',
      tx, tz,
    );
  }

  // ── Avion autopilote ────────────────────────────────────────────────────────
  if (cameraState.autopilotActive) {
    drawPlaneIcon(
      ctx, cameraState.autopilotX, cameraState.autopilotZ, cameraState.autopilotYaw,
      sc, 'rgba(100,255,150,0.9)', 'rgba(255,255,255,0.9)',
      tx, tz,
    );
  }

  // ── Character icon (position XZ publiée dans cameraState.positions) ──
  const characterPos = cameraState.positions[activeCharacterId];
  if (!layers.character || !characterPos) return;
  const w = { x: characterPos.x, z: characterPos.z, yaw: characterPos.yaw };

  // Bornage sur le bord : même logique que les PNJ, appliquée par décalage à tout le bloc character
  const characterRawX = tx(w.x);
  const characterRawZ = tz(w.z);
  const characterEdge = R * 2.3; // marge pour que la flèche d'orientation reste visible
  const characterClampX = Math.max(characterEdge, Math.min(W - characterEdge, characterRawX));
  const characterClampZ = Math.max(characterEdge, Math.min(H - characterEdge, characterRawZ));
  const characterOffscreen = characterClampX !== characterRawX || characterClampZ !== characterRawZ;
  ctx.save();
  ctx.translate(characterClampX - characterRawX, characterClampZ - characterRawZ);
  
  // 1. Arc FOV orienté vers l'avant (+Y local)
  ctx.save();
  ctx.translate(tx(w.x), tz(w.z));
  ctx.rotate(-w.yaw);

  // FOV arc — follows WALKER facing
  const V    = 50 * Math.PI / 180;
  const hFov = 2 * Math.atan(Math.tan(V / 2) * (window.innerWidth / window.innerHeight));
  const fovR = 100 * S;
  ctx.beginPath(); ctx.moveTo(0, 0);
  ctx.arc(0, 0, fovR, Math.PI / 2 - hFov / 2, Math.PI / 2 + hFov / 2);
  ctx.closePath();
  ctx.fillStyle   = 'rgba(211,47,47,0.18)'; ctx.fill();
  ctx.strokeStyle = 'rgba(211,47,47,0.45)'; ctx.lineWidth = Math.max(0.5, 0.4 * sc); ctx.stroke();
  ctx.restore();

  // 2. Simulation physique & rendu de la queue de cheval de Lara (Inertie, Allongement & Mouvement)
  const facingX = Math.sin(w.yaw);
  const facingZ = Math.cos(w.yaw);
  const attachX = w.x - facingX * (HEAD_RADIUS_WORLD * 0.75);
  const attachZ = w.z - facingZ * (HEAD_RADIUS_WORLD * 0.75);

  const now = performance.now();
  const dt = lastCharacterMotion.time ? Math.min(0.1, Math.max(0.005, (now - lastCharacterMotion.time) / 1000)) : 0.016;

  // Détection dynamique de la vitesse de translation (position réelle de la tête) et de rotation
  const dX = w.x - lastCharacterMotion.x;
  const dZ = w.z - lastCharacterMotion.z;
  const linSpeed = lastCharacterMotion.time ? (Math.hypot(dX, dZ) / dt) : 0;
  
  let dYaw = w.yaw - lastCharacterMotion.yaw;
  while (dYaw > Math.PI) dYaw -= Math.PI * 2;
  while (dYaw < -Math.PI) dYaw += Math.PI * 2;
  const angSpeed = lastCharacterMotion.time ? (Math.abs(dYaw) / dt) : 0;

  lastCharacterMotion.x = w.x;
  lastCharacterMotion.z = w.z;
  lastCharacterMotion.yaw = w.yaw;
  lastCharacterMotion.time = now;

  // Calcul du facteur de portance / déploiement (0 = repos le long du dos, 1 = pleine vitesse en vol horizontal)
  const isMoving = cameraState.isFollowing || cameraState.isMoving || linSpeed > 18 || angSpeed > 1.0;
  const targetLift = isMoving ? Math.min(1, Math.max(0.35, linSpeed / 130 + angSpeed * 0.22)) : 0;

  // Déploiement rapide lors de la marche/course, retombée souple et progressive à l'arrêt
  ponytailLift += (targetLift - ponytailLift) * (targetLift > ponytailLift ? Math.min(1, 10 * dt) : Math.min(1, 5 * dt));

  // Segments courts au repos (~3 cm au total = simple nœud/début de tresse le long du dos),
  // et s'allongeant progressivement avec la vitesse jusqu'à pleine longueur (~33 cm)
  const segLengths = [
    2.0 + 7.5 * ponytailLift,  // ~2 cm -> ~9.5 cm
    1.2 + 9.8 * ponytailLift,  // ~1.2 cm -> ~11 cm
    0.6 + 11.9 * ponytailLift, // ~0.6 cm -> ~12.5 cm
  ];

  if (!ponytailInitialized) {
    let curX = attachX;
    let curZ = attachZ;
    for (let i = 0; i < ponytailNodes.length; i++) {
      curX -= facingX * segLengths[i];
      curZ -= facingZ * segLengths[i];
      ponytailNodes[i].x = curX;
      ponytailNodes[i].z = curZ;
      ponytailNodes[i].vx = 0;
      ponytailNodes[i].vz = 0;
    }
    ponytailInitialized = true;
  } else {
    for (let i = 0; i < ponytailNodes.length; i++) {
      const prevX = (i === 0) ? attachX : ponytailNodes[i - 1].x;
      const prevZ = (i === 0) ? attachZ : ponytailNodes[i - 1].z;
      const restX = prevX - facingX * segLengths[i];
      const restZ = prevZ - facingZ * segLengths[i];

      const node = ponytailNodes[i];
      const spring = 0.35; // Raideur élastique
      const damping = 0.76; // Amortissement fluide

      node.vx = (node.vx + (restX - node.x) * spring) * damping;
      node.vz = (node.vz + (restZ - node.z) * spring) * damping;

      node.x += node.vx;
      node.z += node.vz;

      const dx = node.x - prevX;
      const dz = node.z - prevZ;
      const dist = Math.hypot(dx, dz) || 0.001;
      node.x = prevX + (dx / dist) * segLengths[i];
      node.z = prevZ + (dz / dist) * segLengths[i];
    }
  }

  // Tracé fluide de la queue de cheval (largeur affinée de moitié)
  const p0x = tx(attachX), p0z = tz(attachZ);
  const p1x = tx(ponytailNodes[0].x), p1z = tz(ponytailNodes[0].z);
  const p2x = tx(ponytailNodes[1].x), p2z = tz(ponytailNodes[1].z);
  const p3x = tx(ponytailNodes[2].x), p3z = tz(ponytailNodes[2].z);

  const wScale = 0.65 + 0.35 * ponytailLift;
  const w1 = Math.max(1.0 * sc, 3.5 * S) * wScale;
  const w2 = Math.max(0.75 * sc, 2.5 * S) * wScale;
  const w3 = Math.max(0.45 * sc, 1.5 * S) * wScale;

  ctx.save();
  ctx.lineCap = 'round';
  ctx.lineJoin = 'round';

  // Ombre extérieure foncée
  ctx.strokeStyle = '#180e07';
  ctx.lineWidth = w1 + 0.6 * sc;
  ctx.beginPath(); ctx.moveTo(p0x, p0z); ctx.lineTo(p1x, p1z); ctx.stroke();
  ctx.lineWidth = w2 + 0.6 * sc;
  ctx.beginPath(); ctx.moveTo(p1x, p1z); ctx.lineTo(p2x, p2z); ctx.stroke();
  ctx.lineWidth = w3 + 0.6 * sc;
  ctx.beginPath(); ctx.moveTo(p2x, p2z); ctx.lineTo(p3x, p3z); ctx.stroke();

  // Mèche brune principale (teinte Lara Croft)
  ctx.strokeStyle = '#4a2810';
  ctx.lineWidth = w1;
  ctx.beginPath(); ctx.moveTo(p0x, p0z); ctx.lineTo(p1x, p1z); ctx.stroke();
  ctx.lineWidth = w2;
  ctx.beginPath(); ctx.moveTo(p1x, p1z); ctx.lineTo(p2x, p2z); ctx.stroke();
  ctx.lineWidth = w3;
  ctx.beginPath(); ctx.moveTo(p2x, p2z); ctx.lineTo(p3x, p3z); ctx.stroke();

  // Reflet soyeux
  ctx.strokeStyle = 'rgba(146, 88, 48, 0.75)';
  ctx.lineWidth = Math.max(0.4, w2 * 0.35);
  ctx.beginPath(); ctx.moveTo(p0x, p0z); ctx.lineTo(p2x, p2z); ctx.stroke();
  ctx.restore();

  // 3. Tête du Character
  ctx.save();
  ctx.translate(tx(w.x), tz(w.z));
  ctx.rotate(-w.yaw);

  // Body icon (tête)
  ctx.fillStyle   = '#d32f2f'; // Red Theme Accent
  ctx.strokeStyle = characterOffscreen ? 'rgba(234, 88, 12, 0.95)' : 'rgba(255,255,255,0.9)';
  ctx.lineWidth   = Math.max(0.8, 0.8 * sc);
  
  // Cercle de la tête
  ctx.beginPath(); ctx.arc(0, 0, R, 0, Math.PI * 2); ctx.fill(); ctx.stroke();

  // Hors plan : le cône est rogné par le bord, on matérialise donc le sens par une flèche (+Y local = avant)
  if (characterOffscreen) {
    ctx.beginPath();
    ctx.moveTo(-R * 0.65, R * 1.15);
    ctx.lineTo(R * 0.65, R * 1.15);
    ctx.lineTo(0, R * 2.2);
    ctx.closePath();
    ctx.fill();
    ctx.stroke();
  }
  
  ctx.restore();

  // Fin du décalage de bornage
  ctx.restore();
}

// ── Composant HTML principal ──────────────────────────────────────────────────

export function Minimap({ embedded = false, showGroup = true }: MinimapProps = {}) {
  const isMobile = useIsMobile();
  const floatingCanvasRef = useRef<HTMLCanvasElement>(null);
  const expandedCanvasRef = useRef<HTMLCanvasElement>(null);
  const zoomContainerRef = useRef<HTMLDivElement>(null);
  const [expanded, setExpanded] = useState(false);
  const [isOpen, setIsOpen] = useState(true);
  const [showEquipment, setShowEquipment] = useState(true);
  const [showFurniture, setShowFurniture] = useState(true);

  // Contrôles de zoom et déplacement (Pan) pour la grande minimap
  const [zoom, setZoom] = useState(1);
  const [pan, setPan] = useState({ x: 0, y: 0 });
  const isPanningRef = useRef(false);
  const startPanRef = useRef({ x: 0, y: 0, panX: 0, panY: 0 });

  const smallW = isMobile ? SMALL_W_MOBILE : SMALL_W_DESKTOP;

  // Boucle de rendu pour la minimap compacte (flottante ou embedded)
  useEffect(() => {
    if (!isOpen || expanded) return;
    const canvas = floatingCanvasRef.current;
    if (!canvas) return;

    let currentSmallW = smallW;
    const resize = () => {
      currentSmallW = canvas.clientWidth;
      const dpr = Math.max(window.devicePixelRatio || 1, 2);
      canvas.width = Math.round(currentSmallW * dpr);
      canvas.height = canvas.width;
    };
    resize();
    const observer = new ResizeObserver(resize);
    observer.observe(canvas);

    let rafId: number;
    let lastDraw = 0;
    const loop = (now: number) => {
      rafId = requestAnimationFrame(loop);
      if (isAppIdle()) return;
      if (now - lastDraw < 50) return; // Limite à 20 FPS (au lieu de 60/120 FPS continus)
      lastDraw = now;
      drawMinimap(canvas, currentSmallW, showEquipment, showFurniture);
    };
    rafId = requestAnimationFrame(loop);

    return () => {
      cancelAnimationFrame(rafId);
      observer.disconnect();
    };
  }, [smallW, isOpen, expanded, showEquipment, showFurniture]);

  // Boucle de rendu pour la minimap agrandie (modal)
  useEffect(() => {
    if (!expanded) return;
    const canvas = expandedCanvasRef.current;
    if (!canvas) return;

    let currentExpW = 200;

    const resize = () => {
      const chromeH = 70;
      // Ratio carré pour la minimap agrandie
      const maxSide = Math.min(window.innerWidth * 0.88, window.innerHeight * 0.84 - chromeH, 620);
      const squareSide = Math.max(220, Math.round(maxSide));
      currentExpW = squareSide;

      const dpr = Math.max(window.devicePixelRatio || 1, 2);
      canvas.width = Math.round(squareSide * dpr);
      canvas.height = Math.round(squareSide * dpr);
      canvas.style.width = `${squareSide}px`;
      canvas.style.height = `${squareSide}px`;
    };

    resize();
    window.addEventListener('resize', resize);

    let rafId: number;
    let lastDraw = 0;
    const loop = (now: number) => {
      rafId = requestAnimationFrame(loop);
      if (isAppIdle()) return;
      if (now - lastDraw < 40) return; // Limite à 25 FPS quand agrandie
      lastDraw = now;
      drawMinimap(canvas, currentExpW, showEquipment, showFurniture);
    };
    rafId = requestAnimationFrame(loop);

    return () => {
      window.removeEventListener('resize', resize);
      cancelAnimationFrame(rafId);
    };
  }, [expanded, showEquipment, showFurniture]);

  // Zoom molette non-passif : empêche formellement le zoom global de la page du navigateur
  useEffect(() => {
    if (!expanded) return;
    const el = zoomContainerRef.current;
    if (!el) return;

    const onWheel = (e: WheelEvent) => {
      e.preventDefault();
      e.stopPropagation();

      const factor = e.deltaY < 0 ? 1.15 : 0.87;
      setZoom(prev => {
        const next = Math.min(5, Math.max(0.5, +(prev * factor).toFixed(2)));
        if (next === 1) setPan({ x: 0, y: 0 });
        return next;
      });
    };

    el.addEventListener('wheel', onWheel, { passive: false });
    return () => el.removeEventListener('wheel', onWheel);
  }, [expanded]);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const target = e.target as HTMLElement;
      if (target && (target.tagName === 'INPUT' || target.tagName === 'TEXTAREA' || target.isContentEditable)) {
        return;
      }
      if (e.key === 'Escape' && expanded) {
        setExpanded(false);
        setZoom(1);
        setPan({ x: 0, y: 0 });
      }
      if (e.key === '9' || e.code === 'Digit9' || e.code === 'Numpad9') {
        setIsOpen(c => !c);
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [expanded]);

  const handlePointerDown = (e: React.PointerEvent) => {
    if (zoom <= 1) return;
    isPanningRef.current = true;
    startPanRef.current = {
      x: e.clientX,
      y: e.clientY,
      panX: pan.x,
      panY: pan.y,
    };
    (e.target as HTMLElement).setPointerCapture(e.pointerId);
  };

  const handlePointerMove = (e: React.PointerEvent) => {
    if (!isPanningRef.current) return;
    const dx = e.clientX - startPanRef.current.x;
    const dy = e.clientY - startPanRef.current.y;
    setPan({
      x: startPanRef.current.panX + dx,
      y: startPanRef.current.panY + dy,
    });
  };

  const handlePointerUp = (e: React.PointerEvent) => {
    isPanningRef.current = false;
    try {
      (e.target as HTMLElement).releasePointerCapture(e.pointerId);
    } catch {}
  };

  const layerButtons = (compact = false) => (
    <div className="d-flex flex-wrap align-items-center gap-1">
      {([
        { label: 'Équipements', icon: 'bi-box-seam', visible: showEquipment, setVisible: setShowEquipment },
        { label: 'Mobilier', icon: 'bi-house-door', visible: showFurniture, setVisible: setShowFurniture },
      ]).map(({ label, icon, visible, setVisible }) => (
        <button
          key={label}
          type="button"
          className={`btn btn-sm py-0 px-1 d-flex align-items-center gap-1 ${visible ? 'btn-primary' : 'btn-outline-secondary text-dark'}`}
          aria-label={label}
          aria-pressed={visible}
          title={`${visible ? 'Cacher' : 'Afficher'} : ${label}`}
          onClick={(e) => {
            e.stopPropagation();
            setVisible(value => !value);
          }}
        >
          <i className={`bi ${icon}`} aria-hidden="true" />
          <span className={compact ? 'visually-hidden' : 'small'}>{label}</span>
        </button>
      ))}
    </div>
  );

  const minimapContent = (
    <div
      className="d-flex justify-content-center p-1 bg-transparent"
      style={{ cursor: 'pointer' }}
      onClick={() => {
        setExpanded(true);
        setZoom(1);
        setPan({ x: 0, y: 0 });
      }}
    >
      <div className="ratio ratio-1x1 w-100">
        <canvas
          ref={floatingCanvasRef}
          className="rounded-2 d-block bg-transparent"
          style={{ opacity: 0.95, transition: 'transform 0.15s ease' }}
        />
      </div>
    </div>
  );

  return (
    <>
      {/* ── EXPANDED MODAL VIEW (Grande Minimap Zoomable - rendu via Portal sur document.body) ── */}
      {expanded && typeof document !== 'undefined' && createPortal(
        <div
          className="position-fixed d-flex align-items-center justify-content-center"
          style={{
            top: 0,
            left: 0,
            right: 0,
            bottom: 0,
            width: '100vw',
            height: '100vh',
            background: 'transparent',
            zIndex: 99999,
            pointerEvents: 'auto',
          }}
          onClick={() => {
            setExpanded(false);
            setZoom(1);
            setPan({ x: 0, y: 0 });
          }}
        >
          <div 
            className="card glass-card shadow-lg overflow-hidden"
            onClick={(e) => e.stopPropagation()}
            style={{
              width: 'fit-content',
              maxWidth: '96vw',
              maxHeight: '94vh',
              pointerEvents: 'auto',
              background: 'rgba(255, 255, 255, 0.32)',
              backdropFilter: 'blur(5px)',
              WebkitBackdropFilter: 'blur(5px)',
              border: '1px solid rgba(255, 255, 255, 0.55)',
              boxShadow: '0 12px 40px rgba(0,0,0,0.25)',
              display: 'flex',
              flexDirection: 'column',
              position: 'relative',
              zIndex: 100000,
            }}
          >
            {/* Header style accordéon (comme Perf / Group) */}
            <div className="card-header border-0 border-bottom border-light-subtle bg-transparent px-2 py-1.5 d-flex flex-wrap justify-content-between align-items-center gap-2 flex-shrink-0">
              <div className="d-flex align-items-center gap-1.5">
                <span className="fw-bold text-dark text-uppercase small d-flex align-items-center gap-1">
                  <i className="bi bi-map-fill" aria-hidden="true" />
                  <span>Plan</span>
                </span>
                {zoom !== 1 && (
                  <span className="badge bg-primary bg-opacity-75 text-white fw-semibold" style={{ fontSize: '0.65rem', padding: '0.2em 0.4em' }}>
                    {Math.round(zoom * 100)}%
                  </span>
                )}
              </div>

              <div className="d-flex flex-wrap align-items-center gap-1">
                {layerButtons()}
                <div className="btn-group btn-group-sm" role="group">
                  <button
                    type="button"
                    className="btn btn-sm btn-outline-secondary py-0 px-1.5 fw-bold text-dark"
                    style={{ height: '22px', lineHeight: '20px', fontSize: '11px' }}
                    onClick={() => setZoom(z => {
                      const next = Math.max(0.5, +(z - 0.25).toFixed(2));
                      if (next === 1) setPan({ x: 0, y: 0 });
                      return next;
                    })}
                    disabled={zoom <= 0.5}
                    title="Dézoomer"
                  >
                    −
                  </button>
                  <button
                    type="button"
                    className="btn btn-sm btn-outline-secondary py-0 px-1.5 fw-bold text-dark"
                    style={{ height: '22px', lineHeight: '20px', fontSize: '11px' }}
                    onClick={() => setZoom(z => Math.min(5, +(z + 0.25).toFixed(2)))}
                    disabled={zoom >= 5}
                    title="Zoomer"
                  >
                    +
                  </button>
                </div>
                {(zoom !== 1 || pan.x !== 0 || pan.y !== 0) && (
                  <button
                    type="button"
                    className="btn btn-sm btn-outline-danger py-0 px-1.5 fw-semibold"
                    style={{ height: '22px', lineHeight: '20px', fontSize: '10px' }}
                    onClick={() => { setZoom(1); setPan({ x: 0, y: 0 }); }}
                    title="Réinitialiser zoom 100%"
                  >
                    ↺ 100%
                  </button>
                )}
                <button 
                  type="button" 
                  className="btn-close ms-1" 
                  style={{ fontSize: '0.65rem' }}
                  aria-label="Close" 
                  onClick={() => {
                    setExpanded(false);
                    setZoom(1);
                    setPan({ x: 0, y: 0 });
                  }}
                />
              </div>
            </div>

            {/* Conteneur de zoom et pan compact et transparent */}
            <div 
              ref={zoomContainerRef}
              className="position-relative d-flex align-items-center justify-content-center overflow-hidden user-select-none p-1"
              style={{
                cursor: zoom > 1 ? (isPanningRef.current ? 'grabbing' : 'grab') : 'default',
                touchAction: 'none',
                maxWidth: 'calc(100% - 0.5rem)',
                maxHeight: 'calc(94vh - 70px)',
              }}
              onPointerDown={handlePointerDown}
              onPointerMove={handlePointerMove}
              onPointerUp={handlePointerUp}
              onDoubleClick={() => { setZoom(1); setPan({ x: 0, y: 0 }); }}
            >
              <canvas 
                ref={expandedCanvasRef} 
                className="rounded-2" 
                style={{
                  display: 'block',
                  background: 'transparent',
                  transform: `translate(${pan.x}px, ${pan.y}px) scale(${zoom})`,
                  transformOrigin: 'center center',
                  transition: isPanningRef.current ? 'none' : 'transform 0.1s ease-out',
                }} 
              />
            </div>

            {/* Footer compact avec bordure discrète */}
            <div className="card-footer border-0 border-top border-light-subtle bg-transparent text-center px-2 py-1 text-muted user-select-none text-wrap flex-shrink-0" style={{ fontSize: '10px', maxWidth: '100%' }}>
              <i className="bi bi-lightbulb me-1" aria-hidden="true" />Molette pour zoomer · Glisser pour déplacer · Double-clic pour réinitialiser · Échap pour fermer
            </div>
          </div>
        </div>,
        document.body
      )}

      {/* ── MINIMAP CARD HARMONISÉE (Panel Header comme Perf, clic pour agrandir) ── */}
      <div
        className={`${embedded ? 'w-100' : 'position-fixed'} ${!embedded ? 'shadow-sm' : ''}`}
        style={embedded ? undefined : {
          bottom: isMobile ? 'calc(3.75rem + env(safe-area-inset-bottom) + 0.75rem)' : 20,
          left: isMobile ? 12 : undefined,
          right: isMobile ? undefined : 20,
          width: smallW + 8,
          zIndex: 90,
          pointerEvents: 'auto',
        }}
      >
        {!embedded && isMobile && (
          <div style={{ marginBottom: 6 }}>
            <DevToolsGroups Group={Group} compact />
          </div>
        )}
        {showGroup ? (
          <Group
            icon="bi-map-fill"
            title="Plan"
            defaultOpen
            headerPadding="py-1.5 px-2"
            extra={layerButtons(true)}
            onToggle={(open) => setIsOpen(open)}
          >
            {minimapContent}
          </Group>
        ) : (
          <>
            <div className="d-flex justify-content-end p-0.5 mb-0.5">{layerButtons(true)}</div>
            {minimapContent}
          </>
        )}
      </div>
    </>
  );
}
