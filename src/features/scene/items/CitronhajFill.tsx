import { useLayoutEffect, useMemo } from 'react';
import * as THREE from 'three';
import { glbLocalBBox, mergeGlbByMaterial, removeGlbLines } from '@features/scene/glbUtils';
import { useGLTFClone } from '@features/scene/useGLTFClone';
import type { SceneItemProps } from '@shared/types';

export type CitronhajContents = 'salt' | 'herbes-de-provence';

const cachedMaterials = new Map<CitronhajContents, THREE.MeshStandardMaterial>();

function createSpiceMaterial(kind: CitronhajContents): THREE.MeshStandardMaterial {
  const existing = cachedMaterials.get(kind);
  if (existing) return existing;

  const size = 128;
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d')!;

  ctx.fillStyle = kind === 'salt' ? '#f2f2ef' : '#4a5b2c';
  ctx.fillRect(0, 0, size, size);

  let seed = kind === 'salt' ? 101 : 303;
  const rand = () => {
    seed = (seed * 16807) % 2147483647;
    return (seed - 1) / 2147483646;
  };

  if (kind === 'salt') {
    for (let i = 0; i < 1800; i++) {
      const x = rand() * size;
      const y = rand() * size;
      const r = 0.6 + rand() * 1.4;
      const v = Math.floor(220 + rand() * 35);
      ctx.fillStyle = `rgb(${v},${v},${v - 2})`;
      ctx.fillRect(x, y, r, r);
    }
  } else {
    const palette = ['#2e3b1b', '#687a3d', '#7c6e42', '#556734', '#8d8052', '#6f5f70'];
    for (let i = 0; i < 1400; i++) {
      const x = rand() * size;
      const y = rand() * size;
      const w = 1.0 + rand() * 2.6;
      const h = 0.7 + rand() * 1.5;
      ctx.fillStyle = palette[Math.floor(rand() * palette.length)];
      ctx.save();
      ctx.translate(x, y);
      ctx.rotate(rand() * Math.PI);
      ctx.fillRect(-w / 2, -h / 2, w, h);
      ctx.restore();
    }
  }

  const texture = new THREE.CanvasTexture(canvas);
  texture.wrapS = THREE.RepeatWrapping;
  texture.wrapT = THREE.RepeatWrapping;
  texture.colorSpace = THREE.SRGBColorSpace;

  const material = new THREE.MeshStandardMaterial({
    map: texture,
    roughness: 0.92,
    metalness: 0.0,
  });
  cachedMaterials.set(kind, material);
  return material;
}

/** Remplissage simple (sel ou herbes de Provence) à l'intérieur d'un pot CITRONHAJ. */
export function CitronhajFill({ contents = 'salt', height }: { contents?: CitronhajContents; height: number }) {
  const material = useMemo(() => createSpiceMaterial(contents), [contents]);

  return (
    <mesh position={[0, 0.3 + height / 2, 0]} material={material}>
      <cylinderGeometry args={[1.85, 1.85, height, 20]} />
    </mesh>
  );
}

function createCitronhaj(path: string, fillHeight: number) {
  return function Citronhaj({ onSize, contents = 'salt', ...props }: Partial<SceneItemProps> & { contents?: CitronhajContents }) {
    const { scene } = useGLTFClone(path);
    useLayoutEffect(() => {
      scene.scale.set(1, 1, 1);
      removeGlbLines(scene);
      scene.scale.setScalar(100);
      mergeGlbByMaterial(scene);
      const box = glbLocalBBox(scene);
      scene.position.set(-(box.min.x + box.max.x) / 2, -box.min.y, -(box.min.z + box.max.z) / 2);
      onSize?.(box.getSize(new THREE.Vector3()));
    }, [scene, onSize]);
    return (
      <group {...props}>
        <primitive object={scene} />
        <CitronhajFill contents={contents} height={fillHeight} />
      </group>
    );
  };
}

export const Citronhaj00553227 = createCitronhaj('/items/citronhaj00553227/Citronhaj00553227.glb', 8.0);
export const Citronhaj40553211 = createCitronhaj('/items/citronhaj40553211/Citronhaj40553211.glb', 5.0);
