import { useEffect, useMemo, useSyncExternalStore } from 'react';
import * as THREE from 'three';
import { useSceneStore } from '../../store/useSceneStore';
import { SIMS_APPEARANCE, SIMS_LABELS } from '../autonomy/simInfo';
import type { SimsYogaSession } from '../autonomy/yogaSession';
import type { SimsZumbaSession } from '../autonomy/zumbaSession';

/** Dimensions standard d'un tapis de yoga TPE (cm). */
export const YOGA_MAT_WIDTH = 61;
export const YOGA_MAT_LENGTH = 183;
export const YOGA_MAT_THICKNESS = 0.6;
const YOGA_MAT_CORNER_RADIUS = 3;
const YOGA_MAT_BEVEL = 0.08;
/** Léger décalage au-dessus du parquet (Y = 0) pour éviter tout z-fighting. */
const YOGA_MAT_FLOOR_Y = 0.05;
export const YOGA_MAT_SURFACE_Y = YOGA_MAT_FLOOR_Y + YOGA_MAT_THICKNESS;

function createRoundedRectShape(width: number, length: number, radius: number): THREE.Shape {
  const hw = width / 2;
  const hl = length / 2;
  const r = Math.min(radius, hw, hl);
  const shape = new THREE.Shape();
  shape.moveTo(-hw + r, -hl);
  shape.lineTo(hw - r, -hl);
  shape.quadraticCurveTo(hw, -hl, hw, -hl + r);
  shape.lineTo(hw, hl - r);
  shape.quadraticCurveTo(hw, hl, hw - r, hl);
  shape.lineTo(-hw + r, hl);
  shape.quadraticCurveTo(-hw, hl, -hw, hl - r);
  shape.lineTo(-hw, -hl + r);
  shape.quadraticCurveTo(-hw, -hl, -hw + r, -hl);
  return shape;
}

function createYogaMatGeometry(): THREE.ExtrudeGeometry {
  const innerW = YOGA_MAT_WIDTH - YOGA_MAT_BEVEL * 2;
  const innerL = YOGA_MAT_LENGTH - YOGA_MAT_BEVEL * 2;
  const innerDepth = YOGA_MAT_THICKNESS - YOGA_MAT_BEVEL * 2;
  const shape = createRoundedRectShape(innerW, innerL, YOGA_MAT_CORNER_RADIUS);
  const geo = new THREE.ExtrudeGeometry(shape, {
    depth: innerDepth,
    bevelEnabled: true,
    bevelThickness: YOGA_MAT_BEVEL,
    bevelSize: YOGA_MAT_BEVEL,
    bevelSegments: 2,
    curveSegments: 8,
  });
  // Orienter la longueur du tapis le long de l'axe Z (repère Y-up) et poser la base à Y = 0.
  geo.rotateX(-Math.PI / 2);
  geo.computeBoundingBox();
  if (geo.boundingBox) geo.translate(0, -geo.boundingBox.min.y, 0);

  // Normaliser les UVs en [0..1] sur la largeur (X) et la longueur (Z) pour la texture de repères.
  const pos = geo.getAttribute('position');
  const uv = geo.getAttribute('uv');
  for (let i = 0; i < pos.count; i++) {
    const u = (pos.getX(i) + YOGA_MAT_WIDTH / 2) / YOGA_MAT_WIDTH;
    const v = 1 - (pos.getZ(i) + YOGA_MAT_LENGTH / 2) / YOGA_MAT_LENGTH;
    uv.setXY(i, u, v);
  }
  uv.needsUpdate = true;
  return geo;
}

function createFoamBumpTexture(): THREE.CanvasTexture {
  const size = 256;
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d')!;
  const img = ctx.createImageData(size, size);
  let seed = 0x70614D41;
  const rng = () => {
    seed = (seed * 1664525 + 1013904223) >>> 0;
    return seed / 0xffffffff;
  };
  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      // Grain micro-alvéolaire TPE + légère trame antidérapante diagonale.
      const wave = Math.sin((x + y) * 0.785) * 14 + Math.sin((x - y) * 0.785) * 14;
      const grain = (rng() - 0.5) * 34;
      const v = Math.max(0, Math.min(255, Math.round(128 + wave + grain)));
      const idx = (y * size + x) * 4;
      img.data[idx] = v;
      img.data[idx + 1] = v;
      img.data[idx + 2] = v;
      img.data[idx + 3] = 255;
    }
  }
  ctx.putImageData(img, 0, 0);
  const tex = new THREE.CanvasTexture(canvas);
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  tex.repeat.set(3, 9);
  return tex;
}

function createYogaMatTopTexture(hexColor: string): THREE.CanvasTexture {
  const w = 256;
  const h = 768;
  const canvas = document.createElement('canvas');
  canvas.width = w;
  canvas.height = h;
  const ctx = canvas.getContext('2d')!;

  const base = new THREE.Color(hexColor);
  const luminance = 0.2126 * base.r + 0.7152 * base.g + 0.0722 * base.b;
  const accent = base.clone();
  if (luminance > 0.45) {
    accent.multiplyScalar(0.55);
  } else {
    accent.lerp(new THREE.Color('#ffffff'), 0.45);
  }

  ctx.fillStyle = hexColor;
  ctx.fillRect(0, 0, w, h);

  // Subtle soft vignette along edges for depth.
  const shade = ctx.createLinearGradient(0, 0, w, 0);
  shade.addColorStop(0, 'rgba(0,0,0,0.08)');
  shade.addColorStop(0.12, 'rgba(0,0,0,0)');
  shade.addColorStop(0.88, 'rgba(0,0,0,0)');
  shade.addColorStop(1, 'rgba(0,0,0,0.08)');
  ctx.fillStyle = shade;
  ctx.fillRect(0, 0, w, h);

  // Alignment guides: center spine, shoulder & hip bars, outer border, lotus mark at +Z end.
  ctx.strokeStyle = `#${accent.getHexString()}`;
  ctx.globalAlpha = luminance > 0.45 ? 0.42 : 0.36;
  ctx.lineWidth = 3;
  ctx.lineCap = 'round';
  ctx.lineJoin = 'round';

  const padX = 24;
  const padY = 28;
  const r = 18;
  ctx.beginPath();
  ctx.roundRect(padX, padY, w - padX * 2, h - padY * 2, r);
  ctx.stroke();

  // Central alignment axis.
  ctx.beginPath();
  ctx.moveTo(w / 2, padY + 46);
  ctx.lineTo(w / 2, h - padY - 46);
  ctx.stroke();

  // Center mark (hands/body midpoint).
  ctx.beginPath();
  ctx.arc(w / 2, h / 2, 16, 0, Math.PI * 2);
  ctx.stroke();

  // Horizontal shoulder & foot alignment marks.
  const marksY = [h * 0.25, h * 0.5, h * 0.75];
  for (const my of marksY) {
    const span = my === h * 0.5 ? 58 : 74;
    ctx.beginPath();
    ctx.moveTo(w / 2 - span, my);
    ctx.lineTo(w / 2 - 22, my);
    ctx.moveTo(w / 2 + 22, my);
    ctx.lineTo(w / 2 + span, my);
    ctx.stroke();
  }

  // Minimalist lotus / diamond emblem at the front (+Z) head end.
  const cy = h - padY - 62;
  ctx.globalAlpha = luminance > 0.45 ? 0.55 : 0.5;
  ctx.beginPath();
  ctx.moveTo(w / 2, cy - 20);
  ctx.quadraticCurveTo(w / 2 + 12, cy, w / 2, cy + 20);
  ctx.quadraticCurveTo(w / 2 - 12, cy, w / 2, cy - 20);
  ctx.stroke();
  ctx.beginPath();
  ctx.moveTo(w / 2, cy + 16);
  ctx.quadraticCurveTo(w / 2 + 26, cy + 8, w / 2 + 28, cy - 6);
  ctx.quadraticCurveTo(w / 2 + 12, cy - 2, w / 2, cy + 16);
  ctx.moveTo(w / 2, cy + 16);
  ctx.quadraticCurveTo(w / 2 - 26, cy + 8, w / 2 - 28, cy - 6);
  ctx.quadraticCurveTo(w / 2 - 12, cy - 2, w / 2, cy + 16);
  ctx.stroke();

  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = 4;
  return tex;
}

function YogaMatMesh({
  name,
  label,
  color,
  position,
  rotY,
  geometry,
  bumpMap,
}: {
  name: string;
  label: string;
  color: string;
  position: [number, number, number];
  rotY: number;
  geometry: THREE.ExtrudeGeometry;
  bumpMap: THREE.CanvasTexture;
}) {
  const { materials, topMap, topMat, edgeMat } = useMemo(() => {
    const map = createYogaMatTopTexture(color);
    const edgeColor = new THREE.Color(color).multiplyScalar(0.55);
    const top = new THREE.MeshStandardMaterial({
      map,
      bumpMap,
      bumpScale: 0.08,
      // Priorité au tapis sur le sol et le plan, même pendant la descente de la caméra.
      polygonOffset: true,
      polygonOffsetUnits: -2,
      roughness: 0.88,
      metalness: 0.02,
    });
    const edge = new THREE.MeshStandardMaterial({
      color: edgeColor,
      bumpMap,
      bumpScale: 0.06,
      polygonOffset: true,
      polygonOffsetUnits: -2,
      roughness: 0.92,
      metalness: 0.02,
    });
    return {
      topMap: map,
      topMat: top,
      edgeMat: edge,
      materials: [top, edge] as [THREE.MeshStandardMaterial, THREE.MeshStandardMaterial],
    };
  }, [color, bumpMap]);

  useEffect(() => () => {
    topMap.dispose();
    topMat.dispose();
    edgeMat.dispose();
  }, [topMap, topMat, edgeMat]);

  return (
    <group
      name={name}
      position={position}
      rotation-y={rotY}
      userData={{ sceneItemRoot: true, itemName: label }}
    >
      <mesh
        geometry={geometry}
        material={materials}
        receiveShadow
        castShadow
      />
    </group>
  );
}

export function YogaMats({ yogaSession }: { yogaSession: SimsYogaSession }) {
  const neighborsVisible = useSceneStore(state => state.layers.neighbors);
  const participants = useSyncExternalStore(
    yogaSession.subscribe,
    yogaSession.getParticipants,
  );

  const { geometry, bumpMap } = useMemo(() => ({
    geometry: createYogaMatGeometry(),
    bumpMap: createFoamBumpTexture(),
  }), []);

  useEffect(() => () => {
    geometry.dispose();
    bumpMap.dispose();
  }, [geometry, bumpMap]);

  if (!neighborsVisible || participants.length === 0) return null;

  return (
    <group name="yoga-mats">
      {participants.map(({ actorId, spot, rotY }) => (
        <YogaMatMesh
          key={actorId}
          name={`yoga-mat-${actorId}`}
          label={`Tapis de yoga (${SIMS_LABELS[actorId]})`}
          color={SIMS_APPEARANCE[actorId].color}
          position={[spot.x, YOGA_MAT_FLOOR_Y, spot.z]}
          rotY={rotY}
          geometry={geometry}
          bumpMap={bumpMap}
        />
      ))}
    </group>
  );
}

export function ZumbaMats({ zumbaSession }: { zumbaSession: SimsZumbaSession }) {
  const participants = useSyncExternalStore(
    zumbaSession.subscribe,
    zumbaSession.getParticipants,
  );

  const { geometry, bumpMap } = useMemo(() => ({
    geometry: createYogaMatGeometry(),
    bumpMap: createFoamBumpTexture(),
  }), []);

  useEffect(() => () => {
    geometry.dispose();
    bumpMap.dispose();
  }, [geometry, bumpMap]);

  if (participants.length === 0) return null;

  return (
    <group name="zumba-mats">
      {participants.map(({ actorId, spot, rotY }) => (
        <YogaMatMesh
          key={actorId}
          name={`zumba-mat-${actorId}`}
          label={`Tapis de Zumba (${SIMS_LABELS[actorId]})`}
          color={SIMS_APPEARANCE[actorId].color}
          position={[spot.x, YOGA_MAT_FLOOR_Y, spot.z]}
          rotY={rotY}
          geometry={geometry}
          bumpMap={bumpMap}
        />
      ))}
    </group>
  );
}

/** Tapis de yoga déplié et isolé (le modèle EA n'existe qu'enroulé), pour le comparateur. */
export function YogaMatModel({ color = '#c0392b' }: { color?: string }) {
  const { geometry, bumpMap } = useMemo(() => ({
    geometry: createYogaMatGeometry(),
    bumpMap: createFoamBumpTexture(),
  }), []);
  useEffect(() => () => {
    geometry.dispose();
    bumpMap.dispose();
  }, [geometry, bumpMap]);
  return <YogaMatMesh name="yoga-mat" label="Tapis de yoga" color={color} position={[0, YOGA_MAT_FLOOR_Y, 0]} rotY={0} geometry={geometry} bumpMap={bumpMap} />;
}
