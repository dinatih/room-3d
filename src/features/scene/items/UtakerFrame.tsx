/**
 * UtakerFrame.tsx — Cadre lit IKEA Utåker (GLB) + matelas et housses procéduraux.
 * upper=false → cadre bas GLB, matelas Vestmarka
 * upper=true → cadre haut GLB, matelas Anneland + surmatelas Nasfjallet
 * Coordonnées locales : centré XZ (longueur sur X), Y=0 = sol.
 */
import { useLayoutEffect, useMemo, useRef } from 'react';
import { useGLTFClone, preloadSceneGLTF } from '@features/scene/useGLTFClone';
import { removeGlbLines, mergeGlbByMaterial, glbLocalBBox } from '@features/scene/glbUtils';
import * as THREE from 'three';
import type { SceneModelProps } from '@shared/types';

import { Anneland70481722 } from './Anneland70481722';
import { Vestmarka90470195 } from './Vestmarka90470195';
import { redFabricMat } from '@features/scene/utils/redFabricMaterial';
import { SeatSlotBones } from './SeatSlotBones';
import { BED_FRAME_LENGTH, BED_FRAME_WIDTH } from '../furniturePositions';
import { HUMAN_BODY_RADIUS } from '../doorObstacles';

const BAS_GLB   = 'items/utaker00360484/Utaker00360484-1.glb';
const HAUT_GLB  = 'items/utaker00360484/Utaker00360484-2.glb';
const DUVET_GLB = 'models/bed-duvet.glb';

import { Blaskata50569513 } from './Blaskata50569513';

function RealisticBolsters({ topY, zOffset = -26 }: { topY: number; zOffset?: number }) {
  const jitter = useMemo(() => ([
    { dx: (Math.random() * 2 - 1) * 1.5, dz: (Math.random() * 2 - 1) * 1.5, rotY: (Math.random() * 2 - 1) * 0.07 },
    { dx: (Math.random() * 2 - 1) * 1.5, dz: (Math.random() * 2 - 1) * 1.5, rotY: (Math.random() * 2 - 1) * 0.07 },
  ]), []);

  return (
    <group position={[0, topY + 5, zOffset]}>
      <group position={[-50 + jitter[0].dx, 0, jitter[0].dz]} rotation={[0, jitter[0].rotY, 0]}>
        <Blaskata50569513 />
      </group>
      <group position={[50 + jitter[1].dx, 0, jitter[1].dz]} rotation={[0, jitter[1].rotY, 0]}>
        <Blaskata50569513 />
      </group>
    </group>
  );
}

function RealisticDuvet({ topY, drop }: { topY: number; drop: number }) {
  const { scene } = useGLTFClone(DUVET_GLB);
  useLayoutEffect(() => {
    scene.scale.set(1, 1, 1);
    scene.position.set(0, 0, 0);
    scene.rotation.set(0, 0, 0);
    scene.traverse(obj => {
      const mesh = obj as THREE.Mesh;
      if (!mesh.isMesh) return;
      mesh.material = redFabricMat;
      mesh.castShadow = true;
      mesh.receiveShadow = true;
    });
  }, [scene]);

  return (
    <group position={[25, topY, 0]} scale={[100, 100 * (drop / 20), 100]}>
      <primitive object={scene} />
    </group>
  );
}

function Cadre({ glbPath }: { glbPath: string }) {
  const { scene } = useGLTFClone(glbPath);
  useLayoutEffect(() => {
    scene.scale.set(1, 1, 1);
    scene.rotation.set(0, 0, 0);
    removeGlbLines(scene);
    scene.scale.setScalar(100);
    scene.rotation.y = Math.PI / 2;
    mergeGlbByMaterial(scene);
  }, [scene]);
  return <primitive object={scene} />;
}

interface UtakerFrameProps extends SceneModelProps {
  upper?: boolean;
  hasTopper?: boolean;
  sleepSurface?: string;
}

export function UtakerFrame({ upper: isUpper = false, onSize, hasTopper: explicitTopper, sleepSurface }: UtakerFrameProps) {
  const groupRef = useRef<THREE.Group>(null!);
  const glbPath  = isUpper ? HAUT_GLB : BAS_GLB;

  // Par défaut : lit haut (Ouest) a le surmatelas, lit bas (Est) ne l'a pas.
  // En mode double, explicitTopper permet d'inverser (surmatelas sur l'Est pour égaliser 22cm vs 24cm).
  const hasTopper = explicitTopper !== undefined ? explicitTopper : isUpper;

  useLayoutEffect(() => {
    onSize?.(glbLocalBBox(groupRef.current).getSize(new THREE.Vector3()));
  }, [hasTopper, isUpper, onSize]);

  // Matelas base :
  // - Lit Ouest (isUpper) : ÅNNELAND 24cm, pos Y = 11 -> sommet matelas = 11 + 24 = 35cm
  //   - Avec surmatelas (4cm) : sommet = 39cm
  //   - Sans surmatelas : sommet = 35cm
  // - Lit Est (!isUpper) : VESTMARKA 18cm, pos Y = 11 -> sommet matelas = 11 + 18 = 29cm
  //   - Avec surmatelas (4cm) : sommet = 33cm (22cm de literie au dessus du sommier 11cm)
  //   - Sans surmatelas : sommet = 29cm
  const topY = isUpper
    ? (hasTopper ? 39 : 35)
    : (hasTopper ? 33 : 29);

  const drop = isUpper
    ? (hasTopper ? 20 : 16)
    : (hasTopper ? 17 : 14);

  const bedBones = useMemo(() => {
    if (!sleepSurface) return null;
    const root = new THREE.Bone();
    root.name = `${sleepSurface}Root`;
    const slot = new THREE.Bone();
    slot.name = sleepSurface;
    const standing = new THREE.Bone();
    standing.name = `${sleepSurface}Standing`;
    standing.position.set(-80.58, 0, -35);
    root.add(slot);
    slot.add(standing);
    return { root, slot, standing };
  }, [sleepSurface]);

  useLayoutEffect(() => {
    if (!bedBones) return;
    bedBones.root.position.set(hasTopper ? 22 : -22, 0, 0);
    bedBones.slot.position.set(0, topY, 0);
    bedBones.slot.rotation.set(0, hasTopper ? Math.PI / 2 : -Math.PI / 2, 0);
    bedBones.standing.position.y = -topY;
  }, [bedBones, hasTopper, topY]);

  return (
    <group ref={groupRef}>
      <Cadre glbPath={glbPath} />
      <group position={[0, 11, 0]} rotation-y={Math.PI / 2}>
        {isUpper ? <Anneland70481722 /> : <Vestmarka90470195 />}
      </group>
      <RealisticDuvet topY={topY} drop={drop} />
      <RealisticBolsters topY={topY} zOffset={isUpper ? -26 : 26} />
      {bedBones && <primitive object={bedBones.root} />}
      {sleepSurface && (['north', 'middle', 'south'] as const).map((side, index) => (
        <group
          key={side}
          position={[(1 - index) * BED_FRAME_LENGTH / 3, 0, (hasTopper ? 1 : -1) * (BED_FRAME_WIDTH - HUMAN_BODY_RADIUS) / 2]}
          rotation-y={hasTopper ? 0 : Math.PI}
        >
          <SeatSlotBones name={`${sleepSurface}-seat-${side}`} seatY={topY} approachZ={40} />
        </group>
      ))}
    </group>
  );
}

preloadSceneGLTF(BAS_GLB);
preloadSceneGLTF(HAUT_GLB);
preloadSceneGLTF(DUVET_GLB);
