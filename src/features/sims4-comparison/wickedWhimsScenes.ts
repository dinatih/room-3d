import { useEffect, useState } from 'react';
import type { Sims4MultiActorLoop } from './sims4MultiActors';
import type { Sims4SceneContact } from './Sims4SceneContacts';
import type { Sims4CatalogClip } from './sims4Types';

interface SceneActor {
  id: number;
  asset: string;
  clip: string;
  duration: number;
  ticks: number;
  position: [number, number, number];
  yaw: number;
}

export interface LocalMultiActorScene {
  id: string;
  label: string;
  sourcePackage?: string;
  duration: number;
  actors: SceneActor[];
  locations: string[];
  customLocations?: string[];
  placementEstimated?: boolean;
  contacts?: Sims4SceneContact[];
  objectClip: string | null;
  props: Record<string, string>[];
}

// These publishers identify their legacy tracks with a creator prefix.
const WICKED_WHIMS_CREATORS = [
  '0nizu', 'Azmodan22', 'Ayone', 'BavelArts', 'CIPHER', 'Creamydelicious',
  'DiegoGonzales', 'Error404Phillips', 'Fruitydelicious', 'GreyNaya', 'KhyanLeikas',
  'Khlas', 'lupobianco', 'Mike24', 'MotherlodeSims', 'Nevely42', 'Quin',
  'SexyLunella', 'Simpossible', 'Tibo131', 'Yummy',
];
const creatorByPrefix = new Map(WICKED_WHIMS_CREATORS.map(name => [name.toLowerCase(), name]));

function modSource(scene: LocalMultiActorScene, category: string): string {
  if (scene.sourcePackage) return scene.sourcePackage.replace(/_/g, ' ');
  if (category !== 'WickedWhims') return scene.label.split(' · ', 1)[0];
  const creators = new Set(scene.actors.map(actor => creatorByPrefix.get(actor.clip.split(/[:_ .-]/, 1)[0].toLowerCase())).filter(Boolean));
  const [creator] = creators;
  return creators.size === 1 ? `WickedWhims · ${creator}` : 'WickedWhims · Pack non identifié';
}

const EXCLUDED_SOURCE_PACKAGES = new Set([
  'Mercuryfoam_Capoeira_Solo_Animations',
  'Mercuryfoam_TRMA_CapoeiraMod_v1.2',
  'GroupDanceMod_Pack1_compiledby_Mercuryfoam_v1.3.1',
  'Mercuryfoam_GroupDanceMod_Pack3_v1.1',
  'Mercuryfoam_Tango_AnimationOnly',
  '[UTOPYA] Volleyball Mod a0.2.4',
]);

function strictSceneDuplicateKey(scene: LocalMultiActorScene): string {
  const clips = scene.actors.map(actor => actor.clip).sort();
  const locations = [...scene.locations].sort();
  return JSON.stringify([clips, scene.label, locations, scene.props?.length ?? 0]);
}

export function listImportedSims4Loops(scenes: LocalMultiActorScene[], category: string): Sims4MultiActorLoop[] {
  const seenStrictKeys = new Set<string>();
  return scenes.filter(scene => {
    if (scene.sourcePackage && EXCLUDED_SOURCE_PACKAGES.has(scene.sourcePackage)) return false;
    const minActors = (category === 'Yoga' || category === 'Dance' || category === 'Activities') ? 1 : 2;
    if (scene.actors.length < minActors) return false;
    const key = strictSceneDuplicateKey(scene);
    if (seenStrictKeys.has(key)) return false;
    seenStrictKeys.add(key);
    return true;
  }).map(scene => {
    const label = [scene.label, scene.locations.join(', ')].filter(Boolean).join(' · ');
    const mod = modSource(scene, category);
    const clip = (actor: SceneActor, prefix: Sims4CatalogClip['prefix']): Sims4CatalogClip => ({
      name: actor.asset, displayName: label, prefix, category, source: `Mods · ${mod}`,
      locations: scene.locations,
      duration: actor.duration, ticks: actor.ticks,
    });
    const [lead, partner] = scene.actors;
    return {
      scene, label,
      x: {
        ...clip(lead, partner ? 'a2a' : 'a'),
        sceneId: scene.id,
        actorClipNames: scene.actors.map(actor => actor.clip),
        propCount: scene.props?.length ?? 0,
      },
      y: partner && clip(partner, 'a2a'),
    };
  });
}

export function useWickedWhimsLoops(enabled: boolean) {
  const [loops, setLoops] = useState<Sims4MultiActorLoop[]>([]);
  const [loading, setLoading] = useState(enabled);
  const [error, setError] = useState('');
  useEffect(() => {
    if (!enabled) {
      setLoading(false);
      return;
    }
    setLoading(true);
    const controller = new AbortController();
    async function loadCatalog(file: string, category: string): Promise<Sims4MultiActorLoop[]> {
      const response = await fetch(`/animations/sims4/cache/ww/${file}.json`, { signal: controller.signal });
      if (response.status === 404 || response.headers.get('content-type')?.includes('text/html')) return [];
      if (!response.ok) throw new Error(`Catalogue ${category} · HTTP ${response.status}`);
      const scenes: LocalMultiActorScene[] = await response.json();
      return listImportedSims4Loops(scenes, category);
    }
    Promise.allSettled([loadCatalog('scenes', 'WickedWhims'), loadCatalog('romance', 'Romance'),
      loadCatalog('yoga', 'Yoga'), loadCatalog('massage', 'Massage'), loadCatalog('dance', 'Dance'),
      loadCatalog('activities', 'Activities')])
      .then(results => {
        if (controller.signal.aborted) return;
        setLoops(results.flatMap(result => result.status === 'fulfilled' ? result.value : []));
        setError(results.flatMap(result => result.status === 'rejected' ? [String(result.reason)] : []).join(' · '));
        setLoading(false);
      });
    return () => controller.abort();
  }, [enabled]);
  return { loops, loading, error };
}
