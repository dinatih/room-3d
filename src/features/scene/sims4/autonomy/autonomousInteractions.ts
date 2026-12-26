import type { SimInstruction, InteractionSlot } from '../objects/types';
import { ReservationHandler } from '../reservations/reservationHandler';
import { getAllObjectDefinitions, getObjectDefinition } from '../objects/definitionManager';
import { getAffordancePool } from '../interactions/affordancePools';
import { getSlotAnimation } from '../interactions/slotInteractions';
import { getAnimationDef, getAnimationsByTags } from '../../animations/animationResolver';
import { ANIMATION_DEFINITIONS, type AnimationDefinition } from '../../animations/animationRegistry';
import { MULTI_ACTOR_ANIMATIONS, type MultiActorAnimationDef } from '../../animations/multiActorAnimations';
import { getInterXAurigAction, INTERX_AURIG_MULTI_ACTORS } from '../../animations/interxAurigManifest';
import { useWeather } from '../../Weather';
import { simsNeedsShelter } from './weatherShelter';
import type { ObjectSlotTarget } from '../interactions/commands';
import type { SimId } from './simInfo';

const SOLO_SPOTS = new Set([
  'garden-fresh-air', 'building-b-corridor-end', 'building-b-corridor', 'building-b-garden',
  'est-neighbor-flat', 'rain-dance', 'dance-bed-east-north', 'dance-mirror-south',
]);

const interxMultiActors: MultiActorAnimationDef[] = INTERX_AURIG_MULTI_ACTORS.map(multiActor => {
  const action = getInterXAurigAction(multiActor.actionCode);
  if (!action) throw new Error(`Action Inter-X inconnue : ${multiActor.actionCode}`);
  return {
    id: multiActor.id, label: action.label, icon: action.icon, isCombat: action.isCombat, tags: action.tags,
    animA: `${multiActor.id}-p1`, animB: `${multiActor.id}-p2`, duration: multiActor.duration,
  };
});
const multiActorById = new Map([...MULTI_ACTOR_ANIMATIONS, ...interxMultiActors].map(multiActor => [multiActor.id, multiActor]));
const paired = new Set([...multiActorById.values()].flatMap(multiActor => [multiActor.animA, multiActor.animB]));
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
  const poolDef = getAffordancePool(objectId, slot.slotId);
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
  slot.isMultiActor || SOLO_SPOTS.has(objectId) && Boolean(getSlotAnimation(objectId, slot.slotId) || getAffordancePool(objectId, slot.slotId)?.animationsRandom);

export function autonomousAffordance({ objectId, slotId }: ObjectSlotTarget) {
  const object = getObjectDefinition(objectId);
  const slot = object?.slots.find(item => item.slotId === slotId);
  if (object && slot && supported(objectId, slot)) return { object, slot };
}

export const isAffordanceAvailable = (actor: SimId, { objectId, slotId }: ObjectSlotTarget) =>
  ReservationHandler.canUseObject(objectId, actor) && !ReservationHandler.isSlotOccupied(objectId, slotId, actor);

export function* availableAutonomousInteractions(actor: SimId, previous?: string) {
  const { enabled, rain } = useWeather.getState();
  const candidates = getAllObjectDefinitions().flatMap(object => {
    const slots = object.slots.filter(slot => {
      if (!supported(object.id, slot) || !isAffordanceAvailable(actor, { objectId: object.id, slotId: slot.slotId })) return false;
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

export function autonomousSoloRoute(target: ObjectSlotTarget, slot: InteractionSlot): SimInstruction[] {
  let pool = soloPools.get(slot);
  if (!pool) {
    pool = soloPool(target.objectId, slot);
    if (!pool.length) throw new Error(`Aucun clip auRig pour ${target.objectId} / ${target.slotId}`);
    soloPools.set(slot, pool);
  }
  const poolDef = getAffordancePool(target.objectId, slot.slotId);
  const varied = poolDef?.repeatVariation && pool.length > 1;
  const clips = drawWithoutReplacement(pool, varied ? poolDef.repeatCount ?? 1 : 1);
  return clips.map((clip, index) => ({
    type: index ? 'WAIT' : 'USE_OBJECT',
    objectId: target.objectId, slotId: target.slotId,
    animation: clip.id, rotY: (slot.rotY ?? 0) + (clip.defaultRotYOffset ?? 0),
    repeatCount: varied ? 1 : poolDef?.repeatCount ?? 1, repeatVariation: false,
    waitForAnimation: true,
  }));
}

export function autonomousMultiActorClips(slot: InteractionSlot, objectId?: string) {
  const poolDef = getAffordancePool(objectId, slot.slotId);
  const ids = poolDef?.multiActorPool;
  const pool = ids?.length ? ids.map(id => {
    const multiActor = multiActorById.get(id);
    if (!multiActor) throw new Error(`Multi-acteurs auRig inconnu : ${id}`);
    return multiActor;
  }) : interxMultiActors.filter(multiActor => slot.slotId === 'massage'
    ? multiActor.tags?.includes('massage-shoulder') || multiActor.tags?.includes('massage-leg')
    : multiActor.tags?.includes('affection'));
  if (!pool.length) throw new Error(`Aucune scène multi-acteurs auRig pour ${slot.slotId}`);
  return drawWithoutReplacement(pool, poolDef?.multiActorCount ?? 1);
}
