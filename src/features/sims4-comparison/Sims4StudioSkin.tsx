import { useLayoutEffect } from 'react';
import { useGLTF } from '@react-three/drei';
import * as THREE from 'three';
import { resolveTargetBoneName } from '../scene/retargeting/boneResolver';
import { SIMS4_BONE_NAMES } from '../scene/retargeting/sims4BoneNames';
import { configureSceneDraco } from '../scene/utils/sceneDracoLoader';

const humanoidNames = new Map(Object.entries(SIMS4_BONE_NAMES).map(([name, bone]) => [bone, name]));
// On auRig, the animated root and the anatomical hip joint are separate.
humanoidNames.set('b__Pelvis__', 'Hips');

function bindSimsMesh(mesh: THREE.SkinnedMesh, rig: THREE.Object3D, rest: Map<THREE.Bone, THREE.Matrix4>) {
  const { bones, boneInverses } = mesh.skeleton;
  const sourceRest = new Map(bones.map((bone, index) => [bone, boneInverses[index].clone().invert()]));
  const targets = new Map<THREE.Object3D, THREE.Bone>();
  for (const bone of bones) {
    const name = humanoidNames.get(bone.name);
    const targetName = name && resolveTargetBoneName(rig, name);
    const target = targetName && rig.getObjectByName(targetName) as THREE.Bone | undefined;
    if (target && rest.has(target)) targets.set(bone, target);
  }

  const mappedBones: THREE.Bone[] = [];
  const inverses: THREE.Matrix4[] = [];
  const pivot = new THREE.Vector3();
  const destination = new THREE.Vector3();
  for (const bone of bones) {
    let source: THREE.Object3D | null = bone;
    while (source && !targets.has(source)) source = source.parent;
    // Unmapped weights follow the closest mapped joint. The auRig root has
    // no parent, so its weights follow the mapped pelvis as well.
    source ??= mesh.skeleton.getBoneByName('b__ROOT_bind__') ?? null;
    const target = source && targets.get(source);
    if (!target) throw new Error(`Missing Native skin binding for ${bone.name}`);

    pivot.setFromMatrixPosition(sourceRest.get(source as THREE.Bone)!);
    const targetRest = rest.get(target)!;
    destination.setFromMatrixPosition(targetRest);
    const align = new THREE.Quaternion();
    const scale = new THREE.Vector3(1, 1, 1);
    // Fit each deforming segment to the Native bind pose. Keep each vertex's
    // original weights, materials and UVs, including clothing and hair.
    const child = source!.children.find(child => {
      const joint = targets.get(child);
      return joint && joint !== target && joint.parent === target;
    });
    if (child) {
      const from = new THREE.Vector3().setFromMatrixPosition(sourceRest.get(child as THREE.Bone)!).sub(pivot);
      const to = new THREE.Vector3().setFromMatrixPosition(rest.get(targets.get(child)!)!).sub(destination);
      if (from.lengthSq() && to.lengthSq()) {
        scale.setScalar(to.length() / from.length());
        align.setFromUnitVectors(from.normalize(), to.normalize());
      }
    }
    const fit = new THREE.Matrix4().compose(destination, align, scale)
      .multiply(new THREE.Matrix4().makeTranslation(-pivot.x, -pivot.y, -pivot.z));
    mappedBones.push(target);
    inverses.push(targetRest.clone().invert().multiply(fit));
  }
  return new THREE.Skeleton(mappedBones, inverses);
}

export function Sims4StudioSkin({ glbPath, rig, wireframe }: {
  glbPath: string;
  rig: THREE.Object3D;
  wireframe: boolean;
}) {
  const { scene } = useGLTF(glbPath, false, true, configureSceneDraco);
  useLayoutEffect(() => {
    const rest = new Map<THREE.Bone, THREE.Matrix4>();
    const original = new Map<THREE.Mesh, THREE.Object3D>();
    rig.traverse(object => {
      const mesh = object as THREE.SkinnedMesh;
      if (mesh.isMesh && mesh.parent) original.set(mesh, mesh.parent);
      if (!mesh.isSkinnedMesh) return;
      mesh.skeleton.bones.forEach((bone, index) => {
        if (!rest.has(bone)) rest.set(bone, mesh.skeleton.boneInverses[index].clone().invert());
      });
    });

    const meshes: THREE.SkinnedMesh[] = [];
    scene.updateWorldMatrix(true, true);
    scene.traverse(object => {
      const source = object as THREE.SkinnedMesh;
      if (!source.isSkinnedMesh) return;
      const mesh = source.clone(false);
      mesh.name = 'Sims4_StudioSkin';
      source.matrixWorld.decompose(mesh.position, mesh.quaternion, mesh.scale);
      const cloneMaterial = (material: THREE.Material) => {
        const clone = material.clone() as THREE.MeshStandardMaterial;
        clone.wireframe = wireframe;
        return clone;
      };
      mesh.material = Array.isArray(source.material) ? source.material.map(cloneMaterial) : cloneMaterial(source.material);
      mesh.frustumCulled = false;
      mesh.castShadow = true;
      mesh.receiveShadow = true;
      mesh.bind(bindSimsMesh(source, rig, rest), source.bindMatrix);
      meshes.push(mesh);
    });
    for (const mesh of original.keys()) mesh.removeFromParent();
    rig.add(...meshes);
    return () => {
      for (const [mesh, parent] of original) parent.add(mesh);
      for (const mesh of meshes) {
        mesh.removeFromParent();
        mesh.skeleton.dispose();
        for (const material of Array.isArray(mesh.material) ? mesh.material : [mesh.material]) material.dispose();
      }
    };
  }, [rig, scene, wireframe]);
  return null;
}
