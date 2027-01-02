import { type AnimationClip, type Object3D } from 'three';
import { GLTFLoader } from 'three-stdlib';
import { configureSceneDraco } from '../../utils/sceneDracoLoader';
import { adaptSims4DogClip, captureDogRigRestProfile, prepareDogTarget, type DogRigRestProfile, type DogTargetAnalysis } from '../../retargeting/adaptSims4DogClip';
import { getPetClipUrl, type PetRigId } from './petInteractionsCatalog';

const loader = new GLTFLoader();
configureSceneDraco(loader);

const rawClipPromises = new Map<string, Promise<AnimationClip>>();
const adaptedDogClips = new Map<string, AnimationClip>();

let cachedRefProfile: DogRigRestProfile | null = null;
const targetAnalysisCache = new WeakMap<Object3D, DogTargetAnalysis>();

export function setDogRefSceneForCache(refScene: Object3D): void {
  if (!cachedRefProfile) cachedRefProfile = captureDogRigRestProfile(refScene);
}

export function loadRawPetClip(clipName: string, rig: PetRigId): Promise<AnimationClip> {
  const url = getPetClipUrl(clipName, rig);
  let promise = rawClipPromises.get(url);
  if (!promise) {
    promise = loader.loadAsync(url).then(gltf => {
      const clip = gltf.animations[0];
      if (!clip) throw new Error(`Animation introuvable dans ${url}`);
      return clip;
    }).catch(err => {
      rawClipPromises.delete(url);
      throw err;
    });
    rawClipPromises.set(url, promise);
  }
  return promise;
}

export function adaptCachedDogClip(
  clipName: string,
  rawClip: AnimationClip,
  targetScene: Object3D,
  targetPath: string,
): AnimationClip {
  const key = `${targetPath}::${clipName}`;
  let adapted = adaptedDogClips.get(key);
  if (adapted) return adapted;
  if (!cachedRefProfile) {
    throw new Error('Référence alRig non initialisée avant adaptation du clip chien.');
  }
  let analysis = targetAnalysisCache.get(targetScene);
  if (!analysis) {
    analysis = prepareDogTarget(targetScene);
    targetAnalysisCache.set(targetScene, analysis);
  }
  adapted = adaptSims4DogClip(rawClip, targetScene, cachedRefProfile, analysis, targetPath);
  adaptedDogClips.set(key, adapted);
  return adapted;
}

export async function loadAdaptedDogClip(
  clipName: string,
  rig: PetRigId,
  targetScene: Object3D,
  targetPath: string,
): Promise<AnimationClip> {
  const key = `${targetPath}::${clipName}`;
  const existing = adaptedDogClips.get(key);
  if (existing) return existing;
  const raw = await loadRawPetClip(clipName, rig);
  return adaptCachedDogClip(clipName, raw, targetScene, targetPath);
}

export function clearPetClipCache(): void {
  rawClipPromises.clear();
  adaptedDogClips.clear();
}
