import { CEILING_CANOPY, CEILING_Y, SLAB_FOOTPRINT } from './roofData';
/**
 * Floor.tsx — Sols, revêtements (parquet, carrelage, PVC), plinthes, dalle béton et plafonds.
 */
import { memo, useEffect, useMemo } from 'react';
import * as THREE from 'three';
import { NEIGHBOR_OFFSETS, EXTERIOR_CORRIDOR, GARDEN_FRONT_WALL } from '../environmentData';
import { useSceneStore } from '../store/useSceneStore';
import { BermudaGround } from './BermudaGround';
import { MergedStaticGroup } from './MergedStaticGroup';
import { CategoryLayerGroup } from '../sceneLayer';
import {
  ROOM_WEST_WALL, ROOM_NORTH_WALL, ROOM_EAST_WALL, ROOM_SOUTH_WALL,
  DOOR_START, DOOR_END,
  DOOR_BATH_START, DOOR_BATH_END, DOOR_WHITE_WIDTH, DOOR_FRAME_OVERLAP,
  KITCHEN_WEST_WALL, KITCHEN_EAST_WALL, KITCHEN_SOUTH_WALL,
  BATH_WEST_WALL, BATH_NORTH_WALL, BATH_EAST_WALL,
  CORRIDOR_WEST_WALL, CORRIDOR_NORTH_WALL,
  PARTITION_THICKNESS, DiagWall,
  pSouth, pNorth, pEast, pWest, pZ,
} from '../wallData';
import { LAYER_FLOOR_COVERINGS, LAYER_STRUCTURE } from '@config';
import {
  COLORS, skirtingMat, noCapMat, slabConcreteMat,
  boxFaceMats, qrGeo
} from './buildingCommon';
import { P } from './Walls';

const INT_X_DOOR_S = CORRIDOR_WEST_WALL;
const BATH_DOOR_CENTER_Z = (pZ('door-bath-n') + pZ('door-bath-s')) / 2;
const BATH_FRAME_NORTH = BATH_DOOR_CENTER_Z - DOOR_WHITE_WIDTH / 2 - DOOR_FRAME_OVERLAP;
const BATH_FRAME_SOUTH = BATH_DOOR_CENTER_Z + DOOR_WHITE_WIDTH / 2 + DOOR_FRAME_OVERLAP;

const ceilBottomBack = new THREE.MeshStandardMaterial({
  color: COLORS.wall, roughness: 0.35, envMapIntensity: 0.15,
  side: THREE.BackSide,
});
const ceilBottom = new THREE.MeshStandardMaterial({
  color: COLORS.wall, roughness: 0.35, envMapIntensity: 0.15,
});
const ceilMats = boxFaceMats({ '-y': ceilBottom });

function QR({ cx, cz, len, dir, mat }: {
  cx: number; cz: number;
  len: number;
  dir: '+X' | '-X' | '+Z' | '-Z';
  mat: THREE.Material;
}) {
  const ry = dir === '+X' ? 0
           : dir === '-Z' ? Math.PI / 2
           : dir === '-X' ? Math.PI
           : -Math.PI / 2;
  return (
    <mesh
      geometry={qrGeo}
      material={mat}
      position={[cx, 0, cz]}
      rotation-y={ry}
      scale-z={len}
      castShadow receiveShadow
    />
  );
}

function makeParquetTex(): THREE.CanvasTexture {
  const CW = 256, CH = 1024, PW = CW / 2;
  const canvas = document.createElement('canvas');
  canvas.width = CW; canvas.height = CH;
  const ctx = canvas.getContext('2d', { willReadFrequently: true })!;

  let seed = 0xC0FFEE;
  const rng = () => {
    seed = (seed * 1664525 + 1013904223) >>> 0;
    return seed / 0xffffffff;
  };

  ctx.fillStyle = 'rgb(135, 105, 78)';
  ctx.fillRect(0, 0, CW, CH);

  function drawPlank(x0: number, y0: number, w: number, h: number) {
    const hueShift = (rng() - 0.5) * 14;
    const lumShift = (rng() - 0.5) * 26;
    const baseR = Math.max(155, Math.min(225, 190 + lumShift + hueShift * 0.5));
    const baseG = Math.max(120, Math.min(180, 155 + lumShift * 0.85));
    const baseB = Math.max(80,  Math.min(145, 118 + lumShift * 0.6 - hueShift * 0.6));

    ctx.fillStyle = `rgb(${baseR | 0},${baseG | 0},${baseB | 0})`;
    ctx.fillRect(x0 + 1, y0 + 1, w - 2, h - 2);

    const grad = ctx.createLinearGradient(x0, y0, x0 + w, y0);
    grad.addColorStop(0,    `rgba(255,240,210,${0.04 + rng() * 0.04})`);
    grad.addColorStop(0.5,  'rgba(0,0,0,0)');
    grad.addColorStop(1,    `rgba(50,28,10,${0.04 + rng() * 0.05})`);
    ctx.fillStyle = grad;
    ctx.fillRect(x0 + 1, y0 + 1, w - 2, h - 2);

    const grainCount = 70 + Math.floor(rng() * 40);
    for (let i = 0; i < grainCount; i++) {
      const lx = x0 + 2 + rng() * (w - 4);
      const wave = 0.6 + rng() * 1.8;
      const waveFreq = 0.015 + rng() * 0.035;
      const phase = rng() * Math.PI * 2;
      const alpha = 0.04 + rng() * 0.10;
      const dark = rng() < 0.5;
      ctx.strokeStyle = dark
        ? `rgba(80,50,22,${alpha})`
        : `rgba(245,220,180,${alpha * 0.55})`;
      ctx.lineWidth = 0.4 + rng() * 0.8;
      ctx.beginPath();
      ctx.moveTo(lx + Math.sin(phase) * wave, y0 + 1);
      const steps = 36;
      for (let s = 1; s <= steps; s++) {
        const t = s / steps;
        const ly = y0 + 1 + t * (h - 2);
        const ox = Math.sin(phase + ly * waveFreq) * wave;
        ctx.lineTo(lx + ox, ly);
      }
      ctx.stroke();
    }
  }

  const c0Offsets = [0, 420, 800, 1024];
  for (let i = 0; i < c0Offsets.length - 1; i++) {
    drawPlank(0, c0Offsets[i], PW, c0Offsets[i + 1] - c0Offsets[i]);
  }
  const c1Offsets = [0, 210, 610, 1024];
  for (let i = 0; i < c1Offsets.length - 1; i++) {
    drawPlank(PW, c1Offsets[i], PW, c1Offsets[i + 1] - c1Offsets[i]);
  }

  const tex = new THREE.CanvasTexture(canvas);
  tex.wrapS = tex.wrapT = THREE.RepeatWrapping;
  tex.repeat.set(1 / 40, 1 / 260);
  return tex;
}

function makeTileTex(): THREE.CanvasTexture {
  const SIZE = 128;
  const canvas = document.createElement('canvas');
  canvas.width = SIZE; canvas.height = SIZE;
  const ctx = canvas.getContext('2d')!;
  ctx.fillStyle = '#f4f4f2';
  ctx.fillRect(0, 0, SIZE, SIZE);
  ctx.fillStyle = '#c0c0c0';
  ctx.fillRect(0, 0, SIZE, 3);
  ctx.fillRect(0, SIZE - 3, SIZE, 3);
  ctx.fillRect(0, 0, 3, SIZE);
  ctx.fillRect(SIZE - 3, 0, 3, SIZE);
  const tex = new THREE.CanvasTexture(canvas);
  tex.wrapS = tex.wrapT = THREE.RepeatWrapping;
  return tex;
}

export function createInteriorFloorHoles(): THREE.Path[] {
  const parquetDiagZ = DiagWall.A.z + (INT_X_DOOR_S - DiagWall.A.x) * DiagWall.slope;
  const Bz = DiagWall.A.z + (BATH_WEST_WALL - DiagWall.A.x) * DiagWall.slope;
  const Cz = DiagWall.A.z + (BATH_EAST_WALL - DiagWall.A.x) * DiagWall.slope;

  const mainHole = new THREE.Path([
    new THREE.Vector2(ROOM_WEST_WALL, -ROOM_NORTH_WALL),
    new THREE.Vector2(ROOM_WEST_WALL, -pSouth('niche-beam')),
    new THREE.Vector2(BATH_WEST_WALL, -pSouth('niche-beam')),
    new THREE.Vector2(BATH_WEST_WALL, -ROOM_SOUTH_WALL),
    new THREE.Vector2(KITCHEN_WEST_WALL, -ROOM_SOUTH_WALL),
    new THREE.Vector2(KITCHEN_WEST_WALL, -KITCHEN_SOUTH_WALL),
    new THREE.Vector2(KITCHEN_EAST_WALL, -KITCHEN_SOUTH_WALL),
    new THREE.Vector2(KITCHEN_EAST_WALL, -ROOM_SOUTH_WALL),
    new THREE.Vector2(INT_X_DOOR_S, -ROOM_SOUTH_WALL),
    new THREE.Vector2(INT_X_DOOR_S, -DOOR_BATH_START),
    new THREE.Vector2(BATH_EAST_WALL, -DOOR_BATH_START),
    new THREE.Vector2(BATH_EAST_WALL, -BATH_NORTH_WALL),
    new THREE.Vector2(BATH_WEST_WALL, -BATH_NORTH_WALL),
    new THREE.Vector2(BATH_WEST_WALL, -Bz),
    new THREE.Vector2(BATH_EAST_WALL, -Cz),
    new THREE.Vector2(BATH_EAST_WALL, -DOOR_BATH_END),
    new THREE.Vector2(INT_X_DOOR_S, -DOOR_BATH_END),
    new THREE.Vector2(INT_X_DOOR_S, -parquetDiagZ),
    new THREE.Vector2(ROOM_EAST_WALL, -DiagWall.A.z),
    new THREE.Vector2(ROOM_EAST_WALL, -CORRIDOR_NORTH_WALL),
    new THREE.Vector2(DOOR_END, -CORRIDOR_NORTH_WALL),
    new THREE.Vector2(DOOR_END, -ROOM_SOUTH_WALL),
    new THREE.Vector2(ROOM_EAST_WALL, -ROOM_SOUTH_WALL),
    new THREE.Vector2(ROOM_EAST_WALL, -ROOM_NORTH_WALL),
  ]);

  const closetHole = new THREE.Path([
    new THREE.Vector2(KITCHEN_EAST_WALL + PARTITION_THICKNESS, -CORRIDOR_NORTH_WALL),
    new THREE.Vector2(KITCHEN_EAST_WALL + PARTITION_THICKNESS, -KITCHEN_SOUTH_WALL),
    new THREE.Vector2(INT_X_DOOR_S, -KITCHEN_SOUTH_WALL),
    new THREE.Vector2(INT_X_DOOR_S, -CORRIDOR_NORTH_WALL),
  ]);

  return [mainHole, closetHole];
}

export function Parquet() {
  const { geo, mat } = useMemo(() => {
    const parquetDiagZ = DiagWall.A.z + (INT_X_DOOR_S - DiagWall.A.x) * DiagWall.slope;
    const WALL_SE_W = DOOR_END;
    const WALL_SOUTH_FACE = CORRIDOR_NORTH_WALL;

    const shape = new THREE.Shape([
      new THREE.Vector2(ROOM_WEST_WALL,      -ROOM_NORTH_WALL),
      new THREE.Vector2(ROOM_WEST_WALL,      -pSouth('niche-beam')),
      new THREE.Vector2(BATH_WEST_WALL,     -pSouth('niche-beam')),
      new THREE.Vector2(BATH_WEST_WALL,     -ROOM_SOUTH_WALL),
      new THREE.Vector2(ROOM_WEST_WALL,      -ROOM_SOUTH_WALL),
      new THREE.Vector2(KITCHEN_WEST_WALL, -ROOM_SOUTH_WALL),
      new THREE.Vector2(KITCHEN_WEST_WALL, -KITCHEN_SOUTH_WALL),
      new THREE.Vector2(KITCHEN_EAST_WALL, -KITCHEN_SOUTH_WALL),
      new THREE.Vector2(KITCHEN_EAST_WALL, -ROOM_SOUTH_WALL),
      new THREE.Vector2(INT_X_DOOR_S,    -ROOM_SOUTH_WALL),
      new THREE.Vector2(INT_X_DOOR_S,    -parquetDiagZ),
      new THREE.Vector2(ROOM_EAST_WALL,      -DiagWall.A.z),
      new THREE.Vector2(ROOM_EAST_WALL,      -WALL_SOUTH_FACE),
      new THREE.Vector2(WALL_SE_W,       -WALL_SOUTH_FACE),
      new THREE.Vector2(WALL_SE_W,       -ROOM_SOUTH_WALL),
      new THREE.Vector2(ROOM_EAST_WALL,      -ROOM_SOUTH_WALL),
      new THREE.Vector2(ROOM_EAST_WALL,      -ROOM_NORTH_WALL),
    ]);
    const g = new THREE.ShapeGeometry(shape);
    const tex = makeParquetTex();
    const m = new THREE.MeshStandardMaterial({
      map: tex,
      roughness: 0.55,
      // Grass already has a positive depth bias. Keep the parquet at its real
      // depth so it cannot cover rugs and furniture just above the floor.
      metalness: 0.04,
      envMapIntensity: 0.6,
    });
    return { geo: g, mat: m };
  }, []);

  useEffect(() => () => {
    geo.dispose();
    mat.map?.dispose();
    mat.dispose();
  }, [geo, mat]);

  return (
    <mesh geometry={geo} material={mat}
      rotation={[-Math.PI / 2, 0, 0]}
      position={[0, 0, 0]}
      receiveShadow
      userData={{ brickType: 'floor' }}
    />
  );
}

export function Tile() {
  const CLOSET_W_REAL = DOOR_START - (KITCHEN_EAST_WALL + PARTITION_THICKNESS);
  const CLOSET_D_REAL = KITCHEN_SOUTH_WALL - (CORRIDOR_NORTH_WALL);
  const CLOSET_X_REAL = ((KITCHEN_EAST_WALL + PARTITION_THICKNESS) + DOOR_START) / 2;
  const CLOSET_Z_REAL = ((CORRIDOR_NORTH_WALL) + KITCHEN_SOUTH_WALL) / 2;

  const { bathGeo, bathMat, closetMat } = useMemo(() => {
    const Bz = DiagWall.A.z + (BATH_WEST_WALL - DiagWall.A.x) * DiagWall.slope;
    const Cz = DiagWall.A.z + (BATH_EAST_WALL - DiagWall.A.x) * DiagWall.slope;

    const shape = new THREE.Shape([
      new THREE.Vector2(BATH_WEST_WALL, -BATH_NORTH_WALL),
      new THREE.Vector2(BATH_WEST_WALL, -Bz),
      new THREE.Vector2(BATH_EAST_WALL, -Cz),
      new THREE.Vector2(BATH_EAST_WALL, -DOOR_BATH_END),
      new THREE.Vector2(CORRIDOR_WEST_WALL, -DOOR_BATH_END),
      new THREE.Vector2(CORRIDOR_WEST_WALL, -DOOR_BATH_START),
      new THREE.Vector2(BATH_EAST_WALL, -DOOR_BATH_START),
      new THREE.Vector2(BATH_EAST_WALL, -BATH_NORTH_WALL),
    ]);

    const g = new THREE.ShapeGeometry(shape);
    const pos = g.attributes.position;
    const uvs = new Float32Array(pos.count * 2);
    for (let i = 0; i < pos.count; i++) {
      uvs[i * 2]     = pos.getX(i) / 20;
      uvs[i * 2 + 1] = -pos.getY(i) / 20;
    }
    g.setAttribute('uv', new THREE.BufferAttribute(uvs, 2));

    const tBath = makeTileTex();
    tBath.wrapS = tBath.wrapT = THREE.RepeatWrapping;
    tBath.repeat.set(1, 1);
    tBath.needsUpdate = true;
    const mBath = new THREE.MeshStandardMaterial({
      map: tBath, roughness: 0.25, metalness: 0.05,
    });

    const brownCanvas = document.createElement('canvas');
    brownCanvas.width = 128; brownCanvas.height = 128;
    const ctx = brownCanvas.getContext('2d', { willReadFrequently: true })!;
    ctx.fillStyle = '#7a5030'; ctx.fillRect(0, 0, 128, 128);
    ctx.fillStyle = '#4a3020';
    ctx.fillRect(0, 0, 128, 3); ctx.fillRect(0, 125, 128, 3);
    ctx.fillRect(0, 0, 3, 128); ctx.fillRect(125, 0, 3, 128);
    const tB = new THREE.CanvasTexture(brownCanvas);
    tB.wrapS = tB.wrapT = THREE.RepeatWrapping;
    tB.repeat.set(CLOSET_W_REAL / 20, CLOSET_D_REAL / 20);
    tB.needsUpdate = true;
    const mB = new THREE.MeshStandardMaterial({
      map: tB, roughness: 0.25, metalness: 0.05,
    });

    return { bathGeo: g, bathMat: mBath, closetMat: mB };
  }, [CLOSET_W_REAL, CLOSET_D_REAL]);

  useEffect(() => () => {
    bathGeo.dispose();
    bathMat.map?.dispose();
    bathMat.dispose();
    closetMat.map?.dispose();
    closetMat.dispose();
  }, [bathGeo, bathMat, closetMat]);

  return (
    <>
      <mesh geometry={bathGeo} material={bathMat} rotation={[-Math.PI / 2, 0, 0]} receiveShadow userData={{ brickType: 'floor' }} />
      <mesh
        material={closetMat}
        rotation={[-Math.PI / 2, 0, 0]}
        position={[CLOSET_X_REAL, 0, CLOSET_Z_REAL]}
        receiveShadow
        userData={{ brickType: 'floor' }}
      >
        <planeGeometry args={[CLOSET_W_REAL, CLOSET_D_REAL]} />
      </mesh>
    </>
  );
}

const SKIRTING_H = 6;
const SKIRTING_D = 1;
const SKIRTING_Y = SKIRTING_H / 2;

function BaseboardX({ x1, x2, z, dir }: { x1: number; x2: number; z: number; dir: '+Z' | '-Z' }) {
  const minX = Math.min(x1, x2);
  const maxX = Math.max(x1, x2);
  const len = maxX - minX;
  if (len <= 0) return null;
  const cx = (minX + maxX) / 2;
  const czBox = dir === '+Z' ? z + SKIRTING_D / 2 : z - SKIRTING_D / 2;
  const czQr  = dir === '+Z' ? z + SKIRTING_D     : z - SKIRTING_D;
  return (
    <>
      <P w={len} h={SKIRTING_H} d={SKIRTING_D} x={cx} y={SKIRTING_Y} z={czBox} mat={skirtingMat} />
      <QR cx={cx} cz={czQr} len={len} dir={dir} mat={skirtingMat} />
    </>
  );
}

function BaseboardZ({ z1, z2, x, dir }: { z1: number; z2: number; x: number; dir: '+X' | '-X' }) {
  const minZ = Math.min(z1, z2);
  const maxZ = Math.max(z1, z2);
  const len = maxZ - minZ;
  if (len <= 0) return null;
  const cz = (minZ + maxZ) / 2;
  const cxBox = dir === '+X' ? x + SKIRTING_D / 2 : x - SKIRTING_D / 2;
  const cxQr  = dir === '+X' ? x + SKIRTING_D     : x - SKIRTING_D;
  return (
    <>
      <P w={SKIRTING_D} h={SKIRTING_H} d={len} x={cxBox} y={SKIRTING_Y} z={cz} mat={skirtingMat} />
      <QR cx={cxQr} cz={cz} len={len} dir={dir} mat={skirtingMat} />
    </>
  );
}

function DiagBaseboard({ startD, endD }: { startD: number; endD: number }) {
  const len = endD - startD;
  if (len <= 0) return null;
  const mid = (startD + endD) / 2;
  const pBox = DiagWall.p(mid, -SKIRTING_D / 2);
  const pQr  = DiagWall.p(mid, -SKIRTING_D);
  return (
    <>
      <mesh position={[pBox.x, SKIRTING_Y, pBox.z]} rotation-y={DiagWall.rotY} castShadow receiveShadow material={skirtingMat}>
        <boxGeometry args={[SKIRTING_D, SKIRTING_H, len]} />
      </mesh>
      <mesh position={[pQr.x, SKIRTING_Y, pQr.z]} rotation-y={DiagWall.rotY} castShadow receiveShadow material={skirtingMat} scale={[1, 1, len]} geometry={qrGeo} />
    </>
  );
}

export function Baseboards() {
  const DOOR_CLEARANCE = 1.5;
  const CW_ENTRY = 5.5;

  const parquetDiagZ = DiagWall.A.z + (INT_X_DOOR_S - DiagWall.A.x) * DiagWall.slope;
  const diagParquetLen = Math.hypot(ROOM_EAST_WALL - INT_X_DOOR_S, DiagWall.A.z - parquetDiagZ);

  const corridorZEnd = DiagWall.A.z + (CORRIDOR_WEST_WALL - DiagWall.A.x) * DiagWall.slope;
  const diagCorridorTotalLen = Math.hypot(DiagWall.A.x - CORRIDOR_WEST_WALL, DiagWall.A.z - corridorZEnd);

  // Placard couloir
  return (
    <group name="skirting-baseboards" userData={{ brickType: 'skirting' }}>
      {/* ── Séjour — Périphérie ────────────────────────────────────────────────── */}
      <BaseboardX x1={ROOM_WEST_WALL} x2={ROOM_EAST_WALL} z={ROOM_NORTH_WALL} dir="+Z" />
      <BaseboardZ z1={ROOM_NORTH_WALL} z2={ROOM_SOUTH_WALL} x={ROOM_EAST_WALL} dir="-X" />
      <BaseboardX x1={DOOR_END + DOOR_CLEARANCE} x2={ROOM_EAST_WALL} z={ROOM_SOUTH_WALL} dir="-Z" />
      <BaseboardX x1={KITCHEN_EAST_WALL} x2={DOOR_START - DOOR_CLEARANCE} z={ROOM_SOUTH_WALL} dir="-Z" />
      <BaseboardX x1={BATH_WEST_WALL} x2={KITCHEN_WEST_WALL} z={ROOM_SOUTH_WALL} dir="-Z" />
      <BaseboardZ z1={pSouth('niche-beam')} z2={ROOM_SOUTH_WALL} x={BATH_WEST_WALL} dir="+X" />
      <BaseboardX x1={BATH_WEST_WALL} x2={ROOM_WEST_WALL} z={pSouth('niche-beam')} dir="+Z" />
      <BaseboardZ z1={ROOM_NORTH_WALL} z2={pSouth('niche-beam')} x={ROOM_WEST_WALL} dir="+X" />

      {/* ── Cuisine ────────────────────────────────────────────────────────────── */}
      <BaseboardZ z1={ROOM_SOUTH_WALL} z2={KITCHEN_SOUTH_WALL} x={KITCHEN_EAST_WALL} dir="-X" />
      <BaseboardX x1={KITCHEN_WEST_WALL} x2={KITCHEN_EAST_WALL} z={KITCHEN_SOUTH_WALL} dir="-Z" />
      <BaseboardZ z1={ROOM_SOUTH_WALL} z2={KITCHEN_SOUTH_WALL} x={KITCHEN_WEST_WALL} dir="+X" />

      {/* ── Couloir ────────────────────────────────────────────────────────────── */}
      <BaseboardZ z1={CORRIDOR_NORTH_WALL} z2={DiagWall.A.z} x={ROOM_EAST_WALL} dir="-X" />
      <BaseboardX x1={DOOR_END + DOOR_CLEARANCE} x2={ROOM_EAST_WALL} z={CORRIDOR_NORTH_WALL} dir="+Z" />
      <BaseboardZ z1={KITCHEN_SOUTH_WALL} z2={BATH_FRAME_NORTH} x={CORRIDOR_WEST_WALL} dir="+X" />
      <BaseboardZ z1={BATH_FRAME_SOUTH} z2={corridorZEnd} x={CORRIDOR_WEST_WALL} dir="+X" />

      {/* ── Placard couloir ────────────────────────────────────────────────────── */}
      <BaseboardX x1={KITCHEN_EAST_WALL + PARTITION_THICKNESS} x2={CORRIDOR_WEST_WALL} z={CORRIDOR_NORTH_WALL} dir="+Z" />
      <BaseboardX x1={KITCHEN_EAST_WALL + PARTITION_THICKNESS} x2={CORRIDOR_WEST_WALL} z={KITCHEN_SOUTH_WALL} dir="-Z" />
      <BaseboardZ z1={CORRIDOR_NORTH_WALL} z2={KITCHEN_SOUTH_WALL} x={KITCHEN_EAST_WALL + PARTITION_THICKNESS} dir="+X" />

      {/* ── Mur diagonal ───────────────────────────────────────────────────────── */}
      <DiagBaseboard startD={0} endD={Math.max(0, DiagWall.door.start - CW_ENTRY)} />
      <DiagBaseboard startD={DiagWall.door.end + CW_ENTRY} endD={diagParquetLen} />
      <DiagBaseboard startD={diagParquetLen} endD={diagCorridorTotalLen} />
    </group>
  );
}

export function BathSkirting() {
  const SH_T = 10;
  const SD_T = 1;
  const y = SH_T / 2;

  const tileMat = useMemo(() => {
    const tex = makeTileTex();
    tex.wrapS = tex.wrapT = THREE.RepeatWrapping;
    tex.repeat.set(0.5, 1);
    tex.needsUpdate = true;
    return new THREE.MeshStandardMaterial({
      map: tex, roughness: 0.25, metalness: 0.05,
    });
  }, []);

  useEffect(() => () => {
    tileMat.map?.dispose();
    tileMat.dispose();
  }, [tileMat]);

  const Bz = DiagWall.A.z + (BATH_WEST_WALL - DiagWall.A.x) * DiagWall.slope;
  const Cz = DiagWall.A.z + (BATH_EAST_WALL - DiagWall.A.x) * DiagWall.slope;

  const dC = Math.hypot(DiagWall.A.x - BATH_EAST_WALL, DiagWall.A.z - Cz);
  const dB = Math.hypot(DiagWall.A.x - BATH_WEST_WALL, DiagWall.A.z - Bz);
  const dm = (dC + dB) / 2;
  const { x: diagX, z: diagZ } = DiagWall.p(dm, SD_T / 2);
  const diagLen = dB - dC;

  return (
    <group name="skirting-bath" userData={{ brickType: 'skirting' }}>
      {[
        [BATH_WEST_WALL, BATH_NORTH_WALL, BATH_EAST_WALL, BATH_NORTH_WALL, 0, 1], // Nord
        [BATH_WEST_WALL, BATH_NORTH_WALL, BATH_WEST_WALL, Bz, 1, 0], // Ouest
        [BATH_EAST_WALL, BATH_NORTH_WALL, BATH_EAST_WALL, BATH_FRAME_NORTH, -1, 0], // Est, avant porte
        [BATH_EAST_WALL, BATH_FRAME_SOUTH, BATH_EAST_WALL, Cz, -1, 0], // Est, après porte
        [pWest('shower-ne'), pNorth('shower-ne'), pEast('shower-ne'), pNorth('shower-ne'), 0, -1], // Douche nord
        [pEast('shower-ne'), pNorth('shower-ne'), pEast('shower-ne'), pNorth('shower-se'), 1, 0], // Douche est
      ].map(([x1, z1, x2, z2, nx, nz], i) => {
        const width = Math.abs(x2 - x1), depth = Math.abs(z2 - z1);
        if (width + depth <= 0) return null;
        return <P key={i} w={width || SD_T} h={SH_T} d={depth || SD_T}
          x={(x1 + x2) / 2 + nx * SD_T / 2} y={y} z={(z1 + z2) / 2 + nz * SD_T / 2} mat={tileMat} />;
      })}

      {/* Mur diagonal */}
      <mesh position={[diagX, y, diagZ]} rotation-y={DiagWall.rotY} material={tileMat} castShadow receiveShadow>
        <boxGeometry args={[SD_T, SH_T, diagLen]} />
      </mesh>
    </group>
  );
}

const trackHalfWidth = EXTERIOR_CORRIDOR.width / 2;
const trackTurnRadius = EXTERIOR_CORRIDOR.width;
const studioTrackCenter = DiagWall.p(DiagWall.len / 2, DiagWall.depth / 2 + trackHalfWidth);
const gardenTrackCenter = {
  x: GARDEN_FRONT_WALL.x + DiagWall.cos * trackHalfWidth,
  z: GARDEN_FRONT_WALL.z - DiagWall.sin * trackHalfWidth,
};

function createRunningTrackGeometry() {
  const halfLength = EXTERIOR_CORRIDOR.length / 2;
  const halfSide = new THREE.Vector2(DiagWall.sin, -DiagWall.cos).multiplyScalar(halfLength);
  const studio = new THREE.Vector2(studioTrackCenter.x, -studioTrackCenter.z);
  const garden = new THREE.Vector2(gardenTrackCenter.x, -gardenTrackCenter.z);
  const corners = [
    studio.clone().add(halfSide),
    studio.clone().sub(halfSide),
    garden.clone().sub(halfSide),
    garden.clone().add(halfSide),
  ];
  if (THREE.ShapeUtils.isClockWise(corners)) corners.reverse();

  const turns = corners.map((corner, index) => {
    const previous = corners[(index + corners.length - 1) % corners.length];
    const next = corners[(index + 1) % corners.length];
    const incoming = corner.clone().sub(previous).normalize();
    const outgoing = next.clone().sub(corner).normalize();
    const startNormal = new THREE.Vector2(incoming.y, -incoming.x);
    const endNormal = new THREE.Vector2(outgoing.y, -outgoing.x);
    // Both track edges share each turn's arc center, keeping the lane width constant.
    const center = corner.clone().addScaledVector(
      startNormal.clone().add(endNormal),
      -trackTurnRadius / (1 + startNormal.dot(endNormal)),
    );
    return { center, startAngle: startNormal.angle(), endAngle: endNormal.angle() };
  });

  function traceEdge(path: THREE.Path, radius: number) {
    for (const { center, startAngle, endAngle } of turns) {
      path.absarc(center.x, center.y, radius, startAngle, endAngle, false);
    }
    path.closePath();
  }

  const shape = new THREE.Shape();
  const hole = new THREE.Path();
  traceEdge(shape, trackTurnRadius + trackHalfWidth);
  traceEdge(hole, trackTurnRadius - trackHalfWidth);
  shape.holes.push(hole);

  const geometry = new THREE.ShapeGeometry(shape);
  // ShapeGeometry UVs are in centimetres. Tile the PVC texture once per metre.
  const uv = geometry.getAttribute('uv');
  for (let i = 0; i < uv.count; i++) uv.setXY(i, uv.getX(i) / 100, uv.getY(i) / 100);
  geometry.rotateX(-Math.PI / 2);
  return geometry;
}

function RedPVCRunningTrack() {
  const geometry = useMemo(createRunningTrackGeometry, []);
  const mat = useMemo(() => {
    const canvas = document.createElement('canvas');
    canvas.width = 128; canvas.height = 128;
    const ctx = canvas.getContext('2d', { willReadFrequently: true })!;
    ctx.fillStyle = '#b32d2d';
    ctx.fillRect(0, 0, 128, 128);
    for (let i = 0; i < 800; i++) {
      ctx.fillStyle = Math.random() > 0.5 ? 'rgba(255,255,255,0.04)' : 'rgba(0,0,0,0.04)';
      ctx.fillRect(Math.random() * 128, Math.random() * 128, 2, 2);
    }
    const t = new THREE.CanvasTexture(canvas);
    t.wrapS = t.wrapT = THREE.RepeatWrapping;
    return new THREE.MeshStandardMaterial({
      map: t,
      roughness: 0.6,
      metalness: 0.1,
      polygonOffset: true,
      polygonOffsetFactor: -2,
      polygonOffsetUnits: -2,
    });
  }, []);
  useEffect(() => () => {
    geometry.dispose();
    mat.map?.dispose();
    mat.dispose();
  }, [geometry, mat]);

  return (
    <mesh geometry={geometry} material={mat} receiveShadow userData={{ brickType: 'floor' }} />
  );
}

const SLAB_SIDE_MATS = [noCapMat, slabConcreteMat];

export const Floor = memo(function Floor() {
  const bermudaGrass = useSceneStore(state => state.layers.bermudaGrass);
  const groundType = useSceneStore(state => state.layers.groundType);
  const structure = useSceneStore(state => state.layers.structure);
  const floorCoverings = useSceneStore(state => state.layers.floorCoverings);
  const wireframeStructure = useSceneStore(state => state.layers.wireframeStructure);
  const globalWireframe = useSceneStore(state => state.layers.wireframe);

  const slabShape = useMemo(() => new THREE.Shape(SLAB_FOOTPRINT.map(([x, z]) => new THREE.Vector2(x, -z))), []);

  const slabTopGeo = useMemo(() => {
    const g = new THREE.ShapeGeometry(slabShape);
    g.rotateX(-Math.PI / 2);
    return g;
  }, [slabShape]);

  const slabSideGeo = useMemo(() => {
    const g = new THREE.ExtrudeGeometry(slabShape, { depth: 10, bevelEnabled: false });
    g.rotateX(-Math.PI / 2);
    g.translate(0, -10, 0);
    return g;
  }, [slabShape]);
  useEffect(() => () => { slabTopGeo.dispose(); slabSideGeo.dispose(); }, [slabTopGeo, slabSideGeo]);

  return (
    <>
      <CategoryLayerGroup layer={LAYER_FLOOR_COVERINGS} visible={floorCoverings}>
        <group name="parquet-group" userData={{ itemName: 'Sol Parquet' }}>
          <Parquet />
        </group>

        <group name="tile-group" userData={{ itemName: 'Carrelage Sol' }}>
          <Tile />
        </group>

        <group name="running-track-group" userData={{ itemName: 'Piste de course' }}>
          <RedPVCRunningTrack />
        </group>

        <group name="skirting-group" userData={{ sceneItemRoot: true, brickType: 'skirting', itemName: 'Plinthes' }}>
          <MergedStaticGroup name="merged-skirting">
            <Baseboards />
            <BathSkirting />
          </MergedStaticGroup>
        </group>
      </CategoryLayerGroup>

      <CategoryLayerGroup layer={LAYER_STRUCTURE} visible={structure} wireframe={globalWireframe || wireframeStructure}>
        <group name="slab-group" userData={{ itemName: 'Dalle Béton' }}>
          <MergedStaticGroup name="merged-slab" castShadow={false}>
            {[{ x: 0, z: 0 }, ...NEIGHBOR_OFFSETS].map(({ x, z }) => (
              <group key={`${x}:${z}`} position={[x, -3.5, z]}>
                <mesh
                  geometry={slabTopGeo}
                  material={slabConcreteMat}
                  receiveShadow
                  userData={{ brickType: 'floor' }}
                />
                <mesh
                  geometry={slabSideGeo}
                  material={SLAB_SIDE_MATS}
                  receiveShadow
                  userData={{ brickType: 'floor' }}
                />
              </group>
            ))}
          </MergedStaticGroup>
        </group>

        <group name="ceiling-group" userData={{ itemName: 'Plafonds' }}>
          <MergedStaticGroup name="merged-ceiling" castShadow={false}>
            <group position={[0, CEILING_Y, 0]}>
              <mesh
                geometry={slabTopGeo}
                material={ceilBottomBack}
                receiveShadow
                userData={{ brickType: 'ceiling' }}
              />
            </group>

            <mesh
              material={ceilMats}
              position={[CEILING_CANOPY.x, CEILING_Y + CEILING_CANOPY.height / 2, CEILING_CANOPY.z]}
              receiveShadow
              userData={{ brickType: 'ceiling' }}
            >
              <boxGeometry args={[CEILING_CANOPY.width, CEILING_CANOPY.height, CEILING_CANOPY.depth]} />
            </mesh>
          </MergedStaticGroup>
        </group>
      </CategoryLayerGroup>

      <BermudaGround active={bermudaGrass} groundType={groundType} />
    </>
  );
});
