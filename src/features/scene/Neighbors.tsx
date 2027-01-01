/**
 * Neighbors.tsx — Structure architecturale sèche et lumineuse des 2 appartements voisins.
 * - Voisin Ouest (Églantine) : dalle à Y = 0, revêtements sol (parquet, carrelage, plinthes),
 *   terrasse bois au nord, piliers pleins, tracé rouge au sol des murs et faces supérieures (+Y)
 *   des murs (sans palissade entre le studio et elle).
 * - Voisin Est (Damien) : dalle à Y = 0, terrasse bois au nord, uniquement les piliers béton
 *   et les traces au sol, avec le plan des cloisons et des surfaces.
 */
import { Suspense, useEffect, useMemo } from 'react';
import * as THREE from 'three';

import { NEIGHBOR_OFFSETS } from './environmentData';
import {
  BATH_EAST_WALL,
  BATH_NORTH_WALL,
  BATH_WEST_WALL,
  DIAG_WALL_DEFS,
  DiagWall,
  PILLAR_DEFS,
  PILLAR_KITE_NE,
  PILLAR_KITE_SW,
  SHOWER_SOUTH_WALL,
  WALL_DEFS,
  WALL_H,
  WALL_THICKNESS,
  pNorth,
  pSouth,
  pX,
} from './wallData';
import { getDefinedObject } from './sims4/objects/definitionManager';
import { RoutingObstacle } from './sims4/routing/RoutingObstacle';
import { Havback49514017, HAVBACK_D } from './items/Havback49514017';
import { Shower, SHOWER_D, SHOWER_W } from './items/Shower';
import { Toilet, TOILET_D, TOILET_W } from './items/Toilet';
import { SLAB_FOOTPRINT } from './building/roofData';
import { boxFaceMats, makeExtrudeGeo } from './building/buildingCommon';
import { Baseboards, BathSkirting, Parquet, Tile, createInteriorFloorHoles } from './building/Floor';
import { ApartmentFloorPlan } from './building/ApartmentFloorPlan';
import { MergedStaticGroup } from './building/MergedStaticGroup';
import { useSceneStore } from './store/useSceneStore';

const FLOOR_TRACE_Y = 0.25;
const CONCRETE_TRACE_COLOR = '#c92a2a';
// Retrait de 5 cm identique à BathroomPlacements pour dégager l'accès autour du WC.
const EGLANTINE_TOILET_INSET = 5;
const EGLANTINE_TOILET_FOOTPRINT = [
  { x: -TOILET_W / 2 + EGLANTINE_TOILET_INSET, z: -TOILET_D / 2 + EGLANTINE_TOILET_INSET },
  { x: TOILET_W / 2 - EGLANTINE_TOILET_INSET, z: -TOILET_D / 2 + EGLANTINE_TOILET_INSET },
  { x: TOILET_W / 2 - EGLANTINE_TOILET_INSET, z: TOILET_D / 2 - EGLANTINE_TOILET_INSET },
  { x: -TOILET_W / 2 + EGLANTINE_TOILET_INSET, z: TOILET_D / 2 - EGLANTINE_TOILET_INSET },
];
// Terrasse en bois partagée (Damien & Églantine) : entre la façade nord (z = -30) et la fin du mur jardin (z = -230).
export const NEIGHBOR_TERRACE = { x: (-20 + 316) / 2, z: (-230 + -30) / 2, width: 336, depth: 200 };

const neighborWallMat = new THREE.MeshStandardMaterial({
  color: 0xefece6,
  roughness: 0.88,
  metalness: 0,
});

const neighborFloorMat = new THREE.MeshStandardMaterial({
  color: 0xe6e1d8,
  roughness: 0.85,
  metalness: 0.02,
});

const neighborWallTraceMat = new THREE.MeshStandardMaterial({
  color: CONCRETE_TRACE_COLOR,
  roughness: 0.85,
  metalness: 0,
});

// Seule la face horizontale supérieure (+Y) est rendue sur les murs ; les piliers restent pleins.
const neighborWallTopMats = boxFaceMats({ '+y': neighborWallMat });

function createWoodTerraceMaterial(): THREE.MeshStandardMaterial {
  const width = 512;
  const height = 512;
  const canvas = document.createElement('canvas');
  canvas.width = width;
  canvas.height = height;
  const ctx = canvas.getContext('2d')!;

  let seed = 0x51A7BEE;
  const rng = () => {
    seed = (seed * 1664525 + 1013904223) >>> 0;
    return seed / 0xffffffff;
  };

  ctx.fillStyle = '#5a3d28';
  ctx.fillRect(0, 0, width, height);

  const plankCount = 12;
  const plankH = height / plankCount;
  const gap = 3;

  for (let row = 0; row < plankCount; row++) {
    const y0 = row * plankH + gap / 2;
    const h = plankH - gap;
    const lum = (rng() - 0.5) * 24;
    const r = Math.min(210, Math.max(125, Math.round(168 + lum)));
    const g = Math.min(165, Math.max(90, Math.round(122 + lum * 0.78)));
    const b = Math.min(120, Math.max(58, Math.round(80 + lum * 0.55)));
    ctx.fillStyle = `rgb(${r},${g},${b})`;
    ctx.fillRect(0, y0, width, h);

    // Subtle wood grain along each deck plank
    for (let i = 0; i < 36; i++) {
      const ly = y0 + rng() * h;
      const alpha = 0.04 + rng() * 0.08;
      ctx.strokeStyle = rng() < 0.55 ? `rgba(70,40,18,${alpha})` : `rgba(245,215,175,${alpha * 0.65})`;
      ctx.lineWidth = 0.8 + rng() * 1.4;
      ctx.beginPath();
      ctx.moveTo(0, ly);
      ctx.lineTo(width, ly + (rng() - 0.5) * 2.5);
      ctx.stroke();
    }
  }

  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  tex.repeat.set(NEIGHBOR_TERRACE.width / 160, NEIGHBOR_TERRACE.depth / 160);

  return new THREE.MeshStandardMaterial({
    map: tex,
    roughness: 0.74,
    metalness: 0.02,
  });
}

function isGardenBrickWall(d: (typeof WALL_DEFS)[number]): boolean {
  return d.axis === 'z' && d.xc === pX('corner-ne') && d.z1 === pSouth('garden-e') && d.z2 === pNorth('corner-ne');
}

function NeighborApartment({
  offsetX,
  offsetZ,
  isDamien,
  pillarsOnly,
  floorCoverings,
  effectiveWallH,
  diagPillarGeo,
  diagPillarSWGeo,
  floorGeo,
  terraceMat,
}: {
  offsetX: number;
  offsetZ: number;
  isDamien: boolean;
  pillarsOnly: boolean;
  floorCoverings: boolean;
  effectiveWallH: number;
  diagPillarGeo: THREE.BufferGeometry;
  diagPillarSWGeo: THREE.BufferGeometry;
  floorGeo: THREE.BufferGeometry;
  terraceMat: THREE.MeshStandardMaterial;
}) {
  const pillars = isDamien
    ? PILLAR_DEFS.filter(p => {
        const pp = p as { w?: number; d?: number };
        return Math.max(pp.w ?? WALL_THICKNESS, pp.d ?? WALL_THICKNESS) >= WALL_THICKNESS;
      })
    : PILLAR_DEFS.filter(p => p.id !== 'garden-e');
  const wallsForTrace = WALL_DEFS.filter(d => {
    if (d.segKind === 'door') return false;
    if (isDamien) return d.construction === 'concrete';
    return !isGardenBrickWall(d);
  });
  const showPlan = useSceneStore(state => state.layers.damienFloorPlan);

  return (
    <group position={[offsetX, 0, offsetZ]} name={isDamien ? 'neighbor-damien' : 'neighbor-eglantine'}>
      <MergedStaticGroup key={`neighbor-floor-${offsetX}-${!isDamien && floorCoverings}`} name="merged-neighbor-floor" castShadow={false}>
        <mesh geometry={floorGeo} material={neighborFloorMat} receiveShadow userData={{ brickType: 'floor' }} />
        <mesh
          position={[NEIGHBOR_TERRACE.x, 0, NEIGHBOR_TERRACE.z]}
          rotation-x={-Math.PI / 2}
          material={terraceMat}
          receiveShadow
          userData={{ brickType: 'floor' }}
        >
          <planeGeometry args={[NEIGHBOR_TERRACE.width, NEIGHBOR_TERRACE.depth]} />
        </mesh>
      </MergedStaticGroup>

      {isDamien && showPlan && !pillarsOnly && <ApartmentFloorPlan concreteColor={CONCRETE_TRACE_COLOR} />}

      {!isDamien && floorCoverings && (
        <>
          <MergedStaticGroup key={`eglantine-coverings-${offsetX}`} name="merged-eglantine-floor-coverings" castShadow={false}>
            <group name="eglantine-parquet-group" userData={{ itemName: 'Sol Parquet (Églantine)' }}>
              <Parquet />
            </group>
            <group name="eglantine-tile-group" userData={{ itemName: 'Carrelage Sol (Églantine)' }}>
              <Tile />
            </group>
          </MergedStaticGroup>
          <MergedStaticGroup key={`eglantine-skirting-${offsetX}`} name="merged-eglantine-skirting" userData={{ brickType: 'skirting', itemName: 'Plinthes (Églantine)' }}>
            <Baseboards />
            <BathSkirting />
          </MergedStaticGroup>
        </>
      )}

      {!isDamien && (
        <Suspense fallback={null}>
          <group name="eglantine-bathroom-equipment">
            <group position={[BATH_EAST_WALL - 76, 14, BATH_NORTH_WALL + HAVBACK_D / 2]} userData={{ sceneItemRoot: true, itemName: 'Meuble Vasque SDB (Églantine)', pieMenu: { label: 'Lavabo Salle de bain (Églantine)', actions: getDefinedObject('eglantine-vasque-sdb')!.slots.map(slot => `smart-object:::eglantine-vasque-sdb:::${slot.slotId}`) } }}>
              <RoutingObstacle id="eglantine-vasque-sdb"><Havback49514017 isPreview objectId="eglantine-vasque-sdb" /></RoutingObstacle>
            </group>
            <group position={[BATH_WEST_WALL + 60, 1, BATH_NORTH_WALL + TOILET_D / 2 + 1.5]} userData={{ skipMerge: true, sceneItemRoot: true, itemName: 'WC President (Églantine)', pieMenu: { label: 'WC President (Églantine)', actions: getDefinedObject('eglantine-toilet')!.slots.map(slot => `smart-object:::eglantine-toilet:::${slot.slotId}`) } }}>
              <RoutingObstacle id="eglantine-toilet" footprint={EGLANTINE_TOILET_FOOTPRINT}><Toilet isPreview objectId="eglantine-toilet" /></RoutingObstacle>
            </group>
            <group position={[BATH_WEST_WALL + SHOWER_W / 2, 0, SHOWER_SOUTH_WALL - SHOWER_D / 2]} userData={{ skipMerge: true, sceneItemRoot: true, itemName: 'Cabine de Douche (Églantine)', pieMenu: { label: 'Cabine de Douche (Églantine)', actions: getDefinedObject('eglantine-shower')!.slots.map(slot => `smart-object:::eglantine-shower:::${slot.slotId}`) } }}>
              <Shower objectId="eglantine-shower" />
            </group>
          </group>
        </Suspense>
      )}

      <MergedStaticGroup key={`neighbor-pillars-${offsetX}-${effectiveWallH}`} name="merged-neighbor-pillars" userData={{ magazineCut: true }}>
        <group name="neighbor-pillars">
          {pillars.map((p) => {
            const pp = p as { id: string; x: number; z: number; w?: number; d?: number; rot?: number };
            const pw = pp.w ?? WALL_THICKNESS;
            const pd = pp.d ?? WALL_THICKNESS;
            return (
              <mesh
                key={pp.id}
                position={[pp.x, effectiveWallH / 2, pp.z]}
                rotation-y={pp.rot ?? 0}
                material={neighborWallMat}
                castShadow
                receiveShadow
                userData={{ brickType: 'wall' }}
              >
                <boxGeometry args={[pw, effectiveWallH, pd]} />
              </mesh>
            );
          })}
          <mesh geometry={diagPillarGeo} material={neighborWallMat} castShadow receiveShadow userData={{ brickType: 'wall' }} />
          <mesh geometry={diagPillarSWGeo} material={neighborWallMat} castShadow receiveShadow userData={{ brickType: 'wall' }} />
        </group>
      </MergedStaticGroup>

      {!pillarsOnly && (
        <MergedStaticGroup
          key={`neighbor-walls-${offsetX}-${effectiveWallH}-${isDamien}`}
          name="merged-neighbor-walls"
          userData={{ magazineCut: true }}
          castShadow={false}
        >
          {!isDamien && (
            <group name="neighbor-walls">
              {WALL_DEFS.filter(d => d.segKind !== 'door' && !isGardenBrickWall(d) && (d.yBase ?? 0) < effectiveWallH).map((d, i) => {
                const segH = Math.min(d.h ?? WALL_H, effectiveWallH - (d.yBase ?? 0));
                const y = (d.yBase ?? 0) + segH / 2;
                const t = d.t ?? WALL_THICKNESS;
                if (d.axis === 'z') {
                  return (
                    <mesh key={i} position={[d.xc, y, (d.z1 + d.z2) / 2]} material={neighborWallTopMats} receiveShadow userData={{ brickType: 'wall' }}>
                      <boxGeometry args={[t, segH, d.z2 - d.z1]} />
                    </mesh>
                  );
                }
                return (
                  <mesh key={i} position={[(d.x1 + d.x2) / 2, y, d.zc]} material={neighborWallTopMats} receiveShadow userData={{ brickType: 'wall' }}>
                    <boxGeometry args={[d.x2 - d.x1, segH, t]} />
                  </mesh>
                );
              })}

              {DIAG_WALL_DEFS.map((d, i) => {
                const len = d.d2 - d.d1;
                const center = DiagWall.p((d.d1 + d.d2) / 2, DiagWall.depth / 2);
                return (
                  <mesh
                    key={`diag-${i}`}
                    position={[center.x, effectiveWallH / 2, center.z]}
                    rotation-y={DiagWall.rotY + Math.PI / 2}
                    material={neighborWallTopMats}
                    receiveShadow
                    userData={{ brickType: 'wall' }}
                  >
                    <boxGeometry args={[len, effectiveWallH, DiagWall.depth]} />
                  </mesh>
                );
              })}
            </group>
          )}

          <group name="neighbor-wall-floor-trace">
            {wallsForTrace.map((d, i) => {
              const t = d.t ?? WALL_THICKNESS;
              if (d.axis === 'z') {
                return (
                  <mesh
                    key={`trace-${i}`}
                    position={[d.xc, FLOOR_TRACE_Y, (d.z1 + d.z2) / 2]}
                    rotation-x={-Math.PI / 2}
                    material={neighborWallTraceMat}
                    receiveShadow
                    userData={{ brickType: 'floor' }}
                  >
                    <planeGeometry args={[t, d.z2 - d.z1]} />
                  </mesh>
                );
              }
              return (
                <mesh
                  key={`trace-${i}`}
                  position={[(d.x1 + d.x2) / 2, FLOOR_TRACE_Y, d.zc]}
                  rotation-x={-Math.PI / 2}
                  material={neighborWallTraceMat}
                  receiveShadow
                  userData={{ brickType: 'floor' }}
                >
                  <planeGeometry args={[d.x2 - d.x1, t]} />
                </mesh>
              );
            })}

            {DIAG_WALL_DEFS.map((d, i) => {
              const len = d.d2 - d.d1;
              const center = DiagWall.p((d.d1 + d.d2) / 2, DiagWall.depth / 2);
              return (
                <group
                  key={`trace-diag-${i}`}
                  position={[center.x, FLOOR_TRACE_Y, center.z]}
                  rotation-y={DiagWall.rotY + Math.PI / 2}
                >
                  <mesh rotation-x={-Math.PI / 2} material={neighborWallTraceMat} receiveShadow userData={{ brickType: 'floor' }}>
                    <planeGeometry args={[len, DiagWall.depth]} />
                  </mesh>
                </group>
              );
            })}
          </group>
        </MergedStaticGroup>
      )}
    </group>
  );
}

export function Neighbors() {
  const pillarsOnly = useSceneStore((state) => Boolean(state.layers.pillarsOnly));
  const floorCoverings = useSceneStore((state) => Boolean(state.layers.floorCoverings));
  const effectiveWallH = WALL_H;

  const diagGeos = useMemo(() => ({
    diagPillar: makeExtrudeGeo(PILLAR_KITE_NE, effectiveWallH),
    diagPillarSW: makeExtrudeGeo(PILLAR_KITE_SW, effectiveWallH),
  }), [effectiveWallH]);

  const floorGeo = useMemo(() => {
    const shape = new THREE.Shape(SLAB_FOOTPRINT.map(([x, z]) => new THREE.Vector2(x, -z)));
    const geo = new THREE.ShapeGeometry(shape);
    geo.rotateX(-Math.PI / 2);
    return geo;
  }, []);

  const eglantineFloorGeo = useMemo(() => {
    const shape = new THREE.Shape(SLAB_FOOTPRINT.map(([x, z]) => new THREE.Vector2(x, -z)));
    shape.holes.push(...createInteriorFloorHoles());
    const geo = new THREE.ShapeGeometry(shape);
    geo.rotateX(-Math.PI / 2);
    return geo;
  }, []);

  const terraceMat = useMemo(() => createWoodTerraceMaterial(), []);

  useEffect(() => () => {
    diagGeos.diagPillar.dispose();
    diagGeos.diagPillarSW.dispose();
  }, [diagGeos]);

  useEffect(() => () => floorGeo.dispose(), [floorGeo]);
  useEffect(() => () => eglantineFloorGeo.dispose(), [eglantineFloorGeo]);

  useEffect(() => () => {
    terraceMat.map?.dispose();
    terraceMat.dispose();
  }, [terraceMat]);

  return (
    <>
      {NEIGHBOR_OFFSETS.map((p, index) => (
        <NeighborApartment
          key={p.x}
          offsetX={p.x}
          offsetZ={p.z}
          isDamien={index === 1}
          pillarsOnly={pillarsOnly}
          floorCoverings={floorCoverings}
          effectiveWallH={effectiveWallH}
          diagPillarGeo={diagGeos.diagPillar}
          diagPillarSWGeo={diagGeos.diagPillarSW}
          floorGeo={index === 0 && floorCoverings ? eglantineFloorGeo : floorGeo}
          terraceMat={terraceMat}
        />
      ))}
    </>
  );
}
