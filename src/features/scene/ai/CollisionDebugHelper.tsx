import * as THREE from 'three';
import { useRef, useEffect } from 'react';
import { useFrame } from '@react-three/fiber';
import { useSceneStore } from '../store/useSceneStore';
import { actorRadius } from './agent/agentAvoidance';
import { cameraState } from '../cameraState';
import { architectureObstacles } from './navigation/architecture';
import { furnitureObstacles, getObstacleRevision, navigationDebug, getAgentProfile, hasAgentProfile, wallClearance } from './navigation/obstacles';
import { doorKeys, getNavigationGraph } from './navigation/service';
import { doorPolygon, doorCollisionState } from '../doorObstacles';
import { inflate, type Point } from './navigation/geometry';
import { NAVIGATION_COMFORT_COLOR } from './navigation/comfort';
import { NavigationPending } from './navigation/navigationScope';

const colors = {
  obstacle: '#ff9100', door: '#e040fb', forbidden: '#ff3d00', comfort: NAVIGATION_COMFORT_COLOR,
  body: '#ffffff', actor: '#00e5ff', route: '#00e676', error: '#ff1744',
};
type Color = keyof typeof colors;
type Outline = [color: Color, points: Point[], loop?: boolean];

function clearLines(group: THREE.Group): void {
  for (const child of [...group.children]) {
    const line = child as THREE.LineSegments<THREE.BufferGeometry, THREE.LineBasicMaterial>;
    line.geometry.dispose();
    line.material.dispose();
    group.remove(line);
  }
}

function drawLines(group: THREE.Group, outlines: Outline[]): void {
  clearLines(group);
  const byColor = new Map<Color, THREE.Vector3[]>();
  for (const [color, points, loop = true] of outlines) {
    const vertices = byColor.get(color) ?? [];
    byColor.set(color, vertices);
    for (let i = 0; i < points.length - (loop ? 0 : 1); i++) {
      const a = points[i], b = points[(i + 1) % points.length];
      vertices.push(new THREE.Vector3(a.x, 1, a.z), new THREE.Vector3(b.x, 1, b.z));
    }
  }
  for (const [color, vertices] of byColor) {
    const geometry = new THREE.BufferGeometry().setFromPoints(vertices);
    const material = new THREE.LineBasicMaterial({ color: colors[color], depthTest: false, depthWrite: false, transparent: true, opacity: 0.8 });
    const line = new THREE.LineSegments(geometry, material);
    line.renderOrder = 99990;
    group.add(line);
  }
}

export function CollisionDebugLegend({ furniture, actors, npcCollisions }: { furniture: boolean; actors: boolean; npcCollisions: boolean }) {
  const keys: [Color, string][] = [];
  if (furniture) keys.push(['obstacle', 'Murs et objets'], ['door', 'Battants (pose actuelle)'], ['forbidden', 'Limites du trajet du Sim sélectionné'], ['comfort', 'Confort de trajet']);
  if (actors) keys.push(['body', 'Marge de navigation aux murs']);
  if (actors && npcCollisions) keys.push(['actor', 'Empreinte inter-PNJ']);
  if (furniture || actors) keys.push(['route', 'Trajet du Sim sélectionné'], ['error', 'Destination bloquée']);
  return <ul className="list-unstyled small mb-0">
    {keys.map(([color, label]) => <li key={color}><span aria-hidden="true" className="me-2" style={{ color: colors[color] }}>━</span>{label}</li>)}
  </ul>;
}

export function CollisionDebugHelper() {
  const fixed = useRef<THREE.Group>(null!);
  const live = useRef<THREE.Group>(null!);
  const last = useRef<{ fixedKey?: string; liveKey?: string; graph?: ReturnType<typeof getNavigationGraph> }>({});

  useEffect(() => {
    const groups = [fixed.current, live.current];
    return () => {
      groups.forEach(clearLines);
      last.current = {};
    };
  }, []);

  useFrame(() => {
    const { layers, activeSimId } = useSceneStore.getState();
    const furniture = layers.debugFurnitureCollisions;
    const actors = layers.debugNpcCollisions;
    let graph: ReturnType<typeof getNavigationGraph> | undefined;
    if (furniture && hasAgentProfile(activeSimId)) {
      try { graph = getNavigationGraph(getAgentProfile(activeSimId), undefined, true); }
      catch (error) { if (!(error instanceof NavigationPending)) throw error; }
    }

    const fixedKey = JSON.stringify([furniture, getObstacleRevision(), architectureObstacles.length]);
    if (last.current.fixedKey !== fixedKey || last.current.graph !== graph) {
      const outlines: Outline[] = [];
      if (furniture) {
        for (const obstacle of [...architectureObstacles, ...furnitureObstacles.values()]) outlines.push(['obstacle', obstacle.polygon]);
        for (const ring of graph?.comfort?.obstacles.flat() ?? []) outlines.push(['comfort', ring]);
        for (const ring of graph?.obstacles.flat() ?? []) outlines.push(['forbidden', ring]);
      }
      drawLines(fixed.current, outlines);
      last.current.fixedKey = fixedKey;
      last.current.graph = graph;
    }

    const positions = actors ? Object.entries(cameraState.positions).flatMap(([id, { x, z }]) => {
      if (!hasAgentProfile(id)) return [];
      const profile = getAgentProfile(id);
      return [{ x, z, body: wallClearance(profile), avoidance: actorRadius(profile) }];
    }) : [];
    const angles = furniture ? doorKeys.map(key => doorCollisionState[key].angle) : [];
    const route = navigationDebug.get(activeSimId);
    const liveKey = JSON.stringify([positions, layers.npcCollisions, angles, route]);
    if (last.current.liveKey !== liveKey) {
      const outlines: Outline[] = [];
      angles.forEach((angle, index) => outlines.push(['door', doorPolygon(doorKeys[index], angle)]));
      for (const { body, avoidance, x, z } of positions) {
        const center = [{ x, z }];
        outlines.push(['body', inflate(center, body)]);
        if (layers.npcCollisions) outlines.push(['actor', inflate(center, avoidance)]);
      }
      if (route?.path.length) outlines.push(['route', route.path, false]);
      if (route?.error) outlines.push(['error', inflate([route.target], 1)]);
      drawLines(live.current, outlines);
      last.current.liveKey = liveKey;
    }
  });

  return <group name="navigation-debug">
    <group ref={fixed} />
    <group ref={live} />
  </group>;
}
