/**
 * Neighbors.tsx — Structure architecturale sèche et lumineuse des 2 appartements voisins.
 * Affiche la dalle de sol à Y = 0 (qui recouvre l'herbe), le tracé au sol en rouge des murs
 * (plan 2D), les piliers pleins et uniquement les faces horizontales supérieures (+Y) des murs
 * et clôtures pour préserver une visibilité maximale sur le studio principal.
 */
import { useEffect, useMemo } from 'react';
import * as THREE from 'three';

import { NEIGHBOR_OFFSETS } from './environmentData';
import {
  DIAG_WALL_DEFS,
  DiagWall,
  GARDEN_PANEL_DEFS,
  PILLAR_DEFS,
  PILLAR_KITE_NE,
  PILLAR_KITE_SW,
  WALL_DEFS,
  WALL_H,
  WALL_THICKNESS,
} from './wallData';
import { SLAB_FOOTPRINT } from './building/roofData';
import { boxFaceMats, makeExtrudeGeo } from './building/buildingCommon';
import { MergedStaticGroup } from './building/MergedStaticGroup';
import { MAGAZINE_CUT_HEIGHT } from './photo/clipGeometryY';
import { useSceneStore } from './store/useSceneStore';

const FLOOR_TRACE_Y = 0.25;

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
  color: 0xc92a2a,
  roughness: 0.85,
  metalness: 0,
});

const neighborFenceTopMat = new THREE.MeshStandardMaterial({
  color: 0xcab69c,
  roughness: 0.86,
  metalness: 0,
});

// Seule la face horizontale supérieure (+Y) est rendue sur les murs et clôtures ; les piliers restent pleins.
const neighborWallTopMats = boxFaceMats({ '+y': neighborWallMat });
const neighborFenceMats = boxFaceMats({ '+y': neighborFenceTopMat });

function NeighborApartment({
  offsetX,
  offsetZ,
  pillarsOnly,
  effectiveWallH,
  diagPillarGeo,
  diagPillarSWGeo,
  floorGeo,
}: {
  offsetX: number;
  offsetZ: number;
  pillarsOnly: boolean;
  effectiveWallH: number;
  diagPillarGeo: THREE.BufferGeometry;
  diagPillarSWGeo: THREE.BufferGeometry;
  floorGeo: THREE.BufferGeometry;
}) {
  return (
    <group position={[offsetX, 0, offsetZ]} name={`neighbor-${offsetX}`}>
      <MergedStaticGroup key={`neighbor-floor-${offsetX}`} name="merged-neighbor-floor" castShadow={false}>
        <mesh geometry={floorGeo} material={neighborFloorMat} receiveShadow userData={{ brickType: 'floor' }} />
      </MergedStaticGroup>

      <MergedStaticGroup key={`neighbor-pillars-${offsetX}-${effectiveWallH}`} name="merged-neighbor-pillars">
        <group name="neighbor-pillars">
          {PILLAR_DEFS.map((p) => {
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
          key={`neighbor-walls-${offsetX}-${effectiveWallH}`}
          name="merged-neighbor-walls"
          castShadow={false}
        >
          <group name="neighbor-walls">
            {WALL_DEFS.filter(d => d.segKind !== 'door' && (d.yBase ?? 0) < effectiveWallH).map((d, i) => {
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

            {GARDEN_PANEL_DEFS.map((p, i) => {
              const panelH = Math.min(p.h, effectiveWallH);
              const panelCy = p.cy - p.h / 2 + panelH / 2;
              return (
                <mesh
                  key={`fence-${i}`}
                  position={[p.cx, panelCy, p.cz]}
                  material={neighborFenceMats}
                  receiveShadow
                  userData={{ brickType: 'wall' }}
                >
                  <boxGeometry args={[p.w, panelH, p.d]} />
                </mesh>
              );
            })}
          </group>

          <group name="neighbor-wall-floor-trace">
            {WALL_DEFS.filter(d => d.segKind !== 'door').map((d, i) => {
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

            {GARDEN_PANEL_DEFS.map((p, i) => (
              <mesh
                key={`trace-fence-${i}`}
                position={[p.cx, FLOOR_TRACE_Y, p.cz]}
                rotation-x={-Math.PI / 2}
                material={neighborWallTraceMat}
                receiveShadow
                userData={{ brickType: 'floor' }}
              >
                <planeGeometry args={[p.w, p.d]} />
              </mesh>
            ))}
          </group>
        </MergedStaticGroup>
      )}
    </group>
  );
}

export function Neighbors() {
  const pillarsOnly = useSceneStore((state) => Boolean(state.layers.pillarsOnly));
  const cutWalls = useSceneStore((state) => Boolean(state.layers.cutWalls));
  const effectiveWallH = cutWalls ? Math.min(WALL_H, MAGAZINE_CUT_HEIGHT) : WALL_H;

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

  useEffect(() => () => {
    diagGeos.diagPillar.dispose();
    diagGeos.diagPillarSW.dispose();
  }, [diagGeos]);

  useEffect(() => () => floorGeo.dispose(), [floorGeo]);

  return (
    <>
      {NEIGHBOR_OFFSETS.map((p) => (
        <NeighborApartment
          key={p.x}
          offsetX={p.x}
          offsetZ={p.z}
          pillarsOnly={pillarsOnly}
          effectiveWallH={effectiveWallH}
          diagPillarGeo={diagGeos.diagPillar}
          diagPillarSWGeo={diagGeos.diagPillarSW}
          floorGeo={floorGeo}
        />
      ))}
    </>
  );
}
