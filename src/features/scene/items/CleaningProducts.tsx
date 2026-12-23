import { createStaticGlbItem } from './createStaticGlbItem';

export const SprayCleaner = createStaticGlbItem('/items/spray-cleaner/SprayCleaner.glb');
export const TransparentSprayCleaner = createStaticGlbItem('/items/transparent-spray-cleaner/TransparentSprayCleaner.glb');
export const CifInfiniteClean = createStaticGlbItem('/items/cif-infinite-clean/CifInfiniteClean.glb');
export const W5Bleach = createStaticGlbItem('/items/w5-bleach/W5Bleach.glb');
export const HeartSponge = createStaticGlbItem('/items/cleaning-accessories/heart-sponge.glb');
const W5_NECK_HEIGHT = 24;

export function HeldW5Bleach() {
  // The nozzle (-X) points from the wrist toward the fingers (+Y of palmFrame).
  return (
    <group rotation-z={-Math.PI / 2}>
      <group position-y={-W5_NECK_HEIGHT}><W5Bleach /></group>
    </group>
  );
}
export const Plogsvaeng = createStaticGlbItem('/items/cleaning-accessories/plogsvaeng.glb');
export const FormilLessive = createStaticGlbItem('/items/formil-lessive-linge-delicat/FormilLessive.glb');
export const DoussyAdoucissant = createStaticGlbItem('/items/doussy-premium-adoucissant/DoussyAdoucissant.glb');

// Measured centimetre footprints of the centred models.
export const FORMIL_LESSIVE_SIZE = { width: 14.8, depth: 8.93 };
export const DOUSSY_ADOUCISSANT_SIZE = { width: 11.46, depth: 6.8 };
