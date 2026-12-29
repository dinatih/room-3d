/**
 * Smorkull.tsx — SMÖRKULL chaise de bureau av accoudoirs (605.034.37), version actionnable.
 * Dimensions réelles : 65×102–113,5×66 cm (assise 45–56 cm, dossier 93°/99°/105° synchro 3:1, accoudoirs +0–6 cm).
 * Le GLB actionnable est en mètres → scale ×100 pour la scène (1 unité = 1 cm).
 * Coordonnées locales : centré X/Z, Y=0 = sol.
 */
import { useLayoutEffect, useRef } from 'react';
import { useFrame, useThree } from '@react-three/fiber';
import * as THREE from 'three';
import type { SceneItemProps } from '@shared/types';
import { useGLTFClone } from '../useGLTFClone';
import { glbLocalBBox } from '../glbUtils';
import { useFurnitureToggles } from '../utils/useFurnitureToggles';
import { getObjectActionIds } from '../objectActions';
import { resolveTargetBoneName } from '../retargeting/boneResolver';
import { Sims4RigBones } from './Sims4RigBones';
import { sitChairRigBones } from './apartmentRigs';
import { CHAIR_SEAT_HEIGHT } from '../furniturePositions';

const GLB_PATH = 'items/smorkull60503437/Smorkull60503437_actionable.glb';
const ACTION_KEYS = [
  'smorkull-seat-height',
  'smorkull-backrest-tilt',
  'smorkull-tilt-lock',
  'smorkull-armrest-height',
] as const;

// Hauteur d'assise alignée sur les rebords latéraux du coussin au repos (centre ~50,7 cm, côtés ~51,8 cm, roulettes à Y=0).
export const SMORKULL_MIN_SEAT_HEIGHT = 45;
export const SMORKULL_MAX_SEAT_HEIGHT = 56;
export const SMORKULL_SEAT_HEIGHT = 52;
const REST_SEAT_CM = 51;

// Largeur mesurée de l'assise (~52 cm), profondeur complète de la chaise (66 cm).
export const SMORKULL_FOOTPRINT = [
  { x: -25.894, z: -33 }, { x: 25.848, z: -33 },
  { x: 25.848, z: 33 }, { x: -25.894, z: 33 },
];

// Courses mécaniques réelles IKEA SMÖRKULL (en mètres dans le repère interne du GLB avant scale ×100)
const SEAT_LIFT_BY_CM: Record<number, number> = { 45: -0.060, 51: 0, 56: 0.055 };
const LEVER_LIFT_RAD = -THREE.MathUtils.degToRad(8.5); // négatif autour de +Z (Y-up) => lève la poignée côté -X
const LEVER_PULL_OUT_M = -0.025;                       // tire la manivelle vers la droite de l'utilisateur (-X)
const SYNCHRO_RATIO = 1 / 3;                           // inclinaison synchronisée 3:1 (assise 0/2/4°, dossier +0/+4/+8°)
const MAX_SYNCHRO_SEAT_DEG = 4;                        // plafonne l'assise à 4° pour éviter de soulever l'avant sous les cuisses

// Repère géométrique mesuré du dossier au repos dans le GLB (mètres, +Z avant, -Z arrière, +Y haut)
const BACKREST_PIVOT_Z_M = -0.042;
const BACKREST_PIVOT_Y_M = 0.408;
const REST_BACK_SURFACE_DEG = 14.5; // pente mesurée de la face avant du dossier depuis Backrest_Tilt_Pivot
const BACK_THICKNESS_M = 0.085;     // déport axe colonne -> surface dorsale externe (~8,5 cm)
const MAX_AUTO_RECLINE_DEG = 38;    // plage étendue en mode suivi automatique du dos (comparateur Sims 4)

interface SmorkullRig {
  seatLift: THREE.Object3D;
  synchroPivot: THREE.Object3D;
  backPivot: THREE.Object3D;
  armLeftLift: THREE.Object3D;
  armRightLift: THREE.Object3D;
  leverSlide: THREE.Object3D;
  leverLift: THREE.Object3D;
  size: THREE.Vector3;
}

interface SitterBones {
  pelvis: THREE.Object3D;
  spine1: THREE.Object3D | null;
  spine2: THREE.Object3D | null;
}

export interface SmorkullProps extends Partial<Omit<SceneItemProps, 'item'>> {
  /** Force la hauteur d'assise en cm (bornée à [45, 56] cm). */
  seatHeightOverride?: number;
  /** Incline automatiquement le dossier pour suivre le dos du personnage assis dans la scène. */
  autoFitSitter?: boolean;
}

function getRequiredNode(scene: THREE.Object3D, name: string): THREE.Object3D {
  const node = scene.getObjectByName(name);
  if (!node) throw new Error(`Smorkull: missing articulated node ${name}`);
  return node;
}

function seatCmToLiftM(cm: number): number {
  if (cm in SEAT_LIFT_BY_CM) return SEAT_LIFT_BY_CM[cm];
  if (cm <= REST_SEAT_CM) return THREE.MathUtils.lerp(-0.060, 0, (cm - SMORKULL_MIN_SEAT_HEIGHT) / (REST_SEAT_CM - SMORKULL_MIN_SEAT_HEIGHT));
  return THREE.MathUtils.lerp(0, 0.055, (cm - REST_SEAT_CM) / (SMORKULL_MAX_SEAT_HEIGHT - REST_SEAT_CM));
}

function findSitterRigs(root: THREE.Object3D, chairNode: THREE.Object3D): SitterBones[] {
  const rigs: SitterBones[] = [];
  const seen = new Set<THREE.Object3D>();
  root.traverse(obj => {
    if (obj === chairNode) return;
    const isPelvis = obj.name === 'b__Pelvis__' || obj.name === 'Hips' || obj.name === 'mixamorigHips';
    if (!isPelvis || seen.has(obj)) return;
    // Ignorer tout os appartenant à la chaise elle-même
    let p: THREE.Object3D | null = obj;
    while (p) {
      if (p === chairNode) return;
      p = p.parent;
    }
    const rigRoot = obj.parent?.name === 'b__ROOT_bind__' ? obj.parent : obj;
    const s1Name = resolveTargetBoneName(rigRoot, 'Spine1');
    const s2Name = resolveTargetBoneName(rigRoot, 'Spine2');
    const spine1 = rigRoot.getObjectByName('b__Spine1__') ?? (s1Name ? rigRoot.getObjectByName(s1Name) : null) ?? null;
    const spine2 = rigRoot.getObjectByName('b__Spine2__') ?? (s2Name ? rigRoot.getObjectByName(s2Name) : null) ?? null;
    if (!spine1 && !spine2) return;
    seen.add(obj);
    rigs.push({ pelvis: obj, spine1, spine2 });
  });
  return rigs;
}

const _pelvisW = new THREE.Vector3();
const _spineW = new THREE.Vector3();

function computeAutoFit(
  chairLocalRoot: THREE.Object3D,
  rigs: SitterBones[],
  seatLiftM: number,
): number | null {
  chairLocalRoot.updateMatrixWorld(false);
  const pivotY = BACKREST_PIVOT_Y_M + seatLiftM;
  const pivotZ = BACKREST_PIVOT_Z_M;
  let best: SitterBones | null = null;
  let bestDistSq = Infinity;
  let bestPelvisZ = 0;
  let bestPelvisY = 0;

  for (const rig of rigs) {
    if (!rig.pelvis.parent) continue;
    rig.pelvis.getWorldPosition(_pelvisW);
    chairLocalRoot.worldToLocal(_pelvisW);
    // Fenêtre fixe indépendante de seatLiftM pour éviter toute oscillation quand l'assise descend
    if (_pelvisW.y < 0.25 || _pelvisW.y > 0.82) continue;
    const distSq = _pelvisW.x * _pelvisW.x + _pelvisW.z * _pelvisW.z;
    if (distSq > 0.34 * 0.34) continue;
    if (distSq < bestDistSq) {
      bestDistSq = distSq;
      best = rig;
      bestPelvisZ = _pelvisW.z;
      bestPelvisY = _pelvisW.y;
    }
  }
  if (!best) return null;

  let needed = 0;
  for (const bone of [best.spine1, best.spine2]) {
    if (!bone) continue;
    bone.getWorldPosition(_spineW);
    chairLocalRoot.worldToLocal(_spineW);
    const dyTorso = _spineW.y - bestPelvisY;
    const dzTorso = _spineW.z - bestPelvisZ;
    const len = Math.hypot(dyTorso, dzTorso);
    if (len < 1e-3) continue;
    // Normale arrière au torse dans le plan sagittal (Z, Y) : pointe vers -Z quand le dos est droit/incliné
    const backZ = _spineW.z - (dyTorso / len) * BACK_THICKNESS_M;
    const backY = _spineW.y + (dzTorso / len) * BACK_THICKNESS_M;
    const dy = backY - pivotY;
    if (dy <= 0.05) continue;
    const dzBack = -(backZ - pivotZ); // positif vers l'arrière (-Z)
    const angleDeg = THREE.MathUtils.radToDeg(Math.atan2(dzBack, dy));
    needed = Math.max(needed, angleDeg - REST_BACK_SURFACE_DEG);
  }
  return THREE.MathUtils.clamp(needed, 0, MAX_AUTO_RECLINE_DEG);
}

export function Smorkull({
  actionState = {},
  onSize,
  isPreview = false,
  seatHeightOverride,
  autoFitSitter = false,
}: SmorkullProps) {
  const { scene } = useGLTFClone(GLB_PATH);
  const sceneValues = useFurnitureToggles([...ACTION_KEYS]);
  const values = isPreview ? actionState : sceneValues;
  const { invalidate, scene: threeScene } = useThree();
  const rigRef = useRef<SmorkullRig | null>(null);
  const sitterRigsRef = useRef<SitterBones[]>([]);
  const lastScanRef = useRef(0);
  const stateRef = useRef({
    seatLift: 0,
    tiltDeg: 0,
    armLift: 0,
    leverSlide: 0,
    leverLift: 0,
  });

  const targetSeatCm = THREE.MathUtils.clamp(
    seatHeightOverride ?? Number(values['smorkull-seat-height'] ?? REST_SEAT_CM),
    SMORKULL_MIN_SEAT_HEIGHT,
    SMORKULL_MAX_SEAT_HEIGHT,
  );
  const targetSeatLift = seatCmToLiftM(targetSeatCm);
  const manualTiltDeg = THREE.MathUtils.clamp(Number(values['smorkull-backrest-tilt'] ?? 93) - 93, 0, 12);
  const targetArmLift = THREE.MathUtils.clamp(Number(values['smorkull-armrest-height'] ?? 0) / 100, 0, 0.060);
  const tiltUnlocked = Boolean(values['smorkull-tilt-lock']);

  useLayoutEffect(() => {
    scene.scale.set(1, 1, 1);
    scene.position.set(0, 0, 0);
    scene.traverse(child => {
      if ((child as THREE.Mesh).isMesh) {
        child.castShadow = child.receiveShadow = true;
      }
    });
    const rig: SmorkullRig = {
      seatLift: getRequiredNode(scene, 'Seat_Height_Lift'),
      synchroPivot: getRequiredNode(scene, 'Synchro_Seat_Pivot'),
      backPivot: getRequiredNode(scene, 'Backrest_Tilt_Pivot'),
      armLeftLift: getRequiredNode(scene, 'Armrest_Left_Lift'),
      armRightLift: getRequiredNode(scene, 'Armrest_Right_Lift'),
      leverSlide: getRequiredNode(scene, 'Lever_Slide_Pivot'),
      leverLift: getRequiredNode(scene, 'Lever_Lift_Pivot'),
      size: new THREE.Vector3(),
    };
    scene.scale.setScalar(100);
    const box = glbLocalBBox(scene);
    scene.position.set(-(box.min.x + box.max.x) / 2, -box.min.y, -(box.min.z + box.max.z) / 2);
    scene.userData.skipMerge = scene.userData.sceneItemRoot = true;
    scene.userData.pieMenu = { label: 'Chaise Smörkull', actions: getObjectActionIds('smorkull-chair') };
    // Appliquer immédiatement la hauteur forcée dès la 1re image (ex. comparateur Sims 4)
    if (seatHeightOverride !== undefined) {
      rig.seatLift.position.y = targetSeatLift;
      stateRef.current.seatLift = targetSeatLift;
    }
    rig.size.copy(box.getSize(new THREE.Vector3()));
    rigRef.current = rig;
    onSize?.(rig.size.clone());
    return () => { rigRef.current = null; };
  }, [scene, onSize, seatHeightOverride, targetSeatLift]);

  useFrame((state, dt) => {
    const rig = rigRef.current;
    if (!rig || (isPreview && actionState.previewPaused)) return;
    const step = 1 - Math.exp(-Math.min(dt, 0.05) * (autoFitSitter ? 18 : 10));
    const cur = stateRef.current;

    let targetTiltDeg = manualTiltDeg;
    let effectiveSeatLift = targetSeatLift;
    if (autoFitSitter) {
      const now = state.clock.elapsedTime;
      if (sitterRigsRef.current.length === 0 || now - lastScanRef.current > 0.5) {
        sitterRigsRef.current = findSitterRigs(threeScene, scene);
        lastScanRef.current = now;
      }
      const autoRecline = computeAutoFit(scene, sitterRigsRef.current, cur.seatLift);
      if (autoRecline !== null) {
        targetTiltDeg = Math.max(manualTiltDeg, autoRecline);
        // Aligne l'assise sur CHAIR_SEAT_HEIGHT (45 cm) quand un personnage est assis dans le Studio
        if (seatHeightOverride === undefined) {
          effectiveSeatLift = seatCmToLiftM(SMORKULL_MIN_SEAT_HEIGHT);
        }
      }
    }

    const seatMoving = Math.abs(effectiveSeatLift - cur.seatLift) > 0.0008;
    const tiltMoving = Math.abs(targetTiltDeg - cur.tiltDeg) > 0.05;
    const targetLeverLift = seatMoving ? LEVER_LIFT_RAD : 0;
    const targetLeverSlide = tiltUnlocked || tiltMoving || (autoFitSitter && targetTiltDeg > manualTiltDeg + 0.5) ? LEVER_PULL_OUT_M : 0;

    let changed = false;
    const move = (key: keyof typeof cur, target: number, eps: number) => {
      const diff = target - cur[key];
      if (Math.abs(diff) <= eps) {
        if (cur[key] !== target) { cur[key] = target; changed = true; }
      } else {
        cur[key] += diff * step;
        changed = true;
      }
    };

    move('seatLift', effectiveSeatLift, 0.0002);
    move('tiltDeg', targetTiltDeg, 0.02);
    move('armLift', targetArmLift, 0.0002);
    move('leverLift', targetLeverLift, 0.002);
    move('leverSlide', targetLeverSlide, 0.0002);

    if (!changed) return;

    rig.seatLift.position.y = cur.seatLift;
    const seatTiltDeg = Math.min(cur.tiltDeg * SYNCHRO_RATIO, MAX_SYNCHRO_SEAT_DEG);
    const backExtraDeg = cur.tiltDeg - seatTiltDeg;
    rig.synchroPivot.rotation.x = -THREE.MathUtils.degToRad(seatTiltDeg);
    rig.backPivot.rotation.x = -THREE.MathUtils.degToRad(backExtraDeg);
    rig.armLeftLift.position.y = cur.armLift;
    rig.armRightLift.position.y = cur.armLift;
    rig.leverSlide.position.x = cur.leverSlide;
    rig.leverLift.rotation.z = cur.leverLift;
    invalidate();
  });

  return (
    <>
      <primitive object={scene} />
      <Sims4RigBones objectId="chair-office" bones={sitChairRigBones(CHAIR_SEAT_HEIGHT)} />
    </>
  );
}
