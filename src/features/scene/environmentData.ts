import { DiagWall } from './wallData';

/** Shared geometry for rendering and ground navigation (centimetres). */
export const NEIGHBOR_OFFSETS = [
  { x: -346, z: 199.76 },
  { x: 346, z: -199.76 },
] as const;
export const EXTERIOR_CORRIDOR = { width: 120 };
export const GARDEN_FRONT_WALL = { x: 150, z: -786.33 };

/** Shared with the actual slab geometry; X/Z coordinates in centimetres. */
export const SLAB_FOOTPRINT: [number, number][] = [
  [-20, -30], [316, -30], [316, -230], [326, -230],
  [326, -220], [326, 547.77], [-20, 747.53],
];
const trackHalfWidth = EXTERIOR_CORRIDOR.width / 2;
const facadeCenter = DiagWall.p(DiagWall.len / 2);
const gardenTrackCenter = {
  x: GARDEN_FRONT_WALL.x + DiagWall.cos * trackHalfWidth,
  z: GARDEN_FRONT_WALL.z - DiagWall.sin * trackHalfWidth,
};

const grassMargin = 35;
const [eglantineOffset, damienOffset] = NEIGHBOR_OFFSETS;
const eglantineWestX = eglantineOffset.x + Math.min(...SLAB_FOOTPRINT.map(([x]) => x));
const damienEastX = damienOffset.x + Math.max(...SLAB_FOOTPRINT.map(([x]) => x));
const westTrackX = eglantineWestX - grassMargin - trackHalfWidth;
const eastTrackX = damienEastX + grassMargin + trackHalfWidth;
const groundWestX = westTrackX - trackHalfWidth - grassMargin;
const groundEastX = eastTrackX + trackHalfWidth + grassMargin;

function trackCorner(sideX: number, center: { x: number; z: number }) {
  return [sideX, center.z + (sideX - center.x) * DiagWall.slope] as const;
}

const eglantineFacadeEdge = Math.max(...SLAB_FOOTPRINT.map(([x, z]) =>
  (x + eglantineOffset.x - facadeCenter.x) * DiagWall.cos
  - (z + eglantineOffset.z - facadeCenter.z) * DiagWall.sin,
));
const facadeTrackOffset = eglantineFacadeEdge + grassMargin + trackHalfWidth;
const clearStudioTrackCenter = DiagWall.p(DiagWall.len / 2, facadeTrackOffset);

export const RUNNING_TRACK = {
  facadeTrackOffset,
  corners: [
    trackCorner(westTrackX, clearStudioTrackCenter),
    trackCorner(eastTrackX, clearStudioTrackCenter),
    trackCorner(eastTrackX, gardenTrackCenter),
    trackCorner(westTrackX, gardenTrackCenter),
  ],
};

export const EXTERIOR_GROUND = {
  x: (groundWestX + groundEastX) / 2,
  z: 0,
  width: groundEastX - groundWestX,
  depth: 2200,
};
