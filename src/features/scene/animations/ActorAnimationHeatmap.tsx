import { useLayoutEffect, useRef, useState } from 'react';
import { useFrame } from '@react-three/fiber';
import { Line } from '@react-three/drei';
import { Color, Matrix4, type AnimationClip, type Group, type InstancedMesh, type Vector3 } from 'three';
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

function HeatmapGrid({ cells, hits, sampleCount, volume = false, partner = false }: {
  cells: (HeatmapCell | HeatmapVoxel)[];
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
      matrix.setPosition(cell.x, 'y' in cell ? cell.y : 0.6, cell.z);
      mesh.current.setMatrixAt(index, matrix);
    });
    mesh.current.instanceMatrix.needsUpdate = true;
    mesh.current.computeBoundingSphere();
  }, [cells, volume]);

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
  const anchor = useRef<Group>(null!);
  const cache = useRef(new Map<AnimationClip, AnimationHeatmapData>());
  const last = useRef({
    clip: null as AnimationClip | null, revision: '', transform: new Matrix4(), elapsed: 0,
  });
  const [snapshot, setSnapshot] = useState<{
    data: AnimationHeatmapData;
    hits?: ReturnType<typeof evaluateHeatmapCollisions>;
  } | null>(null);

  useLayoutEffect(() => {
    cache.current.clear();
    last.current.clip = null;
    setSnapshot(null);
  }, [rig, scale, height]);

  useFrame((_, delta) => {
    const group = anchor.current;
    if (rigOffset) group.position.copy(rigOffset);
    const previous = last.current;
    const clip = getClip();
    const changed = clip !== previous.clip;
    previous.clip = clip;
    if (!clip) {
      if (changed) setSnapshot(null);
      return;
    }
    previous.elapsed += delta;
    if (!changed && (!checkObstacles || previous.elapsed < 1 / HEATMAP_SAMPLE_HZ)) return;
    previous.elapsed = 0;
    group.updateWorldMatrix(true, false);
    const revision = checkObstacles ? heatmapObstacleRevision() : '';
    if (!changed && previous.revision === revision && previous.transform.equals(group.matrixWorld)) return;
    previous.revision = revision;
    previous.transform.copy(group.matrixWorld);

    let data = cache.current.get(clip);
    if (!data) {
      data = sampleAnimationHeatmap(rig, clip, scale, height);
      cache.current.set(clip, data);
      if (cache.current.size > MAX_CACHED_CLIPS) cache.current.delete(cache.current.keys().next().value!);
    }
    setSnapshot({ data, hits: checkObstacles ? evaluateHeatmapCollisions(data, group.matrixWorld, revision) : undefined });
  });

  const data = snapshot?.data;
  return (
    <group ref={anchor} name="animation-space-heatmap" userData={{ debugOverlay: true }}>
      {snapshot && data && (
        <>
          {ground && <HeatmapGrid cells={data.ground} hits={snapshot.hits?.ground ?? EMPTY_HITS} sampleCount={data.sampleCount} partner={partner} />}
          {volume && <HeatmapGrid cells={data.volume} hits={snapshot.hits?.volume ?? EMPTY_HITS} sampleCount={data.sampleCount} partner={partner} volume />}
          {data.trail.length > 1 && <Line points={data.trail} lineWidth={2} color={partner ? '#ffa700' : '#00e5ff'} renderOrder={22} raycast={() => {}} />}
        </>
      )}
    </group>
  );
}
