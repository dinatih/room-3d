import { SockDryer20Loaded } from '../items/LaundryHousehold';
import { NavigationObstacle } from '../ai/navigation/NavigationObstacle';
import { getDiyChairParking } from '../ai/diyChairClearance';
import { getObjectActionIds } from '../objectActions';
import { useLightAppearance } from '../../home-assistant/useLightAppearance';
import { useState, useEffect, useRef } from 'react';
import * as THREE from 'three';

import { useFurnitureToggles } from '../utils/useFurnitureToggles';
import { useSceneStore } from '../store/useSceneStore';
import { useRobotVisibility } from '../store/useRobotVisibility';
import { MergedStaticGroup } from '../Building';
import { positionState } from '@features/scene/positionState';
import { SMART_OBJECTS } from '../ai/smartObjectRegistry';
import { PositionTransition } from '../utils/PositionTransition';
import { bedDaytimePositions, bedLayoutBlock } from '../ai/bedLayout';
import { appLog } from '@features/ui/AppConsole';

import { KallaxNE, KallaxNEDrona } from '../items/KallaxNE';
import { KALLAX_NE_POSITION, KALLAX_NE_ROTATION } from '../items/kallaxNeDrona';
import { KallaxSE, KallaxSEDrona } from '../items/KallaxSE';
import { getObjectTransform } from '../objectTransforms';
import { KallaxNW, KallaxNWDrona, KallaxNWMannequins } from '../items/KallaxNW';
import { KALLAX_NW_POSITION, KALLAX_NW_ROTATION } from '../items/dronaStorage';
import { JblCharge3 } from '../items/JblCharge3';
import { MackaparGroup, MackaparDrona, MackaparHangers } from '../items/MackaparGroup';
import { ClipHanger16Loaded } from '../items/ClipHanger16';
import { MannequinHead } from '../items/MannequinHead';
import { GoogleNestMini } from '../items/GoogleNestMini';
import { Mulig30179435, MuligHangers } from '../items/Mulig30179435';
import { ShoeHatRackCaps } from '../items/ShoeHatRack';
import { SHOE_HAT_RACK } from '../shoeHatRackData';
import { Smorkull, SMORKULL_FOOTPRINT } from '../items/Smorkull';
import { SeatSlotBones } from '../items/SeatSlotBones';
import { SneakersRed } from '../items/SneakersRed';
import { JordanHexMule } from '../items/JordanHexMule';
import { RugLarge, RugSmall } from '../items/Rugs';
import { ElectricSwatter } from '../items/ElectricSwatter';
import { Grejig40329868 } from '../items/Grejig40329868';
import { Stackstod60620144 } from '../items/Stackstod60620144';
import { Tjena80395489 } from '../items/Tjena80395489';
import { Lagerpoppel00561816 } from '../items/Lagerpoppel00561816';
import { MaillotInyeong } from '../items/MaillotInyeong';
import { Laptop } from '../items/Laptop';
import { LaptopStand, LAPTOP_STAND_TILT, LAPTOP_STAND_CENTER_HEIGHT } from '../items/LaptopStand';
import { Phone } from '../items/Phone';
import { HeartEarbudsUnlit } from '../items/HeartEarbudsUnlit';
import { Kejserlig90511501 } from '../items/Kejserlig90511501';
import { Backpack } from '../items/Backpack';
import { createStaticGlbItem } from '../items/createStaticGlbItem';
import { Dirigera10503406 } from '../items/Dirigera10503406';
import { MatterHub } from '../items/MatterHub';
import { CreamPump, AxeDeodorant } from '../items/CosmeticProducts';
import { DiorFahrenheit, GuerlainHabitRouge } from '../items/ToiletryProducts';
import { VacuumCleanerPart } from '../items/VacuumCleanerPart';
import { DroneCell, DF } from '../items/Drona';
import { DimpaCover } from '../items/DimpaCover';
import { Lack90282180 } from '../items/Lack90282180';
import { LampOla } from '../items/LampOla';
import { UtakerFrame } from '../items/UtakerFrame';
import { Nasfjallet10558045 } from '../items/Nasfjallet10558045';
import { Bollsidan30574370 } from '../items/Bollsidan30574370';
import { AirPerformer } from '../items/AirPerformer';
import { AirPerformerRemote } from '../items/AirPerformerRemote';
import { Fniss40295439 } from '../items/Fniss40295439';
import { TV } from '../items/TV';
import { TV_POSITION } from '../tvData';
import { MllseG2Pro } from '../items/MllseG2Pro';
import { RingDroneCam } from '../items/RingDroneCam';

import {
  FURNITURE_WALL_CLEARANCE,
  ROOM_W,
  ROOM_D,
  WALL_H,
  pSouth,
  KITCHEN_EAST_WALL,
  DOOR_START,
} from '../wallData';

import {
  DESK1_POSITIONS,
  DESK2_POSITIONS,
  SMORKULL_POSITIONS,
  AIRPERFORMER_POSITIONS,
  AIRPERFORMER_REMOTE_POSITIONS,
  DOUBLE_BED_POSITIONS,
  SINGLE_BED_POSITIONS,
  DIMPA_X,
} from '../furniturePositions';

const w2 = 75.5; // 2×Kallax : 2×33.5 + 2×3.5 + 1.5

const KALLAX_DEPTH = 39;
const KALLAX_SE_TRANSFORM = getObjectTransform('kallax-se')!;
const KALLAX_SE_Z = KALLAX_SE_TRANSFORM.position[2];
const KALLAX_SE_TOP = 2 * w2; // 151

const lackY = 187.5;
const lackCX = 13;
const lackCZ = pSouth('niche-beam') - 55;
const lackTopY = lackY + 5;
const mannRot = Math.atan2(150 - lackCX, 200 - lackCZ);

const MUL_D = 13;
const mulCZ = pSouth('niche-beam') - 150;

const MEUBLE_T_X = KALLAX_SE_TRANSFORM.position[0] + KALLAX_DEPTH / 2 - 13.75;
const MEUBLE_T_Z = KALLAX_SE_Z;
const MEUBLE_T_Y = KALLAX_SE_TOP + 50; // dessus kallax SE + freezer

const LAMP_ROT_Y = Math.atan2(ROOM_W / 2 - MEUBLE_T_X, ROOM_D / 2 - MEUBLE_T_Z);
const MACK_X = 32; // contre le mur Ouest en tenant compte de la profondeur du meuble et de l'alignement
// Measured on the upper cylindrical rail in the MACKAPÄR GLB (centre ≈188 cm).
const MACK_UPPER_RAIL_TOP = 189.08;
const MACK_LOWER_RAIL_TOP = 122.08;
// Loaded GLB is centred on its bounds. Offset of the hook from that centre,
// measured by generate-laundry-household.py (see laundry-household-manifest.json).
const SOCK_DRYER_HOOK_X = -0.4332;
const SOCK_DRYER_HOOK_Z = 3.1088;
const SOCK_DRYER_WIRE_DIAMETER = 0.34;
const MACK_HALF_DEPTH = 16.035; // structure du meuble seule, sans les Drona du haut qui débordent
const MACK_Z = ROOM_D - 38.251 * 2 - FURNITURE_WALL_CLEARANCE - MACK_HALF_DEPTH; // plaqué contre Kallax Cuisine
const DRONA_HALF_WIDTH = 16.64; // largeur du GLB Drona (33,28 cm), orientée le long de Z une fois pivotée de 90°
const DRONA_FLOOR_Z = MACK_Z - MACK_HALF_DEPTH - DRONA_HALF_WIDTH; // contre la face Nord du meuble Mackapär
const MIRROR_CX = (KITCHEN_EAST_WALL + DOOR_START) / 2; // centre des miroirs Nissedal D
// Source width is 67.469 model units, rather than metres; normalize to 16.1 cm.
const FreeboxPop = createStaticGlbItem('/items/freebox-pop/freebox-pop.glb', {
  scale: 16.1 / 67.46903991699219,
});
const Koppla = createStaticGlbItem('/items/koppla00314741/Koppla00314741.glb');

const SIT_H = 70;
const STAND_H = 103;

export function Beds() {
  const toggles = useFurnitureToggles(['bed-double']);
  const isDouble = !!toggles['bed-double'];
  const [doublePosIdx, setDoublePosIdx] = useState(0);
  const [restoredPositions, setRestoredPositions] = useState<Record<string, number>>();
  const appliedPositions = useRef(restoredPositions);


  useEffect(() => {
    const handler = (e: Event) => {
      const { key, index, positions } = (e as CustomEvent).detail as { key: string; index?: number; positions?: Record<string, number> };
      if (key === 'bed-position') {
        if (index !== undefined) {
          setDoublePosIdx(index);
          setRestoredPositions(positions);
          return;
        }
        const next = (doublePosIdx + 1) % DOUBLE_BED_POSITIONS.length;
        const reason = bedLayoutBlock(isDouble, next);
        if (reason) appLog('system', `Réaménagement des lits différé : ${reason}`, { category: 'object', action: 'bed_layout_blocked', reason });
        else setDoublePosIdx(next);
      }
    };
    document.addEventListener('furniture-toggle', handler);
    document.addEventListener('furniture-position-set', handler);
    return () => {
      document.removeEventListener('furniture-toggle', handler);
      document.removeEventListener('furniture-position-set', handler);
    };
  }, [isDouble, doublePosIdx]);

  useEffect(() => {
    positionState['bed-position'] = { idx: doublePosIdx, total: DOUBLE_BED_POSITIONS.length };
    positionState['bed-double'] = { idx: isDouble ? 1 : 0, total: 2 };
    positionState['bed-west-position'] = { idx: isDouble ? doublePosIdx : -1, total: DOUBLE_BED_POSITIONS.length };
    positionState['bed-east-position'] = { idx: isDouble ? doublePosIdx : -1, total: DOUBLE_BED_POSITIONS.length };
    useSceneStore.setState(state => ({ extraStates: { ...state.extraStates, 'bed-position': doublePosIdx === 1 } }));
  }, [doublePosIdx, isDouble]);

  const previousDouble = useRef(false);
  useEffect(() => {
    const keys = ['desk1-position', 'desk2-position', 'smorkull-position'];
    if (isDouble && !previousDouble.current) {
      for (const key of keys) bedDaytimePositions[key] = positionState[key]?.idx ?? 0;
    }
    const explicit = restoredPositions && appliedPositions.current !== restoredPositions;
    appliedPositions.current = restoredPositions;
    const east = doublePosIdx === 1;
    const positions: Record<string, number> = explicit
      ? Object.fromEntries(keys.flatMap(key => key in restoredPositions ? [[key, restoredPositions[key]]] : []))
      : isDouble ? {
      'smorkull-position': east ? SMORKULL_POSITIONS.length - 1 : 0,
      'desk1-position': east ? DESK1_POSITIONS.length - 1 : 1,
      'desk2-position': east ? DESK2_POSITIONS.length - 1 : 1,
    } : previousDouble.current ? { ...bedDaytimePositions } : {};
    previousDouble.current = isDouble;
    for (const [key, index] of Object.entries(positions)) {
      document.dispatchEvent(new CustomEvent('furniture-position-set', { detail: { key, index } }));
    }
  }, [isDouble, doublePosIdx, restoredPositions]);

  const currentDoublePos = DOUBLE_BED_POSITIONS[doublePosIdx];

  const westPos = isDouble
    ? currentDoublePos.west
    : SINGLE_BED_POSITIONS.west;

  const eastPos = isDouble
    ? currentDoublePos.east
    : SINGLE_BED_POSITIONS.east;

  const hoverActions = getObjectActionIds('utaker-stack').filter(id => isDouble || id !== 'bed-position');
  const doubleBedActions = isDouble ? SMART_OBJECTS['bed-double'].slots.map(slot => `smart-object:::bed-double:::${slot.slotId}`) : [];
  const westHoverActions = [
    ...hoverActions,
    ...(isDouble ? doubleBedActions : SMART_OBJECTS['bed-west'].slots.map(slot => `smart-object:::bed-west:::${slot.slotId}`)),
  ];
  const eastHoverActions = [
    ...hoverActions,
    ...(isDouble ? doubleBedActions : SMART_OBJECTS['bed-east'].slots.map(slot => `smart-object:::bed-east:::${slot.slotId}`)),
  ];
  const hoverLabel = isDouble
    ? `Lit Utåker Double (${currentDoublePos.label})`
    : 'Lit Utåker (Lits séparés)';

  const topperPos = isDouble
    ? { x: eastPos.x, y: 29, z: eastPos.z }
    : { x: westPos.x, y: 35, z: westPos.z };

  return (
    <>
      <PositionTransition furnitureKey="bed-west-position" x={westPos.x} z={westPos.z} ry={Math.PI / 2}>
        <group userData={{ sceneItemRoot: true, hoverAction: { label: hoverLabel, actions: westHoverActions } }}>
          <NavigationObstacle id="bed-west" owner={isDouble ? 'bed-double' : 'bed-west'}><UtakerFrame upper hasTopper={!isDouble} sleepSurface="BedWestSleepSurface" /></NavigationObstacle>
        </group>
      </PositionTransition>

      <PositionTransition furnitureKey="bed-east-position" x={eastPos.x} z={eastPos.z} ry={Math.PI / 2}>
        <group userData={{ sceneItemRoot: true, hoverAction: { label: hoverLabel, actions: eastHoverActions } }}>
          <NavigationObstacle id="bed-east" owner={isDouble ? 'bed-double' : 'bed-east'}><UtakerFrame hasTopper={isDouble} sleepSurface="BedEastSleepSurface" /></NavigationObstacle>
        </group>
      </PositionTransition>

      <PositionTransition x={topperPos.x} y={topperPos.y} z={topperPos.z} arc>
        <group
          userData={{
            skipMerge: true,
            sceneItemRoot: true,
            itemName: 'Surmatelas NÄSFJÄLLET',
            hoverAction: { label: hoverLabel, actions: isDouble ? eastHoverActions : westHoverActions },
          }}
        >
          <Nasfjallet10558045 />
        </group>
      </PositionTransition>
    </>
  );
}

export function Desks() {
  const [d1H, setD1H] = useState(SIT_H);
  const [d2H, setD2H] = useState(STAND_H);
  const [d1Size, setD1Size] = useState<THREE.Vector3>();
  const [d2Size, setD2Size] = useState<THREE.Vector3>();
  const [d1Pos, setD1Pos] = useState(0);
  const [d2Pos, setD2Pos] = useState(0);

  useEffect(() => {
    const handler = (e: Event) => {
      const { key, index } = (e as CustomEvent).detail as { key: string; index?: number };
      if (key === 'desk1-toggle') setD1H(h => (index ?? Number(h === SIT_H)) ? STAND_H : SIT_H);
      if (key === 'desk1-position') {
        setD1Pos(i => {
          const next = index ?? (i + 1) % DESK1_POSITIONS.length;
          positionState['desk1-position'] = { idx: next, total: DESK1_POSITIONS.length };
          return next;
        });
      }
      if (key === 'desk2-toggle') setD2H(h => (index ?? Number(h === SIT_H)) ? STAND_H : SIT_H);
      if (key === 'desk2-position') {
        setD2Pos(i => {
          const next = index ?? (i + 1) % DESK2_POSITIONS.length;
          positionState['desk2-position'] = { idx: next, total: DESK2_POSITIONS.length };
          return next;
        });
      }
    };
    document.addEventListener('furniture-toggle', handler);
    document.addEventListener('furniture-position-set', handler);
    return () => {
      document.removeEventListener('furniture-toggle', handler);
      document.removeEventListener('furniture-position-set', handler);
    };
  }, []);

  useEffect(() => {
    positionState['desk1-toggle'] = { idx: Number(d1H === STAND_H), total: 2 };
    positionState['desk2-toggle'] = { idx: Number(d2H === STAND_H), total: 2 };
  }, [d1H, d2H]);
  useEffect(() => { positionState['desk1-position'] = { idx: d1Pos, total: DESK1_POSITIONS.length }; }, [d1Pos]);
  useEffect(() => { positionState['desk2-position'] = { idx: d2Pos, total: DESK2_POSITIONS.length }; }, [d2Pos]);

  const p1 = DESK1_POSITIONS[d1Pos];
  const p2 = DESK2_POSITIONS[d2Pos];

  return (
    <>
      <PositionTransition furnitureKey="desk1-position" x={p1.x} z={p1.z} ry={p1.ry}>
        <group userData={{ hoverAction: { label: 'Bureau 1', actions: getObjectActionIds('desk-bollsidan-1') } }}>
          <group userData={{ sceneItemRoot: true }}>
            <NavigationObstacle id="desk-bollsidan-1" geometryKey={d1Size?.y}><Bollsidan30574370 height={d1H} onSize={setD1Size} /></NavigationObstacle>
          </group>
        </group>
      </PositionTransition>
      <PositionTransition furnitureKey="desk2-position" x={p2.x} z={p2.z} ry={p2.ry}>
        <group userData={{
          hoverAction: {
            label: 'Bureau 2',
            actions: [
              ...getObjectActionIds('desk-bollsidan-2'),
              'smart-object:::desk-bollsidan-2:::work-standing',
            ]
          }
        }}>
          <group userData={{ sceneItemRoot: true }}>
            <NavigationObstacle id="desk-bollsidan-2" geometryKey={d2Size?.y}><Bollsidan30574370 height={d2H} onSize={setD2Size} /></NavigationObstacle>
          </group>
        </group>
      </PositionTransition>
    </>
  );
}

export function DeskDecor() {
  const [d1H, setD1H] = useState(SIT_H);
  const [d2H, setD2H] = useState(STAND_H);
  const [d1Pos, setD1Pos] = useState(0);
  const [d2Pos, setD2Pos] = useState(0);

  useEffect(() => {
    const handler = (e: Event) => {
      const { key, index } = (e as CustomEvent).detail as { key: string; index?: number };
      if (key === 'desk1-toggle') setD1H(h => (index ?? Number(h === SIT_H)) ? STAND_H : SIT_H);
      if (key === 'desk1-position') setD1Pos(i => index ?? (i + 1) % DESK1_POSITIONS.length);
      if (key === 'desk2-toggle') setD2H(h => (index ?? Number(h === SIT_H)) ? STAND_H : SIT_H);
      if (key === 'desk2-position') setD2Pos(i => index ?? (i + 1) % DESK2_POSITIONS.length);
    };
    document.addEventListener('furniture-toggle', handler);
    document.addEventListener('furniture-position-set', handler);
    return () => {
      document.removeEventListener('furniture-toggle', handler);
      document.removeEventListener('furniture-position-set', handler);
    };
  }, []);

  const p1 = DESK1_POSITIONS[d1Pos];
  const p2 = DESK2_POSITIONS[d2Pos];

  return (
    <>
      <PositionTransition x={p1.x} z={p1.z} ry={p1.ry}>
        <group position={[0, d1H, 0]} rotation={[0, Math.PI, 0]} userData={{ skipMerge: true }}>
          <group position={[0, 0, 0]} userData={{ sceneItemRoot: true, skipMerge: true, itemName: 'Organiseur STACKSTOD Bureau 1' }}>
            <Stackstod60620144 />
          </group>
        </group>
      </PositionTransition>
      <PositionTransition x={p2.x} z={p2.z} ry={p2.ry}>
        <group position={[0, d2H, -8]} rotation={[0, Math.PI, 0]} userData={{ skipMerge: true }}>
          {/* 2 cm vers le fond du plateau (reculé de 10 cm pour que l écran ne traverse plus la fenêtre), dans le repère retourné des accessoires. */}
          <group position={[0, 0, -2]}>
            <group userData={{ sceneItemRoot: true, skipMerge: true, itemName: 'Support ordinateur GRIFFIN' }}>
              <LaptopStand />
            </group>
            <group userData={{
              sceneItemRoot: true,
              skipMerge: true,
              itemName: 'Ordinateur Portable',
              hoverAction: {
                label: 'Framework Laptop 13',
                actions: [
                  'smart-object:::desk-bollsidan-2:::work-standing',
                  ...getObjectActionIds('laptop'),
                ]
              }
            }}>
              <group position={[0, LAPTOP_STAND_CENTER_HEIGHT, 0]} rotation={[LAPTOP_STAND_TILT, 0, 0]}>
                <Laptop />
              </group>
            </group>
          </group>
          <group userData={{ sceneItemRoot: true, skipMerge: true, itemName: 'Smartphone' }}>
            <group position={[22, 0, 2]} rotation={[0, 0.15, 0]}>
              <Phone />
            </group>
          </group>
          {/* À côté du support (largeur 25,6 cm), derrière le téléphone. */}
          <group position={[22, 0, -14]} userData={{ sceneItemRoot: true, itemName: 'Écouteurs cœur sans lumière' }}>
            <HeartEarbudsUnlit />
          </group>
          <group userData={{ sceneItemRoot: true, skipMerge: true, itemName: 'Mug KEJSERLIG' }}>
            <group position={[-22, 0, -7]}>
              <Kejserlig90511501 />
            </group>
          </group>
        </group>
      </PositionTransition>
    </>
  );
}

export function OfficeChair() {
  const [posIdx, setPosIdx] = useState(0);
  const [parking, setParking] = useState(getDiyChairParking);
  useEffect(() => {
    const update = () => setParking(getDiyChairParking());
    document.addEventListener('diy-chair-clearance', update);
    return () => document.removeEventListener('diy-chair-clearance', update);
  }, []);
  useEffect(() => {
    const handler = (e: Event) => {
      const { key, index } = (e as CustomEvent).detail as { key: string; index?: number };
      if (key === 'smorkull-position') {
        setPosIdx(i => {
          const next = index ?? (i + 1) % SMORKULL_POSITIONS.length;
          positionState['smorkull-position'] = { idx: next, total: SMORKULL_POSITIONS.length };
          return next;
        });
      }
    };
    document.addEventListener('furniture-toggle', handler);
    document.addEventListener('furniture-position-set', handler);
    return () => {
      document.removeEventListener('furniture-toggle', handler);
      document.removeEventListener('furniture-position-set', handler);
    };
  }, []);
  useEffect(() => { positionState['smorkull-position'] = { idx: posIdx, total: SMORKULL_POSITIONS.length }; }, [posIdx]);
  const p = parking ?? SMORKULL_POSITIONS[posIdx];
  return (
    <PositionTransition furnitureKey="smorkull-position" x={p.x} z={p.z} ry={p.ry}>
      <group userData={{
        skipMerge: true,
        sceneItemRoot: true,
        itemName: 'Smörkull',
        hoverAction: {
          label: 'Chaise Smörkull',
          actions: [
            'smorkull-position',
            'smart-object:::chair-office:::sit',
          ]
        }
      }}>
        <NavigationObstacle id="chair-office" footprint={SMORKULL_FOOTPRINT}>
          <Smorkull />
          <SeatSlotBones name="chair-office-sit" seatY={45} approachZ={50} />
        </NavigationObstacle>
      </group>
    </PositionTransition>
  );
}

function AirPerformerPlacement() {
  const [posIdx, setPosIdx] = useState(0);
  const [remoteIdx, setRemoteIdx] = useState(0);

  useEffect(() => {
    const handler = (e: Event) => {
      const { key } = (e as CustomEvent).detail as { key: string };
      if (key === 'airperformer-position') {
        setPosIdx(i => (i + 1) % AIRPERFORMER_POSITIONS.length);
      } else if (key === 'airperformer-remote-position') {
        setRemoteIdx(i => (i + 1) % AIRPERFORMER_REMOTE_POSITIONS.length);
      }
    };
    document.addEventListener('furniture-toggle', handler);
    return () => document.removeEventListener('furniture-toggle', handler);
  }, []);

  useEffect(() => { positionState['airperformer-position'] = { idx: posIdx, total: AIRPERFORMER_POSITIONS.length }; }, [posIdx]);
  useEffect(() => { positionState['airperformer-remote-position'] = { idx: remoteIdx, total: AIRPERFORMER_REMOTE_POSITIONS.length }; }, [remoteIdx]);

  const p = AIRPERFORMER_POSITIONS[posIdx];
  const rp = AIRPERFORMER_REMOTE_POSITIONS[remoteIdx];

  return (
    <>
      <PositionTransition furnitureKey="airperformer-position" x={p.x} z={p.z} ry={p.ry}>
        <group userData={{ skipMerge: true, sceneItemRoot: true, itemName: 'Air Performer', hoverAction: { label: 'Air Performer', actions: getObjectActionIds('air-performer') } }}>
          <NavigationObstacle id="air-performer"><AirPerformer remoteDocked={remoteIdx === 0} /></NavigationObstacle>
        </group>
      </PositionTransition>
      {remoteIdx !== 0 && <PositionTransition furnitureKey="airperformer-remote-position" x={rp.x} y={rp.y ?? 0} z={rp.z} ry={rp.ry}>
        <AirPerformerRemote />
      </PositionTransition>}
    </>
  );
}

function LampOla_() {
  const { name, color, brightness } = useLightAppearance('lampOn', 0xffc266);
  const as = useFurnitureToggles(['lamp-toggle']);
  const lampOn = !!as['lamp-toggle'];
  const [lampSize, setLampSize] = useState<THREE.Vector3>();

  return (
    <group position={[MEUBLE_T_X, MEUBLE_T_Y, MEUBLE_T_Z - 10]} rotation-y={LAMP_ROT_Y}
      userData={{ skipMerge: true, sceneItemRoot: true, itemName: 'Lumière Séjour (OLA)', hoverAction: { label: name ?? 'Lumière Séjour (OLA)', actions: getObjectActionIds('lamp-ola') } }}>
      <LampOla onSize={setLampSize} actionState={{ on: lampOn, lightColor: color, brightness }} />
      <pointLight
        position={lampSize ? [0, lampSize.y, 0] : [0, 0, 0]}
        intensity={lampSize && lampOn ? 35 * 100 ** 2 * brightness : 0}
        distance={800}
        decay={2}
        color={color}
      />
    </group>
  );
}

const SNEAKER_PAIR_DX = 13.5;

function SneakersPair() {
  const pz = ROOM_D - 16;
  return (
    <>
      {[0.5, 36.5].flatMap(y => [-SNEAKER_PAIR_DX, SNEAKER_PAIR_DX].map(dx => (
        <group key={`${y}-${dx}`} position={[MIRROR_CX + dx, y, pz]} rotation-y={Math.PI / 6} userData={{ sceneItemRoot: true, itemName: 'Baskets Sneakers Rouges' }}>
          <SneakersRed />
        </group>
      )))}
    </>
  );
}

// Pass 1 — Furniture (Structure & gros volumes)
export function LivingRoomFurniture() {
  return (
    <MergedStaticGroup name="merged-living-room-furniture">
      {/* Meubles Kallax (structure sans Drona ni Mannequins) */}
      <group position={KALLAX_NW_POSITION} rotation={[0, KALLAX_NW_ROTATION, 0]} userData={{ skipMerge: true, sceneItemRoot: true, itemName: 'Kallax NW' }}>
        <NavigationObstacle id="kallax-nw"><KallaxNW noDrona noMannequins /></NavigationObstacle>
      </group>

      <group position={KALLAX_NE_POSITION} rotation={[0, KALLAX_NE_ROTATION, 0]} userData={{ skipMerge: true, sceneItemRoot: true, itemName: 'Kallax NE' }}>
        <NavigationObstacle id="kallax-ne"><KallaxNE noDrona /></NavigationObstacle>
      </group>

      <group position={KALLAX_SE_TRANSFORM.position} rotation={[0, KALLAX_SE_TRANSFORM.rotationY - Math.PI / 2, 0]} userData={{ skipMerge: true, sceneItemRoot: true, itemName: 'Kallax SE' }}>
        <NavigationObstacle id="kallax-se" compound><KallaxSE noDrona noCaps /></NavigationObstacle>
      </group>

      {/* Lits et Bureaux */}
      <Beds />
      <Desks />

      {/* Fauteuil Smörkull */}
      <OfficeChair />

      {/* Purificateur Air Performer */}
      <AirPerformerPlacement />

      {/* Meuble Mackapär (structure sans Drona ni cintres) */}
      <group position={[MACK_X, 0, MACK_Z]} rotation-y={Math.PI / 2} userData={{ skipMerge: true, sceneItemRoot: true, itemName: 'Meuble Mackapär' }}>
        <NavigationObstacle id="mackapar"><MackaparGroup noDrona noHangers /></NavigationObstacle>
      </group>

      {/* Rangement chaussures Grejig */}
      {[0, 18].map(y => (
        <group key={y} position={[MIRROR_CX, y, ROOM_D - 14]} userData={{ sceneItemRoot: true, itemName: `Range-chaussures Grejig ${y / 18 + 1}` }}>
          <NavigationObstacle id={`grejig-${y}`} owner="grejig"><Grejig40329868 /></NavigationObstacle>
        </group>
      ))}

      {/* Grand tapis sous la baie vitrée (côté droit, dans la longueur) */}
      <group position={[200, 0.5, 35]} rotation-y={Math.PI / 2} userData={{ sceneItemRoot: true, itemName: 'Grand tapis rouge' }}>
        <RugLarge />
      </group>

      {/* Petit tapis sous les range-chaussures */}
      <group position={[MIRROR_CX, 0.5, ROOM_D - 20]} rotation-y={Math.PI / 2} userData={{ sceneItemRoot: true, itemName: 'Petit tapis rouge' }}>
        <RugSmall />
      </group>

      {/* Poubelle Fniss Séjour */}
      <group position={[21, 1, 110]} userData={{ sceneItemRoot: true, itemName: 'Poubelle Fniss Séjour' }}>
        <NavigationObstacle id="fniss-living"><Fniss40295439 /></NavigationObstacle>
      </group>

      {/* Sacs Dimpa mur Ouest recouverts chacun d'un drap rouge (sacs d'origine masqués pour économiser ~133k tris) */}
      <group position={[DIMPA_X, 0, 155]} rotation-y={Math.PI / 2} userData={{ skipMerge: true, sceneItemRoot: true, itemName: 'Sac Dimpa Ouest 1' }}>
        <NavigationObstacle id="dimpa-1"><DimpaCover /></NavigationObstacle>
      </group>
      <group position={[DIMPA_X, 0, 220]} rotation-y={Math.PI / 2} userData={{ skipMerge: true, sceneItemRoot: true, itemName: 'Sac Dimpa Ouest 2' }}>
        <NavigationObstacle id="dimpa-2"><DimpaCover /></NavigationObstacle>
      </group>
    </MergedStaticGroup>
  );
}


// Pass 2 — Furnishings (Habillage & confort fonctionnel)
export function LivingRoomFurnishings() {
  const as = useFurnitureToggles(['tv-toggle']);

  return (
    <MergedStaticGroup name="merged-living-room-furnishings">
      {/* Étagère Lack */}
      <group position={[lackCX, lackY, lackCZ]} rotation={[0, Math.PI / 2, 0]} userData={{ sceneItemRoot: true, itemName: 'Étagère Lack' }}>
        <Lack90282180 />
      </group>

      {/* Penderie Mulig (structure sans cintres) */}
      <group position={[MUL_D, 222, mulCZ]} rotation={[0, 0, 0]} userData={{ sceneItemRoot: true, itemName: 'Penderie Mulig' }}>
        <Mulig30179435 noHangers />
      </group>

      {/* Boîtes Drona Kallax NW */}
      <group position={KALLAX_NW_POSITION} rotation={[0, KALLAX_NW_ROTATION, 0]}>
        <KallaxNWDrona />
      </group>

      {/* Boîtes Drona Kallax NE */}
      <group position={KALLAX_NE_POSITION} rotation={[0, KALLAX_NE_ROTATION, 0]}>
        <KallaxNEDrona />
      </group>

      {/* Boîtes Drona Kallax SE */}
      <group position={KALLAX_SE_TRANSFORM.position} rotation={[0, KALLAX_SE_TRANSFORM.rotationY - Math.PI / 2, 0]}>
        <KallaxSEDrona />
      </group>

      {/* Boîtes Drona Mackapär */}
      <group position={[MACK_X, 0, MACK_Z]} rotation-y={Math.PI / 2}>
        <MackaparDrona />
      </group>

      {/* Boîte Drona au sol mur Ouest */}
      <group position={[22, DF / 2 + 0.2, DRONA_FLOOR_Z]} rotation={[0, Math.PI / 2, 0]} userData={{ sceneItemRoot: true, itemName: 'Boîte Drona Sol Ouest' }}>
        <DroneCell />
      </group>


      {/* Lampe Ola */}
      <LampOla_ />

      {/* Objets et accessoires de travail posés sur les bureaux (Stackstod, Laptop, Phone, Mug) */}
      <DeskDecor />

      {/* Enceinte JBL Charge 3 sur Kallax NE (décalée vers le sud pour laisser place à l'organiseur TJENA) */}
      <group position={[KALLAX_NE_POSITION[0] - 15, 118, KALLAX_NE_POSITION[2] + w2 / 2 - 6]} userData={{ sceneItemRoot: true, itemName: 'Enceinte JBL Charge 3' }}>
        <JblCharge3 />
      </group>

      {/* Organiseur TJENA noir sur Kallax NE, au bord avant entre Variera et l'enceinte */}
      <group position={[KALLAX_NE_POSITION[0] - 10.25, 117.5, KALLAX_NE_POSITION[2] + 11.2]} rotation-y={-Math.PI / 2} userData={{ sceneItemRoot: true, itemName: 'Organiseur TJENA noir' }}>
        <Tjena80395489 />
      </group>

      {/* TV */}
      <group position={TV_POSITION} rotation-order="YXZ"
        rotation={[-Math.PI / 36, (3 * Math.PI) / 4, 0]} userData={{
          sceneItemRoot: true,
          skipMerge: true,
          itemName: 'Téléviseur',
          hoverAction: {
            label: 'TV CHiQ L32H7A',
            actions: getObjectActionIds('tv')
          }
        }}>
        <NavigationObstacle id="tv"><TV actionState={as} /></NavigationObstacle>
      </group>

      {/* Mini PC */}
      <group position={[ROOM_W - 25, 40, 30]} userData={{ sceneItemRoot: true, itemName: 'Mini PC MLLSE' }}>
        <MllseG2Pro />
      </group>

      {/* Google Nest Mini */}
      <group position={[7, 105, 90.5]} rotation={[-Math.PI / 2, 0, 0]} userData={{ sceneItemRoot: true, itemName: 'Google Nest Mini' }}>
        <GoogleNestMini />
      </group>
    </MergedStaticGroup>
  );
}

// Pass 3 — Decor (Détails & habillage de surface)
export function LivingRoomDecor() {
  const showRobots = useSceneStore(state => state.layers.robots ?? true);
  const visibleRobots = useRobotVisibility(state => state.visible);
  return (
    <>
    <MergedStaticGroup name="merged-living-room-decor">
      {/* Têtes de mannequin 1 (Kallax NW) et 3 (Meuble T) */}
      <group position={KALLAX_NW_POSITION} rotation={[0, KALLAX_NW_ROTATION, 0]}>
        <KallaxNWMannequins />
        {/* Planche latérale gauche du meuble en T, à côté de la tête.
            La planche droite accueille déjà le pistolet de massage. */}
        <group position={[59.5, 0, 0.75]} rotation-y={Math.PI}>
          <group position={[-20, 36.7, -2]} userData={{ sceneItemRoot: true, itemName: 'Dior Fahrenheit 100 ml' }}><DiorFahrenheit /></group>
          <group position={[-30, 36.7, -2]} userData={{ sceneItemRoot: true, itemName: 'Guerlain Habit Rouge 50 ml' }}><GuerlainHabitRouge /></group>
        </group>
      </group>

      {/* Tête de mannequin 2 sur Kallax NE (légèrement reculée pour dégager TJENA) */}
      <group position={[KALLAX_NE_POSITION[0] + KALLAX_DEPTH / 2 - 10, 118, KALLAX_NE_POSITION[2] + w2 / 2 - 9]} rotation-y={-Math.PI / 4} userData={{ skipMerge: true, itemName: 'Tête de mannequin 2', hoverAction: { label: 'Tête de mannequin 2', actions: ['mannequin-kallax-ne-random', 'mannequin-kallax-ne-wig', 'mannequin-kallax-ne-color', 'mannequin-kallax-ne-wind'] } }}>
        <MannequinHead mannequinId="kallax-ne" />
      </group>

      {/* Tête de mannequin 4 sur étagère Lack */}
      <group position={[lackCX, lackTopY, lackCZ]} rotation={[0, mannRot, 0]} userData={{ skipMerge: true, itemName: 'Tête de mannequin 4', hoverAction: { label: 'Tête de mannequin 4', actions: ['mannequin-lack-random', 'mannequin-lack-wig', 'mannequin-lack-color', 'mannequin-lack-wind'] } }}>
        <MannequinHead mannequinId="lack" />
      </group>

      {/* Tête de mannequin 5 sur meuble OLA */}
      <group position={[MEUBLE_T_X, MEUBLE_T_Y, MEUBLE_T_Z + 10]} rotation-y={LAMP_ROT_Y - Math.PI / 8} userData={{ skipMerge: true, itemName: 'Tête de mannequin 5', hoverAction: { label: 'Tête de mannequin 5', actions: ['mannequin-lamp-random', 'mannequin-lamp-wig', 'mannequin-lamp-color', 'mannequin-lamp-wind'] } }}>
        <MannequinHead mannequinId="lamp" />
      </group>

      {/* Coussins Lagerpoppel mur Est */}
      <group position={[ROOM_W - 10, WALL_H, ROOM_D / 2 - 38]} rotation={[0, -Math.PI / 2, -0.967]} userData={{ sceneItemRoot: true, itemName: 'Coussin LAGERPOPPEL 1 (Mur Est Nord)' }}>
        <group position={[29, -40, 0]}>
          <Lagerpoppel00561816 />
        </group>
      </group>
      <group position={[ROOM_W - 10, WALL_H, ROOM_D / 2 + 38]} rotation={[0, -Math.PI / 2, 0.967]} userData={{ sceneItemRoot: true, itemName: 'Coussin LAGERPOPPEL 2 (Mur Est Sud)' }}>
        <group position={[-29, -40, 0]}>
          <Lagerpoppel00561816 />
        </group>
      </group>

      {/* Maillot de foot Coréen Inyeong suspendu sur cintre au mur Est */}
      <group
        position={[ROOM_W - 6, 212, ROOM_D / 2]}
        rotation={[0, Math.PI / 2, 0]}
        userData={{ sceneItemRoot: true, itemName: 'Maillot Coréen - Inyeong', skipMerge: true }}
      >
        <mesh position={[0, 18.5, 3]} rotation={[Math.PI / 2, 0, 0]}>
          <cylinderGeometry args={[0.4, 0.4, 6, 8]} />
          <meshStandardMaterial color="#222222" roughness={0.3} metalness={0.8} />
        </mesh>
        <group position={[0, 18.5, 0]}><MaillotInyeong /></group>
      </group>

      {/* Sac à dos */}
      <group position={[17 / 2, 138, 258]} rotation={[0, Math.PI / 2, 0]} userData={{ sceneItemRoot: true, itemName: 'Sac à Dos' }}>
        <Backpack />
      </group>

      {/* Baskets Sneakers Rouges sur range-chaussures */}
      <SneakersPair />

      {/* Second sac sur les baskets du dernier étage, dos contre le miroir. */}
      <group position={[MIRROR_CX, 36.5 + 13.54, ROOM_D - 5.5 - 16.8 / 2]} rotation-y={Math.PI} userData={{ sceneItemRoot: true, itemName: 'Second sac à dos sur les baskets' }}>
        <Backpack />
      </group>

      {/* Paire de mules à droite du premier étage libéré. */}
      <group position={[MIRROR_CX + SNEAKER_PAIR_DX, 18.5, ROOM_D - 16]} userData={{ sceneItemRoot: true, itemName: 'Jordan Hex Mule SP — première étagère' }}>
        <JordanHexMule />
      </group>

      {/* Paire de Jordan Hex Mule SP sur le grand tapis sous la baie vitrée */}
      <group position={[220, 0.5, 35]} rotation-y={-0.28} userData={{ sceneItemRoot: true, itemName: 'Jordan Hex Mule SP' }}>
        <JordanHexMule />
      </group>

      {/* Cintres Mackapär (tringle haute) */}
      <group position={[MACK_X, 0, MACK_Z]} rotation-y={Math.PI / 2} userData={{ skipMerge: true, itemName: 'Cintres Mackapär' }}>
        <MackaparHangers />
      </group>

      {/* Barre haute, côté mur : sommet extérieur du fil à 3 mm du contact.
          Le bord gauche du tissu reste à environ 2 cm du mur Ouest.
          Les pinces 1, 6 et 16 décalent les vêtements de la barre basse. */}
      <group position={[MACK_X - 2, MACK_UPPER_RAIL_TOP + 0.3, MACK_Z + 0.8]} rotation-y={Math.PI / 2 + 1.05} userData={{ sceneItemRoot: true, itemName: 'Séchoir inox 16 pinces — trois tee-shirts noirs' }}>
        <ClipHanger16Loaded />
      </group>

      {/* Barre basse : séchoir en biais, pivoté autour du crochet.
          Le linge reste directement pincé, sans cintres ordinaires en dessous. */}
      <group position={[MACK_X + 8, MACK_LOWER_RAIL_TOP + SOCK_DRYER_WIRE_DIAMETER, MACK_Z]} rotation-y={Math.PI / 3} userData={{ sceneItemRoot: true, itemName: 'Séchoir 20 pinces — 10 paires de chaussettes et 10 caleçons rouges' }}>
        <group position={[-SOCK_DRYER_HOOK_X, 0, -SOCK_DRYER_HOOK_Z]}><SockDryer20Loaded /></group>
      </group>

      {/* Cintres Penderie Mulig */}
      <group position={[MUL_D, 222, mulCZ]} rotation={[0, 0, 0]} userData={{ skipMerge: true, itemName: 'Cintres Penderie Mulig' }}>
        <MuligHangers />
      </group>

      {/* Casquettes sur ShoeHatRack (flanc Kallax SE) */}
      <group position={KALLAX_SE_TRANSFORM.position} rotation={[0, KALLAX_SE_TRANSFORM.rotationY - Math.PI / 2, 0]}>
        {/* Produits de soin au bord avant du dessus du Kallax. */}
        <group position={[-7, MEUBLE_T_Y, -13]} userData={{ sceneItemRoot: true, itemName: 'Déodorant en spray (Axe)' }}><AxeDeodorant /></group>
        <group position={[3, MEUBLE_T_Y, -13]} userData={{ sceneItemRoot: true, itemName: 'Crème en distributeur' }}><CreamPump /></group>
        <group position={[-47.37 / 2, 0, 45 / 2]} rotation-y={-Math.PI} userData={{ skipMerge: true, itemName: 'Casquettes ShoeHatRack' }}>
          <group position={[SHOE_HAT_RACK.width / 2, 0, SHOE_HAT_RACK.depth / 2]}>
            <ShoeHatRackCaps />
          </group>
          {/* Troisième tablette depuis le bas : dessus à 37 + 1,5 cm. */}
          <group position={[12, 38.5, 13]} userData={{ sceneItemRoot: true, itemName: 'Freebox Pop (Serveur)' }}><FreeboxPop /></group>
          <group position={[32, 38.5, 13]} userData={{ sceneItemRoot: true, itemName: 'DIRIGERA' }}><Dirigera10503406 /></group>
          <group position={[49, 38.5, 13]} userData={{ sceneItemRoot: true, itemName: 'Hub Matter' }}><MatterHub /></group>
          {/* KOPPLA au bord avant de la deuxième tablette, prises vers le haut. */}
          <group position={[30, 22.5, 26 - 5.8164 / 2]} userData={{ sceneItemRoot: true, itemName: 'KOPPLA Prise quadruple' }}><Koppla /></group>
          {/* Rangement détaché de l'aspirateur, comme sur les photos. */}
          <group position={[0.8 + 17.1078 / 2, 54.5, 13]} rotation-y={Math.PI / 2} userData={{ sceneItemRoot: true, itemName: 'Aspirateur Rowenta — tube et brosse' }}>
            <VacuumCleanerPart part="VacuumTube" />
          </group>
          <group position={[39, 54.5, 13]} userData={{ sceneItemRoot: true, itemName: 'Aspirateur Rowenta — bloc moteur' }}>
            <VacuumCleanerPart part="VacuumHandheld" />
          </group>
          {/* Tapette électrique sur l'étage supérieur, à droite des porte-chapeaux */}
          <group position={[57.5, 54.5, 13]} rotation-y={-Math.PI / 2} userData={{ sceneItemRoot: true, itemName: 'Tapette électrique' }}>
            <ElectricSwatter />
          </group>
        </group>
      </group>
    </MergedStaticGroup>

    {/* Ring Drone Cam et sa base dans la boîte DRONA sur Kallax NE */}
    <group userData={{ sceneItemRoot: true, dynamicActor: true, skipMerge: true, itemName: 'Ring Drone Cam', hoverAction: { label: 'Ring Drone Cam', actions: getObjectActionIds('ring-drone-cam') } }}>
      {showRobots && visibleRobots.includes('ring-drone-cam') && <RingDroneCam />}
    </group>
    </>
  );
}
