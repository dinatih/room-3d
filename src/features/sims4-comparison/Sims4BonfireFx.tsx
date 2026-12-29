import { useEffect, useMemo, useRef } from 'react';
import { useFrame, useThree } from '@react-three/fiber';
import * as THREE from 'three';
import type { PreviewPlayback } from '../scene/character/characterTypes';

export function isSims4FireObjectKey(objectKey: string | null | undefined): boolean {
  return objectKey === 'bonfire' || objectKey === 'campfire';
}

const FLAME_VERTEX_SHADER = /* glsl */ `
  uniform float uTime;
  uniform float uPhase;
  uniform float uSway;
  varying vec2 vUv;

  void main() {
    vUv = uv;
    vec3 pos = position;
    float h = clamp(uv.y, 0.0, 1.0);
    float swayX = sin(uTime * 3.1 + uPhase + h * 4.2) * 0.14
                + sin(uTime * 6.7 + uPhase * 1.7 + h * 7.5) * 0.05;
    float swayZ = cos(uTime * 2.6 + uPhase * 1.3 + h * 3.8) * 0.12
                + cos(uTime * 5.9 + uPhase * 2.1 + h * 6.9) * 0.04;
    pos.x += swayX * h * h * uSway;
    pos.z += swayZ * h * h * uSway;
    gl_Position = projectionMatrix * modelViewMatrix * vec4(pos, 1.0);
  }
`;

const FLAME_FRAGMENT_SHADER = /* glsl */ `
  uniform float uTime;
  uniform float uPhase;
  uniform float uOpacity;
  varying vec2 vUv;

  float hash(vec2 p) {
    return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453123);
  }

  float noise(vec2 p) {
    vec2 i = floor(p);
    vec2 f = fract(p);
    vec2 u = f * f * (3.0 - 2.0 * f);
    return mix(
      mix(hash(i + vec2(0.0, 0.0)), hash(i + vec2(1.0, 0.0)), u.x),
      mix(hash(i + vec2(0.0, 1.0)), hash(i + vec2(1.0, 1.0)), u.x),
      u.y
    );
  }

  float fbm(vec2 p) {
    float v = 0.0;
    float a = 0.5;
    for (int i = 0; i < 4; i++) {
      v += a * noise(p);
      p *= 2.03;
      a *= 0.5;
    }
    return v;
  }

  void main() {
    float h = vUv.y;
    float x = abs(vUv.x - 0.5) * 2.0;

    // Animated rising turbulence
    vec2 q = vec2(vUv.x * 3.2 + uPhase, h * 3.4 - uTime * 2.15 + uPhase * 0.37);
    float n = fbm(q);
    float n2 = fbm(q * 1.9 + vec2(uTime * 0.35, -uTime * 1.4));
    float turb = mix(n, n2, 0.45);

    // Tapered tongue silhouette widening at base and licking into sharp tongues above
    float width = mix(1.05, 0.12, pow(h, 0.85));
    float edge = width - x + (turb - 0.45) * mix(0.28, 0.95, h);
    float baseFade = smoothstep(0.0, 0.14, h);
    float sideFade = 1.0 - smoothstep(0.72, 1.0, x);
    float tipFade = 1.0 - smoothstep(0.55, 1.0, h + (0.45 - turb) * 0.35);
    float mask = smoothstep(0.0, 0.38, edge) * baseFade * sideFade * tipFade;

    if (mask < 0.01) discard;

    // Heat gradient: white-yellow core -> rich orange -> deep red tips
    float heat = clamp(mask * 1.15 - h * 0.52 + (turb - 0.5) * 0.25, 0.0, 1.0);
    vec3 red = vec3(0.88, 0.16, 0.02);
    vec3 orange = vec3(1.0, 0.48, 0.05);
    vec3 yellow = vec3(1.0, 0.90, 0.38);
    vec3 whiteHot = vec3(1.0, 0.98, 0.82);

    vec3 col = mix(red, orange, smoothstep(0.05, 0.42, heat));
    col = mix(col, yellow, smoothstep(0.38, 0.72, heat));
    col = mix(col, whiteHot, smoothstep(0.72, 0.98, heat));

    float alpha = clamp(mask * uOpacity, 0.0, 1.0);
    gl_FragColor = vec4(col * 1.15, alpha);
  }
`;

const EMBER_BED_VERTEX = /* glsl */ `
  varying vec2 vUv;
  void main() {
    vUv = uv;
    gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
  }
`;

const EMBER_BED_FRAGMENT = /* glsl */ `
  uniform float uTime;
  varying vec2 vUv;
  void main() {
    vec2 centered = (vUv - 0.5) * 2.0;
    float r = length(centered);
    float glow = 1.0 - smoothstep(0.1, 1.0, r);
    float pulse = 0.86 + 0.14 * sin(uTime * 4.3 + r * 6.0);
    vec3 col = mix(vec3(0.75, 0.12, 0.01), vec3(1.0, 0.62, 0.12), glow * glow);
    gl_FragColor = vec4(col * pulse * 1.2, glow * 0.82);
  }
`;

interface FlameCardSpec {
  rotY: number;
  offsetX: number;
  offsetZ: number;
  width: number;
  height: number;
  phase: number;
  sway: number;
  opacity: number;
}

const FLAME_CARDS: readonly FlameCardSpec[] = [
  { rotY: 0, offsetX: 0, offsetZ: 0, width: 1.45, height: 2.35, phase: 0.0, sway: 1.0, opacity: 0.95 },
  { rotY: Math.PI / 3, offsetX: 0.04, offsetZ: -0.04, width: 1.35, height: 2.2, phase: 1.7, sway: 1.05, opacity: 0.9 },
  { rotY: (2 * Math.PI) / 3, offsetX: -0.04, offsetZ: 0.03, width: 1.38, height: 2.15, phase: 3.4, sway: 0.95, opacity: 0.9 },
  { rotY: Math.PI / 6, offsetX: 0.24, offsetZ: 0.12, width: 0.95, height: 1.55, phase: 5.1, sway: 1.2, opacity: 0.78 },
  { rotY: (5 * Math.PI) / 6, offsetX: -0.22, offsetZ: -0.14, width: 0.92, height: 1.48, phase: 2.6, sway: 1.25, opacity: 0.78 },
  { rotY: Math.PI / 2, offsetX: 0.02, offsetZ: -0.26, width: 0.88, height: 1.4, phase: 4.2, sway: 1.15, opacity: 0.72 },
];

interface SparkSeed {
  angle: number;
  radius: number;
  speed: number;
  phase: number;
  swirl: number;
  maxHeight: number;
}

const SPARK_COUNT = 34;
const SMOKE_COUNT = 8;

function createSparkSeeds(): SparkSeed[] {
  const out: SparkSeed[] = [];
  for (let i = 0; i < SPARK_COUNT; i++) {
    const f = i / SPARK_COUNT;
    out.push({
      angle: f * Math.PI * 2 * 5.0,
      radius: 0.12 + ((i * 37) % 100) / 100 * 0.42,
      speed: 0.34 + ((i * 53) % 100) / 100 * 0.42,
      phase: (i * 0.6180339887) % 1,
      swirl: (i % 2 === 0 ? 1 : -1) * (0.9 + ((i * 19) % 100) / 100 * 1.4),
      maxHeight: 2.1 + ((i * 29) % 100) / 100 * 1.7,
    });
  }
  return out;
}

function createSmokeSeeds() {
  const out = [];
  for (let i = 0; i < SMOKE_COUNT; i++) {
    out.push({
      phase: i / SMOKE_COUNT,
      angle: i * 2.399963,
      radius: 0.12 + (i % 3) * 0.09,
      driftX: ((i % 5) - 2) * 0.08,
      driftZ: (((i + 2) % 5) - 2) * 0.07,
    });
  }
  return out;
}

export interface Sims4BonfireFxProps {
  position?: [number, number, number];
  previewPlayback?: PreviewPlayback;
  wireframe?: boolean;
}

export function Sims4BonfireFx({
  position = [0, 0, 0],
  previewPlayback,
  wireframe = false,
}: Sims4BonfireFxProps) {
  const { invalidate } = useThree();
  const timeRef = useRef(0);
  const lightRef = useRef<THREE.PointLight | null>(null);
  const sparkPointsRef = useRef<THREE.Points | null>(null);
  const smokeRefs = useRef<(THREE.Mesh | null)[]>([]);
  const playbackRef = useRef(previewPlayback);
  playbackRef.current = previewPlayback;

  const sparkSeeds = useMemo(() => createSparkSeeds(), []);
  const smokeSeeds = useMemo(() => createSmokeSeeds(), []);

  const planeGeo = useMemo(() => {
    const geo = new THREE.PlaneGeometry(1, 1, 1, 8);
    // Anchor plane bottom at local Y = 0 so flames rise upward from base
    geo.translate(0, 0.5, 0);
    return geo;
  }, []);

  const emberGeo = useMemo(() => {
    const geo = new THREE.CircleGeometry(0.92, 24);
    geo.rotateX(-Math.PI / 2);
    return geo;
  }, []);

  const smokeGeo = useMemo(() => new THREE.IcosahedronGeometry(0.32, 1), []);

  const flameMaterials = useMemo(
    () => FLAME_CARDS.map(card => new THREE.ShaderMaterial({
      vertexShader: FLAME_VERTEX_SHADER,
      fragmentShader: FLAME_FRAGMENT_SHADER,
      uniforms: {
        uTime: { value: 0 },
        uPhase: { value: card.phase },
        uSway: { value: card.sway },
        uOpacity: { value: card.opacity },
      },
      transparent: true,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
      side: THREE.DoubleSide,
    })),
    [],
  );

  const emberMaterial = useMemo(
    () => new THREE.ShaderMaterial({
      vertexShader: EMBER_BED_VERTEX,
      fragmentShader: EMBER_BED_FRAGMENT,
      uniforms: { uTime: { value: 0 } },
      transparent: true,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
      side: THREE.DoubleSide,
    }),
    [],
  );

  const sparkGeo = useMemo(() => {
    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.BufferAttribute(new Float32Array(SPARK_COUNT * 3), 3));
    return geo;
  }, []);

  const sparkMaterial = useMemo(
    () => new THREE.PointsMaterial({
      color: '#ffba42',
      size: 6,
      sizeAttenuation: true,
      transparent: true,
      opacity: 0.92,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
    }),
    [],
  );

  const smokeMaterials = useMemo(
    () => smokeSeeds.map(() => new THREE.MeshBasicMaterial({
      color: '#4a433d',
      transparent: true,
      opacity: 0.14,
      depthWrite: false,
    })),
    [smokeSeeds],
  );

  useEffect(() => () => {
    planeGeo.dispose();
    emberGeo.dispose();
    smokeGeo.dispose();
    sparkGeo.dispose();
    for (const m of flameMaterials) m.dispose();
    emberMaterial.dispose();
    sparkMaterial.dispose();
    for (const m of smokeMaterials) m.dispose();
  }, [planeGeo, emberGeo, smokeGeo, sparkGeo, flameMaterials, emberMaterial, sparkMaterial, smokeMaterials]);

  useFrame((_, delta) => {
    if (wireframe) return;
    const pb = playbackRef.current;
    const playing = !pb?.ready || pb.playing;
    if (playing) {
      timeRef.current += Math.min(delta, 0.05);
    }
    const t = timeRef.current;

    for (const mat of flameMaterials) {
      mat.uniforms.uTime.value = t;
    }
    emberMaterial.uniforms.uTime.value = t;

    const posAttr = sparkGeo.getAttribute('position') as THREE.BufferAttribute;
    for (let i = 0; i < SPARK_COUNT; i++) {
      const s = sparkSeeds[i];
      const life = (t * s.speed + s.phase) % 1;
      const r = s.radius * (1 - life * 0.45) + Math.sin(t * 2.4 + s.angle) * 0.08 * life;
      const a = s.angle + life * s.swirl;
      posAttr.setXYZ(
        i,
        Math.cos(a) * r,
        0.25 + life * s.maxHeight,
        Math.sin(a) * r,
      );
    }
    posAttr.needsUpdate = true;

    for (let i = 0; i < SMOKE_COUNT; i++) {
      const mesh = smokeRefs.current[i];
      if (!mesh) continue;
      const s = smokeSeeds[i];
      const life = (t * 0.16 + s.phase) % 1;
      const scale = 0.65 + life * 1.45;
      mesh.position.set(
        Math.cos(s.angle + t * 0.15) * s.radius + s.driftX * life * 3.0,
        1.75 + life * 2.35,
        Math.sin(s.angle + t * 0.15) * s.radius + s.driftZ * life * 3.0,
      );
      mesh.scale.setScalar(scale);
      smokeMaterials[i].opacity = Math.sin(life * Math.PI) * 0.13;
    }

    if (lightRef.current) {
      const flicker = 0.88 + 0.12 * Math.sin(t * 7.3) + 0.06 * Math.sin(t * 17.1);
      lightRef.current.intensity = 220 * flicker;
    }

    if (playing) invalidate();
  });

  if (wireframe) return null;

  return (
    <group position={position} name="sims4_bonfire_fx">
      <mesh geometry={emberGeo} material={emberMaterial} position={[0, 0.16, 0]} />
      {FLAME_CARDS.map((card, i) => (
        <mesh
          key={i}
          geometry={planeGeo}
          material={flameMaterials[i]}
          position={[card.offsetX, 0.12, card.offsetZ]}
          rotation={[0, card.rotY, 0]}
          scale={[card.width, card.height, 1]}
          renderOrder={4}
        />
      ))}
      <points ref={sparkPointsRef} geometry={sparkGeo} material={sparkMaterial} renderOrder={5} />
      {smokeSeeds.map((_, i) => (
        <mesh
          key={i}
          ref={el => { smokeRefs.current[i] = el; }}
          geometry={smokeGeo}
          material={smokeMaterials[i]}
          renderOrder={3}
        />
      ))}
      <pointLight
        ref={lightRef}
        color="#ff8c2e"
        intensity={220}
        distance={700}
        decay={1.2}
        position={[0, 1.35, 0]}
      />
    </group>
  );
}
