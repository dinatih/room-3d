import { useCallback, useEffect, useMemo, useRef } from 'react';
import { create } from 'zustand';
import { useFrame, useThree } from '@react-three/fiber';
import { useTexture } from '@react-three/drei';
import {
  AdditiveBlending,
  BackSide,
  BufferGeometry,
  CanvasTexture,
  Color,
  DoubleSide,
  LineBasicMaterial,
  Mesh,
  PerspectiveCamera,
  Quaternion,
  RepeatWrapping,
  ShaderMaterial,
  SpriteMaterial,
  SRGBColorSpace,
  Vector3,
  Line as ThreeLine,
} from 'three';
import { getMoonIllumination, getTimes } from 'suncalc';
import { EXTERIOR_CORRIDOR, EXTERIOR_GROUND } from '../environmentData';
import { DiagWall } from '../wallData';
import { STUDIO_LAT, STUDIO_LNG, celestialState } from '../astronomy';
import { cameraState } from '../cameraState';
import { getObjectActionIds } from '../objectActions';
import { useSceneStore } from '../store/useSceneStore';

const DEG = Math.PI / 180;
const OBLIQUITY = 23.4393 * DEG; // inclinaison réelle de l'axe terrestre par rapport à l'écliptique
const MOON_INCLINATION = 5.128 * DEG; // inclinaison réelle de l'orbite lunaire sur l'écliptique
const EARTH_RADIUS = 50; // 100 cm de diamètre
const CLOUD_RADIUS = EARTH_RADIUS * 1.014;
const ATMOSPHERE_RADIUS = EARTH_RADIUS * 1.065;
const EARTH_CENTER_Y = 140; // en lévitation au-dessus de l'herbe (Y = 0)
const MOON_RADIUS = EARTH_RADIUS * 0.2727; // rapport réel Terre/Lune ≈ 13,6 cm
const MOON_ORBIT_RADIUS = 104;
const SUN_RADIUS = 9.5;
const SUN_ORBIT_RADIUS = 152; // reste dans le cercle inscrit (~194 cm) du triangle Sud-Est
const TOUR_DURATION_S = 22;
const SCIENCE_TOUR_DURATION_S = 24;
const YEAR_TOUR_DURATION_S = 24;
const YEAR_TOUR_SWEEP_END_S = 21.6;
const YEAR_DAYS = 365.25;
const SYNODIC_MONTH_DAYS = 29.530588;
const DAY_MS = 86400000;
const PARIS_DATE_FMT = new Intl.DateTimeFormat('fr-FR', { timeZone: 'Europe/Paris', day: 'numeric', month: 'short', year: 'numeric' });
const PARIS_MONTH_FMT = new Intl.DateTimeFormat('fr-FR', { timeZone: 'Europe/Paris', month: 'long', year: 'numeric' });
const PARIS_TIME_FMT = new Intl.DateTimeFormat('fr-FR', { timeZone: 'Europe/Paris', hour: '2-digit', minute: '2-digit', hourCycle: 'h23' });

const UP_AXIS = new Vector3(0, 1, 0);
const X_AXIS = new Vector3(1, 0, 0);
const Q_TILT = new Quaternion().setFromAxisAngle(X_AXIS, -OBLIQUITY);
const J2000_MS = Date.UTC(2000, 0, 1, 12, 0, 0);

function smootherstep(x: number): number {
  const t = Math.min(1, Math.max(0, x));
  return t * t * t * (t * (t * 6 - 15) + 10);
}

/**
 * Calcule les directions écliptiques (plan horizontal XZ, +Y = pôle Nord écliptique)
 * du Soleil et de la Lune, ainsi que le quaternion de la Terre (axe incliné de 23,44°
 * tournant selon le temps sidéral de Greenwich).
 * Totalement indépendant du soleil/lune du studio.
 */
function computeEclipticState(
  date: Date,
  sunOut: Vector3,
  moonOut: Vector3,
  spinQuatOut: Quaternion,
  ascNodeOut: Vector3,
  moonOrbitQuatOut: Quaternion,
  lockSolarNoonLngDeg?: number,
): void {
  const d = (date.getTime() - J2000_MS) / DAY_MS;

  // Soleil (longitude écliptique géocentrique)
  const sunMeanAnomaly = (357.5291 + 0.98560028 * d) * DEG;
  const sunMeanLon = (280.4665 + 0.98564736 * d) * DEG;
  const sunLon = sunMeanLon + (1.9148 * Math.sin(sunMeanAnomaly) + 0.02 * Math.sin(2 * sunMeanAnomaly)) * DEG;
  sunOut.set(Math.cos(sunLon), 0, -Math.sin(sunLon));

  // Lune et son plan orbital incliné de 5,128° autour de la ligne des nœuds
  const moonMeanLon = (218.316 + 13.176396 * d) * DEG;
  const moonMeanAnomaly = (134.963 + 13.064993 * d) * DEG;
  const moonArgLat = (93.272 + 13.22935 * d) * DEG;
  const moonLon = moonMeanLon + 6.289 * DEG * Math.sin(moonMeanAnomaly);
  const omega = moonMeanLon - moonArgLat; // longitude du nœud ascendant (précession nodale incluse)
  ascNodeOut.set(Math.cos(omega), 0, -Math.sin(omega));
  moonOrbitQuatOut.setFromAxisAngle(ascNodeOut, MOON_INCLINATION);
  moonOut.set(Math.cos(moonLon), 0, -Math.sin(moonLon)).applyQuaternion(moonOrbitQuatOut);

  // Rotation diurne autour de l'axe incliné : GMST réel, ou verrouillée à midi solaire local
  // pendant les accélérés saisonniers/lunaires pour éviter le stroboscope.
  const spinAngle = lockSolarNoonLngDeg !== undefined
    ? sunLon - lockSolarNoonLngDeg * DEG
    : (280.46061837 + 360.98564736629 * d) * DEG;
  spinQuatOut.setFromAxisAngle(UP_AXIS, spinAngle);
}

function formatDayLengthParis(date: Date): string {
  const { sunrise, sunset } = getTimes(date, STUDIO_LAT, STUDIO_LNG);
  if (!sunrise || !sunset || Number.isNaN(sunrise.getTime()) || Number.isNaN(sunset.getTime())) return '—';
  const totalMin = Math.max(0, Math.round((sunset.getTime() - sunrise.getTime()) / 60000));
  const h = Math.floor(totalMin / 60);
  const m = totalMin % 60;
  return `${h}h${String(m).padStart(2, '0')}`;
}

function moonPhaseName(phase: number): string {
  if (phase < 0.06 || phase >= 0.94) return 'Nouvelle Lune';
  if (phase < 0.19) return 'Premier Croissant';
  if (phase < 0.31) return 'Premier Quartier';
  if (phase < 0.44) return 'Gibbeuse Croissante';
  if (phase < 0.56) return 'Pleine Lune';
  if (phase < 0.69) return 'Gibbeuse Décroissante';
  if (phase < 0.81) return 'Dernier Quartier';
  return 'Dernier Croissant';
}

function nextJuneSolsticeNoonMs(fromMs: number): number {
  const ref = new Date(fromMs);
  const thisYear = Date.UTC(ref.getUTCFullYear(), 5, 21, 12, 0, 0);
  return thisYear > fromMs + 10 * DAY_MS ? thisYear : Date.UTC(ref.getUTCFullYear() + 1, 5, 21, 12, 0, 0);
}

function seasonFromSunDir(sunDir: Vector3): { label: string; caption: string } {
  const lon = ((Math.atan2(-sunDir.z, sunDir.x) / DEG) % 360 + 360) % 360;
  if (lon >= 350 || lon <= 10) {
    return { label: 'Équinoxe de printemps', caption: 'Le terminateur passe exactement d’un pôle à l’autre : jour ≈ nuit partout !' };
  }
  if (lon >= 80 && lon <= 100) {
    return { label: 'Solstice d’été', caption: 'Pôle Nord incliné vers le Soleil : jour polaire arctique et journées maximales.' };
  }
  if (lon >= 170 && lon <= 190) {
    return { label: 'Équinoxe d’automne', caption: 'Équilibre parfait entre jour et nuit avant le basculement vers l’hiver.' };
  }
  if (lon >= 260 && lon <= 280) {
    return { label: 'Solstice d’hiver', caption: 'Pôle Nord éloigné du Soleil : nuit polaire arctique et journées les plus courtes.' };
  }
  if (lon < 90) return { label: 'Printemps', caption: 'L’axe (23,44°) reste fixe : le Soleil éclaire peu à peu l’hémisphère Nord.' };
  if (lon < 180) return { label: 'Été', caption: 'La Lune enchaîne ~12,4 cycles par an en montant/descendant de ±5,1°.' };
  if (lon < 270) return { label: 'Automne', caption: 'Les rayons solaires deviennent plus rasants au Nord : les nuits s’allongent.' };
  return { label: 'Hiver', caption: 'Même axe incliné (23,44°) : l’hémisphère Sud profite alors de l’été !' };
}

/**
 * Calcule le centre du cercle inscrit du triangle d'herbe Sud-Est
 * délimité par la façade diagonale / couloir rouge, le bord Est et le bord Sud de l'herbe.
 */
export function computeSeGrassTriangleCenter(): [number, number] {
  const eastX = EXTERIOR_GROUND.x + EXTERIOR_GROUND.width / 2;
  const southZ = EXTERIOR_GROUND.z + EXTERIOR_GROUND.depth / 2;
  const outerCenter = DiagWall.p(DiagWall.len / 2, DiagWall.depth / 2 + EXTERIOR_CORRIDOR.width);
  const slope = DiagWall.slope;

  const v0x = outerCenter.x + (southZ - outerCenter.z) / slope;
  const v0z = southZ;
  const v1x = eastX;
  const v1z = southZ;
  const v2x = eastX;
  const v2z = outerCenter.z + (eastX - outerCenter.x) * slope;

  const a = Math.hypot(v1x - v2x, v1z - v2z);
  const b = Math.hypot(v0x - v2x, v0z - v2z);
  const c = Math.hypot(v0x - v1x, v0z - v1z);
  const perimeter = a + b + c;

  return [
    (a * v0x + b * v1x + c * v2x) / perimeter,
    (a * v0z + b * v1z + c * v2z) / perimeter,
  ];
}

function latLonToEarthLocal(latDeg: number, lonDeg: number): Vector3 {
  const lat = latDeg * DEG;
  const lon = lonDeg * DEG;
  return new Vector3(
    Math.cos(lat) * Math.cos(lon),
    Math.sin(lat),
    -Math.cos(lat) * Math.sin(lon),
  );
}

function createSoftShadowTexture(): CanvasTexture {
  const size = 256;
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d')!;
  const grad = ctx.createRadialGradient(size / 2, size / 2, size * 0.05, size / 2, size / 2, size * 0.5);
  grad.addColorStop(0, 'rgba(0, 0, 0, 0.34)');
  grad.addColorStop(0.55, 'rgba(0, 0, 0, 0.14)');
  grad.addColorStop(1, 'rgba(0, 0, 0, 0)');
  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, size, size);
  return new CanvasTexture(canvas);
}

function createSunGlowTexture(): CanvasTexture {
  const size = 256;
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d')!;
  const grad = ctx.createRadialGradient(size / 2, size / 2, size * 0.08, size / 2, size / 2, size * 0.5);
  grad.addColorStop(0, 'rgba(255, 248, 210, 1.0)');
  grad.addColorStop(0.22, 'rgba(255, 210, 110, 0.85)');
  grad.addColorStop(0.5, 'rgba(255, 145, 45, 0.28)');
  grad.addColorStop(1, 'rgba(255, 110, 10, 0.0)');
  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, size, size);
  const tex = new CanvasTexture(canvas);
  tex.colorSpace = SRGBColorSpace;
  return tex;
}

const EARTH_VERTEX_SHADER = /* glsl */ `
  varying vec2 vUv;
  varying vec3 vWorldNormal;
  varying vec3 vWorldPos;
  void main() {
    vUv = uv;
    vec4 worldPos = modelMatrix * vec4(position, 1.0);
    vWorldPos = worldPos.xyz;
    vWorldNormal = normalize(mat3(modelMatrix) * normal);
    gl_Position = projectionMatrix * viewMatrix * worldPos;
  }
`;

const EARTH_FRAGMENT_SHADER = /* glsl */ `
  uniform sampler2D uDayMap;
  uniform sampler2D uNightMap;
  uniform sampler2D uSpecularMap;
  uniform sampler2D uCloudsMap;
  uniform vec3 uSunDir;
  uniform float uCloudOffset;
  varying vec2 vUv;
  varying vec3 vWorldNormal;
  varying vec3 vWorldPos;

  void main() {
    vec3 N = normalize(vWorldNormal);
    vec3 L = normalize(uSunDir);
    vec3 V = normalize(cameraPosition - vWorldPos);

    float ndl = dot(N, L);
    float dayFactor = smoothstep(-0.18, 0.22, ndl);
    float directSun = max(ndl, 0.0);

    vec3 dayColor = texture2D(uDayMap, vUv).rgb;
    vec3 nightColor = texture2D(uNightMap, vUv).rgb;
    float waterMask = texture2D(uSpecularMap, vUv).r;
    float cloud = texture2D(uCloudsMap, vec2(vUv.x + uCloudOffset, vUv.y)).r;

    // Éclairage solaire diurne autonome (soleil miniature du globe uniquement)
    vec3 litDay = dayColor * (0.045 + 1.18 * directSun);
    litDay *= mix(1.0, 0.72, cloud * 0.65 * dayFactor);

    // Reflet spéculaire du soleil sur les océans
    vec3 H = normalize(L + V);
    float ndh = max(dot(N, H), 0.0);
    float specCore = pow(ndh, 128.0) * 1.2;
    float specBroad = pow(ndh, 24.0) * 0.24;
    float oceanVis = waterMask * (1.0 - cloud * 0.85) * smoothstep(-0.02, 0.14, ndl);
    vec3 sunGlint = vec3(1.0, 0.94, 0.82) * (specCore + specBroad) * oceanVis;

    // Fine bande chaude crépusculaire sur le terminateur
    float twArg = (ndl + 0.01) * 18.0;
    float twilight = exp(-(twArg * twArg));
    vec3 twilightTint = vec3(1.0, 0.48, 0.18) * twilight * 0.12 * (0.4 + 0.6 * dayFactor);

    // Lumières nocturnes des villes (masquées sous les nuages denses)
    float nightFactor = 1.0 - smoothstep(-0.18, 0.10, ndl);
    vec3 cityLights = nightColor * vec3(1.25, 0.95, 0.62) * 1.85 * nightFactor * (1.0 - cloud * 0.55);

    // Lueur de Fresnel atmosphérique côté jour
    float fresnel = pow(1.0 - max(dot(N, V), 0.0), 3.2);
    vec3 atmoScatter = mix(vec3(0.95, 0.48, 0.25), vec3(0.32, 0.66, 1.0), smoothstep(-0.05, 0.35, ndl));
    vec3 rim = atmoScatter * fresnel * (0.12 + 0.55 * dayFactor);

    vec3 color = mix(dayColor * 0.032, litDay, dayFactor) + sunGlint + twilightTint + cityLights + rim;
    gl_FragColor = vec4(color, 1.0);
    #include <tonemapping_fragment>
    #include <colorspace_fragment>
  }
`;

const CLOUDS_FRAGMENT_SHADER = /* glsl */ `
  uniform sampler2D uCloudsMap;
  uniform vec3 uSunDir;
  uniform float uCloudOffset;
  varying vec2 vUv;
  varying vec3 vWorldNormal;
  varying vec3 vWorldPos;

  void main() {
    float alpha = texture2D(uCloudsMap, vec2(vUv.x + uCloudOffset, vUv.y)).r;
    if (alpha < 0.05) discard;

    vec3 N = normalize(vWorldNormal);
    vec3 L = normalize(uSunDir);
    float ndl = dot(N, L);
    float dayFactor = smoothstep(-0.20, 0.25, ndl);
    float twArg = (ndl + 0.02) * 16.0;
    float twilight = exp(-(twArg * twArg));

    vec3 dayCloud = vec3(1.0, 0.99, 0.96) * (0.18 + 0.95 * max(ndl, 0.0));
    vec3 nightCloud = vec3(0.06, 0.09, 0.14);
    vec3 color = mix(nightCloud, dayCloud, dayFactor) + vec3(1.0, 0.52, 0.24) * twilight * 0.11;

    gl_FragColor = vec4(color, alpha * mix(0.28, 0.78, dayFactor));
    #include <tonemapping_fragment>
    #include <colorspace_fragment>
  }
`;

const ATMOSPHERE_FRAGMENT_SHADER = /* glsl */ `
  uniform vec3 uSunDir;
  varying vec3 vWorldNormal;
  varying vec3 vWorldPos;

  void main() {
    vec3 N = normalize(vWorldNormal);
    vec3 V = normalize(cameraPosition - vWorldPos);
    vec3 L = normalize(uSunDir);

    float rimDot = clamp(-dot(N, V), 0.0, 1.0);
    float intensity = pow(rimDot, 1.55) * 2.8;
    float sunSide = smoothstep(-0.35, 0.45, dot(N, L));
    float twArg = (dot(N, L) + 0.04) * 5.0;
    float twilight = exp(-(twArg * twArg));

    vec3 blueGlow = vec3(0.26, 0.62, 1.0);
    vec3 warmGlow = vec3(1.0, 0.46, 0.20);
    vec3 glowColor = mix(blueGlow, warmGlow, twilight * 0.55);

    gl_FragColor = vec4(glowColor, clamp(intensity, 0.0, 0.72) * (0.08 + 0.78 * sunSide));
  }
`;

const MOON_VERTEX_SHADER = /* glsl */ `
  varying vec3 vWorldNormal;
  varying vec3 vLocalNormal;
  void main() {
    vLocalNormal = normalize(normal);
    vWorldNormal = normalize(mat3(modelMatrix) * normal);
    gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
  }
`;

const MOON_FRAGMENT_SHADER = /* glsl */ `
  uniform sampler2D uMoonMap;
  uniform vec3 uSunDir;
  varying vec3 vWorldNormal;
  varying vec3 vLocalNormal;

  void main() {
    // Photo orthographique de la face visible (même calibrage que DayNight.tsx)
    vec2 uv = vec2(0.5 + vLocalNormal.x * 0.414, 0.494 + vLocalNormal.y * 0.436);
    vec3 nearAlbedo = texture2D(uMoonMap, uv).rgb * 1.95;
    float farMix = smoothstep(-0.25, 0.15, vLocalNormal.z);
    vec3 albedo = mix(nearAlbedo * 0.68, nearAlbedo, farMix);

    float ndl = dot(normalize(vWorldNormal), normalize(uSunDir));
    float direct = max(ndl, 0.0);
    // Faible clair de Terre bleuté sur la face nocturne
    vec3 earthshine = vec3(0.11, 0.15, 0.22);
    vec3 sunTint = vec3(0.98, 0.96, 0.92);
    vec3 color = min(albedo * (earthshine + sunTint * direct * 1.1), vec3(1.4));

    gl_FragColor = vec4(color, 1.0);
    #include <tonemapping_fragment>
    #include <colorspace_fragment>
  }
`;

const SUN_VERTEX_SHADER = /* glsl */ `
  varying vec3 vNormal;
  varying vec3 vViewPos;
  varying vec3 vLocalPos;
  void main() {
    vLocalPos = normalize(position);
    vNormal = normalize(normalMatrix * normal);
    vec4 mvPos = modelViewMatrix * vec4(position, 1.0);
    vViewPos = -mvPos.xyz;
    gl_Position = projectionMatrix * mvPos;
  }
`;

const SUN_FRAGMENT_SHADER = /* glsl */ `
  uniform float uTime;
  varying vec3 vNormal;
  varying vec3 vViewPos;
  varying vec3 vLocalPos;

  void main() {
    vec3 V = normalize(vViewPos);
    float limb = clamp(dot(normalize(vNormal), V), 0.0, 1.0);
    float shimmer = 0.06 * sin(vLocalPos.x * 11.0 + uTime * 1.4)
                  * cos(vLocalPos.y * 9.0 - uTime * 1.1)
                  * sin(vLocalPos.z * 10.0 + uTime * 0.9);
    vec3 core = vec3(1.0, 0.96, 0.80);
    vec3 edge = vec3(1.0, 0.58, 0.14);
    vec3 color = mix(edge, core, pow(limb, 0.55) + shimmer);
    gl_FragColor = vec4(color * 1.18, 1.0);
    #include <colorspace_fragment>
  }
`;

type TourMode = 'orbital' | 'science' | 'year';

interface TourSnapshot {
  mode: TourMode;
  duration: number;
  elapsed: number;
  baseNoonMs: number;
  solsticeNoonMs: number;
  startPos: Vector3;
  startTarget: Vector3;
  startFov: number;
  startNear: number;
  prevDemoRunning: boolean;
  wasPerspective: boolean;
}

interface TourHudState {
  mode: TourMode;
  label: string;
  secondsLeft: number;
  badge?: string;
  detail?: string;
  caption?: string;
}

const useEarthTourHud = create<{ hud: TourHudState | null; stop: (() => void) | null }>(() => ({
  hud: null,
  stop: null,
}));

export function EarthTourHud() {
  const hud = useEarthTourHud(state => state.hud);
  const stop = useEarthTourHud(state => state.stop);
  if (!hud) return null;
  return (
    <div className="position-fixed bottom-0 start-50 translate-middle-x mb-4 d-flex flex-column align-items-center gap-1 bg-dark bg-opacity-75 text-white border border-light border-opacity-25 rounded-4 px-3 py-2 shadow" style={{ zIndex: 1080 }}>
      <div className="d-flex align-items-center gap-2 flex-wrap justify-content-center">
        <i className={`bi ${hud.mode === 'science' ? 'bi-mortarboard' : hud.mode === 'year' ? 'bi-calendar3' : 'bi-globe-europe-africa'} text-warning`} aria-hidden="true" />
        <span className="small fw-semibold">{hud.label}</span>
        {hud.badge && <span className="badge text-bg-warning text-dark small">{hud.badge}</span>}
        {hud.detail && <span className="badge text-bg-info text-dark small">{hud.detail}</span>}
        <span className="badge text-bg-secondary small">{hud.secondsLeft}s</span>
        <button
          type="button"
          className="btn btn-sm btn-outline-light rounded-pill py-0 px-2 small"
          onClick={() => stop?.()}
        >
          Arrêter
        </button>
      </div>
      {hud.caption && <div className="small text-light text-opacity-75 text-center">{hud.caption}</div>}
    </div>
  );
}

const TOUR_PHASES: readonly { end: number; label: string }[] = [
  { end: 4.0, label: 'Approche de la Terre' },
  { end: 10.0, label: 'Zoom sur ton adresse' },
  { end: 15.0, label: 'Survol & vers le Soleil' },
  { end: 19.5, label: 'Dézoom orbital Soleil–Terre–Lune' },
  { end: TOUR_DURATION_S, label: 'Retour à la scène' },
];

const NORTH_POLE_DIR = UP_AXIS.clone().applyQuaternion(Q_TILT).normalize();

function tourPhaseLabel(elapsed: number): string {
  return TOUR_PHASES.find(p => elapsed <= p.end)?.label ?? TOUR_PHASES[TOUR_PHASES.length - 1].label;
}

export function EarthMoonGlobe() {
  const { camera, controls, gl, invalidate } = useThree();
  const [centerX, centerZ] = useMemo(() => computeSeGrassTriangleCenter(), []);
  const shadowTex = useMemo(() => createSoftShadowTexture(), []);
  const sunGlowTex = useMemo(() => createSunGlowTexture(), []);
  const sunGlowMat = useMemo(() => new SpriteMaterial({
    map: sunGlowTex,
    transparent: true,
    blending: AdditiveBlending,
    depthWrite: false,
    toneMapped: false,
  }), [sunGlowTex]);

  const hoverAction = useMemo(
    () => ({ label: 'Terre, Lune & Soleil', actions: getObjectActionIds('earth-moon-globe') }),
    [],
  );
  const syncSceneTime = useSceneStore(state => Boolean(state.extraStates['earth-sync-scene-time']));
  const liveDate = useMemo(() => new Date(), []);

  // Position locale fixe de l'adresse du studio sur la sphère terrestre
  const addressLocalPos = useMemo(
    () => latLonToEarthLocal(STUDIO_LAT, STUDIO_LNG).multiplyScalar(EARTH_RADIUS + 0.8),
    [],
  );
  const addressLocalQuat = useMemo(() => {
    const normal = latLonToEarthLocal(STUDIO_LAT, STUDIO_LNG).normalize();
    return new Quaternion().setFromUnitVectors(UP_AXIS, normal);
  }, []);

  const [dayMap, nightMap, cloudsMap, specularMap, moonMap] = useTexture([
    '/textures/earth/earth_day.jpg',
    '/textures/earth/earth_night.jpg',
    '/textures/earth/earth_clouds.jpg',
    '/textures/earth/earth_specular.jpg',
    '/textures/moon_full.jpg',
  ], textures => {
    const [day, night, clouds, specular, moon] = textures;
    day.colorSpace = SRGBColorSpace;
    night.colorSpace = SRGBColorSpace;
    moon.colorSpace = SRGBColorSpace;
    clouds.wrapS = RepeatWrapping;
    clouds.wrapT = RepeatWrapping;
    specular.wrapS = RepeatWrapping;
    specular.wrapT = RepeatWrapping;
    day.wrapS = RepeatWrapping;
    night.wrapS = RepeatWrapping;
  });

  const earthUniforms = useMemo(() => ({
    uDayMap: { value: dayMap },
    uNightMap: { value: nightMap },
    uSpecularMap: { value: specularMap },
    uCloudsMap: { value: cloudsMap },
    uSunDir: { value: new Vector3(1, 0, 0) },
    uCloudOffset: { value: 0 },
  }), [dayMap, nightMap, specularMap, cloudsMap]);

  const cloudsUniforms = useMemo(() => ({
    uCloudsMap: { value: cloudsMap },
    uSunDir: { value: new Vector3(1, 0, 0) },
    uCloudOffset: { value: 0 },
  }), [cloudsMap]);

  const atmosphereUniforms = useMemo(() => ({
    uSunDir: { value: new Vector3(1, 0, 0) },
  }), []);

  const moonUniforms = useMemo(() => ({
    uMoonMap: { value: moonMap },
    uSunDir: { value: new Vector3(1, 0, 0) },
  }), [moonMap]);

  const sunUniforms = useMemo(() => ({
    uTime: { value: 0 },
  }), []);

  const earthSpinRef = useRef<import('three').Group>(null!);
  const earthMatRef = useRef<ShaderMaterial>(null!);
  const cloudsMatRef = useRef<ShaderMaterial>(null!);
  const atmoMatRef = useRef<ShaderMaterial>(null!);
  const moonRef = useRef<Mesh>(null!);
  const moonMatRef = useRef<ShaderMaterial>(null!);
  const moonOrbitGroupRef = useRef<import('three').Group>(null!);
  const ascNodeRef = useRef<Mesh>(null!);
  const descNodeRef = useRef<Mesh>(null!);
  const sunGroupRef = useRef<import('three').Group>(null!);
  const sunMatRef = useRef<ShaderMaterial>(null!);
  const addressPinRef = useRef<import('three').Group>(null!);
  const addressPulseRef = useRef<Mesh>(null!);
  const moonShadowRef = useRef<Mesh>(null!);
  const sunShadowRef = useRef<Mesh>(null!);

  const worldCenter = useMemo(() => new Vector3(centerX, EARTH_CENTER_Y, centerZ), [centerX, centerZ]);
  const sunDir = useMemo(() => new Vector3(1, 0, 0), []);
  const moonDir = useMemo(() => new Vector3(-1, 0, 0), []);
  const ascNodeDir = useMemo(() => new Vector3(1, 0, 0), []);
  const moonOrbitQuat = useMemo(() => new Quaternion(), []);
  const spinQuat = useMemo(() => new Quaternion(), []);

  const tourRef = useRef<TourSnapshot | null>(null);
  const lastHudKeyRef = useRef('');
  const tourStartIgnoreRef = useRef(0);
  const scienceDate = useMemo(() => new Date(), []);

  const tmpPos = useMemo(() => new Vector3(), []);
  const tmpTarget = useMemo(() => new Vector3(), []);
  const tmpPinWorld = useMemo(() => new Vector3(), []);
  const tmpPinNormal = useMemo(() => new Vector3(), []);
  const tmpTangent = useMemo(() => new Vector3(), []);
  const tmpSide = useMemo(() => new Vector3(), []);

  const moonTether = useMemo(() => {
    const geom = new BufferGeometry().setFromPoints([new Vector3(0, 0, 0), new Vector3(MOON_ORBIT_RADIUS, 0, 0)]);
    const mat = new LineBasicMaterial({ color: new Color('#9ec5fe'), transparent: true, opacity: 0.35 });
    const line = new ThreeLine(geom, mat);
    line.frustumCulled = false;
    return line;
  }, []);

  const sunRayLine = useMemo(() => {
    const geom = new BufferGeometry().setFromPoints([new Vector3(0, 0, 0), new Vector3(SUN_ORBIT_RADIUS, 0, 0)]);
    const mat = new LineBasicMaterial({ color: new Color('#fde68a'), transparent: true, opacity: 0.45 });
    const line = new ThreeLine(geom, mat);
    line.frustumCulled = false;
    return line;
  }, []);

  const stopTour = useCallback((restoreCamera: boolean) => {
    const tour = tourRef.current;
    if (!tour) return;
    tourRef.current = null;
    lastHudKeyRef.current = '';
    useEarthTourHud.setState({ hud: null, stop: null });
    cameraState.isDemoRunning = tour.prevDemoRunning;

    const orbit = controls as { target?: Vector3; update?: () => void } | null;
    if (restoreCamera) {
      camera.position.copy(tour.startPos);
      if (orbit?.target) orbit.target.copy(tour.startTarget);
    } else if (orbit?.target) {
      orbit.target.copy(worldCenter);
    }
    if (tour.wasPerspective && camera instanceof PerspectiveCamera) {
      camera.fov = tour.startFov;
      camera.near = tour.startNear;
      camera.updateProjectionMatrix();
    }
    orbit?.update?.();
    invalidate();
  }, [camera, controls, invalidate, worldCenter]);

  const startTour = useCallback((mode: TourMode) => {
    const existing = tourRef.current;
    if (existing) {
      if (existing.mode === mode) {
        stopTour(true);
        return;
      }
      stopTour(true);
    }
    const orbit = controls as { target?: Vector3; update?: () => void } | null;
    const isPersp = camera instanceof PerspectiveCamera;
    const startTarget = orbit?.target ? orbit.target.clone() : worldCenter.clone();
    const prevDemoRunning = cameraState.isDemoRunning;
    const baseSource = syncSceneTime ? celestialState().date : new Date();
    const baseNoonMs = Date.UTC(baseSource.getUTCFullYear(), baseSource.getUTCMonth(), baseSource.getUTCDate(), 12, 0, 0);
    const duration = mode === 'science'
      ? SCIENCE_TOUR_DURATION_S
      : mode === 'year'
        ? YEAR_TOUR_DURATION_S
        : TOUR_DURATION_S;
    tourRef.current = {
      mode,
      duration,
      elapsed: 0,
      baseNoonMs,
      solsticeNoonMs: nextJuneSolsticeNoonMs(baseNoonMs),
      startPos: camera.position.clone(),
      startTarget,
      startFov: isPersp ? camera.fov : 45,
      startNear: isPersp ? camera.near : 1,
      prevDemoRunning,
      wasPerspective: isPersp,
    };
    tourStartIgnoreRef.current = performance.now() + 250;
    cameraState.isDemoRunning = true;
    if (isPersp && camera.near > 0.5) {
      camera.near = 0.5;
      camera.updateProjectionMatrix();
    }
    const initialLabel = mode === 'science'
      ? 'Un jour en hiver (24 h)'
      : mode === 'year'
        ? 'Une année en 24 s'
        : tourPhaseLabel(0);
    lastHudKeyRef.current = '';
    useEarthTourHud.setState({
      hud: { mode, label: initialLabel, secondsLeft: duration },
      stop: () => stopTour(true),
    });
    invalidate();
  }, [camera, controls, invalidate, stopTour, syncSceneTime, worldCenter]);

  useEffect(() => {
    const onAction = (e: Event) => {
      const detail = (e as CustomEvent<{ key?: string }>).detail;
      if (detail?.key === 'earth-orbital-tour') startTour('orbital');
      if (detail?.key === 'earth-science-tour') startTour('science');
      if (detail?.key === 'earth-year-tour') startTour('year');
    };
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape' && tourRef.current) stopTour(true);
    };
    const onWheel = () => {
      if (tourRef.current && performance.now() > tourStartIgnoreRef.current) stopTour(false);
    };
    const canvas = gl.domElement;
    document.addEventListener('furniture-toggle', onAction);
    window.addEventListener('keydown', onKeyDown);
    canvas.addEventListener('wheel', onWheel, { passive: true });
    return () => {
      document.removeEventListener('furniture-toggle', onAction);
      window.removeEventListener('keydown', onKeyDown);
      canvas.removeEventListener('wheel', onWheel);
      if (tourRef.current) stopTour(true);
    };
  }, [gl, startTour, stopTour]);

  useEffect(() => () => {
    shadowTex.dispose();
    sunGlowTex.dispose();
    sunGlowMat.dispose();
    moonTether.geometry.dispose();
    (moonTether.material as LineBasicMaterial).dispose();
    sunRayLine.geometry.dispose();
    (sunRayLine.material as LineBasicMaterial).dispose();
  }, [shadowTex, sunGlowTex, sunGlowMat, moonTether, sunRayLine]);

  useFrame(({ clock }, delta) => {
    const tour = tourRef.current;
    if (tour) tour.elapsed += Math.min(delta, 0.1);

    let date: Date;
    let lockNoonLng: number | undefined;

    if (tour?.mode === 'science') {
      const t = tour.elapsed;
      if (t < 7.0) {
        // Acte 1 : 24 h réelles autour du midi solaire d'aujourd'hui
        scienceDate.setTime(tour.baseNoonMs + (t / 7.0) * DAY_MS);
      } else if (t < 15.0) {
        // Acte 2 : balayage saisonnier vers le solstice d'été (pause lisible en fin d'acte)
        const s = smootherstep(Math.min(1, (t - 7.0) / 6.3));
        scienceDate.setTime(tour.baseNoonMs + (tour.solsticeNoonMs - tour.baseNoonMs) * s);
        lockNoonLng = STUDIO_LNG;
      } else if (t < 21.5) {
        // Acte 3 : 1 cycle lunaire complet (29,53 jours) depuis le solstice d'été
        const u = (t - 15.0) / 6.5;
        scienceDate.setTime(tour.solsticeNoonMs + u * SYNODIC_MONTH_DAYS * DAY_MS);
        lockNoonLng = STUDIO_LNG;
      } else {
        scienceDate.setTime(tour.solsticeNoonMs + SYNODIC_MONTH_DAYS * DAY_MS);
        lockNoonLng = STUDIO_LNG;
      }
      date = scienceDate;
    } else if (tour?.mode === 'year') {
      const u = Math.min(1, tour.elapsed / YEAR_TOUR_SWEEP_END_S);
      scienceDate.setTime(tour.baseNoonMs + u * YEAR_DAYS * DAY_MS);
      lockNoonLng = STUDIO_LNG;
      date = scienceDate;
    } else if (syncSceneTime) {
      date = celestialState().date;
    } else {
      liveDate.setTime(Date.now());
      date = liveDate;
    }

    computeEclipticState(date, sunDir, moonDir, spinQuat, ascNodeDir, moonOrbitQuat, lockNoonLng);

    // Inclinaison en direct du plan orbital lunaire (5,13°) et des deux nœuds d'intersection
    moonOrbitGroupRef.current.quaternion.copy(moonOrbitQuat);
    ascNodeRef.current.position.copy(ascNodeDir).multiplyScalar(MOON_ORBIT_RADIUS);
    descNodeRef.current.position.copy(ascNodeDir).multiplyScalar(-MOON_ORBIT_RADIUS);

    const cloudOffset = (clock.elapsedTime * 0.002) % 1;
    earthSpinRef.current.quaternion.copy(spinQuat);

    earthMatRef.current.uniforms.uSunDir.value.copy(sunDir);
    earthMatRef.current.uniforms.uCloudOffset.value = cloudOffset;
    cloudsMatRef.current.uniforms.uSunDir.value.copy(sunDir);
    cloudsMatRef.current.uniforms.uCloudOffset.value = cloudOffset;
    atmoMatRef.current.uniforms.uSunDir.value.copy(sunDir);
    moonMatRef.current.uniforms.uSunDir.value.copy(sunDir);
    sunMatRef.current.uniforms.uTime.value = clock.elapsedTime;

    // Position réelle du Soleil miniature sur le plan écliptique horizontal
    sunGroupRef.current.position.copy(sunDir).multiplyScalar(SUN_ORBIT_RADIUS);
    const sunRayAttr = sunRayLine.geometry.attributes.position as import('three').BufferAttribute;
    sunRayAttr.setXYZ(0, sunDir.x * (EARTH_RADIUS + 6), sunDir.y * (EARTH_RADIUS + 6), sunDir.z * (EARTH_RADIUS + 6));
    sunRayAttr.setXYZ(1, sunDir.x * (SUN_ORBIT_RADIUS - SUN_RADIUS - 2), sunDir.y * (SUN_ORBIT_RADIUS - SUN_RADIUS - 2), sunDir.z * (SUN_ORBIT_RADIUS - SUN_RADIUS - 2));
    sunRayAttr.needsUpdate = true;

    // Position réelle de la Lune (inclinaison orbitale ≈ 5,1°) éclairée par le Soleil miniature
    moonRef.current.position.copy(moonDir).multiplyScalar(MOON_ORBIT_RADIUS);
    moonRef.current.lookAt(worldCenter);
    const moonAttr = moonTether.geometry.attributes.position as import('three').BufferAttribute;
    moonAttr.setXYZ(0, moonDir.x * (EARTH_RADIUS + 4), moonDir.y * (EARTH_RADIUS + 4), moonDir.z * (EARTH_RADIUS + 4));
    moonAttr.setXYZ(1, moonDir.x * (MOON_ORBIT_RADIUS - MOON_RADIUS - 1), moonDir.y * (MOON_ORBIT_RADIUS - MOON_RADIUS - 1), moonDir.z * (MOON_ORBIT_RADIUS - MOON_RADIUS - 1));
    moonAttr.needsUpdate = true;

    // Ombres douces au sol (Lune & Soleil)
    moonShadowRef.current.position.x = moonRef.current.position.x;
    moonShadowRef.current.position.z = moonRef.current.position.z;
    sunShadowRef.current.position.x = sunGroupRef.current.position.x;
    sunShadowRef.current.position.z = sunGroupRef.current.position.z;

    // Pulsation du repère de l'adresse sur la sphère terrestre en rotation
    if (addressPulseRef.current) {
      const inAddressZoom = tour && (
        (tour.mode === 'orbital' && tour.elapsed >= 4.0 && tour.elapsed <= 11.5)
        || (tour.mode === 'science' && tour.elapsed <= 15.0)
      );
      const base = inAddressZoom ? 1.35 : 1.0;
      const amp = inAddressZoom ? 0.65 : 0.35;
      const speed = inAddressZoom ? 4.8 : 2.4;
      addressPulseRef.current.scale.setScalar(base + amp * Math.sin(clock.elapsedTime * speed));
    }

    if (!tour) return;

    const t = tour.elapsed;
    if (t >= tour.duration) {
      stopTour(true);
      return;
    }

    const secondsLeft = Math.max(1, Math.ceil(tour.duration - t));
    let desiredFov = tour.startFov;

    if (tour.mode === 'science') {
      // Repère latéral perpendiculaire à l'axe Soleil–Terre (montre l'inclinaison 23,44°)
      tmpSide.crossVectors(UP_AXIS, sunDir).normalize();

      const pPoleX = worldCenter.x + NORTH_POLE_DIR.x * 190 - sunDir.x * 26;
      const pPoleY = worldCenter.y + NORTH_POLE_DIR.y * 190;
      const pPoleZ = worldCenter.z + NORTH_POLE_DIR.z * 190 - sunDir.z * 26;

      const pSeasonX = worldCenter.x + tmpSide.x * 215 + sunDir.x * 48;
      const pSeasonY = worldCenter.y + 42;
      const pSeasonZ = worldCenter.z + tmpSide.z * 215 + sunDir.z * 48;

      const wideR = 340;
      const wideY = worldCenter.y + 135;

      let label: string;
      let badge: string;
      let detail: string;
      let caption: string;

      if (t < 7.0) {
        const e = smootherstep(Math.min(1, t / 2.2));
        tmpPos.set(
          tour.startPos.x + (pPoleX - tour.startPos.x) * e,
          tour.startPos.y + (pPoleY - tour.startPos.y) * e,
          tour.startPos.z + (pPoleZ - tour.startPos.z) * e,
        );
        tmpTarget.set(
          tour.startTarget.x + (worldCenter.x - tour.startTarget.x) * e,
          tour.startTarget.y + (worldCenter.y - tour.startTarget.y) * e,
          tour.startTarget.z + (worldCenter.z - tour.startTarget.z) * e,
        );
        desiredFov = tour.startFov + (42 - tour.startFov) * e;
        label = '1/3 · Une journée (24 h)';
        badge = `${PARIS_TIME_FMT.format(date)} Paris`;
        detail = `Jour : ${formatDayLengthParis(date)}`;
        caption = 'Le pôle Nord penche loin du Soleil : nuit polaire et journée courte à Paris.';
      } else if (t < 15.0) {
        const e = smootherstep(Math.min(1, (t - 7.0) / 2.4));
        tmpPos.set(
          pPoleX + (pSeasonX - pPoleX) * e,
          pPoleY + (pSeasonY - pPoleY) * e,
          pPoleZ + (pSeasonZ - pPoleZ) * e,
        );
        tmpTarget.copy(worldCenter);
        desiredFov = 42 + (46 - 42) * e;
        const m = date.getUTCMonth();
        const seasonTag = m === 2 ? 'Équinoxe de printemps' : m === 5 ? 'Solstice d’été' : m === 11 ? 'Hiver' : 'Montée vers l’été';
        label = `2/3 · ${seasonTag}`;
        badge = PARIS_DATE_FMT.format(date);
        detail = `Jour : ${formatDayLengthParis(date)}`;
        caption = 'Même inclinaison (23,44°) : en juin le pôle Nord pointe vers le Soleil → soleil de minuit !';
      } else if (t < 21.5) {
        const u = (t - 15.0) / 6.5;
        const e = smootherstep(Math.min(1, u / 0.35));
        const baseAz = Math.atan2(pSeasonX - worldCenter.x, pSeasonZ - worldCenter.z);
        const az = baseAz + u * 0.65;
        const startR = Math.hypot(pSeasonX - worldCenter.x, pSeasonZ - worldCenter.z);
        const r = startR + (wideR - startR) * e;
        tmpPos.set(
          worldCenter.x + Math.sin(az) * r,
          pSeasonY + (wideY - pSeasonY) * e,
          worldCenter.z + Math.cos(az) * r,
        );
        tmpTarget.copy(worldCenter);
        desiredFov = 46 + (50 - 46) * e;
        const illum = getMoonIllumination(date);
        const dayCount = Math.min(30, Math.round(u * SYNODIC_MONTH_DAYS));
        label = '3/3 · Cycle lunaire (29,5 j)';
        badge = `${moonPhaseName(illum.phase)} · ${Math.round(illum.fraction * 100)} %`;
        detail = `Jour +${dayCount}`;
        caption = 'La Lune garde sa même face vers la Terre : sa phase suit l’angle Soleil–Terre–Lune.';
      } else {
        const e = smootherstep((t - 21.5) / (SCIENCE_TOUR_DURATION_S - 21.5));
        const baseAz = Math.atan2(pSeasonX - worldCenter.x, pSeasonZ - worldCenter.z) + 0.65;
        const endX = worldCenter.x + Math.sin(baseAz) * wideR;
        const endZ = worldCenter.z + Math.cos(baseAz) * wideR;
        tmpPos.set(
          endX + (tour.startPos.x - endX) * e,
          wideY + (tour.startPos.y - wideY) * e,
          endZ + (tour.startPos.z - endZ) * e,
        );
        tmpTarget.set(
          worldCenter.x + (tour.startTarget.x - worldCenter.x) * e,
          worldCenter.y + (tour.startTarget.y - worldCenter.y) * e,
          worldCenter.z + (tour.startTarget.z - worldCenter.z) * e,
        );
        desiredFov = 50 + (tour.startFov - 50) * e;
        label = 'Retour au temps réel';
        badge = `${secondsLeft}s`;
        detail = '';
        caption = '';
      }

      const hudKey = `${label}|${badge}|${detail}|${secondsLeft}`;
      if (hudKey !== lastHudKeyRef.current) {
        lastHudKeyRef.current = hudKey;
        useEarthTourHud.setState({ hud: { mode: 'science', label, secondsLeft, badge, detail, caption } });
      }
    } else if (tour.mode === 'year') {
      const u = Math.min(1, t / YEAR_TOUR_SWEEP_END_S);
      const wideR = 345;
      const wideY = worldCenter.y + 165;
      const startAz = Math.atan2(tour.startPos.x - worldCenter.x, tour.startPos.z - worldCenter.z);
      const az = startAz + u * 0.65;

      if (t < YEAR_TOUR_SWEEP_END_S) {
        const enter = smootherstep(Math.min(1, t / 2.4));
        const orbitX = worldCenter.x + Math.sin(az) * wideR;
        const orbitZ = worldCenter.z + Math.cos(az) * wideR;
        tmpPos.set(
          tour.startPos.x + (orbitX - tour.startPos.x) * enter,
          tour.startPos.y + (wideY - tour.startPos.y) * enter,
          tour.startPos.z + (orbitZ - tour.startPos.z) * enter,
        );
        tmpTarget.set(
          tour.startTarget.x + (worldCenter.x - tour.startTarget.x) * enter,
          tour.startTarget.y + (worldCenter.y - tour.startTarget.y) * enter,
          tour.startTarget.z + (worldCenter.z - tour.startTarget.z) * enter,
        );
        desiredFov = tour.startFov + (50 - tour.startFov) * enter;
      } else {
        const ret = smootherstep((t - YEAR_TOUR_SWEEP_END_S) / (YEAR_TOUR_DURATION_S - YEAR_TOUR_SWEEP_END_S));
        const endX = worldCenter.x + Math.sin(startAz + 0.65) * wideR;
        const endZ = worldCenter.z + Math.cos(startAz + 0.65) * wideR;
        tmpPos.set(
          endX + (tour.startPos.x - endX) * ret,
          wideY + (tour.startPos.y - wideY) * ret,
          endZ + (tour.startPos.z - endZ) * ret,
        );
        tmpTarget.set(
          worldCenter.x + (tour.startTarget.x - worldCenter.x) * ret,
          worldCenter.y + (tour.startTarget.y - worldCenter.y) * ret,
          worldCenter.z + (tour.startTarget.z - worldCenter.z) * ret,
        );
        desiredFov = 50 + (tour.startFov - 50) * ret;
      }

      const season = seasonFromSunDir(sunDir);
      const illum = getMoonIllumination(date);
      const lunation = Math.min(13, Math.floor((u * YEAR_DAYS) / SYNODIC_MONTH_DAYS) + 1);
      const label = t < YEAR_TOUR_SWEEP_END_S ? `${season.label} · ${PARIS_MONTH_FMT.format(date)}` : 'Retour au temps réel';
      const badge = `${moonPhaseName(illum.phase)} · ${Math.round(illum.fraction * 100)} %`;
      const detail = `Lune ${lunation}/13 · Jour ${formatDayLengthParis(date)}`;
      const caption = t < YEAR_TOUR_SWEEP_END_S ? season.caption : '';

      const hudKey = `${label}|${badge}|${detail}|${secondsLeft}`;
      if (hudKey !== lastHudKeyRef.current) {
        lastHudKeyRef.current = hudKey;
        useEarthTourHud.setState({ hud: { mode: 'year', label, secondsLeft, badge, detail, caption } });
      }
    } else {
      const label = tourPhaseLabel(t);
      const hudKey = `${label}|${secondsLeft}`;
      if (hudKey !== lastHudKeyRef.current) {
        lastHudKeyRef.current = hudKey;
        useEarthTourHud.setState({ hud: { mode: 'orbital', label, secondsLeft } });
      }

      // Position monde courante du repère d'adresse (suit la rotation réelle de la Terre)
      addressPinRef.current.updateWorldMatrix(true, false);
      addressPinRef.current.getWorldPosition(tmpPinWorld);
      tmpPinNormal.copy(tmpPinWorld).sub(worldCenter).normalize();
      tmpTangent.crossVectors(UP_AXIS, tmpPinNormal);
      if (tmpTangent.lengthSq() < 0.01) tmpTangent.set(1, 0, 0);
      tmpTangent.normalize();

      // Repère latéral perpendiculaire à l'axe Soleil → Terre pour un grand plan large lisible
      tmpSide.crossVectors(UP_AXIS, sunDir).normalize();

      const pApproachX = worldCenter.x + tmpPinNormal.x * 135 + tmpTangent.x * 70 + sunDir.x * 20;
      const pApproachY = Math.max(60, worldCenter.y + tmpPinNormal.y * 135 + 45);
      const pApproachZ = worldCenter.z + tmpPinNormal.z * 135 + tmpTangent.z * 70 + sunDir.z * 20;

      const pCloseX = worldCenter.x + tmpPinNormal.x * 68 + tmpTangent.x * 20;
      const pCloseY = Math.max(40, worldCenter.y + tmpPinNormal.y * 68 + 12);
      const pCloseZ = worldCenter.z + tmpPinNormal.z * 68 + tmpTangent.z * 20;

      const midAz = Math.atan2(tmpSide.x, tmpSide.z);
      const climbR = 175;
      const wideR = 340;
      const wideY = worldCenter.y + 125;

      if (t < 4.0) {
        // Acte 1 : approche fluide vers l'hémisphère contenant ton adresse
        const e = smootherstep(t / 4.0);
        tmpPos.set(
          tour.startPos.x + (pApproachX - tour.startPos.x) * e,
          tour.startPos.y + (pApproachY - tour.startPos.y) * e,
          tour.startPos.z + (pApproachZ - tour.startPos.z) * e,
        );
        tmpTarget.set(
          tour.startTarget.x + (worldCenter.x - tour.startTarget.x) * e,
          tour.startTarget.y + (worldCenter.y - tour.startTarget.y) * e,
          tour.startTarget.z + (worldCenter.z - tour.startTarget.z) * e,
        );
        desiredFov = tour.startFov + (44 - tour.startFov) * e;
      } else if (t < 10.0) {
        // Acte 2 : plongée sur ton adresse exacte + léger panoramique autour de la France
        const u = (t - 4.0) / 6.0;
        const dive = smootherstep(Math.min(1, u / 0.62));
        const pan = Math.sin(u * Math.PI) * 14;
        tmpPos.set(
          pApproachX + (pCloseX - pApproachX) * dive + tmpTangent.x * pan,
          pApproachY + (pCloseY - pApproachY) * dive,
          pApproachZ + (pCloseZ - pApproachZ) * dive + tmpTangent.z * pan,
        );
        tmpTarget.set(
          worldCenter.x + (tmpPinWorld.x - worldCenter.x) * dive,
          worldCenter.y + (tmpPinWorld.y - worldCenter.y) * dive,
          worldCenter.z + (tmpPinWorld.z - worldCenter.z) * dive,
        );
        desiredFov = 44 + (34 - 44) * dive;
      } else if (t < 15.0) {
        // Acte 3 : décollage orbital en révélant le Soleil miniature et l'axe incliné
        const u = (t - 10.0) / 5.0;
        const e = smootherstep(u);
        const startAz = Math.atan2(pCloseX - worldCenter.x, pCloseZ - worldCenter.z);
        let deltaAz = midAz - startAz;
        while (deltaAz > Math.PI) deltaAz -= Math.PI * 2;
        while (deltaAz < -Math.PI) deltaAz += Math.PI * 2;
        const az = startAz + deltaAz * e;
        const startR = Math.hypot(pCloseX - worldCenter.x, pCloseZ - worldCenter.z);
        const r = startR + (climbR - startR) * e;
        tmpPos.set(
          worldCenter.x + Math.sin(az) * r,
          pCloseY + (worldCenter.y + 85 - pCloseY) * e,
          worldCenter.z + Math.cos(az) * r,
        );
        tmpTarget.set(
          tmpPinWorld.x + (worldCenter.x - tmpPinWorld.x) * e,
          tmpPinWorld.y + (worldCenter.y - tmpPinWorld.y) * e,
          tmpPinWorld.z + (worldCenter.z - tmpPinWorld.z) * e,
        );
        desiredFov = 34 + (46 - 34) * e;
      } else if (t < 19.5) {
        // Acte 4 : grand dézoom orbital sur le plan écliptique (Soleil + Terre + Lune)
        const u = (t - 15.0) / 4.5;
        const e = smootherstep(u);
        const az = midAz + e * 0.95;
        const r = climbR + (wideR - climbR) * e;
        tmpPos.set(
          worldCenter.x + Math.sin(az) * r,
          worldCenter.y + 85 + (wideY - (worldCenter.y + 85)) * e,
          worldCenter.z + Math.cos(az) * r,
        );
        tmpTarget.copy(worldCenter);
        desiredFov = 46 + (50 - 46) * e;
      } else {
        // Acte 5 : retour fluide vers la caméra de départ
        const e = smootherstep((t - 19.5) / (TOUR_DURATION_S - 19.5));
        const endAz = midAz + 0.95;
        const endX = worldCenter.x + Math.sin(endAz) * wideR;
        const endZ = worldCenter.z + Math.cos(endAz) * wideR;
        tmpPos.set(
          endX + (tour.startPos.x - endX) * e,
          wideY + (tour.startPos.y - wideY) * e,
          endZ + (tour.startPos.z - endZ) * e,
        );
        tmpTarget.set(
          worldCenter.x + (tour.startTarget.x - worldCenter.x) * e,
          worldCenter.y + (tour.startTarget.y - worldCenter.y) * e,
          worldCenter.z + (tour.startTarget.z - worldCenter.z) * e,
        );
        desiredFov = 50 + (tour.startFov - 50) * e;
      }
    }

    camera.position.copy(tmpPos);
    camera.lookAt(tmpTarget);
    const orbit = controls as { target?: Vector3 } | null;
    if (orbit?.target) orbit.target.copy(tmpTarget);
    if (tour.wasPerspective && camera instanceof PerspectiveCamera && Math.abs(camera.fov - desiredFov) > 0.05) {
      camera.fov = desiredFov;
      camera.updateProjectionMatrix();
    }
    invalidate();
  });

  return (
      <group
        name="earth-moon-globe"
        position={[centerX, 0, centerZ]}
        userData={{ sceneItemRoot: true, skipMerge: true, itemName: 'Terre, Lune & Soleil (écliptique)', hoverAction }}
      >
        {/* Ombres douces au sol (Terre, Lune, Soleil) */}
        <mesh position={[0, 0.5, 0]} rotation={[-Math.PI / 2, 0, 0]}>
          <planeGeometry args={[EARTH_RADIUS * 2.7, EARTH_RADIUS * 2.7]} />
          <meshBasicMaterial map={shadowTex} transparent depthWrite={false} opacity={0.8} />
        </mesh>
        <mesh ref={moonShadowRef} position={[MOON_ORBIT_RADIUS, 0.6, 0]} rotation={[-Math.PI / 2, 0, 0]}>
          <planeGeometry args={[MOON_RADIUS * 3.0, MOON_RADIUS * 3.0]} />
          <meshBasicMaterial map={shadowTex} transparent depthWrite={false} opacity={0.5} />
        </mesh>
        <mesh ref={sunShadowRef} position={[SUN_ORBIT_RADIUS, 0.6, 0]} rotation={[-Math.PI / 2, 0, 0]}>
          <planeGeometry args={[SUN_RADIUS * 3.0, SUN_RADIUS * 3.0]} />
          <meshBasicMaterial map={shadowTex} transparent depthWrite={false} opacity={0.35} />
        </mesh>

        {/* Plan écliptique (plan horizontal du Soleil) en lévitation à Y = 140 cm */}
        <group position={[0, EARTH_CENTER_Y, 0]}>
          {/* Anneau de l'orbite lunaire incliné à 5,13° (suit la précession nodale réelle) */}
          <group ref={moonOrbitGroupRef}>
            <mesh rotation={[-Math.PI / 2, 0, 0]}>
              <ringGeometry args={[MOON_ORBIT_RADIUS - 0.55, MOON_ORBIT_RADIUS + 0.55, 96]} />
              <meshBasicMaterial color="#93c5fd" transparent opacity={0.44} side={DoubleSide} depthWrite={false} />
            </mesh>
          </group>

          {/* Les 2 nœuds lunaires (croisement avec le plan de l'écliptique) */}
          <mesh ref={ascNodeRef} position={[MOON_ORBIT_RADIUS, 0, 0]}>
            <sphereGeometry args={[1.5, 12, 10]} />
            <meshBasicMaterial color="#38bdf8" toneMapped={false} />
          </mesh>
          <mesh ref={descNodeRef} position={[-MOON_ORBIT_RADIUS, 0, 0]}>
            <sphereGeometry args={[1.5, 12, 10]} />
            <meshBasicMaterial color="#38bdf8" transparent opacity={0.75} toneMapped={false} />
          </mesh>

          {/* Anneau écliptique doré (trajectoire apparente du Soleil) */}
          <mesh rotation={[-Math.PI / 2, 0, 0]}>
            <ringGeometry args={[SUN_ORBIT_RADIUS - 0.7, SUN_ORBIT_RADIUS + 0.7, 128]} />
            <meshBasicMaterial color="#fcd34d" transparent opacity={0.42} side={DoubleSide} depthWrite={false} />
          </mesh>

          {/* Terre avec son inclinaison axiale réelle de 23,44° */}
          <group quaternion={Q_TILT}>
            {/* Tige discrète d'axe Nord–Sud façon globe de planétarium */}
            <mesh>
              <cylinderGeometry args={[0.45, 0.45, EARTH_RADIUS * 2.48, 12]} />
              <meshBasicMaterial color="#e2e8f0" transparent opacity={0.45} depthWrite={false} />
            </mesh>
            {/* Petit repère Nord (pôle Nord en haut) */}
            <mesh position={[0, EARTH_RADIUS * 1.24, 0]}>
              <coneGeometry args={[1.6, 4.0, 12]} />
              <meshBasicMaterial color="#f87171" transparent opacity={0.85} />
            </mesh>

            {/* Sphère terrestre tournant selon l'heure sidérale (GMST) */}
            <group ref={earthSpinRef}>
              <mesh>
                <sphereGeometry args={[EARTH_RADIUS, 64, 48]} />
                <shaderMaterial
                  ref={earthMatRef}
                  uniforms={earthUniforms}
                  vertexShader={EARTH_VERTEX_SHADER}
                  fragmentShader={EARTH_FRAGMENT_SHADER}
                />
              </mesh>

              <mesh>
                <sphereGeometry args={[CLOUD_RADIUS, 64, 48]} />
                <shaderMaterial
                  ref={cloudsMatRef}
                  uniforms={cloudsUniforms}
                  vertexShader={EARTH_VERTEX_SHADER}
                  fragmentShader={CLOUDS_FRAGMENT_SHADER}
                  transparent
                  depthWrite={false}
                />
              </mesh>

              <mesh>
                <sphereGeometry args={[ATMOSPHERE_RADIUS, 48, 36]} />
                <shaderMaterial
                  ref={atmoMatRef}
                  uniforms={atmosphereUniforms}
                  vertexShader={EARTH_VERTEX_SHADER}
                  fragmentShader={ATMOSPHERE_FRAGMENT_SHADER}
                  side={BackSide}
                  blending={AdditiveBlending}
                  transparent
                  depthWrite={false}
                />
              </mesh>

              {/* Repère de ton adresse (.env) tournant avec la Terre */}
              <group ref={addressPinRef} position={addressLocalPos} quaternion={addressLocalQuat}>
                <mesh>
                  <sphereGeometry args={[1.6, 16, 12]} />
                  <meshBasicMaterial color="#fde047" toneMapped={false} />
                </mesh>
                <mesh ref={addressPulseRef} rotation={[-Math.PI / 2, 0, 0]}>
                  <ringGeometry args={[2.3, 3.2, 32]} />
                  <meshBasicMaterial color="#fde047" transparent opacity={0.75} side={DoubleSide} depthWrite={false} toneMapped={false} />
                </mesh>
              </group>
            </group>
          </group>

          {/* Liaisons discrètes Terre → Lune et Terre → Soleil */}
          <primitive object={moonTether} />
          <primitive object={sunRayLine} />

          {/* Lune à sa position et phase écliptiques réelles */}
          <mesh ref={moonRef} position={[MOON_ORBIT_RADIUS, 0, 0]}>
            <sphereGeometry args={[MOON_RADIUS, 40, 28]} />
            <shaderMaterial
              ref={moonMatRef}
              uniforms={moonUniforms}
              vertexShader={MOON_VERTEX_SHADER}
              fragmentShader={MOON_FRAGMENT_SHADER}
            />
          </mesh>

          {/* Soleil miniature autonome sur l'anneau écliptique */}
          <group ref={sunGroupRef} position={[SUN_ORBIT_RADIUS, 0, 0]}>
            <mesh>
              <sphereGeometry args={[SUN_RADIUS, 32, 24]} />
              <shaderMaterial
                ref={sunMatRef}
                uniforms={sunUniforms}
                vertexShader={SUN_VERTEX_SHADER}
                fragmentShader={SUN_FRAGMENT_SHADER}
                toneMapped={false}
              />
            </mesh>
            <sprite material={sunGlowMat} scale={[SUN_RADIUS * 5.2, SUN_RADIUS * 5.2, 1]} />
          </group>
        </group>
      </group>
  );
}
