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
import { SmartObjectSlotBones } from './SmartObjectSlotBones';

const GLB_PATH = 'items/smorkull60503437/Smorkull60503437_actionable.glb';
const ACTION_KEYS = [
  'smorkull-seat-height',
  'smorkull-backrest-tilt',
  'smorkull-tilt-lock',
  'smorkull-armrest-height',
] as const;

// Hauteur d'assise alignée sur les rebords latéraux du coussin au repos (centre ~50,7 cm, côtés ~51,8 cm, roulettes à Y=0).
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

function getRequiredNode(scene: THREE.Object3D, name: string): THREE.Object3D {
  const node = scene.getObjectByName(name);
  if (!node) throw new Error(`Smorkull: missing articulated node ${name}`);
  return node;
}

export function Smorkull({ actionState = {}, onSize, isPreview = false }: Partial<Omit<SceneItemProps, 'item'>>) {
  const { scene } = useGLTFClone(GLB_PATH);
  const sceneValues = useFurnitureToggles([...ACTION_KEYS]);
  const values = isPreview ? actionState : sceneValues;
  const { invalidate } = useThree();
  const rigRef = useRef<SmorkullRig | null>(null);
  const stateRef = useRef({
    seatLift: 0,
    tiltDeg: 0,
    armLift: 0,
    leverSlide: 0,
    leverLift: 0,
  });

  const targetSeatCm = Number(values['smorkull-seat-height'] ?? REST_SEAT_CM);
  const targetSeatLift = SEAT_LIFT_BY_CM[targetSeatCm] ?? THREE.MathUtils.clamp((targetSeatCm - REST_SEAT_CM) / 100, -0.060, 0.055);
  const targetTiltDeg = THREE.MathUtils.clamp(Number(values['smorkull-backrest-tilt'] ?? 93) - 93, 0, 12);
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
    scene.userData.hoverAction = { label: 'Chaise Smörkull', actions: getObjectActionIds('smorkull-chair') };
    rig.size.copy(box.getSize(new THREE.Vector3()));
    rigRef.current = rig;
    onSize?.(rig.size.clone());
    return () => { rigRef.current = null; };
  }, [scene, onSize]);

  useFrame((_, dt) => {
    const rig = rigRef.current;
    if (!rig || (isPreview && actionState.previewPaused)) return;
    const step = 1 - Math.exp(-Math.min(dt, 0.05) * 10);
    const cur = stateRef.current;

    const seatMoving = Math.abs(targetSeatLift - cur.seatLift) > 0.0008;
    const tiltMoving = Math.abs(targetTiltDeg - cur.tiltDeg) > 0.05;
    const targetLeverLift = seatMoving ? LEVER_LIFT_RAD : 0;
    const targetLeverSlide = tiltUnlocked || tiltMoving ? LEVER_PULL_OUT_M : 0;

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

    move('seatLift', targetSeatLift, 0.0002);
    move('tiltDeg', targetTiltDeg, 0.02);
    move('armLift', targetArmLift, 0.0002);
    move('leverLift', targetLeverLift, 0.002);
    move('leverSlide', targetLeverSlide, 0.0002);

    if (!changed) return;

    rig.seatLift.position.y = cur.seatLift;
    const seatTiltRad = -THREE.MathUtils.degToRad(cur.tiltDeg * SYNCHRO_RATIO);
    const backExtraRad = -THREE.MathUtils.degToRad(cur.tiltDeg * (1 - SYNCHRO_RATIO));
    rig.synchroPivot.rotation.x = seatTiltRad;
    rig.backPivot.rotation.x = backExtraRad;
    rig.armLeftLift.position.y = cur.armLift;
    rig.armRightLift.position.y = cur.armLift;
    rig.leverSlide.position.x = cur.leverSlide;
    rig.leverLift.rotation.z = cur.leverLift;
    invalidate();
  });

  return (
    <>
      <primitive object={scene} />
      <SmartObjectSlotBones objectId="chair-office" />
    </>
  );
}
