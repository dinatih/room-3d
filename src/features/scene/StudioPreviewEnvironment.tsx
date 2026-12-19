import { useEffect } from 'react';
import { useThree } from '@react-three/fiber';
import { AgXToneMapping, EquirectangularReflectionMapping, type Texture } from 'three';
import { HDRLoader } from 'three/examples/jsm/loaders/HDRLoader.js';
import { DEFAULT_HDRI_ID, getHdriById, getHdriUrl, type HdriResolution } from './hdriConfig';

/** Exact WebGL renderer settings used by the main Studio canvas. */
export const STUDIO_PREVIEW_GL = {
  antialias: true,
  powerPreference: 'default' as const,
  toneMapping: AgXToneMapping,
  toneMappingExposure: 1,
};

const hdrLoader = new HDRLoader();
const cachedHdriPromises = new Map<string, Promise<Texture>>();

function loadStudioHdri(url: string): Promise<Texture> {
  const existing = cachedHdriPromises.get(url);
  if (existing) return existing;
  const pending = new Promise<Texture>((resolve, reject) => {
    hdrLoader.load(
      url,
      (texture) => {
        texture.mapping = EquirectangularReflectionMapping;
        resolve(texture);
      },
      undefined,
      (err) => {
        cachedHdriPromises.delete(url);
        reject(err);
      },
    );
  });
  cachedHdriPromises.set(url, pending);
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
  const url = getHdriUrl(hdri, resolution);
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

    void loadStudioHdri(url)
      .then((tex) => {
        if (!active) return;
        scene.environment = tex;
        scene.environmentIntensity = envIntensity;
        if (showBackground) {
          scene.background = tex;
          scene.backgroundBlurriness = backgroundBlurriness;
        }
        invalidate();
      })
      .catch((err) => {
        console.error(`Échec du chargement HDRI preview "${url}" :`, err);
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
  }, [url, envIntensity, showBackground, backgroundBlurriness, scene, invalidate]);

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
