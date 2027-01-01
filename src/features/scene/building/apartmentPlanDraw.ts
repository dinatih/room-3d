import { APARTMENT_AREA_M2, APARTMENT_OPENINGS, APARTMENT_ROOMS, GLASS_FRAME_SEGMENT, PLASTER_FOOTPRINTS } from './apartmentPlanData';
import { SEG_CLOSETS, SEG_DOORS } from '../floorData';
import { drawDoorSwings } from '../drawDoorSwings';
import {
  CORNER_NE_APEX, CORNER_SW_APEX, DIAG_WALL_DEFS, DiagWall,
  PILLAR_DEFS, PILLAR_KITE_NE, PILLAR_KITE_SW, WALL_DEFS, WALL_THICKNESS,
  ROOM_EAST_WALL, ROOM_NORTH_WALL, ROOM_SOUTH_WALL, ROOM_WEST_WALL,
  isGardenBrickWall, pNorth, wallPlanSegments,
} from '../wallData';

const WEST = CORNER_SW_APEX.x;
const EAST = CORNER_NE_APEX.x;
const NORTH = pNorth('corner-nw-ext');
const SOUTH = CORNER_SW_APEX.z;
export const PLAN_WIDTH_CM = EAST - WEST;
export const PLAN_DEPTH_CM = SOUTH - NORTH;
export const PLAN_CENTER_X = (WEST + EAST) / 2;
export const PLAN_CENTER_Z = (NORTH + SOUTH) / 2;

export const CONCRETE_TRACE_COLOR = '#c92a2a';
export const PLASTER_COLOR = '#486986';
export const OPENING_COLOR = '#64717b';
export const DOOR_SWING_COLOR = '#664582';
const GLASS_COLOR = '#14747a';
const TEXT_COLOR = '#193142';
const metricNumber = new Intl.NumberFormat('fr-FR', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
export const areaLabel = (sqm: number) => `${metricNumber.format(sqm)} m²`;

const centimetres = new Intl.NumberFormat('fr-FR', { maximumFractionDigits: 1 });
export const formatCm = (cm: number) => centimetres.format(cm);

export function createApartmentPlanCanvas(print = false) {
  const pixelsPerCm = print ? 6 : 3;
  const canvas = document.createElement('canvas');
  canvas.width = Math.ceil(PLAN_WIDTH_CM * pixelsPerCm);
  canvas.height = Math.ceil(PLAN_DEPTH_CM * pixelsPerCm);
  const ctx = canvas.getContext('2d')!;
  ctx.scale(canvas.width / PLAN_WIDTH_CM, canvas.height / PLAN_DEPTH_CM);
  ctx.translate(-WEST, -NORTH);
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';

  function write(label: string, x: number, z: number, size: number, weight: number, backdrop?: string) {
    ctx.fillStyle = TEXT_COLOR;
    ctx.font = `${weight} ${size}px system-ui, sans-serif`;
    if (backdrop) {
      ctx.save();
      ctx.strokeStyle = backdrop;
      ctx.lineWidth = 2.5;
      ctx.lineJoin = 'round';
      ctx.strokeText(label, x, z);
      ctx.restore();
    }
    ctx.fillText(label, x, z);
  }

  if (print) drawConcreteFootprints(ctx);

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

  if (print) {
    drawDoorSwings(ctx, {
      leafWidth: 1.3, arcWidth: 1, dashLength: 3,
      color: DOOR_SWING_COLOR, fillColor: 'rgba(102, 69, 130, 0.07)',
    });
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
    const backdrop = print ? room.color : undefined;
    write(room.name, x, z - (small ? 13 : 22), small ? 10 : 13, 600, backdrop);
    write(areaLabel(room.areaM2), x, z, small ? 14 : 22, 700, backdrop);
    if (room.dimensionsCm) {
      const dimensions = room.dimensionsCm.map(cm => metricNumber.format(cm / 100)).join(' × ');
      write(`${dimensions} m${room.dimensionsCm.length === 1 ? ' de large' : ''}`, x, z + (small ? 14 : 22), small ? 9 : 11, 500, backdrop);
    }
  }

  const [glassWest, glassZ, glassEast] = GLASS_FRAME_SEGMENT;
  ctx.strokeStyle = GLASS_COLOR;
  ctx.lineWidth = 2;
  ctx.beginPath();
  ctx.moveTo(glassWest, glassZ);
  ctx.lineTo(glassEast, glassZ);
  ctx.stroke();

  for (const { segment: [x1, z1, x2, z2], widthCm, heightCm, offsetCm } of APARTMENT_OPENINGS) {
    const angle = Math.atan2(z2 - z1, x2 - x1);
    const half = widthCm / 2;
    const label = heightCm ? `Baie ${formatCm(widthCm)} × ${formatCm(heightCm)} cm` : `${formatCm(widthCm)} cm`;
    const sign = Math.sign(offsetCm);

    ctx.save();
    ctx.translate((x1 + x2) / 2, (z1 + z2) / 2);
    ctx.rotate(angle);
    ctx.strokeStyle = heightCm ? GLASS_COLOR : TEXT_COLOR;
    ctx.lineWidth = 1;
    ctx.beginPath();
    ctx.moveTo(-half, offsetCm);
    ctx.lineTo(half, offsetCm);
    for (const end of [-half, half]) {
      ctx.moveTo(end, sign * 2);
      ctx.lineTo(end, offsetCm + sign * 3);
    }
    ctx.stroke();
    ctx.translate(0, offsetCm + sign * 8);
    if (Math.abs(angle) > Math.PI / 2) ctx.rotate(Math.PI);
    write(label, 0, 0, 10, 650, print ? '#fff' : undefined);
    ctx.restore();
  }

  if (print) return canvas;

  const livingCenterX = (ROOM_WEST_WALL + ROOM_EAST_WALL) / 2;
  const livingDepth = ROOM_SOUTH_WALL - ROOM_NORTH_WALL;
  const titleZ = ROOM_NORTH_WALL + livingDepth / 6;
  write('Plan de l’appartement', livingCenterX, titleZ, 20, 700);
  write(`Total intérieur · ${areaLabel(APARTMENT_AREA_M2)}`, livingCenterX, titleZ + 23, 14, 600);

  const legendZ = ROOM_SOUTH_WALL - livingDepth / 6;
  const legend = [
    { label: 'Béton', color: CONCRETE_TRACE_COLOR, x: livingCenterX - 72 },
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

  return canvas;
}

function drawConcreteFootprints(ctx: CanvasRenderingContext2D) {
  ctx.fillStyle = CONCRETE_TRACE_COLOR;
  for (const wall of WALL_DEFS) {
    if (wall.construction !== 'concrete' || wall.segKind === 'door' || (wall.yBase ?? 0) > 0 || isGardenBrickWall(wall)) continue;
    const [[x1, z1], [, , x2, z2]] = wallPlanSegments(wall);
    ctx.fillRect(x1, z1, x2 - x1, z2 - z1);
  }

  for (const pillar of PILLAR_DEFS) {
    if (pillar.construction !== 'concrete' || pillar.id === 'garden-e') continue;
    const w = 'w' in pillar ? pillar.w : WALL_THICKNESS;
    const d = 'd' in pillar ? pillar.d : WALL_THICKNESS;
    ctx.save();
    ctx.translate(pillar.x, pillar.z);
    if ('rot' in pillar) ctx.rotate(-pillar.rot);
    ctx.fillRect(-w / 2, -d / 2, w, d);
    ctx.restore();
  }

  const diagonalWalls = DIAG_WALL_DEFS.map(({ d1, d2 }) => [
    DiagWall.p(d1), DiagWall.p(d2), DiagWall.p(d2, DiagWall.depth), DiagWall.p(d1, DiagWall.depth),
  ].map(({ x, z }): [number, number] => [x, z]));
  for (const [[x0, z0], ...ring] of [...diagonalWalls, PILLAR_KITE_NE, PILLAR_KITE_SW]) {
    ctx.beginPath();
    ctx.moveTo(x0, z0);
    for (const [x, z] of ring) ctx.lineTo(x, z);
    ctx.closePath();
    ctx.fill();
  }
}
