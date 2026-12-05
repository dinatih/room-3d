import type { LaraBottomId } from '../scene/character/laraOutfits';
import { LARA_TOP_SPECS, LARA_BOTTOM_SPECS, LARA_HOODIE_ZIP_OPTIONS } from '../scene/character/laraOutfits';
import type { PreviewOutfit } from '../scene/character/characterTypes';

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

export function pickRandomModelClothing(previous: PreviewOutfit): PreviewOutfit {
  let topSpec = pickRandomItem(MODEL_GLB_TOP_SPECS);
  for (let attempt = 0; attempt < 6 && topSpec.id === previous.laraTop; attempt++) {
    topSpec = pickRandomItem(MODEL_GLB_TOP_SPECS);
  }
  const isSwimwear = topSpec.id.startsWith('swim-') || topSpec.id === 'bikini-red' || topSpec.id.startsWith('onepiece');
  let laraBottom: LaraBottomId = 'none';
  if (!topSpec.isOnePiece) {
    const matchingBottoms = isSwimwear
      ? MODEL_GLB_BOTTOM_SPECS.filter(spec => spec.id.startsWith('swim-') || spec.id.startsWith('bikini-'))
      : MODEL_GLB_BOTTOM_SPECS.filter(spec => !spec.id.startsWith('swim-') && !spec.id.startsWith('bikini-'));
    const pool = matchingBottoms.length ? matchingBottoms : MODEL_GLB_BOTTOM_SPECS;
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
