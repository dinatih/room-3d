/** Dimensions en cm et placement partagés par la scène et le plan 2D. */
export const BATHTUB = {
  position: [120, 0, -300] as [number, number, number],
  rotation: [0, 1, 0] as [number, number, number],
  width: 70,
  length: 150,
  height: 52.6,
  floorHeight: 16.6,
  waterHeight: 38,
  wallThickness: 4,
  cornerRadius: 35,
};

// Keep the seated clip 25 cm in from the foot end. The unwrapped entry
// starts beside the long rim at these coordinates in the clip's frame.
export const BATH_CLIP_STAND = { x: 79.93, z: -23.985, yaw: -Math.PI / 2 };
export const BATH_CLIP_ORIGIN_Z = BATHTUB.length / 2 - 25;
// Turn the sequence around the tub centre to use the rim opposite the yucca.
export const BATH_STANDING_POSITION: [number, number, number] = [-BATH_CLIP_STAND.x, 0, -(BATH_CLIP_ORIGIN_Z + BATH_CLIP_STAND.z)];
export const BATH_STANDING_YAW = BATH_CLIP_STAND.yaw + Math.PI;
