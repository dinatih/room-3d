import polygonClipping from 'polygon-clipping';

export interface Point { x: number; z: number }
export type Polygon = Point[];
export const GEOMETRY_EPSILON = 1e-7;
/** Maximum error of the conservative circular clearance approximation, in cm. */
export const CLEARANCE_ERROR = 1;
/** Boolean operations require coincident CAD edges to share the same numeric coordinates. */
export const BOOLEAN_PRECISION = 1e-5;
// Divide by an integer scale so exact CAD coordinates (e.g. 10.75) stay exact.
const snap = (n: number) => Math.round(n / BOOLEAN_PRECISION) / Math.round(1 / BOOLEAN_PRECISION);
export const distance = (a: Point, b: Point) => Math.hypot(a.x - b.x, a.z - b.z);
export function projectToSegment(p: Point, a: Point, b: Point): Point {
  const dx = b.x - a.x, dz = b.z - a.z;
  const lengthSquared = dx * dx + dz * dz;
  const t = lengthSquared === 0 ? 0 : Math.max(0, Math.min(1, ((p.x - a.x) * dx + (p.z - a.z) * dz) / lengthSquared));
  return { x: a.x + dx * t, z: a.z + dz * t };
}
const cross = (a: Point, b: Point, c: Point) => (b.x - a.x) * (c.z - a.z) - (b.z - a.z) * (c.x - a.x);
const ringBounds = new WeakMap<Polygon, { minX: number; maxX: number; minZ: number; maxZ: number }>();
function bounds(ring: Polygon) {
  let result = ringBounds.get(ring);
  if (!result) {
    result = { minX: Math.min(...ring.map(p => p.x)), maxX: Math.max(...ring.map(p => p.x)), minZ: Math.min(...ring.map(p => p.z)), maxZ: Math.max(...ring.map(p => p.z)) };
    ringBounds.set(ring, result);
  }
  return result;
}

export function convexHull(points: Point[]): Polygon {
  const sorted = [...points].sort((a, b) => a.x - b.x || a.z - b.z);
  const half = (vertices: Point[]) => {
    const result: Point[] = [];
    for (const p of vertices) {
      while (result.length >= 2 && cross(result[result.length - 2], result[result.length - 1], p) <= GEOMETRY_EPSILON) result.pop();
      result.push(p);
    }
    return result;
  };
  const lower = half(sorted), upper = half(sorted.reverse());
  return [...lower.slice(0, -1), ...upper.slice(0, -1)];
}

export function rectangle(x: number, z: number, w: number, d: number, ry = 0): Polygon {
  const c = Math.cos(ry), s = Math.sin(ry);
  return [[-w / 2, -d / 2], [w / 2, -d / 2], [w / 2, d / 2], [-w / 2, d / 2]]
    .map(([px, pz]) => ({ x: x + c * px + s * pz, z: z - s * px + c * pz }));
}

export function circleFootprint(radius: number, segments = 12): Polygon {
  return Array.from({ length: segments }, (_, i) => {
    const angle = (i / segments) * Math.PI * 2;
    return { x: Math.cos(angle) * radius, z: Math.sin(angle) * radius };
  });
}

/** Rounded rectangle footprint centred at local origin (width along X, length along Z). */
export function stadiumFootprint(width: number, length: number, cornerRadius: number, segmentsPerCorner = 4): Polygon {
  const r = Math.min(cornerRadius, width / 2, length / 2);
  if (r <= GEOMETRY_EPSILON) return rectangle(0, 0, width, length);
  const hx = width / 2 - r;
  const hz = length / 2 - r;
  const corners: [number, number, number][] = [
    [hx, hz, 0],
    [-hx, hz, Math.PI / 2],
    [-hx, -hz, Math.PI],
    [hx, -hz, (3 * Math.PI) / 2],
  ];
  const points: Polygon = [];
  for (const [cx, cz, startAngle] of corners) {
    for (let i = 0; i <= segmentsPerCorner; i++) {
      // Skip duplicate point when adjacent straight edge has zero length (full semicircle ends).
      if (i === 0 && points.length > 0) {
        const last = points[points.length - 1];
        const nx = cx + Math.cos(startAngle) * r;
        const nz = cz + Math.sin(startAngle) * r;
        if (Math.hypot(nx - last.x, nz - last.z) <= GEOMETRY_EPSILON) continue;
      }
      const angle = startAngle + (i / segmentsPerCorner) * (Math.PI / 2);
      points.push({ x: cx + Math.cos(angle) * r, z: cz + Math.sin(angle) * r });
    }
  }
  const first = points[0], last = points[points.length - 1];
  if (points.length > 1 && Math.hypot(first.x - last.x, first.z - last.z) <= GEOMETRY_EPSILON) points.pop();
  return points;
}

export function inflate(polygon: Polygon, radius: number, maxError = CLEARANCE_ERROR): Polygon {
  if (radius === 0) return polygon;
  // Opposite offsets keep the same clearance when actor and obstacle swap sides.
  const count = 2 * Math.ceil(Math.PI / (2 * Math.acos(radius / (radius + maxError))));
  const circumradius = radius / Math.cos(Math.PI / count);
  const offsets = Array.from({ length: count }, (_, i) => ({ x: circumradius * Math.cos(2 * Math.PI * i / count), z: circumradius * Math.sin(2 * Math.PI * i / count) }));
  return convexHull(polygon.flatMap(p => offsets.map(o => ({ x: snap(p.x + o.x), z: snap(p.z + o.z) }))));
}

export function pointInRing(p: Point, ring: Polygon): boolean {
  const box = bounds(ring);
  if (p.x < box.minX || p.x > box.maxX || p.z < box.minZ || p.z > box.maxZ) return false;
  let inside = false;
  for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) {
    const a = ring[j], b = ring[i];
    if (Math.abs(cross(a, b, p)) <= GEOMETRY_EPSILON && p.x >= Math.min(a.x, b.x) - GEOMETRY_EPSILON && p.x <= Math.max(a.x, b.x) + GEOMETRY_EPSILON && p.z >= Math.min(a.z, b.z) - GEOMETRY_EPSILON && p.z <= Math.max(a.z, b.z) + GEOMETRY_EPSILON) return false;
    if ((a.z > p.z) !== (b.z > p.z) && p.x < (b.x - a.x) * (p.z - a.z) / (b.z - a.z) + a.x) inside = !inside;
  }
  return inside;
}

/** Rings keep their holes: a courtyard enclosed by obstacles must remain free. */
export function union(polygons: Polygon[]): Polygon[][] {
  return mergeObstacles(polygons.map(p => [p]));
}

/** Integer input coordinates keep coincident edges stable during the sweep-line union. */
export function mergeObstacles(obstacles: Polygon[][]): Polygon[][] {
  if (!obstacles.length) return [];
  const scale = Math.round(1 / BOOLEAN_PRECISION);
  const inputs = obstacles.map(rings => rings.map(r => r.map(v => [Math.round(v.x * scale), Math.round(v.z * scale)] as [number, number])));
  return polygonClipping.union(inputs[0], ...inputs.slice(1)).map(p => p.map(r => r.slice(0, -1).map(([x, z]) => ({ x: x / scale, z: z / scale }))));
}

export function insideObstacle(p: Point, obstacles: Polygon[][]): boolean {
  return obstacles.some(rings => {
    if (!pointInRing(p, rings[0])) return false;
    return !rings.slice(1).some(hole => {
      if (pointInRing(p, hole)) return true;
      return hole.some((a, i) => {
        const b = hole[(i + 1) % hole.length];
        return Math.abs(cross(a, b, p)) <= GEOMETRY_EPSILON && p.x >= Math.min(a.x, b.x) - GEOMETRY_EPSILON && p.x <= Math.max(a.x, b.x) + GEOMETRY_EPSILON && p.z >= Math.min(a.z, b.z) - GEOMETRY_EPSILON && p.z <= Math.max(a.z, b.z) + GEOMETRY_EPSILON;
      });
    });
  });
}

export function segmentFree(a: Point, b: Point, obstacles: Polygon[][], endpointsFree = false): boolean {
  const minX = Math.min(a.x, b.x), maxX = Math.max(a.x, b.x), minZ = Math.min(a.z, b.z), maxZ = Math.max(a.z, b.z);
  // An obstacle outside the segment's bounds cannot contain an endpoint or
  // any interval sample either. Keep holes with their outer contour.
  const nearby = obstacles.filter(rings => {
    const box = bounds(rings[0]);
    return maxX >= box.minX && minX <= box.maxX && maxZ >= box.minZ && minZ <= box.maxZ;
  });
  if (!endpointsFree && (insideObstacle(a, nearby) || insideObstacle(b, nearby))) return false;
  const ts = [0, 1];
  const dx = b.x - a.x, dz = b.z - a.z;
  const endpointTolerance = GEOMETRY_EPSILON / Math.max(GEOMETRY_EPSILON, distance(a, b));
  for (const rings of nearby) for (const ring of rings) {
    const box = bounds(ring);
    if (maxX < box.minX || minX > box.maxX || maxZ < box.minZ || minZ > box.maxZ) continue;
    for (let i = 0; i < ring.length; i++) {
    const c = ring[i], d = ring[(i + 1) % ring.length];
    const ex = d.x - c.x, ez = d.z - c.z;
    const denominator = dx * ez - dz * ex;
    if (Math.abs(denominator) <= GEOMETRY_EPSILON) continue;
    const t = ((c.x - a.x) * ez - (c.z - a.z) * ex) / denominator;
    const u = ((c.x - a.x) * dz - (c.z - a.z) * dx) / denominator;
    if (t > endpointTolerance && t < 1 - endpointTolerance && u >= 0 && u <= 1) {
      const vertexTolerance = GEOMETRY_EPSILON / Math.max(GEOMETRY_EPSILON, distance(c, d));
      // Near-parallel intersections amplify rounding at boundary endpoints.
      // Use the same boundary classification as pointInRing before rejecting.
      if (u > vertexTolerance && u < 1 - vertexTolerance
        && Math.abs(cross(c, d, a)) > GEOMETRY_EPSILON && Math.abs(cross(c, d, b)) > GEOMETRY_EPSILON) return false;
      ts.push(t);
    }
    }
  }
  ts.sort((x, y) => x - y);
  for (let i = 1; i < ts.length; i++) {
    const t = (ts[i - 1] + ts[i]) / 2;
    if (insideObstacle({ x: a.x + dx * t, z: a.z + dz * t }, nearby)) return false;
  }
  return true;
}

export class VisibilityGraph {
  readonly vertices: Point[];
  private corners: { previous: Point; next: Point; convex: boolean }[];
  private edges = new Map<number, { to: number; cost: number }[]>();
  constructor(readonly obstacles: Polygon[][]) {
    this.vertices = obstacles.flat(2);
    this.corners = obstacles.flatMap(rings => rings.flatMap(ring => ring.map((point, i) => {
      const previous = ring[(i + ring.length - 1) % ring.length], next = ring[(i + 1) % ring.length];
      return { previous, next, convex: cross(previous, point, next) > GEOMETRY_EPSILON };
    })));
  }
  private tangent(index: number, target: Point): boolean {
    const { previous, next, convex } = this.corners[index];
    if (!convex) return false;
    const a = cross(this.vertices[index], previous, target), b = cross(this.vertices[index], next, target);
    // A shortest path can only turn at a convex obstacle corner, along a tangent.
    // Rays between the two boundary directions can always be shortened past it.
    return !((a > GEOMETRY_EPSILON && b < -GEOMETRY_EPSILON) || (a < -GEOMETRY_EPSILON && b > GEOMETRY_EPSILON));
  }
  private neighbors(index: number) {
    let edges = this.edges.get(index);
    if (!edges) {
      edges = [];
      for (let i = 0; i < this.vertices.length; i++) {
        if (i !== index && this.tangent(index, this.vertices[i]) && this.tangent(i, this.vertices[index]) && segmentFree(this.vertices[index], this.vertices[i], this.obstacles, true)) edges.push({ to: i, cost: distance(this.vertices[index], this.vertices[i]) });
      }
      this.edges.set(index, edges);
    }
    return edges;
  }
  canReach(start: Point, target: Point): boolean {
    if (![start.x, start.z, target.x, target.z].every(Number.isFinite)) throw new Error('Non-finite navigation coordinates');
    if (insideObstacle(start, this.obstacles) || insideObstacle(target, this.obstacles)) return false;
    if (segmentFree(start, target, this.obstacles, true)) return true;
    // Explore the same tangent connections as find(), but stop at the first
    // feasible route. Approach selection needs no shortest-path costs, parents
    // or reconstructed path, nor every connection to the destination upfront.
    const visited = new Uint8Array(this.vertices.length);
    const open: number[] = [];
    const enqueue = (index: number) => {
      if (!visited[index]) { visited[index] = 1; open.push(index); }
    };
    for (let i = 0; i < this.vertices.length; i++) {
      if (this.tangent(i, start) && segmentFree(start, this.vertices[i], this.obstacles, true)) enqueue(i);
    }
    while (open.length) {
      // Distance only orders exploration; it never rejects a connection.
      let nearest = 0;
      for (let i = 1; i < open.length; i++) {
        if (distance(this.vertices[open[i]], target) < distance(this.vertices[open[nearest]], target)) nearest = i;
      }
      const current = open[nearest];
      open[nearest] = open[open.length - 1]; open.pop();
      if (this.tangent(current, target) && segmentFree(this.vertices[current], target, this.obstacles, true)) return true;
      for (const edge of this.neighbors(current)) enqueue(edge.to);
    }
    return false;
  }
  find(start: Point, target: Point): Point[] | null {
    if (![start.x, start.z, target.x, target.z].every(Number.isFinite)) throw new Error('Non-finite navigation coordinates');
    if (insideObstacle(start, this.obstacles) || insideObstacle(target, this.obstacles)) return null;
    if (start.x === target.x && start.z === target.z) return [target];
    if (segmentFree(start, target, this.obstacles, true)) return [target];
    const nodes = [...this.vertices, start, target];
    const startIndex = nodes.length - 2, targetIndex = nodes.length - 1;
    const endpointEdges = new Map<number, { to: number; cost: number }[]>();
    const endConnections = new Map<number, { to: number; cost: number }[]>();
    for (const endpoint of [startIndex, targetIndex]) for (let i = 0; i < this.vertices.length; i++) {
      if (!this.tangent(i, nodes[endpoint]) || !segmentFree(nodes[endpoint], nodes[i], this.obstacles, true)) continue;
      const cost = distance(nodes[endpoint], nodes[i]);
      const edges = endpointEdges.get(endpoint) ?? [];
      edges.push({ to: i, cost }); endpointEdges.set(endpoint, edges);
      const connections = endConnections.get(i) ?? [];
      connections.push({ to: endpoint, cost }); endConnections.set(i, connections);
    }
    const open = new Set([startIndex]);
    const costs = new Map([[startIndex, 0]]), parents = new Map<number, number>();
    while (open.size) {
      const current = [...open].reduce((a, b) => (costs.get(a)! + distance(nodes[a], target) <= costs.get(b)! + distance(nodes[b], target) ? a : b));
      if (current === targetIndex) {
        const result: Point[] = [target];
        let index = current;
        while (parents.get(index) !== startIndex) {
          index = parents.get(index)!;
          result.unshift(nodes[index]);
        }
        return result;
      }
      open.delete(current);
      for (const { to, cost } of (current >= startIndex ? endpointEdges.get(current) ?? [] : [...this.neighbors(current), ...(endConnections.get(current) ?? [])])) {
        const candidate = costs.get(current)! + cost;
        if (candidate >= (costs.get(to) ?? Infinity)) continue;
        costs.set(to, candidate);
        parents.set(to, current);
        open.add(to);
      }
    }
    return null;
  }
}
