import { useMemo } from 'react';
import { useLoader } from '@react-three/fiber';
import { useGLTF } from '@react-three/drei';
import { FileLoader } from 'three';
import { hugClipNames, SEATED_HUG_PAIRS, SIMS4_HUG_MANIFEST, type Sims4HugManifest } from '../../sims4-comparison/sims4Hug';
import { getSims4CacheAurigUrl } from '../../sims4-comparison/sims4Types';
import { LOCAL_HUG_URLS, prepareSimsHugClips } from './simsHugClips';

export function useSimsHugClips() {
  const json = useLoader(FileLoader, SIMS4_HUG_MANIFEST);
  const hugData = useMemo(() => JSON.parse(json as string) as Sims4HugManifest, [json]);
  const seated = useGLTF(SEATED_HUG_PAIRS.flat().map(getSims4CacheAurigUrl));
  const standing = useGLTF(hugClipNames(hugData).map(getSims4CacheAurigUrl));
  const local = useGLTF(LOCAL_HUG_URLS);
  return useMemo(() => ({
    hugData,
    ...prepareSimsHugClips(
      [hugData, ...hugData.variants],
      standing.flatMap(asset => asset.animations),
      seated.flatMap(asset => asset.animations),
      local.flatMap(asset => asset.animations),
    ),
  }), [hugData, standing, seated, local]);
}
