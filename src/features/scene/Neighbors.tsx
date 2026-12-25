/**
 * Neighbors.tsx — Structure architecturale sèche et lumineuse des 2 appartements voisins.
 * - Voisin Ouest (Églantine) : dalle à Y = 0, terrasse bois au nord, piliers pleins,
 *   tracé rouge au sol des murs, faces supérieures (+Y) des murs et nouvelle palissade
 *   moderne à lames bois / poteaux anthracite côté jardin.
 * - Voisin Est (Damien) : dalle à Y = 0, terrasse bois au nord, uniquement les piliers béton
 *   et le tracé rouge au sol des murs béton (aucun mur placo ni face verticale de mur).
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
// Terrasse en bois partagée (Damien & Églantine) : entre la façade nord (z = -30) et la fin du mur jardin (z = -230).
const NEIGHBOR_TERRACE = { x: (-20 + 316) / 2, z: (-230 + -30) / 2, width: 336, depth: 200 };

// Palissade moderne entre le studio et Églantine (remplace l'ancien panneau côté Églantine).
const FENCE_Z_MIN = Math.min(...GARDEN_PANEL_DEFS.map(p => p.cz - p.d / 2));
const FENCE_Z_MAX = Math.max(...GARDEN_PANEL_DEFS.map(p => p.cz + p.d / 2));
const FENCE_X = GARDEN_PANEL_DEFS[0].cx;
const FENCE_BAY_COUNT = 3;
const FENCE_POST_SIZE = 7;
const FENCE_SLAT_THICKNESS = 2.8;
const FENCE_SLAT_HEIGHT = 11;
const FENCE_SLAT_GAP = 3;
const FENCE_BASE_HEIGHT = 190;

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

const fencePostMat = new THREE.MeshStandardMaterial({
  color: 0x2f3338,
  roughness: 0.45,
  metalness: 0.65,
});

const fenceSlatLightMat = new THREE.MeshStandardMaterial({
  color: 0xb88454,
  roughness: 0.72,
  metalness: 0.02,
});

const fenceSlatDarkMat = new THREE.MeshStandardMaterial({
  color: 0xa47144,
  roughness: 0.75,
  metalness: 0.02,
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

function ModernSlattedFence({ height }: { height: number }) {
  const totalLength = FENCE_Z_MAX - FENCE_Z_MIN;
  const bayLength = (totalLength - FENCE_POST_SIZE * (FENCE_BAY_COUNT + 1)) / FENCE_BAY_COUNT;
  const railH = 3.5;
  const slatStep = FENCE_SLAT_HEIGHT + FENCE_SLAT_GAP;
  const bottomMargin = 4;
  const usableH = Math.max(0, height - railH - bottomMargin);
  const slatCount = Math.floor(usableH / slatStep);
  const postPositions = Array.from({ length: FENCE_BAY_COUNT + 1 }, (_, i) =>
    FENCE_Z_MIN + FENCE_POST_SIZE / 2 + i * (bayLength + FENCE_POST_SIZE));

  return (
    <MergedStaticGroup key={`eglantine-modern-fence-${height}`} name="merged-eglantine-fence">
      <group name="eglantine-modern-fence">
        {/* Poteaux anthracite */}
        {postPositions.map((pz, i) => (
          <mesh
            key={`post-${i}`}
            position={[FENCE_X, height / 2, pz]}
            material={fencePostMat}
            castShadow
            receiveShadow
            userData={{ brickType: 'wall' }}
          >
            <boxGeometry args={[FENCE_POST_SIZE, height, FENCE_POST_SIZE]} />
          </mesh>
        ))}

        {/* Lisse haute anthracite */}
        <mesh
          position={[FENCE_X, height - railH / 2, (FENCE_Z_MIN + FENCE_Z_MAX) / 2]}
          material={fencePostMat}
          castShadow
          receiveShadow
          userData={{ brickType: 'wall' }}
        >
          <boxGeometry args={[FENCE_POST_SIZE, railH, totalLength]} />
        </mesh>

        {/* Lames horizontales en bois chaleureux avec jours fins */}
        {Array.from({ length: FENCE_BAY_COUNT }, (_, bay) => {
          const bayZ = FENCE_Z_MIN + FENCE_POST_SIZE + bayLength / 2 + bay * (bayLength + FENCE_POST_SIZE);
          return Array.from({ length: slatCount }, (_, row) => {
            const sy = bottomMargin + FENCE_SLAT_HEIGHT / 2 + row * slatStep;
            const mat = (row + bay) % 2 === 0 ? fenceSlatLightMat : fenceSlatDarkMat;
            return (
              <mesh
                key={`slat-${bay}-${row}`}
                position={[FENCE_X, sy, bayZ]}
                material={mat}
                castShadow
                receiveShadow
                userData={{ brickType: 'wall' }}
              >
                <boxGeometry args={[FENCE_SLAT_THICKNESS, FENCE_SLAT_HEIGHT, bayLength]} />
              </mesh>
            );
          });
        })}
      </group>
    </MergedStaticGroup>
  );
}

function NeighborApartment({
  offsetX,
  offsetZ,
  isDamien,
  pillarsOnly,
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
    : PILLAR_DEFS;
  const wallsForTrace = WALL_DEFS.filter(d => d.segKind !== 'door' && (!isDamien || d.construction === 'concrete'));
  const fenceH = Math.min(FENCE_BASE_HEIGHT, effectiveWallH);

  return (
    <group position={[offsetX, 0, offsetZ]} name={isDamien ? 'neighbor-damien' : 'neighbor-eglantine'}>
      <MergedStaticGroup key={`neighbor-floor-${offsetX}`} name="merged-neighbor-floor" castShadow={false}>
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

      <MergedStaticGroup key={`neighbor-pillars-${offsetX}-${effectiveWallH}`} name="merged-neighbor-pillars">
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

      {!pillarsOnly && !isDamien && <ModernSlattedFence height={fenceH} />}

      {!pillarsOnly && (
        <MergedStaticGroup
          key={`neighbor-walls-${offsetX}-${effectiveWallH}-${isDamien}`}
          name="merged-neighbor-walls"
          castShadow={false}
        >
          {!isDamien && (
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

  const terraceMat = useMemo(() => createWoodTerraceMaterial(), []);

  useEffect(() => () => {
    diagGeos.diagPillar.dispose();
    diagGeos.diagPillarSW.dispose();
  }, [diagGeos]);

  useEffect(() => () => floorGeo.dispose(), [floorGeo]);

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
          effectiveWallH={effectiveWallH}
          diagPillarGeo={diagGeos.diagPillar}
          diagPillarSWGeo={diagGeos.diagPillarSW}
          floorGeo={floorGeo}
          terraceMat={terraceMat}
        />
      ))}
    </>
  );
}
