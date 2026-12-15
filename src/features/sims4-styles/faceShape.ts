export const FACE_FEATURES = [
  { group: 'Visage', features: [
    { id: 'cheeks', label: 'Largeur des pommettes' },
    { id: 'jaw', label: 'Largeur de la mâchoire' },
    { id: 'chin', label: 'Longueur du menton' },
  ] },
  { group: 'Yeux', features: [
    { id: 'eyeWidth', label: 'Largeur des yeux' },
    { id: 'eyeOpening', label: 'Ouverture des yeux' },
    { id: 'eyeTilt', label: 'Inclinaison des yeux' },
  ] },
  { group: 'Sourcils et nez', features: [
    { id: 'browHeight', label: 'Hauteur des sourcils' },
    { id: 'noseWidth', label: 'Largeur du nez' },
  ] },
  { group: 'Bouche', features: [
    { id: 'mouthWidth', label: 'Largeur de la bouche' },
    { id: 'lipFullness', label: 'Volume des lèvres' },
  ] },
] as const;

const features = FACE_FEATURES.flatMap(({ features }) => [...features]);
const featureIds = new Set<string>(features.map(({ id }) => id));
export type FaceFeature = typeof features[number]['id'];
export type FaceShape = Partial<Record<FaceFeature, number>>;

export const DEFAULT_FACE_SHAPE: FaceShape = {};
export const FACE_RANGE = 100;

export function isFaceShape(value: unknown): value is FaceShape {
  return value !== null && typeof value === 'object' && !Array.isArray(value)
    && Object.entries(value).every(([key, amount]) =>
      featureIds.has(key) && Number.isInteger(amount) && Math.abs(amount) <= FACE_RANGE);
}

export function describeFaceShape(shape: FaceShape) {
  return features.flatMap(({ id, label }) => {
    const value = shape[id];
    return value ? [`${label} ${value > 0 ? '+' : ''}${value}`] : [];
  });
}
