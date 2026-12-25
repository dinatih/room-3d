const SIMS4_STUDIO_ASSETS = '/animations/sims4/studio';

export const SIMS_PHONE_URL = `${SIMS4_STUDIO_ASSETS}/obj_phone.glb`;
export const SIMS4_HUG_MANIFEST = `${SIMS4_STUDIO_ASSETS}/friendly-hug-contacts-v2.json`;
export const DOMESTIC_MANIFEST = `${SIMS4_STUDIO_ASSETS}/domestic-interactions-v4.json`;

export function getSims4StudioAurigUrl(clipName: string): string {
  return `/animations/aurig/sims4/${encodeURIComponent(clipName)}.aurig.glb`;
}

export function getSims4StudioDogUrl(clipName: string): string {
  return `${SIMS4_STUDIO_ASSETS}/dogs/${encodeURIComponent(clipName)}.alrig.glb`;
}

export function getSims4StudioPlacementUrl(clipName: string): string {
  return `${SIMS4_STUDIO_ASSETS}/placements/${encodeURIComponent(clipName)}.placement.json`;
}
