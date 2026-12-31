import * as THREE from 'three';
import { useRef, useEffect } from 'react';
import { useFrame } from '@react-three/fiber';
import { useSceneStore } from '../../store/useSceneStore';
import { actorRadius } from './avoidance';
import { cameraState } from '../../cameraState';
import { architectureObstacles } from './architecture';
import { furnitureObstacles, getObstacleRevision, isSolidObstacle, navigationDebug, getSimProfile, hasSimProfile, wallClearance } from './obstacles';
import { doorKeys, getNavigationGraph, getStaticDoorObstacles } from './routeService';
import { DOOR_CONFIGS } from '../../doorObstacles';
import { inflate, type Point, type Polygon } from './geometry';
import { RoutingPending } from './routingScope';

const colors = {
  navmesh: '#00bfa5',
  obstacle: '#ff9100',
  soft: '#fdd835',
  portal: '#e040fb',
  portalBlocked: '#ff1744',
  body: '#ffffff',
  actor: '#00e5ff',
  route: '#00e676',
  error: '#ff1744',
};
type Color = keyof typeof colors;
type Outline = [color: Color, points: Point[], loop?: boolean, y?: number, alwaysOnTop?: boolean];
type Fill = [color: Color, polygon: Polygon, y: number, opacity: number];

function clearGroup(group: THREE.Group): void {
  for (const child of [...group.children]) {
    const obj = child as THREE.Mesh | THREE.LineSegments;
    obj.geometry.dispose();
    if (Array.isArray(obj.material)) obj.material.forEach(m => m.dispose());
    else obj.material.dispose();
    group.remove(obj);
  }
}

function drawLines(group: THREE.Group, outlines: Outline[]): void {
  const byBucket = new Map<string, { color: Color; alwaysOnTop: boolean; vertices: THREE.Vector3[] }>();
  for (const [color, points, loop = true, y = 1.2, alwaysOnTop = false] of outlines) {
    const bucketKey = `${color}:${alwaysOnTop ? 1 : 0}`;
    let bucket = byBucket.get(bucketKey);
    if (!bucket) { bucket = { color, alwaysOnTop, vertices: [] }; byBucket.set(bucketKey, bucket); }
    for (let i = 0; i < points.length - (loop ? 0 : 1); i++) {
      const a = points[i], b = points[(i + 1) % points.length];
      bucket.vertices.push(new THREE.Vector3(a.x, y, a.z), new THREE.Vector3(b.x, y, b.z));
    }
  }
  for (const { color, alwaysOnTop, vertices } of byBucket.values()) {
    const geometry = new THREE.BufferGeometry().setFromPoints(vertices);
    const material = new THREE.LineBasicMaterial({
      color: colors[color],
      depthTest: !alwaysOnTop,
      depthWrite: false,
      transparent: true,
      opacity: alwaysOnTop ? 0.95 : 0.85,
    });
    const line = new THREE.LineSegments(geometry, material);
    line.renderOrder = alwaysOnTop ? 99995 : 99990;
    group.add(line);
  }
}

function drawFills(group: THREE.Group, fills: Fill[]): void {
  const byBucket = new Map<string, { color: Color; opacity: number; positions: number[] }>();
  for (const [color, polygon, y, opacity] of fills) {
    if (polygon.length < 3) continue;
    const key = `${color}:${opacity}`;
    let bucket = byBucket.get(key);
    if (!bucket) { bucket = { color, opacity, positions: [] }; byBucket.set(key, bucket); }
    const contour = polygon.map(p => new THREE.Vector2(p.x, p.z));
    const triangles = THREE.ShapeUtils.triangulateShape(contour, []);
    for (const [i0, i1, i2] of triangles) {
      const a = polygon[i0], b = polygon[i1], c = polygon[i2];
      bucket.positions.push(a.x, y, a.z, b.x, y, b.z, c.x, y, c.z);
    }
  }
  for (const { color, opacity, positions } of byBucket.values()) {
    if (!positions.length) continue;
    const geometry = new THREE.BufferGeometry();
    geometry.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
    const material = new THREE.MeshBasicMaterial({
      color: colors[color],
      side: THREE.DoubleSide,
      transparent: true,
      opacity,
      depthWrite: false,
      depthTest: true,
    });
    const mesh = new THREE.Mesh(geometry, material);
    mesh.renderOrder = 99980;
    group.add(mesh);
  }
}

export function RoutingDebugLegend({ furniture, actors, npcCollisions }: { furniture: boolean; actors: boolean; npcCollisions: boolean }) {
  const keys: [Color, string][] = [];
  if (furniture) {
    keys.push(
      ['navmesh', 'Surface praticable (NavMesh)'],
      ['obstacle', 'Empreintes solides (murs et meubles)'],
      ['soft', 'Empreintes souples (franchissables)'],
      ['portal', 'Portails ouverts (portes)'],
      ['portalBlocked', 'Portail condamné / volet fermé'],
    );
  }
  if (actors) keys.push(['body', 'Marge épaules / murs']);
  if (actors && npcCollisions) keys.push(['actor', 'Rayon corps réel inter-PNJ']);
  if (furniture || actors) keys.push(['route', 'Trajet du Sim sélectionné'], ['error', 'Destination bloquée']);
  return <ul className="list-unstyled small mb-0">
    {keys.map(([color, label]) => <li key={color}><span aria-hidden="true" className="me-2" style={{ color: colors[color] }}>━</span>{label}</li>)}
  </ul>;
}

export function RoutingDebugHelper() {
  const fixed = useRef<THREE.Group>(null!);
  const live = useRef<THREE.Group>(null!);
  const last = useRef<{ fixedKey?: string; liveKey?: string; graph?: ReturnType<typeof getNavigationGraph> }>({});

  useEffect(() => {
    const groups = [fixed.current, live.current];
    return () => {
      groups.forEach(clearGroup);
      last.current = {};
    };
  }, []);

  useFrame(() => {
    const { layers, activeSimId } = useSceneStore.getState();
    const furniture = layers.debugFurnitureCollisions;
    const actors = layers.debugNpcCollisions;
    const profile = hasSimProfile(activeSimId) ? getSimProfile(activeSimId) : undefined;
    let graph: ReturnType<typeof getNavigationGraph> | undefined;
    if (furniture && profile) {
      try { graph = getNavigationGraph(profile, true); }
      catch (error) { if (!(error instanceof RoutingPending)) throw error; }
    }

    const staticDoorKey = profile && furniture
      ? (() => {
          const s = getStaticDoorObstacles(profile);
          return `${s.shutterBlocked}:${s.blockedDoors.join(',')}`;
        })()
      : '';
    const fixedKey = JSON.stringify([furniture, getObstacleRevision(), architectureObstacles.length, staticDoorKey]);
    if (last.current.fixedKey !== fixedKey || last.current.graph !== graph) {
      clearGroup(fixed.current);
      const outlines: Outline[] = [];
      const fills: Fill[] = [];
      if (furniture) {
        // Walkable NavMesh cells (subtle floor overlay).
        for (const cell of graph?.cells ?? []) {
          fills.push(['navmesh', cell.points, 0.5, 0.1]);
        }
        // Raw authored / measured footprints (filled + crisp contour).
        for (const obstacle of architectureObstacles) {
          outlines.push(['obstacle', obstacle.polygon, true, 1.0]);
          fills.push(['obstacle', obstacle.polygon, 0.8, 0.12]);
        }
        for (const obstacle of furnitureObstacles.values()) {
          if (isSolidObstacle(obstacle)) {
            outlines.push(['obstacle', obstacle.polygon, true, 1.1]);
            fills.push(['obstacle', obstacle.polygon, 0.9, 0.2]);
          } else {
            outlines.push(['soft', obstacle.polygon, true, 1.1]);
            fills.push(['soft', obstacle.polygon, 0.9, 0.12]);
          }
        }
        // Door portals: magenta bar for openable portal, red if physically blocked.
        const blockedInfo = profile ? getStaticDoorObstacles(profile) : { shutterBlocked: false, blockedDoors: [] as string[] };
        const blockedSet = new Set<string>(blockedInfo.blockedDoors);
        if (blockedInfo.shutterBlocked) { blockedSet.add('glassLeft'); blockedSet.add('glassRight'); }
        for (const key of doorKeys) {
          const d = DOOR_CONFIGS[key];
          const p0 = d.pivot;
          const p1 = { x: d.pivot.x + d.closedDir.x * d.length, z: d.pivot.z + d.closedDir.z * d.length };
          const color: Color = blockedSet.has(key) ? 'portalBlocked' : 'portal';
          outlines.push([color, [p0, p1], false, 2.0, true]);
        }
      }
      drawFills(fixed.current, fills);
      drawLines(fixed.current, outlines);
      last.current.fixedKey = fixedKey;
      last.current.graph = graph;
    }

    const positions = actors ? Object.entries(cameraState.positions).flatMap(([id, { x, z }]) => {
      if (!hasSimProfile(id)) return [];
      const p = getSimProfile(id);
      return [{ x, z, body: wallClearance(p), avoidance: actorRadius(p) }];
    }) : [];
    const route = navigationDebug.get(activeSimId);
    const liveKey = JSON.stringify([positions, layers.npcCollisions, route]);
    if (last.current.liveKey !== liveKey) {
      clearGroup(live.current);
      const outlines: Outline[] = [];
      const fills: Fill[] = [];
      for (const { body, avoidance, x, z } of positions) {
        const center = [{ x, z }];
        outlines.push(['body', inflate(center, body), true, 1.6]);
        if (layers.npcCollisions) {
          const disc = inflate(center, avoidance);
          outlines.push(['actor', disc, true, 1.8]);
          fills.push(['actor', disc, 1.4, 0.22]);
        }
      }
      if (route?.path.length) outlines.push(['route', route.path, false, 2.6, true]);
      if (route?.error) outlines.push(['error', inflate([route.target], 6), true, 2.8, true]);
      drawFills(live.current, fills);
      drawLines(live.current, outlines);
      last.current.liveKey = liveKey;
    }
  });

  return <group name="navigation-debug">
    <group ref={fixed} />
    <group ref={live} />
  </group>;
}
