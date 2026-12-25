import { Vector3, type Matrix4 } from 'three';
import { architectureObstacles } from '../sims4/routing/architecture';
import { furnitureObstacles, getObstacleRevision } from '../sims4/routing/obstacles';
import { inflate, pointInRing } from '../sims4/routing/geometry';
import { DOOR_CONFIGS, doorCollisionState, doorPolygon } from '../doorObstacles';
import type { DoorKey } from '../sims4/routing/doorRequests';
import { HEATMAP_VOXEL_CM, type AnimationHeatmapData } from './animationHeatmap';

const doorKeys = Object.keys(DOOR_CONFIGS) as DoorKey[];
const HALF_VOXEL = HEATMAP_VOXEL_CM * 0.5;

function prepareObstacles() {
  return [
    ...architectureObstacles,
    ...furnitureObstacles.values(),
    ...doorKeys.map(key => ({ ...DOOR_CONFIGS[key], polygon: doorPolygon(key, doorCollisionState[key].angle) })),
  ].map(obstacle => {
    const footprint = inflate(obstacle.polygon, HALF_VOXEL);
    return {
      footprint,
      minY: obstacle.yMin,
      maxY: obstacle.yMax,
      minX: Math.min(...footprint.map(point => point.x)),
      maxX: Math.max(...footprint.map(point => point.x)),
      minZ: Math.min(...footprint.map(point => point.z)),
      maxZ: Math.max(...footprint.map(point => point.z)),
    };
  });
}

let cachedRevision = '';
let obstacles: ReturnType<typeof prepareObstacles> = [];

export function heatmapObstacleRevision(): string {
  return `${getObstacleRevision()}:${architectureObstacles.length}:${doorKeys.map(key => doorCollisionState[key].angle).join(':')}`;
}

export function evaluateHeatmapCollisions(data: AnimationHeatmapData, transform: Matrix4, revision: string) {
  if (revision !== cachedRevision) {
    obstacles = prepareObstacles();
    cachedRevision = revision;
  }

  const volume = new Set<number>();
  const ground = new Set<number>();
  const columns = new Set<string>();
  const position = new Vector3();
  const { min, max } = data.bounds.clone().applyMatrix4(transform);
  const nearby = obstacles.filter(obstacle => obstacle.maxX >= min.x && obstacle.minX <= max.x
    && obstacle.maxY >= min.y && obstacle.minY <= max.y
    && obstacle.maxZ >= min.z && obstacle.minZ <= max.z);
  if (!nearby.length) return { ground, volume };

  data.volume.forEach((voxel, index) => {
    position.set(voxel.x, voxel.y, voxel.z).applyMatrix4(transform);
    const { x, y, z } = position;
    if (nearby.some(obstacle => x >= obstacle.minX && x <= obstacle.maxX
      && z >= obstacle.minZ && z <= obstacle.maxZ
      && y + HALF_VOXEL >= obstacle.minY && y - HALF_VOXEL <= obstacle.maxY
      && pointInRing(position, obstacle.footprint))) {
      volume.add(index);
      columns.add(`${Math.floor(voxel.x / HEATMAP_VOXEL_CM)},${Math.floor(voxel.z / HEATMAP_VOXEL_CM)}`);
    }
  });

  data.ground.forEach((cell, index) => {
    if (columns.has(`${Math.floor(cell.x / HEATMAP_VOXEL_CM)},${Math.floor(cell.z / HEATMAP_VOXEL_CM)}`)) ground.add(index);
  });
  return { ground, volume };
}
