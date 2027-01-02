import { Suspense } from 'react';
import { SimsDogActor } from '../items/SimsDogActor';
import { RobinBird } from '../items/RobinBird';
import { USHIRO_ALRIG_GLB_PATH } from '../../sims4-comparison/sims4DogTypes';
import { useAnimalVisibility } from '../store/useAnimalVisibility';
import { WindPlant } from '../WindPlant';
import { getObjectActionIds } from '../objectActions';
import { useFurnitureToggles } from '../utils/useFurnitureToggles';
import { MergedStaticGroup } from '../Building';
import { LotObject } from './LotRenderer';
import { GARDEN_LOT } from './gardenLot';
import { ArmrestSofa } from '../items/ArmrestSofa';
import { ArmlessSofa } from '../items/ArmlessSofa';
import { Bathtub } from '../items/Bathtub';
import { BATHTUB } from '../bathtubData';
import { ChestBench } from '../items/ChestBench';
import { PottedPalm } from '../items/PottedPalm';
import { PottedYucca } from '../items/staticGlbCatalog';
import { BirdFeeder } from '../items/BirdFeeder';
import { Vatterso20562909 } from '../items/Vatterso20562909';
import { DogBowl } from '../items/DogBowl';
import { BONFIRE_OBJECT_ID } from '../items/bonfireData';
import { BeachBall } from '../items/BeachBall';
import { Bonfire } from '../items/Bonfire';
import { EarthMoonGlobe } from '../items/EarthMoonGlobe';
import { Vihals } from '../items/Vihals';

// Pass 1 — Furniture (Structure & gros volumes)
export function GardenFurniture() {
  const as = useFurnitureToggles(['sofa-arm-left', 'sofa-arm-right', ...getObjectActionIds('chest-bench'), ...getObjectActionIds('vatterso20562909'), ...getObjectActionIds(BONFIRE_OBJECT_ID), ...getObjectActionIds('vihals-chair')]);

  return (
    <MergedStaticGroup name="merged-garden-furniture">
      <LotObject entry={GARDEN_LOT.sofaGardenEast}><ArmrestSofa actionState={as} /></LotObject>
      <LotObject entry={GARDEN_LOT.sofaGardenWest}><ArmlessSofa /></LotObject>
      <LotObject entry={GARDEN_LOT.chestBench}><ChestBench actionState={as} /></LotObject>
      <LotObject entry={GARDEN_LOT.bathtubGarden} rotation={BATHTUB.rotation}><Bathtub /></LotObject>
      <LotObject entry={GARDEN_LOT.gardenStorage}><Vatterso20562909 actionState={as} /></LotObject>
      <LotObject entry={GARDEN_LOT.bonfire}><Bonfire actionState={as} /></LotObject>
      <LotObject entry={GARDEN_LOT.salonChair}><Vihals actionState={as} /></LotObject>
    </MergedStaticGroup>
  );
}

// Pass 3 — Decor (Détails & habillage de surface)
export function GardenDecor() {
  return (
    <MergedStaticGroup name="merged-garden-decor">
      <group position={BATHTUB.position} rotation={BATHTUB.rotation} userData={{ sceneItemRoot: true, skipMerge: true, itemName: 'Ballon de plage' }}>
        <BeachBall />
      </group>
      <LotObject entry={GARDEN_LOT.ulotteBowl}><DogBowl feedingStation /></LotObject>
      <LotObject entry={GARDEN_LOT.birdFeeder} obstacle={false}><BirdFeeder /></LotObject>
      <LotObject entry={GARDEN_LOT.yucca}><WindPlant rootHeight={35}><PottedYucca /></WindPlant></LotObject>
      <LotObject entry={GARDEN_LOT.palm}><WindPlant rootHeight={35}><PottedPalm /></WindPlant></LotObject>
      <Suspense fallback={null}>
        <EarthMoonGlobe />
      </Suspense>
    </MergedStaticGroup>
  );
}

const USHIRO_START_POSITION: [number, number, number] = [180, 0, -120];
const ULOTTE_START_POSITION: [number, number, number] = [235, 0, -90];

// Animaux autonomes
export function GardenAnimals() {
  const visibleAnimals = useAnimalVisibility(state => state.visible);
  return (
    <>
      {visibleAnimals.includes('robin') && (
        <group userData={{ sceneItemRoot: true, dynamicActor: true, skipMerge: true, itemName: 'Oiseau Robin', pieMenu: { label: 'Oiseau Robin', actions: getObjectActionIds('robin-bird') } }}>
          <Suspense fallback={null}>
            <RobinBird />
          </Suspense>
        </group>
      )}
      {visibleAnimals.includes('ushiro') && (
        <group userData={{ sceneItemRoot: true, dynamicActor: true, skipMerge: true, itemName: 'Ushiro (Shiba Inu)' }}>
          <Suspense fallback={null}>
            <SimsDogActor agentId="ushiro" displayName="Ushiro" path={USHIRO_ALRIG_GLB_PATH} height={40} startPosition={USHIRO_START_POSITION} startYaw={-Math.PI / 4} />
          </Suspense>
        </group>
      )}
      {visibleAnimals.includes('ulotte') && (
        <group userData={{ sceneItemRoot: true, dynamicActor: true, skipMerge: true, itemName: 'Ulotte (Shiba Inu)' }}>
          <Suspense fallback={null}>
            <SimsDogActor agentId="ulotte" displayName="Ulotte" path={USHIRO_ALRIG_GLB_PATH} height={36} startPosition={ULOTTE_START_POSITION} startYaw={Math.PI * 0.65} />
          </Suspense>
        </group>
      )}
    </>
  );
}
