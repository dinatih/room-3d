import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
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
  Matrix4,
  Mesh,
  PerspectiveCamera,
  Quaternion,
  RepeatWrapping,
  ShaderMaterial,
  SRGBColorSpace,
  Vector3,
  Line as ThreeLine,
} from 'three';
import { EXTERIOR_CORRIDOR, EXTERIOR_GROUND } from '../environmentData';
import { DiagWall } from '../wallData';
import { STUDIO_LAT, STUDIO_LNG, STUDIO_ORIENTATION, celestialState } from '../astronomy';
import { cameraState } from '../cameraState';
import { getObjectActionIds } from '../objectActions';

const EARTH_RADIUS = 50; // 100 cm de diamètre
const CLOUD_RADIUS = EARTH_RADIUS * 1.014;
const ATMOSPHERE_RADIUS = EARTH_RADIUS * 1.065;
const EARTH_CENTER_Y = 140; // en lévitation au-dessus de l'herbe (Y = 0)
const MOON_RADIUS = EARTH_RADIUS * 0.2727; // rapport réel Terre/Lune ≈ 13,6 cm
const MOON_ORBIT_RADIUS = 110; // tient entièrement dans le cercle inscrit (~194 cm) du triangle
const TOUR_DURATION_S = 22;

function smootherstep(x: number): number {
  const t = Math.min(1, Math.max(0, x));
  return t * t * t * (t * (t * 6 - 15) + 10);
}

interface TourSnapshot {
  elapsed: number;
  startPos: Vector3;
  startTarget: Vector3;
  startFov: number;
  startNear: number;
  prevDemoRunning: boolean;
  wasPerspective: boolean;
}

const TOUR_PHASES: readonly { end: number; label: string }[] = [
  { end: 4.0, label: 'Approche de la Terre' },
  { end: 10.0, label: 'Zoom sur ton adresse' },
  { end: 15.0, label: 'Survol & décollage orbital' },
  { end: 19.5, label: 'Dézoom orbital Terre–Lune' },
  { end: TOUR_DURATION_S, label: 'Retour à la scène' },
];

function tourPhaseLabel(elapsed: number): string {
  return TOUR_PHASES.find(p => elapsed <= p.end)?.label ?? TOUR_PHASES[TOUR_PHASES.length - 1].label;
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

/**
 * Quaternion orientant la sphère terrestre (repère UV THREE.SphereGeometry :
 * Greenwich à +X, Pôle Nord à +Y, 90°E à -Z) de sorte que Paris (STUDIO_LAT, STUDIO_LNG)
 * soit au zénith local (+Y) et que Est/Nord coïncident avec l'orientation du studio (astronomy.ts).
 */
function buildEarthOrientationQuaternion(): Quaternion {
  const lat = (STUDIO_LAT * Math.PI) / 180;
  const lon = (STUDIO_LNG * Math.PI) / 180;

  const upParis = new Vector3(
    Math.cos(lat) * Math.cos(lon),
    Math.sin(lat),
    -Math.cos(lat) * Math.sin(lon),
  );
  const eastParis = new Vector3(-Math.sin(lon), 0, -Math.cos(lon));
  const northParis = new Vector3(
    -Math.sin(lat) * Math.cos(lon),
    Math.cos(lat),
    Math.sin(lat) * Math.sin(lon),
  );

  const studioEast = new Vector3(Math.sin(STUDIO_ORIENTATION), 0, Math.cos(STUDIO_ORIENTATION));
  const studioUp = new Vector3(0, 1, 0);
  const studioNorth = new Vector3(Math.cos(STUDIO_ORIENTATION), 0, -Math.sin(STUDIO_ORIENTATION));

  const fromEarth = new Matrix4().makeBasis(eastParis, upParis, northParis);
  const toStudio = new Matrix4().makeBasis(studioEast, studioUp, studioNorth);
  const rotation = new Matrix4().multiplyMatrices(toStudio, fromEarth.transpose());
  return new Quaternion().setFromRotationMatrix(rotation);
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
  const tex = new CanvasTexture(canvas);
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

    // Éclairage solaire diurne + léger éclairement ambiant bleuté pour la lisibilité
    vec3 litDay = dayColor * (0.045 + 1.18 * directSun);

    // Ombre subtile portée par les nuages sur la surface
    litDay *= mix(1.0, 0.72, cloud * 0.65 * dayFactor);

    // Reflet spéculaire du soleil sur les océans en temps réel
    vec3 H = normalize(L + V);
    float ndh = max(dot(N, H), 0.0);
    float specCore = pow(ndh, 128.0) * 1.2;
    float specBroad = pow(ndh, 24.0) * 0.24;
    float oceanVis = waterMask * (1.0 - cloud * 0.85) * smoothstep(-0.02, 0.14, ndl);
    vec3 sunGlint = vec3(1.0, 0.94, 0.82) * (specCore + specBroad) * oceanVis;

    // Fine bande chaude crépusculaire sur le terminateur
    float twilight = exp(-pow((ndl + 0.01) * 18.0, 2.0));
    vec3 twilightTint = vec3(1.0, 0.48, 0.18) * twilight * 0.12 * (0.4 + 0.6 * dayFactor);

    // Lumières nocturnes des villes (masquées sous les nuages denses)
    float nightFactor = 1.0 - smoothstep(-0.18, 0.10, ndl);
    vec3 cityLights = nightColor * vec3(1.25, 0.95, 0.62) * 1.85 * nightFactor * (1.0 - cloud * 0.55);

    // Légère lueur de Fresnel atmosphérique côté jour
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
    float twilight = exp(-pow((ndl + 0.02) * 16.0, 2.0));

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
    float twilight = exp(-pow((dot(N, L) + 0.04) * 5.0, 2.0));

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

export function EarthMoonGlobe() {
  const { camera, controls, gl, invalidate } = useThree();
  const [centerX, centerZ] = useMemo(() => computeSeGrassTriangleCenter(), []);
  const earthQuat = useMemo(() => buildEarthOrientationQuaternion(), []);
  const shadowTex = useMemo(() => createSoftShadowTexture(), []);
  const hoverAction = useMemo(
    () => ({ label: 'Terre & Lune', actions: getObjectActionIds('earth-moon-globe') }),
    [],
  );
  const tourRef = useRef<TourSnapshot | null>(null);
  const tourPhaseRef = useRef<string | null>(null);
  const [tourHud, setTourHud] = useState<{ label: string; secondsLeft: number } | null>(null);
  const lastHudSecondRef = useRef<number>(-1);
  const tmpPos = useMemo(() => new Vector3(), []);
  const tmpTarget = useMemo(() => new Vector3(), []);
  const tmpSide = useMemo(() => new Vector3(), []);
  const tmpUp = useMemo(() => new Vector3(0, 1, 0), []);
  const tmpMoonWorld = useMemo(() => new Vector3(), []);
  const tourStartIgnoreRef = useRef(0);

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
    uSunDir: { value: new Vector3(0, 1, 0) },
    uCloudOffset: { value: 0 },
  }), [dayMap, nightMap, specularMap, cloudsMap]);

  const cloudsUniforms = useMemo(() => ({
    uCloudsMap: { value: cloudsMap },
    uSunDir: { value: new Vector3(0, 1, 0) },
    uCloudOffset: { value: 0 },
  }), [cloudsMap]);

  const atmosphereUniforms = useMemo(() => ({
    uSunDir: { value: new Vector3(0, 1, 0) },
  }), []);

  const moonUniforms = useMemo(() => ({
    uMoonMap: { value: moonMap },
    uSunDir: { value: new Vector3(0, 1, 0) },
  }), [moonMap]);

  const earthMatRef = useRef<ShaderMaterial>(null!);
  const cloudsMatRef = useRef<ShaderMaterial>(null!);
  const atmoMatRef = useRef<ShaderMaterial>(null!);
  const moonRef = useRef<Mesh>(null!);
  const moonMatRef = useRef<ShaderMaterial>(null!);
  const parisPulseRef = useRef<Mesh>(null!);
  const moonShadowRef = useRef<Mesh>(null!);
  const worldCenter = useMemo(() => new Vector3(centerX, EARTH_CENTER_Y, centerZ), [centerX, centerZ]);

  const tether = useMemo(() => {
    const geom = new BufferGeometry().setFromPoints([new Vector3(0, 0, 0), new Vector3(0, MOON_ORBIT_RADIUS, 0)]);
    const mat = new LineBasicMaterial({ color: new Color('#9ec5fe'), transparent: true, opacity: 0.35 });
    const line = new ThreeLine(geom, mat);
    line.frustumCulled = false;
    return line;
  }, []);

  // Repère d'horizon local aligné sur les points cardinaux du studio
  const horizonRotY = STUDIO_ORIENTATION - Math.PI / 2;
  const northVec = useMemo(() => new Vector3(Math.cos(STUDIO_ORIENTATION), 0, -Math.sin(STUDIO_ORIENTATION)), []);
  const eastVec = useMemo(() => new Vector3(Math.sin(STUDIO_ORIENTATION), 0, Math.cos(STUDIO_ORIENTATION)), []);
  const southVec = useMemo(() => northVec.clone().negate(), [northVec]);
  const cardinalTicks = useMemo(() => [
    { dir: northVec, color: '#f87171', len: 8, width: 2.2, opacity: 0.85 },
    { dir: southVec, color: '#bfdbfe', len: 6, width: 1.5, opacity: 0.55 },
    { dir: eastVec, color: '#bfdbfe', len: 6, width: 1.5, opacity: 0.55 },
    { dir: eastVec.clone().negate(), color: '#bfdbfe', len: 6, width: 1.5, opacity: 0.55 },
  ], [northVec, southVec, eastVec]);

  const stopTour = useCallback((restoreCamera: boolean) => {
    const tour = tourRef.current;
    if (!tour) return;
    tourRef.current = null;
    tourPhaseRef.current = null;
    lastHudSecondRef.current = -1;
    setTourHud(null);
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

  const startTour = useCallback(() => {
    if (tourRef.current) {
      stopTour(true);
      return;
    }
    const orbit = controls as { target?: Vector3; update?: () => void } | null;
    const isPersp = camera instanceof PerspectiveCamera;
    const startTarget = orbit?.target ? orbit.target.clone() : worldCenter.clone();
    const prevDemoRunning = cameraState.isDemoRunning;
    tourRef.current = {
      elapsed: 0,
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
    const label = tourPhaseLabel(0);
    tourPhaseRef.current = label;
    lastHudSecondRef.current = TOUR_DURATION_S;
    setTourHud({ label, secondsLeft: TOUR_DURATION_S });
    invalidate();
  }, [camera, controls, invalidate, stopTour, worldCenter]);

  useEffect(() => {
    const onAction = (e: Event) => {
      const detail = (e as CustomEvent<{ key?: string }>).detail;
      if (detail?.key === 'earth-orbital-tour') startTour();
    };
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape' && tourRef.current) stopTour(true);
    };
    const onPointerOrWheel = () => {
      if (tourRef.current && performance.now() > tourStartIgnoreRef.current) {
        stopTour(false);
      }
    };
    const canvas = gl.domElement;
    document.addEventListener('furniture-toggle', onAction);
    window.addEventListener('keydown', onKeyDown);
    canvas.addEventListener('wheel', onPointerOrWheel, { passive: true });
    return () => {
      document.removeEventListener('furniture-toggle', onAction);
      window.removeEventListener('keydown', onKeyDown);
      canvas.removeEventListener('wheel', onPointerOrWheel);
      if (tourRef.current) stopTour(true);
    };
  }, [gl, startTour, stopTour]);

  useEffect(() => () => {
    shadowTex.dispose();
    tether.geometry.dispose();
    (tether.material as LineBasicMaterial).dispose();
  }, [shadowTex, tether]);

  useFrame(({ clock }, delta) => {
    const sky = celestialState();
    const sunDir = sky.sun.direction;
    const moonDir = sky.moon.direction;
    const cloudOffset = (clock.elapsedTime * 0.002) % 1;

    earthMatRef.current.uniforms.uSunDir.value.copy(sunDir);
    earthMatRef.current.uniforms.uCloudOffset.value = cloudOffset;
    cloudsMatRef.current.uniforms.uSunDir.value.copy(sunDir);
    cloudsMatRef.current.uniforms.uCloudOffset.value = cloudOffset;
    atmoMatRef.current.uniforms.uSunDir.value.copy(sunDir);
    moonMatRef.current.uniforms.uSunDir.value.copy(sunDir);

    // Position réelle de la Lune autour de la Terre (repère horizon local du studio)
    moonRef.current.position.copy(moonDir).multiplyScalar(MOON_ORBIT_RADIUS);
    moonRef.current.lookAt(worldCenter);

    // Mise à jour du fil de liaison discret Terre → Lune
    const posAttr = tether.geometry.attributes.position as import('three').BufferAttribute;
    posAttr.setXYZ(0, moonDir.x * (EARTH_RADIUS + 4), moonDir.y * (EARTH_RADIUS + 4), moonDir.z * (EARTH_RADIUS + 4));
    posAttr.setXYZ(1, moonDir.x * (MOON_ORBIT_RADIUS - MOON_RADIUS - 1), moonDir.y * (MOON_ORBIT_RADIUS - MOON_RADIUS - 1), moonDir.z * (MOON_ORBIT_RADIUS - MOON_RADIUS - 1));
    posAttr.needsUpdate = true;

    // Ombre portée douce de la Lune sur l'herbe
    if (moonShadowRef.current) {
      moonShadowRef.current.position.x = moonRef.current.position.x;
      moonShadowRef.current.position.z = moonRef.current.position.z;
    }

    const tour = tourRef.current;

    // Pulsation du repère de l'adresse au sommet (+Y), amplifiée pendant le zoom adresse
    if (parisPulseRef.current) {
      const inAddressZoom = tour && tour.elapsed >= 4.0 && tour.elapsed <= 11.5;
      const base = inAddressZoom ? 1.35 : 1.0;
      const amp = inAddressZoom ? 0.65 : 0.35;
      const speed = inAddressZoom ? 4.8 : 2.4;
      parisPulseRef.current.scale.setScalar(base + amp * Math.sin(clock.elapsedTime * speed));
    }

    if (!tour) return;

    tour.elapsed += Math.min(delta, 0.1);
    const t = tour.elapsed;

    if (t >= TOUR_DURATION_S) {
      stopTour(true);
      return;
    }

    const label = tourPhaseLabel(t);
    const secondsLeft = Math.max(1, Math.ceil(TOUR_DURATION_S - t));
    if (label !== tourPhaseRef.current || secondsLeft !== lastHudSecondRef.current) {
      tourPhaseRef.current = label;
      lastHudSecondRef.current = secondsLeft;
      setTourHud({ label, secondsLeft });
    }

    const addressPinX = worldCenter.x;
    const addressPinY = worldCenter.y + EARTH_RADIUS * 0.92;
    const addressPinZ = worldCenter.z;

    // Repères clés des 5 actes (22 s)
    const pApproachX = worldCenter.x + southVec.x * 115 + eastVec.x * 85;
    const pApproachY = worldCenter.y + 95;
    const pApproachZ = worldCenter.z + southVec.z * 115 + eastVec.z * 85;
    const approachAz = Math.atan2(pApproachX - worldCenter.x, pApproachZ - worldCenter.z);
    const closeY = worldCenter.y + 56;

    tmpMoonWorld.copy(worldCenter).add(moonRef.current.position);
    tmpSide.crossVectors(tmpUp, moonDir);
    if (tmpSide.lengthSq() < 0.01) tmpSide.copy(eastVec);
    tmpSide.normalize();

    let desiredFov = tour.startFov;

    if (t < 4.0) {
      // Acte 1 : approche spatiale fluide depuis la caméra courante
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
      // Acte 2 : plongée vers l'adresse exacte et léger panoramique autour du repère
      const u = (t - 4.0) / 6.0;
      const dive = smootherstep(Math.min(1, u / 0.62));
      const panAngle = u * 0.55;
      const horizR = 143 + (35 - 143) * dive;
      const az = approachAz + panAngle;
      tmpPos.set(
        worldCenter.x + Math.sin(az) * horizR,
        pApproachY + (closeY - pApproachY) * dive,
        worldCenter.z + Math.cos(az) * horizR,
      );
      tmpTarget.set(
        worldCenter.x + (addressPinX - worldCenter.x) * dive,
        worldCenter.y + (addressPinY - worldCenter.y) * dive,
        worldCenter.z + (addressPinZ - worldCenter.z) * dive,
      );
      desiredFov = 44 + (34 - 44) * dive;
    } else if (t < 15.0) {
      // Acte 3 : rase-mottes européen et décollage orbital vers la Lune
      const u = (t - 10.0) / 5.0;
      const e = smootherstep(u);
      const startAz = approachAz + 0.55;
      const targetAz = Math.atan2(tmpSide.x, tmpSide.z);
      let deltaAz = targetAz - startAz;
      while (deltaAz > Math.PI) deltaAz -= Math.PI * 2;
      while (deltaAz < -Math.PI) deltaAz += Math.PI * 2;
      const az = startAz + (deltaAz + (deltaAz >= 0 ? 0 : Math.PI * 2)) * e;
      const radius = 35 + (175 - 35) * e;
      const height = closeY + (worldCenter.y + 72 - closeY) * e;
      tmpPos.set(
        worldCenter.x + Math.sin(az) * radius,
        Math.max(25, height),
        worldCenter.z + Math.cos(az) * radius,
      );
      tmpTarget.set(
        addressPinX + (worldCenter.x - addressPinX) * e,
        addressPinY + (worldCenter.y - addressPinY) * e,
        addressPinZ + (worldCenter.z - addressPinZ) * e,
      );
      desiredFov = 34 + (46 - 34) * e;
    } else if (t < 19.5) {
      // Acte 4 : grand dézoom orbital montrant la Terre et la Lune en position réelle
      const u = (t - 15.0) / 4.5;
      const e = smootherstep(u);
      const baseAz = Math.atan2(tmpSide.x, tmpSide.z);
      const az = baseAz + e * 1.15;
      const radius = 175 + (290 - 175) * e;
      const height = worldCenter.y + 72 + 28 * Math.sin(u * Math.PI);
      tmpPos.set(
        worldCenter.x + Math.sin(az) * radius,
        Math.max(35, height),
        worldCenter.z + Math.cos(az) * radius,
      );
      tmpTarget.set(
        worldCenter.x + (tmpMoonWorld.x - worldCenter.x) * (0.24 * e),
        worldCenter.y + (tmpMoonWorld.y - worldCenter.y) * (0.24 * e),
        worldCenter.z + (tmpMoonWorld.z - worldCenter.z) * (0.24 * e),
      );
      desiredFov = 46 + (50 - 46) * e;
    } else {
      // Acte 5 : retour fluide vers la caméra de départ
      const e = smootherstep((t - 19.5) / (TOUR_DURATION_S - 19.5));
      const endAz = Math.atan2(tmpSide.x, tmpSide.z) + 1.15;
      const endX = worldCenter.x + Math.sin(endAz) * 290;
      const endY = worldCenter.y + 72;
      const endZ = worldCenter.z + Math.cos(endAz) * 290;
      const endTargetX = worldCenter.x + (tmpMoonWorld.x - worldCenter.x) * 0.24;
      const endTargetY = worldCenter.y + (tmpMoonWorld.y - worldCenter.y) * 0.24;
      const endTargetZ = worldCenter.z + (tmpMoonWorld.z - worldCenter.z) * 0.24;
      tmpPos.set(
        endX + (tour.startPos.x - endX) * e,
        endY + (tour.startPos.y - endY) * e,
        endZ + (tour.startPos.z - endZ) * e,
      );
      tmpTarget.set(
        endTargetX + (tour.startTarget.x - endTargetX) * e,
        endTargetY + (tour.startTarget.y - endTargetY) * e,
        endTargetZ + (tour.startTarget.z - endTargetZ) * e,
      );
      desiredFov = 50 + (tour.startFov - 50) * e;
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
    <>
    <group
      name="earth-moon-globe"
      position={[centerX, 0, centerZ]}
      userData={{ sceneItemRoot: true, skipMerge: true, itemName: 'Terre & Lune (temps réel)', hoverAction }}
    >
      {/* Ombres douces au sol (Terre et Lune) */}
      <mesh position={[0, 0.5, 0]} rotation={[-Math.PI / 2, 0, 0]}>
        <planeGeometry args={[EARTH_RADIUS * 2.7, EARTH_RADIUS * 2.7]} />
        <meshBasicMaterial map={shadowTex} transparent depthWrite={false} opacity={0.85} />
      </mesh>
      <mesh ref={moonShadowRef} position={[MOON_ORBIT_RADIUS, 0.6, 0]} rotation={[-Math.PI / 2, 0, 0]}>
        <planeGeometry args={[MOON_RADIUS * 3.0, MOON_RADIUS * 3.0]} />
        <meshBasicMaterial map={shadowTex} transparent depthWrite={false} opacity={0.55} />
      </mesh>

      {/* Centre céleste en lévitation à Y = 140 cm */}
      <group position={[0, EARTH_CENTER_Y, 0]}>
        {/* Anneau d'horizon local de Paris (rayon de l'orbite lunaire) */}
        <mesh rotation={[-Math.PI / 2, 0, horizonRotY]}>
          <ringGeometry args={[MOON_ORBIT_RADIUS - 0.6, MOON_ORBIT_RADIUS + 0.6, 96]} />
          <meshBasicMaterial color="#93c5fd" transparent opacity={0.28} side={DoubleSide} depthWrite={false} />
        </mesh>

        {/* Repères cardinaux (Nord en corail, Est/Sud/Ouest en bleu clair) */}
        {cardinalTicks.map(({ dir, color, len, width, opacity }, idx) => (
          <mesh
            key={idx}
            position={[dir.x * (MOON_ORBIT_RADIUS + len * 0.4), 0, dir.z * (MOON_ORBIT_RADIUS + len * 0.4)]}
            rotation={[0, Math.atan2(dir.x, dir.z), 0]}
          >
            <boxGeometry args={[width, 0.8, len]} />
            <meshBasicMaterial color={color} transparent opacity={opacity} />
          </mesh>
        ))}

        {/* Terre orientée avec Paris exactement au zénith (+Y) */}
        <group quaternion={earthQuat}>
          <mesh castShadow>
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
        </group>

        {/* Marqueur discret de Paris au sommet exact du globe (+Y) */}
        <group position={[0, EARTH_RADIUS + 0.8, 0]}>
          <mesh>
            <sphereGeometry args={[1.6, 16, 12]} />
            <meshBasicMaterial color="#fde047" toneMapped={false} />
          </mesh>
          <mesh ref={parisPulseRef} rotation={[-Math.PI / 2, 0, 0]}>
            <ringGeometry args={[2.3, 3.2, 32]} />
            <meshBasicMaterial color="#fde047" transparent opacity={0.7} side={DoubleSide} depthWrite={false} toneMapped={false} />
          </mesh>
        </group>

        {/* Liaison discrète Terre → Lune */}
        <primitive object={tether} />

        {/* Lune à sa position réelle par rapport à Paris */}
        <mesh ref={moonRef} position={[MOON_ORBIT_RADIUS, 0, 0]} castShadow>
          <sphereGeometry args={[MOON_RADIUS, 40, 28]} />
          <shaderMaterial
            ref={moonMatRef}
            uniforms={moonUniforms}
            vertexShader={MOON_VERTEX_SHADER}
            fragmentShader={MOON_FRAGMENT_SHADER}
          />
        </mesh>
      </group>
    </group>
    {tourHud && typeof document !== 'undefined' && createPortal(
      <div className="position-fixed bottom-0 start-50 translate-middle-x mb-4 d-flex align-items-center gap-2 bg-dark bg-opacity-75 text-white border border-light border-opacity-25 rounded-pill px-3 py-1 shadow" style={{ zIndex: 1080 }}>
        <i className="bi bi-globe-europe-africa text-warning" aria-hidden="true" />
        <span className="small fw-semibold">{tourHud.label}</span>
        <span className="badge text-bg-secondary small">{tourHud.secondsLeft}s</span>
        <button
          type="button"
          className="btn btn-sm btn-outline-light rounded-pill py-0 px-2 small"
          onClick={() => stopTour(true)}
        >
          Arrêter
        </button>
      </div>,
      document.body,
    )}
    </>
  );
}
