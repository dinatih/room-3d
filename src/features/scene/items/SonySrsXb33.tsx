/**
 * SonySrsXb33.tsx — Enceinte Sony SRS-XB33 rouge Fusion (items/sony-srs-xb33/sony-srs-xb33.glb).
 * Dimensions officielles : 24.6 × 10.6 × 9.7 cm, base à Y = 0, façade orientée vers +Z.
 * Anime en temps réel les anneaux LED RVB, les halos woofer, le stroboscope central et la membrane.
 */
import { useLayoutEffect, useRef } from 'react';
import { useFrame } from '@react-three/fiber';
import * as THREE from 'three';
import { useGLTFClone } from '../useGLTFClone';
import { glbLocalBBox } from '../glbUtils';
import { getObjectActionIds } from '../objectActions';
import type { SceneModelProps } from '@shared/types';

const GLB = 'items/sony-srs-xb33/sony-srs-xb33.glb';
const TARGET_W = 24.6; // longueur officielle (cm)

// Palette RVB Sony PartyLights (démarre sur le jaune doré emblématique des photos produit)
const PARTY_PALETTE = [
  new THREE.Color(1.0, 0.62, 0.0),   // Jaune doré
  new THREE.Color(1.0, 0.16, 0.0),   // Orange corail
  new THREE.Color(1.0, 0.0, 0.42),   // Magenta vif
  new THREE.Color(0.42, 0.0, 1.0),   // Violet électrique
  new THREE.Color(0.02, 0.28, 1.0),  // Bleu royal
  new THREE.Color(0.0, 0.86, 0.94),  // Cyan
  new THREE.Color(0.06, 0.94, 0.12), // Vert citron
  new THREE.Color(1.0, 0.40, 0.0),   // Ambre
];

interface LedRig {
  lineLeft: THREE.MeshStandardMaterial | null;
  lineRight: THREE.MeshStandardMaterial | null;
  wooferLeft: THREE.MeshStandardMaterial | null;
  wooferRight: THREE.MeshStandardMaterial | null;
  strobe: THREE.MeshStandardMaterial | null;
  coneLeft: THREE.Object3D | null;
  coneRight: THREE.Object3D | null;
  radLeft: THREE.Object3D | null;
  radRight: THREE.Object3D | null;
  coneBaseZ: number;
  radLeftBaseX: number;
  radRightBaseX: number;
}

function samplePalette(t: number, out: THREE.Color): THREE.Color {
  const n = PARTY_PALETTE.length;
  const wrapped = ((t % 1) + 1) % 1;
  const scaled = wrapped * n;
  const idx = Math.floor(scaled) % n;
  const next = (idx + 1) % n;
  return out.copy(PARTY_PALETTE[idx]).lerp(PARTY_PALETTE[next], scaled - Math.floor(scaled));
}

export function SonySrsXb33({ onSize }: SceneModelProps) {
  const { scene } = useGLTFClone(GLB);
  const rigRef = useRef<LedRig | null>(null);
  const colorL = useRef(new THREE.Color());
  const colorR = useRef(new THREE.Color());
  const white = useRef(new THREE.Color(1, 0.98, 0.95));

  useLayoutEffect(() => {
    scene.scale.set(1, 1, 1);
    scene.rotation.set(0, 0, 0);
    scene.position.set(0, 0, 0);

    const rawBox = glbLocalBBox(scene);
    const rawSize = rawBox.getSize(new THREE.Vector3());
    scene.scale.setScalar(TARGET_W / rawSize.x);
    const box = glbLocalBBox(scene);
    const size = box.getSize(new THREE.Vector3());
    scene.position.set(
      -(box.min.x + box.max.x) / 2,
      -box.min.y,
      -(box.min.z + box.max.z) / 2,
    );

    const cloneLedMat = (meshName: string): THREE.MeshStandardMaterial | null => {
      const obj = scene.getObjectByName(meshName) as THREE.Mesh | undefined;
      if (!obj?.isMesh) return null;
      const mat = (obj.material as THREE.MeshStandardMaterial).clone();
      mat.toneMapped = false;
      obj.material = mat;
      return mat;
    };

    const coneLeft = scene.getObjectByName('Woofer_Cone_Left') ?? null;
    const coneRight = scene.getObjectByName('Woofer_Cone_Right') ?? null;
    const radLeft = scene.getObjectByName('Radiator_Left') ?? null;
    const radRight = scene.getObjectByName('Radiator_Right') ?? null;

    rigRef.current = {
      lineLeft: cloneLedMat('LED_Line_Left'),
      lineRight: cloneLedMat('LED_Line_Right'),
      wooferLeft: cloneLedMat('LED_Woofer_Left'),
      wooferRight: cloneLedMat('LED_Woofer_Right'),
      strobe: cloneLedMat('LED_Strobe_Center'),
      coneLeft,
      coneRight,
      radLeft,
      radRight,
      coneBaseZ: coneLeft?.position.z ?? 0,
      radLeftBaseX: radLeft?.position.x ?? 0,
      radRightBaseX: radRight?.position.x ?? 0,
    };

    onSize?.(size);
  }, [scene, onSize]);

  useFrame(({ clock }) => {
    const rig = rigRef.current;
    if (!rig) return;
    const t = clock.getElapsedTime();
    const cycle = t / 4.0; // boucle RVB 4 s
    const beatPhase = (t * 2.0) % 1.0; // 120 BPM
    const beat = Math.pow(Math.max(0, Math.sin(beatPhase * Math.PI)), 2.2);
    const phaseShift = 0.25 * Math.sin(cycle * Math.PI * 2);

    samplePalette(cycle, colorL.current);
    samplePalette(cycle + phaseShift, colorR.current);

    if (rig.lineLeft) {
      rig.lineLeft.emissive.copy(colorL.current);
      rig.lineLeft.color.copy(colorL.current);
      rig.lineLeft.emissiveIntensity = 1.6 + 1.4 * beat;
    }
    if (rig.lineRight) {
      rig.lineRight.emissive.copy(colorR.current);
      rig.lineRight.color.copy(colorR.current);
      rig.lineRight.emissiveIntensity = 1.6 + 1.4 * beat;
    }
    if (rig.wooferLeft) {
      rig.wooferLeft.emissive.copy(white.current).lerp(colorL.current, 0.22);
      rig.wooferLeft.emissiveIntensity = 1.2 + 1.9 * beat;
    }
    if (rig.wooferRight) {
      rig.wooferRight.emissive.copy(white.current).lerp(colorR.current, 0.22);
      rig.wooferRight.emissiveIntensity = 1.2 + 1.9 * beat;
    }
    if (rig.strobe) {
      const flash = beatPhase < 0.16 ? 5.2 : beatPhase < 0.32 ? 1.8 : 0.35;
      rig.strobe.emissiveIntensity = flash;
    }

    // Excursion subtile des woofers (+Z) et radiateurs passifs (±X) en unités locales glTF (mètres)
    const amp = 0.0014 * beat;
    if (rig.coneLeft) rig.coneLeft.position.z = rig.coneBaseZ + amp;
    if (rig.coneRight) rig.coneRight.position.z = rig.coneBaseZ + amp;
    if (rig.radLeft) rig.radLeft.position.x = rig.radLeftBaseX - amp * 1.15;
    if (rig.radRight) rig.radRight.position.x = rig.radRightBaseX + amp * 1.15;
  });

  return (
    <group userData={{ hoverAction: { label: 'Enceinte Sony SRS-XB33', actions: getObjectActionIds('sony-srs-xb33') } }}>
      <primitive object={scene} />
    </group>
  );
}
