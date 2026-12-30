import { useLayoutEffect, useRef, useState } from 'react';
import { useFrame, useThree } from '@react-three/fiber';
import { Line } from '@react-three/drei';
import {
  Box3, Color, DoubleSide, Matrix3, Matrix4, Mesh, Quaternion, Raycaster, Vector3,
  type AnimationClip, type Group, type InstancedMesh, type Intersection, type Material, type Object3D, type Scene, type SkinnedMesh,
} from 'three';
import type { RigNode } from '../character/animationSerialization';
import {
  HEATMAP_CELL_CM, HEATMAP_SAMPLE_HZ, HEATMAP_VOXEL_CM,
  sampleAnimationHeatmap, type AnimationHeatmapData, type HeatmapCell, type HeatmapVoxel,
} from './animationHeatmap';
import { evaluateHeatmapCollisions, heatmapObstacleRevision } from './animationHeatmapCollisions';

const COLLISION_COLOR = new Color('#ff00a0');
const COLD_COLORS = [new Color('#04cbee'), new Color('#7355ff')];
const HOT_COLORS = [new Color('#ff3d00'), new Color('#ffa700')];
const EMPTY_HITS = new Set<number>();
const MAX_CACHED_CLIPS = 24;
const SURFACE_OFFSET_CM = 0.6;
const WORLD_UP = new Vector3(0, 1, 0);
const WORLD_DOWN = new Vector3(0, -1, 0);
const PLANE_NORMAL = new Vector3(0, 0, 1);
const UNIT_SCALE = new Vector3(1, 1, 1);

const _raycaster = new Raycaster();
const _origin = new Vector3();
const _worldNormal = new Vector3();
const _localPos = new Vector3();
const _localNormal = new Vector3();
const _localQuat = new Quaternion();
const _invWorld = new Matrix4();
const _invNormalMatrix = new Matrix3();
const _normalMatrix = new Matrix3();
const _instanceMatrix = new Matrix4();
const _worldMatrix = new Matrix4();
const _cellBox = new Box3();
const _meshBox = new Box3();
const _hits: Intersection[] = [];

function isSolidMaterial(material: Material | undefined): boolean {
  if (!material || !material.visible) return false;
  return !material.transparent || material.opacity >= 0.5;
}

function collectSurfaceMeshes(scene: Scene, footprint: Box3): { meshes: Mesh[]; revision: string } {
  const meshes: Mesh[] = [];
  let hash = 0;
  const visit = (object: Object3D) => {
    if (!object.visible) return;
    if (object.userData?.debugOverlay || object.userData?.heatmapIgnore) return;
    if (object instanceof Mesh) {
      const mat = object.material;
      const anySolid = Array.isArray(mat) ? mat.some(isSolidMaterial) : isSolidMaterial(mat);
      if (anySolid) {
        let include = true;
        if (!(object as SkinnedMesh).isSkinnedMesh) {
          if (!object.geometry.boundingBox) object.geometry.computeBoundingBox();
          const baseBox = (object as InstancedMesh).isInstancedMesh
            ? ((object as InstancedMesh).boundingBox ?? (object as InstancedMesh).computeBoundingBox(), (object as InstancedMesh).boundingBox)
            : object.geometry.boundingBox;
          if (baseBox) {
            _meshBox.copy(baseBox).applyMatrix4(object.matrixWorld);
            include = _meshBox.max.x >= footprint.min.x && _meshBox.min.x <= footprint.max.x
              && _meshBox.max.z >= footprint.min.z && _meshBox.min.z <= footprint.max.z
              && _meshBox.min.y <= footprint.max.y;
          }
        }
        if (include) {
          meshes.push(object);
          const e = object.matrixWorld.elements;
          hash = Math.imul(hash ^ object.id, 16777619)
            ^ Math.round(e[12]) ^ Math.imul(Math.round(e[13]), 31) ^ Math.imul(Math.round(e[14]), 997)
            ^ Math.imul(Math.round(e[0] * 100), 17) ^ Math.imul(Math.round(e[10] * 100), 53);
        }
      }
    }
    for (const child of object.children) visit(child);
  };
  visit(scene);
  return { meshes, revision: `${meshes.length}:${hash}` };
}

function projectGroundCells(cells: HeatmapCell[], meshes: Mesh[], worldTransform: Matrix4): Matrix4[] {
  _invWorld.copy(worldTransform).invert();
  _invNormalMatrix.getNormalMatrix(_invWorld);

  return cells.map((cell) => {
    _origin.set(cell.x, cell.minY + HEATMAP_CELL_CM, cell.z).applyMatrix4(worldTransform);
    const maxDistance = Math.max(0, _origin.y) + 1;
    _raycaster.set(_origin, WORLD_DOWN);
    _raycaster.near = 0;
    _raycaster.far = maxDistance;
    _hits.length = 0;

    for (const mesh of meshes) {
      if (mesh.userData?.isMergedStatic) Mesh.prototype.raycast.call(mesh, _raycaster, _hits);
      else mesh.raycast(_raycaster, _hits);
    }
    _hits.sort((a, b) => a.distance - b.distance);

    let hitPoint: Vector3 | null = null;
    for (const hit of _hits) {
      if (!hit.face) continue;
      const mesh = hit.object as Mesh;
      const mat = Array.isArray(mesh.material) ? mesh.material[hit.face.materialIndex] : mesh.material;
      if (!isSolidMaterial(mat)) continue;

      if (hit.instanceId !== undefined && (mesh as InstancedMesh).isInstancedMesh) {
        (mesh as InstancedMesh).getMatrixAt(hit.instanceId, _instanceMatrix);
        _worldMatrix.multiplyMatrices(mesh.matrixWorld, _instanceMatrix);
        _normalMatrix.getNormalMatrix(_worldMatrix);
      } else {
        _normalMatrix.getNormalMatrix(mesh.matrixWorld);
      }
      _worldNormal.copy(hit.face.normal).applyMatrix3(_normalMatrix).normalize();
      if (mat.side === DoubleSide && _worldNormal.y < 0) _worldNormal.negate();
      if (_worldNormal.y > 0.5) {
        hitPoint = hit.point;
        break;
      }
    }

    if (hitPoint) {
      _localPos.copy(hitPoint).addScaledVector(_worldNormal, SURFACE_OFFSET_CM).applyMatrix4(_invWorld);
      _localNormal.copy(_worldNormal).applyMatrix3(_invNormalMatrix).normalize();
    } else {
      _localPos.set(_origin.x, SURFACE_OFFSET_CM, _origin.z).applyMatrix4(_invWorld);
      _localNormal.copy(WORLD_UP).applyMatrix3(_invNormalMatrix).normalize();
    }
    _localQuat.setFromUnitVectors(PLANE_NORMAL, _localNormal);
    return new Matrix4().compose(_localPos, _localQuat, UNIT_SCALE);
  });
}

function HeatmapGrid({ cells, transforms, hits, sampleCount, volume = false, partner = false }: {
  cells: (HeatmapCell | HeatmapVoxel)[];
  transforms?: Matrix4[];
  hits: Set<number>;
  sampleCount: number;
  volume?: boolean;
  partner?: boolean;
}) {
  const mesh = useRef<InstancedMesh>(null!);

  useLayoutEffect(() => {
    const matrix = new Matrix4();
    if (!volume) matrix.makeRotationX(-Math.PI / 2);
    cells.forEach((cell, index) => {
      if (transforms?.[index]) {
        mesh.current.setMatrixAt(index, transforms[index]);
      } else {
        matrix.setPosition(cell.x, 'y' in cell ? cell.y : SURFACE_OFFSET_CM, cell.z);
        mesh.current.setMatrixAt(index, matrix);
      }
    });
    mesh.current.instanceMatrix.needsUpdate = true;
    mesh.current.computeBoundingSphere();
  }, [cells, transforms, volume]);

  useLayoutEffect(() => {
    const color = new Color();
    const palette = Number(partner);
    cells.forEach((cell, index) => {
      color.lerpColors(COLD_COLORS[palette], HOT_COLORS[palette], cell.count / sampleCount);
      mesh.current.setColorAt(index, hits.has(index) ? COLLISION_COLOR : color);
    });
    mesh.current.instanceColor!.needsUpdate = true;
  }, [cells, hits, partner, sampleCount]);

  return (
    <instancedMesh ref={mesh} args={[undefined, undefined, cells.length]} renderOrder={volume ? 21 : 20}
      raycast={() => {}}>
      {volume
        ? <boxGeometry args={[HEATMAP_VOXEL_CM * 0.92, HEATMAP_VOXEL_CM * 0.92, HEATMAP_VOXEL_CM * 0.92]} />
        : <planeGeometry args={[HEATMAP_CELL_CM * 0.94, HEATMAP_CELL_CM * 0.94]} />}
      <meshBasicMaterial transparent opacity={volume ? 0.22 : 0.76} depthWrite={false} toneMapped={false} />
    </instancedMesh>
  );
}

export interface AnimationHeatmapDisplay {
  ground: boolean;
  volume: boolean;
  partner?: boolean;
}

export function ActorAnimationHeatmap({ rig, scale, height, getClip, ground, volume, partner, rigOffset, checkObstacles = false }: AnimationHeatmapDisplay & {
  rig: RigNode;
  scale: number;
  height: number;
  getClip: () => AnimationClip | null;
  rigOffset?: Vector3;
  checkObstacles?: boolean;
}) {
  const { scene } = useThree();
  const anchor = useRef<Group>(null!);
  const cache = useRef(new Map<AnimationClip, AnimationHeatmapData>());
  const last = useRef({
    clip: null as AnimationClip | null,
    ground: false,
    revision: '',
    surfaceRevision: '',
    transform: new Matrix4(),
    elapsed: 0,
  });
  const [snapshot, setSnapshot] = useState<{
    data: AnimationHeatmapData;
    groundTransforms?: Matrix4[];
    hits?: ReturnType<typeof evaluateHeatmapCollisions>;
  } | null>(null);

  useLayoutEffect(() => {
    cache.current.clear();
    last.current.clip = null;
    last.current.ground = false;
    last.current.surfaceRevision = '';
    setSnapshot(null);
  }, [rig, scale, height]);

  useFrame((_, delta) => {
    const group = anchor.current;
    if (rigOffset) group.position.copy(rigOffset);
    const previous = last.current;
    const clip = getClip();
    const changed = clip !== previous.clip;
    const groundToggled = ground && !previous.ground;
    previous.clip = clip;
    if (!clip) {
      if (changed) {
        previous.ground = ground;
        setSnapshot(null);
      }
      return;
    }
    previous.elapsed += delta;
    if (!ground) previous.ground = false;
    if (!changed && !groundToggled && previous.elapsed < 1 / HEATMAP_SAMPLE_HZ) return;
    previous.elapsed = 0;
    group.updateWorldMatrix(true, false);

    let data = cache.current.get(clip);
    if (!data) {
      data = sampleAnimationHeatmap(rig, clip, scale, height);
      cache.current.set(clip, data);
      if (cache.current.size > MAX_CACHED_CLIPS) cache.current.delete(cache.current.keys().next().value!);
    }

    const revision = checkObstacles ? heatmapObstacleRevision() : '';
    const transformChanged = !previous.transform.equals(group.matrixWorld);
    const obstaclesChanged = revision !== previous.revision;

    let surface: { meshes: Mesh[]; revision: string } | undefined;
    if (ground) {
      _cellBox.makeEmpty();
      for (const cell of data.ground) {
        _origin.set(cell.x, cell.minY + HEATMAP_CELL_CM, cell.z).applyMatrix4(group.matrixWorld);
        _cellBox.expandByPoint(_origin);
      }
      if (!checkObstacles || changed || groundToggled || transformChanged || obstaclesChanged) {
        surface = collectSurfaceMeshes(scene, _cellBox);
      }
    }
    const surfaceChanged = surface !== undefined && surface.revision !== previous.surfaceRevision;

    if (!changed && !groundToggled && !transformChanged && !obstaclesChanged && !surfaceChanged) return;

    previous.ground = ground;
    previous.revision = revision;
    if (surface) previous.surfaceRevision = surface.revision;
    previous.transform.copy(group.matrixWorld);

    setSnapshot({
      data,
      groundTransforms: ground && surface ? projectGroundCells(data.ground, surface.meshes, group.matrixWorld) : undefined,
      hits: checkObstacles ? evaluateHeatmapCollisions(data, group.matrixWorld, revision) : undefined,
    });
  });

  const data = snapshot?.data;
  return (
    <group ref={anchor} name="animation-space-heatmap" userData={{ debugOverlay: true }}>
      {snapshot && data && (
        <>
          {ground && <HeatmapGrid cells={data.ground} transforms={snapshot.groundTransforms} hits={snapshot.hits?.ground ?? EMPTY_HITS} sampleCount={data.sampleCount} partner={partner} />}
          {volume && <HeatmapGrid cells={data.volume} hits={snapshot.hits?.volume ?? EMPTY_HITS} sampleCount={data.sampleCount} partner={partner} volume />}
          {data.trail.length > 1 && <Line points={data.trail} lineWidth={2} color={partner ? '#ffa700' : '#00e5ff'} renderOrder={22} raycast={() => {}} />}
        </>
      )}
    </group>
  );
}
