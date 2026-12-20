import { memo, useMemo, useRef, useState, useEffect } from 'react';
import { useFrame, useThree } from '@react-three/fiber';
import * as THREE from 'three';
import { HDRLoader } from 'three/examples/jsm/loaders/HDRLoader.js';
import { useSceneStore } from './store/useSceneStore';
import { getHdriById, getHdriIblUrl, getHdriSkyUrl } from './hdriConfig';
import { CategoryLayerGroup } from './sceneLayer';
import { LAYER_ENVIRONMENT } from '@config';
import { BnfSkyMarker } from './BnfSkyMarker';
import { EiffelTowerLights } from './EiffelTowerLights';
import { SeineRiverBoats } from './SeineRiverBoats';
import { ParisLandmarkLights } from './ParisLandmarkLights';
import { SKY_CENTER, SKY_RADIUS } from './skyBounds';
import { cameraState } from './cameraState';
import { celestialState } from './astronomy';

const nightColor = new THREE.Color('#17243e');
const dayColor = new THREE.Color('white');

const SKY_FADE_START = SKY_RADIUS * 0.82;
const SKY_FADE_END = SKY_RADIUS * 1.04;
const WIREFRAME_FADE_START = SKY_RADIUS * 0.72;
const WIREFRAME_FADE_END = SKY_RADIUS * 0.98;
const EXTERIOR_FADE_START = SKY_RADIUS * 0.98;
const EXTERIOR_FADE_END = SKY_RADIUS * 1.22;

const skyTextureCache = new Map<string, THREE.Texture>();
const iblTextureCache = new Map<string, THREE.Texture>();
const pendingTextureLoads = new Map<string, Promise<THREE.Texture>>();
const hdrLoader = new HDRLoader();
const textureLoader = new THREE.TextureLoader();

function loadCachedTexture(
  cache: Map<string, THREE.Texture>,
  url: string,
  type: 'hdr' | 'webp',
): Promise<THREE.Texture> {
  const cached = cache.get(url);
  if (cached) return Promise.resolve(cached);
  const existing = pendingTextureLoads.get(url);
  if (existing) return existing;
  const loader = type === 'hdr' ? hdrLoader : textureLoader;
  const pending = new Promise<THREE.Texture>((resolve, reject) => {
    loader.load(url, (loadedTexture) => {
      loadedTexture.mapping = THREE.EquirectangularReflectionMapping;
      if (type === 'webp') loadedTexture.colorSpace = THREE.SRGBColorSpace;
      if (cache.size >= 1) {
        const oldestUrl = cache.keys().next().value;
        if (oldestUrl && oldestUrl !== url) {
          cache.get(oldestUrl)?.dispose();
          cache.delete(oldestUrl);
        }
      }
      cache.set(url, loadedTexture);
      pendingTextureLoads.delete(url);
      resolve(loadedTexture);
    }, undefined, (error) => {
      pendingTextureLoads.delete(url);
      reject(error);
    });
  });
  pendingTextureLoads.set(url, pending);
  return pending;
}

function loadSkyPair(skyUrl: string, iblUrl: string): Promise<{ sky: THREE.Texture; ibl: THREE.Texture }> {
  return Promise.all([
    loadCachedTexture(skyTextureCache, skyUrl, 'webp'),
    loadCachedTexture(iblTextureCache, iblUrl, 'hdr'),
  ]).then(([sky, ibl]) => ({ sky, ibl }));
}

export function preloadCurrentSkyTexture(scene?: THREE.Scene): Promise<THREE.Texture | null> {
  const { currentHdri, hdriResolution } = useSceneStore.getState();
  const hdri = getHdriById(currentHdri);
  const skyUrl = getHdriSkyUrl(hdri, hdriResolution);
  const iblUrl = getHdriIblUrl(hdri);
  const envIntensity = hdri.environmentIntensity ?? (hdri.type === 'jpg' ? 3.2 : 1.0);
  return loadSkyPair(skyUrl, iblUrl).then(({ sky, ibl }) => {
    if (scene) {
      if (scene.userData._initialEnvRT) {
        scene.userData._initialEnvRT.dispose();
        delete scene.userData._initialEnvRT;
      }
      scene.environment = ibl;
      scene.environmentIntensity = envIntensity;
    }
    return sky;
  });
}

export function getLoadedSkyTexture(id?: string): THREE.Texture | null {
  const { currentHdri, hdriResolution } = useSceneStore.getState();
  const hdri = getHdriById(id ?? currentHdri);
  return skyTextureCache.get(getHdriSkyUrl(hdri, hdriResolution)) ?? null;
}

export function getLoadedIblTexture(id?: string): THREE.Texture | null {
  const { currentHdri } = useSceneStore.getState();
  const hdri = getHdriById(id ?? currentHdri);
  return iblTextureCache.get(getHdriIblUrl(hdri)) ?? null;
}

export const SkySphere = memo(function SkySphere({ envOnly = false, showSpaceBackdrop = true }: { envOnly?: boolean; showSpaceBackdrop?: boolean }) {
  const currentHdri = useSceneStore(state => state.currentHdri);
  const enabled = useSceneStore(state => state.layers.environment ?? true);
  const hdriResolution = useSceneStore(state => state.hdriResolution);
  const hdri = getHdriById(currentHdri);
  const skyUrl = getHdriSkyUrl(hdri, hdriResolution);
  const iblUrl = getHdriIblUrl(hdri);
  const [texture, setTexture] = useState<THREE.Texture | null>(() => {
    return skyTextureCache.get(skyUrl) ?? null;
  });
  const { scene, invalidate } = useThree();

  useEffect(() => {
    const envIntensity = hdri.environmentIntensity ?? (hdri.type === 'jpg' ? 3.2 : 1.0);
    scene.environmentIntensity = envIntensity;

    const cachedSky = skyTextureCache.get(skyUrl);
    const cachedIbl = iblTextureCache.get(iblUrl);
    if (cachedSky && cachedIbl) {
      setTexture(cachedSky);
      scene.environment = cachedIbl;
      scene.environmentIntensity = envIntensity;
      invalidate();
      return;
    }

    let isMounted = true;
    void loadSkyPair(skyUrl, iblUrl).then(({ sky, ibl }) => {
      if (isMounted) {
        setTexture(sky);
        scene.environment = ibl;
        scene.environmentIntensity = envIntensity;
        invalidate();
      }
    }).catch((err) => {
      console.error(`Échec du chargement HDRI "${skyUrl}" :`, err);
    });

    return () => {
      isMounted = false;
    };
  }, [hdri, skyUrl, iblUrl, scene, invalidate]);

  if (envOnly) return null;

  return (
    <CategoryLayerGroup layer={LAYER_ENVIRONMENT}>
      <group position={SKY_CENTER} name="SkySphere" userData={{ isSky: true }} visible={enabled}>
        {showSpaceBackdrop && <SpaceBackdrop />}
        {texture && <CombinedSkyDome texture={texture} />}
        <BnfSkyMarker skyRadius={SKY_RADIUS} />
        <EiffelTowerLights skyRadius={SKY_RADIUS} />
        <ParisLandmarkLights skyRadius={SKY_RADIUS} />
        <SeineRiverBoats skyRadius={SKY_RADIUS} />
      </group>
    </CategoryLayerGroup>
  );
});

function CombinedSkyDome({ texture }: { texture: THREE.Texture }) {
  const domeMatRef = useRef<THREE.MeshBasicMaterial>(null);
  const shellRef = useRef<THREE.Mesh>(null);
  const wireRef = useRef<THREE.Mesh>(null);
  const skyCenter = useMemo(() => new THREE.Vector3(...SKY_CENTER), []);
  const lastDistRef = useRef<number>(-1);
  const lastContactRef = useRef(false);

  const shellMaterial = useMemo(() => new THREE.MeshBasicMaterial({
    map: texture,
    side: THREE.FrontSide,
    depthTest: true,
    depthWrite: false,
    fog: false,
    transparent: true,
    opacity: 0,
  }), [texture]);

  const wireMaterial = useMemo(() => new THREE.MeshBasicMaterial({
    color: 0xff233d,
    side: THREE.DoubleSide,
    depthTest: true,
    depthWrite: false,
    fog: false,
    transparent: true,
    opacity: 0,
    wireframe: true,
  }), []);
  useEffect(() => () => shellMaterial.dispose(), [shellMaterial]);
  useEffect(() => () => wireMaterial.dispose(), [wireMaterial]);

  useFrame(({ camera }) => {
    const domeMat = domeMatRef.current;
    const shell = shellRef.current;
    const wire = wireRef.current;
    if (!domeMat || !shell || !wire) return;

    domeMat.color.copy(nightColor).lerp(dayColor, celestialState().daylight);
    shellMaterial.color.copy(domeMat.color);
    const dist = camera.position.distanceTo(skyCenter);
    // Optimisation : ignorer le recalcul si la distance caméra n'a pas varié de plus de 5cm
    const contact = cameraState.mode === 'plane' && cameraState.planeSkyContact;
    if (Math.abs(dist - lastDistRef.current) < 5 && contact === lastContactRef.current) return;
    lastContactRef.current = contact;
    lastDistRef.current = dist;

    // 1. Dôme intérieur (opaque aux distances normales pour préserver l'early-Z)
    const fadeOut = THREE.MathUtils.smoothstep(dist, SKY_FADE_START, SKY_FADE_END);
    const needsAlpha = fadeOut > 0.001;
    if (domeMat.transparent !== needsAlpha) {
      domeMat.transparent = needsAlpha;
      domeMat.needsUpdate = true;
    }
    domeMat.opacity = 1 - fadeOut;
    domeMat.visible = domeMat.opacity > 0.01;

    // 2. Coque extérieure
    const shellFade = THREE.MathUtils.smoothstep(dist, EXTERIOR_FADE_START, EXTERIOR_FADE_END);
    const wireFade = contact ? 1 : THREE.MathUtils.smoothstep(dist, WIREFRAME_FADE_START, WIREFRAME_FADE_END);
    shell.visible = shellFade > 0.01;
    wire.visible = wireFade > 0.01;
    shellMaterial.opacity = shellFade * 0.3;
    wireMaterial.opacity = wireFade * 0.62;
  });

  return (
    <>
      <mesh renderOrder={-1000}>
        <sphereGeometry args={[SKY_RADIUS, 64, 48]} />
        <meshBasicMaterial
          ref={domeMatRef}
          map={texture}
          // Le plan near négatif en ortho expose aussi l'hémisphère derrière
          // la caméra : seule la face intérieure doit afficher le panorama.
          side={THREE.BackSide}
          depthTest
          depthWrite={false}
          fog={false}
          transparent={false}
        />
      </mesh>
      <mesh ref={shellRef} material={shellMaterial} renderOrder={-900} visible={false}>
        <sphereGeometry args={[SKY_RADIUS, 48, 32]} />
      </mesh>
      <mesh ref={wireRef} material={wireMaterial} renderOrder={-880} visible={false}>
        <sphereGeometry args={[SKY_RADIUS, 32, 24]} />
      </mesh>
    </>
  );
}

function SpaceBackdrop() {
  const starsGeometry = useMemo(() => {
    const count = 600;
    const positions = new Float32Array(count * 3);

    for (let i = 0; i < count; i++) {
      const u = seededUnit(i * 3 + 1);
      const v = seededUnit(i * 3 + 2);
      const radius = SKY_RADIUS * (1.35 + seededUnit(i * 3 + 3) * 2.2);
      const theta = u * Math.PI * 2;
      // Tiers supérieur en hauteur : Y / rayon entre 1/3 et 1.
      const phi = Math.acos((1 + 2 * v) / 3);
      const sinPhi = Math.sin(phi);

      positions[i * 3] = Math.cos(theta) * sinPhi * radius;
      positions[i * 3 + 1] = Math.cos(phi) * radius;
      positions[i * 3 + 2] = Math.sin(theta) * sinPhi * radius;
    }

    const geometry = new THREE.BufferGeometry();
    geometry.setAttribute('position', new THREE.BufferAttribute(positions, 3));
    return geometry;
  }, []);

  const distantStarsGeometry = useMemo(() => {
    const count = 300;
    const positions = new Float32Array(count * 3);

    for (let i = 0; i < count; i++) {
      const u = seededUnit(i * 5 + 11);
      const v = seededUnit(i * 5 + 12);
      const radius = SKY_RADIUS * (3.4 + seededUnit(i * 5 + 13) * 2.7);
      const theta = u * Math.PI * 2;
      const phi = Math.acos((1 + 2 * v) / 3);
      const sinPhi = Math.sin(phi);

      positions[i * 3] = Math.cos(theta) * sinPhi * radius;
      positions[i * 3 + 1] = Math.cos(phi) * radius;
      positions[i * 3 + 2] = Math.sin(theta) * sinPhi * radius;
    }

    const geometry = new THREE.BufferGeometry();
    geometry.setAttribute('position', new THREE.BufferAttribute(positions, 3));
    return geometry;
  }, []);
  useEffect(() => () => {
    starsGeometry.dispose();
    distantStarsGeometry.dispose();
  }, [starsGeometry, distantStarsGeometry]);

  return (
    <>
      {/* Après le panorama transparent, mais derrière les objets opaques via depthTest. */}
      <points geometry={distantStarsGeometry} renderOrder={-990}>
        <pointsMaterial
          transparent
          color={0x7f9fff}
          size={1}
          sizeAttenuation={false}
          toneMapped={false}
          depthTest
          depthWrite={false}
          fog={false}
        />
      </points>
      <points geometry={starsGeometry} renderOrder={-980}>
        <pointsMaterial
          transparent
          color={0xffffff}
          size={2}
          sizeAttenuation={false}
          toneMapped={false}
          depthTest
          depthWrite={false}
          fog={false}
        />
      </points>
    </>
  );
}

function seededUnit(seed: number) {
  const x = Math.sin(seed * 12.9898) * 43758.5453;
  return x - Math.floor(x);
}
