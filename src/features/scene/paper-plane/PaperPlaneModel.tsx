/**
 * PaperPlaneModel.tsx — Rendu 3D du planeur léger paper-glb.glb (2,7 Ko)
 * normalisé à 40 cm de long, texture papier mate procédurale, arêtes pliées,
 * et traînée d'air légère derrière les bouts d'ailes.
 */
import { useEffect, useMemo, useRef } from 'react';
import { useFrame } from '@react-three/fiber';
import * as THREE from 'three';
import { useGLTFClone } from '../useGLTFClone';
import { PLANE_LENGTH_CM } from './gliderPhysics';
import { PAPER_COLORS, type PaperColorKey } from './types';

export const PAPER_PLANE_GLB_PATH = '/items/aircraft/paper-glb.glb';
const TRAIL_SAMPLES = 22;

function createPaperTexture(): THREE.CanvasTexture | null {
  if (typeof document === 'undefined') return null;
  const size = 256;
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d');
  if (!ctx) return null;

  ctx.fillStyle = '#ffffff';
  ctx.fillRect(0, 0, size, size);

  // Grain subtil de fibres papier
  for (let i = 0; i < 1600; i++) {
    const x = Math.random() * size;
    const y = Math.random() * size;
    const w = 1 + Math.random() * 6;
    const shade = 236 + Math.floor(Math.random() * 19);
    ctx.fillStyle = `rgb(${shade},${shade},${shade})`;
    ctx.fillRect(x, y, w, 1);
  }
  // Légères lignes de pliage / quadrillage discret
  ctx.strokeStyle = 'rgba(130, 155, 195, 0.14)';
  ctx.lineWidth = 1;
  for (let y = 16; y < size; y += 24) {
    ctx.beginPath();
    ctx.moveTo(0, y);
    ctx.lineTo(size, y);
    ctx.stroke();
  }

  const texture = new THREE.CanvasTexture(canvas);
  texture.wrapS = THREE.RepeatWrapping;
  texture.wrapT = THREE.RepeatWrapping;
  texture.colorSpace = THREE.SRGBColorSpace;
  return texture;
}

interface WingTrailProps {
  planeRef: React.RefObject<THREE.Group>;
  active: boolean;
  color: string;
}

function WingTrail({ planeRef, active, color }: WingTrailProps) {
  const leftLine = useRef<THREE.Line>(null!);
  const rightLine = useRef<THREE.Line>(null!);

  const leftGeo = useMemo(() => {
    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.BufferAttribute(new Float32Array(TRAIL_SAMPLES * 3), 3));
    return geo;
  }, []);
  const rightGeo = useMemo(() => {
    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.BufferAttribute(new Float32Array(TRAIL_SAMPLES * 3), 3));
    return geo;
  }, []);
  const mat = useMemo(
    () => new THREE.LineBasicMaterial({ color, transparent: true, opacity: 0.48, depthWrite: false }),
    [color],
  );

  useEffect(() => () => {
    leftGeo.dispose();
    rightGeo.dispose();
    mat.dispose();
  }, [leftGeo, rightGeo, mat]);

  const leftObj = useMemo(() => new THREE.Line(leftGeo, mat), [leftGeo, mat]);
  const rightObj = useMemo(() => new THREE.Line(rightGeo, mat), [rightGeo, mat]);

  const tipL = useMemo(() => new THREE.Vector3(-8.8, 3.6, 18.5), []);
  const tipR = useMemo(() => new THREE.Vector3(8.8, 3.6, 18.5), []);
  const worldL = useMemo(() => new THREE.Vector3(), []);
  const worldR = useMemo(() => new THREE.Vector3(), []);
  const initialized = useRef(false);

  useEffect(() => {
    if (!active) initialized.current = false;
  }, [active]);

  useFrame(() => {
    const plane = planeRef.current;
    if (!plane || !active) {
      leftObj.visible = false;
      rightObj.visible = false;
      return;
    }
    leftObj.visible = true;
    rightObj.visible = true;

    plane.updateWorldMatrix(true, false);
    worldL.copy(tipL).applyMatrix4(plane.matrixWorld);
    worldR.copy(tipR).applyMatrix4(plane.matrixWorld);

    const lAttr = leftGeo.getAttribute('position') as THREE.BufferAttribute;
    const rAttr = rightGeo.getAttribute('position') as THREE.BufferAttribute;
    const lArr = lAttr.array as Float32Array;
    const rArr = rAttr.array as Float32Array;

    if (!initialized.current) {
      for (let i = 0; i < TRAIL_SAMPLES; i++) {
        lArr[i * 3] = worldL.x;
        lArr[i * 3 + 1] = worldL.y;
        lArr[i * 3 + 2] = worldL.z;
        rArr[i * 3] = worldR.x;
        rArr[i * 3 + 1] = worldR.y;
        rArr[i * 3 + 2] = worldR.z;
      }
      initialized.current = true;
    } else {
      lArr.copyWithin(3, 0, (TRAIL_SAMPLES - 1) * 3);
      rArr.copyWithin(3, 0, (TRAIL_SAMPLES - 1) * 3);
      lArr[0] = worldL.x;
      lArr[1] = worldL.y;
      lArr[2] = worldL.z;
      rArr[0] = worldR.x;
      rArr[1] = worldR.y;
      rArr[2] = worldR.z;
    }
    lAttr.needsUpdate = true;
    rAttr.needsUpdate = true;
    leftGeo.computeBoundingSphere();
    rightGeo.computeBoundingSphere();
  });

  return (
    <>
      <primitive ref={leftLine} object={leftObj} frustumCulled={false} />
      <primitive ref={rightLine} object={rightObj} frustumCulled={false} />
    </>
  );
}

interface PaperPlaneModelProps {
  planeRef: React.RefObject<THREE.Group>;
  colorKey: PaperColorKey;
  crashed: boolean;
  trailActive: boolean;
}

export function PaperPlaneModel({ planeRef, colorKey, crashed, trailActive }: PaperPlaneModelProps) {
  const { scene } = useGLTFClone(PAPER_PLANE_GLB_PATH);
  const paperTex = useMemo(() => createPaperTexture(), []);
  const colorDef = PAPER_COLORS.find(c => c.key === colorKey) ?? PAPER_COLORS[0];

  const material = useMemo(
    () =>
      new THREE.MeshStandardMaterial({
        color: colorDef.hex,
        map: paperTex ?? undefined,
        roughness: 0.88,
        metalness: 0.02,
        side: THREE.DoubleSide,
      }),
    [colorDef.hex, paperTex],
  );

  const edgeMaterial = useMemo(
    () => new THREE.LineBasicMaterial({ color: colorDef.edgeHex, transparent: true, opacity: 0.65 }),
    [colorDef.edgeHex],
  );

  const { scale, offset } = useMemo(() => {
    scene.scale.set(1, 1, 1);
    scene.updateMatrixWorld(true);
    const box = new THREE.Box3().setFromObject(scene, true);
    if (box.isEmpty()) throw new Error('Modèle paper-glb.glb vide');
    const size = box.getSize(new THREE.Vector3());
    const extent = Math.max(size.x, size.y, size.z);
    if (extent <= 0) throw new Error('Dimensions paper-glb.glb invalides');
    const normScale = PLANE_LENGTH_CM / extent;
    const center = box.getCenter(new THREE.Vector3()).multiplyScalar(-normScale);
    return { scale: normScale, offset: center };
  }, [scene]);

  useEffect(() => {
    const createdEdges: THREE.LineSegments[] = [];
    scene.traverse(obj => {
      if ((obj as THREE.Mesh).isMesh) {
        const mesh = obj as THREE.Mesh;
        mesh.material = material;
        mesh.castShadow = true;
        mesh.receiveShadow = true;
        const edgesGeo = new THREE.EdgesGeometry(mesh.geometry, 18);
        const lines = new THREE.LineSegments(edgesGeo, edgeMaterial);
        mesh.add(lines);
        createdEdges.push(lines);
      }
    });
    return () => {
      createdEdges.forEach(line => {
        line.parent?.remove(line);
        line.geometry.dispose();
      });
    };
  }, [scene, material, edgeMaterial]);

  useEffect(() => () => {
    material.dispose();
    edgeMaterial.dispose();
    paperTex?.dispose();
  }, [material, edgeMaterial, paperTex]);

  const innerRef = useRef<THREE.Group>(null!);

  useFrame(({ clock }) => {
    const g = innerRef.current;
    if (!g) return;
    if (crashed) {
      // Effet léger de papier froissé / cabossé à l'impact
      g.scale.set(0.86, 1.28, 0.72);
      g.rotation.z = 0.25 * Math.sin(clock.getElapsedTime() * 14) * 0.1 + 0.18;
    } else {
      g.scale.set(1, 1, 1);
      g.rotation.z = 0;
    }
  });

  return (
    <>
      <group ref={planeRef}>
        <group ref={innerRef}>
          <group position={offset.toArray()} scale={scale}>
            <primitive object={scene} />
          </group>
          <object3D name="paper-plane-cockpit" position={[0, 4.5, -12]} />
        </group>
      </group>
      <WingTrail planeRef={planeRef} active={trailActive} color={colorDef.edgeHex} />
    </>
  );
}
