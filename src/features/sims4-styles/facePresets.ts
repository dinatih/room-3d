import { DEFAULT_FACE_SHAPE, type FaceFeature, type FaceRegion, type FaceShape } from './faceShape';

type Preset = { label: string; shape: FaceShape };
const original: Preset = { label: 'D’origine', shape: DEFAULT_FACE_SHAPE };

export const FACE_PRESETS: Record<FaceRegion, { features: readonly FaceFeature[]; options: readonly Preset[] }> = {
  face: {
    features: ['cheeks', 'jaw', 'chin'],
    options: [
      original,
      { label: 'Ovale', shape: { cheeks: 24, jaw: -24, chin: 22 } },
      { label: 'Rond', shape: { cheeks: 75, jaw: 32, chin: -48 } },
      { label: 'Carré', shape: { cheeks: 18, jaw: 90, chin: -10 } },
      { label: 'En V', shape: { cheeks: 20, jaw: -85, chin: 35 } },
    ],
  },
  eyes: {
    features: ['eyeWidth', 'eyeOpening', 'eyeTilt', 'eyeRoundness'],
    options: [
      original,
      { label: 'En amande', shape: { eyeWidth: 42, eyeOpening: -12, eyeTilt: 18, eyeRoundness: -58 } },
      { label: 'Ronds', shape: { eyeWidth: -30, eyeOpening: 65, eyeRoundness: 75 } },
      { label: 'Descendants', shape: { eyeWidth: 15, eyeTilt: -85 } },
      { label: 'Ascendants', shape: { eyeWidth: 33, eyeOpening: -10, eyeTilt: 85 } },
    ],
  },
  lids: {
    features: ['lidFold', 'lidHood', 'innerFold'],
    options: [
      original,
      { label: 'Double paupière', shape: { lidFold: 95, lidHood: -25 } },
      { label: 'Tombantes', shape: { lidFold: 25, lidHood: 92 } },
      { label: 'Mono-paupière', shape: { lidFold: -100, lidHood: 33, innerFold: 35 } },
    ],
  },
  lips: {
    features: ['mouthWidth', 'lipFullness', 'lipRoundness', 'lipBalance', 'cupidBow'],
    options: [
      original,
      { label: 'En cœur', shape: { mouthWidth: -28, lipFullness: 24, lipRoundness: 65, lipBalance: 25, cupidBow: 85 } },
      { label: 'En M', shape: { lipBalance: 42, cupidBow: 100 } },
      { label: 'Rondes', shape: { mouthWidth: -42, lipRoundness: 90, lipBalance: -22, cupidBow: -55 } },
      { label: 'Pulpeuses', shape: { mouthWidth: 12, lipFullness: 90, lipRoundness: 18, cupidBow: -20 } },
      { label: 'Fines', shape: { lipFullness: -90, lipRoundness: -20, cupidBow: -18 } },
      { label: 'Larges', shape: { mouthWidth: 92, lipFullness: -12, lipRoundness: -28 } },
    ],
  },
};

export function withFacePreset(shape: FaceShape, region: FaceRegion, preset: FaceShape) {
  const next = { ...shape };
  for (const id of FACE_PRESETS[region].features) delete next[id];
  return { ...next, ...preset };
}
