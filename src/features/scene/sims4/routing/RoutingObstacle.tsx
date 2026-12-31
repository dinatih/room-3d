import { useLayoutEffect, useRef, type ReactNode } from 'react';
import { useFrame } from '@react-three/fiber';
import * as THREE from 'three';
import { glbLocalBBox } from '../../glbUtils';
import { useRoutingEnabled } from './RoutingContext';
import { registerObstacle, unregisterObstacle, type FootprintKind } from './obstacles';
import { convexHull, type Polygon } from './geometry';

/** Measure on mount or geometryKey changes; follow placement without remeasuring vertices. */
export function RoutingObstacle({ id, owner = id, kind = 'solid', compound = false, hull = false, maxY, solidOnly = false, footprint, geometryKey, children }: { id: string; owner?: string; kind?: FootprintKind; compound?: boolean; hull?: boolean; maxY?: number; solidOnly?: boolean; footprint?: Polygon; geometryKey?: string | number; children: ReactNode }) {
  const enabled = useRoutingEnabled();
  const ref = useRef<THREE.Group>(null!);
  const bounds = useRef<THREE.Box3[]>([]);
  const footprints = useRef<Polygon[]>([]);
  const registeredCount = useRef(0);
  const previousMatrix = useRef(new THREE.Matrix4().makeScale(0, 0, 0));
  const ancestorSnap = useRef<number[]>([]);
  const ancestorsUnchanged = () => {
    const snap = ancestorSnap.current;
    if (!snap.length) return false;
    let idx = 0;
    let node: THREE.Object3D | null = ref.current;
    while (node) {
      if (idx + 10 > snap.length) return false;
      const p = node.position, q = node.quaternion, s = node.scale;
      if (
        snap[idx] !== p.x || snap[idx + 1] !== p.y || snap[idx + 2] !== p.z ||
        snap[idx + 3] !== q.x || snap[idx + 4] !== q.y || snap[idx + 5] !== q.z || snap[idx + 6] !== q.w ||
        snap[idx + 7] !== s.x || snap[idx + 8] !== s.y || snap[idx + 9] !== s.z
      ) return false;
      idx += 10;
      node = node.parent;
    }
    return idx === snap.length;
  };
  const captureAncestors = () => {
    const snap = ancestorSnap.current;
    snap.length = 0;
    let node: THREE.Object3D | null = ref.current;
    while (node) {
      const p = node.position, q = node.quaternion, s = node.scale;
      snap.push(p.x, p.y, p.z, q.x, q.y, q.z, q.w, s.x, s.y, s.z);
      node = node.parent;
    }
  };
  const update = () => {
    if (!enabled || !bounds.current.length) return;
    if (ancestorsUnchanged()) return;
    captureAncestors();
    ref.current.updateWorldMatrix(true, false);
    if (previousMatrix.current.equals(ref.current.matrixWorld)) return;
    previousMatrix.current.copy(ref.current.matrixWorld);
    for (const [i, b] of bounds.current.entries()) {
      const corners = footprints.current[i].map(p => new THREE.Vector3(p.x, 0, p.z).applyMatrix4(ref.current.matrixWorld));
      const worldBox = b.clone().applyMatrix4(ref.current.matrixWorld);
      registerObstacle({ id: `${id}:${i}`, owner, kind, polygon: corners.map(p => ({ x: p.x, z: p.z })), yMin: worldBox.min.y, yMax: worldBox.max.y });
    }
    for (let i = bounds.current.length; i < registeredCount.current; i++) unregisterObstacle(`${id}:${i}`);
    registeredCount.current = bounds.current.length;
  };
  // Cleanup must run before measuring/registering a replacement id.
  useLayoutEffect(() => () => {
    if (enabled) for (let i = 0; i < registeredCount.current; i++) unregisterObstacle(`${id}:${i}`);
    registeredCount.current = 0;
  }, [id, enabled]);
  useLayoutEffect(() => {
    if (!enabled) return;
    ref.current.scale.set(1, 1, 1);
    let root = ref.current as THREE.Object3D;
    if (compound) while (root.children.length === 1 && !(root as THREE.Mesh).isMesh) root = root.children[0];
    const solids: THREE.Object3D[] = [];
    if (solidOnly) root.traverse(node => { if ((node as THREE.Mesh).isMesh && node.userData.navigationSolid) solids.push(node); });
    bounds.current = (solidOnly ? solids : compound ? root.children : [ref.current]).map(child => {
      const box = glbLocalBBox(child);
      const matrix = new THREE.Matrix4();
      let parent: THREE.Object3D | null = child;
      while (parent && parent !== ref.current) {
        // glbLocalBBox already includes the child's rotation/scale, but not its translation.
        matrix.premultiply(parent === child ? new THREE.Matrix4().makeTranslation(...child.position.toArray()) : parent.matrix);
        parent = parent.parent;
      }
      return box.applyMatrix4(matrix);
    });
    if (!bounds.current.length || bounds.current.some(box => box.isEmpty())) throw new Error(`Empty navigation geometry: ${id}`);
    footprints.current = bounds.current.map(b => [
      { x: b.min.x, z: b.min.z }, { x: b.max.x, z: b.min.z },
      { x: b.max.x, z: b.max.z }, { x: b.min.x, z: b.max.z },
    ]);
    if (hull) {
      ref.current.updateWorldMatrix(true, true);
      const inverse = ref.current.matrixWorld.clone().invert();
      const points: Polygon = [];
      ref.current.traverse(node => {
        const mesh = node as THREE.Mesh;
        if (!mesh.isMesh || !mesh.geometry.getAttribute('position')) return;
        const matrix = inverse.clone().multiply(mesh.matrixWorld);
        const vertices = mesh.geometry.getAttribute('position');
        for (let i = 0; i < vertices.count; i++) {
          const p = new THREE.Vector3().fromBufferAttribute(vertices, i).applyMatrix4(matrix);
          if (maxY !== undefined && p.y > maxY) continue;
          points.push({ x: p.x, z: p.z });
        }
      });
      if (!points.length) throw new Error(`Empty navigation hull (maxY=${maxY}): ${id}`);
      footprints.current = [convexHull(points)];
    }
    if (footprint) footprints.current = bounds.current.map(() => footprint);
    previousMatrix.current.makeScale(0, 0, 0);
    ancestorSnap.current.length = 0;
    update();
  }, [id, owner, kind, compound, hull, maxY, solidOnly, footprint, geometryKey, enabled]);
  useFrame(update, -1);
  return <group ref={ref}>{children}</group>;
}
