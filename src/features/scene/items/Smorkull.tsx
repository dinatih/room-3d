/**
 * Smorkull.tsx — SMÖRKULL chaise de bureau av accoudoirs (605.034.37).
 * Dimensions réelles : 65×108×66 cm (L×H×P) à ×100.
 * Le GLB officiel IKEA est en mètres → scale ×100 pour la scène (1 unité = 1 cm).
 * Coordonnées locales : centré X/Z, Y=0 = sol.
 */
import type { SceneModelProps } from '@shared/types';
import { createStaticGlbItem } from './createStaticGlbItem';
import { SmartObjectSlotBones } from './SmartObjectSlotBones';

// Hauteur d'assise alignée sur les rebords latéraux du coussin (centre ~50,9 cm, côtés ~51,8 cm, roulettes à Y=0).
export const SMORKULL_SEAT_HEIGHT = 52;

// Largeur mesurée de l'assise (~52 cm), profondeur complète de la chaise (66 cm).
export const SMORKULL_FOOTPRINT = [
  { x: -25.894, z: -33 }, { x: 25.848, z: -33 },
  { x: 25.848, z: 33 }, { x: -25.894, z: 33 },
];

const SmorkullMesh = createStaticGlbItem('items/smorkull60503437/Smorkull60503437.glb');

export function Smorkull(props: SceneModelProps) {
  return (
    <>
      <SmorkullMesh {...props} />
      <SmartObjectSlotBones objectId="chair-office" />
    </>
  );
}
