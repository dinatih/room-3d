import { useLayoutEffect } from 'react';
import { useThree } from '@react-three/fiber';
import type { Object3D, SkinnedMesh } from 'three';
import { useGLTFClone } from '../scene/useGLTFClone';

function hairMeshes(rig: Object3D) {
  const meshes: SkinnedMesh[] = [];
  rig.traverse(object => {
    const mesh = object as SkinnedMesh;
    if (mesh.isSkinnedMesh && !Array.isArray(mesh.material) && mesh.material.name === 'Sims4_Hair_Mat') meshes.push(mesh);
  });
  if (!meshes.length) throw new Error(`Cheveux Sims 4 introuvables dans ${rig.name}.`);
  return meshes;
}

export function Sims4SalonHair({ rig, path, onSkinChanged }: {
  rig: Object3D; path: string; onSkinChanged: () => void;
}) {
  const { scene } = useGLTFClone(path);
  const invalidate = useThree(state => state.invalidate);
  useLayoutEffect(() => {
    const originals = hairMeshes(rig);
    const replacements = hairMeshes(scene);
    const sources = replacements.map(mesh => ({ mesh, parent: mesh.parent!, skeleton: mesh.skeleton, bind: mesh.bindMatrix.clone() }));
    const source = originals[0];
    for (const mesh of replacements) {
      if (mesh.skeleton.bones.length !== source.skeleton.bones.length
        || mesh.skeleton.bones.some((bone, index) => bone.name !== source.skeleton.bones[index].name)) {
        throw new Error('Le squelette de la coiffure ne correspond pas au personnage Sims 4.');
      }
    }
    const visibility = originals.map(mesh => mesh.visible);
    for (const mesh of originals) mesh.visible = false;
    for (const mesh of replacements) {
      mesh.bind(source.skeleton, source.bindMatrix);
      rig.add(mesh);
    }
    onSkinChanged();
    invalidate();
    return () => {
      for (const { mesh, parent, skeleton, bind } of sources) {
        parent.add(mesh);
        mesh.bind(skeleton, bind);
      }
      originals.forEach((mesh, index) => { mesh.visible = visibility[index]; });
      onSkinChanged();
      invalidate();
    };
  }, [rig, scene, invalidate, onSkinChanged]);
  return null;
}
