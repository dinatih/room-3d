import { useLayoutEffect, useRef } from 'react';
import { useFrame, useThree } from '@react-three/fiber';
import * as THREE from 'three';
import { MAGAZINE_CUT_HEIGHT } from '../photo/clipGeometryY';
import { easeInOutCubic } from '../camera/cameraIntroTransition';
import { WALL_H } from '../wallData';
import { useSceneStore } from '../store/useSceneStore';
import { applyMagazineRenderCut } from './magazineRenderCut';

const CUT_ANIM_DURATION_SEC = 0.9;

interface CutAnimation {
  startY: number;
  targetY: number;
  elapsed: number;
}

export function MagazineCutController({ active, assetsLoaded }: { active: boolean; assetsLoaded: boolean }) {
  const { scene, gl, invalidate } = useThree();
  const wallStructure = useSceneStore(state => state.layers.wallStructure);
  const structure = useSceneStore(state => state.layers.structure);
  const doors = useSceneStore(state => state.layers.doors);
  const floorCoverings = useSceneStore(state => state.layers.floorCoverings);
  const mirrorSurfaces = useSceneStore(state => state.layers.mirrorSurfaces);
  const equipment = useSceneStore(state => state.layers.equipment);
  const pillarsOnly = useSceneStore(state => state.layers.pillarsOnly);
  const neighbors = useSceneStore(state => state.layers.neighbors);
  const wireframe = useSceneStore(state => state.layers.wireframe);
  const wireframeWallStructure = useSceneStore(state => state.layers.wireframeWallStructure);
  const wireframeStructure = useSceneStore(state => state.layers.wireframeStructure);
  const wireframeDoors = useSceneStore(state => state.layers.wireframeDoors);

  const planeRef = useRef<THREE.Plane | null>(null);
  const plane = planeRef.current ??= new THREE.Plane(new THREE.Vector3(0, -1, 0), WALL_H);
  const cut = useRef<ReturnType<typeof applyMagazineRenderCut> | null>(null);
  const animation = useRef<CutAnimation | null>(null);
  const previousActive = useRef<boolean | null>(null);
  const suspendedForPhoto = useRef(false);

  const clearCut = () => {
    cut.current?.restore();
    cut.current = null;
  };

  const applyCut = (settled: boolean) => {
    clearCut();
    cut.current = applyMagazineRenderCut(scene, gl, plane, settled);
    return cut.current.fullHeight;
  };

  const settleCut = (enabled: boolean) => {
    animation.current = null;
    if (enabled) {
      plane.constant = MAGAZINE_CUT_HEIGHT;
      applyCut(true);
    } else {
      plane.constant = cut.current?.fullHeight ?? WALL_H;
      clearCut();
    }
  };

  useLayoutEffect(() => {
    const preparePhoto = (cutWalls: boolean) => {
      suspendedForPhoto.current = true;
      animation.current = null;
      // The photo renderer prepares and restores the original meshes itself.
      if (cutWalls) {
        plane.constant = MAGAZINE_CUT_HEIGHT;
        applyCut(false);
      } else {
        clearCut();
      }
    };
    const state = useSceneStore.getState();
    if (state.isPhotoModeOpen) preparePhoto(Boolean(state.layers.cutWalls));
    const unsubscribe = useSceneStore.subscribe((next, prev) => {
      if (next.isPhotoModeOpen && !prev.isPhotoModeOpen) preparePhoto(Boolean(next.layers.cutWalls));
    });
    return () => {
      unsubscribe();
      clearCut();
      animation.current = null;
      previousActive.current = null;
      suspendedForPhoto.current = false;
    };
  }, [scene, gl]);

  useLayoutEffect(() => {
    const wasActive = previousActive.current;
    previousActive.current = active;
    if (suspendedForPhoto.current) return;

    if (wasActive === null) {
      settleCut(active);
    } else if (wasActive !== active) {
      const wasFullyOpen = !wasActive && animation.current === null;
      const fullHeight = applyCut(false);
      if (wasFullyOpen) plane.constant = fullHeight;
      animation.current = { startY: plane.constant, targetY: active ? MAGAZINE_CUT_HEIGHT : fullHeight, elapsed: 0 };
    } else if (animation.current) {
      const fullHeight = applyCut(false);
      if (!active) animation.current.targetY = fullHeight;
    } else if (active) {
      applyCut(true);
    }
    invalidate();
  }, [scene, gl, active, assetsLoaded, wallStructure, structure, doors, floorCoverings, mirrorSurfaces, equipment,
    pillarsOnly, neighbors, wireframe, wireframeWallStructure, wireframeStructure, wireframeDoors]);

  useFrame((_, rawDelta) => {
    if (suspendedForPhoto.current) {
      if (useSceneStore.getState().isPhotoModeOpen) return;
      suspendedForPhoto.current = false;
      // Resume once the photo modal has restored the scene and R3F renders again.
      settleCut(active);
    }
    const anim = animation.current;
    if (!anim) return;

    anim.elapsed += Math.min(rawDelta, 0.08);
    const t = Math.min(1, anim.elapsed / CUT_ANIM_DURATION_SEC);
    plane.constant = THREE.MathUtils.lerp(anim.startY, anim.targetY, easeInOutCubic(t));
    gl.shadowMap.needsUpdate = true;
    if (t === 1) settleCut(active);
    invalidate();
  });

  return null;
}
