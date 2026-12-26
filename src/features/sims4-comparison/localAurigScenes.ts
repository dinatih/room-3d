import { ACCAD_SSM_AURIG_DEFINITIONS } from '../scene/animations/accadSsmAurigManifest';
import { ALONEIMATION_AURIG_DEFINITIONS } from '../scene/animations/aloneimationAurigManifest';
import { CMU_AURIG_DEFINITIONS } from '../scene/animations/cmuAurigManifest';
import { DANCEDB_AURIG_DEFINITIONS } from '../scene/animations/dancedbAurigManifest';
import { MULTI_ACTOR_ANIMATIONS, type MultiActorAnimationDef } from '../scene/animations/multiActorAnimations';
import { FAB_AURIG_DEFINITIONS } from '../scene/animations/fabAurigManifest';
import {
  INTERX_AURIG_MULTI_ACTORS,
  getInterXAurigAction,
  type InterXAurigMultiActorEntry,
} from '../scene/animations/interxAurigManifest';
import { MILEY_HUG_DEFINITIONS } from '../scene/animations/mileyHugManifest';
import { MIXAMO_ALL_AURIG_DEFINITIONS } from '../scene/animations/mixamoAllAurigManifest';
import { MOYO_YOGA_DEFINITIONS } from '../scene/animations/moyoYogaManifest';
import { OTHERS_AURIG_DEFINITIONS } from '../scene/animations/othersAurigManifest';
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

function interxCategory(isCombat: boolean, rawCategory: string): string {
  if (isCombat) return 'Combat';
  if (rawCategory === 'dances') return 'Dance';
  if (rawCategory === 'emotes_gestures') return 'Romance';
  return 'Social';
}

function interxMultiActorLoop(multiActor: InterXAurigMultiActorEntry): Sims4MultiActorLoop {
  const action = getInterXAurigAction(multiActor.actionCode);
  const category = interxCategory(Boolean(action?.isCombat), action?.category ?? 'interactions');
  const source = 'Inter-X · MultiActors';
  const icon = action?.icon ?? '👥';
  const actionLabel = action?.label ?? multiActor.actionCode;
  const label = `${icon} ${actionLabel} · ${multiActor.recording}`;
  const ticks = Math.max(1, Math.round(multiActor.duration * TARGET_FPS));
  const p1Id = `${multiActor.id}-p1`;
  const p2Id = `${multiActor.id}-p2`;
  const scene: LocalMultiActorScene = {
    id: multiActor.id,
    label,
    sourcePackage: source,
    duration: multiActor.duration,
    actors: [
      { id: 0, asset: p1Id, clip: p1Id, duration: multiActor.duration, ticks, position: [0, 0, 0], yaw: 0 },
      { id: 1, asset: p2Id, clip: p2Id, duration: multiActor.duration, ticks, position: [0, 0, 0], yaw: 0 },
    ],
    locations: [],
    objectClip: null,
    props: [],
  };
  const x: Sims4CatalogClip = {
    name: p1Id,
    displayName: label,
    prefix: 'a2a',
    category,
    source,
    duration: multiActor.duration,
    ticks,
    sceneId: scene.id,
    actorClipNames: [multiActor.id, p1Id, p2Id, multiActor.recording, action?.key ?? '', actionLabel, ...multiActor.tags].filter(Boolean),
  };
  const y: Sims4CatalogClip = {
    name: p2Id,
    displayName: label,
    prefix: 'a2a',
    category,
    source,
    duration: multiActor.duration,
    ticks,
  };
  return { x, y, label, scene };
}

function dancedbCategory(def: AnimationDefinition): string {
  if (def.category === 'combat') return 'Combat';
  if (def.category === 'emotes_gestures') return 'Romance';
  return 'Dance';
}

function fabCategory(def: AnimationDefinition): string {
  if (def.category === 'combat') return 'Combat';
  if (def.category === 'dances') return 'Dance';
  if (def.category === 'emotes_gestures') return 'Romance';
  return 'Social';
}

function cmuCategory(def: AnimationDefinition): string {
  if (def.category === 'combat') return 'Combat';
  if (def.category === 'sports_fitness') return 'Sport';
  if (def.category === 'emotes_gestures') return 'Dance';
  return 'Social';
}

function extraPackCategory(def: AnimationDefinition): string {
  if (def.category === 'combat') return 'Combat';
  if (def.category === 'dances') return 'Dance';
  if (def.category === 'sports_fitness') return 'Sport';
  if (def.category === 'emotes_gestures') return 'Romance';
  return 'Social';
}

const localMultiActors = MULTI_ACTOR_ANIMATIONS.map(multiActorLoop);
const interxMultiActors = INTERX_AURIG_MULTI_ACTORS.map(interxMultiActorLoop);

export function listLocalAurigMultiActors() {
  return [...localMultiActors, ...interxMultiActors];
}

/**
 * Exposes locally converted auRig packs (MOYO yoga, Miley dances/hugs/combat, Mixamo multiActors & catalog,
 * Inter-X multiActors, Fab / ActorCore, DanceDB, CMU, and Aloneimation) in the Sims 4 comparison catalog and Astra Multi-acteurs page.
 */
export function listLocalAurigLoops(): Sims4MultiActorLoop[] {
  const pairedClips = new Set(MULTI_ACTOR_ANIMATIONS.flatMap(multiActor => [multiActor.animA, multiActor.animB]));
  const miley = MILEY_HUG_DEFINITIONS.filter(def => !pairedClips.has(def.id)).map(def => {
    const { category, source } = mileyMeta(def);
    return soloLoop(def, category, source);
  });
  const yoga = MOYO_YOGA_DEFINITIONS.map(def => soloLoop(def, 'Yoga', 'MOYO · Yoga mocap'));
  const fab = FAB_AURIG_DEFINITIONS.map(def => soloLoop(def, fabCategory(def), 'Fab / ActorCore'));
  const dancedb = DANCEDB_AURIG_DEFINITIONS.map(def => soloLoop(def, dancedbCategory(def), 'DanceDB · Mocap'));
  const cmu = CMU_AURIG_DEFINITIONS.map(def => soloLoop(def, cmuCategory(def), 'CMU · Mocap'));
  const aloneimation = ALONEIMATION_AURIG_DEFINITIONS.map(def => soloLoop(def, extraPackCategory(def), 'Aloneimation · Free Fire'));
  const mixamoAll = MIXAMO_ALL_AURIG_DEFINITIONS.map(def => soloLoop(def, extraPackCategory(def), 'Mixamo · Solo'));
  const others = OTHERS_AURIG_DEFINITIONS.map(def => soloLoop(def, extraPackCategory(def), 'Autres · Signatures'));
  const accadSsm = ACCAD_SSM_AURIG_DEFINITIONS.map(def =>
    soloLoop(def, extraPackCategory(def), def.id === 'soccer-dribble-kick' ? 'SSM · Mocap' : 'ACCAD · Mocap'),
  );
  return [...localMultiActors, ...miley, ...yoga, ...interxMultiActors, ...fab, ...dancedb, ...cmu, ...aloneimation, ...mixamoAll, ...others, ...accadSsm];
}
