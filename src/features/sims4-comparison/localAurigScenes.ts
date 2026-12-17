import { DUO_ANIMATIONS, type DuoAnimationDef } from '../scene/animations/duoAnimations';
import { MILEY_HUG_DEFINITIONS } from '../scene/animations/mileyHugManifest';
import { MOYO_YOGA_DEFINITIONS } from '../scene/animations/moyoYogaManifest';
import type { AnimationDefinition } from '../scene/animations/animationRegistry';
import type { Sims4MultiActorLoop } from './sims4MultiActors';
import type { Sims4CatalogClip } from './sims4Types';
import type { LocalDuoScene } from './wickedWhimsScenes';

const TARGET_FPS = 30;

function cleanLabel(def: AnimationDefinition): string {
  return (def.label ?? def.id)
    .replace(/^(?:\[MILEY\]\s*|Yoga\s*·\s*)/i, '')
    .replace(/\s*\(\d+f\s*\/[^)]+\)$/, '');
}

function mileyMeta(def: AnimationDefinition): { category: string; source: string } {
  if (def.category === 'combat') {
    return { category: 'Combat', source: def.id.startsWith('miley-armature-') ? 'Miley · Combat' : 'Mixamo · Combat' };
  }
  if (def.category === 'dances' || def.category === 'sports_fitness') {
    return { category: 'Dance', source: 'Miley · Danse mocap' };
  }
  if (def.id.startsWith('miley-armature-')) {
    return { category: 'Romance', source: 'Miley · Câlin & Baiser' };
  }
  return { category: 'Romance', source: 'Mixamo · Baiser' };
}

function soloLoop(def: AnimationDefinition, category: string, source: string): Sims4MultiActorLoop {
  const displayName = cleanLabel(def);
  const ticks = Math.max(1, Math.round(def.duration * TARGET_FPS));
  const scene: LocalDuoScene = {
    id: def.id,
    label: displayName,
    sourcePackage: source,
    duration: def.duration,
    actors: [{
      id: 0,
      asset: def.id,
      clip: def.id,
      duration: def.duration,
      ticks,
      position: [0, 0, 0],
      yaw: def.defaultRotYOffset ?? 0,
    }],
    locations: [],
    objectClip: null,
    props: [],
  };
  const x: Sims4CatalogClip = {
    name: def.id,
    displayName,
    prefix: 'a',
    category,
    source,
    duration: def.duration,
    ticks,
    actorClipNames: [def.id, ...(def.aliases ?? [])],
  };
  return { x, label: displayName, scene };
}

function duoLoop(duo: DuoAnimationDef): Sims4MultiActorLoop {
  const category = duo.isCombat ? 'Combat' : duo.tags?.includes('dance') ? 'Dance' : 'Romance';
  const source = 'Miley & Mixamo · Duos';
  const ticks = Math.max(1, Math.round(duo.duration * TARGET_FPS));
  const offsetB = duo.offsetB ?? [0, 0, 0];
  const rotB = duo.rotB ?? 0;
  const scene: LocalDuoScene = {
    id: `duo-${duo.id}`,
    label: duo.label,
    sourcePackage: source,
    duration: duo.duration,
    actors: [
      { id: 0, asset: duo.animA, clip: duo.animA, duration: duo.duration, ticks, position: [0, 0, 0], yaw: 0 },
      { id: 1, asset: duo.animB, clip: duo.animB, duration: duo.duration, ticks, position: [...offsetB], yaw: rotB },
    ],
    locations: [],
    objectClip: null,
    props: [],
  };
  const x: Sims4CatalogClip = {
    name: duo.animA,
    displayName: `${duo.icon} ${duo.label}`,
    prefix: 'a2a',
    category,
    source,
    duration: duo.duration,
    ticks,
    sceneId: scene.id,
    actorClipNames: [duo.id, duo.animA, duo.animB],
  };
  const y: Sims4CatalogClip = {
    name: duo.animB,
    displayName: `${duo.icon} ${duo.label}`,
    prefix: 'a2a',
    category,
    source,
    duration: duo.duration,
    ticks,
  };
  return { x, y, label: `${duo.icon} ${duo.label}`, scene };
}

/**
 * Exposes locally converted auRig packs (MOYO yoga, Miley dances/hugs, Mixamo kisses, and Miley/Mixamo duos)
 * in the Sims 4 comparison catalog and Astra Duo page.
 */
export function listLocalAurigLoops(): Sims4MultiActorLoop[] {
  const duos = DUO_ANIMATIONS.map(duoLoop);
  const pairedClips = new Set(DUO_ANIMATIONS.flatMap(duo => [duo.animA, duo.animB]));
  const miley = MILEY_HUG_DEFINITIONS.filter(def => !pairedClips.has(def.id)).map(def => {
    const { category, source } = mileyMeta(def);
    return soloLoop(def, category, source);
  });
  const yoga = MOYO_YOGA_DEFINITIONS.map(def => soloLoop(def, 'Yoga', 'MOYO · Yoga mocap'));
  return [...duos, ...miley, ...yoga];
}
