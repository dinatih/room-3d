import type { LaraBottomId } from './laraOutfits';
import { LARA_TOP_SPECS, LARA_BOTTOM_SPECS, LARA_HOODIE_ZIP_OPTIONS } from './laraOutfits';
import type { PreviewOutfit } from './characterTypes';

export const NUDE_MODEL_CLOTHING: PreviewOutfit = {
  laraTop: 'none', laraBottom: 'none', laraHoodieZip: 'closed', laraShoes: false, laraSocks: false,
  laraSneakers: false, laraGlasses: false, laraPistols: false, laraNeckBandana: false, laraWristBandana: false, accessories: false,
};
export const MODEL_GLB_TOP_SPECS = LARA_TOP_SPECS.filter(spec => Boolean(spec.glbBasePath));
export const MODEL_GLB_BOTTOM_SPECS = LARA_BOTTOM_SPECS.filter(spec => Boolean(spec.glbBasePath));
export const MODEL_TOP_OPTIONS = [{ id: 'none', label: 'Aucun (nu)' }, ...MODEL_GLB_TOP_SPECS];
export const MODEL_BOTTOM_OPTIONS = [{ id: 'none', label: 'Aucun (nu)' }, ...MODEL_GLB_BOTTOM_SPECS];

export function pickRandomItem<T>(items: readonly T[]): T {
  return items[Math.floor(Math.random() * items.length)];
}

const FITTED_SHORT_TOP_IDS = new Set([
  'bikini-red',
  'body-native-red',
  'onepiece',
  'onepiece-shorty',
  'tank-rib',
  'swim-onepiece-classic-g4h-high',
  'swim-onepiece-halter-g4h-high',
  'swim-onepiece-asymmetric-g4h-high',
  'swim-onepiece-training-g4h-high',
  'swim-top-triangle-g4h-high',
  'swim-top-bandeau-g4h-high',
  'swim-top-bralette-g4h-high',
  'swim-top-balconette-g4h-high',
  'swim-top-tankini-g4h-high',
  'swim-trikini-g4h-high',
  'sport-top-bra-g4h-high',
  'sport-top-tank-g4h-high',
  'sport-tennis-dress-g4h-high',
  'sport-yoga-unitard-g4h-high',
  'sport-dance-leotard-g4h-high',
  'sport-cycling-skinsuit-g4h-high',
  'denim-romper-tank-g4h-high',
  'denim-shorty-jumpsuit-sleeveless-g4h-high',
  'denim-micro-romper-sleeveless-g4h-high',
]);

const FITTED_SHORT_BOTTOM_IDS = new Set([
  'bikini-slip-sol-high',
  'bikini-shorty-sol-high',
  'bikini-tanga-sol-high',
  'bikini-string-sol-high',
  'swim-bottom-tie-g4h-high',
  'swim-bottom-classic-g4h-high',
  'swim-bottom-highwaist-g4h-high',
  'legging',
  'legging-sol-high',
  'sport-bottom-legging-g4h-high',
  'sport-bottom-cycliste-g4h-high',
  'sport-bottom-runningshorts-g4h-high',
  'sport-bottom-skort-g4h-high',
  'denim-shorts-g4h-high',
  'denim-shorty-g4h-high',
  'denim-skirt-g4h-high',
]);

export function pickRandomModelClothing(previous: PreviewOutfit, fittedShortOnly = false): PreviewOutfit {
  const topCandidates = fittedShortOnly
    ? MODEL_GLB_TOP_SPECS.filter(spec => FITTED_SHORT_TOP_IDS.has(spec.id))
    : MODEL_GLB_TOP_SPECS;
  const bottomCandidates = fittedShortOnly
    ? MODEL_GLB_BOTTOM_SPECS.filter(spec => FITTED_SHORT_BOTTOM_IDS.has(spec.id))
    : MODEL_GLB_BOTTOM_SPECS;

  let topSpec = pickRandomItem(topCandidates);
  for (let attempt = 0; attempt < 6 && topSpec.id === previous.laraTop; attempt++) {
    topSpec = pickRandomItem(topCandidates);
  }
  const isSwimwear = topSpec.id.startsWith('swim-') || topSpec.id === 'bikini-red' || topSpec.id.startsWith('onepiece');
  let laraBottom: LaraBottomId = 'none';
  if (!topSpec.isOnePiece) {
    const matchingBottoms = isSwimwear
      ? bottomCandidates.filter(spec => spec.id.startsWith('swim-') || spec.id.startsWith('bikini-'))
      : bottomCandidates.filter(spec => !spec.id.startsWith('swim-') && !spec.id.startsWith('bikini-'));
    const pool = matchingBottoms.length ? matchingBottoms : bottomCandidates;
    laraBottom = pickRandomItem(pool).id;
  }
  const laraHoodieZip = topSpec.hasZipStates ? pickRandomItem(LARA_HOODIE_ZIP_OPTIONS).id : 'closed';
  const laraSneakers = !isSwimwear && Math.random() < 0.4;
  const laraSocks = !isSwimwear && Math.random() < 0.35;
  return {
    ...NUDE_MODEL_CLOTHING,
    laraTop: topSpec.id,
    laraBottom,
    laraHoodieZip,
    laraSneakers,
    laraSocks,
  };
}
