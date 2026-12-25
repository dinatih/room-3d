import { useEffect, useLayoutEffect, useRef } from 'react';
import { useFrame, useThree } from '@react-three/fiber';
import * as THREE from 'three';
import { isMagazineCutObject, MAGAZINE_CUT_HEIGHT } from '../photo/clipGeometryY';
import { easeInOutCubic } from '../camera/cameraIntroTransition';
import { WALL_H } from '../wallData';
import { cameraState } from '../cameraState';
import { useSceneStore } from '../store/useSceneStore';

const CUT_ANIM_DURATION_SEC = 0.9;

interface ClippedMeshEntry {
  mesh: THREE.Mesh;
  originalMaterial: THREE.Material | THREE.Material[];
  clones: THREE.Material[];
}

function cloneClippedMaterial(material: THREE.Material, plane: THREE.Plane): THREE.Material {
  const clone = material.clone();
  clone.clippingPlanes = [plane];
  clone.clipShadows = true;
  clone.side = THREE.DoubleSide;
  clone.needsUpdate = true;
  return clone;
}

/**
 * Anime en douceur la coupe horizontale Magazine (1,35 m) sur les murs, piliers,
 * portes, placards, plafonds et voisins via un plan de découpe GPU (sans reconstruction
 * de géométrie), aussi bien sur le toggle manuel (Alt+S / Calques) que dans les démos.
 */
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

  const planeRef = useRef<THREE.Plane | null>(null);
  if (!planeRef.current) planeRef.current = new THREE.Plane(new THREE.Vector3(0, -1, 0), active ? MAGAZINE_CUT_HEIGHT : WALL_H);
  const entriesRef = useRef<ClippedMeshEntry[]>([]);
  const fullHeightRef = useRef(WALL_H);
  const currentYRef = useRef(active ? MAGAZINE_CUT_HEIGHT : WALL_H);
  const animRef = useRef<{ active: boolean; startY: number; targetY: number; elapsed: number }>({
    active: false,
    startY: active ? MAGAZINE_CUT_HEIGHT : WALL_H,
    targetY: active ? MAGAZINE_CUT_HEIGHT : WALL_H,
    elapsed: CUT_ANIM_DURATION_SEC,
  });
  const initializedRef = useRef(false);
  const prevLocalClippingRef = useRef<boolean | null>(null);
  const appliedRef = useRef(false);

  const clearClipping = () => {
    for (const entry of entriesRef.current) {
      entry.mesh.material = entry.originalMaterial;
      entry.clones.forEach(clone => clone.dispose());
    }
    entriesRef.current = [];
    if (appliedRef.current) {
      appliedRef.current = false;
      if (prevLocalClippingRef.current !== null) {
        gl.localClippingEnabled = prevLocalClippingRef.current;
        prevLocalClippingRef.current = null;
      }
      gl.shadowMap.needsUpdate = true;
    }
  };

  const applyClipping = () => {
    clearClipping();
    const plane = planeRef.current!;
    scene.updateMatrixWorld(true);
    const box = new THREE.Box3();
    let maxY = WALL_H;
    const entries: ClippedMeshEntry[] = [];

    scene.traverse(obj => {
      if (!obj.visible || !(obj as THREE.Mesh).isMesh) return;
      if (!isMagazineCutObject(obj)) return;
      const mesh = obj as THREE.Mesh;
      box.setFromObject(mesh);
      if (box.max.y <= MAGAZINE_CUT_HEIGHT + 0.5) return;
      if (box.max.y > maxY) maxY = box.max.y;

      const originalMaterial = mesh.material;
      if (Array.isArray(originalMaterial)) {
        const clones = originalMaterial.map(mat => cloneClippedMaterial(mat, plane));
        mesh.material = clones;
        entries.push({ mesh, originalMaterial, clones });
      } else if (originalMaterial) {
        const clone = cloneClippedMaterial(originalMaterial, plane);
        mesh.material = clone;
        entries.push({ mesh, originalMaterial, clones: [clone] });
      }
    });

    entriesRef.current = entries;
    fullHeightRef.current = maxY;
    if (prevLocalClippingRef.current === null) {
      prevLocalClippingRef.current = gl.localClippingEnabled;
    }
    gl.localClippingEnabled = true;
    appliedRef.current = true;
  };

  // Réapplique le plan si les calques ou les assets changent pendant que la coupe ou sa transition est active.
  useLayoutEffect(() => {
    if (!appliedRef.current && !active) return;
    if (active || animRef.current.active) {
      applyClipping();
      planeRef.current!.constant = currentYRef.current;
      gl.shadowMap.needsUpdate = true;
      cameraState.invalidate?.();
    }
  }, [assetsLoaded, wallStructure, structure, doors, floorCoverings, mirrorSurfaces, equipment, pillarsOnly, neighbors]);

  // Démarre (ou inverse en douceur) la transition dès que `active` change.
  useLayoutEffect(() => {
    const plane = planeRef.current!;
    if (!initializedRef.current) {
      initializedRef.current = true;
      if (active) {
        applyClipping();
        currentYRef.current = MAGAZINE_CUT_HEIGHT;
        plane.constant = MAGAZINE_CUT_HEIGHT;
        gl.shadowMap.needsUpdate = true;
      } else {
        currentYRef.current = fullHeightRef.current;
        plane.constant = fullHeightRef.current;
      }
      return;
    }

    if (active) {
      const wasApplied = appliedRef.current;
      applyClipping();
      if (!wasApplied) currentYRef.current = fullHeightRef.current;
      plane.constant = currentYRef.current;
      animRef.current = {
        active: true,
        startY: currentYRef.current,
        targetY: MAGAZINE_CUT_HEIGHT,
        elapsed: 0,
      };
    } else if (appliedRef.current) {
      animRef.current = {
        active: true,
        startY: currentYRef.current,
        targetY: fullHeightRef.current,
        elapsed: 0,
      };
    }
    invalidate();
  }, [active]);

  useEffect(() => () => {
    clearClipping();
  }, []);

  useFrame((_, rawDelta) => {
    const anim = animRef.current;
    if (!anim.active) return;

    anim.elapsed += Math.min(rawDelta, 0.08);
    const t = Math.min(1, anim.elapsed / CUT_ANIM_DURATION_SEC);
    const eased = easeInOutCubic(t);
    const nextY = THREE.MathUtils.lerp(anim.startY, anim.targetY, eased);
    currentYRef.current = nextY;
    planeRef.current!.constant = nextY;
    gl.shadowMap.needsUpdate = true;

    if (t >= 1) {
      anim.active = false;
      if (anim.targetY >= fullHeightRef.current) {
        clearClipping();
      }
    }
    invalidate();
  });

  return null;
}
