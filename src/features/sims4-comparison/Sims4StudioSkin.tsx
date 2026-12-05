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

  // The head and all facial weights share one fit. Picking an arbitrary child
  // (eyebrow, eye, jaw...) as the head's length stretches the whole face.
  const head = mesh.skeleton.getBoneByName('b__Head__')!;
  const neck = mesh.skeleton.getBoneByName('b__Neck__')!;
  const point = (matrix: THREE.Matrix4) => new THREE.Vector3().setFromMatrixPosition(matrix);
  const targetPoint = (source: THREE.Bone) => point(rest.get(targets.get(source)!)!);
  const headFit = new THREE.Matrix4().makeTranslation(targetPoint(head).sub(point(sourceRest.get(head)!)));
  for (const side of ['Left', 'Right']) {
    const clavicle = mesh.skeleton.getBoneByName(SIMS4_BONE_NAMES[side + 'Shoulder']);
    const arm = mesh.skeleton.getBoneByName(SIMS4_BONE_NAMES[side + 'Arm']);
    // Native has an upper arm but no independent clavicle. Inheriting the
    // chest here keeps shoulder weights out of the rotating biceps.
    if (clavicle && arm && targets.get(clavicle) === targets.get(arm)) targets.delete(clavicle);
  }
  const fits = new Map<THREE.Bone, THREE.Matrix4>();
  const mappedBones: THREE.Bone[] = [];
  const inverses: THREE.Matrix4[] = [];
  const vertexFits: THREE.Matrix4[] = [];
  for (const bone of bones) {
    let source: THREE.Object3D | null = bone;
    while (source && !targets.has(source)) source = source.parent;
    source ??= mesh.skeleton.getBoneByName('b__ROOT_bind__') ?? null;
    const target = source && targets.get(source);
    if (!source || !target) throw new Error(`Missing Native skin binding for ${bone.name}`);

    const joint = source as THREE.Bone;
    let fit = fits.get(joint);
    if (!fit) {
      let ancestor: THREE.Object3D | null = joint;
      while (ancestor && ancestor !== head && ancestor !== neck) ancestor = ancestor.parent;
      if (ancestor === head) {
        fit = headFit;
      } else {
        const pivot = point(sourceRest.get(joint)!);
        const destination = targetPoint(joint);
        const align = new THREE.Quaternion();
        const scale = new THREE.Vector3(1, 1, 1);
        const end = joint.children.find(child => targets.get(child)?.parent === target) as THREE.Bone | undefined;
        if (end) {
          const from = point(sourceRest.get(end)!).sub(pivot);
          const to = targetPoint(end).sub(destination);
          if (from.lengthSq() && to.lengthSq()) {
            scale.setScalar(to.length() / from.length());
            align.setFromUnitVectors(from.normalize(), to.normalize());
          }
        }
        fit = new THREE.Matrix4().compose(destination, align, scale)
          .multiply(new THREE.Matrix4().makeTranslation(-pivot.x, -pivot.y, -pivot.z));
      }
      fits.set(joint, fit);
    }
    mappedBones.push(target);
    inverses.push(rest.get(target)!.clone().invert());
    vertexFits.push(mesh.bindMatrix.clone().invert().multiply(fit).multiply(mesh.bindMatrix));
  }
  // Fit each shared vertex once in the Native bind pose. Every influencing
  // bone must rotate that same point or the surface tears when the arm bends.
  const geometry = mesh.geometry.clone();
  const { position, normal, skinIndex, skinWeight } = geometry.attributes;
  const blend = new THREE.Matrix4();
  const normalMatrix = new THREE.Matrix3();
  const vector = new THREE.Vector3();
  for (let vertex = 0; vertex < position.count; vertex++) {
    blend.elements.fill(0);
    for (let slot = 0; slot < skinWeight.itemSize; slot++) {
      const weight = skinWeight.getComponent(vertex, slot);
      if (!weight) continue;
      const fit = vertexFits[skinIndex.getComponent(vertex, slot)].elements;
      for (let i = 0; i < 16; i++) blend.elements[i] += weight * fit[i];
    }
    vector.fromBufferAttribute(position, vertex).applyMatrix4(blend);
    position.setXYZ(vertex, vector.x, vector.y, vector.z);
    vector.fromBufferAttribute(normal, vertex).applyNormalMatrix(normalMatrix.getNormalMatrix(blend));
    normal.setXYZ(vertex, vector.x, vector.y, vector.z);
  }
  geometry.computeBoundingBox();
  geometry.computeBoundingSphere();
  return { geometry, skeleton: new THREE.Skeleton(mappedBones, inverses) };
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
      const binding = bindSimsMesh(source, rig, rest);
      mesh.geometry = binding.geometry;
      mesh.bind(binding.skeleton, source.bindMatrix);
      meshes.push(mesh);
    });
    for (const mesh of original.keys()) mesh.removeFromParent();
    rig.add(...meshes);
    return () => {
      for (const [mesh, parent] of original) parent.add(mesh);
      for (const mesh of meshes) {
        mesh.removeFromParent();
        mesh.skeleton.dispose();
        mesh.geometry.dispose();
        for (const material of Array.isArray(mesh.material) ? mesh.material : [mesh.material]) material.dispose();
      }
    };
  }, [rig, scene, wireframe]);
  return null;
}
