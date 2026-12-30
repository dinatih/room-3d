import { Suspense } from 'react';
import { SimsDogActor } from '../items/SimsDogActor';
import { RobinBird } from '../items/RobinBird';
import { USHIRO_ALRIG_GLB_PATH } from '../../sims4-comparison/sims4DogTypes';
import { useRobotVisibility } from '../store/useRobotVisibility';
import { useAnimalVisibility } from '../store/useAnimalVisibility';
import { WindPlant } from '../WindPlant';
import { RoutingObstacle } from '../sims4/routing/RoutingObstacle';
import { getObjectActionIds } from '../objectActions';
import { useFurnitureToggles } from '../utils/useFurnitureToggles';
import { MergedStaticGroup } from '../Building';
import { resolveLotPieMenu } from './lotManifest';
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
import { BlackHornetDrone } from '../items/BlackHornetDrone';
import { DogBowl } from '../items/DogBowl';
import { BONFIRE_FOOTPRINT, BONFIRE_OBJECT_ID } from '../items/bonfireData';
import { BeachBall } from '../items/BeachBall';
import { Bonfire } from '../items/Bonfire';
import { EarthMoonGlobe } from '../items/EarthMoonGlobe';

// Pass 1 — Furniture (Structure & gros volumes)
export function GardenFurniture() {
  const as = useFurnitureToggles(['sofa-arm-left', 'sofa-arm-right', ...getObjectActionIds('chest-bench'), ...getObjectActionIds('vatterso20562909'), ...getObjectActionIds(BONFIRE_OBJECT_ID)]);

  return (
    <MergedStaticGroup name="merged-garden-furniture">
      {/* Canapé Jardin Est avec accoudoirs togglables */}
      <group position={GARDEN_LOT.sofaGardenEast.position} rotation={[0, GARDEN_LOT.sofaGardenEast.rotationY, 0]}
             userData={{ skipMerge: true, birdSupport: { id: 'sofa-east', kind: 'furniture' }, itemName: GARDEN_LOT.sofaGardenEast.itemName, pieMenu: resolveLotPieMenu(GARDEN_LOT.sofaGardenEast) }}>
        <RoutingObstacle id="sofa-garden-east">
          <ArmrestSofa actionState={as} />
        </RoutingObstacle>
      </group>

      {/* Canapé Jardin Ouest */}
      <group position={GARDEN_LOT.sofaGardenWest.position} rotation={[0, GARDEN_LOT.sofaGardenWest.rotationY, 0]} userData={{ sceneItemRoot: true, skipMerge: true, birdSupport: { id: 'sofa-west', kind: 'furniture' }, itemName: GARDEN_LOT.sofaGardenWest.itemName, pieMenu: resolveLotPieMenu(GARDEN_LOT.sofaGardenWest) }}>
        <RoutingObstacle id="sofa-garden-west">
          <ArmlessSofa />
        </RoutingObstacle>
      </group>

      {/* Banc Coffre */}
      <group position={GARDEN_LOT.chestBench.position} rotation={[0, GARDEN_LOT.chestBench.rotationY, 0]} userData={{ sceneItemRoot: true, skipMerge: true, birdSupport: { id: 'chest', kind: 'furniture' }, itemName: GARDEN_LOT.chestBench.itemName, pieMenu: resolveLotPieMenu(GARDEN_LOT.chestBench) }}>
        <RoutingObstacle id="chest-bench"><ChestBench actionState={as} /></RoutingObstacle>
      </group>

      {/* Baignoire Balnéo */}
      <group position={GARDEN_LOT.bathtubGarden.position} rotation={BATHTUB.rotation} userData={{ sceneItemRoot: true, skipMerge: true, birdSupport: { id: 'bathtub', kind: 'furniture' }, itemName: GARDEN_LOT.bathtubGarden.itemName, pieMenu: resolveLotPieMenu(GARDEN_LOT.bathtubGarden) }}>
        <RoutingObstacle id="bathtub-garden"><Bathtub /></RoutingObstacle>
      </group>

      {/* Boîte de rangement Vättersö */}
      <group position={GARDEN_LOT.gardenStorage.position} rotation={[0, GARDEN_LOT.gardenStorage.rotationY, 0]} userData={{ skipMerge: true, sceneItemRoot: true, birdSupport: { id: 'storage', kind: 'lid' }, itemName: GARDEN_LOT.gardenStorage.itemName, pieMenu: resolveLotPieMenu(GARDEN_LOT.gardenStorage) }}>
        <RoutingObstacle id="garden-storage"><Vatterso20562909 actionState={as} /></RoutingObstacle>
      </group>

      {/* Feu de bois dans le jardin côté Damien */}
      <group
        position={GARDEN_LOT.bonfire.position}
        userData={{
          sceneItemRoot: true,
          skipMerge: true,
          itemName: GARDEN_LOT.bonfire.itemName,
          pieMenu: resolveLotPieMenu(GARDEN_LOT.bonfire),
        }}
      >
        <RoutingObstacle id={BONFIRE_OBJECT_ID} footprint={BONFIRE_FOOTPRINT}>
          <Bonfire actionState={as} />
        </RoutingObstacle>
      </group>
    </MergedStaticGroup>
  );
}


// Pass 3 — Decor (Détails & habillage de surface)
export function GardenDecor() {
  return (
    <MergedStaticGroup name="merged-garden-decor">
      {/* Ballon de plage flottant sur l'eau de la baignoire avec physique */}
      <group position={BATHTUB.position} rotation={BATHTUB.rotation} userData={{ sceneItemRoot: true, skipMerge: true, itemName: 'Ballon de plage' }}>
        <BeachBall />
      </group>

      <group position={GARDEN_LOT.ulotteBowl.position} userData={{ skipMerge: true, itemName: GARDEN_LOT.ulotteBowl.itemName }}>
        <RoutingObstacle id="ulotte-bowl"><DogBowl feedingStation /></RoutingObstacle>
      </group>
      {/* Mangeoire / nid à oiseaux sous le balcon */}
      <group position={GARDEN_LOT.birdFeeder.position} userData={{ sceneItemRoot: true, skipMerge: true, birdSupport: { id: 'feeder', kind: 'feeder' }, itemName: GARDEN_LOT.birdFeeder.itemName }}>
        <BirdFeeder />
      </group>

      {/* Yucca Elephantipes en pot (derrière la baignoire) */}
      <group position={GARDEN_LOT.yucca.position} rotation={[0, GARDEN_LOT.yucca.rotationY, 0]} userData={{ sceneItemRoot: true, skipMerge: true, birdSupport: { id: 'yucca', kind: 'plant' }, itemName: GARDEN_LOT.yucca.itemName }}>
        <RoutingObstacle id="yucca"><WindPlant rootHeight={35}><PottedYucca /></WindPlant></RoutingObstacle>
      </group>

      {/* Palmier en pot */}
      <group position={GARDEN_LOT.palm.position} userData={{ sceneItemRoot: true, skipMerge: true, birdSupport: { id: 'palm', kind: 'plant' }, itemName: GARDEN_LOT.palm.itemName }}>
        <RoutingObstacle id="palm" solidOnly><WindPlant rootHeight={35}><PottedPalm /></WindPlant></RoutingObstacle>
      </group>

      {/* Planète Terre & Lune temps réel au centre du triangle d'herbe Sud-Est */}
      <Suspense fallback={null}>
        <EarthMoonGlobe />
      </Suspense>

    </MergedStaticGroup>
  );
}

const USHIRO_START_POSITION: [number, number, number] = [180, 0, -120];

// Animaux autonomes
export function GardenAnimals() {
  const visible = useRobotVisibility(state => state.visible);
  const visibleAnimals = useAnimalVisibility(state => state.visible);
  return (
    <>
      <group userData={{ sceneItemRoot: true, dynamicActor: true, skipMerge: true, itemName: 'Drone Black Hornet Nano', pieMenu: { label: 'Black Hornet Nano Drone', actions: getObjectActionIds('black-hornet-drone') } }}>
        {visible.includes('black-hornet-drone') && <BlackHornetDrone />}
      </group>
      {visibleAnimals.includes('robin') && (
        <group userData={{ sceneItemRoot: true, dynamicActor: true, skipMerge: true, itemName: 'Oiseau Robin', pieMenu: { label: 'Oiseau Robin', actions: getObjectActionIds('robin-bird') } }}>
          <Suspense fallback={null}>
            <RobinBird />
          </Suspense>
        </group>
      )}
      {visibleAnimals.includes('ushiro') && (
        <group userData={{ sceneItemRoot: true, dynamicActor: true, skipMerge: true, itemName: 'Shiba Inu' }}>
          <Suspense fallback={null}>
            <SimsDogActor agentId="shiba" path={USHIRO_ALRIG_GLB_PATH} height={40} startPosition={USHIRO_START_POSITION} startYaw={-Math.PI / 4} />
          </Suspense>
        </group>
      )}
    </>
  );
}
