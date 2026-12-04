import { useMemo, useRef, type ReactNode } from 'react';
import { useFrame } from '@react-three/fiber';
import * as THREE from 'three';
import { MeshBVH } from 'three-mesh-bvh';
import { clearTargetBoneNameCache, resolveTargetBoneName } from '../scene/retargeting/boneResolver';

export interface Sims4BedSurface {
  heightAt(x: number, z: number): number;
}

// The extracted double bed uses its second material for the mattress cover and pillows.
export function makeSims4BedSurface(bed: THREE.Group): Sims4BedSurface {
  const surfaces: { bvh: MeshBVH; worldToLocal: THREE.Matrix4; localToWorld: THREE.Matrix4 }[] = [];
  const bounds = new THREE.Box3();
  bed.updateWorldMatrix(true, true);
  bed.traverse(node => {
    if (!(node instanceof THREE.Mesh) || Array.isArray(node.material) || node.material.name !== 'ObjMat_1') return;
    surfaces.push({
      bvh: new MeshBVH(node.geometry, { indirect: true }),
      worldToLocal: node.matrixWorld.clone().invert(),
      localToWorld: node.matrixWorld.clone(),
    });
    bounds.union(new THREE.Box3().setFromObject(node));
  });
  if (bounds.isEmpty()) throw new Error('Surface du matelas Sims 4 introuvable');

  // Sample the static prop once at the scene's centimetre resolution.
  const minX = Math.floor(bounds.min.x * 100);
  const minZ = Math.floor(bounds.min.z * 100);
  const width = Math.ceil(bounds.max.x * 100) - minX + 1;
  const depth = Math.ceil(bounds.max.z * 100) - minZ + 1;
  const heights = new Float32Array(width * depth).fill(-Infinity);
  const ray = new THREE.Ray();
  for (let z = 0; z < depth; z++) {
    for (let x = 0; x < width; x++) {
      for (const surface of surfaces) {
        ray.origin.set((minX + x) / 100, bounds.max.y, (minZ + z) / 100);
        ray.direction.set(0, -1, 0);
        ray.applyMatrix4(surface.worldToLocal);
        const hit = surface.bvh.raycastFirst(ray, THREE.DoubleSide);
        if (hit) {
          const index = z * width + x;
          heights[index] = Math.max(heights[index], hit.point.applyMatrix4(surface.localToWorld).y * 100);
        }
      }
    }
  }

  return {
    heightAt(x, z) {
      const col = Math.round(x) - minX;
      const row = Math.round(z) - minZ;
      return col >= 0 && col < width && row >= 0 && row < depth ? heights[row * width + col] : -Infinity;
    },
  };
}

const sampleDirections: THREE.Vector3[] = [];
for (const x of [-1, 0, 1]) for (const y of [-1, 0, 1]) for (const z of [-1, 0, 1]) {
  if (x || y || z) sampleDirections.push(new THREE.Vector3(x, y, z));
}

interface SupportVertex { index: number; joint: number }
const supportVertices = new WeakMap<THREE.BufferGeometry, SupportVertex[]>();

function getSupportVertices(geometry: THREE.BufferGeometry): SupportVertex[] {
  const cached = supportVertices.get(geometry);
  if (cached) return cached;
  const positions = geometry.getAttribute('position');
  const indices = geometry.getAttribute('skinIndex');
  const weights = geometry.getAttribute('skinWeight');
  const extrema = new Map<number, { values: Float32Array; indices: Uint32Array }>();
  const point = new THREE.Vector3();
  // Keep directional extrema per dominant bone, then skin those real vertices in the current pose.
  for (let i = 0; i < positions.count; i++) {
    let dominant = 0;
    for (let j = 1; j < weights.itemSize; j++) {
      if (weights.getComponent(i, j) > weights.getComponent(i, dominant)) dominant = j;
    }
    const bone = indices.getComponent(i, dominant);
    let bounds = extrema.get(bone);
    if (!bounds) {
      bounds = {
        values: new Float32Array(sampleDirections.length).fill(-Infinity),
        indices: new Uint32Array(sampleDirections.length),
      };
      extrema.set(bone, bounds);
    }
    point.fromBufferAttribute(positions, i);
    for (const [direction, axis] of sampleDirections.entries()) {
      const value = axis.dot(point);
      if (value > bounds.values[direction]) {
        bounds.values[direction] = value;
        bounds.indices[direction] = i;
      }
    }
  }
  const vertices = [...extrema.entries()].flatMap(([joint, bounds]) =>
    [...new Set(bounds.indices)].map(index => ({ index, joint })));
  supportVertices.set(geometry, vertices);
  return vertices;
}

function isBodySurface(mesh: THREE.SkinnedMesh): boolean {
  const materials = Array.isArray(mesh.material) ? mesh.material : [mesh.material];
  // Hair can settle around the pillow and does not support the actor's body weight.
  return !/hair|braid|ponytail|wig/i.test(mesh.name) &&
    materials.some(material => !/hair|braid|ponytail|wig/i.test(material.name));
}

/** Fit one rigid group, using the deepest upper and lower body contacts with the mattress. */
export function fitSims4BedSupport(
  group: THREE.Group, surface: Sims4BedSurface, pivot: THREE.Vector3,
  head: THREE.Vector3 | undefined, legs: Set<THREE.Object3D>,
) {
  const point = new THREE.Vector3();
  group.updateWorldMatrix(true, true);
  if (!Number.isFinite(surface.heightAt(pivot.x, pivot.z))) return;

  const meshes: THREE.SkinnedMesh[] = [];
  group.traverseVisible(node => {
    if (node instanceof THREE.SkinnedMesh && isBodySurface(node)) meshes.push(node);
  });

  const headAxis = head?.clone().sub(pivot).normalize();
  if (headAxis && Math.abs(headAxis.y) < Math.SQRT1_2) {
    const upper = new THREE.Vector3();
    const lower = new THREE.Vector3();
    let upperDepth = -Infinity;
    let lowerDepth = -Infinity;
    const legByJoint = new Map<THREE.Object3D, boolean>();
    for (const mesh of meshes) {
      for (const { index, joint } of getSupportVertices(mesh.geometry)) {
        const bone = mesh.skeleton.bones[joint];
        let inLeg = legByJoint.get(bone);
        if (inLeg === undefined) {
          let ancestor: THREE.Object3D | null = bone;
          while (ancestor && !legs.has(ancestor)) ancestor = ancestor.parent;
          inLeg = ancestor !== null;
          legByJoint.set(bone, inLeg);
        }
        mesh.getVertexPosition(index, point).applyMatrix4(mesh.matrixWorld);
        const depth = surface.heightAt(point.x, point.z) - point.y;
        if (inLeg && depth > lowerDepth) {
          lowerDepth = depth;
          lower.copy(point);
        } else if (!inLeg && depth > upperDepth) {
          upperDepth = depth;
          upper.copy(point);
        }
      }
    }
    if (Number.isFinite(upperDepth) && Number.isFinite(lowerDepth) && Math.max(upperDepth, lowerDepth) > 0) {
      const contactLine = lower.sub(upper);
      const horizontal = contactLine.clone().setY(0);
      const length = contactLine.length();
      if (horizontal.lengthSq() > 0) {
        // Keep the skeleton rigid while matching the height difference between its two supports.
        const axis = horizontal.normalize().cross(new THREE.Vector3(0, 1, 0));
        const targetRise = contactLine.y + lowerDepth - upperDepth;
        const angle = Math.asin(THREE.MathUtils.clamp(targetRise / length, -1, 1)) - Math.asin(contactLine.y / length);
        group.quaternion.setFromAxisAngle(axis, angle);
        group.position.copy(pivot).sub(point.copy(pivot).applyQuaternion(group.quaternion));
        group.updateMatrixWorld(true);
      }
    }
  }

  let lift = 0;
  for (const mesh of meshes) {
    for (const { index } of getSupportVertices(mesh.geometry)) {
      mesh.getVertexPosition(index, point).applyMatrix4(mesh.matrixWorld);
      lift = Math.max(lift, surface.heightAt(point.x, point.z) - point.y);
    }
  }
  group.position.y += lift;
}

export function Sims4BedSupport({ surface, children }: { surface: Sims4BedSurface | null; children: ReactNode }) {
  const actor = useRef<THREE.Group>(null);
  const rig = useRef<{ pelvis: THREE.Object3D; head?: THREE.Object3D; legs: Set<THREE.Object3D> } | null>(null);
  const point = useMemo(() => new THREE.Vector3(), []);

  useFrame(() => {
    const group = actor.current;
    if (!group) return;
    group.position.set(0, 0, 0);
    group.quaternion.identity();
    if (!surface) return;
    if (!rig.current || !group.getObjectById(rig.current.pelvis.id)) {
      clearTargetBoneNameCache(group);
      const aurig = group.getObjectByName('b__Pelvis__');
      const findBone = (mixamo: string, sims4: string) => {
        const name = aurig ? sims4 : resolveTargetBoneName(group, mixamo);
        return name ? group.getObjectByName(name) : undefined;
      };
      const pelvis = findBone('Hips', 'b__Pelvis__');
      if (!pelvis) return;
      const legs = new Set([findBone('LeftUpLeg', 'b__L_Thigh__'), findBone('RightUpLeg', 'b__R_Thigh__')]
        .filter((bone): bone is THREE.Object3D => Boolean(bone)));
      rig.current = { pelvis, head: findBone('Head', 'b__Head__'), legs };
    }
    const { pelvis, head, legs } = rig.current;
    fitSims4BedSupport(group, surface, pelvis.getWorldPosition(point), head?.getWorldPosition(new THREE.Vector3()), legs);
  });
  return <group ref={actor}>{children}</group>;
}
