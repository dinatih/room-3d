import { LoopOnce, type AnimationAction, type AnimationClip, type AnimationMixer } from 'three';
import type { SimInstruction } from '../objects/types';
import { furnitureObstacles } from '../routing/obstacles';
import { ReservationHandler } from '../reservations/reservationHandler';
import { getObjectDefinition } from '../objects/definitionManager';
import { fitBathClip, fitShowerTransition } from '../../animations/postureTransition';
import {
  SIMS4_BATH_POOL,
  SIMS4_BATH_START,
  SIMS4_BATH_STOP,
  SIMS4_CLEAN_SINK_LOOPS,
  SIMS4_CLEAN_SINK_START,
  SIMS4_CLEAN_SINK_STOP,
  SIMS4_COMPUTER_STAND_POOL,
  SIMS4_COMPUTER_STAND_START,
  SIMS4_COMPUTER_STAND_STOP,
  SIMS4_EAT_PLATE_BITES,
  SIMS4_EAT_PLATE_IDLES,
  SIMS4_EAT_PLATE_POOL,
  SIMS4_EAT_PLATE_REACTIONS,
  SIMS4_HOUSEHOLD,
  type Sims4EatStyle,
  SIMS4_SHAVE_VARIANTS,
  SIMS4_SHOWER_POOL,
  SIMS4_SHOWER_SHAVE_SEQUENCES,
  SIMS4_SHOWER_START,
  SIMS4_SHOWER_STOP,
  SIMS4_TEETH_LOOPS,
  SIMS4_TEETH_START,
  SIMS4_TEETH_STOP,
  SIMS4_TOILET_SEATED_POOL,
  SIMS4_TOILET_TRANSITIONS,
  SIMS4_SWEEP_LOOPS,
  SIMS4_SWEEP_START,
  SIMS4_SWEEP_STOP,
  SIMS4_VACUUM_LOOPS,
  SIMS4_VACUUM_START,
  SIMS4_VACUUM_STOP,
} from '../../../sims4-comparison/sims4HouseholdAnimations';

import type { Emotion } from '../autonomy/buffs';
import type { MealMenu } from '../autonomy/life';
import type { SimTraitId } from '../autonomy/traits';
import { SIMS_KITCHEN_RESOURCE } from '../reservations/furnitureQueue';
import { useSceneStore } from '../../store/useSceneStore';
import { cameraState } from '../../cameraState';
import { BONFIRE_OBJECT_ID } from '../../items/bonfireData';
import { FRIDGE_DOOR_DURATION } from '../../items/Fridge';
import { NINJA_DOOR_DURATION } from '../../items/NinjaSP101';
import { FREEZER_DOOR_DURATION } from '../../items/Freezer';
import { TOILET_HINGE_DURATION } from '../../items/toiletAnimation';
import {
  applyPeriodicStatChange,
  FLEXIBLE_LENGTH_INTERACTIONS,
  shouldExitNaturally,
  type FlexibleLengthKey,
  type MotiveKey,
} from '../autonomy/motives';
import { isBonfireCommand, type SimsCommand } from './commands';
import { OBJECT_ADVERTISEMENTS } from '../autonomy/autonomyScorer';
import { SIMS_CHAT_CLIP_LABELS, SIMS_CHAT_POOLS, SIMS_SEATED_CLIPS } from '../postures/seatingSocial';
import { SIMS_STANDING_SOCIAL_CLIPS } from '../postures/standingSocial';
import { pickSimsVariant, resolveSimsChatMood } from '../postures/socialMood';

const LOCATIONS = {
  bath: ['bathtub-garden', 'native-bath'],
  cleanBathtub: ['bathtub-garden', 'clean-bathtub'],
  cleanShower: ['shower', 'clean-shower'],
  cleanSink: ['cuisine-group', 'clean-sink'],
  cleanBasin: ['vasque-sdb', 'clean-basin'],
  cleanToilet: ['toilet', 'clean-toilet'],
  prepare: ['cuisine-group', 'clean-counter'],
  cleanCounter: ['cuisine-group', 'clean-counter'],
  oven: ['cuisine-group', 'cook-oven'],
  freezer: ['freezer', 'open-pick'],
  fridge: ['fridge', 'open-pick'],
  mirror: ['vasque-sdb', 'shave-makeup'],
  shaveFace: ['vasque-sdb', 'shave-makeup'],
  computer: ['desk-bollsidan-2', 'work-standing'],
  teeth: ['vasque-sdb', 'brush-teeth'],
  dryWithTowel: ['towel-rack-sdb', 'dry-with-towel'],
  applyLotion: ['mixa-bebe', 'apply-lotion'],
  toilet: ['toilet', 'use'],
  flush: ['toilet', 'flush'],
  hands: ['vasque-sdb', 'wash-hands'],
  shower: ['shower', 'shower'],
  dishes: ['cuisine-group', 'wash-dishes'],
  bonfireWarmHands: [BONFIRE_OBJECT_ID, ''],
  bonfireWarmBack: [BONFIRE_OBJECT_ID, ''],
  bonfireAddLog: [BONFIRE_OBJECT_ID, ''],
  bonfirePokeFire: [BONFIRE_OBJECT_ID, ''],
  bonfireTossTwigs: [BONFIRE_OBJECT_ID, ''],
  bonfireLight: [BONFIRE_OBJECT_ID, ''],
  bonfireExtinguish: [BONFIRE_OBJECT_ID, ''],
} as const;

function shuffleClips(clips: readonly string[]) {
  const copy = [...clips];
  for (let index = copy.length - 1; index > 0; index--) {
    const swap = Math.floor(Math.random() * (index + 1));
    [copy[index], copy[swap]] = [copy[swap], copy[index]];
  }
  return copy;
}

export type InteractionActivity = keyof typeof LOCATIONS;
export const isInteractionActivity = (activity: string): activity is InteractionActivity =>
  Object.prototype.hasOwnProperty.call(LOCATIONS, activity);
export function interactionObjectId(activity: string): string {
  return LOCATIONS[activity as InteractionActivity]?.[0] ?? activity;
}
export type InteractionStatus = InteractionActivity | 'cookMeal' | 'eat' | 'tableTalk' | 'tableListen' | 'cologne' | 'vacuum' | 'sweep';

/** Sub-steps, routine-only actions, and user-only actions excluded from standalone autonomy. */
const NON_AUTONOMOUS_INTERACTIONS: ReadonlySet<InteractionActivity> = new Set([
  'prepare', 'oven', 'freezer', 'fridge',
  'flush', 'hands',
  'shaveFace', 'teeth', 'dryWithTowel', 'applyLotion',
  'bonfireExtinguish',
]);

/** Every object interaction with an advertisement (on itself or its object) joins autonomy automatically. */
export function getAutonomousObjectInteractions(): InteractionActivity[] {
  return (Object.keys(LOCATIONS) as InteractionActivity[]).filter(activity =>
    !NON_AUTONOMOUS_INTERACTIONS.has(activity)
    && Boolean(OBJECT_ADVERTISEMENTS[activity] ?? getObjectDefinition(LOCATIONS[activity][0])?.advertisement));
}

export function isInteractionStateAllowed(activity: InteractionActivity): boolean {
  if (!isBonfireCommand(activity as SimsCommand)) return true;
  const lit = Boolean(useSceneStore.getState().extraStates.bonfireLit);
  return activity === 'bonfireLight' ? !lit : lit;
}

const INTERACTION_EVENTS: Partial<Record<InteractionActivity, {
  duration?: number;
  triggerEventKey?: string;
  triggerEventValue?: boolean;
}>> = {
  computer: { duration: 24, triggerEventKey: 'desk2-smart-action' },
  flush: { duration: 2.0, triggerEventKey: 'wc-flush', triggerEventValue: true },
  bonfireLight: { triggerEventKey: 'bonfireLit', triggerEventValue: true },
  bonfireExtinguish: { triggerEventKey: 'bonfireLit', triggerEventValue: false },
};

const ALTERNATES: Partial<Record<string, readonly string[]>> = {
  toilet: ['eglantine-toilet'],
  'vasque-sdb': ['eglantine-vasque-sdb'],
  shower: ['eglantine-shower'],
};

const BASE_OBJECTS: Record<string, string> = {
  'eglantine-toilet': 'toilet',
  'eglantine-vasque-sdb': 'vasque-sdb',
  'eglantine-shower': 'shower',
};

export const isToiletObject = (objectId?: string) => objectId === 'toilet' || objectId === 'eglantine-toilet';
const baseObjectId = (objectId: string) => BASE_OBJECTS[objectId] ?? objectId;

function isInteractionObjectAvailable(activity: InteractionActivity, objectId: string, hasShower: boolean) {
  if (!isInteractionStateAllowed(activity)) return false;
  if (objectId === 'eglantine-shower') return useSceneStore.getState().layers.neighbors;
  if (objectId === 'eglantine-toilet' || objectId === 'eglantine-vasque-sdb') {
    return useSceneStore.getState().layers.neighbors
      && [...furnitureObstacles.values()].some(obstacle => obstacle.owner === objectId);
  }
  const owner = activity === 'oven' ? 'kallax-cuisine' : activity === 'fridge' ? 'cuisine-group' : activity === 'freezer' ? 'kallax-se' : objectId;
  return activity === 'shower' || activity === 'cleanShower'
    ? hasShower
    : [...furnitureObstacles.values()].some(obstacle => obstacle.owner === owner);
}

function toiletSlotFor(activity: InteractionActivity, actor: string, defaultSlot: string, standing?: boolean) {
  const standingToilet = activity === 'toilet' && (standing ?? actor === 'dinatih');
  return { standingToilet, slot: standingToilet ? 'use-standing' : defaultSlot };
}

function pickBonfireSlot(objectId: string, actor: string): string | undefined {
  const object = getObjectDefinition(objectId);
  if (!object?.slots.length) return undefined;
  const free = object.slots.filter(slot => !ReservationHandler.isSlotOccupied(objectId, slot.slotId, actor));
  if (!free.length) return undefined;
  const pos = cameraState.positions[actor];
  if (!pos) return free[0].slotId;
  let best = free[0];
  let bestDistSq = Infinity;
  for (const slot of free) {
    const ox = slot.offset?.[0] ?? object.position[0];
    const oz = slot.offset?.[2] ?? object.position[2];
    const dSq = (ox - pos.x) ** 2 + (oz - pos.z) ** 2;
    if (dSq < bestDistSq) {
      bestDistSq = dSq;
      best = slot;
    }
  }
  return best.slotId;
}

export function pickInteractionObject(
  activity: InteractionActivity,
  actor: string,
  hasShower: boolean,
  isBusy?: (resource: string) => boolean,
  preferred?: string,
  standingToilet?: boolean,
): string {
  const [primary, defaultSlot] = LOCATIONS[activity];
  const { slot } = toiletSlotFor(activity, actor, defaultSlot, standingToilet);
  const baseCandidates = [primary, ...(ALTERNATES[primary] ?? [])];
  const candidates = preferred && baseCandidates.includes(preferred)
    ? [preferred, ...baseCandidates.filter(id => id !== preferred)]
    : baseCandidates;
  const available = candidates.filter(id => isInteractionObjectAvailable(activity, id, hasShower));
  const free = available.find(id =>
    !isBusy?.(interactionResource(activity, id, actor))
    && ReservationHandler.canUseObject(id, actor)
    && (id === BONFIRE_OBJECT_ID
      ? Boolean(pickBonfireSlot(id, actor))
      : !ReservationHandler.isSlotOccupied(id, slot, actor)));
  return free ?? available[0] ?? primary;
}

export function interactionActivityForSlot(objectId: string, slotId: string): InteractionActivity | undefined {
  const base = baseObjectId(objectId);
  if (base === BONFIRE_OBJECT_ID) return undefined;
  if (base === 'toilet' && slotId === 'use-standing') return 'toilet';
  return (Object.keys(LOCATIONS) as InteractionActivity[]).find(activity =>
    activity !== 'prepare' && activity !== 'shaveFace' && LOCATIONS[activity][0] === base && LOCATIONS[activity][1] === slotId);
}

export function interactionResource(activity: InteractionActivity, objectId: string = LOCATIONS[activity][0], actor?: string) {
  if (objectId === 'fridge') return SIMS_KITCHEN_RESOURCE;
  if (objectId === BONFIRE_OBJECT_ID && actor) return `${objectId}:${actor}`;
  return getObjectDefinition(objectId)?.exclusiveGroup ?? objectId;
}

export function interactionTarget(activity: InteractionActivity, objectId: string = LOCATIONS[activity][0]) {
  const [, slotId] = LOCATIONS[activity];
  const object = getObjectDefinition(objectId);
  const kitchenLabels: Partial<Record<InteractionActivity, string>> = {
    cleanSink: 'Évier', dishes: 'Évier', prepare: 'Plan de travail', cleanCounter: 'Plan de travail', oven: 'Four', computer: 'Ordinateur',
  };
  return { id: objectId, slotId: slotId || undefined, label: kitchenLabels[activity] ?? object?.name ?? objectId };
}

export const INTERACTION_CLIPS = [...Object.values(SIMS4_HOUSEHOLD).flat(), ...SIMS4_SHOWER_SHAVE_SEQUENCES.flat(), ...Object.values(SIMS4_SHAVE_VARIANTS), ...SIMS4_TOILET_SEATED_POOL, ...SIMS4_TOILET_TRANSITIONS,
  ...SIMS_SEATED_CLIPS, ...Object.values(SIMS_CHAT_CLIP_LABELS).flatMap(Object.keys), ...SIMS_STANDING_SOCIAL_CLIPS];

export function interactionRoute(activity: InteractionActivity, actor: string, hasShower: boolean, cookMeal = false, standing?: boolean, targetObjectId?: string): SimInstruction[] {
  const [, defaultSlot] = LOCATIONS[activity];
  const object = targetObjectId ?? pickInteractionObject(activity, actor, hasShower, undefined, undefined, standing);
  const { standingToilet, slot: toiletSlot } = toiletSlotFor(activity, actor, defaultSlot, standing);
  const slot = object === BONFIRE_OBJECT_ID ? pickBonfireSlot(object, actor) : toiletSlot;
  if (!slot) return [];
  if (!isInteractionObjectAvailable(activity, object, hasShower)) return [];
  if (!ReservationHandler.canUseObject(object, actor) || ReservationHandler.isSlotOccupied(object, slot, actor)) return [];
  const definition = getObjectDefinition(object)?.slots.find(item => item.slotId === slot);
  if (!definition) throw new Error(`Interaction Sims introuvable pour ${object}/${slot}`);
  const target = { objectId: object, slotId: slot, skipWhenUnavailable: true };
  const phase = standingToilet ? 'toiletStanding' : activity === 'cleanBasin' ? 'cleanSink' : activity === 'oven' && cookMeal ? 'cookMeal' : activity;
  const spec = INTERACTION_EVENTS[activity];
  const triggerEvents = activity !== 'flush' || object === 'toilet';
  const use: SimInstruction = {
    ...target, type: 'USE_OBJECT', rotY: definition.rotY,
    animation: SIMS4_HOUSEHOLD[phase][0],
    duration: spec?.duration,
    waitForAnimation: true, repeatCount: 1, repeatVariation: false,
    triggerEventKey: triggerEvents ? spec?.triggerEventKey : undefined,
    triggerEventValue: triggerEvents ? spec?.triggerEventValue : undefined,
  };
  if (activity === 'shower' || activity === 'cleanShower') {
    return [
      { ...target, type: 'MOVE_TO', rotY: 0 },
      use,
      { ...target, type: 'MOVE_TO', rotY: Math.PI },
    ];
  }
  if (activity === 'freezer') {
    const door = { ...target, protectedDoor: 'living' } as const;
    const hinge = { ...door, type: 'WAIT', waitForAnimation: true, duration: FREEZER_DOOR_DURATION,
      rotY: definition.rotY, triggerEventKey: 'freezer' } as const;
    return [
      { ...door, type: 'MOVE_TO' },
      { ...hinge, animation: SIMS4_HOUSEHOLD.freezerOpen[0], triggerEventValue: true },
      { ...use, protectedDoor: door.protectedDoor },
      { ...hinge, animation: SIMS4_HOUSEHOLD.freezerClose[0], triggerEventValue: false },
    ];
  }
  if (activity === 'toilet' || activity === 'cleanToilet') {
    const isMainToilet = object === 'toilet';
    const hinge = { ...target, type: 'WAIT', slotId: LOCATIONS.flush[1], animation: 'idle',
      duration: TOILET_HINGE_DURATION, rotY: Math.PI } as const;
    const raiseSeat = standingToilet || activity === 'cleanToilet';
    const sequence: SimInstruction[] = [
      { ...target, type: 'MOVE_TO' },
      { ...hinge, ...(isMainToilet ? { triggerEventKey: 'wc-lid-toggle', triggerEventValue: true } : {}) },
      ...(raiseSeat ? [{ ...hinge, ...(isMainToilet ? { triggerEventKey: 'wc-seat-toggle', triggerEventValue: true } : {}) }] : []),
      use,
      ...(raiseSeat ? [{ ...hinge, ...(isMainToilet ? { triggerEventKey: 'wc-seat-toggle', triggerEventValue: false } : {}) }] : []),
      { ...hinge, ...(isMainToilet ? { triggerEventKey: 'wc-lid-toggle', triggerEventValue: false } : {}) },
    ];
    if (activity === 'cleanToilet') return sequence;
    const preferredSink = object === 'eglantine-toilet' ? 'eglantine-vasque-sdb' : 'vasque-sdb';
    const sink = pickInteractionObject('hands', actor, hasShower, undefined, preferredSink);
    const [, washHands] = LOCATIONS.hands;
    return [
      ...sequence,
      ...interactionRoute('flush', actor, hasShower, false, undefined, object),
      { ...target, type: 'USE_OBJECT', objectId: sink, slotId: washHands,
        animation: SIMS4_HOUSEHOLD.hands[0], waitForAnimation: true, repeatCount: 1, repeatVariation: false },
    ];
  }
  return [use];
}

const APPLIANCES = {
  [SIMS4_HOUSEHOLD.fridge[0]]: { door: 'fridge', duration: FRIDGE_DOOR_DURATION,
    clips: [...SIMS4_HOUSEHOLD.fridge, ...SIMS4_HOUSEHOLD.fridgeClose] },
  [SIMS4_HOUSEHOLD.oven[0]]: { door: 'ninja', duration: NINJA_DOOR_DURATION,
    clips: [...SIMS4_HOUSEHOLD.ovenOpen, ...SIMS4_HOUSEHOLD.oven, ...SIMS4_HOUSEHOLD.ovenClose] },
  [SIMS4_HOUSEHOLD.cookMeal[0]]: { door: 'ninja', duration: NINJA_DOOR_DURATION,
    clips: [...SIMS4_HOUSEHOLD.ovenOpen, ...SIMS4_HOUSEHOLD.cookMeal, ...SIMS4_HOUSEHOLD.ovenClose] },
} as const;
type ApplianceAnimation = keyof typeof APPLIANCES;
export const FRIDGE_PICKUP_TIME = Math.max(0.6, FRIDGE_DOOR_DURATION);

const SHOWER_SHAVE_CHANCE = 0.3;

export type EatSequenceContext = {
  hungry: boolean;
  traits: readonly SimTraitId[];
  emotion: Emotion;
  menu?: MealMenu;
  stored?: boolean;
  sceneSynced?: boolean;
  isMale?: boolean;
  lonely?: boolean;
  bored?: boolean;
  upset?: boolean;
  friendship?: number;
  needs?: Record<MotiveKey, number>;
  simMinutes?: number;
  dirtyShower?: boolean;
};

const EAT_ALL_REACTIONS = [
  ...SIMS4_EAT_PLATE_REACTIONS.experimentalPositive,
  ...SIMS4_EAT_PLATE_REACTIONS.experimentalNegative,
  ...SIMS4_EAT_PLATE_REACTIONS.spicy,
] as const;

function pickEatStyle(context?: EatSequenceContext): Sims4EatStyle {
  if (!context) return 'normal';
  if (context.hungry) return 'gluttony';
  if (context.emotion === 'uncomfortable' || context.emotion === 'tense' || (context.stored && context.emotion !== 'happy')) return 'poor';
  if ((context.traits.includes('foodie') && !context.stored && context.menu === 'hot') || context.emotion === 'happy') return 'outstanding';
  if (context.traits.includes('lazy') || context.traits.includes('loner')) return 'eatSlowly';
  return 'normal';
}

function drawFromDeck(deck: { queue: string[]; last?: string }, pool: readonly string[], avoid?: string): string {
  if (!deck.queue.length) {
    deck.queue = shuffleClips(pool);
    if (deck.last && deck.queue[0] === deck.last && deck.queue.length > 1) {
      deck.queue.push(deck.queue.shift()!);
    }
  }
  if (avoid && deck.queue[0] === avoid && deck.queue.length > 1) {
    deck.queue.push(deck.queue.shift()!);
  }
  const clip = deck.queue.shift()!;
  deck.last = clip;
  return clip;
}

export function createInteractionPlayback(mixer: AnimationMixer, clips: AnimationClip[]) {
  const getClip = (name: string) => {
    const clip = clips.find(clip => clip.name === name);
    if (!clip) throw new Error(`Animation d’interaction auRig introuvable : ${name}`);
    return clip;
  };
  const makeAction = (clipName: string, loop = false) => {
    let clip = getClip(clipName);
    const bath = SIMS4_HOUSEHOLD.bath;
    const phase = bath.findIndex(name => name === clipName);
    if (phase >= 0) clip = fitBathClip(clip, phase === 0 ? 'entry' : phase === bath.length - 1 ? 'exit' : undefined);
    else if (clipName === SIMS4_SHOWER_START) clip = fitShowerTransition(clip, 'entry');
    else if (clipName === SIMS4_SHOWER_STOP) clip = fitShowerTransition(clip, 'exit');
    const action = mixer.clipAction(clip);
    if (!loop) {
      action.setLoop(LoopOnce, 1);
      action.clampWhenFinished = true;
    }
    return action;
  };
  const sequences = new Map(Object.entries(SIMS4_HOUSEHOLD).map(([name, sequence]) => [
    sequence[0] as string, { status: (name.startsWith('oven') ? 'oven'
      : name.startsWith('fridge') ? 'fridge' : name.startsWith('freezer') ? 'freezer' : name === 'toiletStanding' ? 'toilet' : name) as InteractionStatus,
    actions: name === 'computer' || name === 'bath' || name === 'shower' || name === 'toilet' || name === 'vacuum' || name === 'sweep' || name === 'eat' ? [] : (APPLIANCES[sequence[0] as ApplianceAnimation]?.clips ?? sequence).map(clip => makeAction(clip, name === 'toiletStanding')) },
  ]));
  const chatVariants = new Map<string, {
    role: 'tableTalk' | 'tableListen';
    talkPools?: Record<keyof typeof SIMS_CHAT_POOLS.tableTalk, AnimationAction[]>;
    listenPools?: Record<keyof typeof SIMS_CHAT_POOLS.tableListen, AnimationAction[]>;
    previous?: AnimationAction;
  }>([
    [SIMS4_HOUSEHOLD.tableTalk[0], {
      role: 'tableTalk',
      talkPools: Object.fromEntries(
        (Object.keys(SIMS_CHAT_POOLS.tableTalk) as Array<keyof typeof SIMS_CHAT_POOLS.tableTalk>)
          .map(key => [key, SIMS_CHAT_POOLS.tableTalk[key].map(name => makeAction(name))]),
      ) as Record<keyof typeof SIMS_CHAT_POOLS.tableTalk, AnimationAction[]>,
    }],
    [SIMS4_HOUSEHOLD.tableListen[0], {
      role: 'tableListen',
      listenPools: Object.fromEntries(
        (Object.keys(SIMS_CHAT_POOLS.tableListen) as Array<keyof typeof SIMS_CHAT_POOLS.tableListen>)
          .map(key => [key, SIMS_CHAT_POOLS.tableListen[key].map(name => makeAction(name))]),
      ) as Record<keyof typeof SIMS_CHAT_POOLS.tableListen, AnimationAction[]>,
    }],
  ]);
  const computerStartAction = makeAction(SIMS4_COMPUTER_STAND_START);
  const computerStopAction = makeAction(SIMS4_COMPUTER_STAND_STOP);
  const computerPoolActions = new Map<string, AnimationAction>(SIMS4_COMPUTER_STAND_POOL.map(clip => [clip, makeAction(clip)] as const));
  const eatPlateActions = new Map<string, AnimationAction>(SIMS4_EAT_PLATE_POOL.map(clip => [clip, makeAction(clip)] as const));
  const eatBiteDecks = new Map<Sims4EatStyle, { queue: string[]; last?: string }>(
    (Object.keys(SIMS4_EAT_PLATE_BITES) as Sims4EatStyle[]).map(style => [style, { queue: [] }]),
  );
  const eatIdleDeck: { queue: string[]; last?: string } = { queue: [] };
  const eatReactionDecks = {
    experimentalPositive: { queue: [] as string[], last: undefined as string | undefined },
    experimentalNegative: { queue: [] as string[], last: undefined as string | undefined },
    spicy: { queue: [] as string[], last: undefined as string | undefined },
    all: { queue: [] as string[], last: undefined as string | undefined },
  };
  const smellFoodClip = SIMS4_EAT_PLATE_IDLES[2];
  let lastEatReactionHotKey: 'experimentalPositive' | 'spicy' = 'spicy';
  const nextEatReaction = (style: Sims4EatStyle, context?: EatSequenceContext): string => {
    if (style === 'poor') return drawFromDeck(eatReactionDecks.experimentalNegative, SIMS4_EAT_PLATE_REACTIONS.experimentalNegative);
    if (context?.traits.includes('foodie') || (context?.menu === 'hot' && !context.stored)) {
      lastEatReactionHotKey = lastEatReactionHotKey === 'experimentalPositive' ? 'spicy' : 'experimentalPositive';
      return drawFromDeck(eatReactionDecks[lastEatReactionHotKey], SIMS4_EAT_PLATE_REACTIONS[lastEatReactionHotKey]);
    }
    return drawFromDeck(eatReactionDecks.all, EAT_ALL_REACTIONS);
  };
  const nextPlateEatSequence = (context?: EatSequenceContext): AnimationAction[] => {
    const style = pickEatStyle(context);
    const bitePool = SIMS4_EAT_PLATE_BITES[style];
    const biteDeck = eatBiteDecks.get(style)!;
    const firstBite = drawFromDeck(biteDeck, bitePool);
    if (context?.sceneSynced) return [eatPlateActions.get(firstBite)!];
    const idleClip = context?.traits.includes('foodie') && eatIdleDeck.last !== smellFoodClip
      ? (eatIdleDeck.last = smellFoodClip)
      : drawFromDeck(eatIdleDeck, SIMS4_EAT_PLATE_IDLES);
    const reactionClip = nextEatReaction(style, context);
    const lastBite = drawFromDeck(biteDeck, bitePool, firstBite);
    return [firstBite, idleClip, reactionClip, lastBite].map(clip => eatPlateActions.get(clip)!);
  };
  const bathStartAction = makeAction(SIMS4_BATH_START);
  const bathStopAction = makeAction(SIMS4_BATH_STOP);
  const bathPoolActions = new Map<string, AnimationAction>(SIMS4_BATH_POOL.map(clip => [clip, makeAction(clip)] as const));
  const showerStartAction = makeAction(SIMS4_SHOWER_START);
  const showerStopAction = makeAction(SIMS4_SHOWER_STOP);
  const showerPoolActions = new Map<string, AnimationAction>(SIMS4_SHOWER_POOL.map(clip => [clip, makeAction(clip)] as const));
  const showerShaveActionSequences = SIMS4_SHOWER_SHAVE_SEQUENCES.map(seq => seq.map(clip => makeAction(clip)));
  const teethStartAction = makeAction(SIMS4_TEETH_START);
  const teethStopAction = makeAction(SIMS4_TEETH_STOP);
  const teethLoopActions = SIMS4_TEETH_LOOPS.map(clip => makeAction(clip));
  const cleanSinkStartAction = makeAction(SIMS4_CLEAN_SINK_START);
  const cleanSinkStopAction = makeAction(SIMS4_CLEAN_SINK_STOP);
  const cleanSinkLoopActions = SIMS4_CLEAN_SINK_LOOPS.map(clip => makeAction(clip));
  const vacuumStartAction = makeAction(SIMS4_VACUUM_START);
  const vacuumStopAction = makeAction(SIMS4_VACUUM_STOP);
  const vacuumLoopActions = new Map<string, AnimationAction>(SIMS4_VACUUM_LOOPS.map(clip => [clip, makeAction(clip)] as const));
  const sweepStartAction = makeAction(SIMS4_SWEEP_START);
  const sweepStopAction = makeAction(SIMS4_SWEEP_STOP);
  const sweepLoopActions = new Map<string, AnimationAction>(SIMS4_SWEEP_LOOPS.map(clip => [clip, makeAction(clip)] as const));
  const toiletSeatedActions = new Map<string, AnimationAction>(SIMS4_TOILET_SEATED_POOL.map(clip => [clip, makeAction(clip)] as const));
  let computerDeck: string[] = [];
  let lastComputerClip: string | undefined;
  const toiletDeck: { queue: string[]; last?: string } = { queue: [] };
  const bathDeck: { queue: string[]; last?: string } = { queue: [] };
  const showerDeck: { queue: string[]; last?: string } = { queue: [] };
  const FLEXIBLE_LENGTH_BY_ANIMATION = new Map<string, FlexibleLengthKey>([
    [SIMS4_HOUSEHOLD.toilet[0], 'toilet-use-sitting'],
    [SIMS4_HOUSEHOLD.toiletStanding[0], 'toilet-use-standing'],
    [SIMS4_SHOWER_START, 'shower_TakeShower'],
    [SIMS4_BATH_START, 'bathtub_TakeBath'],
  ]);
  let flexElapsedSimMinutes = 0;
  let flexStage: 'start' | 'pool' | 'shave' | 'stop' = 'start';
  let flexAction: AnimationAction | undefined;
  let flexShaveQueue: AnimationAction[] = [];
  let flexShavePending = false;
  let flexShaveIndex = 0;
  const startFlexibleLength = (key: FlexibleLengthKey) => {
    flexElapsedSimMinutes = 0;
    flexShaveQueue = [];
    flexShaveIndex = 0;
    flexShavePending = false;
    if (key === 'toilet-use-sitting') {
      flexStage = 'pool';
      flexAction = toiletSeatedActions.get(drawFromDeck(toiletDeck, SIMS4_TOILET_SEATED_POOL))!;
      flexAction.time = 0;
    } else if (key === 'toilet-use-standing') {
      flexStage = 'pool';
      flexAction = sequences.get(SIMS4_HOUSEHOLD.toiletStanding[0])!.actions[0];
      flexAction.time = 0;
    } else if (key === 'shower_TakeShower') {
      flexStage = 'start';
      flexAction = showerStartAction;
      flexAction.time = 0;
      if (Math.random() < SHOWER_SHAVE_CHANCE) {
        flexShaveQueue = showerShaveActionSequences[Math.floor(Math.random() * showerShaveActionSequences.length)];
        flexShavePending = flexShaveQueue.length > 0;
      }
    } else {
      flexStage = 'start';
      flexAction = bathStartAction;
      flexAction.time = 0;
    }
  };
  const stepFlexibleLength = (key: FlexibleLengthKey, needs?: Record<MotiveKey, number>, simMinutes = 0, dirty = false) => {
    const spec = FLEXIBLE_LENGTH_INTERACTIONS[key];
    if (simMinutes > 0) {
      flexElapsedSimMinutes += simMinutes;
      if (needs) applyPeriodicStatChange(needs, spec, simMinutes, dirty);
    }
    const shaving = flexStage === 'shave';
    const exitReady = needs ? shouldExitNaturally(needs, spec, flexElapsedSimMinutes, shaving) : false;
    if (key === 'toilet-use-standing') {
      return { action: flexAction!, final: exitReady, exitNow: exitReady };
    }
    if (key === 'toilet-use-sitting') {
      if (flexAction!.time >= flexAction!.getClip().duration) {
        if (exitReady) return { action: flexAction!, final: true, exitNow: true };
        flexAction = toiletSeatedActions.get(drawFromDeck(toiletDeck, SIMS4_TOILET_SEATED_POOL))!;
        flexAction.time = 0;
      }
      return { action: flexAction!, final: false, exitNow: false };
    }
    const isShower = key === 'shower_TakeShower';
    const pool = isShower ? SIMS4_SHOWER_POOL : SIMS4_BATH_POOL;
    const actions = isShower ? showerPoolActions : bathPoolActions;
    const deck = isShower ? showerDeck : bathDeck;
    const stopAction = isShower ? showerStopAction : bathStopAction;
    if (flexStage === 'stop') {
      return { action: flexAction!, final: true, exitNow: false };
    }
    if (flexAction!.time >= flexAction!.getClip().duration) {
      if (flexStage === 'start') {
        flexStage = 'pool';
        flexAction = actions.get(drawFromDeck(deck, pool))!;
      } else if (flexStage === 'shave') {
        flexShaveIndex++;
        if (flexShaveIndex < flexShaveQueue.length) {
          flexAction = flexShaveQueue[flexShaveIndex];
        } else if (exitReady) {
          flexStage = 'stop';
          flexAction = stopAction;
        } else {
          flexStage = 'pool';
          flexAction = actions.get(drawFromDeck(deck, pool))!;
        }
      } else if (flexShavePending) {
        flexShavePending = false;
        flexStage = 'shave';
        flexShaveIndex = 0;
        flexAction = flexShaveQueue[0];
      } else if (exitReady) {
        flexStage = 'stop';
        flexAction = stopAction;
      } else {
        flexAction = actions.get(drawFromDeck(deck, pool))!;
      }
      flexAction.time = 0;
    }
    return { action: flexAction!, final: flexStage === 'stop', exitNow: false };
  };
  const nextComputerSequence = () => {
    const count = 3 + Math.floor(Math.random() * 3);
    const chosen: AnimationAction[] = [computerStartAction];
    for (let index = 0; index < count; index++) {
      if (!computerDeck.length) {
        computerDeck = shuffleClips(SIMS4_COMPUTER_STAND_POOL);
        if (lastComputerClip && computerDeck[0] === lastComputerClip && computerDeck.length > 1) {
          computerDeck.push(computerDeck.shift()!);
        }
      }
      const clipName = computerDeck.shift()!;
      lastComputerClip = clipName;
      chosen.push(computerPoolActions.get(clipName)!);
    }
    chosen.push(computerStopAction);
    return chosen;
  };
  let current = '';
  let chatTurn: number | undefined;
  let chatAction: AnimationAction | undefined;
  let phase = 0;
  let doorEventPhase = -1;
  return {
    getClip,
    sample(animation: string, conversationTurn?: number, eatContext?: EatSequenceContext) {
      const sequence = sequences.get(animation);
      const flexKey = FLEXIBLE_LENGTH_BY_ANIMATION.get(animation);
      if (animation !== current || conversationTurn !== chatTurn) {
        current = animation;
        chatTurn = conversationTurn;
        const chat = chatTurn === undefined ? undefined : chatVariants.get(animation);
        if (chat) {
          const mood = resolveSimsChatMood({
            emotion: eatContext?.emotion,
            friendship: eatContext?.friendship,
            lonely: eatContext?.lonely,
            bored: eatContext?.bored,
            upset: eatContext?.upset,
          });
          const pool = chat.role === 'tableTalk'
            ? chat.talkPools![mood === 'flirty' ? (eatContext?.isMale ? 'flirtyM' : 'flirtyF') : mood]
            : chat.listenPools![mood];
          chatAction = chat.previous = pickSimsVariant(pool, chat.previous);
        } else {
          chatAction = undefined;
        }
        phase = 0;
        doorEventPhase = -1;
        if (flexKey && sequence) {
          startFlexibleLength(flexKey);
          return { status: sequence.status, action: flexAction!, final: false, exitNow: false, flexibleLength: flexKey };
        }
        if (sequence && animation === SIMS4_COMPUTER_STAND_START) {
          sequence.actions = nextComputerSequence();
        }
        if (sequence && animation === SIMS4_TEETH_START) {
          const loopAction = teethLoopActions[Math.floor(Math.random() * teethLoopActions.length)];
          sequence.actions = [teethStartAction, loopAction, teethStopAction];
        }
        if (sequence && animation === SIMS4_CLEAN_SINK_START) {
          const loopAction = cleanSinkLoopActions[Math.floor(Math.random() * cleanSinkLoopActions.length)];
          sequence.actions = [cleanSinkStartAction, loopAction, cleanSinkStopAction];
        }
        if (sequence && animation === SIMS4_VACUUM_START) {
          sequence.actions = [
            vacuumStartAction,
            ...shuffleClips(SIMS4_VACUUM_LOOPS).map(clip => vacuumLoopActions.get(clip)!),
            vacuumStopAction,
          ];
        }
        if (sequence && animation === SIMS4_SWEEP_START) {
          sequence.actions = [
            sweepStartAction,
            ...shuffleClips(SIMS4_SWEEP_LOOPS).map(clip => sweepLoopActions.get(clip)!),
            sweepStopAction,
          ];
        }
        if (sequence && animation === SIMS4_HOUSEHOLD.eat[0]) {
          sequence.actions = nextPlateEatSequence(eatContext);
          sequence.actions[0].time = 0;
        }
        if (sequence) return { status: sequence.status, action: chatAction ?? sequence.actions[0], final: sequence.actions.length === 1, exitNow: false };
      }
      if (!sequence) return;
      if (chatAction) return { status: sequence.status, action: chatAction, final: true, exitNow: false };
      if (flexKey) {
        const stepped = stepFlexibleLength(
          flexKey,
          eatContext?.needs,
          eatContext?.simMinutes ?? 0,
          flexKey === 'shower_TakeShower' && Boolean(eatContext?.dirtyShower),
        );
        return { status: sequence.status, action: stepped.action, final: stepped.final, exitNow: stepped.exitNow, flexibleLength: flexKey };
      }
      const action = sequence.actions[phase];
      if (action.time >= action.getClip().duration && phase < sequence.actions.length - 1) phase++;
      return { status: sequence.status, action: sequence.actions[phase], final: phase === sequence.actions.length - 1, exitNow: false };
    },
    updateAppliance(action: AnimationAction) {
      const machine = APPLIANCES[current as ApplianceAnimation];
      if (!machine || phase === doorEventPhase) return;
      const closing = phase === machine.clips.length - 1;
      if (phase !== 0 && !closing) return;
      // The fridge starts opening during the reach for the ingredient. The door-only
      // clips settle once the moving door has reached the open or closed position.
      const time = machine.door === 'fridge' && !closing ? 0 : Math.max(0, action.getClip().duration - machine.duration);
      if (action.time < time) return;
      doorEventPhase = phase;
      useSceneStore.getState().triggerAction(machine.door, !closing);
    },
  };
}
