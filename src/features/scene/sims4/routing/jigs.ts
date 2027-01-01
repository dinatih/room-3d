import { insideObstacle, pointInRing, rectangle, segmentFree, type Point, type Polygon } from './geometry';

export interface JigReservation {
  id: string;
  center: Point;
  width: number;
  depth: number;
  rotationY?: number;
  participants: readonly string[];
  polygon: Polygon;
}

export interface JigSpec {
  id: string;
  center: Point;
  width: number;
  depth: number;
  rotationY?: number;
  participants: readonly string[];
}

function polygonCenter(polygon: Polygon): Point {
  const n = polygon.length;
  return {
    x: polygon.reduce((sum, p) => sum + p.x, 0) / n,
    z: polygon.reduce((sum, p) => sum + p.z, 0) / n,
  };
}

function polygonsOverlap(a: Polygon, b: Polygon): boolean {
  // Identical or concentric rectangles have no strictly interior vertices on each other's edges.
  if (pointInRing(polygonCenter(a), b) || pointInRing(polygonCenter(b), a)) return true;
  if (a.some(point => pointInRing(point, b))) return true;
  if (b.some(point => pointInRing(point, a))) return true;
  const obstacleB: Polygon[][] = [[b]];
  for (let i = 0; i < a.length; i++) {
    const start = a[i];
    const end = a[(i + 1) % a.length];
    if (!segmentFree(start, end, obstacleB)) return true;
  }
  return false;
}

export function createJigReservationManager() {
  const jigs = new Map<string, JigReservation>();

  const buildPolygon = (spec: Pick<JigSpec, 'center' | 'width' | 'depth' | 'rotationY'>): Polygon =>
    rectangle(spec.center.x, spec.center.z, spec.width, spec.depth, spec.rotationY ?? 0);

  return {
    active(): JigReservation[] {
      return [...jigs.values()];
    },
    get(id: string): JigReservation | undefined {
      return jigs.get(id);
    },
    canPlace(
      spec: Pick<JigSpec, 'center' | 'width' | 'depth' | 'rotationY'>,
      options?: { ignoreId?: string; staticObstacles?: Polygon[][] },
    ): boolean {
      const polygon = buildPolygon(spec);
      if (options?.staticObstacles?.length) {
        if (polygon.some(point => insideObstacle(point, options.staticObstacles!))) return false;
        if (options.staticObstacles.some(([outer]) => outer?.some(point => pointInRing(point, polygon)))) return false;
        for (let i = 0; i < polygon.length; i++) {
          if (!segmentFree(polygon[i], polygon[(i + 1) % polygon.length], options.staticObstacles)) return false;
        }
      }
      for (const existing of jigs.values()) {
        if (existing.id === options?.ignoreId) continue;
        if (polygonsOverlap(polygon, existing.polygon)) return false;
      }
      return true;
    },
    reserve(spec: JigSpec, staticObstacles?: Polygon[][]): JigReservation | undefined {
      if (!this.canPlace(spec, { ignoreId: spec.id, staticObstacles })) return undefined;
      const reservation: JigReservation = {
        ...spec,
        participants: [...spec.participants],
        polygon: buildPolygon(spec),
      };
      jigs.set(spec.id, reservation);
      return reservation;
    },
    release(id: string): boolean {
      return jigs.delete(id);
    },
    releaseActor(actorId: string): string[] {
      const removed: string[] = [];
      for (const [id, jig] of jigs) {
        if (jig.participants.includes(actorId)) {
          jigs.delete(id);
          removed.push(id);
        }
      }
      return removed;
    },
    isPointInsideOtherJig(point: Point, actorId?: string): boolean {
      for (const jig of jigs.values()) {
        if (actorId && jig.participants.includes(actorId)) continue;
        if (pointInRing(point, jig.polygon)) return true;
      }
      return false;
    },
  };
}

export type JigReservationManager = ReturnType<typeof createJigReservationManager>;
