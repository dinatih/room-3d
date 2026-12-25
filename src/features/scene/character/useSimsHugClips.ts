import { useMemo } from 'react';
import { useLoader } from '@react-three/fiber';
import { useGLTF } from '@react-three/drei';
import { FileLoader } from 'three';
import { hugClipNames, SEATED_HUG_PAIRS, type Sims4HugManifest } from '../../sims4-comparison/sims4Hug';
import { getSims4StudioAurigUrl, SIMS4_HUG_MANIFEST } from '../sims4/simsStudioAssetPaths';
import { configureSceneDraco } from '../utils/sceneDracoLoader';
import { LOCAL_HUG_URLS, prepareSimsHugClips } from '../sims4/interactions/simsHugClips';

import { prepareAurigAnimationAsset } from '../sims4/sims4AurigRuntime';

const SEATED_HUG_URLS = SEATED_HUG_PAIRS.flat().map(getSims4StudioAurigUrl);

let cachedJsonText: string | undefined;
let cachedHugData: Sims4HugManifest | undefined;
let cachedStandingUrls: string[] | undefined;
let cachedPrepared: ({ hugData: Sims4HugManifest } & ReturnType<typeof prepareSimsHugClips>) | undefined;
let cachedPreparedDeps: [string, unknown, unknown, unknown] | undefined;

export function parseHugManifest(json: string): { hugData: Sims4HugManifest; standingUrls: string[] } {
  if (cachedJsonText !== json || !cachedHugData || !cachedStandingUrls) {
    cachedJsonText = json;
    cachedHugData = JSON.parse(json) as Sims4HugManifest;
    cachedStandingUrls = hugClipNames(cachedHugData).map(getSims4StudioAurigUrl);
  }
  return { hugData: cachedHugData, standingUrls: cachedStandingUrls };
}

export function useSimsHugClips() {
  const json = useLoader(FileLoader, SIMS4_HUG_MANIFEST) as string;
  const { hugData, standingUrls } = parseHugManifest(json);
  const seated = useGLTF(SEATED_HUG_URLS, false, true, configureSceneDraco);
  const standing = useGLTF(standingUrls, false, true, configureSceneDraco);
  const local = useGLTF(LOCAL_HUG_URLS, false, true, configureSceneDraco);
  return useMemo(() => {
    if (
      cachedPrepared &&
      cachedPreparedDeps &&
      cachedPreparedDeps[0] === json &&
      cachedPreparedDeps[1] === standing &&
      cachedPreparedDeps[2] === seated &&
      cachedPreparedDeps[3] === local
    ) {
      return cachedPrepared;
    }
    cachedPrepared = {
      hugData,
      ...prepareSimsHugClips(
        [hugData, ...hugData.variants],
        standing.flatMap(asset => asset.animations),
        seated.flatMap(asset => asset.animations),
        local.map((asset, index) => prepareAurigAnimationAsset(LOCAL_HUG_URLS[index], asset)),
      ),
    };
    cachedPreparedDeps = [json, standing, seated, local];
    return cachedPrepared;
  }, [json, hugData, standing, seated, local]);
}
