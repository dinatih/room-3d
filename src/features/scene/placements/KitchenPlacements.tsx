import { KitchenCookingMotion, KitchenCookingEffects } from './KitchenCookingMotion';
import {
  MagicSponge,
  BellaromChicoreeCafe,
  BellaromCappuccinoChocolat,
  CompoteVergersGourmands,
  SevenProngHook,
  Annons80298474,
  Kejserlig90511501,
  Rinnig30407814,
  Lillviken20317852,
  Pepprig70567650,
} from '../items/staticGlbCatalog';
import { Vector3 } from 'three';
import { useEffect, useState, useRef } from 'react';
import { PositionTransition } from '../utils/PositionTransition';
import { getKitchenTrashParking, KITCHEN_TRASH_POSITION } from '../sims4/objects/kitchenStorageClearance';
import { RoutingObstacle } from '../sims4/routing/RoutingObstacle';
import { useFurnitureToggles } from '../utils/useFurnitureToggles';
import { MergedStaticGroup } from '../Building';

import { CuisineGroup, CuisineDrona, CuisineLillhavet } from '../items/CuisineGroup';
import { KallaxCuisine, KallaxCuisineDrona } from '../items/KallaxCuisine';
import { KALLAX_CUISINE_POSITION, KALLAX_CUISINE_ROTATION } from '../items/kallaxCuisineDrona';
import { TrashBin } from '../items/TrashBin';
import { W5Bleach, CifInfiniteClean, Plogsvaeng } from '../items/CleaningProducts';
import { PaperTowelRoll } from '../items/PaperRolls';
import { Tackan } from '../items/Tackan';
import { Citronhaj40553211 } from '../items/CitronhajFill';
import { SyckRc003a } from '../items/SyckRc003a';
import { Ikea36590066708, type Ikea365Contents } from '../items/Ikea36590066708';
import { Kolvatten00594176 } from '../items/Kolvatten00594176';
import { useSceneStore } from '../store/useSceneStore';
import { getObjectActionIds } from '../objectActions';
import { useLightAppearance } from '../../home-assistant/useLightAppearance';
import { resolveLotPieMenu } from './lotManifest';
import { KITCHEN_LOT } from './kitchenLot';

import {
  ROOM_D,
  KITCHEN_WEST_WALL,
  KITCHEN_SOUTH_WALL,
} from '../wallData';

const w2 = 75.5;
const KALLAX_DEPTH = 39;
const KALLAX_FRAME = 3.5;
const KALLAX_DIVIDER = 1.5;
const KALLAX_CELL_WIDTH = (w2 - 2 * KALLAX_FRAME - KALLAX_DIVIDER) / 2;
const KALLAX_UPPER_CELL_BASE = 2 * 76.5 + KALLAX_FRAME;
const IKEA365_JARS: readonly { contents: Ikea365Contents; fillLevel: number }[] = [
  { contents: 'rice', fillLevel: 0.25 },
  { contents: 'macaroni', fillLevel: 0.75 },
  { contents: 'semolina', fillLevel: 0.5 },
];
const IKEA365_COUNT = IKEA365_JARS.length;
const IKEA365_LENGTH = 17;
const HOOD_SHELF_TOP = 166.9; // face supérieure du montant METOD couché : 173 - 7 + 0.9
const HOOD_CABINET_BOTTOM_TOP = 154.8; // planche du bas du meuble haut METOD (153 + 1.8)
const KITCHEN_LOCAL_SOUTH_Z = KITCHEN_SOUTH_WALL - ROOM_D;

/** Accessoires posés sur et sous le bloc cuisine, en coordonnées locales [KITCHEN_WEST_WALL, 0, ROOM_D]. */
export function KitchenCounterAccessories({ isPreview = false }: { isPreview?: boolean }) {
  return (
    <>
      {/* Spray sur le fond du meuble sous évier : pieds de 10 cm + panneau supérieur à 1,92 cm. */}
      <group position={[20, 10 + 1.92, 15]} rotation-y={Math.PI} userData={{ sceneItemRoot: true, itemName: 'Spray nettoyant sous évier cuisine' }}>
        <W5Bleach />
      </group>

      {/* Fond du meuble sous évier : second rangement perforé, à côté du spray. */}
      <group position={[20, 10 + 1.92, 39]} userData={{ sceneItemRoot: true, itemName: 'PLOGSVÄNG sous évier cuisine' }}>
        <Plogsvaeng />
        <group position={[0, 0.4, 0]} userData={{ sceneItemRoot: true, itemName: 'Éponge magique cuisine' }}><MagicSponge /></group>
      </group>

      {/* Fixation sur la sous-face de la planche basse (153 cm), à la jonction évier/plaques. */}
      <group position={[40 - 5 / 2, HOOD_CABINET_BOTTOM_TOP - 1.8, KITCHEN_LOCAL_SOUTH_Z - 10]}
        userData={{ sceneItemRoot: true, itemName: 'Crochet rotatif blanc à 7 griffes' }}>
        <SevenProngHook />
      </group>

      {/* Tasse rouge IKEA KEJSERLIG retournée à gauche du sèche-couvert, au bord avant du meuble haut */}
      <group position={[34, HOOD_CABINET_BOTTOM_TOP, 27.5]} rotation-y={Math.PI / 5} userData={{ sceneItemRoot: true, itemName: 'Tasse KEJSERLIG rouge' }}>
        <group position={[0, 9.5, 0]} rotation={[Math.PI, 0, 0]}>
          <Kejserlig90511501 />
        </group>
      </group>

      {/* TACKAN évier — plan cuisine (y=93), fond à droite de la niche */}
      <group position={[5, 93, KITCHEN_LOCAL_SOUTH_Z - 5]} userData={{ sceneItemRoot: true, itemName: 'Distributeur Tackan Cuisine' }}>
        <Tackan fillLevel={1 / 2} />
      </group>

      {/* Deux CITRONHAJ 8 cm (sel & herbes de Provence) sur la planche du bas du meuble haut, devant la hotte. */}
      <group position={[67, HOOD_CABINET_BOTTOM_TOP, 25.1]} userData={{ sceneItemRoot: true, itemName: 'CITRONHAJ Sel 8 cm' }}>
        <Citronhaj40553211 contents="salt" />
      </group>
      <group position={[73, HOOD_CABINET_BOTTOM_TOP, 25.1]} userData={{ sceneItemRoot: true, itemName: 'CITRONHAJ Herbes de Provence 8 cm' }}>
        <Citronhaj40553211 contents="herbes-de-provence" />
      </group>

      {/* Cuiseur à riz Senya SYCK-RC003/A & Faitout ANNONS */}
      <group position={[50, HOOD_SHELF_TOP, 41.5]} userData={{ sceneItemRoot: true, itemName: 'Cuiseur à riz Senya SYCK-RC003/A' }}>
        <SyckRc003a isPreview={isPreview} />
      </group>
      <group position={[86.5, HOOD_SHELF_TOP, 41.5]} rotation-y={Math.PI / 2} userData={{ sceneItemRoot: true, itemName: 'Faitout ANNONS' }}>
        <Annons80298474 />
      </group>

      {/* Brosse RINNIG */}
      <group position={[14, 93, KITCHEN_LOCAL_SOUTH_Z - 5]} userData={{ sceneItemRoot: true, itemName: 'Brosse RINNIG' }}>
        <Rinnig30407814 />
      </group>

      {/* BOHOLMEN : fond de cuve et centre de bonde à [20, 78, 26] dans la cuisine. */}
      <group position={[20, 78, 26]} userData={{ sceneItemRoot: true, itemName: 'Bouchon LILLVIKEN' }}>
        <Lillviken20317852 />
      </group>

      {/* PEPPRIG : deux éponges verticales contre la paroi intérieure côté robinet. */}
      {[14, 26].map(x => (
        <group key={x} position={[x, 86, 45.5]} rotation={[-Math.PI / 2 + Math.atan(0.055), 0, 0]} userData={{ sceneItemRoot: true, itemName: 'Éponge PEPPRIG rouge foncé' }}>
          <Pepprig70567650 />
        </group>
      ))}

      {/* KÖLVATTEN éclairage LED avec capteur — angle bas meuble haut METOD / mur ouest */}
      <group position={[1.8, 153, 41.5]} rotation={[Math.PI, Math.PI / 2, 0]} userData={{ sceneItemRoot: true, itemName: 'KÖLVATTEN éclairage LED avec capteur' }}>
        <Kolvatten00594176 actionState={{ on: false }} />
      </group>
    </>
  );
}

export function KitchenEquipment() {
  return (
    <MergedStaticGroup name="merged-kitchen-equipment">
      {/* Meubles Cuisine (évier, structure) */}
      <group position={KITCHEN_LOT.cuisineEquipment.position} rotation-y={KITCHEN_LOT.cuisineEquipment.rotationY} userData={{ skipMerge: true, sceneItemRoot: true, itemName: KITCHEN_LOT.cuisineEquipment.itemName }}>
        <RoutingObstacle id="cuisine-group"><CuisineGroup noDrona /></RoutingObstacle>
      </group>
    </MergedStaticGroup>
  );
}

// Pass 1 — Furniture (Structure & gros volumes)
export function KitchenFurniture() {
  const as = useFurnitureToggles([...getObjectActionIds('ninja-sp101')]);

  return (
    <MergedStaticGroup name="merged-kitchen-furniture">
      {/* Kallax Cuisine en séparation (structure sans Drona) */}
      <group position={KALLAX_CUISINE_POSITION} rotation={[0, KALLAX_CUISINE_ROTATION + Math.PI, 0]} userData={{ skipMerge: true, sceneItemRoot: true, itemName: 'Kallax Cuisine' }}>
        <RoutingObstacle id="kallax-cuisine"><KallaxCuisine actionState={as} noDrona /></RoutingObstacle>
      </group>

      {/* Poubelle TATAY — angle KallaxCuisine × Mackapar */}
      <KitchenTrashBin />
    </MergedStaticGroup>
  );
}

export function KitchenTrashBin() {
  const actionState = useFurnitureToggles(['bin-toggle']);
  const [parking, setParking] = useState(getKitchenTrashParking);
  useEffect(() => {
    const update = () => setParking(getKitchenTrashParking());
    document.addEventListener('kitchen-trash-clearance', update);
    return () => document.removeEventListener('kitchen-trash-clearance', update);
  }, []);
  const p = parking ?? KITCHEN_TRASH_POSITION;
  return <PositionTransition furnitureKey="trash-bin-position" x={p.x} z={p.z} ry={p.ry}>
    <group userData={{ sceneItemRoot: true, itemName: 'Poubelle Tatay' }}>
      <RoutingObstacle id="trash-bin"><TrashBin actionState={actionState} /></RoutingObstacle>
    </group>
  </PositionTransition>;
}

// Pass 2 — Furnishings (Habillage & confort fonctionnel)
export function KitchenFurnishings() {
  const cookingSizes = useRef({ rice: new Vector3(), pot: new Vector3() });
  const as = useFurnitureToggles(['lamp-kitchen-toggle', ...getObjectActionIds('syck-rc003a')]);
  const lightsHD = useSceneStore(state => state.layers.lightsHD);
  const { name, color, brightness } = useLightAppearance('lampKitchen', 0xfff5e6);
  const isKitchenLampOn = Boolean(as['lamp-kitchen-toggle']);

  return (
    <MergedStaticGroup name="merged-kitchen-furnishings">
      {/* Boîtes Drona intégrées à la cuisine */}
      <group position={[KITCHEN_WEST_WALL, 0, ROOM_D]} userData={{ sceneItemRoot: true, itemName: 'Boîtes Drona Cuisine' }}>
        <RoutingObstacle id="cuisine-drona"><CuisineDrona /></RoutingObstacle>
      </group>

      {/* Boîtes Drona intégrées au Kallax Cuisine */}
      <group position={KALLAX_CUISINE_POSITION} rotation={[0, KALLAX_CUISINE_ROTATION, 0]}>
        <KallaxCuisineDrona />
      </group>

      {/* Case gauche depuis la cuisine, juste sous l'étage du four (ouverture vers -Z local). */}
      <group position={KALLAX_CUISINE_POSITION} rotation-y={KALLAX_CUISINE_ROTATION}>
        <group position={[17.5, 76.5 + KALLAX_FRAME, -10]} userData={{ sceneItemRoot: true, itemName: 'Cif Infinite+Clean Kallax cuisine' }}>
          <CifInfiniteClean />
        </group>
        <group position={[27, 76.5 + KALLAX_FRAME, -10]} userData={{ sceneItemRoot: true, itemName: 'Essuie-tout Kallax cuisine' }}>
          <PaperTowelRoll />
        </group>

        {/* Case droite depuis la cuisine (-X local), juste sous l'étage du four. */}
        <group position={[-11.5, 76.5 + KALLAX_FRAME, -10]} rotation-y={Math.PI} userData={{ sceneItemRoot: true, itemName: 'Bellarom Chicorée Café Kallax cuisine' }}>
          <BellaromChicoreeCafe />
        </group>
        <group position={[-23.5, 76.5 + KALLAX_FRAME, -10]} rotation-y={Math.PI} userData={{ sceneItemRoot: true, itemName: 'Bellarom Cappuccino Chocolat Kallax cuisine' }}>
          <BellaromCappuccinoChocolat />
        </group>
        <group position={[-17.5, 76.5 + KALLAX_FRAME, 6]} rotation-y={Math.PI} userData={{ sceneItemRoot: true, itemName: 'Compote Vergers Gourmands Kallax cuisine' }}>
          <CompoteVergersGourmands />
        </group>
      </group>

      {/* IKEA 365+ — bord avant de la case supérieure gauche (riz 1/4, macaronis 3/4, semoule 2/4 de gauche à droite). */}
      <group position={KALLAX_CUISINE_POSITION} rotation={[0, KALLAX_CUISINE_ROTATION, 0]}>
        {IKEA365_JARS.map(({ contents, fillLevel }, i) => (
          <group key={contents}
            position={[w2 / 2 - KALLAX_FRAME - (i + 0.5) * KALLAX_CELL_WIDTH / IKEA365_COUNT, KALLAX_UPPER_CELL_BASE, -(KALLAX_DEPTH - IKEA365_LENGTH) / 2]}
            rotation-y={Math.PI / 2}
            userData={{ skipMerge: true, sceneItemRoot: true, itemName: 'Boîte IKEA 365+' }}>
            <KitchenCookingMotion recipe={contents}><Ikea36590066708 contents={contents} fillLevel={fillLevel} /></KitchenCookingMotion>
          </group>
        ))}
      </group>

      {/* Spray sur le fond du meuble sous évier : pieds de 10 cm + panneau supérieur à 1,92 cm. */}
      <group position={[KITCHEN_WEST_WALL + 20, 10 + 1.92, ROOM_D + 15]} rotation-y={Math.PI} userData={{ sceneItemRoot: true, itemName: 'Spray nettoyant sous évier cuisine' }}>
        <W5Bleach />
      </group>

      {/* Fond du meuble sous évier : second rangement perforé, à côté du spray. */}
      <group position={[KITCHEN_WEST_WALL + 20, 10 + 1.92, ROOM_D + 39]} userData={{ sceneItemRoot: true, itemName: 'PLOGSVÄNG sous évier cuisine' }}>
        <Plogsvaeng />
        <group position={[0, 0.4, 0]} userData={{ sceneItemRoot: true, itemName: 'Éponge magique cuisine' }}><MagicSponge /></group>
      </group>

      {/* Fixation sur la sous-face de la planche basse (153 cm), à la jonction évier/plaques.
          La platine de 5 cm reste entièrement à gauche du caisson de hotte (X local 40). */}
      <group position={[KITCHEN_WEST_WALL + 40 - 5 / 2, HOOD_CABINET_BOTTOM_TOP - 1.8, KITCHEN_SOUTH_WALL - 10]}
        userData={{ sceneItemRoot: true, itemName: 'Crochet rotatif blanc à 7 griffes' }}>
        <SevenProngHook />
      </group>

      {/* LILLHAVET — égouttoir dans le meuble haut cuisine */}
      <group position={[KITCHEN_WEST_WALL, 0, ROOM_D]} userData={{ sceneItemRoot: true, itemName: 'Égouttoir Lillhavet' }}>
        <CuisineLillhavet />
      </group>

      {/* Tasse rouge IKEA KEJSERLIG retournée à gauche du sèche-couvert, au bord avant du meuble haut */}
      <group position={[KITCHEN_WEST_WALL + 34, HOOD_CABINET_BOTTOM_TOP, ROOM_D + 27.5]} rotation-y={Math.PI / 5} userData={{ sceneItemRoot: true, itemName: 'Tasse KEJSERLIG rouge' }}>
        <group position={[0, 9.5, 0]} rotation={[Math.PI, 0, 0]}>
          <Kejserlig90511501 />
        </group>
      </group>

      {/* TACKAN évier — plan cuisine (y=93), fond à droite de la niche */}
      <group position={[KITCHEN_WEST_WALL + 5, 93, KITCHEN_SOUTH_WALL - 5]} userData={{ sceneItemRoot: true, itemName: 'Distributeur Tackan Cuisine' }}>
        <Tackan fillLevel={1 / 2} />
      </group>

      {/* Deux CITRONHAJ 8 cm (sel & herbes de Provence) sur la planche du bas du meuble haut, devant la hotte. */}
      <group position={[KITCHEN_WEST_WALL + 67, HOOD_CABINET_BOTTOM_TOP, ROOM_D + 25.1]} userData={{ sceneItemRoot: true, itemName: 'CITRONHAJ Sel 8 cm' }}>
        <Citronhaj40553211 contents="salt" />
      </group>
      <group position={[KITCHEN_WEST_WALL + 73, HOOD_CABINET_BOTTOM_TOP, ROOM_D + 25.1]} userData={{ sceneItemRoot: true, itemName: 'CITRONHAJ Herbes de Provence 8 cm' }}>
        <Citronhaj40553211 contents="herbes-de-provence" />
      </group>
      <group position={[KITCHEN_WEST_WALL + 50, HOOD_SHELF_TOP, ROOM_D + 41.5]} userData={{ skipMerge: true, sceneItemRoot: true, itemName: 'Cuiseur à riz Senya SYCK-RC003/A' }}>
        <KitchenCookingMotion vessel recipe="rice"><SyckRc003a actionState={as} onSize={size => cookingSizes.current.rice.copy(size)} /></KitchenCookingMotion>
      </group>
      <group position={[KITCHEN_WEST_WALL + 86.5, HOOD_SHELF_TOP, ROOM_D + 41.5]} rotation-y={Math.PI / 2} userData={{ skipMerge: true, sceneItemRoot: true, itemName: 'Faitout ANNONS' }}>
        <KitchenCookingMotion vessel><Annons80298474 onSize={size => cookingSizes.current.pot.copy(size)} /></KitchenCookingMotion>

      </group>
      <group position={[KITCHEN_WEST_WALL + 14, 93, KITCHEN_SOUTH_WALL - 5]} userData={{ sceneItemRoot: true, itemName: 'Brosse RINNIG' }}>
        <Rinnig30407814 />
      </group>
      {/* BOHOLMEN : fond de cuve et centre de bonde à [20, 78, 26] dans la cuisine. */}
      <group position={[KITCHEN_WEST_WALL + 20, 78, ROOM_D + 26]} userData={{ sceneItemRoot: true, itemName: 'Bouchon LILLVIKEN' }}>
        <Lillviken20317852 />
      </group>

      {/* PEPPRIG : deux éponges verticales contre la paroi intérieure côté robinet. */}
      {[14, 26].map(x => (
        <group key={x} position={[KITCHEN_WEST_WALL + x, 86, ROOM_D + 45.5]} rotation={[-Math.PI / 2 + Math.atan(0.055), 0, 0]} userData={{ sceneItemRoot: true, itemName: 'Éponge PEPPRIG rouge foncé' }}>
          <Pepprig70567650 />
        </group>
      ))}

      <KitchenCookingEffects sizes={cookingSizes} />

      {/* KÖLVATTEN éclairage LED avec capteur — angle bas meuble haut METOD / mur ouest */}
      <group
        position={KITCHEN_LOT.kolvatten.position}
        rotation={[Math.PI, KITCHEN_LOT.kolvatten.rotationY, 0]}
        userData={{
          skipMerge: true,
          sceneItemRoot: true,
          itemName: KITCHEN_LOT.kolvatten.itemName,
          pieMenu: { ...resolveLotPieMenu(KITCHEN_LOT.kolvatten)!, label: name ?? KITCHEN_LOT.kolvatten.pieMenuLabel! },
        }}
      >
        <Kolvatten00594176 actionState={{ on: isKitchenLampOn, lightColor: color, brightness }} />
        <pointLight
          position={[0, 5, 8]}
          intensity={isKitchenLampOn ? 20 * 100 ** 2 * brightness : 0}
          distance={200}
          decay={2}
          color={color}
          castShadow={lightsHD}
          shadow-mapSize={[1024, 1024]}
          shadow-bias={-0.001}
          shadow-camera-near={1}
          shadow-camera-far={400}
        />
      </group>
    </MergedStaticGroup>
  );
}
