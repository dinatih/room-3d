import { LoopOnce, type AnimationAction, type AnimationClip, type AnimationMixer } from 'three';
import type { AgentInstruction } from '../ai/aiTypes';
import { furnitureObstacles } from '../ai/navigation/obstacles';
import { OccupancyManager } from '../ai/occupancyManager';
import { buildSmartObjectInstructionSequence, getSmartObject } from '../ai/smartObjectRegistry';
import { fitBathClip } from '../animations/postureTransition';
import {
  SIMS4_CLEAN_SINK_LOOPS,
  SIMS4_CLEAN_SINK_START,
  SIMS4_CLEAN_SINK_STOP,
  SIMS4_COMPUTER_STAND_POOL,
  SIMS4_COMPUTER_STAND_START,
  SIMS4_COMPUTER_STAND_STOP,
  SIMS4_HOUSEHOLD,
  SIMS4_LOUNGE_VARIATIONS,
  SIMS4_TEETH_LOOPS,
  SIMS4_TEETH_START,
  SIMS4_TEETH_STOP,
  SIMS4_TOILET_TRANSITIONS,
} from '../../sims4-comparison/sims4HouseholdAnimations';

import { LOUNGE_DRINK_SEQUENCES } from '../../sims4-comparison/sims4LoungeDrinks';

import { SIM_PROFILES, type StudioSimId } from './simsProfiles';
import { SIMS_KITCHEN_RESOURCE } from './simsFurnitureQueue';
import { useSceneStore } from '../store/useSceneStore';
import { FRIDGE_DOOR_DURATION } from '../items/Fridge';
import { NINJA_DOOR_DURATION } from '../items/NinjaSP101';
import { isBowelDue, nextToiletDuration, type ToiletVisitKind } from './simsToilet';
import { pickSimsVariant, SIMS_CHAT_CLIP_LABELS, SIMS_SEATED_CLIPS } from './simsSeatedAnimations';

const LOCATIONS = {
  bath: ['bathtub-garden', 'native-bath'],
  cleanSink: ['cuisine-group', 'clean-sink'],
  cleanBasin: ['vasque-sdb', 'clean-basin'],
  cleanToilet: ['toilet', 'clean-toilet'],
  prepare: ['cuisine-group', 'clean-counter'],
  cleanCounter: ['cuisine-group', 'clean-counter'],
  oven: ['cuisine-group', 'cook-oven'],
  freezer: ['freezer', 'open-pick'],
  fridge: ['fridge', 'open-pick'],
  mirror: ['vasque-sdb', 'shave-makeup'],
  computer: ['desk-bollsidan-2', 'work-standing'],
  lounge: ['sofa-garden-east', 'lounge'],
  teeth: ['vasque-sdb', 'brush-teeth'],
  toilet: ['toilet', 'use'],
  hands: ['vasque-sdb', 'wash-hands'],
  shower: ['shower', 'take-shower-1'],
  dishes: ['cuisine-group', 'wash-dishes'],
} as const;

const SOFA_POSES = [
  SIMS4_HOUSEHOLD.lounge[0], SIMS4_HOUSEHOLD.relax[0], SIMS4_HOUSEHOLD.nap[0],
  SIMS4_HOUSEHOLD.sunbathe[0], SIMS4_HOUSEHOLD.sunbatheLegUp[0],
  ...SIMS4_LOUNGE_VARIATIONS.map(([, clips]) => clips[0]),
];
const sofaDecks = new Map<string, { queue: string[]; last?: string }>();

function shuffleClips(clips: readonly string[]) {
  const copy = [...clips];
  for (let index = copy.length - 1; index > 0; index--) {
    const swap = Math.floor(Math.random() * (index + 1));
    [copy[index], copy[swap]] = [copy[swap], copy[index]];
  }
  return copy;
}

function nextSofaClip(actor: string) {
  let state = sofaDecks.get(actor);
  if (!state) sofaDecks.set(actor, state = { queue: [] });
  if (!state.queue.length) {
    const preferred = LOUNGE_DRINK_SEQUENCES.find(drink => drink.name === SIM_PROFILES[actor as StudioSimId]?.drink)?.clips[0];
    const poses = shuffleClips(SOFA_POSES);
    const drinks = shuffleClips(LOUNGE_DRINK_SEQUENCES.map(drink => drink.clips[0]));
    if (!state.last && preferred) {
      const index = drinks.indexOf(preferred);
      if (index > 0) [drinks[0], drinks[index]] = [drinks[index], drinks[0]];
    }
    const deck: string[] = [];
    const maxLen = Math.max(poses.length, drinks.length);
    for (let index = 0; index < maxLen; index++) {
      if (index < drinks.length) deck.push(drinks[index]);
      if (index < poses.length) deck.push(poses[index]);
    }
    if (state.last && deck[0] === state.last && deck.length > 1) {
      deck.push(deck.shift()!);
    }
    state.queue = deck;
  }
  const clip = state.queue.shift()!;
  state.last = clip;
  return clip;
}

export type InteractionActivity = keyof typeof LOCATIONS;
export type InteractionStatus = InteractionActivity | 'cookMeal' | 'eat' | 'tableTalk' | 'tableListen' | 'visitDrink' | 'loungeDrink' | 'nap' | 'sunbathe' | 'flush' | 'shaveFace' | 'cologne';

export function interactionActivityForSlot(objectId: string, slotId: string): InteractionActivity | undefined {
  if (objectId === 'toilet' && slotId === 'use-standing') return 'toilet';
  return (Object.keys(LOCATIONS) as InteractionActivity[]).find(activity =>
    activity !== 'prepare' && LOCATIONS[activity][0] === objectId && LOCATIONS[activity][1] === slotId);
}

export function interactionResource(activity: InteractionActivity) {
  const [object] = LOCATIONS[activity];
  if (object === 'fridge') return SIMS_KITCHEN_RESOURCE;
  return getSmartObject(object)?.exclusiveGroup ?? object;
}

export function interactionTarget(activity: InteractionActivity) {
  const [id, slotId] = LOCATIONS[activity];
  const object = getSmartObject(id);
  const kitchenLabels: Partial<Record<InteractionActivity, string>> = {
    cleanSink: 'Évier', dishes: 'Évier', prepare: 'Plan de travail', cleanCounter: 'Plan de travail', oven: 'Four', computer: 'Ordinateur',
  };
  return { id, slotId, label: kitchenLabels[activity] ?? object?.name ?? id };
}

export const INTERACTION_CLIPS = [...Object.values(SIMS4_HOUSEHOLD).flat(), ...LOUNGE_DRINK_SEQUENCES.flatMap(drink => drink.clips), ...SIMS4_TOILET_TRANSITIONS,
  ...new Set(SIMS4_LOUNGE_VARIATIONS.flatMap(([, clips]) => [...clips])), ...SIMS_SEATED_CLIPS, ...Object.values(SIMS_CHAT_CLIP_LABELS).flatMap(Object.keys),
  'a2o_loungeChair_transStand2Relax_x', 'a2o_loungeChair_transRelax2Stand_x'];

export function interactionRoute(activity: InteractionActivity, actor: string, hasShower: boolean, cookMeal = false, toiletVisit?: ToiletVisitKind): AgentInstruction[] {
  const [object, defaultSlot] = LOCATIONS[activity];
  const standingToilet = activity === 'toilet' && (toiletVisit === 'urinate' || (toiletVisit === undefined && actor === 'dinatih' && !isBowelDue(actor)));
  const slot = standingToilet ? 'use-standing' : defaultSlot;
  const owner = activity === 'oven' ? 'kallax-cuisine' : activity === 'fridge' ? 'cuisine-group' : activity === 'freezer' ? 'kallax-se' : object;
  if (activity === 'shower' ? !hasShower : ![...furnitureObstacles.values()].some(obstacle => obstacle.owner === owner)) return [];
  if (OccupancyManager.isSlotOccupied(object, slot, actor)) return [];
  const sofaClip = activity === 'lounge' ? nextSofaClip(actor) : undefined;
  if (activity === 'fridge' || activity === 'oven') {
    // One claim covers the entire appliance interaction, including opening and closing.
    const use = buildSmartObjectInstructionSequence(object, slot, actor).find(step => step.type === 'USE_OBJECT');
    if (!use) throw new Error(`Interaction Sims introuvable pour ${object}/${slot}`);
    return [{ ...use, animation: activity === 'fridge' ? SIMS4_HOUSEHOLD.fridge[0]
      : cookMeal ? SIMS4_HOUSEHOLD.cookMeal[0] : SIMS4_HOUSEHOLD.oven[0],
      waitForAnimation: true, repeatCount: 1, repeatVariation: false, skipWhenUnavailable: true,
      triggerEventKey: undefined, triggerEventValue: undefined }];
  }
  return buildSmartObjectInstructionSequence(object, slot, actor).flatMap((instruction): AgentInstruction[] => {
    const event = instruction.triggerEventKey;
    if (instruction.type === 'WAIT' && event === 'freezer') {
      const phase = instruction.triggerEventValue ? 'freezerOpen' : 'freezerClose';
      return [{ ...instruction, animation: SIMS4_HOUSEHOLD[phase][0], waitForAnimation: true, skipWhenUnavailable: true }];
    }
    if (instruction.type !== 'USE_OBJECT') return [{ ...instruction, skipWhenUnavailable: true }];
    const phase = instruction.slotId === 'flush' ? 'flush' : instruction.slotId === 'wash-hands' ? 'hands' : activity === 'cleanBasin' ? 'cleanSink' : activity;
    return [{
      ...instruction,
      animation: sofaClip ?? SIMS4_HOUSEHOLD[phase === 'toilet' && standingToilet ? 'toiletStanding' : phase][0],
      duration: phase === 'toilet' ? nextToiletDuration(actor, Math.random, toiletVisit) : instruction.duration,
      waitForAnimation: phase !== 'toilet',
      repeatCount: 1,
      repeatVariation: false,
      skipWhenUnavailable: true,
    }];
  });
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

export function createInteractionPlayback(mixer: AnimationMixer, clips: AnimationClip[]) {
  const getClip = (name: string) => {
    const clip = clips.find(clip => clip.name === name);
    if (!clip) throw new Error(`Animation d’interaction auRig introuvable : ${name}`);
    return clip;
  };
  const makeAction = (clipName: string, loop = false) => {
    const source = getClip(clipName);
    const bath = SIMS4_HOUSEHOLD.bath;
    const phase = bath.findIndex(name => name === clipName);
    const action = mixer.clipAction(phase < 0 ? source : fitBathClip(source,
      phase === 0 ? 'entry' : phase === bath.length - 1 ? 'exit' : undefined));
    if (!loop) {
      action.setLoop(LoopOnce, 1);
      action.clampWhenFinished = true;
    }
    return action;
  };
  const sequences = new Map([...Object.entries(SIMS4_HOUSEHOLD), ...SIMS4_LOUNGE_VARIATIONS, ...LOUNGE_DRINK_SEQUENCES.map(drink => ['loungeDrink', drink.clips] as const)].map(([name, sequence]) => [
    sequence[0] as string, { status: (name === 'relax' ? 'lounge' : name === 'sunbatheLegUp' ? 'sunbathe' : name.startsWith('oven') ? 'oven'
      : name.startsWith('fridge') ? 'fridge' : name.startsWith('freezer') ? 'freezer' : name === 'toiletStanding' ? 'toilet' : name) as InteractionStatus,
    actions: name === 'computer' ? [] : (APPLIANCES[sequence[0] as ApplianceAnimation]?.clips ?? sequence).map(clip => makeAction(clip, name === 'toilet' || name === 'toiletStanding')) },
  ]));
  const chatVariants = new Map<string, { actions: AnimationAction[]; previous?: AnimationAction }>(
    (['tableTalk', 'tableListen'] as const).map(role => {
      const base = SIMS4_HOUSEHOLD[role][0];
      return [base, { actions: [...sequences.get(base)!.actions, ...Object.keys(SIMS_CHAT_CLIP_LABELS[role]).map(name => makeAction(name))] }];
    }),
  );
  const computerStartAction = makeAction(SIMS4_COMPUTER_STAND_START);
  const computerStopAction = makeAction(SIMS4_COMPUTER_STAND_STOP);
  const computerPoolActions = new Map<string, AnimationAction>(SIMS4_COMPUTER_STAND_POOL.map(clip => [clip, makeAction(clip)] as const));
  const teethStartAction = makeAction(SIMS4_TEETH_START);
  const teethStopAction = makeAction(SIMS4_TEETH_STOP);
  const teethLoopActions = SIMS4_TEETH_LOOPS.map(clip => makeAction(clip));
  const cleanSinkStartAction = makeAction(SIMS4_CLEAN_SINK_START);
  const cleanSinkStopAction = makeAction(SIMS4_CLEAN_SINK_STOP);
  const cleanSinkLoopActions = SIMS4_CLEAN_SINK_LOOPS.map(clip => makeAction(clip));
  let computerDeck: string[] = [];
  let lastComputerClip: string | undefined;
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
    sample(animation: string, conversationTurn?: number) {
      const sequence = sequences.get(animation);
      if (animation !== current || conversationTurn !== chatTurn) {
        current = animation;
        chatTurn = conversationTurn;
        const chat = chatTurn === undefined ? undefined : chatVariants.get(animation);
        chatAction = chat ? chat.previous = pickSimsVariant(chat.actions, chat.previous) : undefined;
        phase = 0;
        doorEventPhase = -1;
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
        if (sequence) return { status: sequence.status, action: chatAction ?? sequence.actions[0], final: sequence.actions.length === 1 };
      }
      if (!sequence) return;
      if (chatAction) return { status: sequence.status, action: chatAction, final: true };
      const action = sequence.actions[phase];
      if (action.time >= action.getClip().duration && phase < sequence.actions.length - 1) phase++;
      return { status: sequence.status, action: sequence.actions[phase], final: phase === sequence.actions.length - 1 };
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
