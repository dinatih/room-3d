import { NEIGHBOR_OFFSETS } from '../environmentData';
import { WALL_H } from '../wallData';

/** Shared with the actual slab geometry; X/Z coordinates in centimetres. */
export const SLAB_FOOTPRINT: [number, number][] = [
  [-20, -30], [316, -30], [316, -230], [326, -230],
  [326, -220], [326, 547.77], [-20, 747.53],
];
export const CEILING_Y = WALL_H - 1;
export const CEILING_CANOPY = { x: 300 - 235 / 2 + 16, z: -30 - 75, width: 235, depth: 150, height: 20 };

function isInsideSlab(x: number, z: number) {
  let inside = false;
  for (let i = 0, j = SLAB_FOOTPRINT.length - 1; i < SLAB_FOOTPRINT.length; j = i++) {
    const [xi, zi] = SLAB_FOOTPRINT[i], [xj, zj] = SLAB_FOOTPRINT[j];
    if ((zi > z) !== (zj > z) && x < (xj - xi) * (z - zi) / (zj - zi) + xi) inside = !inside;
  }
  return inside;
}

export function roofHeightAt(x: number, z: number, includeNeighbors = false) {
  const canopy = CEILING_CANOPY;
  if (Math.abs(x - canopy.x) <= canopy.width / 2 && Math.abs(z - canopy.z) <= canopy.depth / 2) return CEILING_Y + canopy.height;
  if (isInsideSlab(x, z)) return CEILING_Y;
  if (includeNeighbors && NEIGHBOR_OFFSETS.some(offset => isInsideSlab(x - offset.x, z - offset.z))) return CEILING_Y;
  return 0;
}

export const roofHeightGLSL = `
  float roofHeightAt(vec2 xz) {
    const vec4 canopy = vec4(${[
      CEILING_CANOPY.x, CEILING_CANOPY.z, CEILING_CANOPY.width / 2, CEILING_CANOPY.depth / 2,
    ].map(value => value.toFixed(2)).join(', ')});
    if (all(lessThanEqual(abs(xz - canopy.xy), canopy.zw))) {
      return ${(CEILING_Y + CEILING_CANOPY.height).toFixed(2)};
    }

    const vec2 slab[${SLAB_FOOTPRINT.length}] = vec2[](
      ${SLAB_FOOTPRINT.map(([x, z]) => `vec2(${x.toFixed(2)}, ${z.toFixed(2)})`).join(', ')}
    );
    bool inside = false;
    for (int i = 0, j = ${SLAB_FOOTPRINT.length - 1}; i < ${SLAB_FOOTPRINT.length}; j = i++) {
      vec2 a = slab[i], b = slab[j];
      if ((a.y > xz.y) != (b.y > xz.y) && xz.x < (b.x - a.x) * (xz.y - a.y) / (b.y - a.y) + a.x) {
        inside = !inside;
      }
    }
    return inside ? ${CEILING_Y.toFixed(2)} : 0.0;
  }
`;
