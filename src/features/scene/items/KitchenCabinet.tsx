import { useDoorOpen } from './useDoorOpen';
import { getObjectActionIds } from '../objectActions';
/**
 * KitchenCabinet.tsx — Meuble bas cuisine METOD + porte RINGHULT + poignée KALLROR.
 * Coordonnées locales : centré X/Z, Y=0 = sol.
 *
 * Porte animée (pivot charnière gauche) : store en scène, état local en preview.
 *
 * scene.rotation.y = π → face avant à -Z local (cabFrontZ < 0).
 * Charnière -X local, openAngle = -π/2 → porte tourne vers +Z (vers la pièce). ✓
 */
import { useLayoutEffect, useRef } from 'react';
import { useFrame, useThree } from '@react-three/fiber';
import { useGLTFClone, preloadSceneGLTF } from '@features/scene/useGLTFClone';
import * as THREE from 'three';
import { removeGlbLines, glbLocalBBox, mergeGlbByMaterial } from '@features/scene/glbUtils';
import type { SceneItemProps } from '@shared/types';
import { Kejserlig90511501 } from './Kejserlig90511501';

export const KITCHEN_CABINET_HINGE = 'KitchenCabinetHinge';
export const KITCHEN_CUP_SHELF = 'KitchenCupShelf';
export const KITCHEN_CUP = 'KitchenCup';
export const KITCHEN_CABINET_OPEN_ANGLE = Math.PI / 2;

const GLB        = 'items/metod39537986/Metod39537986.glb';
const DOOR_GLB   = 'items/ringhult60327137/Ringhult60327137.glb';
const HANDLE_GLB = 'items/kallror50357002/Kallror50357002.glb';

export function KitchenCabinet({ actionState = {}, onSize, isPreview = false }: Partial<Omit<SceneItemProps, 'item'>>) {
  const { scene }         = useGLTFClone(GLB);
  const { scene: door }   = useGLTFClone(DOOR_GLB);
  const { scene: handle } = useGLTFClone(HANDLE_GLB);
  const pivotRef = useRef<THREE.Group>(null!);
  const shelfRef = useRef<THREE.Group>(null);
  const open = useDoorOpen('cabinet', isPreview, actionState);
  const { invalidate } = useThree();

  useLayoutEffect(() => {
    // ── Corps du meuble ──────────────────────────────────────────────────────
    scene.scale.set(1, 1, 1);
    removeGlbLines(scene);
    scene.scale.setScalar(100);
    if (!scene.userData.merged) scene.rotation.y = Math.PI;
    mergeGlbByMaterial(scene);
    const box = glbLocalBBox(scene);
    scene.position.set(
      -(box.min.x + box.max.x) / 2,
      -box.min.y,
      -(box.min.z + box.max.z) / 2,
    );
    onSize?.(box.getSize(new THREE.Vector3()));

    const cabHalfW  = (box.max.x - box.min.x) / 2;
    const cabFrontZ = -(box.max.z - box.min.z) / 2;

    // ── Porte RINGHULT 40×80 ─────────────────────────────────────────────────
    removeGlbLines(door);
    door.scale.setScalar(100);
    if (!door.userData.merged) door.rotation.y = Math.PI;
    mergeGlbByMaterial(door);
    const dBox = glbLocalBBox(door);
    const doorOrigX = -(dBox.min.x + dBox.max.x) / 2;
    const doorOrigY = -dBox.min.y;
    const doorOrigZ = cabFrontZ - (dBox.min.z + dBox.max.z) / 2;

    // ── Poignée KALLROR 213 mm ───────────────────────────────────────────────
    removeGlbLines(handle);
    handle.scale.setScalar(100);
    if (!handle.userData.merged) handle.rotation.set(0, -Math.PI / 2, Math.PI / 2);
    mergeGlbByMaterial(handle);
    const hBox = glbLocalBBox(handle);
    const doorFrontZ  = cabFrontZ - (dBox.max.z - dBox.min.z) / 2;
    const handleOrigX =  (box.max.x - box.min.x) / 2 - hBox.max.x - 2;
    const handleOrigY =  box.max.y - box.min.y - hBox.max.y - 2;
    const handleOrigZ =  doorFrontZ - (hBox.min.z + hBox.max.z) / 2 - 1;

    // ── Pivot charnière gauche (hingeX = -cabHalfW) ──────────────────────────
    const hingeX = -cabHalfW;
    const pivot  = pivotRef.current;
    pivot.position.set(hingeX, 0, cabFrontZ);
    // Fit a shelf between the side panels, in the front half of the cabinet.
    const shelf = shelfRef.current;
    if (shelf) {
      const sideThickness = 1.8;
      shelf.position.set(0, 55, cabFrontZ / 2);
      shelf.getObjectByName('KitchenCupShelfBoard')!.scale.set(2 * (cabHalfW - sideThickness), sideThickness, -cabFrontZ);
    }

    door.position.set(doorOrigX - hingeX,   doorOrigY,   doorOrigZ - cabFrontZ);
    handle.position.set(handleOrigX - hingeX, handleOrigY, handleOrigZ - cabFrontZ);

    const ha = { label: 'Meuble sous évier', actions: getObjectActionIds('cabinet-wood') };
    scene.userData.hoverAction  = ha;
    door.userData.hoverAction   = ha;
    handle.userData.hoverAction = ha;
    pivot.userData.hoverAction  = ha;
  }, [scene, door, handle, onSize]);

  useFrame((_, delta) => {
    const pivot = pivotRef.current;
    if (!pivot) return;
    const targetAngle = open ? KITCHEN_CABINET_OPEN_ANGLE : 0;
    if (pivot.rotation.y === targetAngle) return;
    const diff = targetAngle - pivot.rotation.y;
    if (Math.abs(diff) < 0.001) {
      pivot.rotation.y = targetAngle;
      invalidate();
      return;
    }
    pivot.rotation.y += diff * Math.min(delta * 8, 1);
    invalidate();
  });

  return (
    <>
      <primitive object={scene} />
      <group ref={pivotRef} name={isPreview ? undefined : KITCHEN_CABINET_HINGE}>
        <primitive object={door} />
        <primitive object={handle} />
      </group>
      {!isPreview && (
        <group ref={shelfRef} name={KITCHEN_CUP_SHELF}>
          <mesh name="KitchenCupShelfBoard" position-y={-0.9} receiveShadow>
            <boxGeometry args={[1, 1, 1]} />
            <meshStandardMaterial color="#eeeae1" />
          </mesh>
          <group name={KITCHEN_CUP}><Kejserlig90511501 /></group>
        </group>
      )}
    </>
  );
}

preloadSceneGLTF(GLB);
preloadSceneGLTF(DOOR_GLB);
preloadSceneGLTF(HANDLE_GLB);
