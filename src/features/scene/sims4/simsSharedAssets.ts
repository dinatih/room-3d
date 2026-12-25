import { useLoader } from '@react-three/fiber';
import { useGLTF } from '@react-three/drei';
import { FileLoader } from 'three';
import { SIMS4_GLB_PATH, SIMS4_REAL_SIM_GLB_PATH } from '../../sims4-comparison/sims4Types';
import { SEATED_HUG_PAIRS } from '../../sims4-comparison/sims4Hug';
import { configureSceneDraco } from '../utils/sceneDracoLoader';
import { preloadSceneGLTF, useGLTFClone } from '../useGLTFClone';
import { SIMS_WALK_STYLES } from '../character/walkCadence';
import { INTERACTION_CLIPS } from './interactions/simsInteractions';
import { CHAIR_CLIPS } from './autonomy/simsLife';
import { SIMS_EXERCISE_CLIP } from './interactions/simsCare';
import { domesticClipNames, type DomesticManifest } from './postures/simsaDomestic';
import { DOMESTIC_MANIFEST, getSims4StudioAurigUrl, SIMS_PHONE_URL, SIMS4_HUG_MANIFEST } from './simsStudioAssetPaths';
import { LOCAL_HUG_URLS } from './interactions/simsHugClips';
import { useSimsHugClips } from '../character/useSimsHugClips';
import { DOG_SIM_CLIP_URLS } from '../items/dogSimInteractions';
import { HEART_PARACHUTE_MODEL } from '../character/HeartParachute';
import { SIMS_ARRIVAL_CLIP_URLS } from './postures/simsArrival';

export const SIMS_WALK_CLIP_URLS = SIMS_WALK_STYLES.map(getSims4StudioAurigUrl);
export const SIMS_CHAIR_CLIP_URLS = CHAIR_CLIPS.map(getSims4StudioAurigUrl);
export const SIMS_INTERACTION_CLIP_URLS = INTERACTION_CLIPS.map(getSims4StudioAurigUrl);
export const SIMS_EXERCISE_CLIP_URLS = Object.values(SIMS_EXERCISE_CLIP).map(getSims4StudioAurigUrl);
const SEATED_HUG_URLS = SEATED_HUG_PAIRS.flat().map(getSims4StudioAurigUrl);

let preloadedShared = false;
export function preloadSimsSharedAssets() {
  if (preloadedShared) return;
  preloadedShared = true;
  useGLTF.preload(SIMS4_REAL_SIM_GLB_PATH, false, true, configureSceneDraco);
  useGLTF.preload(SIMS4_GLB_PATH, false, true, configureSceneDraco);
  useGLTF.preload(SIMS_ARRIVAL_CLIP_URLS, false, true, configureSceneDraco);
  preloadSceneGLTF(HEART_PARACHUTE_MODEL);
  useGLTF.preload(SIMS_PHONE_URL, false, true, configureSceneDraco);
  useGLTF.preload(SIMS_WALK_CLIP_URLS, false, true, configureSceneDraco);
  useGLTF.preload(SIMS_CHAIR_CLIP_URLS, false, true, configureSceneDraco);
  useGLTF.preload(SIMS_INTERACTION_CLIP_URLS, false, true, configureSceneDraco);
  useGLTF.preload(SIMS_EXERCISE_CLIP_URLS, false, true, configureSceneDraco);
  useGLTF.preload(SEATED_HUG_URLS, false, true, configureSceneDraco);
  useGLTF.preload(LOCAL_HUG_URLS, false, true, configureSceneDraco);
  useGLTF.preload(DOG_SIM_CLIP_URLS, false, true, configureSceneDraco);
  useLoader.preload(FileLoader, SIMS4_HUG_MANIFEST);
  useLoader.preload(FileLoader, DOMESTIC_MANIFEST);
}

let cachedDomesticJson: string | undefined;
let cachedDomesticData: DomesticManifest | undefined;
let cachedDomesticUrls: string[] | undefined;

export function parseDomesticManifest(json: string): { domesticData: DomesticManifest; domesticUrls: string[] } {
  if (cachedDomesticJson !== json || !cachedDomesticData || !cachedDomesticUrls) {
    cachedDomesticJson = json;
    cachedDomesticData = JSON.parse(json) as DomesticManifest;
    cachedDomesticUrls = domesticClipNames(cachedDomesticData).map(getSims4StudioAurigUrl);
  }
  return { domesticData: cachedDomesticData, domesticUrls: cachedDomesticUrls };
}

export function useSimsSharedAssets() {
  preloadSimsSharedAssets();
  const { animations } = useGLTF(SIMS4_GLB_PATH, false, true, configureSceneDraco);
  const walkAssets = useGLTF(SIMS_WALK_CLIP_URLS, false, true, configureSceneDraco);
  const chairAssets = useGLTF(SIMS_CHAIR_CLIP_URLS, false, true, configureSceneDraco);
  const interactionAssets = useGLTF(SIMS_INTERACTION_CLIP_URLS, false, true, configureSceneDraco);
  const { scene: phone } = useGLTFClone(SIMS_PHONE_URL);
  const hugClips = useSimsHugClips();
  const exerciseAssets = useGLTF(SIMS_EXERCISE_CLIP_URLS, false, true, configureSceneDraco);
  const domesticJson = useLoader(FileLoader, DOMESTIC_MANIFEST) as string;
  const { domesticData, domesticUrls } = parseDomesticManifest(domesticJson);
  const domesticAssets = useGLTF(domesticUrls, false, true, configureSceneDraco);
  const dogSimAssets = useGLTF(DOG_SIM_CLIP_URLS, false, true, configureSceneDraco);
  return {
    animations,
    walkAssets,
    chairAssets,
    interactionAssets,
    phone,
    hugClips,
    exerciseAssets,
    domesticData,
    domesticAssets,
    dogSimAssets,
  };
}
