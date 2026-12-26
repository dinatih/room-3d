import type { CecotecMode } from '../../home-assistant/cecotecHeater';

export interface CecotecLedState {
  switchOn: boolean;
  powerOn: boolean;
  mode: CecotecMode;
  oscillation: boolean;
  /** Room temperature (integer °C) from HA or local fallback. */
  roomTemp: number | null;
  /** Target temperature (integer °C). */
  targetTemp: number;
  /** Show ST (target) briefly after user changes temperature. */
  showTargetTemp: boolean;
  /** Clock hours 0..23 */
  hour: number;
  /** Clock minutes 0..59 */
  minute: number;
  /** Day index 0=MO .. 6=SU */
  dayIndex: number;
  /** Blink colon every second */
  colonVisible: boolean;
  /** Timer string ('Off' or '1h'..'12h') */
  timer: string;
  /** Open-window detection enabled */
  windowOpen: boolean;
  /** Child lock enabled */
  childLock: boolean;
  /** Weekly schedule enabled */
  weeklySchedule: boolean;
  /** Wi-Fi connected icon */
  wifiConnected: boolean;
  /** Subtle indicator that clock is virtual vs real (shown when hovering, glass stays faithful). */
  isHeating: boolean;
}

export const LED_CANVAS_W = 1024;
export const LED_CANVAS_H = 326;

const W = 0.560;
const H = 0.194;
const BEZEL_W = 0.0115;
const GLASS_W = W - 2 * BEZEL_W;
const GLASS_H = H - 2 * BEZEL_W;

const DAYS = ['MO', 'TU', 'WE', 'TH', 'FR', 'SA', 'SU'] as const;

function normToGlass(nx: number, ny: number): [number, number] {
  const ux = nx * W - BEZEL_W;
  const uy = ny * H - BEZEL_W;
  return [(ux / GLASS_W) * LED_CANVAS_W, (uy / GLASS_H) * LED_CANVAS_H];
}

function draw7SegDigit(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  w: number,
  h: number,
  t: number,
  ch: string,
  colorOn: string,
  colorOff: string | null,
) {
  const gap = Math.max(1.2, t * 0.25);
  const segs: Record<string, string> = {
    '0': 'abcdef',
    '1': 'bc',
    '2': 'abdeg',
    '3': 'abcdg',
    '4': 'bcfg',
    '5': 'acdfg',
    '6': 'acdefg',
    '7': 'abc',
    '8': 'abcdefg',
    '9': 'abcdfg',
    '-': 'g',
    ' ': '',
  };
  const active = segs[ch] ?? '';
  const hh = h / 2;
  const ht = t / 2;
  const polys: Record<string, [number, number][]> = {
    a: [[x + gap, y], [x + w - gap, y], [x + w - gap - t * 0.6, y + t], [x + gap + t * 0.6, y + t]],
    g: [[x + gap + t * 0.5, y + hh - ht], [x + w - gap - t * 0.5, y + hh - ht], [x + w - gap, y + hh], [x + w - gap - t * 0.5, y + hh + ht], [x + gap + t * 0.5, y + hh + ht], [x + gap, y + hh]],
    d: [[x + gap + t * 0.6, y + h - t], [x + w - gap - t * 0.6, y + h - t], [x + w - gap, y + h], [x + gap, y + h]],
    f: [[x, y + gap], [x + t, y + gap + t * 0.6], [x + t, y + hh - gap * 0.6 - t * 0.3], [x + ht, y + hh - gap * 0.3], [x, y + hh - gap * 0.6]],
    e: [[x, y + hh + gap * 0.6], [x + ht, y + hh + gap * 0.3], [x + t, y + hh + gap * 0.6 + t * 0.3], [x + t, y + h - gap - t * 0.6], [x, y + h - gap]],
    b: [[x + w, y + gap], [x + w, y + hh - gap * 0.6], [x + w - ht, y + hh - gap * 0.3], [x + w - t, y + hh - gap * 0.6 - t * 0.3], [x + w - t, y + gap + t * 0.6]],
    c: [[x + w, y + hh + gap * 0.6], [x + w, y + h - gap], [x + w - t, y + h - gap - t * 0.6], [x + w - t, y + hh + gap * 0.6 + t * 0.3], [x + w - ht, y + hh + gap * 0.3]],
  };
  for (const [k, pts] of Object.entries(polys)) {
    const on = active.includes(k);
    if (!on && !colorOff) continue;
    ctx.fillStyle = on ? colorOn : colorOff!;
    ctx.beginPath();
    ctx.moveTo(pts[0][0], pts[0][1]);
    for (let i = 1; i < pts.length; i += 1) ctx.lineTo(pts[i][0], pts[i][1]);
    ctx.closePath();
    ctx.fill();
  }
}

function drawPowerIcon(ctx: CanvasRenderingContext2D, cx: number, cy: number, r: number, color: string) {
  ctx.strokeStyle = color;
  ctx.lineWidth = 2.0;
  ctx.lineCap = 'round';
  ctx.beginPath();
  ctx.arc(cx, cy, r, (-52 * Math.PI) / 180, (232 * Math.PI) / 180);
  ctx.stroke();
  ctx.beginPath();
  ctx.moveTo(cx, cy - r - 1.5);
  ctx.lineTo(cx, cy);
  ctx.stroke();
}

function drawSunIcon(ctx: CanvasRenderingContext2D, cx: number, cy: number, rIn: number, rOut: number, color: string, symbol: '-' | '+') {
  ctx.strokeStyle = color;
  ctx.lineWidth = 1.6;
  ctx.lineCap = 'round';
  ctx.beginPath();
  ctx.arc(cx, cy, rIn, 0, Math.PI * 2);
  ctx.stroke();
  for (let i = 0; i < 8; i += 1) {
    const a = (i * Math.PI) / 4;
    ctx.beginPath();
    ctx.moveTo(cx + Math.cos(a) * (rIn + 1.8), cy + Math.sin(a) * (rIn + 1.8));
    ctx.lineTo(cx + Math.cos(a) * rOut, cy + Math.sin(a) * rOut);
    ctx.stroke();
  }
  ctx.beginPath();
  ctx.moveTo(cx - rIn * 0.52, cy);
  ctx.lineTo(cx + rIn * 0.52, cy);
  if (symbol === '+') {
    ctx.moveTo(cx, cy - rIn * 0.52);
    ctx.lineTo(cx, cy + rIn * 0.52);
  }
  ctx.stroke();
}

function drawOscIcon(ctx: CanvasRenderingContext2D, cx: number, cy: number, r: number, color: string) {
  ctx.strokeStyle = color;
  ctx.fillStyle = color;
  ctx.lineWidth = 1.9;
  ctx.beginPath();
  ctx.arc(cx, cy, r, (-42 * Math.PI) / 180, (220 * Math.PI) / 180);
  ctx.stroke();
  const ax = cx + Math.cos((-42 * Math.PI) / 180) * r;
  const ay = cy + Math.sin((-42 * Math.PI) / 180) * r;
  ctx.beginPath();
  ctx.moveTo(ax - 3.5, ay - 1.2);
  ctx.lineTo(ax + 2.2, ay - 2.6);
  ctx.lineTo(ax + 1.5, ay + 3.2);
  ctx.closePath();
  ctx.fill();
}

function drawThermometer(ctx: CanvasRenderingContext2D, cx: number, cy: number, h: number, color: string) {
  ctx.strokeStyle = color;
  ctx.fillStyle = color;
  ctx.lineWidth = 1.6;
  ctx.beginPath();
  ctx.moveTo(cx, cy - h * 0.45);
  ctx.lineTo(cx, cy + h * 0.2);
  ctx.stroke();
  ctx.beginPath();
  ctx.arc(cx, cy + h * 0.28, h * 0.22, 0, Math.PI * 2);
  ctx.fill();
}

function drawClockIcon(ctx: CanvasRenderingContext2D, cx: number, cy: number, r: number, color: string) {
  ctx.strokeStyle = color;
  ctx.lineWidth = 1.6;
  ctx.beginPath();
  ctx.arc(cx, cy, r, 0, Math.PI * 2);
  ctx.stroke();
  ctx.beginPath();
  ctx.moveTo(cx, cy);
  ctx.lineTo(cx, cy - r * 0.55);
  ctx.moveTo(cx, cy);
  ctx.lineTo(cx + r * 0.48, cy - r * 0.1);
  ctx.stroke();
}

function drawWindowIcon(ctx: CanvasRenderingContext2D, cx: number, cy: number, w: number, h: number, color: string) {
  ctx.strokeStyle = color;
  ctx.lineWidth = 1.5;
  ctx.strokeRect(cx - w / 2, cy - h / 2, w, h);
  ctx.beginPath();
  ctx.moveTo(cx, cy - h / 2);
  ctx.lineTo(cx, cy + h / 2);
  ctx.moveTo(cx - w / 2, cy - h / 2);
  ctx.lineTo(cx - w / 2 + w * 0.34, cy - h / 2 + h * 0.18);
  ctx.lineTo(cx - w / 2 + w * 0.34, cy + h / 2 - h * 0.18);
  ctx.lineTo(cx - w / 2, cy + h / 2);
  ctx.stroke();
}

function drawWifiIcon(ctx: CanvasRenderingContext2D, cx: number, cy: number, r: number, color: string) {
  ctx.strokeStyle = color;
  ctx.fillStyle = color;
  ctx.lineWidth = 1.6;
  ctx.lineCap = 'round';
  for (const f of [1.0, 0.66, 0.36]) {
    ctx.beginPath();
    ctx.arc(cx, cy + r * 0.35, r * f, (220 * Math.PI) / 180, (320 * Math.PI) / 180);
    ctx.stroke();
  }
  ctx.beginPath();
  ctx.arc(cx, cy + r * 0.32, 1.5, 0, Math.PI * 2);
  ctx.fill();
}

function drawLockIcon(ctx: CanvasRenderingContext2D, cx: number, cy: number, r: number, color: string) {
  ctx.strokeStyle = color;
  ctx.lineWidth = 1.5;
  ctx.strokeRect(cx - r * 0.72, cy - r * 0.1, r * 1.44, r * 1.15);
  ctx.beginPath();
  ctx.arc(cx, cy - r * 0.1, r * 0.45, Math.PI, Math.PI * 2);
  ctx.stroke();
}

function drawCecotecLogo(ctx: CanvasRenderingContext2D, cx: number, cy: number, height: number, color: string) {
  const r = height * 0.42;
  const stroke = Math.max(1.8, height * 0.165);
  const gap = height * 0.14;
  const letters = ['c', 'e', 'c', 'o', 't', 'e', 'c'];
  const widths = [r * 1.95, r * 2.0, r * 1.95, r * 2.05, r * 1.4, r * 2.0, r * 1.95];
  const totalW = widths.reduce((a, b) => a + b, 0) + gap * (letters.length - 1);
  let x = cx - totalW / 2;

  ctx.strokeStyle = color;
  ctx.lineWidth = stroke;
  ctx.lineCap = 'round';
  for (let i = 0; i < letters.length; i += 1) {
    const ch = letters[i];
    const lcx = x + widths[i] / 2;
    if (ch === 'c') {
      ctx.beginPath();
      ctx.arc(lcx, cy, r, (42 * Math.PI) / 180, (318 * Math.PI) / 180);
      ctx.stroke();
    } else if (ch === 'e') {
      ctx.beginPath();
      ctx.arc(lcx, cy, r, (28 * Math.PI) / 180, Math.PI * 2);
      ctx.stroke();
      ctx.beginPath();
      ctx.moveTo(lcx - r + stroke * 0.35, cy - stroke * 0.05);
      ctx.lineTo(lcx + r - stroke * 0.1, cy - stroke * 0.05);
      ctx.stroke();
    } else if (ch === 'o') {
      ctx.beginPath();
      ctx.arc(lcx, cy, r, (-58 * Math.PI) / 180, (238 * Math.PI) / 180);
      ctx.stroke();
      ctx.beginPath();
      ctx.moveTo(lcx, cy - r - height * 0.24);
      ctx.lineTo(lcx, cy - r * 0.05);
      ctx.stroke();
    } else if (ch === 't') {
      const sx = lcx - r * 0.22;
      ctx.beginPath();
      ctx.moveTo(sx, cy - r - height * 0.18);
      ctx.lineTo(sx, cy + r * 0.35);
      ctx.stroke();
      ctx.beginPath();
      ctx.arc(sx + r * 0.56, cy + r * 0.32, r * 0.58, Math.PI * 0.52, Math.PI * 1.05, true);
      ctx.stroke();
      ctx.beginPath();
      ctx.moveTo(sx - stroke * 0.4, cy - r * 0.38);
      ctx.lineTo(sx + r * 0.82, cy - r * 0.38);
      ctx.stroke();
    }
    x += widths[i] + gap;
  }
}

export function renderCecotecLed(
  albedoCtx: CanvasRenderingContext2D,
  emissiveCtx: CanvasRenderingContext2D,
  s: CecotecLedState,
) {
  // Base pearl-white cool silver-tinted glass
  const grad = albedoCtx.createLinearGradient(0, 0, 0, LED_CANVAS_H);
  grad.addColorStop(0, '#cfd4d9');
  grad.addColorStop(1, '#c6cbd0');
  albedoCtx.fillStyle = grad;
  albedoCtx.fillRect(0, 0, LED_CANVAS_W, LED_CANVAS_H);

  // Clear emissive buffer
  emissiveCtx.fillStyle = '#000000';
  emissiveCtx.fillRect(0, 0, LED_CANVAS_W, LED_CANVAS_H);

  const onAlb = '#ffffff';
  const onEmit = '#eef8ff';
  const standbyEmit = '#6a7882';
  const ghost = 'rgba(182, 188, 194, 0.55)';

  // Helper to draw on both albedo & emissive when active
  const both = (active: boolean, fn: (ctx: CanvasRenderingContext2D, col: string) => void) => {
    const isLit = s.switchOn && active;
    fn(albedoCtx, isLit ? onAlb : ghost);
    if (isLit) fn(emissiveCtx, s.powerOn ? onEmit : standbyEmit);
  };

  // 1. Top icon row: Power, Eco sun (-), Max sun (+), Oscillation
  const [, yTop] = normToGlass(0, 0.242);
  const [xP] = normToGlass(0.088, 0);
  const [xS1] = normToGlass(0.130, 0);
  const [xS2] = normToGlass(0.172, 0);
  const [xOsc] = normToGlass(0.214, 0);

  both(s.powerOn || s.switchOn, (c, col) => drawPowerIcon(c, xP, yTop, 7, col));
  both(s.powerOn && (s.mode === 'eco' || (s.mode === 'auto' && s.isHeating)), (c, col) => drawSunIcon(c, xS1, yTop, 4.6, 8.5, col, '-'));
  both(s.powerOn && s.mode === 'max', (c, col) => drawSunIcon(c, xS2, yTop, 4.6, 8.5, col, '+'));
  both(s.powerOn && s.oscillation, (c, col) => drawOscIcon(c, xOsc, yTop, 6.5, col));

  // 2. Days column MO..SU
  albedoCtx.font = '700 9px sans-serif';
  emissiveCtx.font = '700 9px sans-serif';
  albedoCtx.textAlign = 'center';
  albedoCtx.textBaseline = 'middle';
  emissiveCtx.textAlign = 'center';
  emissiveCtx.textBaseline = 'middle';
  for (let i = 0; i < DAYS.length; i += 1) {
    const [dx, dy] = normToGlass(0.085, 0.315 + i * 0.072);
    const active = s.switchOn && (s.powerOn || s.weeklySchedule) && i === s.dayIndex;
    both(active, (c, col) => {
      c.fillStyle = col;
      c.fillText(DAYS[i], dx, dy);
    });
  }

  // 3. Main 2-digit readout (room temp RT, target temp ST, or "--" in fan mode)
  const [tx0, ty0] = normToGlass(0.118, 0.295);
  const [tx1, ty1] = normToGlass(0.194, 0.482);
  const digitH = ty1 - ty0;
  const digitW = (tx1 - tx0) * 0.455;
  const segT = digitW * 0.21;
  const gapD = (tx1 - tx0) - 2 * digitW;

  let mainText = '--';
  let showRT = false;
  let showST = false;
  if (s.switchOn) {
    if (!s.powerOn) {
      mainText = s.roomTemp !== null ? String(Math.round(Math.max(0, Math.min(99, s.roomTemp)))).padStart(2, '0') : '--';
      showRT = s.roomTemp !== null;
    } else if (s.showTargetTemp) {
      mainText = String(Math.round(Math.max(10, Math.min(49, s.targetTemp)))).padStart(2, '0');
      showST = true;
    } else if (s.mode === 'fan') {
      mainText = '--';
    } else if (s.roomTemp !== null) {
      mainText = String(Math.round(Math.max(0, Math.min(99, s.roomTemp)))).padStart(2, '0');
      showRT = true;
    } else {
      mainText = String(Math.round(s.targetTemp)).padStart(2, '0');
      showST = true;
    }
  }
  const showMainLit = s.switchOn && (s.powerOn || s.roomTemp !== null);
  for (let i = 0; i < 2; i += 1) {
    const ox = tx0 + i * (digitW + gapD);
    const ch = mainText[i] ?? ' ';
    draw7SegDigit(albedoCtx, ox, ty0, digitW, digitH, segT, ch, showMainLit ? onAlb : ghost, ghost);
    if (showMainLit) {
      draw7SegDigit(emissiveCtx, ox, ty0, digitW, digitH, segT, ch, s.powerOn ? onEmit : standbyEmit, null);
    }
  }

  // 4. Thermometer, RT, ST indicators
  const [rx, ryTherm] = normToGlass(0.214, 0.332);
  const [, ryRT] = normToGlass(0, 0.398);
  const [, ryST] = normToGlass(0, 0.458);
  both(showRT || showST, (c, col) => drawThermometer(c, rx, ryTherm, 15, col));
  both(showRT, (c, col) => {
    c.fillStyle = col;
    c.font = '700 8.5px sans-serif';
    c.fillText('RT', rx, ryRT);
  });
  both(showST, (c, col) => {
    c.fillStyle = col;
    c.font = '700 8.5px sans-serif';
    c.fillText('ST', rx, ryST);
  });

  // 5. Clock 4-digit readout (HH:MM — real or virtual!)
  const [cx0, cy0] = normToGlass(0.105, 0.525);
  const [cx1, cy1] = normToGlass(0.228, 0.668);
  const chH = cy1 - cy0;
  const colonSpace = 11;
  const cw = (cx1 - cx0 - colonSpace - 3 * 5) / 4;
  const ct = cw * 0.215;
  const clockDigits = s.switchOn
    ? `${String(s.hour % 24).padStart(2, '0')}${String(s.minute % 60).padStart(2, '0')}`
    : '    ';
  let ox = cx0;
  for (let i = 0; i < 4; i += 1) {
    const ch = clockDigits[i];
    draw7SegDigit(albedoCtx, ox, cy0, cw, chH, ct, ch, onAlb, ghost);
    if (s.switchOn) {
      draw7SegDigit(emissiveCtx, ox, cy0, cw, chH, ct, ch, s.powerOn ? onEmit : standbyEmit, null);
    }
    ox += cw + 5;
    if (i === 1) {
      const colX = ox + colonSpace * 0.5 - 2.5;
      const dotR = Math.max(1.8, ct * 0.52);
      const colonOn = s.switchOn && s.colonVisible;
      for (const f of [0.31, 0.69]) {
        const dotY = cy0 + chH * f;
        albedoCtx.fillStyle = colonOn ? onAlb : ghost;
        albedoCtx.beginPath();
        albedoCtx.arc(colX, dotY, dotR, 0, Math.PI * 2);
        albedoCtx.fill();
        if (colonOn) {
          emissiveCtx.fillStyle = s.powerOn ? onEmit : standbyEmit;
          emissiveCtx.beginPath();
          emissiveCtx.arc(colX, dotY, dotR, 0, Math.PI * 2);
          emissiveCtx.fill();
        }
      }
      ox += colonSpace;
    }
  }

  // 6. Bottom row: ON / OFF timer, timer clocks, open window, lock, Wi-Fi
  const timerActive = s.timer !== 'Off';
  const [oxOn, oyLbl] = normToGlass(0.128, 0.706);
  const [oxOff] = normToGlass(0.166, 0.706);
  const [, oyBot] = normToGlass(0, 0.768);
  const [oxWin] = normToGlass(0.198, 0);
  const [oxLock] = normToGlass(0.218, 0);
  const [oxWifi] = normToGlass(0.238, 0);

  both(timerActive && !s.powerOn, (c, col) => {
    c.fillStyle = col;
    c.font = '700 7px sans-serif';
    c.fillText('ON', oxOn, oyLbl);
  });
  both(timerActive && s.powerOn, (c, col) => {
    c.fillStyle = col;
    c.font = '700 7px sans-serif';
    c.fillText('OFF', oxOff, oyLbl);
  });
  both(timerActive && !s.powerOn, (c, col) => drawClockIcon(c, oxOn, oyBot, 6.8, col));
  both(timerActive && s.powerOn, (c, col) => drawClockIcon(c, oxOff, oyBot, 6.8, col));
  both(s.powerOn && s.windowOpen, (c, col) => drawWindowIcon(c, oxWin, oyBot, 12, 10, col));
  both(s.childLock, (c, col) => drawLockIcon(c, oxLock, oyBot, 5.5, col));
  both(s.wifiConnected, (c, col) => drawWifiIcon(c, oxWifi, oyBot - 1, 7.6, col));

  // 7. Authentic lowercase 'cecotec' logo centered at bottom
  const [logoX, logoY] = normToGlass(0.5, 0.875);
  drawCecotecLogo(albedoCtx, logoX, logoY, 17, '#585e64');
}
