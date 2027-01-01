import { useEffect, useLayoutEffect, useMemo, useRef } from 'react';
import { useFrame } from '@react-three/fiber';
import * as THREE from 'three';
import { EXTERIOR_GROUND, NEIGHBOR_OFFSETS, SLAB_FOOTPRINT } from '../environmentData';
import { NEIGHBOR_TERRACE } from '../Neighbors';
import { roofHeightGLSL } from './roofData';
import { BATHTUB } from '../bathtubData';
import { ULOTTE_BOWL_POSITION, DOG_BOWL } from '../items/dogBowlData';
import { BONFIRE_POSITION, BONFIRE_RADIUS } from '../items/bonfireData';
import { useWeather } from '../Weather';
import { weatherSurface } from '../weatherSurface';
import { simulationClock } from '../simulationTime';
import { windGust } from '../WindPlant';
import { celestialState } from '../astronomy';
import type { GroundType } from '../sidepanel/types';

const terrainHalfDiagonal = Math.hypot(EXTERIOR_GROUND.width, EXTERIOR_GROUND.depth) / 2;

interface GrassVariantStyle {
  /** Number of tufts distributed uniformly across the entire exterior ground. */
  tuftCount: number;
  /** Blade height range in cm. */
  heightRange: [number, number];
  /** Tuft width scale range. */
  widthRange: [number, number];
  /** Linear-ish sRGB base colors calibrated to each diffuse texture. */
  rootColor: string;
  tipColor: string;
  dryColor: string;
  /** Subtle yellow blossom count (Prairie Fleurie / celandine). */
  flowerCount: number;
}

const GRASS_STYLES: Record<GroundType, GrassVariantStyle> = {
  bermuda: {
    tuftCount: 11500,
    heightRange: [3.2, 5.8],
    widthRange: [1.05, 1.45],
    rootColor: '#354820',
    tipColor: '#7ea644',
    dryColor: '#a29f54',
    flowerCount: 0,
  },
  medium_01: {
    tuftCount: 12500,
    heightRange: [4.6, 8.6],
    widthRange: [1.1, 1.55],
    rootColor: '#2f4922',
    tipColor: '#82b34d',
    dryColor: '#a8a95d',
    flowerCount: 0,
  },
  medium_02: {
    tuftCount: 10500,
    heightRange: [5.2, 9.8],
    widthRange: [1.05, 1.5],
    rootColor: '#3d4528',
    tipColor: '#96a063',
    dryColor: '#baa66f',
    flowerCount: 0,
  },
  celandine: {
    tuftCount: 12500,
    heightRange: [5.0, 9.4],
    widthRange: [1.1, 1.55],
    rootColor: '#354f25',
    tipColor: '#89b953',
    dryColor: '#b0b860',
    flowerCount: 420,
  },
};

const ALL_SLAB_OFFSETS: readonly { x: number; z: number }[] = [
  { x: 0, z: 0 },
  ...NEIGHBOR_OFFSETS,
];

const SLAB_MARGIN_CM = 6;

interface SolidBoxFootprint {
  cx: number;
  cz: number;
  halfW: number;
  halfD: number;
  ry: number;
}

const SOLID_BOXES: readonly SolidBoxFootprint[] = [
  {
    cx: BATHTUB.position[0],
    cz: BATHTUB.position[2],
    halfW: BATHTUB.width / 2 + 4,
    halfD: BATHTUB.length / 2 + 4,
    ry: BATHTUB.rotation[1],
  },
  // Coffre banc YITAHOME (122x55 cm) à [40, -94], rotY = PI/2
  { cx: 40, cz: -94, halfW: 61 + 3, halfD: 27.5 + 3, ry: Math.PI / 2 },
  // Boîte de rangement VÄTTERSÖ (156x72 cm) à [280, -300], rotY = -PI/2
  { cx: 280, cz: -300, halfW: 78 + 3, halfD: 36 + 3, ry: -Math.PI / 2 },
];

const SOLID_CIRCLES: readonly { cx: number; cz: number; r: number }[] = [
  // Palmier en pot
  { cx: 100, cz: -145, r: 22 },
  // Yucca en pot (pot 24 cm)
  { cx: 155, cz: -355, r: 16 },
  // Gamelle Ulotte (jardin voisin Est)
  { cx: ULOTTE_BOWL_POSITION[0], cz: ULOTTE_BOWL_POSITION[2], r: DOG_BOWL.radius + 4 },
  // Feu de bois (jardin Damien)
  { cx: BONFIRE_POSITION[0], cz: BONFIRE_POSITION[2], r: BONFIRE_RADIUS + 4 },
];

function pointToSegmentDistSq(px: number, pz: number, ax: number, az: number, bx: number, bz: number): number {
  const vx = bx - ax;
  const vz = bz - az;
  const lenSq = vx * vx + vz * vz;
  const t = lenSq > 0 ? Math.max(0, Math.min(1, ((px - ax) * vx + (pz - az) * vz) / lenSq)) : 0;
  const dx = px - (ax + t * vx);
  const dz = pz - (az + t * vz);
  return dx * dx + dz * dz;
}

function isInsideSlabWithMargin(wx: number, wz: number, ox: number, oz: number, margin: number): boolean {
  const px = wx - ox;
  const pz = wz - oz;
  let inside = false;
  const n = SLAB_FOOTPRINT.length;
  const marginSq = margin * margin;
  for (let i = 0, j = n - 1; i < n; j = i++) {
    const [xi, zi] = SLAB_FOOTPRINT[i];
    const [xj, zj] = SLAB_FOOTPRINT[j];
    if (pointToSegmentDistSq(px, pz, xi, zi, xj, zj) <= marginSq) return true;
    if ((zi > pz) !== (zj > pz) && px < (xj - xi) * (pz - zi) / (zj - zi) + xi) inside = !inside;
  }
  return inside;
}

const NEIGHBOR_TERRACE_MARGIN_CM = 4;

function isBlockedPosition(x: number, z: number): boolean {
  for (const offset of ALL_SLAB_OFFSETS) {
    if (isInsideSlabWithMargin(x, z, offset.x, offset.z, SLAB_MARGIN_CM)) return true;
  }
  for (const offset of NEIGHBOR_OFFSETS) {
    const halfW = NEIGHBOR_TERRACE.width / 2 + NEIGHBOR_TERRACE_MARGIN_CM;
    const halfD = NEIGHBOR_TERRACE.depth / 2 + NEIGHBOR_TERRACE_MARGIN_CM;
    if (
      Math.abs(x - (offset.x + NEIGHBOR_TERRACE.x)) <= halfW &&
      Math.abs(z - (offset.z + NEIGHBOR_TERRACE.z)) <= halfD
    ) {
      return true;
    }
  }
  for (const box of SOLID_BOXES) {
    const dx = x - box.cx;
    const dz = z - box.cz;
    const c = Math.cos(-box.ry);
    const s = Math.sin(-box.ry);
    const lx = dx * c + dz * s;
    const lz = -dx * s + dz * c;
    if (Math.abs(lx) <= box.halfW && Math.abs(lz) <= box.halfD) return true;
  }
  for (const circle of SOLID_CIRCLES) {
    const dx = x - circle.cx;
    const dz = z - circle.cz;
    if (dx * dx + dz * dz <= circle.r * circle.r) return true;
  }
  return false;
}

/** Fast deterministic PRNG (Mulberry32) so grass placement never shifts on remount. */
function createRng(seed: number) {
  let state = seed >>> 0;
  return () => {
    state += 0x6d2b79f5;
    let t = Math.imul(state ^ (state >>> 15), 1 | state);
    t ^= t + Math.imul(t ^ (t >>> 7), 61 | t);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/** Builds one soft tuft made of 4 slender, arched, tapered blades (12 triangles total). */
function createTuftGeometry(): THREE.BufferGeometry {
  const bladeCount = 4;
  const positions: number[] = [];
  const normals: number[] = [];
  const heights: number[] = [];
  const indices: number[] = [];

  for (let b = 0; b < bladeCount; b++) {
    const angle = (b / bladeCount) * Math.PI * 2 + (b % 2 === 0 ? 0.22 : -0.26);
    const dirX = Math.cos(angle);
    const dirZ = Math.sin(angle);
    const sideX = -dirZ;
    const sideZ = dirX;
    const radialOffset = 0.6 + (b % 2) * 0.55;
    const bladeScaleY = 0.74 + (b % 3) * 0.16;
    const lean = 2.8 + (b % 2) * 1.4;
    const halfBaseW = 0.62;
    const halfMidW = 0.34;

    const baseVertex = positions.length / 3;

    const cx0 = dirX * radialOffset;
    const cz0 = dirZ * radialOffset;
    const cx1 = dirX * (radialOffset + lean * 0.4);
    const cz1 = dirZ * (radialOffset + lean * 0.4);
    const y1 = 0.58 * bladeScaleY;
    const cx2 = dirX * (radialOffset + lean);
    const cz2 = dirZ * (radialOffset + lean);
    const y2 = 0.98 * bladeScaleY;

    // Upward-biased normal blends tuft lighting smoothly into the ground plane
    const nx = dirX * 0.24;
    const ny = 0.96;
    const nz = dirZ * 0.24;

    // 0: base left, 1: base right, 2: mid left, 3: mid right, 4: tip
    const verts: [number, number, number, number][] = [
      [cx0 - sideX * halfBaseW, -0.35, cz0 - sideZ * halfBaseW, 0.0],
      [cx0 + sideX * halfBaseW, -0.35, cz0 + sideZ * halfBaseW, 0.0],
      [cx1 - sideX * halfMidW, y1, cz1 - sideZ * halfMidW, 0.56],
      [cx1 + sideX * halfMidW, y1, cz1 + sideZ * halfMidW, 0.56],
      [cx2, y2, cz2, 1.0],
    ];

    for (const [x, y, z, h] of verts) {
      positions.push(x, y, z);
      normals.push(nx, ny, nz);
      heights.push(h);
    }

    indices.push(
      baseVertex + 0, baseVertex + 1, baseVertex + 2,
      baseVertex + 1, baseVertex + 3, baseVertex + 2,
      baseVertex + 2, baseVertex + 3, baseVertex + 4,
    );
  }

  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  geometry.setAttribute('normal', new THREE.Float32BufferAttribute(normals, 3));
  geometry.setAttribute('aHeight', new THREE.Float32BufferAttribute(heights, 1));
  geometry.setIndex(indices);
  geometry.boundingSphere = new THREE.Sphere(new THREE.Vector3(EXTERIOR_GROUND.x, 8, EXTERIOR_GROUND.z), Math.hypot(terrainHalfDiagonal, 10));
  return geometry;
}

/** Tiny 5-petal celandine blossom resting on top of a grass tuft. */
function createFlowerGeometry(): THREE.BufferGeometry {
  const petalCount = 5;
  const positions: number[] = [];
  const colors: number[] = [];
  const indices: number[] = [];

  const innerColor = new THREE.Color('#df9110');
  const outerColor = new THREE.Color('#f7d835');

  // Center vertex
  positions.push(0, 0.0, 0);
  colors.push(innerColor.r, innerColor.g, innerColor.b);

  for (let i = 0; i < petalCount; i++) {
    const a = (i / petalCount) * Math.PI * 2;
    const al = a - 0.44;
    const ar = a + 0.44;
    const tipR = 1.48;
    const sideR = 0.96;
    const vStart = positions.length / 3;
    positions.push(
      Math.cos(al) * sideR, 0.22, Math.sin(al) * sideR,
      Math.cos(a) * tipR, 0.42, Math.sin(a) * tipR,
      Math.cos(ar) * sideR, 0.22, Math.sin(ar) * sideR,
    );
    colors.push(
      outerColor.r, outerColor.g, outerColor.b,
      outerColor.r, outerColor.g, outerColor.b,
      outerColor.r, outerColor.g, outerColor.b,
    );
    indices.push(0, vStart, vStart + 1, 0, vStart + 1, vStart + 2);
  }

  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  geometry.setAttribute('color', new THREE.Float32BufferAttribute(colors, 3));
  geometry.setIndex(indices);
  geometry.computeVertexNormals();
  geometry.boundingSphere = new THREE.Sphere(new THREE.Vector3(EXTERIOR_GROUND.x, 10, EXTERIOR_GROUND.z), Math.hypot(terrainHalfDiagonal, 10));
  return geometry;
}

const GRASS_VERTEX_SHADER = /* glsl */ `
  attribute float aHeight;
  attribute float aPhase;
  attribute float aTint;

  uniform float uTime;
  uniform vec2 uWindDir;
  uniform float uWindStrength;
  uniform float uSnow;

  varying float vHeight;
  varying float vTint;
  varying float vLocalSnow;
  varying vec3 vWorldPos;
  varying vec3 vWorldNormal;

  ${roofHeightGLSL}

  void main() {
    vec4 instOrigin = modelMatrix * instanceMatrix * vec4(0.0, 0.0, 0.0, 1.0);
    float roofY = roofHeightAt(instOrigin.xz);
    float localSnow = (roofY == 0.0 || instOrigin.y >= roofY) ? uSnow : 0.0;
    float snowSquash = mix(1.0, 0.08, smoothstep(0.15, 0.85, localSnow));

    vec3 localPos = position;
    localPos.y *= snowSquash;

    vec4 worldPos = modelMatrix * instanceMatrix * vec4(localPos, 1.0);

    // Sweeping wind wave across the lawn
    float wave = sin(uTime * 2.1 + worldPos.x * 0.018 + worldPos.z * 0.014 + aPhase)
               + 0.45 * sin(uTime * 3.7 + worldPos.x * 0.043 - worldPos.z * 0.031);
    float bend = aHeight * aHeight * uWindStrength * (0.45 + 0.55 * wave) * snowSquash;
    worldPos.xz += uWindDir * bend;
    worldPos.y -= min(abs(bend) * 0.14, localPos.y * 0.35);

    vHeight = aHeight;
    vTint = aTint;
    vLocalSnow = localSnow;
    vWorldPos = worldPos.xyz;
    vWorldNormal = normalize(mat3(modelMatrix) * mat3(instanceMatrix) * normal);

    gl_Position = projectionMatrix * viewMatrix * worldPos;
  }
`;

const GRASS_FRAGMENT_SHADER = /* glsl */ `
  uniform vec3 uRootColor;
  uniform vec3 uTipColor;
  uniform vec3 uDryColor;
  uniform vec3 uSunDir;
  uniform vec3 uSunColor;
  uniform float uSunIntensity;
  uniform float uDaylight;
  uniform float uSnow;
  uniform float uWater;

  varying float vHeight;
  varying float vTint;
  varying float vLocalSnow;
  varying vec3 vWorldPos;
  varying vec3 vWorldNormal;

  float grassHash(vec2 p) { return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453); }
  float grassNoise(vec2 p) {
    vec2 i = floor(p), f = fract(p);
    f = f * f * (3.0 - 2.0 * f);
    return mix(
      mix(grassHash(i), grassHash(i + vec2(1.0, 0.0)), f.x),
      mix(grassHash(i + vec2(0.0, 1.0)), grassHash(i + vec2(1.0, 1.0)), f.x),
      f.y
    );
  }

  void main() {
    float macroPatch = grassNoise(vWorldPos.xz / 260.0) * 0.65 + grassNoise(vWorldPos.xz / 95.0) * 0.35;
    vec3 tip = mix(uTipColor, uDryColor, smoothstep(0.45, 0.85, macroPatch) * 0.55);
    tip *= 0.84 + 0.32 * vTint;

    vec3 albedo = mix(uRootColor, tip, pow(vHeight, 0.82));
    // Wet darkening during rain and full burial blending as snow accumulates
    albedo *= 1.0 - uWater * 0.25;
    float frost = smoothstep(0.0, 0.72, vLocalSnow);
    albedo = mix(albedo, vec3(0.88, 0.93, 1.0), frost);

    vec3 viewDir = normalize(cameraPosition - vWorldPos);
    vec3 n = normalize(vWorldNormal);
    if (!gl_FrontFacing) n = -n;

    float ambientLevel = 0.42 + 0.56 * uDaylight;
    vec3 skyFill = mix(vec3(0.32, 0.40, 0.55), vec3(0.84, 0.90, 0.96), uDaylight);
    float ndl = clamp(dot(n, uSunDir) * 0.65 + 0.35, 0.0, 1.0);
    // Warm subsurface translucency when backlit by the sun
    float backLight = pow(clamp(dot(viewDir, -uSunDir), 0.0, 1.0), 2.5) * vHeight * 0.55;

    float rootAO = mix(mix(0.62, 1.0, smoothstep(0.0, 0.60, vHeight)), 1.0, frost);
    vec3 color = albedo * (skyFill * ambientLevel + uSunColor * uSunIntensity * (ndl * 0.68 + backLight)) * rootAO;
    color *= 1.0 + uWater * 0.08 * pow(clamp(dot(viewDir, reflect(-uSunDir, n)), 0.0, 1.0), 8.0);

    gl_FragColor = vec4(color, 1.0);
    #include <tonemapping_fragment>
    #include <colorspace_fragment>
  }
`;

const FLOWER_VERTEX_SHADER = /* glsl */ `
  attribute vec3 color;
  attribute float aPhase;

  uniform float uTime;
  uniform vec2 uWindDir;
  uniform float uWindStrength;
  uniform float uSnow;

  varying vec3 vColor;
  varying vec3 vWorldNormal;

  ${roofHeightGLSL}

  void main() {
    vec4 instOrigin = modelMatrix * instanceMatrix * vec4(0.0, 0.0, 0.0, 1.0);
    float roofY = roofHeightAt(instOrigin.xz);
    float localSnow = (roofY == 0.0 || instOrigin.y >= roofY) ? uSnow : 0.0;
    float snowScale = 1.0 - smoothstep(0.05, 0.45, localSnow);
    vec3 localPos = position * snowScale;
    vec4 worldPos = modelMatrix * instanceMatrix * vec4(localPos, 1.0);

    float wave = sin(uTime * 2.1 + worldPos.x * 0.018 + worldPos.z * 0.014 + aPhase);
    worldPos.xz += uWindDir * uWindStrength * (0.4 + 0.5 * wave) * snowScale;

    vColor = color;
    vWorldNormal = normalize(mat3(modelMatrix) * mat3(instanceMatrix) * normal);
    gl_Position = projectionMatrix * viewMatrix * worldPos;
  }
`;

const FLOWER_FRAGMENT_SHADER = /* glsl */ `
  uniform vec3 uSunDir;
  uniform vec3 uSunColor;
  uniform float uSunIntensity;
  uniform float uDaylight;

  varying vec3 vColor;
  varying vec3 vWorldNormal;

  void main() {
    float ambient = 0.28 + 0.55 * uDaylight;
    float ndl = clamp(dot(normalize(vWorldNormal), uSunDir) * 0.5 + 0.5, 0.0, 1.0);
    vec3 col = vColor * (vec3(ambient) + uSunColor * uSunIntensity * ndl * 0.58);
    gl_FragColor = vec4(col, 1.0);
    #include <tonemapping_fragment>
    #include <colorspace_fragment>
  }
`;

const NO_RAYCAST = () => null;
const TMP_SUN_COLOR = new THREE.Color();

function computeSunTint(elevation: number, target: THREE.Color): number {
  if (elevation <= 0) { target.setHex(0x6b84b0); return 0.14; }
  if (elevation < 8) { target.setHex(0xff8440); return 0.55; }
  if (elevation < 20) { target.setHex(0xffc380); return 0.88; }
  target.setHex(0xfff5e0);
  return 1.05;
}

export function GrassBlades({ groundType, yPos }: { groundType: GroundType; yPos: number }) {
  const style = GRASS_STYLES[groundType] ?? GRASS_STYLES.bermuda;
  const meshRef = useRef<THREE.InstancedMesh>(null);
  const flowerRef = useRef<THREE.InstancedMesh>(null);

  const tuftGeo = useMemo(() => createTuftGeometry(), []);
  const flowerGeo = useMemo(() => createFlowerGeometry(), []);
  useEffect(() => () => {
    tuftGeo.dispose();
    flowerGeo.dispose();
  }, [tuftGeo, flowerGeo]);

  const placement = useMemo(() => {
    const rng = createRng(
      groundType === 'bermuda' ? 104729
        : groundType === 'medium_01' ? 224737
          : groundType === 'medium_02' ? 350377
            : 479909,
    );
    const matrices: number[] = [];
    const phases: number[] = [];
    const tints: number[] = [];
    const flowerMatrices: number[] = [];
    const flowerPhases: number[] = [];

    const dummy = new THREE.Object3D();
    const minX = EXTERIOR_GROUND.x - EXTERIOR_GROUND.width / 2 + 8;
    const maxX = EXTERIOR_GROUND.x + EXTERIOR_GROUND.width / 2 - 8;
    const minZ = EXTERIOR_GROUND.z - EXTERIOR_GROUND.depth / 2 + 8;
    const maxZ = EXTERIOR_GROUND.z + EXTERIOR_GROUND.depth / 2 - 8;

    let placed = 0;
    let attempts = 0;
    while (placed < style.tuftCount && attempts < style.tuftCount * 4) {
      attempts++;
      const x = minX + rng() * (maxX - minX);
      const z = minZ + rng() * (maxZ - minZ);
      if (isBlockedPosition(x, z)) continue;

      const yaw = rng() * Math.PI * 2;
      const height = style.heightRange[0] + rng() * (style.heightRange[1] - style.heightRange[0]);
      const width = style.widthRange[0] + rng() * (style.widthRange[1] - style.widthRange[0]);
      dummy.position.set(x, yPos, z);
      dummy.rotation.set((rng() - 0.5) * 0.16, yaw, (rng() - 0.5) * 0.16);
      dummy.scale.set(width, height, width);
      dummy.updateMatrix();
      for (let k = 0; k < 16; k++) matrices.push(dummy.matrix.elements[k]);
      phases.push(rng() * Math.PI * 2);
      tints.push(rng());

      if (style.flowerCount > 0 && flowerPhases.length < style.flowerCount && rng() < 0.045) {
        dummy.position.set(x + (rng() - 0.5) * 2.5, yPos + height * 0.92, z + (rng() - 0.5) * 2.5);
        dummy.rotation.set((rng() - 0.5) * 0.35, rng() * Math.PI * 2, (rng() - 0.5) * 0.35);
        const fs = 0.75 + rng() * 0.55;
        dummy.scale.set(fs, fs, fs);
        dummy.updateMatrix();
        for (let k = 0; k < 16; k++) flowerMatrices.push(dummy.matrix.elements[k]);
        flowerPhases.push(rng() * Math.PI * 2);
      }
      placed++;
    }

    return {
      count: phases.length,
      matrices: new Float32Array(matrices),
      phases: new Float32Array(phases),
      tints: new Float32Array(tints),
      flowerCount: flowerPhases.length,
      flowerMatrices: new Float32Array(flowerMatrices),
      flowerPhases: new Float32Array(flowerPhases),
    };
  }, [groundType, style, yPos]);

  const grassUniforms = useMemo(() => ({
    uTime: { value: 0 },
    uWindDir: { value: new THREE.Vector2(1, 0) },
    uWindStrength: { value: 1.2 },
    uRootColor: { value: new THREE.Color(style.rootColor) },
    uTipColor: { value: new THREE.Color(style.tipColor) },
    uDryColor: { value: new THREE.Color(style.dryColor) },
    uSunDir: { value: new THREE.Vector3(0.4, 0.8, 0.3).normalize() },
    uSunColor: { value: new THREE.Color(0xfff5e0) },
    uSunIntensity: { value: 1.0 },
    uDaylight: { value: 1.0 },
    uSnow: { value: 0 },
    uWater: { value: 0 },
  }), [style]);

  const grassMaterial = useMemo(() => new THREE.ShaderMaterial({
    uniforms: grassUniforms,
    vertexShader: GRASS_VERTEX_SHADER,
    fragmentShader: GRASS_FRAGMENT_SHADER,
    side: THREE.DoubleSide,
  }), [grassUniforms]);

  const flowerMaterial = useMemo(() => new THREE.ShaderMaterial({
    uniforms: grassUniforms,
    vertexShader: FLOWER_VERTEX_SHADER,
    fragmentShader: FLOWER_FRAGMENT_SHADER,
    side: THREE.DoubleSide,
  }), [grassUniforms]);

  useEffect(() => () => {
    grassMaterial.dispose();
    flowerMaterial.dispose();
  }, [grassMaterial, flowerMaterial]);

  useLayoutEffect(() => {
    const mesh = meshRef.current;
    if (!mesh) return;
    mesh.instanceMatrix.array.set(placement.matrices);
    mesh.instanceMatrix.needsUpdate = true;
    mesh.geometry.setAttribute('aPhase', new THREE.InstancedBufferAttribute(placement.phases, 1));
    mesh.geometry.setAttribute('aTint', new THREE.InstancedBufferAttribute(placement.tints, 1));
  }, [placement]);

  useLayoutEffect(() => {
    const flowers = flowerRef.current;
    if (!flowers || placement.flowerCount === 0) return;
    flowers.instanceMatrix.array.set(placement.flowerMatrices);
    flowers.instanceMatrix.needsUpdate = true;
    flowers.geometry.setAttribute('aPhase', new THREE.InstancedBufferAttribute(placement.flowerPhases, 1));
  }, [placement]);

  useFrame(({ clock }) => {
    const weather = useWeather.getState();
    const angle = weather.windDirection * Math.PI / 180;
    const speed = weather.enabled ? weather.windSpeed : 1.0;
    const gust = windGust(simulationClock.minutes);
    grassUniforms.uTime.value = clock.elapsedTime;
    grassUniforms.uWindDir.value.set(Math.cos(angle), Math.sin(angle));
    grassUniforms.uWindStrength.value = Math.max(0.45, speed * 1.45 * gust);
    grassUniforms.uSnow.value = weatherSurface.snow;
    grassUniforms.uWater.value = weatherSurface.water;

    const sky = celestialState();
    grassUniforms.uSunDir.value.copy(sky.sun.direction).normalize();
    grassUniforms.uSunIntensity.value = computeSunTint(sky.sun.elevation, TMP_SUN_COLOR);
    grassUniforms.uSunColor.value.copy(TMP_SUN_COLOR);
    grassUniforms.uDaylight.value = sky.daylight;
  });

  return (
    <group name="grass-blades-group">
      <instancedMesh
        ref={meshRef}
        args={[tuftGeo, grassMaterial, placement.count]}
        raycast={NO_RAYCAST}
        castShadow={false}
        receiveShadow={false}
        renderOrder={-1}
        userData={{ brickType: 'ground', itemName: 'Brins d’herbe 3D' }}
      />
      {placement.flowerCount > 0 && (
        <instancedMesh
          ref={flowerRef}
          args={[flowerGeo, flowerMaterial, placement.flowerCount]}
          raycast={NO_RAYCAST}
          castShadow={false}
          receiveShadow={false}
          renderOrder={-1}
          userData={{ brickType: 'ground', itemName: 'Fleurs de prairie (Chélidoine)' }}
        />
      )}
    </group>
  );
}
