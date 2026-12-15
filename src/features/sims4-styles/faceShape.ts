export const FACE_FEATURES = {
  face: { label: 'Visage', features: [
    { id: 'cheeks', label: 'Largeur des pommettes' },
    { id: 'jaw', label: 'Largeur de la mâchoire' },
    { id: 'chin', label: 'Longueur du menton' },
    { id: 'browHeight', label: 'Hauteur des sourcils' },
    { id: 'noseWidth', label: 'Largeur du nez' },
  ] },
  eyes: { label: 'Yeux', features: [
    { id: 'eyeWidth', label: 'Largeur des yeux' },
    { id: 'eyeOpening', label: 'Ouverture des yeux' },
    { id: 'eyeTilt', label: 'Inclinaison des yeux' },
    { id: 'eyeRoundness', label: 'Amande ↔ Rond' },
    { id: 'eyeSpacing', label: 'Espacement des yeux' },
    { id: 'eyeDepth', label: 'Enfoncés ↔ Saillants' },
    { id: 'eyeAsymmetry', label: 'Asymétrie gauche-droite' },
  ] },
  lids: { label: 'Paupières', features: [
    { id: 'lidFold', label: 'Relief du pli supérieur' },
    { id: 'lidHood', label: 'Retombée de la paupière supérieure' },
    { id: 'innerFold', label: 'Pli du coin interne' },
  ] },
  lips: { label: 'Bouche', features: [
    { id: 'mouthWidth', label: 'Largeur de la bouche' },
    { id: 'lipFullness', label: 'Volume des lèvres' },
    { id: 'lipRoundness', label: 'Volume au centre des lèvres' },
    { id: 'lipBalance', label: 'Lèvre inférieure ↔ Supérieure' },
    { id: 'mouthCorners', label: 'Commissures tombantes ↔ Relevées' },
    { id: 'cupidBow', label: 'Arc de Cupidon plat ↔ Marqué' },
    { id: 'cupidAsymmetry', label: 'Asymétrie de l’arc de Cupidon' },
  ] },
} as const;

export type FaceRegion = keyof typeof FACE_FEATURES;
export const FACE_REGIONS = Object.keys(FACE_FEATURES) as FaceRegion[];
const features = Object.values(FACE_FEATURES).flatMap(({ features }) => [...features]);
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
