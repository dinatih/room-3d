import { memo, useLayoutEffect, useRef } from 'react';
import { Vector3, type BufferGeometry, type Group, type Mesh, type Object3D } from 'three';
import { Parquet } from '../scene/building/Floor';
import { LivingRoomMirrorReflectors, MirrorFrames } from '../scene/building/Mirrors';
import { MergedStaticGroup } from '../scene/building/MergedStaticGroup';
import { P, WX, WZ } from '../scene/building/Walls';
import { MAT_MAP } from '../scene/building/buildingCommon';
import { BED_DOUBLE_CENTER_POSITIONS, SINGLE_BED_POSITIONS } from '../scene/furniturePositions';
import { DoorLiving } from '../scene/items/DoorWhite';
import { GlassDoor } from '../scene/items/GlassDoor';
import { KitchenHoodDuct } from '../scene/items/BuildingPipes';
import { applyMagazineCut, MAGAZINE_CUT_HEIGHT } from '../scene/photo/clipGeometryY';
import {
  KitchenEquipment,
  KitchenFurnishings,
  KitchenFurniture,
} from '../scene/placements/KitchenPlacements';
import {
  LivingRoomDecor,
  LivingRoomFurnishings,
  LivingRoomFurniture,
  type LivingRoomBedLayout,
} from '../scene/placements/LivingRoomPlacements';
import {
  PILLAR_DEFS,
  WALL_DEFS,
  WALL_H,
  WALL_THICKNESS,
  pEast,
  pNorth,
  pSouth,
  pWest,
  pX,
  pZ,
  type PillarDef,
  type WallDef,
} from '../scene/wallData';

const LIVING_ROOM_PILLAR_IDS = new Set([
  'corner-nw', 'corner-nw-ext', 'glass-west', 'glass-west-ext',
  'glass-east', 'glass-east-ext', 'corner-ne', 'corner-ne-ext',
  'niche-beam', 'corner-sw', 'corner-se',
  'kitchen-nw', 'kitchen-ne', 'kitchen-sw', 'kitchen-se',
  'door-living-w', 'door-living-e',
]);

const LIVING_ROOM_PILLARS: readonly PillarDef[] = PILLAR_DEFS.filter(p => LIVING_ROOM_PILLAR_IDS.has(p.id));

const LIVING_ROOM_SOUTH_ZC = pZ('corner-sw');

function isLivingRoomWall(d: WallDef): boolean {
  if (d.segKind === 'door') return false;
  if (d.axis === 'z') {
    if (d.xc === pX('bath-ne')) return false;
    if (d.xc === pX('corner-sw') && d.z1 >= pSouth('corner-sw')) return false;
    if (d.xc === pX('corner-ne') && (d.z2 <= pNorth('corner-ne') || d.z1 >= pSouth('corner-se'))) return false;
    return d.z1 < pSouth('bath-nw');
  }
  return d.zc <= pZ('bath-nw');
}

const LIVING_ROOM_WALLS: readonly WallDef[] = WALL_DEFS.filter(isLivingRoomWall);

const LivingRoomShell = memo(function LivingRoomShell({ cutWalls }: { cutWalls: boolean }) {
  const wallHeight = cutWalls ? MAGAZINE_CUT_HEIGHT : WALL_H;
  const doorsRef = useRef<Group>(null);

  useLayoutEffect(() => {
    const group = doorsRef.current;
    if (!cutWalls || !group) return;
    const geomMap = new Map<Mesh, BufferGeometry>();
    const hidden: Object3D[] = [];
    const origin = new Vector3();
    group.updateMatrixWorld(true);
    group.getWorldPosition(origin);
    applyMagazineCut(group, origin.y + MAGAZINE_CUT_HEIGHT, geomMap, hidden);
    return () => {
      for (const [mesh, original] of geomMap) {
        if (mesh.geometry !== original) {
          mesh.geometry.dispose();
          mesh.geometry = original;
        }
      }
      for (const obj of hidden) obj.visible = true;
    };
  }, [cutWalls]);

  return (
    <group name="sims4-living-room-shell">
      <Parquet />
      <MergedStaticGroup key={cutWalls ? 'walls-135' : 'walls-full'} name="merged-sims4-living-room-walls">
        <group name="living-room-pillars">
          {LIVING_ROOM_PILLARS.map(p => (
            <P
              key={p.id}
              w={p.w ?? WALL_THICKNESS}
              h={wallHeight}
              d={p.d ?? WALL_THICKNESS}
              x={p.x}
              y={wallHeight / 2}
              z={p.z}
            />
          ))}
        </group>
        <group name="living-room-walls">
          {LIVING_ROOM_WALLS.map((d, i) => {
            let mat = MAT_MAP[d.mat ?? 'default'];
            if (d.axis === 'x' && (d.zc === LIVING_ROOM_SOUTH_ZC || d.zc === pZ('bath-nw'))) {
              mat = MAT_MAP.south;
            } else if (d.axis === 'z' && d.xc === pX('kitchen-ne')) {
              mat = MAT_MAP.east;
            } else if (d.axis === 'z' && d.xc === pX('kitchen-nw')) {
              mat = MAT_MAP.west;
            }
            const h = Math.min(d.h ?? WALL_H, wallHeight);
            return d.axis === 'z'
              ? <WZ key={i} xc={d.xc} z1={d.z1} z2={d.z2} mat={mat} h={h} yBase={d.yBase} t={d.t} />
              : <WX key={i} x1={d.x1} x2={d.x2} zc={d.zc} mat={mat} h={h} yBase={d.yBase} t={d.t} />;
          })}
        </group>
      </MergedStaticGroup>
      <group ref={doorsRef} userData={{ magazineCut: true }}>
        <group position={[(pEast('glass-west') + pWest('glass-east')) / 2, 105, 0]}>
          <GlassDoor />
        </group>
        <group position={[(pX('door-living-w') + pX('door-living-e')) / 2, 0, pZ('door-living-w')]}>
          <DoorLiving showFrame={false} />
        </group>
      </group>
      <MirrorFrames />
      <LivingRoomMirrorReflectors />
    </group>
  );
});

/**
 * Full Studio living room and kitchen aligned so the bed sits at local (0, 0, 0),
 * matching the comparator's UTÅKER single or double bed placement.
 */
export function Sims4FullLivingRoom({ bedMode, cutWalls = false }: { bedMode: LivingRoomBedLayout; cutWalls?: boolean }) {
  const anchor = bedMode === 'double' ? BED_DOUBLE_CENTER_POSITIONS[0] : SINGLE_BED_POSITIONS.west;
  return (
    <group name={`sims4-full-living-room-${bedMode}`} position={[-anchor.x, 0, -anchor.z]}>
      <LivingRoomShell cutWalls={cutWalls} />
      <LivingRoomFurniture bedLayout={bedMode} />
      <LivingRoomFurnishings bedLayout={bedMode} />
      <LivingRoomDecor includeRobots={false} />
      <KitchenEquipment />
      <KitchenFurniture />
      <KitchenFurnishings />
      <group position={[14, 0, 440]}>
        <KitchenHoodDuct />
      </group>
    </group>
  );
}
