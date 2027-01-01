import { useEffect, useMemo } from 'react';
import { CanvasTexture, SRGBColorSpace } from 'three';
import { APARTMENT_AREA_M2, APARTMENT_ROOMS, PLASTER_FOOTPRINTS } from './apartmentPlanData';
import { SEG_CLOSETS, SEG_DOORS } from '../floorData';
import {
  DiagWall, ROOM_EAST_WALL, ROOM_NORTH_WALL, ROOM_SOUTH_WALL, ROOM_WEST_WALL,
  pEast, pNorth, pWest,
} from '../wallData';

const WEST = pWest('corner-sw');
const EAST = pEast('corner-ne');
const NORTH = pNorth('corner-nw');
const SOUTH = DiagWall.C.z;
const WIDTH = EAST - WEST;
const DEPTH = SOUTH - NORTH;
const PLASTER_COLOR = '#486986';
const OPENING_COLOR = '#64717b';
const TEXT_COLOR = '#193142';
const number = new Intl.NumberFormat('fr-FR', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
const areaLabel = (sqm: number) => `${number.format(sqm)} m²`;

function createPlanTexture(concreteColor: string) {
  const pixelsPerCm = 3;
  const canvas = document.createElement('canvas');
  canvas.width = Math.ceil(WIDTH * pixelsPerCm);
  canvas.height = Math.ceil(DEPTH * pixelsPerCm);
  const ctx = canvas.getContext('2d')!;
  ctx.scale(canvas.width / WIDTH, canvas.height / DEPTH);
  ctx.translate(-WEST, -NORTH);
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';

  function write(label: string, x: number, z: number, size: number, weight: number) {
    ctx.fillStyle = TEXT_COLOR;
    ctx.font = `${weight} ${size}px system-ui, sans-serif`;
    ctx.fillText(label, x, z);
  }

  for (const room of APARTMENT_ROOMS) {
    ctx.fillStyle = room.color;
    ctx.beginPath();
    for (const polygon of room.polygons) {
      for (const [[x0, z0], ...ring] of polygon) {
        ctx.moveTo(x0, z0);
        for (const [x, z] of ring) ctx.lineTo(x, z);
        ctx.closePath();
      }
    }
    ctx.fill('evenodd');
  }

  ctx.fillStyle = PLASTER_COLOR;
  for (const [[x1, z1], , [x2, z2]] of PLASTER_FOOTPRINTS) {
    ctx.fillRect(x1, z1, x2 - x1, z2 - z1);
  }

  ctx.strokeStyle = OPENING_COLOR;
  ctx.lineWidth = 1.6;
  ctx.setLineDash([4, 3]);
  ctx.beginPath();
  for (const [x1, z1, x2, z2] of [...SEG_DOORS, ...SEG_CLOSETS]) {
    ctx.moveTo(x1, z1);
    ctx.lineTo(x2, z2);
  }
  ctx.stroke();
  ctx.setLineDash([]);

  for (const room of APARTMENT_ROOMS) {
    const [x, z] = room.label;
    const small = room.compact;
    write(room.name, x, z - (small ? 13 : 22), small ? 10 : 13, 600);
    write(areaLabel(room.areaM2), x, z, small ? 14 : 22, 700);
    if (room.dimensionsCm) {
      const dimensions = room.dimensionsCm.map(cm => number.format(cm / 100)).join(' × ');
      write(`${dimensions} m${room.dimensionsCm.length === 1 ? ' de large' : ''}`, x, z + (small ? 14 : 22), small ? 9 : 11, 500);
    }
  }

  const livingCenterX = (ROOM_WEST_WALL + ROOM_EAST_WALL) / 2;
  const livingDepth = ROOM_SOUTH_WALL - ROOM_NORTH_WALL;
  const titleZ = ROOM_NORTH_WALL + livingDepth / 6;
  write('Plan de l’appartement', livingCenterX, titleZ, 20, 700);
  write(`Total intérieur · ${areaLabel(APARTMENT_AREA_M2)}`, livingCenterX, titleZ + 23, 14, 600);

  const legendZ = ROOM_SOUTH_WALL - livingDepth / 6;
  const legend = [
    { label: 'Béton', color: concreteColor, x: livingCenterX - 72 },
    { label: 'Placo', color: PLASTER_COLOR, x: livingCenterX },
    { label: 'Seuil', color: OPENING_COLOR, x: livingCenterX + 72 },
  ];
  for (const { label, color, x } of legend) {
    ctx.strokeStyle = color;
    ctx.lineWidth = label === 'Seuil' ? 1.6 : 4;
    ctx.setLineDash(label === 'Seuil' ? [4, 3] : []);
    ctx.beginPath();
    ctx.moveTo(x - 10, legendZ);
    ctx.lineTo(x + 10, legendZ);
    ctx.stroke();
    write(label, x, legendZ + 11, 10, 600);
  }

  const texture = new CanvasTexture(canvas);
  texture.colorSpace = SRGBColorSpace;
  texture.anisotropy = 8;
  return texture;
}

export function ApartmentFloorPlan({ concreteColor }: { concreteColor: string }) {
  const texture = useMemo(() => createPlanTexture(concreteColor), [concreteColor]);
  useEffect(() => () => texture.dispose(), [texture]);

  return (
    <mesh
      name="damien-apartment-floor-plan"
      position={[(WEST + EAST) / 2, 0.1, (NORTH + SOUTH) / 2]}
      rotation-x={-Math.PI / 2}
      raycast={() => {}}
    >
      <planeGeometry args={[WIDTH, DEPTH]} />
      <meshBasicMaterial map={texture} transparent depthWrite={false} toneMapped={false} />
    </mesh>
  );
}
