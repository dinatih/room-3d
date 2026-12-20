import { useEffect } from 'react';
import { useThree } from '@react-three/fiber';
import { AgXToneMapping, EquirectangularReflectionMapping, SRGBColorSpace, TextureLoader, type Texture } from 'three';
import { HDRLoader } from 'three/examples/jsm/loaders/HDRLoader.js';
import { DEFAULT_HDRI_ID, getHdriById, getHdriIblUrl, getHdriSkyUrl, type HdriResolution } from './hdriConfig';

/** Exact WebGL renderer settings used by the main Studio canvas. */
export const STUDIO_PREVIEW_GL = {
  antialias: true,
  powerPreference: 'default' as const,
  toneMapping: AgXToneMapping,
  toneMappingExposure: 1,
};

const hdrLoader = new HDRLoader();
const textureLoader = new TextureLoader();
const MAX_CACHED_PREVIEW_TEXTURES = 4;
const cachedPreviewPromises = new Map<string, Promise<Texture>>();
const cachedPreviewTextures = new Map<string, Texture>();

function loadPreviewTexture(url: string, type: 'hdr' | 'webp'): Promise<Texture> {
  const existing = cachedPreviewPromises.get(url);
  if (existing) return existing;
  const loader = type === 'hdr' ? hdrLoader : textureLoader;
  const pending = new Promise<Texture>((resolve, reject) => {
    loader.load(
      url,
      (texture) => {
        texture.mapping = EquirectangularReflectionMapping;
        if (type === 'webp') texture.colorSpace = SRGBColorSpace;
        if (cachedPreviewTextures.size >= MAX_CACHED_PREVIEW_TEXTURES) {
          const oldestKey = cachedPreviewTextures.keys().next().value;
          if (oldestKey && oldestKey !== url) {
            cachedPreviewTextures.get(oldestKey)?.dispose();
            cachedPreviewTextures.delete(oldestKey);
            cachedPreviewPromises.delete(oldestKey);
          }
        }
        cachedPreviewTextures.set(url, texture);
        resolve(texture);
      },
      undefined,
      (err) => {
        cachedPreviewPromises.delete(url);
        reject(err);
      },
    );
  });
  cachedPreviewPromises.set(url, pending);
  return pending;
}

export interface StudioPreviewEnvironmentProps {
  /** HDRI id from hdriConfig (defaults to Studio's Paris sky). */
  hdriId?: string;
  /** '2k' keeps standalone preview pages fast; '4k' matches desktop Studio. */
  resolution?: HdriResolution;
  /** Use the HDRI panorama as the visible 3D background. */
  showBackground?: boolean;
  /** Optional subtle vertical offset/blur for the visible background. */
  backgroundBlurriness?: number;
}

/**
 * Reproduces the Studio's exact Paris HDRI, AgX environment lighting,
 * ambient fill, and daylight directional key light inside any R3F preview canvas.
 */
export function StudioPreviewEnvironment({
  hdriId = DEFAULT_HDRI_ID,
  resolution = '2k',
  showBackground = true,
  backgroundBlurriness = 0,
}: StudioPreviewEnvironmentProps) {
  const { scene, invalidate } = useThree();
  const hdri = getHdriById(hdriId);
  const iblUrl = getHdriIblUrl(hdri);
  const bgUrl = getHdriSkyUrl(hdri, resolution);
  const envIntensity = hdri.environmentIntensity ?? (hdri.type === 'jpg' ? 3.2 : 1.0);
  const ambientIntensity = hdri.ambientIntensity ?? (hdri.type === 'jpg' ? 0.95 : 0.6);
  const ambientColor = hdri.ambientColor ?? (hdri.type === 'jpg' ? 0xffba90 : 0x8899bb);
  const directionalColor = hdri.directionalColor ?? 0xfff5e0;
  const directionalIntensity = hdri.directionalIntensity ?? 1.7;
  const directionalPosition = hdri.directionalPosition ?? [500, 700, 400];

  useEffect(() => {
    let active = true;
    const prevEnv = scene.environment;
    const prevBg = scene.background;
    const prevEnvIntensity = scene.environmentIntensity;
    const prevBlurriness = scene.backgroundBlurriness;

    const loads: Promise<Texture>[] = [loadPreviewTexture(iblUrl, 'hdr')];
    if (showBackground) loads.push(loadPreviewTexture(bgUrl, 'webp'));

    void Promise.all(loads)
      .then(([iblTex, bgTex]) => {
        if (!active) return;
        scene.environment = iblTex;
        scene.environmentIntensity = envIntensity;
        if (showBackground && bgTex) {
          scene.background = bgTex;
          scene.backgroundBlurriness = backgroundBlurriness;
        }
        invalidate();
      })
      .catch((err) => {
        console.error(`Échec du chargement HDRI preview "${iblUrl}" :`, err);
      });

    return () => {
      active = false;
      scene.environment = prevEnv;
      scene.environmentIntensity = prevEnvIntensity;
      if (showBackground) {
        scene.background = prevBg;
        scene.backgroundBlurriness = prevBlurriness;
      }
    };
  }, [iblUrl, bgUrl, envIntensity, showBackground, backgroundBlurriness, scene, invalidate]);

  return (
    <>
      <ambientLight color={ambientColor} intensity={ambientIntensity} />
      <directionalLight
        color={directionalColor}
        intensity={directionalIntensity}
        position={directionalPosition}
      />
    </>
  );
}
