import { useEffect, useRef, useState } from 'react';
import { useThree } from '@react-three/fiber';
import * as THREE from 'three';
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js';
import { getSims4CacheObjectUrl } from './sims4Types';

export interface Sims4ObjectPropProps {
  objectKey: string | null;
  scale?: number;
  wireframe?: boolean;
  onStatus?: (status: { loading: boolean; error: string | null }) => void;
}

export function Sims4ObjectProp({
  objectKey,
  scale = 100,
  wireframe = false,
  onStatus,
}: Sims4ObjectPropProps) {
  const { invalidate } = useThree();
  const [group, setGroup] = useState<THREE.Group | null>(null);
  const onStatusRef = useRef(onStatus);
  onStatusRef.current = onStatus;

  useEffect(() => {
    if (!objectKey) {
      setGroup(null);
      onStatusRef.current?.({ loading: false, error: null });
      return;
    }

    let cancelled = false;
    let loaded: THREE.Group | null = null;
    onStatusRef.current?.({ loading: true, error: null });

    const loader = new GLTFLoader();
    loader.load(
      getSims4CacheObjectUrl(objectKey),
      (gltf) => {
        if (cancelled) return;
        loaded = gltf.scene;
        loaded.traverse((obj) => {
          if ((obj as THREE.Mesh).isMesh) {
            const mesh = obj as THREE.Mesh;
            mesh.castShadow = true;
            mesh.receiveShadow = true;
          }
        });
        setGroup(loaded);
        onStatusRef.current?.({ loading: false, error: null });
        invalidate();
      },
      undefined,
      (err) => {
        if (cancelled) return;
        setGroup(null);
        const msg = err instanceof Error ? err.message : String(err);
        onStatusRef.current?.({ loading: false, error: msg });
      },
    );

    return () => {
      cancelled = true;
      if (loaded) {
        loaded.traverse((obj) => {
          if ((obj as THREE.Mesh).isMesh) {
            const mesh = obj as THREE.Mesh;
            mesh.geometry?.dispose();
            const mats = Array.isArray(mesh.material) ? mesh.material : [mesh.material];
            for (const m of mats) m?.dispose();
          }
        });
      }
      setGroup(null);
    };
  }, [objectKey, invalidate]);

  useEffect(() => {
    if (!group) return;
    group.traverse((obj) => {
      if ((obj as THREE.Mesh).isMesh) {
        const mats = Array.isArray((obj as THREE.Mesh).material)
          ? ((obj as THREE.Mesh).material as THREE.Material[])
          : [(obj as THREE.Mesh).material as THREE.Material];
        for (const m of mats) {
          if (m && 'wireframe' in m) {
            (m as THREE.MeshStandardMaterial).wireframe = wireframe;
          }
        }
      }
    });
    invalidate();
  }, [group, wireframe, invalidate]);

  if (!group) return null;

  return (
    <group scale={[scale, scale, scale]}>
      <primitive object={group} />
    </group>
  );
}
