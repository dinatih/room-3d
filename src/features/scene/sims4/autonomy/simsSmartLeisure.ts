import type { AgentInstruction, InteractionSlot } from '../objects/aiTypes';
import { OccupancyManager } from '../reservations/occupancyManager';
import { getAllSmartObjects, getSmartObject } from '../objects/smartObjectRegistry';
import { getLeisureSlotPool } from '../interactions/leisureSlotPools';
import { getSlotAnimation } from '../interactions/slotInteractions';
import { getAnimationDef, getAnimationsByTags } from '../../animations/animationResolver';
import { ANIMATION_DEFINITIONS, type AnimationDefinition } from '../../animations/animationRegistry';
import { DUO_ANIMATIONS, type DuoAnimationDef } from '../../animations/duoAnimations';
import { getInterXAurigAction, INTERX_AURIG_DUOS } from '../../animations/interxAurigManifest';
import { useWeather } from '../../Weather';
import { simsNeedsShelter } from './simsComfort';
import type { SimsSmartObjectTarget } from '../interactions/simsaCommands';
import type { StudioSimId } from './simsProfiles';

const SOLO_SPOTS = new Set([
  'garden-fresh-air', 'building-b-corridor-end', 'building-b-corridor', 'building-b-garden',
  'est-neighbor-flat', 'rain-dance', 'dance-bed-east-north', 'dance-mirror-south',
]);

const interxDuos: DuoAnimationDef[] = INTERX_AURIG_DUOS.map(duo => {
  const action = getInterXAurigAction(duo.actionCode);
  if (!action) throw new Error(`Action Inter-X inconnue : ${duo.actionCode}`);
  return {
    id: duo.id, label: action.label, icon: action.icon, isCombat: action.isCombat, tags: action.tags,
    animA: `${duo.id}-p1`, animB: `${duo.id}-p2`, duration: duo.duration,
  };
});
const duoById = new Map([...DUO_ANIMATIONS, ...interxDuos].map(duo => [duo.id, duo]));
const paired = new Set([...duoById.values()].flatMap(duo => [duo.animA, duo.animB]));
const localSoloClips = ANIMATION_DEFINITIONS.filter(def => def.path.endsWith('.aurig.glb') && !paired.has(def.id));
const danceGenres: Record<string, RegExp> = {
  salsa: /-salsa-/,
  samba: /-samba-/,
  bachata: /-bachata(?:-|$)/,
  hiphop: /-hip-?hop(?:-|$)/,
  breakdance: /-breakdance-/,
  reggaeton: /-reggaeton(?:-|$)/,
  'musical-theater': /-musicaltheater$/,
  zumba: /-zumba$/,
  oriental: /-belly-?danc/,
  'dance-from-npz': /^dancedb-/,
};

function soloPool(objectId: string, slot: InteractionSlot) {
  const poolDef = getLeisureSlotPool(objectId, slot.slotId);
  const slotAnim = getSlotAnimation(objectId, slot.slotId);
  const queries = poolDef?.animationsRandom
    ? [poolDef.animationsRandom].flat()
    : [slotAnim === 'texting-while-standing' ? 'mixamo-texting-while-standing' : slotAnim!];
  return [...new Set(queries.flatMap(query => {
    const genre = danceGenres[query];
    if (genre) return localSoloClips.filter(def => def.category === 'dances' && genre.test(def.id));
    const exact = getAnimationDef(query);
    const tagged = getAnimationsByTags(query).filter(def => localSoloClips.includes(def));
    return tagged.length ? tagged : exact && localSoloClips.includes(exact) ? [exact] : [];
  }))];
}

const supported = (objectId: string, slot: InteractionSlot) =>
  slot.isDuo || SOLO_SPOTS.has(objectId) && Boolean(getSlotAnimation(objectId, slot.slotId) || getLeisureSlotPool(objectId, slot.slotId)?.animationsRandom);

export function simsSmartLeisureSlot({ objectId, slotId }: SimsSmartObjectTarget) {
  const object = getSmartObject(objectId);
  const slot = object?.slots.find(item => item.slotId === slotId);
  if (object && slot && supported(objectId, slot)) return { object, slot };
}

export const availableSimsSmartLeisureSlot = (actor: StudioSimId, { objectId, slotId }: SimsSmartObjectTarget) =>
  OccupancyManager.canUseObject(objectId, actor) && !OccupancyManager.isSlotOccupied(objectId, slotId, actor);

export function* availableSimsSmartLeisure(actor: StudioSimId, previous?: string) {
  const { enabled, rain } = useWeather.getState();
  const candidates = getAllSmartObjects().flatMap(object => {
    const slots = object.slots.filter(slot => {
      if (!supported(object.id, slot) || !availableSimsSmartLeisureSlot(actor, { objectId: object.id, slotId: slot.slotId })) return false;
      if (object.id === 'rain-dance') return enabled && rain > 0;
      const [x, y, z] = slot.offset!;
      return !simsNeedsShelter({ x, y, z });
    });
    return slots.length ? [{ object, slots }] : [];
  });
  // Tirer d’abord le lieu pour donner autant de chances aux zones à une seule place.
  const preferred = candidates.filter(({ object }) => object.id !== previous);
  const last = candidates.find(({ object }) => object.id === previous);
  for (const { object, slots } of [...drawWithoutReplacement(preferred, preferred.length), ...(last ? [last] : [])]) {
    for (const slot of drawWithoutReplacement(slots, slots.length)) {
      yield { objectId: object.id, slotId: slot.slotId, label: `${object.name} · ${slot.name}` };
    }
  }
}

export function drawWithoutReplacement<T>(pool: readonly T[], count: number): T[] {
  const drawn: T[] = [];
  let remaining: T[] = [];
  while (drawn.length < count) {
    if (!remaining.length) remaining = [...pool].filter(item => item !== drawn[drawn.length - 1] || pool.length === 1);
    drawn.push(remaining.splice(Math.floor(Math.random() * remaining.length), 1)[0]);
  }
  return drawn;
}

const soloPools = new WeakMap<InteractionSlot, AnimationDefinition[]>();

export function simsSmartSoloRoute(target: SimsSmartObjectTarget, slot: InteractionSlot): AgentInstruction[] {
  let pool = soloPools.get(slot);
  if (!pool) {
    pool = soloPool(target.objectId, slot);
    if (!pool.length) throw new Error(`Aucun clip auRig pour ${target.objectId} / ${target.slotId}`);
    soloPools.set(slot, pool);
  }
  const poolDef = getLeisureSlotPool(target.objectId, slot.slotId);
  const varied = poolDef?.repeatVariation && pool.length > 1;
  const clips = drawWithoutReplacement(pool, varied ? poolDef.repeatCount ?? 1 : 1);
  return clips.map((clip, index) => ({
    type: index ? 'WAIT' : 'USE_OBJECT',
    smartObjectId: target.objectId, slotId: target.slotId,
    animation: clip.id, rotY: (slot.rotY ?? 0) + (clip.defaultRotYOffset ?? 0),
    repeatCount: varied ? 1 : poolDef?.repeatCount ?? 1, repeatVariation: false,
    waitForAnimation: true,
  }));
}

export function simsSmartDuoClips(slot: InteractionSlot, objectId?: string) {
  const poolDef = getLeisureSlotPool(objectId, slot.slotId);
  const ids = poolDef?.duoPool;
  const pool = ids?.length ? ids.map(id => {
    const duo = duoById.get(id);
    if (!duo) throw new Error(`Duo auRig inconnu : ${id}`);
    return duo;
  }) : interxDuos.filter(duo => slot.slotId === 'massage'
    ? duo.tags?.includes('massage-shoulder') || duo.tags?.includes('massage-leg')
    : duo.tags?.includes('affection'));
  if (!pool.length) throw new Error(`Aucun duo auRig pour ${slot.slotId}`);
  return drawWithoutReplacement(pool, poolDef?.duoCount ?? 1);
}
