/**
 * Placements.tsx — Façade de groupement des placements par zone.
 *
 * Les objets sont désormais répartis et maintenus par pièce dans ./placements/ :
 *   - BathroomPlacements.tsx  (sanitaires, douche, chauffe-eau, meubles SDB, Fniss SDB...)
 *   - KitchenPlacements.tsx   (cuisine, kallax cuisine, drona cuisine, tatay...)
 *   - CorridorPlacements.tsx  (placard couloir, gaine Linky, ampoule, trottinette...)
 *   - LivingRoomPlacements.tsx(lits Utaker, bureaux Bollsidan, TV, kallax, déco, Fniss séjour...)
 *   - GardenPlacements.tsx    (canapés, baignoire balnéo, mangeoire, animaux Robin & Shiba...)
 */

import { memo } from 'react';
import { BathroomEquipment, BathroomFurniture, BathroomFurnishings } from './placements/BathroomPlacements';
import { KitchenEquipment, KitchenFurniture, KitchenFurnishings } from './placements/KitchenPlacements';
import { CorridorEquipment, CorridorFurnishings } from './placements/CorridorPlacements';
import { LivingRoomFurniture, LivingRoomFurnishings, LivingRoomDecor } from './placements/LivingRoomPlacements';
import { GardenFurniture, GardenDecor, GardenAnimals } from './placements/GardenPlacements';
import { RobotPlacements } from './placements/RobotPlacements';
import { BuildingPipes } from './items/BuildingPipes';
import { MergedStaticGroup } from './Building';
import { useSceneStore } from './store/useSceneStore';
import { GardenLightStrips } from './placements/GardenLightStrips';
import { NavigationObstacle } from './sims4/routing/NavigationObstacle';
import { CHAIR_SEAT_HEIGHT } from './simsDining';
import { SALON_SEAT_DIAMETER, SALON_SEAT_POSITION, SIMS_SALON_SEAT } from './sims4/postures/simsSalonSeat';

export function SimsSalonSeatPlacement() {
  const radius = SALON_SEAT_DIAMETER / 2;
  const cushion = 5;
  return <group position={SALON_SEAT_POSITION}>
    <NavigationObstacle id={SIMS_SALON_SEAT}>
      <mesh position-y={CHAIR_SEAT_HEIGHT - cushion / 2} castShadow>
        <cylinderGeometry args={[radius, radius, cushion, 24]} />
        <meshStandardMaterial color="#574641" roughness={0.85} />
      </mesh>
      <mesh position-y={CHAIR_SEAT_HEIGHT / 2}>
        <cylinderGeometry args={[3, 3, CHAIR_SEAT_HEIGHT, 16]} />
        <meshStandardMaterial color="#262626" metalness={0.75} roughness={0.4} />
      </mesh>
      <mesh position-y={1.5}>
        <cylinderGeometry args={[radius, radius, 3, 24]} />
        <meshStandardMaterial color="#231f20" roughness={0.6} />
      </mesh>
    </NavigationObstacle>
  </group>;
}

// Layer 1 — Équipements sanitaires, cuisine et technique
export const Equipment = memo(function Equipment() {
  return (
    <>
      <BathroomEquipment />
      <KitchenEquipment />
      <CorridorEquipment />
      <MergedStaticGroup name="merged-building-pipes">
        <group position={[14, 0, 440]}>
          <BuildingPipes />
        </group>
      </MergedStaticGroup>
    </>
  );
});

// Pass 1 — Furniture : Structure & gros volumes (collisions strictes au sol, bloque le passage, définit les zones)
export const Furniture = memo(function Furniture() {
  return (
    <>
      <BathroomFurniture />
      <KitchenFurniture />
      <LivingRoomFurniture />
      <GardenFurniture />
    </>
  );
});

// Pass 2 — Furnishings : Habillage & confort fonctionnel (s'ancre murs/sols/fenêtres, sans bloquer la circulation)
export const Furnishings = memo(function Furnishings() {
  return (
    <>
      <BathroomFurnishings />
      <KitchenFurnishings />
      <CorridorFurnishings />
      <LivingRoomFurnishings />
      <GardenLightStrips />
    </>
  );
});

// Pass 3 — Decor : Détails & habillage de surface (props sur meubles, décorations murales, plantes)
export const Decor = memo(function Decor() {
  const enabled = useSceneStore(state => state.layers.decor ?? true);
  if (!enabled) return null;
  return (
    <>
      <LivingRoomDecor />
      <GardenDecor />
    </>
  );
});

// Pass 4 — Animals : Animaux autonomes (Robin Bird, Shiba Inu, poissons, étoiles de mer)
export const Animals = memo(function Animals() {
  const enabled = useSceneStore(state => state.layers.animals ?? true);
  if (!enabled) return null;
  return <GardenAnimals />;
});

// Pass 5 — Robots : Robots autonomes (Unitree G1, Go2, H2, As2-W, Jumper, Microduck, Rover)
export const Robots = memo(function Robots() {
  const enabled = useSceneStore(state => state.layers.robots ?? true);
  if (!enabled) return null;
  return <RobotPlacements />;
});

