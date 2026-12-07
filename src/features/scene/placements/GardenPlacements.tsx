import { Suspense } from 'react';
import extraDogs from '../../inventory/extraDogs.json';
import { ImportedDog } from '../items/ImportedDog';
import { SimsDogActor } from '../items/SimsDogActor';
import { ULOTTE_ALRIG_GLB_PATH, USHIRO_ALRIG_GLB_PATH } from '../../sims4-comparison/sims4DogTypes';
import { useRobotVisibility } from '../store/useRobotVisibility';
import { useAnimalVisibility } from '../store/useAnimalVisibility';
import { WindPlant } from '../WindPlant';
import { NavigationObstacle } from '../ai/navigation/NavigationObstacle';
import { getObjectActionIds } from '../objectActions';
import { useFurnitureToggles } from '../utils/useFurnitureToggles';
import { MergedStaticGroup } from '../Building';
import { SMART_OBJECTS } from '../ai/smartObjectRegistry';

import { SimsDiningServicePlates, SimsDiningTable } from '../items/SimsDiningTable';
import { SIMS_TABLE_IDS, SIMS_TABLES, TABLE_SIZE, type SimsTableId } from '../simsDining';
import type { ServicePlate } from '../character/simsMealService';
import { ArmrestSofa } from '../items/ArmrestSofa';
import { FURNITURE_ANCHORS, SOFA_CUSHION_TOP } from '../character/simsFurnitureContacts';
import { ArmlessSofa } from '../items/ArmlessSofa';
import { Bathtub } from '../items/Bathtub';
import { BATHTUB } from '../bathtubData';
import { ChestBench } from '../items/ChestBench';
import { PottedPalm } from '../items/PottedPalm';
import { PottedYucca } from '../items/PottedYucca';
import { BirdFeeder } from '../items/BirdFeeder';
import { Vatterso20562909 } from '../items/Vatterso20562909';
import { BathtubStarfish } from '../items/Starfish';
import { Goldfish } from '../items/Goldfish';
import { RobinBird } from '../items/RobinBird';
import { BlackHornetDrone } from '../items/BlackHornetDrone';
import { DogBowl } from '../items/DogBowl';
import { ULOTTE_BOWL_POSITION } from '../items/dogBowlData';
import { ShibaInu } from '../items/ShibaInu';
import { FemaleAnatomyBones } from '../items/FemaleAnatomyBones';
import { FemaleAnatomyMuscles } from '../items/FemaleAnatomyMuscles';
import { BeachBall } from '../items/BeachBall';

// Pass 1 — Furniture (Structure & gros volumes)
export function SimsDiningPlacement({ plates, trayTables }: { plates: ServicePlate[]; trayTables?: SimsTableId[] }) {
  return <>{SIMS_TABLE_IDS.map(id => <group key={id} position={SIMS_TABLES[id].position}>
    <NavigationObstacle id={id}><SimsDiningTable id={id} /></NavigationObstacle>
    <SimsDiningServicePlates id={id} plates={plates} />
    {trayTables?.includes(id) && <group position-y={TABLE_SIZE[1]}>
      <mesh position-y={1}><boxGeometry args={[34, 2, 20]} /><meshStandardMaterial color="#574234" /></mesh>
      {[-10, 0, 10].map(x => <mesh key={x} position={[x, 4, 0]}>
        <sphereGeometry args={[3, 10, 6]} /><meshStandardMaterial color="#d3a05c" />
      </mesh>)}
    </group>}
  </group>)}</>;
}

export function GardenFurniture() {
  const as = useFurnitureToggles(['sofa-arm-left', 'sofa-arm-right', ...getObjectActionIds('chest-bench'), ...getObjectActionIds('vatterso20562909')]);

  return (
    <MergedStaticGroup name="merged-garden-furniture">
      {/* Canapé Jardin Est avec accoudoirs togglables */}
      <group position={[270, 0, -110]} rotation={[0, -Math.PI / 2, 0]}
             userData={{ skipMerge: true, birdSupport: { id: 'sofa-east', kind: 'furniture' }, itemName: 'Canapé Jardin Est', hoverAction: { label: 'Canapé Jardin Est', actions: [...getObjectActionIds('armrest-sofa'), ...SMART_OBJECTS['sofa-garden-east'].slots.map(slot => `smart-object:::sofa-garden-east:::${slot.slotId}`)] } }}>
        <NavigationObstacle id="sofa-garden-east"><ArmrestSofa actionState={as} /></NavigationObstacle>
        <group name={FURNITURE_ANCHORS.sofa} position={[52, SOFA_CUSHION_TOP + 20, 0]} />
      </group>

      {/* Canapé Jardin Ouest */}
      <group position={[100, 0, -80]} rotation={[0, Math.PI / 2, 0]} userData={{ sceneItemRoot: true, skipMerge: true, birdSupport: { id: 'sofa-west', kind: 'furniture' }, itemName: 'Canapé Jardin Ouest', hoverAction: { label: 'Canapé Jardin Ouest', actions: SMART_OBJECTS['sofa-garden-west'].slots.map(slot => `smart-object:::sofa-garden-west:::${slot.slotId}`) } }}>
        <NavigationObstacle id="sofa-garden-west"><ArmlessSofa /></NavigationObstacle>
      </group>

      {/* Banc Coffre */}
      <group position={[40, 0, -94]} rotation={[0, Math.PI / 2, 0]} userData={{ sceneItemRoot: true, skipMerge: true, birdSupport: { id: 'chest', kind: 'furniture' }, itemName: 'Banc Coffre Jardin', hoverAction: { label: 'Banc coffre jardin', actions: getObjectActionIds('chest-bench') } }}>
        <NavigationObstacle id="chest-bench"><ChestBench actionState={as} /></NavigationObstacle>
      </group>

      {/* Baignoire Balnéo */}
      <group position={BATHTUB.position} rotation={BATHTUB.rotation} userData={{ sceneItemRoot: true, skipMerge: true, birdSupport: { id: 'bathtub', kind: 'furniture' }, itemName: 'Baignoire Balnéo', hoverAction: { label: 'Baignoire Balnéo', actions: SMART_OBJECTS['bathtub-garden'].slots.map(slot => `smart-object:::bathtub-garden:::${slot.slotId}`) } }}>
        <NavigationObstacle id="bathtub-garden"><Bathtub /></NavigationObstacle>
        <group name={FURNITURE_ANCHORS.bath} position-y={BATHTUB.wallThickness} />
      </group>

      {/* Boîte de rangement Vättersö */}
      <group position={[280, 0, -300]} rotation={[0, -Math.PI / 2, 0]} userData={{ skipMerge: true, sceneItemRoot: true, birdSupport: { id: 'storage', kind: 'lid' }, itemName: 'Boîte de Rangement Vättersö', hoverAction: { label: 'Boîte Vättersö', actions: getObjectActionIds('vatterso20562909') } }}>
        <NavigationObstacle id="garden-storage"><Vatterso20562909 actionState={as} /></NavigationObstacle>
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

      <group position={ULOTTE_BOWL_POSITION} userData={{ skipMerge: true, itemName: 'Gamelle d’Ulotte — jardin voisin Est' }}>
        <NavigationObstacle id="ulotte-bowl"><DogBowl feedingStation /></NavigationObstacle>
      </group>
      {/* Mangeoire / nid à oiseaux sous le balcon */}
      <group position={[95, 214, -165]} userData={{ sceneItemRoot: true, skipMerge: true, birdSupport: { id: 'feeder', kind: 'feeder' }, itemName: 'Mangeoire à Oiseaux' }}>
        <BirdFeeder />
      </group>

      {/* Yucca Elephantipes en pot (derrière la baignoire) */}
      <group position={[155, 0, -355]} rotation={[0, Math.PI, 0]} userData={{ sceneItemRoot: true, skipMerge: true, birdSupport: { id: 'yucca', kind: 'plant' }, itemName: 'Yucca Elephantipes' }}>
        <NavigationObstacle id="yucca"><WindPlant rootHeight={35}><PottedYucca /></WindPlant></NavigationObstacle>
      </group>

      {/* Palmier en pot */}
      <group position={[100, 0, -145]} userData={{ sceneItemRoot: true, skipMerge: true, birdSupport: { id: 'palm', kind: 'plant' }, itemName: 'Palmier en Pot' }}>
        <NavigationObstacle id="palm" solidOnly><WindPlant rootHeight={35}><PottedPalm /></WindPlant></NavigationObstacle>
      </group>

      {/* Statues anatomiques (Chera - Squelette & Muscles) déplacées à gauche du trio */}
      <group position={[270, 0, -700]} userData={{ sceneItemRoot: true, skipMerge: true, itemName: 'Anatomie Féminine (Squelette)' }}>
        <NavigationObstacle id="statue-bones"><FemaleAnatomyBones /></NavigationObstacle>
      </group>
      <group position={[340, 0, -700]} userData={{ sceneItemRoot: true, skipMerge: true, itemName: 'Anatomie Féminine (Muscles)' }}>
        <NavigationObstacle id="statue-muscles"><FemaleAnatomyMuscles /></NavigationObstacle>
      </group>
    </MergedStaticGroup>
  );
}

// Animaux autonomes (Robin Bird & Shiba Inu)
export function GardenAnimals() {
  const visible = useRobotVisibility(state => state.visible);
  const visibleAnimals = useAnimalVisibility(state => state.visible);
  const useSims4Dogs = typeof window !== 'undefined' && new URLSearchParams(window.location.search).get('sims4') === '1';
  return (
    <>
      {visibleAnimals.includes('jikin-goldfish') && (
        <group position={BATHTUB.position} rotation={BATHTUB.rotation}
               userData={{ sceneItemRoot: true, dynamicActor: true, skipMerge: true, itemName: 'Poisson rouge Jikin' }}>
          <Goldfish />
        </group>
      )}
      <group position={BATHTUB.position} rotation={BATHTUB.rotation}>
        {visibleAnimals.includes('tosakin-goldfish') && <Goldfish species="tosakin" />}
        {visibleAnimals.includes('comet-goldfish') && <Goldfish species="comet" />}
        <BathtubStarfish />
      </group>
      {visibleAnimals.includes('robin-bird') && (
        <group userData={{ sceneItemRoot: true, dynamicActor: true, skipMerge: true, itemName: 'Oiseau Robin', hoverAction: { label: 'Oiseau Robin', actions: ['robin-bird-replay', 'animal-robin-fpv', 'animal-robin-follow'] } }}>
          <RobinBird />
        </group>
      )}
      <group userData={{ sceneItemRoot: true, dynamicActor: true, skipMerge: true, itemName: 'Drone Black Hornet Nano', hoverAction: { label: 'Black Hornet Nano Drone', actions: getObjectActionIds('black-hornet-drone') } }}>
        {visible.includes('black-hornet-drone') && <BlackHornetDrone />}
      </group>
      {visibleAnimals.includes('ushiro') && (
        <group userData={{ sceneItemRoot: true, dynamicActor: true, skipMerge: true, itemName: 'Shiba Inu' }}>
          {useSims4Dogs ? (
            <Suspense fallback={null}>
              <SimsDogActor agentId="shiba" path={USHIRO_ALRIG_GLB_PATH} height={40} startPosition={[180, 0, -120]} startYaw={-Math.PI / 4} />
            </Suspense>
          ) : (
            <ShibaInu />
          )}
        </group>
      )}
      {visibleAnimals.includes('dachshund-sculpt') && (
        <group position={[210, 0, -200]} rotation={[0, -Math.PI / 4, 0]} userData={{ sceneItemRoot: true, dynamicActor: true, skipMerge: true, itemName: 'Ulotte (Teckel)' }}>
          {useSims4Dogs ? (
            <Suspense fallback={null}>
              <SimsDogActor agentId="dachshund-sculpt" path={ULOTTE_ALRIG_GLB_PATH} height={30} />
            </Suspense>
          ) : (
            <ImportedDog path="/characters/dachshund-sculpt/dog.glb" height={30} clip="idle 50" agentId="dachshund-sculpt" walkClip="walk_fwd 29" runClip="run_fwd 13" />
          )}
        </group>
      )}
      {extraDogs.map((dog, index) => visibleAnimals.includes(dog.id) && (
        <group key={dog.id} position={index === 0 ? [180, 0, -40] : [50 + (index % 3) * 90, 0, -200 - Math.floor(index / 3) * 90]} userData={{ sceneItemRoot: true, dynamicActor: true, skipMerge: true, itemName: dog.name }}>
          <ImportedDog path={'/' + dog.glbPath} height={dog.dims.h} clip={dog.idleClip} heading={dog.forwardRotationY} agentId={dog.id} walkClip={dog.walkClip} runClip={dog.runClip} />
        </group>
      ))}
    </>
  );
}
