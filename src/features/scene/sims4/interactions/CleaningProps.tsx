import { Suspense, useEffect, useRef, useState } from 'react';
import { useFrame } from '@react-three/fiber';
import type { Group, Object3D } from 'three';
import { appLog } from '../../../ui/AppConsole';
import { Sims4ObjectProp } from '../../../sims4-comparison/Sims4ObjectProp';
import {
  isSims4SprayBottle, resolveSims4PropBone,
  type Sims4ClipPlacement, type Sims4PropAttachment,
} from '../../../sims4-comparison/sims4Types';
import { loadSims4Catalog } from '../../../sims4-comparison/useSims4Catalog';
import { HeartSponge, HeldW5Bleach } from '../../items/CleaningProducts';
import { VacuumCleaner } from '../../items/VacuumCleaner';
import { HeldViledaSprayOne } from '../../items/ViledaSprayOne';
import type { PreviewPlayback } from '../../character/characterTypes';
import type { InteractionPose } from './InteractionProps';
import { getPlacementAssetUrl, SIMS_MOP_URL } from '../assetPaths';

const cleaningPlacements = new Map<string, Promise<Sims4PropAttachment>>();

function loadCleaningPlacement(clip: string, categories: readonly string[]) {
  const cached = cleaningPlacements.get(clip);
  if (cached) return cached;
  const pending = fetch(getPlacementAssetUrl(clip)).then(async response => {
    if (!response.ok) throw new Error(`Placement indisponible (${response.status})`);
    const { propAttachment } = await response.json() as Sims4ClipPlacement;
    if (!propAttachment || categories.some(category => !resolveSims4PropBone(category, propAttachment, 0))) {
      throw new Error('Repères de prise incomplets');
    }
    return propAttachment;
  }).catch(error => {
    cleaningPlacements.delete(clip);
    throw error;
  });
  cleaningPlacements.set(clip, pending);
  return pending;
}

export function SimsCleaningProps({ rig, actorId, getPose }: {
  rig: Object3D;
  actorId: string;
  getPose: () => InteractionPose | undefined;
}) {
  const root = useRef<Group>(null!);
  const categoriesByClip = useRef<Record<string, string[]>>({});
  const currentClip = useRef<string | null>(null);
  const [clip, setClip] = useState<string | null>(null);
  const [placement, setPlacement] = useState<{ clip: string; attachment: Sims4PropAttachment } | null>(null);
  const playback = useRef<PreviewPlayback>({ time: 0, duration: Infinity, loop: false, ready: true, playing: true });

  useEffect(() => {
    let active = true;
    loadSims4Catalog().then(({ clipObjects }) => {
      if (!active) return;
      categoriesByClip.current = Object.fromEntries(Object.entries(clipObjects).flatMap(([name, categories]) => {
        const cleaning = categories.filter(category =>
          isSims4SprayBottle(category) || category === 'sponge' || category === 'vacuumstanding' || category === 'mop');
        return cleaning.length ? [[name, cleaning]] : [];
      }));
    }).catch(error => {
      if (active) appLog(actorId, String(error), { category: 'anim', action: 'cleaning_catalog_error', actors: [actorId] });
    });
    return () => { active = false; };
  }, [actorId]);

  useFrame(() => {
    const pose = getPose();
    const next = rig.parent?.visible && pose?.anim && categoriesByClip.current[pose.anim] ? pose.anim : null;
    if (currentClip.current !== next) {
      currentClip.current = next;
      setClip(next);
    }
    playback.current.time = pose?.animTime ?? 0;
    root.current.visible = next !== null && placement?.clip === next;
  }, -0.1);

  useEffect(() => {
    if (!clip) return;
    let active = true;
    loadCleaningPlacement(clip, categoriesByClip.current[clip]).then(attachment => {
      if (active) setPlacement({ clip, attachment });
    }).catch(error => {
      if (active) appLog(actorId, `${clip} · ${error}`, { category: 'anim', action: 'cleaning_grip_error', actors: [actorId] });
    });
    return () => { active = false; };
  }, [actorId, clip]);

  return (
    <group ref={root} name={`${actorId}-cleaning-props`}>
      {clip && placement?.clip === clip && categoriesByClip.current[clip].map(category => {
        const genericBroom = category === 'mop' && clip.startsWith('a2o_broom_');
        return (
          <Suspense key={category} fallback={null}>
            <Sims4ObjectProp actorRig={rig}
              objectKey={category}
              objectUrl={genericBroom ? SIMS_MOP_URL : undefined}
              propAttachment={placement.attachment}
              previewPlayback={playback.current}
              animateReplacement={category === 'vacuumstanding'}
              replacement={genericBroom ? undefined
                : category === 'mop' ? <HeldViledaSprayOne />
                  : category === 'sponge' ? <HeartSponge />
                    : category === 'vacuumstanding' ? <VacuumCleaner isPreview />
                      : <HeldW5Bleach />}
            />
          </Suspense>
        );
      })}
    </group>
  );
}
