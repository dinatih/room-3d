import { ALONEIMATION_AURIG_DEFINITIONS } from '../scene/animations/aloneimationAurigManifest';
import { DANCEDB_AURIG_DEFINITIONS } from '../scene/animations/dancedbAurigManifest';
import { MULTI_ACTOR_ANIMATIONS, type MultiActorAnimationDef } from '../scene/animations/multiActorAnimations';
import { MOYO_YOGA_DEFINITIONS } from '../scene/animations/moyoYogaManifest';
import type { AnimationDefinition } from '../scene/animations/animationRegistry';
import type { Sims4MultiActorLoop } from './sims4MultiActors';
import type { Sims4CatalogClip } from './sims4Types';
import type { LocalMultiActorScene } from './wickedWhimsScenes';

const TARGET_FPS = 30;

function cleanLabel(def: AnimationDefinition): string {
  return (def.label ?? def.id)
    .replace(/^(?:\[MILEY\]\s*|Yoga\s*·\s*)/i, '')
    .replace(/\s*\(\d+f\s*\/[^)]+\)$/, '');
}

function soloLoop(def: AnimationDefinition, category: string, source: string): Sims4MultiActorLoop {
  const displayName = cleanLabel(def);
  const ticks = Math.max(1, Math.round(def.duration * TARGET_FPS));
  const scene: LocalMultiActorScene = {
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

function multiActorLoop(multiActor: MultiActorAnimationDef): Sims4MultiActorLoop {
  const category = multiActor.isCombat ? 'Combat' : multiActor.tags?.includes('dance') ? 'Dance' : 'Romance';
  const isMixamo = multiActor.tags?.includes('mixamo') || (!multiActor.animA.startsWith('miley-armature-') && !multiActor.animB.startsWith('miley-armature-'));
  const source = isMixamo ? 'Mixamo · MultiActors' : 'Miley · MultiActors';
  const ticks = Math.max(1, Math.round(multiActor.duration * TARGET_FPS));
  const offsetB = multiActor.offsetB ?? [0, 0, 0];
  const rotB = multiActor.rotB ?? 0;
  const scene: LocalMultiActorScene = {
    id: `multiActor-${multiActor.id}`,
    label: multiActor.label,
    sourcePackage: source,
    duration: multiActor.duration,
    actors: [
      { id: 0, asset: multiActor.animA, clip: multiActor.animA, duration: multiActor.duration, ticks, position: [0, 0, 0], yaw: 0 },
      { id: 1, asset: multiActor.animB, clip: multiActor.animB, duration: multiActor.duration, ticks, position: [...offsetB], yaw: rotB },
    ],
    locations: [],
    objectClip: null,
    props: [],
  };
  const x: Sims4CatalogClip = {
    name: multiActor.animA,
    displayName: `${multiActor.icon} ${multiActor.label}`,
    prefix: 'a2a',
    category,
    source,
    duration: multiActor.duration,
    ticks,
    sceneId: scene.id,
    actorClipNames: [multiActor.id, multiActor.animA, multiActor.animB],
  };
  const y: Sims4CatalogClip = {
    name: multiActor.animB,
    displayName: `${multiActor.icon} ${multiActor.label}`,
    prefix: 'a2a',
    category,
    source,
    duration: multiActor.duration,
    ticks,
  };
  return { x, y, label: `${multiActor.icon} ${multiActor.label}`, scene };
}

function dancedbCategory(def: AnimationDefinition): string {
  if (def.category === 'combat') return 'Combat';
  if (def.category === 'emotes_gestures') return 'Romance';
  return 'Dance';
}

function extraPackCategory(def: AnimationDefinition): string {
  if (def.category === 'combat') return 'Combat';
  if (def.category === 'dances') return 'Dance';
  if (def.category === 'sports_fitness') return 'Sport';
  if (def.category === 'emotes_gestures') return 'Romance';
  return 'Social';
}

const localMultiActors = MULTI_ACTOR_ANIMATIONS.map(multiActorLoop);

export function listLocalAurigMultiActors() {
  return [...localMultiActors];
}

/**
 * Exposes locally converted auRig packs (MOYO yoga, Miley/Mixamo multiActors, DanceDB, and Aloneimation)
 * in the Sims 4 comparison catalog and Astra Multi-acteurs page.
 */
export function listLocalAurigLoops(): Sims4MultiActorLoop[] {
  const yoga = MOYO_YOGA_DEFINITIONS.map(def => soloLoop(def, 'Yoga', 'MOYO · Yoga mocap'));
  const dancedb = DANCEDB_AURIG_DEFINITIONS.map(def => soloLoop(def, dancedbCategory(def), 'DanceDB · Mocap'));
  const aloneimation = ALONEIMATION_AURIG_DEFINITIONS.map(def => soloLoop(def, extraPackCategory(def), 'Aloneimation · Free Fire'));
  return [...localMultiActors, ...yoga, ...dancedb, ...aloneimation];
}
