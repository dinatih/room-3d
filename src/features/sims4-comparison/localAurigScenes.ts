import { ACCAD_SSM_AURIG_DEFINITIONS } from '../scene/animations/accadSsmAurigManifest';
import { ALONEIMATION_AURIG_DEFINITIONS } from '../scene/animations/aloneimationAurigManifest';
import { CMU_AURIG_DEFINITIONS } from '../scene/animations/cmuAurigManifest';
import { DANCEDB_AURIG_DEFINITIONS } from '../scene/animations/dancedbAurigManifest';
import { DUO_ANIMATIONS, type DuoAnimationDef } from '../scene/animations/duoAnimations';
import { FAB_AURIG_DEFINITIONS } from '../scene/animations/fabAurigManifest';
import {
  INTERX_AURIG_DUOS,
  getInterXAurigAction,
  type InterXAurigDuoEntry,
} from '../scene/animations/interxAurigManifest';
import { MILEY_HUG_DEFINITIONS } from '../scene/animations/mileyHugManifest';
import { MIXAMO_ALL_AURIG_DEFINITIONS } from '../scene/animations/mixamoAllAurigManifest';
import { MOYO_YOGA_DEFINITIONS } from '../scene/animations/moyoYogaManifest';
import { OTHERS_AURIG_DEFINITIONS } from '../scene/animations/othersAurigManifest';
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
  const isMixamo = duo.tags?.includes('mixamo') || (!duo.animA.startsWith('miley-armature-') && !duo.animB.startsWith('miley-armature-'));
  const source = isMixamo ? 'Mixamo · Duos' : 'Miley · Duos';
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

function interxCategory(isCombat: boolean, rawCategory: string): string {
  if (isCombat) return 'Combat';
  if (rawCategory === 'dances') return 'Dance';
  if (rawCategory === 'emotes_gestures') return 'Romance';
  return 'Social';
}

function interxDuoLoop(duo: InterXAurigDuoEntry): Sims4MultiActorLoop {
  const action = getInterXAurigAction(duo.actionCode);
  const category = interxCategory(Boolean(action?.isCombat), action?.category ?? 'interactions');
  const source = 'Inter-X · Duos';
  const icon = action?.icon ?? '👥';
  const actionLabel = action?.label ?? duo.actionCode;
  const label = `${icon} ${actionLabel} · ${duo.recording}`;
  const ticks = Math.max(1, Math.round(duo.duration * TARGET_FPS));
  const p1Id = `${duo.id}-p1`;
  const p2Id = `${duo.id}-p2`;
  const scene: LocalDuoScene = {
    id: duo.id,
    label,
    sourcePackage: source,
    duration: duo.duration,
    actors: [
      { id: 0, asset: p1Id, clip: p1Id, duration: duo.duration, ticks, position: [0, 0, 0], yaw: 0 },
      { id: 1, asset: p2Id, clip: p2Id, duration: duo.duration, ticks, position: [0, 0, 0], yaw: 0 },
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
    duration: duo.duration,
    ticks,
    sceneId: scene.id,
    actorClipNames: [duo.id, p1Id, p2Id, duo.recording, action?.key ?? '', actionLabel, ...duo.tags].filter(Boolean),
  };
  const y: Sims4CatalogClip = {
    name: p2Id,
    displayName: label,
    prefix: 'a2a',
    category,
    source,
    duration: duo.duration,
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

const localDuos = DUO_ANIMATIONS.map(duoLoop);
const interxDuos = INTERX_AURIG_DUOS.map(interxDuoLoop);

export function listLocalAurigDuos() {
  return [...localDuos, ...interxDuos];
}

/**
 * Exposes locally converted auRig packs (MOYO yoga, Miley dances/hugs/combat, Mixamo duos & catalog,
 * Inter-X duos, Fab / ActorCore, DanceDB, CMU, and Aloneimation) in the Sims 4 comparison catalog and Astra Duo page.
 */
export function listLocalAurigLoops(): Sims4MultiActorLoop[] {
  const pairedClips = new Set(DUO_ANIMATIONS.flatMap(duo => [duo.animA, duo.animB]));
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
  return [...localDuos, ...miley, ...yoga, ...interxDuos, ...fab, ...dancedb, ...cmu, ...aloneimation, ...mixamoAll, ...others, ...accadSsm];
}
