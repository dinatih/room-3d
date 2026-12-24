/**
 * UtakerFrame.tsx — Cadre lit IKEA Utåker (GLB) + matelas et housses procéduraux.
 * upper=false → cadre bas GLB, matelas Vestmarka
 * upper=true → cadre haut GLB, matelas Anneland + surmatelas Nasfjallet
 * Coordonnées locales : centré XZ (longueur sur Z, tête en -Z, pied en +Z), Y=0 = sol.
 */
import { useLayoutEffect, useMemo, useRef } from 'react';
import { useGLTFClone } from '@features/scene/useGLTFClone';
import { removeGlbLines, mergeGlbByMaterial, glbLocalBBox } from '@features/scene/glbUtils';
import * as THREE from 'three';
import type { SceneModelProps } from '@shared/types';

import { Anneland70481722, Vestmarka90470195 } from './staticGlbCatalog';
import { redFabricMat } from '@features/scene/utils/redFabricMaterial';
import { BED_FRAME_LENGTH, BED_FRAME_WIDTH } from '../furniturePositions';
import { Blaskata50569513, BOLSTER_RADIUS } from './Blaskata50569513';
import { UTAKER_FOOT_FORWARD, UTAKER_FOOT_HALF_SPACING, UTAKER_FOOT_TARGETS, utakerHasTopper, utakerMattressTop, utakerSeatAnchors, utakerSleepSurfaceName, utakerTransitionSlots, type UtakerSide } from './utakerBedRig';

const BAS_GLB   = 'items/utaker00360484/Utaker00360484-1.glb';
const HAUT_GLB  = 'items/utaker00360484/Utaker00360484-2.glb';
const DUVET_GLB = 'models/bed-duvet.glb';

function RealisticBolsters({ topY, side, isDouble }: { topY: number; side: UtakerSide; isDouble: boolean }) {
  const jitter = useMemo(() => ([
    { dx: (Math.random() * 2 - 1) * 1.5, dz: (Math.random() * 2 - 1) * 1.5, rotY: (Math.random() * 2 - 1) * 0.07 },
    { dx: (Math.random() * 2 - 1) * 1.5, dz: (Math.random() * 2 - 1) * 1.5, rotY: (Math.random() * 2 - 1) * 0.07 },
  ]), []);

  const outerSide = side === 'west' ? -1 : 1;
  if (isDouble) {
    const cornerX = outerSide * (BED_FRAME_WIDTH / 2 - BOLSTER_RADIUS);
    const cornerZ = BED_FRAME_LENGTH / 2 - BOLSTER_RADIUS;

    return (
      <group position={[0, topY + 5, 0]}>
        {[-1, 1].map(end => (
          <group key={end} position={[cornerX, 0, end * cornerZ]} scale={[outerSide, 1, -end]}>
            <Blaskata50569513 bent />
          </group>
        ))}
      </group>
    );
  }

  return (
    <group position={[outerSide * 26, topY + 5, 0]}>
      <group position={[jitter[0].dx, 0, -50 + jitter[0].dz]} rotation={[0, Math.PI / 2 + jitter[0].rotY, 0]}>
        <Blaskata50569513 />
      </group>
      <group position={[jitter[1].dx, 0, 50 + jitter[1].dz]} rotation={[0, Math.PI / 2 + jitter[1].rotY, 0]}>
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
    <group position={[0, topY, 25]} rotation={[0, -Math.PI / 2, 0]} scale={[100, 100 * (drop / 20), 100]}>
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
    mergeGlbByMaterial(scene);
  }, [scene]);
  return <primitive object={scene} />;
}

interface UtakerFrameProps extends SceneModelProps {
  side: UtakerSide;
  doubleWall?: UtakerSide;
}

export function UtakerFrame({ side, doubleWall, onSize }: UtakerFrameProps) {
  const groupRef = useRef<THREE.Group>(null!);
  const isUpper = side === 'west';
  const glbPath  = isUpper ? HAUT_GLB : BAS_GLB;
  const hasTopper = utakerHasTopper(side, Boolean(doubleWall));

  useLayoutEffect(() => {
    onSize?.(glbLocalBBox(groupRef.current).getSize(new THREE.Vector3()));
  }, [doubleWall, hasTopper, isUpper, onSize]);

  const topY = utakerMattressTop(side, hasTopper);
  const drop = isUpper
    ? (hasTopper ? 20 : 16)
    : (hasTopper ? 17 : 14);
  const sleepSurface = utakerSleepSurfaceName(side);
  const sleepX = !doubleWall || doubleWall === side ? (isUpper ? -BED_FRAME_WIDTH / 6 : BED_FRAME_WIDTH / 6) : 0;

  return (
    <group ref={groupRef}>
      <Cadre glbPath={glbPath} />
      <group position={[0, 11, 0]}>
        {isUpper ? <Anneland70481722 /> : <Vestmarka90470195 />}
      </group>
      <RealisticDuvet topY={topY} drop={drop} />
      <RealisticBolsters topY={topY} side={side} isDouble={Boolean(doubleWall)} />
      <bone name={`Utaker-${side}-b__ROOT__`}>
        <bone name={sleepSurface} position={[sleepX, topY, hasTopper ? -22 : 22]} rotation-y={hasTopper ? Math.PI : 0}>
          <bone name={`${sleepSurface}Standing`} position={[-80.58, -topY, -35]} />
        </bone>
        {utakerSeatAnchors(side, doubleWall).map(({ seatAnchor, slotId, offset, approachOffset, rotY, seatY }) => (
          <bone key={slotId} name={`${seatAnchor}:b__subroot__`} position={offset} rotation-y={rotY}>
            <bone name={`${seatAnchor}:Standing`} position={[0, 0, Math.abs(approachOffset[0] - offset[0])]} />
            <bone name={seatAnchor} position={[0, seatY, 0]}>
              {UTAKER_FOOT_TARGETS.map((target, index) => (
                <bone key={target} name={`${seatAnchor}:${target}`}
                  position={[index === 0 ? UTAKER_FOOT_HALF_SPACING : -UTAKER_FOOT_HALF_SPACING, -seatY, UTAKER_FOOT_FORWARD]} />
              ))}
            </bone>
          </bone>
        ))}
        {utakerTransitionSlots(side, doubleWall).map(({ index, subrootName, slotName, position }) => (
          <bone key={index} name={subrootName} position={position}>
            <bone name={slotName} />
          </bone>
        ))}
      </bone>
    </group>
  );
}

