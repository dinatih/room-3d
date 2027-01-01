import { DOOR_SWINGS } from './floorData';

type DoorSwingStyle = {
  leafWidth: number;
  arcWidth: number;
  dashLength: number;
  color?: string;
  fillColor?: string;
};

/** Dessine les débattements en coordonnées locales du plan (cm). */
export function drawDoorSwings(ctx: CanvasRenderingContext2D, style: DoorSwingStyle) {
  ctx.save();
  for (const { pivot: { x, z }, radius, startAngle, endAngle, anticlockwise, color, fillColor } of DOOR_SWINGS) {
    ctx.fillStyle = style.fillColor ?? fillColor ?? 'rgba(204, 0, 0, 0.05)';
    ctx.beginPath();
    ctx.moveTo(x, z);
    ctx.arc(x, z, radius, startAngle, endAngle, anticlockwise);
    ctx.closePath();
    ctx.fill();

    ctx.strokeStyle = style.color ?? color ?? '#cc0000';
    ctx.lineWidth = style.leafWidth;
    ctx.setLineDash([]);
    ctx.beginPath();
    ctx.moveTo(x, z);
    ctx.lineTo(x + radius * Math.cos(endAngle), z + radius * Math.sin(endAngle));
    ctx.stroke();

    ctx.lineWidth = style.arcWidth;
    ctx.setLineDash([style.dashLength, style.dashLength]);
    ctx.beginPath();
    ctx.arc(x, z, radius, startAngle, endAngle, anticlockwise);
    ctx.stroke();
  }
  ctx.restore();
}
