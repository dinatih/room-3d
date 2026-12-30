import { AnimationMixer, Box3, LoopOnce, Vector3, type AnimationClip } from 'three';
import { restoreAnimationRig, type RigNode } from '../character/animationSerialization';
import { SIMS4_BONE_NAMES } from '../retargeting/sims4BoneNames';

export const HEATMAP_CELL_CM = 5;
export const HEATMAP_VOXEL_CM = 10;
export const HEATMAP_SAMPLE_HZ = 15;
// Keep interactive sampling bounded, spreading the samples over the full clip.
const MAX_SAMPLES = 90;

const REFERENCE_HEIGHT_CM = 173.4;
const SEGMENTS = [
  ['Hips', 'Spine', 14],
  ['Spine', 'Spine2', 15],
  ['Spine2', 'Head', 11],
  ['LeftShoulder', 'LeftArm', 6],
  ['LeftArm', 'LeftForeArm', 5],
  ['LeftForeArm', 'LeftHand', 5],
  ['RightShoulder', 'RightArm', 6],
  ['RightArm', 'RightForeArm', 5],
  ['RightForeArm', 'RightHand', 5],
  ['LeftUpLeg', 'LeftLeg', 8],
  ['LeftLeg', 'LeftFoot', 6],
  ['LeftFoot', 'LeftToeBase', 5],
  ['RightUpLeg', 'RightLeg', 8],
  ['RightLeg', 'RightFoot', 6],
  ['RightFoot', 'RightToeBase', 5],
] as const;

export interface HeatmapCell {
  x: number;
  z: number;
  count: number;
  minY: number;
}

export interface HeatmapVoxel {
  x: number;
  y: number;
  z: number;
  count: number;
}

export interface AnimationHeatmapData {
  ground: HeatmapCell[];
  volume: HeatmapVoxel[];
  trail: [number, number, number][];
  sampleCount: number;
  bounds: Box3;
}

function record<T extends { count: number; lastSample: number; minY?: number }>(
  grid: Map<string, T>, key: string, cell: T, sample: number,
) {
  const previous = grid.get(key);
  if (!previous) grid.set(key, { ...cell, lastSample: sample });
  else {
    if (previous.minY !== undefined && cell.minY !== undefined && cell.minY < previous.minY) {
      previous.minY = cell.minY;
    }
    if (previous.lastSample !== sample) {
      previous.lastSample = sample;
      previous.count++;
    }
  }
}

export function sampleAnimationHeatmap(template: RigNode, clip: AnimationClip, scale: number, height: number): AnimationHeatmapData {
  const rig = restoreAnimationRig(template);
  const bone = (name: string) => {
    const joint = rig.getObjectByName(name);
    if (!joint) throw new Error(`Os auRig introuvable pour la heatmap de « ${clip.name} » (${name})`);
    return joint;
  };
  const hip = bone('b__Pelvis__');
  const head = bone(SIMS4_BONE_NAMES.Head);
  const sizeRatio = height / REFERENCE_HEIGHT_CM;
  const segments = SEGMENTS.map(([from, to, radius]) => ({
    from: bone(SIMS4_BONE_NAMES[from]),
    to: bone(SIMS4_BONE_NAMES[to]),
    radius: radius * sizeRatio,
  }));
  const headRadius = 11 * sizeRatio;

  const mixer = new AnimationMixer(rig);
  mixer.clipAction(clip).setLoop(LoopOnce, 1).play().clampWhenFinished = true;
  const sampleCount = Math.min(MAX_SAMPLES, Math.ceil(clip.duration * HEATMAP_SAMPLE_HZ) + 1);
  const ground = new Map<string, HeatmapCell & { lastSample: number }>();
  const volume = new Map<string, HeatmapVoxel & { lastSample: number }>();
  const trail: AnimationHeatmapData['trail'] = [];
  const start = new Vector3();
  const end = new Vector3();
  const point = new Vector3();

  const rasterize = ({ x, y, z }: Vector3, radius: number, sample: number) => {
    // A cell is occupied when its centre is within the capsule, allowing half a grid step
    // because the display approximates the shape with finite squares and cubes.
    const groundRadius = radius + HEATMAP_CELL_CM * 0.5;
    for (let ix = Math.floor((x - groundRadius) / HEATMAP_CELL_CM); ix <= Math.floor((x + groundRadius) / HEATMAP_CELL_CM); ix++) {
      const cx = (ix + 0.5) * HEATMAP_CELL_CM;
      for (let iz = Math.floor((z - groundRadius) / HEATMAP_CELL_CM); iz <= Math.floor((z + groundRadius) / HEATMAP_CELL_CM); iz++) {
        const cz = (iz + 0.5) * HEATMAP_CELL_CM;
        if ((cx - x) ** 2 + (cz - z) ** 2 <= groundRadius ** 2) {
          record(ground, `${ix},${iz}`, { x: cx, z: cz, count: 1, minY: y, lastSample: sample }, sample);
        }
      }
    }

    const voxelRadius = radius + HEATMAP_VOXEL_CM * 0.5;
    for (let ix = Math.floor((x - voxelRadius) / HEATMAP_VOXEL_CM); ix <= Math.floor((x + voxelRadius) / HEATMAP_VOXEL_CM); ix++) {
      const cx = (ix + 0.5) * HEATMAP_VOXEL_CM;
      for (let iz = Math.floor((z - voxelRadius) / HEATMAP_VOXEL_CM); iz <= Math.floor((z + voxelRadius) / HEATMAP_VOXEL_CM); iz++) {
        const cz = (iz + 0.5) * HEATMAP_VOXEL_CM;
        const horizontalDistanceSq = (cx - x) ** 2 + (cz - z) ** 2;
        for (let iy = Math.floor((y - voxelRadius) / HEATMAP_VOXEL_CM); iy <= Math.floor((y + voxelRadius) / HEATMAP_VOXEL_CM); iy++) {
          const cy = (iy + 0.5) * HEATMAP_VOXEL_CM;
          if (horizontalDistanceSq + (cy - y) ** 2 <= voxelRadius ** 2) {
            record(volume, `${ix},${iy},${iz}`, { x: cx, y: cy, z: cz, count: 1, lastSample: sample }, sample);
          }
        }
      }
    }
  };

  for (let sample = 0; sample < sampleCount; sample++) {
    mixer.setTime(sampleCount === 1 ? 0 : clip.duration * sample / (sampleCount - 1));
    rig.updateMatrixWorld(true);
    trail.push(hip.getWorldPosition(point).multiplyScalar(scale).toArray());
    for (const segment of segments) {
      segment.from.getWorldPosition(start).multiplyScalar(scale);
      segment.to.getWorldPosition(end).multiplyScalar(scale);
      const steps = Math.max(1, Math.ceil(start.distanceTo(end) / HEATMAP_CELL_CM));
      for (let step = 0; step <= steps; step++) {
        rasterize(point.lerpVectors(start, end, step / steps), segment.radius, sample);
      }
    }
    head.getWorldPosition(point).multiplyScalar(scale);
    point.y += headRadius * 0.75;
    rasterize(point, headRadius, sample);
  }

  const voxels = [...volume.values()];
  const bounds = new Box3();
  for (const voxel of voxels) bounds.expandByPoint(point.set(voxel.x, voxel.y, voxel.z));
  bounds.expandByScalar(HEATMAP_VOXEL_CM * 0.5);
  return { ground: [...ground.values()], volume: voxels, trail, sampleCount, bounds };
}
