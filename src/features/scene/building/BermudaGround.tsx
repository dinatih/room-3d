import { useFrame, useThree } from '@react-three/fiber';
import { createSnowFootprintMask, snowFootprints } from '../snowFootprints';
import { weatherSurface } from '../weatherSurface';
import { useEffect, useLayoutEffect, useMemo } from 'react';
import { useWeather } from '../Weather';
import * as THREE from 'three';
import { EXTERIOR_GROUND, NEIGHBOR_OFFSETS } from '../environmentData';
import { useTexture } from '@react-three/drei';
import type { GroundType } from '../sidepanel/types';
import { CategoryLayerGroup } from '../sceneLayer';
import { LAYER_GRASS } from '@config';
import { useSceneStore } from '../store/useSceneStore';
import { roofHeightGLSL, SLAB_FOOTPRINT } from './roofData';
import { GrassBlades } from './GrassBlades';

export interface GroundConfig {
  id: GroundType;
  label: string;
  diffuse: string;
  normal: string;
  roughness: string;
  tileSize: number;
  roughnessRange: [number, number];
  tint: string;
  dryTint: string;
}

export const GROUND_CONFIGS: Record<GroundType, GroundConfig> = {
  bermuda: {
    id: 'bermuda',
    label: 'Gazon Bermuda 🌱',
    diffuse: 'textures/grass_bermuda/diffuse.jpg',
    normal: 'textures/grass_bermuda/normal.jpg',
    roughness: 'textures/grass_bermuda/roughness.jpg',
    tileSize: 150,
    roughnessRange: [0.80, 0.98],
    tint: '#f3f7e8',
    dryTint: '#d8d29c',
  },
  medium_01: {
    id: 'medium_01',
    label: 'Gazon Moyen 1 🌿',
    diffuse: 'textures/grass_medium_01/diffuse.jpg',
    normal: 'textures/grass_medium_01/normal.jpg',
    roughness: 'textures/grass_medium_01/roughness.jpg',
    tileSize: 160,
    roughnessRange: [0.80, 0.97],
    tint: '#ebf5df',
    dryTint: '#d5d09b',
  },
  medium_02: {
    id: 'medium_02',
    label: 'Gazon Moyen 2 🌾',
    diffuse: 'textures/grass_medium_02/diffuse.jpg',
    normal: 'textures/grass_medium_02/normal.jpg',
    roughness: 'textures/grass_medium_02/roughness.jpg',
    tileSize: 160,
    roughnessRange: [0.84, 0.99],
    tint: '#c9d19e',
    dryTint: '#c8b888',
  },
  celandine: {
    id: 'celandine',
    label: 'Prairie Fleurie (Chélidoine) 🌼',
    diffuse: 'textures/celandine_01/diffuse.jpg',
    normal: 'textures/celandine_01/normal.jpg',
    roughness: 'textures/celandine_01/roughness.jpg',
    tileSize: 140,
    roughnessRange: [0.78, 0.96],
    tint: '#bfd0a2',
    dryTint: '#c9c88a',
  },
};

const SLAB_DISTANCE_GLSL = `
  float gardenSegDist(vec2 p, vec2 a, vec2 b) {
    vec2 pa = p - a, ba = b - a;
    float h = clamp(dot(pa, ba) / max(dot(ba, ba), 1e-4), 0.0, 1.0);
    return length(pa - ba * h);
  }
  float gardenSlabDist(vec2 xz, vec2 offset) {
    vec2 p = xz - offset;
    const vec2 slab[${SLAB_FOOTPRINT.length}] = vec2[](
      ${SLAB_FOOTPRINT.map(([x, z]) => `vec2(${x.toFixed(2)}, ${z.toFixed(2)})`).join(', ')}
    );
    float d = 1e6;
    for (int i = 0, j = ${SLAB_FOOTPRINT.length - 1}; i < ${SLAB_FOOTPRINT.length}; j = i++) {
      d = min(d, gardenSegDist(p, slab[j], slab[i]));
    }
    return d;
  }
  float gardenAllSlabsDist(vec2 xz) {
    float d = gardenSlabDist(xz, vec2(0.0, 0.0));
    ${NEIGHBOR_OFFSETS.map(o => `d = min(d, gardenSlabDist(xz, vec2(${o.x.toFixed(2)}, ${o.z.toFixed(2)})));`).join('\n    ')}
    return d;
  }
`;

interface BermudaGroundProps {
  active?: boolean;
  groundType?: GroundType;
  yPos?: number;
}

export function BermudaGround({ active, groundType = 'bermuda', yPos = 0 }: BermudaGroundProps) {
  const storeBermudaGrass = useSceneStore(state => state.layers.bermudaGrass ?? true);
  const isGrassActive = active ?? storeBermudaGrass;

  if (!isGrassActive) return null;

  const config = GROUND_CONFIGS[groundType] ?? GROUND_CONFIGS.bermuda;

  return (
    <CategoryLayerGroup layer={LAYER_GRASS}>
      <TexturedGroundMesh
        key={`ground-${config.id}`}
        config={config}
        yPos={yPos}
      />
      <GrassBlades key={`blades-${config.id}`} groundType={config.id} yPos={yPos} />
    </CategoryLayerGroup>
  );
}

function WeatherSurfaceUniforms({ uniforms, mask }: {
  uniforms: { gardenSnow: { value: number }; gardenWater: { value: number } };
  mask: ReturnType<typeof createSnowFootprintMask>;
}) {
  useEffect(() => {
    snowFootprints.add = mask.add;
    return () => { if (snowFootprints.add === mask.add) delete snowFootprints.add; };
  }, [mask]);
  useFrame(({ invalidate }) => {
    uniforms.gardenSnow.value = weatherSurface.snow;
    uniforms.gardenWater.value = weatherSurface.water;
    if (mask.update(performance.now(), weatherSurface.snow)) invalidate();
  });
  return null;
}

const ANTI_TILE_ANGLE = 0.925; // ~53 deg breaks orthogonal tile repetition cleanly
const ANTI_TILE_COS = Math.cos(ANTI_TILE_ANGLE);
const ANTI_TILE_SIN = Math.sin(ANTI_TILE_ANGLE);

function TexturedGroundMesh({ config, yPos }: { config: GroundConfig; yPos: number }) {
  const enabled = useWeather(state => state.enabled);
  const gl = useThree(state => state.gl);
  const [map, normalMap, roughnessMap] = useTexture([config.diffuse, config.normal, config.roughness]);

  useLayoutEffect(() => {
    const repeatX = EXTERIOR_GROUND.width / config.tileSize;
    const repeatY = EXTERIOR_GROUND.depth / config.tileSize;
    const anisotropy = Math.min(8, gl.capabilities.getMaxAnisotropy());
    for (const texture of [map, normalMap, roughnessMap]) {
      texture.repeat.set(repeatX, repeatY);
      const colorSpace = texture === map ? THREE.SRGBColorSpace : THREE.NoColorSpace;
      const needsUpdate =
        texture.wrapS !== THREE.RepeatWrapping ||
        texture.wrapT !== THREE.RepeatWrapping ||
        texture.colorSpace !== colorSpace ||
        texture.anisotropy !== anisotropy;
      if (!needsUpdate) continue;

      texture.wrapS = THREE.RepeatWrapping;
      texture.wrapT = THREE.RepeatWrapping;
      texture.colorSpace = colorSpace;
      texture.anisotropy = anisotropy;
      texture.needsUpdate = true;
    }
  }, [map, normalMap, roughnessMap, config.tileSize, gl]);

  const mask = useMemo(() => enabled ? createSnowFootprintMask() : null, [enabled]);
  useEffect(() => () => mask?.texture.dispose(), [mask]);
  const surfaceUniforms = useMemo(() => ({
    gardenSnow: { value: 0 },
    gardenWater: { value: 0 },
    gardenFootprints: { value: mask?.texture },
    gardenTint: { value: new THREE.Color(config.tint) },
    gardenDryTint: { value: new THREE.Color(config.dryTint) },
    gardenRoughnessRange: { value: new THREE.Vector2(config.roughnessRange[0], config.roughnessRange[1]) },
  }), [mask, config.tint, config.dryTint, config.roughnessRange]);

  const material = useMemo(() => {
    const ground = new THREE.MeshStandardMaterial({
      map,
      normalMap,
      normalScale: new THREE.Vector2(1.05, 1.05),
      roughnessMap,
      roughness: 1.0,
      metalness: 0.0,
      polygonOffset: true,
      polygonOffsetFactor: 1,
      polygonOffsetUnits: 1,
    });
    ground.customProgramCacheKey = () => enabled ? 'bermuda-ground-v3-weather' : 'bermuda-ground-v3';
    ground.onBeforeCompile = shader => {
      Object.assign(shader.uniforms, surfaceUniforms);
      shader.vertexShader = 'varying vec2 gardenPosition; varying vec3 gardenWorldPosition;\n'
        + shader.vertexShader.replace('#include <begin_vertex>', `
          #include <begin_vertex>
          gardenPosition = position.xy;
          gardenWorldPosition = (modelMatrix * vec4(position, 1.0)).xyz;
        `);
      shader.fragmentShader = `
        varying vec2 gardenPosition;
        varying vec3 gardenWorldPosition;
        uniform vec3 gardenTint;
        uniform vec3 gardenDryTint;
        uniform vec2 gardenRoughnessRange;
        ${enabled ? 'uniform float gardenSnow; uniform float gardenWater; uniform sampler2D gardenFootprints;' : ''}
        ${enabled ? roofHeightGLSL : ''}
        ${SLAB_DISTANCE_GLSL}
        const mat2 gardenRot = mat2(${ANTI_TILE_COS.toFixed(6)}, ${(-ANTI_TILE_SIN).toFixed(6)}, ${ANTI_TILE_SIN.toFixed(6)}, ${ANTI_TILE_COS.toFixed(6)});
        const mat2 gardenRotInv = mat2(${ANTI_TILE_COS.toFixed(6)}, ${ANTI_TILE_SIN.toFixed(6)}, ${(-ANTI_TILE_SIN).toFixed(6)}, ${ANTI_TILE_COS.toFixed(6)});
        float gardenHash(vec2 p) { return fract(sin(dot(p, vec2(127.1,311.7))) * 43758.5453); }
        float gardenNoise(vec2 p) {
          vec2 i = floor(p), f = fract(p); f = f*f*(3.0-2.0*f);
          return mix(mix(gardenHash(i),gardenHash(i+vec2(1,0)),f.x),mix(gardenHash(i+vec2(0,1)),gardenHash(i+vec2(1,1)),f.x),f.y);
        }
      ` + shader.fragmentShader;

      shader.fragmentShader = shader.fragmentShader
        .replace('#include <map_fragment>', `
          float gardenTileBlend = 0.0;
          #ifdef USE_MAP
            gardenTileBlend = smoothstep(0.30, 0.70, gardenNoise(gardenWorldPosition.xz / 185.0 + 3.1));
            vec2 mapUvB = gardenRot * (vMapUv * 1.13) + vec2(0.37, 0.61);
            vec4 sampledA = texture2D( map, vMapUv );
            vec4 sampledB = texture2D( map, mapUvB );
            diffuseColor *= mix( sampledA, sampledB, gardenTileBlend );
          #endif
        `)
        .replace('#include <color_fragment>', `
          #include <color_fragment>
          // Macro color variation breaks repeating tile perception
          float macroPatch = gardenNoise(gardenWorldPosition.xz / 260.0) * 0.65 + gardenNoise(gardenWorldPosition.xz / 95.0) * 0.35;
          float microTone = gardenNoise(gardenWorldPosition.xz / 44.0);
          vec3 patchTint = mix(gardenTint, gardenDryTint, smoothstep(0.45, 0.85, macroPatch) * 0.62);
          diffuseColor.rgb *= patchTint * (0.90 + 0.20 * microTone);
          // Analytic contact darkening around the studio and neighbor slabs
          float slabDist = gardenAllSlabsDist(gardenWorldPosition.xz);
          float contactAO = mix(0.66, 1.0, smoothstep(0.0, 42.0, slabDist));
          diffuseColor.rgb *= contactAO;
          float snowCover = 0.0, puddle = 0.0;
          ${enabled ? `
          if (gardenSnow > 0.0 || gardenWater > 0.0) {
            float roofY = roofHeightAt(gardenWorldPosition.xz);
            if (roofY == 0.0 || gardenWorldPosition.y >= roofY) {
              float terrain = gardenNoise(gardenPosition / 100.0) * 0.7 + gardenNoise(gardenPosition / 35.0) * 0.3;
              snowCover = smoothstep(terrain - 0.08, terrain + 0.08, gardenSnow) * smoothstep(0.0, 0.08, gardenSnow);
              puddle = (1.0 - smoothstep(gardenWater * 0.65 - 0.06, gardenWater * 0.65 + 0.06, terrain)) * (1.0-snowCover) * smoothstep(0.0, 0.08, gardenWater);
              diffuseColor.rgb = mix(diffuseColor.rgb * (1.0 - gardenWater * 0.35), vec3(0.12,0.17,0.2), puddle * 0.7);
              diffuseColor.rgb = mix(diffuseColor.rgb, vec3(0.88,0.93,1.0), snowCover);
              if (snowCover > 0.0) {
                vec2 footprintUV = gardenPosition / vec2(${EXTERIOR_GROUND.width}.0, ${EXTERIOR_GROUND.depth}.0) + 0.5;
                diffuseColor.rgb *= 1.0 - 0.4 * texture2D(gardenFootprints, footprintUV).a * snowCover;
              }
              diffuseColor.a = mix(diffuseColor.a, 1.0, max(snowCover, puddle));
            }
          }
          ` : ''}
        `)
        .replace('#include <roughnessmap_fragment>', `
          #include <roughnessmap_fragment>
          roughnessFactor = mix(gardenRoughnessRange.x, gardenRoughnessRange.y, roughnessFactor);
          roughnessFactor = clamp(roughnessFactor + (macroPatch - 0.5) * 0.08, 0.05, 1.0);
          roughnessFactor = mix(roughnessFactor, 0.08, puddle);
          roughnessFactor = mix(roughnessFactor, 0.95, snowCover);
        `)
        .replace('#include <normal_fragment_maps>', `
          #ifdef USE_NORMALMAP_TANGENTSPACE
            vec3 mapNA = texture2D( normalMap, vNormalMapUv ).xyz * 2.0 - 1.0;
            vec2 normalUvB = gardenRot * (vNormalMapUv * 1.13) + vec2(0.37, 0.61);
            vec3 mapNB = texture2D( normalMap, normalUvB ).xyz * 2.0 - 1.0;
            mapNB.xy = gardenRotInv * mapNB.xy;
            vec3 mapN = normalize(mix(mapNA, mapNB, gardenTileBlend));
            mapN.xy *= normalScale;
            normal = normalize( tbn * mapN );
          #endif
          normal = normalize(mix(normal, nonPerturbedNormal, max(snowCover, puddle)));
        `);
    };
    return ground;
  }, [map, normalMap, roughnessMap, surfaceUniforms, enabled]);
  useEffect(() => () => material.dispose(), [material]);

  return (
    <mesh
      material={material}
      // Le sol doit précéder les surfaces transparentes verticales, quelle que soit la distance à son centre.
      renderOrder={-1}
      rotation={[-Math.PI / 2, 0, 0]}
      position={[EXTERIOR_GROUND.x, yPos, EXTERIOR_GROUND.z]}
      receiveShadow
      userData={{
        birdSupport: { id: 'garden-ground', kind: 'ground' },
              brickType: 'ground',
        itemName: `Terrain Extérieur (${config.label})`,
      }}
    >
      {mask && <WeatherSurfaceUniforms uniforms={surfaceUniforms} mask={mask} />}
      <planeGeometry args={[EXTERIOR_GROUND.width, EXTERIOR_GROUND.depth]} />
    </mesh>
  );
}


