import { createStaticGlbItem } from './createStaticGlbItem';

/** Photo reconstruction; 136.5 cm height, estimated 40 × 14 cm pad. */
export const VILEDA_SPRAY_ONE_SIZE = { width: 40, depth: 14, height: 136.5 };
export const ViledaSprayOne = createStaticGlbItem('/items/vileda-spray-one/ViledaSprayOne.glb');

/** Aligns ViledaSprayOne (+Y handle, pad at y=0) with native Sims 4 mop frame (pad at +Z, handle along -Z). */
export function HeldViledaSprayOne() {
  return (
    <group position-z={87}>
      <group rotation-x={-Math.PI / 2}>
        <ViledaSprayOne />
      </group>
    </group>
  );
}
