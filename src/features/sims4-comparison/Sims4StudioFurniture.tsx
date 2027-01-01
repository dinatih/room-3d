import { Suspense, useEffect, useLayoutEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { Mesh, PlaneGeometry, Quaternion, Vector3, type Group, type Material, type MeshStandardMaterial } from 'three';
import { Reflector } from 'three/addons/objects/Reflector.js';
import { RugLarge } from '@features/scene/items/Rugs';
import { YogaMatModel } from '@features/scene/sims4/objects/YogaMats';
import { SIMS4_YOGA_MAT_MODEL_YAW } from '@features/scene/animations/sims4YogaManifest';
import { BATHTUB } from '../scene/bathtubData';
import { BED_FRAME_LENGTH, BED_FRAME_WIDTH } from '../scene/furniturePositions';
import { ArmrestSofa } from '../scene/items/ArmrestSofa';
import { Bathtub } from '../scene/items/Bathtub';
import { BirdFeeder } from '../scene/items/BirdFeeder';
import { Bollsidan30574370 } from '../scene/items/Bollsidan30574370';
import { HeartSponge, HeldW5Bleach, W5Bleach } from '../scene/items/CleaningProducts';
import { AirPerformerRemote } from '../scene/items/AirPerformerRemote';
import { KitchenHoodDuct } from '../scene/items/BuildingPipes';
import { Citronhaj40553211 } from '../scene/items/CitronhajFill';
import { createStaticGlbItem } from '../scene/items/createStaticGlbItem';
import { CuisineGroup, CuisineDrona, CuisineLillhavet } from '../scene/items/CuisineGroup';
import { DF, Drona } from '../scene/items/Drona';
import { DogBowl } from '../scene/items/DogBowl';
import { DoorLiving } from '../scene/items/DoorWhite';
import { KitchenCounterAccessories } from '../scene/placements/KitchenPlacements';
import { BathroomVanityAccessories } from '../scene/placements/BathroomPlacements';
import { KITCHEN_WEST_WALL, ROOM_D } from '../scene/wallData';
import { Fridge } from '../scene/items/Fridge';
import { GoogleNestMini } from '../scene/items/GoogleNestMini';
import { Havback49514017, HAVBACK_D } from '../scene/items/Havback49514017';
import { KabbaLaundryBag, KABBA_HANDLE_HEIGHT } from '../scene/items/KabbaLaundryBag';
import { KallaxSE } from '../scene/items/KallaxSE';
import { KallaxNE } from '../scene/items/KallaxNE';
import { KallaxNW } from '../scene/items/KallaxNW';
import { KallaxCuisine } from '../scene/items/KallaxCuisine';
import type { KallaxDronaSlidePreview } from './sims4Drona';
import { Lagerpoppel00561816 } from '../scene/items/Lagerpoppel00561816';
import { Laptop } from '../scene/items/Laptop';
import { NinjaSP101 } from '../scene/items/NinjaSP101';
import { GLB_65x65, NissedalGlbFrame } from '../scene/items/NissedalMirror';
import { Phone } from '../scene/items/Phone';
import { Scooter } from '../scene/items/Scooter';
import { Shower, SHOWER_D, SHOWER_W } from '../scene/items/Shower';
import { Smorkull, SMORKULL_MAX_SEAT_HEIGHT, SMORKULL_MIN_SEAT_HEIGHT } from '../scene/items/Smorkull';
import { SonySrsXb33 } from '../scene/items/SonySrsXb33';
import {
  Annons80298474, CreamBottle, DiorFahrenheit, Fornuft40428482, Fornuft90428489, Kejserlig90511501,
  MASSAGE_BOTTLE_GRIP_SCALE, MixaBebe, Nasfjallet10558045, OneBlade, OralBToothbrush, PottedYucca, RedPlate,
  SaladierRouge, TowelHangingLargeRed, Valbildad20467592,
} from '../scene/items/staticGlbCatalog';
import { Toilet } from '../scene/items/Toilet';
import { TOILET_BOWL_CENTER, TOILET_SEAT_Y } from '../scene/items/toiletRig';
import { TrashBin } from '../scene/items/TrashBin';
import { TV } from '../scene/items/TV';
import { UtakerFrame } from '../scene/items/UtakerFrame';
import { UtakerStack } from '../scene/items/UtakerStack';
import { utakerHasTopper, utakerMattressTop } from '../scene/items/utakerBedRig';
import { HeldVacuumCleaner } from '../scene/items/VacuumCleaner';
import { VacuumCleanerPart } from '../scene/items/VacuumCleanerPart';
import { HeldViledaSprayOne } from '../scene/items/ViledaSprayOne';
import { isSectionalSofaSeatedClip, type Sims4ObjectMeta } from './sims4Types';
import type { Sims4BedSupport } from './sims4BedContacts';
import { WEST_BED_SEAT_INVERSE } from './sims4SectionalBedRig';
import { SIMS4_LIMB_CHAINS, solveLimb } from './sims4CuddlePose';
import { SOFA_CUSHION_TOP } from '../scene/sims4/postures/furnitureContacts';
import { getDefinedObject } from '../scene/sims4/objects/definitionManager';
import { HeldKejserligMug } from '../scene/sims4/objects/DrinkVessel';
import { TOOTHBRUSH_HANDLE_Y, TOOTHBRUSH_ROTATION, TOOTHBRUSH_TIP_Z } from '../scene/sims4/interactions/objectContacts';
import { Sims4FullLivingRoom } from './Sims4FullLivingRoom';

const STUDIO_BED_STATE = { 'bed-double': true };
const EAST_SOFA_STATE = { 'sofa-arm-left': true };
const OPEN_TOILET_LID = { 'wc-lid-toggle': true };
const SHOWER_FLOOR_Y = getDefinedObject('shower')!.slots[0].offset![1];

const PhilipsKettle = createStaticGlbItem('/items/philips-hd9318/philips-hd9318.glb');
const PlasticWaterBottle = createStaticGlbItem('/items/plastic-water-bottle/PlasticWaterBottle.glb');
const KongStrongClassic = createStaticGlbItem('/items/kong-strong-classic/KongStrongClassic.glb');
const ToiletPlunger = createStaticGlbItem('/items/toilet-plunger/ToiletPlunger.glb');


function StudioToothbrush() {
  const [offsetY, setOffsetY] = useState(0);
  return (
    <group position-y={TOOTHBRUSH_HANDLE_Y}>
      <group quaternion={TOOTHBRUSH_ROTATION}>
        <group position-y={offsetY}>
          <OralBToothbrush onSize={size => setOffsetY(TOOTHBRUSH_TIP_Z - size.y)} />
        </group>
      </group>
    </group>
  );
}
// Height of the cover at the center of the unanimated Sims double bed.
const SIMS_BED_MATTRESS_Y = 56;
// Head edge of the bedding on bedDoubleC_01_set1, in local centimetres.
const SIMS_BED_MATTRESS_HEAD_Z = -117.3;
const STUDIO_BED_MATTRESS_LENGTH = 200;
export const STUDIO_BED_MATTRESS_Y = (utakerMattressTop('east', true) + utakerMattressTop('west', false)) / 2;

export function studioSingleBedSupport(
  meta?: Sims4ObjectMeta,
  position: Sims4BedSupport['position'] = [0, 0, 0],
  quaternion: Sims4BedSupport['quaternion'] = [0, 0, 0, 1],
  massage?: Sims4BedSupport['massage'],
): Sims4BedSupport | undefined {
  if (!meta?.bbox) return;
  const support = meta.rigAnchors?.['_bind_SB_blanket_Mid_'];
  return {
    position, quaternion,
    sourceBounds: meta.bbox,
    sourceHeight: massage ? meta.bbox.max[1] * 100 : support ? support.pos[1] * 100 : SIMS_BED_MATTRESS_Y,
    mattressHeight: utakerMattressTop('west', utakerHasTopper('west')),
    halfWidth: BED_FRAME_WIDTH / 2,
    halfLength: BED_FRAME_LENGTH / 2,
    massage,
  };
}
const DESK_SEATED_HEIGHT = 70;
const DESK_STANDING_HEIGHT = 103;
const DINING_TABLE_HEIGHT = 78;
// Bollsidan30574370 real dimensions: 68 cm (X) × 36 cm (Z).
const BOLLSIDAN_WIDTH_CM = 68;
const BOLLSIDAN_DEPTH_CM = 36;

function VanityMirrorReflector({ w, h, position }: { w: number; h: number; position: [number, number, number] }) {
  const reflector = useMemo(() => {
    const geometry = new PlaneGeometry(w, h);
    const mir = new Reflector(geometry, {
      textureWidth: 1024,
      textureHeight: 1024,
      color: 0xbbbbbb,
      multisample: 0,
    });
    mir.position.set(position[0], position[1], position[2]);
    return mir;
  }, [w, h, position[0], position[1], position[2]]);

  useEffect(() => () => {
    reflector.dispose();
    reflector.geometry.dispose();
  }, [reflector]);

  return <primitive object={reflector} />;
}

function FullBathroomSink() {
  return (
    <group position={[0, 0, -HAVBACK_D / 2]}>
      <group position={[0, 14, HAVBACK_D / 2]}>
        <Havback49514017 isPreview showSlotBones={false} />
      </group>
      {/* Dos opaque + miroir vasque Reflector 1024×1024 (63 × 90 cm, posé au-dessus du plan à Y=84) */}
      <mesh position={[0, 129, 0.5]}>
        <boxGeometry args={[63, 90, 0.6]} />
        <meshStandardMaterial color="#d8dee3" roughness={0.6} />
      </mesh>
      <VanityMirrorReflector w={63} h={90} position={[0, 129, 0.85]} />
      <BathroomVanityAccessories isPreview />
    </group>
  );
}

function FullKitchen() {
  return (
    <group>
      <CuisineGroup noDrona isPreview />
      <group rotation-y={Math.PI}>
        <group position={[-50, 0, -30]}>
          <CuisineDrona />
          <CuisineLillhavet />
          <KitchenCounterAccessories isPreview />
        </group>
        <group position={[14 - (KITCHEN_WEST_WALL + 50), 0, 440 - (ROOM_D + 30)]}>
          <KitchenHoodDuct />
        </group>
      </group>
    </group>
  );
}

function StudioSingleBed({ fullLivingRoom = false, cutLivingRoomWalls = false }: { fullLivingRoom?: boolean; cutLivingRoomWalls?: boolean }) {
  return (
    <group>
      <UtakerFrame side="west" />
      {fullLivingRoom && <Sims4FullLivingRoom bedMode="single" cutWalls={cutLivingRoomWalls} />}
    </group>
  );
}

const BED_STUDIO_KEYS = new Set([
  'bed',
  'singleBed',
  'singleBedSofa',
  'singleBedSectionalSofa',
  'singleBedLounge',
  'singleBedChaise',
]);

export function isBedStudioKey(key: string | null): boolean {
  return key !== null && BED_STUDIO_KEYS.has(key);
}

function smorkullSeatHeightForMeta(meta?: Sims4ObjectMeta): number {
  const seat = meta?.rigAnchors?.['_IKtarget_butt_'] ?? meta?.rigAnchors?.['_IKtarget_butt_0'];
  if (!seat) return SMORKULL_MIN_SEAT_HEIGHT;
  return Math.max(SMORKULL_MIN_SEAT_HEIGHT, Math.min(SMORKULL_MAX_SEAT_HEIGHT, 100 * seat.pos[1]));
}

const studioFurniture = new Map<string, { label: string; render: (anchorY: number, clip: string, meta?: Sims4ObjectMeta, fullLivingRoom?: boolean, cutLivingRoomWalls?: boolean, dronaSlide?: KallaxDronaSlidePreview) => ReactNode }>([
  ['sit', {
    label: 'Chaise de bureau SMÖRKULL',
    render: (_anchorY, _clip, meta) => (
      <Smorkull seatHeightOverride={smorkullSeatHeightForMeta(meta)} autoFitSitter />
    ),
  }],
  ['massagechair', {
    label: 'Chaise de bureau SMÖRKULL',
    render: () => <Smorkull seatHeightOverride={SMORKULL_MIN_SEAT_HEIGHT} autoFitSitter />,
  }],
  ['bed', {
    label: 'Lit double UTÅKER',
    render: (_anchorY, _clip, _meta, fullLivingRoom, cutLivingRoomWalls) => (
      <group position-z={SIMS_BED_MATTRESS_HEAD_Z + STUDIO_BED_MATTRESS_LENGTH / 2}>
        <UtakerStack actionState={STUDIO_BED_STATE} />
        <group position={[BED_FRAME_WIDTH / 2, utakerMattressTop('east', false), 0]}><Nasfjallet10558045 /></group>
        {fullLivingRoom && <Sims4FullLivingRoom bedMode="double" cutWalls={cutLivingRoomWalls} />}
      </group>
    ),
  }],
  ['singleBed', {
    label: 'Lit simple UTÅKER',
    render: (_anchorY, _clip, _meta, fullLivingRoom, cutLivingRoomWalls) => <StudioSingleBed fullLivingRoom={fullLivingRoom} cutLivingRoomWalls={cutLivingRoomWalls} />,
  }],
  ['singleBedSofa', {
    label: 'Lit simple UTÅKER',
    render: (_anchorY, _clip, meta, fullLivingRoom, cutLivingRoomWalls) => {
      const seat = meta?.rigAnchors?.['_IKtarget_butt_'] ?? meta?.rigAnchors?.['_IKtarget_butt_1'];
      const rotation = new Quaternion();
      if (seat) rotation.fromArray(seat.rot).normalize();
      rotation.multiply(WEST_BED_SEAT_INVERSE);
      return <group quaternion={rotation}><StudioSingleBed fullLivingRoom={fullLivingRoom} cutLivingRoomWalls={cutLivingRoomWalls} /></group>;
    },
  }],
  ['singleBedSectionalSofa', {
    label: 'Lit simple UTÅKER',
    render: (_anchorY, _clip, _meta, fullLivingRoom, cutLivingRoomWalls) => <group quaternion={WEST_BED_SEAT_INVERSE}><StudioSingleBed fullLivingRoom={fullLivingRoom} cutLivingRoomWalls={cutLivingRoomWalls} /></group>,
  }],
  ['singleBedLounge', {
    label: 'Lit simple UTÅKER',
    render: (_anchorY, _clip, _meta, fullLivingRoom, cutLivingRoomWalls) => <StudioSingleBed fullLivingRoom={fullLivingRoom} cutLivingRoomWalls={cutLivingRoomWalls} />,
  }],
  ['singleBedChaise', {
    label: 'Lit simple UTÅKER',
    // Centrer le matelas sur la cible de pied native prolonge le support devant l’assise.
    render: (_anchorY, _clip, meta, fullLivingRoom, cutLivingRoomWalls) => (
      <group position-z={(meta?.rigAnchors?.['_IKtarget_L_foot_']?.pos[2] ?? 0) * 100}>
        <StudioSingleBed fullLivingRoom={fullLivingRoom} cutLivingRoomWalls={cutLivingRoomWalls} />
      </group>
    ),
  }],
  ['sink', { label: 'Lavabo HAVBÄCK complet', render: () => <FullBathroomSink /> }],
  ['kitchenSink', {
    label: 'Cuisine complète (évier BOHOLMEN)',
    // Boholmen99157501 sits at (+30, 78, +4) in CuisineGroup local space.
    render: () => (
      <group position={[-30, 0, -4]}>
        <FullKitchen />
      </group>
    ),
  }],
  ['loungechair', {
    label: 'Canapé Est',
    render: () => <group rotation-y={Math.PI / 2}><ArmrestSofa isPreview actionState={EAST_SOFA_STATE} /></group>,
  }],
  ['sofa', { label: 'Canapé Est', render: () => <ArmrestSofa isPreview actionState={EAST_SOFA_STATE} /> }],
  ['computer', {
    label: 'Ordinateur Framework Laptop 13',
    render: (anchorY, clip, meta) => {
      const height = anchorY > 0 ? anchorY : clip.toLowerCase().includes('computerstand') ? DESK_STANDING_HEIGHT : DESK_SEATED_HEIGHT;
      // The desktop keyboard faces -Z and sits at the front of the Sims desk.
      const mouse = meta?.rigAnchors?.['_IKTarget_mouse'];
      return (
        <group position={[0, height - anchorY, (mouse?.pos[2] ?? 0) * 100]} rotation-y={Math.PI}>
          <group position-y={-height}><Bollsidan30574370 height={height} /></group>
          <Laptop isPreview />
        </group>
      );
    },
  }],
  ['phone', {
    label: 'Smartphone Xiaomi 17 Pro Max',
    render: () => <Phone />,
  }],
  ['toothbrush', {
    label: 'Brosse à dents électrique Oral-B',
    render: () => <StudioToothbrush />,
  }],
  ['razor', {
    label: 'Rasoir Philips OneBlade',
    render: () => <OneBlade />,
  }],
  ['mirror', {
    label: '3 miroirs NISSEDAL (mur séjour Sud)',
    render: () => (
      <group>
        {([0, 1, 2] as const).map(i => (
          <group key={i} position-y={i * 65.5}>
            <NissedalGlbFrame glb={GLB_65x65} />
          </group>
        ))}
      </group>
    ),
  }],
  ['tv', { label: 'TV CHiQ L32H7A', render: () => <TV isPreview /> }],
  ['smartspeaker', { label: 'Google Nest Mini', render: () => <GoogleNestMini isPreview /> }],
  ['counter', { label: 'Espace cuisine complet', render: () => <FullKitchen /> }],
  ['plate', { label: 'Assiette rouge', render: () => <RedPlate /> }],
  ['bowl', { label: 'Saladier rouge', render: () => <SaladierRouge /> }],
  ['fork', { label: 'Fourchette FÖRNUFT', render: () => <Fornuft40428482 /> }],
  ['toolspoon', { label: 'Cuillère FÖRNUFT', render: () => <Fornuft90428489 /> }],
  ['energydrink', {
    label: 'Kong Strong Urban Classic 25 cl',
    render: () => <group position-y={-13.4 / 2}><KongStrongClassic /></group>,
  }],
  ['drinktumbler', { label: 'Tasse KEJSERLIG rouge', render: () => <Kejserlig90511501 /> }],
  ['drinkcup', { label: 'Tasse KEJSERLIG rouge', render: () => <HeldKejserligMug /> }],
  ['drinkbottle', { label: 'Bouteille d’eau', render: () => <PlasticWaterBottle /> }],
  ['kettle', { label: 'Bouilloire Philips HD9318', render: () => <PhilipsKettle /> }],
  ['spicebottle', { label: 'Pot à épices CITRONHAJ', render: () => <Citronhaj40553211 contents="herbes-de-provence" /> }],
  ['pot', { label: 'Casserole ANNONS', render: () => <Annons80298474 /> }],
  ['stovecounter', { label: 'Plaque à induction VÄLBILDAD', render: () => <Valbildad20467592 /> }],
  ['trash', { label: 'Poubelle TATAY', render: () => <TrashBin /> }],
  ['hamper', { label: 'Sac à linge KABBA', render: () => <KabbaLaundryBag /> }],
  ['laundrybag', {
    label: 'Sac à linge KABBA rouge',
    render: () => <group position-y={-KABBA_HANDLE_HEIGHT}><KabbaLaundryBag /></group>,
  }],
  ['bake', { label: 'Four Ninja SP101', render: () => <NinjaSP101 isPreview /> }],
  ['clean', { label: 'Javel W5', render: () => <W5Bleach /> }],
  ['spraybottle', { label: 'Spray Javel W5', render: () => <HeldW5Bleach /> }],
  ['sponge', { label: 'Éponge cœur', render: () => <HeartSponge /> }],
  ['schoolprojectbox', {
    label: 'Boîte DRÖNA rouge',
    render: () => <group position-y={DF / 2}><Drona /></group>,
  }],
  ['kallaxDrona', {
    label: 'Kallax · Dröna',
    render: (_y, _clip, _meta, _full, _cut, slidePreview) => {
      switch (slidePreview?.shelf) {
        case 'se': return <KallaxSE isPreview noCaps slidePreview={slidePreview} />;
        case 'ne': return <KallaxNE isPreview slidePreview={slidePreview} />;
        case 'nw': return <KallaxNW isPreview noMannequins slidePreview={slidePreview} />;
        case 'kitchen': return <KallaxCuisine isPreview slidePreview={slidePreview} />;
        default: throw new Error('Kallax de la prévisualisation Dröna manquant');
      }
    },
  }],
  ['rug', { label: 'Grand tapis rouge', render: () => <RugLarge /> }],
  ['yogamat', { label: 'Tapis de yoga déplié', render: () => <group rotation-y={SIMS4_YOGA_MAT_MODEL_YAW}><YogaMatModel /></group> }],
  ['mop', { label: 'Balai Vileda 1-2-Spray ONE', render: () => <HeldViledaSprayOne /> }],
  ['vacuumstanding', { label: 'Aspirateur balai Rowenta X-Force Flex', render: () => <HeldVacuumCleaner /> }],
  ['vacuumhand', { label: 'Aspirateur à main Rowenta X-Force Flex', render: () => <VacuumCleanerPart part="VacuumHandheld" held /> }],
  ['plunger', { label: 'Ventouse WC rouge', render: () => <ToiletPlunger /> }],
  ['cologne', { label: 'Parfum Dior Fahrenheit', render: () => <DiorFahrenheit /> }],
  ['bottlelotion', { label: 'Flacon de crème', render: () => <CreamBottle /> }],
  ['bottlemassage', {
    label: 'Mixa Bébé',
    render: () => <group scale={MASSAGE_BOTTLE_GRIP_SCALE}><MixaBebe /></group>,
  }],
  ['towel', {
    label: 'Serviette de bain rouge',
    render: () => <group rotation-x={Math.PI / 2}><TowelHangingLargeRed /></group>,
  }],
  ['pillow', { label: 'Coussin LAGERPOPPEL', render: () => <Lagerpoppel00561816 /> }],
  ['birdfeeder', { label: 'Mangeoire à oiseaux', render: () => <BirdFeeder /> }],
  ['foodbowlpet', { label: 'Gamelle d’Ulotte', render: () => <DogBowl isPreview /> }],
  ['door', { label: 'Porte intérieure blanche', render: () => <DoorLiving isPreview /> }],
  ['remotetv', { label: 'Télécommande Philips Air Performer', render: () => <AirPerformerRemote /> }],
  ['pottedplants', { label: 'Yucca en pot', render: () => <PottedYucca /> }],
  ['bicycle', { label: 'Trottinette Xiaomi Electric Scooter 5 Pro', render: () => <Scooter isPreview /> }],
  ['stereo', { label: 'Enceinte Sony SRS-XB33', render: () => <SonySrsXb33 onSize={() => {}} /> }],
  ['toilet', {
    label: 'WC President',
    render: (_y, _clip, meta) => (
      <group position-z={(meta?.rigAnchors?.['_IKtarget_butt_']?.pos[2] ?? 0) * 100 - TOILET_BOWL_CENTER[2]}>
        <Toilet isPreview actionState={OPEN_TOILET_LID} showSlotBones={false} />
      </group>
    ),
  }],
  ['shower', { label: 'Cabine de douche', render: () => <group rotation-y={Math.PI}><Shower isPreview showSlotBones={false} /></group> }],
  ['bathtub', { label: 'Baignoire balnéo', render: () => <group rotation-y={Math.PI / 2}><Bathtub /></group> }],
  ['sled', { label: 'Baignoire balnéo', render: () => <Bathtub /> }],
  ['fridge', { label: 'Réfrigérateur LAGAN', render: () => <Fridge isPreview /> }],
  ['tableDesk', {
    label: 'Bureau BOLLSIDAN (1×)',
    render: (anchorY) => <Bollsidan30574370 height={anchorY > 0 ? anchorY : DESK_SEATED_HEIGHT} />,
  }],
  ['table2Z', {
    label: 'Table BOLLSIDAN (2× en Z · 2 pers.)',
    render: (anchorY, _clip, meta) => {
      const h = anchorY > 0 ? anchorY : meta?.bbox ? meta.bbox.max[1] * 100 : DINING_TABLE_HEIGHT;
      const dz = BOLLSIDAN_DEPTH_CM / 2;
      return (
        <>
          <group position-z={-dz}><Bollsidan30574370 height={h} /></group>
          <group position-z={dz} rotation-y={Math.PI}><Bollsidan30574370 height={h} /></group>
        </>
      );
    },
  }],
  ['table4X', {
    label: 'Table BOLLSIDAN (2× en X · 4 pers.)',
    render: (anchorY) => {
      const h = anchorY > 0 ? anchorY : DINING_TABLE_HEIGHT;
      const dx = BOLLSIDAN_WIDTH_CM / 2;
      return (
        <>
          <group position-x={-dx}><Bollsidan30574370 height={h} /></group>
          <group position-x={dx}><Bollsidan30574370 height={h} /></group>
        </>
      );
    },
  }],
]);

const studioFurnitureAliases: Readonly<Record<string, string>> = {
  beachtowel: 'towel',
  yoga: 'yogamat',
  bottlespray: 'spraybottle',
  cellphone: 'phone',
  drinkcuptea: 'drinkcup',
  drinkcupteahandle: 'drinkcup',
  drinktumlbershort: 'drinktumbler',
  electrickettle: 'kettle',
  gift: 'sponge',
  massagetable: 'singleBed',
  mixingbowl: 'bowl',
  oven: 'bake',
  ovencounter: 'bake',
  ovencountertop: 'bake',
  pillowx: 'pillow',
  pillowy: 'pillow',
  remote: 'remotetv',
  saladtossfork: 'fork',
  saladtossspoon: 'toolspoon',
  sinkcounter: 'kitchenSink',
  trashcanindoor: 'trash',
};

export function getStudioFurnitureKey(category: string | null, clip: string) {
  if (!category) return null;
  if (category === 'sit' && /^a2o_sectionalSofas_chaise/i.test(clip)) return 'singleBedChaise';
  if (category === 'sit' && isSectionalSofaSeatedClip(clip)) return 'singleBedSectionalSofa';
  if (category === 'dirtydish') {
    if (/_cleanUp_(bowl|mixingBowl)_/i.test(clip)) return 'bowl';
    if (/_cleanUp_plate_/i.test(clip)) return 'plate';
    if (/_cleanUp_(drinkTumbler(?:Short)?|espressoCup)_/i.test(clip)) return 'drinktumbler';
    if (/_cleanUp_pot_/i.test(clip)) return 'pot';
  }
  if (category === 'sink' && /washdish/i.test(clip)) return 'kitchenSink';
  if (category === 'bowl' && /washdish/i.test(clip) && !/bowl/i.test(clip)) return 'plate';
  if (category === 'hygieneobject') return /showertub/i.test(clip) ? 'bathtub' : 'shower';
  if (category === 'showertub' || category === 'hottub') return 'bathtub';
  if (category === 'bed_cuddle' || category === 'bunkbed') return 'bed';
  if (category === 'singlebed') return 'singleBed';
  if (category === 'desk') return 'table2Z';
  if (category === 'surface') return 'table2Z';
  return studioFurnitureAliases[category] ?? (studioFurniture.has(category) ? category : null);
}

export function hasStudioFurniture(category: string | null, clip = ''): boolean {
  return getStudioFurnitureKey(category, clip) !== null;
}

export function getStudioFurnitureLabel(key: string) {
  return studioFurniture.get(key)!.label;
}

const STUDIO_HALF_EXTENTS: Record<string, { x?: number; z?: number }> = {
  bathtub: { x: BATHTUB.length / 2, z: BATHTUB.width / 2 },
  shower: { x: SHOWER_W / 2, z: SHOWER_D / 2 },
  singleBedSofa: { z: BED_FRAME_WIDTH / 2 },
  sink: { z: HAVBACK_D / 2 },
  table2Z: { x: BOLLSIDAN_WIDTH_CM / 2, z: BOLLSIDAN_DEPTH_CM },
};

export interface StudioEdgeOffset {
  x: number;
  z: number;
  edge: '+X' | '-X' | '+Z' | '-Z';
}

export function studioFurnitureMassageChairOffset(
  meta?: Sims4ObjectMeta,
  rootBindStartPos?: readonly [number, number, number],
): StudioEdgeOffset | null {
  const seat = meta?.rigAnchors?.['_IKtarget_butt_'] ?? meta?.rigAnchors?.['_IKtarget_butt_0'];
  if (!seat || !rootBindStartPos || rootBindStartPos[1] >= 0.75) return null;
  const z = (rootBindStartPos[2] - seat.pos[2]) * 100;
  if (Math.abs(z) <= 0.05) return null;
  return { x: 0, z, edge: z < 0 ? '-Z' : '+Z' };
}

export function isActorOutsideSims4Object(
  meta?: Sims4ObjectMeta,
  leadPosCm?: readonly [number, number, number],
  objectPosCm?: readonly [number, number, number],
  objectQuat?: readonly [number, number, number, number],
): boolean {
  if (!meta?.bbox || !leadPosCm || !objectPosCm || !objectQuat) return false;
  const local = new Vector3(
    (leadPosCm[0] - objectPosCm[0]) / 100,
    0,
    (leadPosCm[2] - objectPosCm[2]) / 100,
  ).applyQuaternion(new Quaternion(objectQuat[0], objectQuat[1], objectQuat[2], objectQuat[3]).normalize().invert());
  const { min, max } = meta.bbox;
  return local.x < min[0] || local.x > max[0] || local.z < min[2] || local.z > max[2];
}

export function studioFurnitureEdgeOffset(
  key: string | null,
  meta?: Sims4ObjectMeta,
  leadPosCm?: readonly [number, number, number],
  objectPosCm?: readonly [number, number, number],
  objectQuat?: readonly [number, number, number, number],
): StudioEdgeOffset | null {
  if (!key || !meta?.bbox) return null;
  const half = STUDIO_HALF_EXTENTS[key];
  if (!half) return null;
  const { min, max } = meta.bbox;

  // Le bord avant du canapé Sims 4 est en +Z.
  if (key === 'singleBedSofa' && half.z !== undefined) {
    const z = max[2] * 100 - half.z;
    return Math.abs(z) > 0.05 ? { x: 0, z, edge: '+Z' } : null;
  }

  if (!leadPosCm || !objectPosCm || !objectQuat) return null;
  const local = new Vector3(
    (leadPosCm[0] - objectPosCm[0]) / 100,
    0,
    (leadPosCm[2] - objectPosCm[2]) / 100,
  ).applyQuaternion(new Quaternion(objectQuat[0], objectQuat[1], objectQuat[2], objectQuat[3]).normalize().invert());

  if (key === 'table2Z' && half.x !== undefined && half.z !== undefined) {
    const minX = min[0] * 100 + half.x;
    const maxX = max[0] * 100 - half.x;
    const x = minX <= maxX ? Math.max(minX, Math.min(maxX, local.x * 100)) : (min[0] + max[0]) * 50;
    const midZ = (min[2] + max[2]) / 2;
    const front = local.z >= midZ;
    const z = front ? max[2] * 100 - half.z : min[2] * 100 + half.z;
    if (Math.abs(x) <= 0.05 && Math.abs(z) <= 0.05) return null;
    return { x, z, edge: front ? '+Z' : '-Z' };
  }

  const candidates: Array<{ edge: StudioEdgeOffset['edge']; protrusion: number; x: number; z: number }> = [];
  if (half.z !== undefined) {
    candidates.push(
      { edge: '+Z', protrusion: local.z - max[2], x: 0, z: max[2] * 100 - half.z },
      { edge: '-Z', protrusion: min[2] - local.z, x: 0, z: min[2] * 100 + half.z },
    );
  }
  if (half.x !== undefined) {
    candidates.push(
      { edge: '+X', protrusion: local.x - max[0], x: max[0] * 100 - half.x, z: 0 },
      { edge: '-X', protrusion: min[0] - local.x, x: min[0] * 100 + half.x, z: 0 },
    );
  }

  let best: (typeof candidates)[number] | null = null;
  for (const cand of candidates) {
    if (cand.protrusion > 0 && (!best || cand.protrusion > best.protrusion)) {
      best = cand;
    }
  }
  if (!best || (Math.abs(best.x) <= 0.05 && Math.abs(best.z) <= 0.05)) return null;
  return { x: best.x, z: best.z, edge: best.edge };
}

// Keep both seated sled actors inside the 142 cm inner length of the bathtub (Z ∈ [-71, +71])
// with the rear actor clear of the curved back wall and the front actor's knees tucked tighter.
const SLED_BATHTUB_REAR_SHIFT_CM = 30;
const SLED_BATHTUB_FRONT_SHIFT_CM = -18;
// Bathtub rim centerline (width 70, wall thickness 4 -> X = ±33 cm; straight section Z ∈ [-38, +38]).
const BATHTUB_RIM_HALF_WIDTH_CM = BATHTUB.width / 2 - BATHTUB.wallThickness / 2;
const BATHTUB_RIM_STRAIGHT_HALF_Z_CM = BATHTUB.length / 2 - BATHTUB.cornerRadius - 2;
const BATHTUB_RIM_WRIST_Y_CM = BATHTUB.height + 3.5;
const BATHTUB_FOOT_MAX_Z_CM = 42;
const BATHTUB_FOOT_MIN_Y_CM = BATHTUB.floorHeight + 7;

export function studioSledBathtubShift(
  leadPos: readonly [number, number, number],
  partnerPos: readonly [number, number, number],
  leadQuat?: readonly [number, number, number, number],
  leadIsFront = false,
): { lead: [number, number, number]; partner: [number, number, number] } {
  const fwd = new Vector3(0, 0, 1);
  if (leadQuat) fwd.applyQuaternion(new Quaternion(leadQuat[0], leadQuat[1], leadQuat[2], leadQuat[3]).normalize());
  const leadShift = leadIsFront ? SLED_BATHTUB_FRONT_SHIFT_CM : SLED_BATHTUB_REAR_SHIFT_CM;
  const partnerShift = leadIsFront ? SLED_BATHTUB_REAR_SHIFT_CM : SLED_BATHTUB_FRONT_SHIFT_CM;
  return {
    lead: [
      leadPos[0] + fwd.x * leadShift,
      leadPos[1] + fwd.y * leadShift,
      leadPos[2] + fwd.z * leadShift,
    ],
    partner: [
      partnerPos[0] + fwd.x * partnerShift,
      partnerPos[1] + fwd.y * partnerShift,
      partnerPos[2] + fwd.z * partnerShift,
    ],
  };
}

const _tubQuat = new Quaternion();
const _tubInvQuat = new Quaternion();
const _tubOrigin = new Vector3();
const _tubLocal = new Vector3();
const _tubTargetW = new Vector3();
const _tubEndQ = new Quaternion();
const _tubUp = new Vector3();
const _tubBend = new Vector3();

/**
 * Studio bathtub sled pose adjustment:
 * - IK both hands onto the top rim of the bathtub (X = ±33 cm, Y = rim top + wrist offset).
 * - Bend the front actor's legs more so feet stay well inside the curved front wall.
 */
export function applySledBathtubIk(
  rigRoot: Group,
  role: 'rear' | 'front',
  tubPosCm: readonly [number, number, number],
  tubQuat: readonly [number, number, number, number],
): void {
  rigRoot.updateMatrixWorld(true);
  _tubOrigin.set(tubPosCm[0], tubPosCm[1], tubPosCm[2]);
  _tubQuat.set(tubQuat[0], tubQuat[1], tubQuat[2], tubQuat[3]).normalize();
  _tubInvQuat.copy(_tubQuat).invert();
  _tubUp.set(0, 1, 0).applyQuaternion(_tubQuat);

  const toLocal = (world: Vector3, out: Vector3) => out.copy(world).sub(_tubOrigin).applyQuaternion(_tubInvQuat);
  const toWorld = (local: Vector3, out: Vector3) => out.copy(local).applyQuaternion(_tubQuat).add(_tubOrigin);

  // Hands -> top rim rails
  for (let chain = 0; chain < 2; chain++) {
    const [uName, lName, hName] = SIMS4_LIMB_CHAINS[chain];
    const upper = rigRoot.getObjectByName(uName);
    const lower = rigRoot.getObjectByName(lName);
    const hand = rigRoot.getObjectByName(hName);
    if (!upper || !lower || !hand) continue;
    hand.getWorldPosition(_tubTargetW);
    hand.getWorldQuaternion(_tubEndQ);
    toLocal(_tubTargetW, _tubLocal);
    const sideSign = chain === 0 ? 1 : -1; // chain 0 = left (+X), chain 1 = right (-X)
    _tubLocal.x = sideSign * BATHTUB_RIM_HALF_WIDTH_CM;
    _tubLocal.y = BATHTUB_RIM_WRIST_Y_CM;
    _tubLocal.z = Math.max(-BATHTUB_RIM_STRAIGHT_HALF_Z_CM, Math.min(BATHTUB_RIM_STRAIGHT_HALF_Z_CM, _tubLocal.z));
    toWorld(_tubLocal, _tubTargetW);
    _tubBend.set(sideSign * 0.6, -0.5, -0.6).applyQuaternion(_tubQuat);
    solveLimb([upper, lower, hand], { position: _tubTargetW, rotation: _tubEndQ, weight: 1, bend: _tubBend });
  }

  // Front actor -> tuck legs further back inside the tub
  if (role === 'front') {
    for (let chain = 2; chain < 4; chain++) {
      const [uName, lName, fName] = SIMS4_LIMB_CHAINS[chain];
      const upper = rigRoot.getObjectByName(uName);
      const lower = rigRoot.getObjectByName(lName);
      const foot = rigRoot.getObjectByName(fName);
      if (!upper || !lower || !foot) continue;
      foot.getWorldPosition(_tubTargetW);
      foot.getWorldQuaternion(_tubEndQ);
      toLocal(_tubTargetW, _tubLocal);
      _tubLocal.z = Math.min(_tubLocal.z, BATHTUB_FOOT_MAX_Z_CM);
      _tubLocal.y = Math.max(_tubLocal.y, BATHTUB_FOOT_MIN_Y_CM);
      toWorld(_tubLocal, _tubTargetW);
      solveLimb([upper, lower, foot], { position: _tubTargetW, rotation: _tubEndQ, weight: 1, bend: _tubUp });
    }
  }
}

export function studioFurnitureHeightDelta(key: string | null, meta?: Sims4ObjectMeta) {
  const seat = meta?.rigAnchors?.[key === 'loungechair' ? '_IKtarget_butt_0' : '_IKtarget_butt_'] ?? meta?.rigAnchors?.['_IKtarget_butt_0'];
  switch (key) {
    case 'bed': {
      const blanket = meta?.rigAnchors?.['_bind_DB_blanket_Mid_L_'];
      return STUDIO_BED_MATTRESS_Y - (blanket ? 100 * blanket.pos[1] : SIMS_BED_MATTRESS_Y);
    }
    case 'singleBed':
    case 'singleBedSofa':
    case 'singleBedLounge': return 0;
    case 'singleBedChaise': return seat ? utakerMattressTop('west', utakerHasTopper('west')) - 100 * seat.pos[1] : 0;
    case 'loungechair': return seat ? SOFA_CUSHION_TOP - 100 * seat.pos[1] : 0;
    case 'sit': return seat ? smorkullSeatHeightForMeta(meta) - 100 * seat.pos[1] : 0;
    case 'toilet': return seat ? TOILET_SEAT_Y - 100 * seat.pos[1] : 0;
    case 'shower': return SHOWER_FLOOR_Y;
    case 'bathtub': {
      const floor = meta?.rigAnchors?.['_IKTarget_0'];
      return floor ? BATHTUB.floorHeight - 100 * floor.pos[1] : 0;
    }
    default: return 0;
  }
}

function FurnitureMaterials({ wireframe, children }: { wireframe: boolean; children: ReactNode }) {
  const root = useRef<Group>(null!);
  useLayoutEffect(() => {
    if (!wireframe) return;
    const originals = new Map<Mesh, Material | Material[]>();
    const copies = new Map<Material, Material>();
    function asWireframe(material: Material) {
      if (!('wireframe' in material)) return material;
      const existing = copies.get(material);
      if (existing) return existing;
      const copy = material.clone() as MeshStandardMaterial;
      copy.wireframe = true;
      copies.set(material, copy);
      return copy;
    }
    root.current.traverse(node => {
      if (!(node instanceof Mesh)) return;
      originals.set(node, node.material);
      node.material = Array.isArray(node.material) ? node.material.map(asWireframe) : asWireframe(node.material);
    });
    return () => {
      for (const [mesh, material] of originals) mesh.material = material;
      for (const material of copies.values()) material.dispose();
    };
  }, [wireframe]);

  return <group ref={root}>{children}</group>;
}

export function Sims4StudioFurniture({ furnitureKey, clip, anchorY = 0, meta, edgeOffset, wireframe, fullLivingRoom = false, cutLivingRoomWalls = false, dronaSlide }: {
  furnitureKey: string;
  clip: string;
  anchorY?: number;
  meta?: Sims4ObjectMeta;
  edgeOffset?: StudioEdgeOffset | null;
  wireframe: boolean;
  fullLivingRoom?: boolean;
  cutLivingRoomWalls?: boolean;
  dronaSlide?: KallaxDronaSlidePreview;
}) {
  const { label, render } = studioFurniture.get(furnitureKey)!;
  return (
    <Suspense fallback={null}>
      <group name={label} position-x={edgeOffset?.x ?? 0} position-z={edgeOffset?.z ?? 0}>
        <FurnitureMaterials key={furnitureKey} wireframe={wireframe}>
          {render(anchorY, clip, meta, fullLivingRoom, cutLivingRoomWalls, dronaSlide)}
        </FurnitureMaterials>
      </group>
    </Suspense>
  );
}
