import { useEffect, useState } from 'react';
import type { Sims4DuoLoop } from './sims4Duos';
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

export interface LocalDuoScene {
  id: string;
  label: string;
  duration: number;
  actors: SceneActor[];
  locations: string[];
  objectClip: string | null;
  props: Record<string, string>[];
}

export function useWickedWhimsLoops(enabled: boolean) {
  const [loops, setLoops] = useState<Sims4DuoLoop[]>([]);
  const [error, setError] = useState('');
  useEffect(() => {
    if (!enabled) return;
    const controller = new AbortController();
    async function loadCatalog(file: string, category: string): Promise<Sims4DuoLoop[]> {
      const response = await fetch(`/animations/sims4/cache/ww/${file}.json`, { signal: controller.signal });
      if (response.status === 404 || response.headers.get('content-type')?.includes('text/html')) return [];
      if (!response.ok) throw new Error(`Catalogue ${category} · HTTP ${response.status}`);
      const scenes: LocalDuoScene[] = await response.json();
      const clip = (actor: SceneActor): Sims4CatalogClip => ({
        name: actor.asset, prefix: 'a2a', category, duration: actor.duration, ticks: actor.ticks,
      });
      return scenes.filter(scene => scene.actors.length === 2).map(scene => ({
        scene,
        label: [scene.label, scene.locations.join(', ')].filter(Boolean).join(' · '),
        x: clip(scene.actors[0]),
        y: clip(scene.actors[1]),
      }));
    }
    Promise.allSettled([loadCatalog('scenes', 'WickedWhims'), loadCatalog('romance', 'Romance')])
      .then(results => {
        if (controller.signal.aborted) return;
        setLoops(results.flatMap(result => result.status === 'fulfilled' ? result.value : []));
        setError(results.flatMap(result => result.status === 'rejected' ? [String(result.reason)] : []).join(' · '));
      });
    return () => controller.abort();
  }, [enabled]);
  return { loops, error };
}
