import { Suspense, useEffect, useMemo, useRef, useState } from 'react';
import { useFrame } from '@react-three/fiber';
import { useGLTF } from '@react-three/drei';
import type { Group, Mesh, Object3D } from 'three';
import { appLog } from '../../../ui/AppConsole';
import { Sims4ObjectProp } from '../../../sims4-comparison/Sims4ObjectProp';
import {
  isSims4SprayBottle, resolveSims4PropBone,
  type Sims4ClipPlacement, type Sims4PropAttachment,
} from '../../../sims4-comparison/sims4Types';
import { loadSims4Catalog } from '../../../sims4-comparison/useSims4Catalog';
import {
  SIMS4_CLEAN_SINK_LOOPS,
  SIMS4_CLEAN_SINK_START,
  SIMS4_CLEAN_SINK_STOP,
  SIMS4_HOUSEHOLD,
} from '../../../sims4-comparison/sims4HouseholdAnimations';
import { HeartSponge, HeldW5Bleach } from '../../items/CleaningProducts';
import { HeldVacuumCleaner } from '../../items/VacuumCleaner';
import { HeldViledaSprayOne } from '../../items/ViledaSprayOne';
import type { PreviewPlayback } from '../../character/characterTypes';
import type { InteractionPose } from './InteractionProps';
import { getPlacementAssetUrl, SIMS_MOP_URL } from '../assetPaths';

const cleaningPlacements = new Map<string, Promise<Sims4PropAttachment>>();
const resolvedCleaningPlacements = new Map<string, Sims4PropAttachment>();

function HeldBroom() {
  const { scene } = useGLTF(SIMS_MOP_URL);
  const mesh = useMemo(() => {
    const clone = scene.clone(true);
    clone.traverse(obj => {
      if ((obj as Mesh).isMesh) {
        obj.castShadow = true;
        obj.receiveShadow = true;
        obj.frustumCulled = false;
      }
    });
    return clone;
  }, [scene]);
  return <primitive object={mesh} scale={100} />;
}

const STUDIO_CLEANING_SEQUENCES: readonly (readonly string[])[] = [
  SIMS4_HOUSEHOLD.vacuum,
  SIMS4_HOUSEHOLD.sweep,
  SIMS4_HOUSEHOLD.cleanBathtub,
  SIMS4_HOUSEHOLD.cleanShower,
  SIMS4_HOUSEHOLD.cleanToilet,
  SIMS4_HOUSEHOLD.cleanCounter,
  SIMS4_HOUSEHOLD.dishes,
  [SIMS4_CLEAN_SINK_START, ...SIMS4_CLEAN_SINK_LOOPS, SIMS4_CLEAN_SINK_STOP],
];

function loadCleaningPlacement(clip: string, categories: readonly string[]) {
  const cached = cleaningPlacements.get(clip);
  if (cached) return cached;
  const pending = fetch(getPlacementAssetUrl(clip)).then(async response => {
    if (!response.ok) throw new Error(`Placement indisponible (${response.status})`);
    const { propAttachment } = await response.json() as Sims4ClipPlacement;
    if (!propAttachment || categories.some(category => !resolveSims4PropBone(category, propAttachment, 0))) {
      throw new Error('Repères de prise incomplets');
    }
    resolvedCleaningPlacements.set(clip, propAttachment);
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
  const lastAttachmentByCategory = useRef<Record<string, Sims4PropAttachment>>({});
  const [clip, setClip] = useState<string | null>(null);
  const [placement, setPlacement] = useState<{ clip: string; attachment: Sims4PropAttachment } | null>(null);
  const playback = useRef<PreviewPlayback>({ time: 0, duration: Infinity, loop: false, ready: true, playing: true });

  useEffect(() => {
    useGLTF.preload(SIMS_MOP_URL);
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

  const activeCategories = clip ? (categoriesByClip.current[clip] ?? []) : [];
  const resolveAttachment = (targetClip: string, category: string): Sims4PropAttachment | undefined => {
    const exact = resolvedCleaningPlacements.get(targetClip)
      ?? (placement?.clip === targetClip ? placement.attachment : undefined);
    if (exact) return exact;
    return lastAttachmentByCategory.current[category];
  };

  useFrame(() => {
    const pose = getPose();
    const next = rig.parent?.visible && pose?.anim && categoriesByClip.current[pose.anim] ? pose.anim : null;
    if (currentClip.current !== next) {
      currentClip.current = next;
      setClip(next);
      if (next) {
        const cached = resolvedCleaningPlacements.get(next);
        if (cached) {
          for (const category of categoriesByClip.current[next]) {
            lastAttachmentByCategory.current[category] = cached;
          }
          setPlacement({ clip: next, attachment: cached });
        }
      }
    }
    playback.current.time = pose?.animTime ?? 0;
    const nextCategories = next ? categoriesByClip.current[next] : [];
    const hasReadyProp = next !== null && nextCategories.some(category =>
      Boolean(resolvedCleaningPlacements.get(next) ?? lastAttachmentByCategory.current[category]));
    root.current.visible = hasReadyProp;
  }, -0.1);

  useEffect(() => {
    if (!clip) return;
    // Précharger les repères des autres boucles de la même séquence Studio pour éviter tout délai entre start/loop/stop.
    const sequence = STUDIO_CLEANING_SEQUENCES.find(clips => clips.includes(clip));
    if (sequence) {
      for (const sibling of sequence) {
        const siblingCategories = categoriesByClip.current[sibling];
        if (sibling !== clip && siblingCategories && !resolvedCleaningPlacements.has(sibling)) {
          loadCleaningPlacement(sibling, siblingCategories).catch(error => {
            appLog(actorId, `${sibling} · ${error}`, { category: 'anim', action: 'cleaning_grip_error', actors: [actorId] });
          });
        }
      }
    }
    const cached = resolvedCleaningPlacements.get(clip);
    if (cached) {
      for (const category of categoriesByClip.current[clip]) {
        lastAttachmentByCategory.current[category] = cached;
      }
      setPlacement({ clip, attachment: cached });
      return;
    }
    let active = true;
    loadCleaningPlacement(clip, categoriesByClip.current[clip]).then(attachment => {
      if (!active) return;
      for (const category of categoriesByClip.current[clip] ?? []) {
        lastAttachmentByCategory.current[category] = attachment;
      }
      setPlacement({ clip, attachment });
    }).catch(error => {
      if (active) appLog(actorId, `${clip} · ${error}`, { category: 'anim', action: 'cleaning_grip_error', actors: [actorId] });
    });
    return () => { active = false; };
  }, [actorId, clip]);

  return (
    <group ref={root} name={`${actorId}-cleaning-props`}>
      {clip && activeCategories.map(category => {
        const attachment = resolveAttachment(clip, category);
        if (!attachment) return null;
        const genericBroom = category === 'mop' && clip.startsWith('a2o_broom_');
        return (
          <Suspense key={category} fallback={null}>
            <Sims4ObjectProp actorRig={rig}
              objectKey={category}
              propAttachment={attachment}
              previewPlayback={playback.current}
              replacement={genericBroom ? <HeldBroom />
                : category === 'mop' ? <HeldViledaSprayOne />
                  : category === 'sponge' ? <HeartSponge />
                    : category === 'vacuumstanding' ? <HeldVacuumCleaner />
                      : <HeldW5Bleach />}
            />
          </Suspense>
        );
      })}
    </group>
  );
}
