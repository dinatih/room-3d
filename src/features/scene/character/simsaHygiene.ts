import { LoopOnce, LoopRepeat, type AnimationAction, type AnimationClip, type AnimationMixer } from 'three';
import type { AgentInstruction } from '../ai/aiTypes';
import { furnitureObstacles } from '../ai/navigation/obstacles';
import { OccupancyManager } from '../ai/occupancyManager';
import { buildSmartObjectInstructionSequence, getSmartObject } from '../ai/smartObjectRegistry';
import { SIMS4_HOUSEHOLD, SIMS4_TOILET_TRANSITIONS, SIMS_MEAL_BITES } from '../../sims4-comparison/sims4HouseholdAnimations';

import { LOUNGE_DRINK_SEQUENCES } from '../../sims4-comparison/sims4LoungeDrinks';

import { SIM_PROFILES, type StudioSimId } from './simsProfiles';
import { SIMS_KITCHEN_RESOURCE } from './simsFurnitureQueue';
import { useSceneStore } from '../store/useSceneStore';
import { FRIDGE_DOOR_DURATION } from '../items/Fridge';
import { NINJA_DOOR_DURATION } from '../items/NinjaSP101';
import { nextToiletDuration } from './simsToilet';

const LOCATIONS = {
  bath: ['bathtub-garden', 'native-bath'],
  cleanSink: ['cuisine-group', 'clean-sink'],
  cleanBasin: ['vasque-sdb', 'clean'],
  prepare: ['cuisine-group', 'clean-counter'],
  cleanCounter: ['cuisine-group', 'clean-counter'],
  oven: ['cuisine-group', 'cook-oven'],
  freezer: ['freezer', 'open-pick'],
  fridge: ['fridge', 'open-pick'],
  mirror: ['vasque-sdb', 'shave-makeup'],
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

export type HygieneActivity = keyof typeof LOCATIONS;
export type HygieneStatus = HygieneActivity | 'cookMeal' | 'eat' | 'tableTalk' | 'tableListen' | 'visitDrink' | 'loungeDrink' | 'nap' | 'sunbathe' | 'flush';

export function hygieneActivityForSlot(objectId: string, slotId: string): HygieneActivity | undefined {
  return (Object.keys(LOCATIONS) as HygieneActivity[]).find(activity =>
    activity !== 'prepare' && LOCATIONS[activity][0] === objectId && LOCATIONS[activity][1] === slotId);
}

export function hygieneResource(activity: HygieneActivity) {
  const [object] = LOCATIONS[activity];
  if (object === 'fridge') return SIMS_KITCHEN_RESOURCE;
  return getSmartObject(object)?.exclusiveGroup ?? object;
}

export function hygieneTarget(activity: HygieneActivity) {
  const [id, slotId] = LOCATIONS[activity];
  const object = getSmartObject(id);
  const kitchenLabels: Partial<Record<HygieneActivity, string>> = {
    cleanSink: 'Évier', dishes: 'Évier', prepare: 'Plan de travail', cleanCounter: 'Plan de travail', oven: 'Four',
  };
  return { id, slotId, label: kitchenLabels[activity] ?? object?.name ?? id };
}

export const HYGIENE_CLIPS = [...Object.values(SIMS4_HOUSEHOLD).flat(), ...LOUNGE_DRINK_SEQUENCES.flatMap(drink => drink.clips), ...SIMS4_TOILET_TRANSITIONS,
  'a2o_loungeChair_transStand2Relax_x', 'a2o_loungeChair_transRelax2Stand_x'];

export function hygieneRoute(activity: HygieneActivity, actor: string, hasShower: boolean, cookMeal = false): AgentInstruction[] {
  const [object, slot] = LOCATIONS[activity];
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
      animation: sofaClip ?? SIMS4_HOUSEHOLD[phase][0],
      duration: phase === 'toilet' ? nextToiletDuration(actor) : instruction.duration,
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

// Target times for the repeatable gestures, rounded up to whole animation cycles.
const GESTURE_SECONDS: Partial<Record<string, number>> = {
  [SIMS4_HOUSEHOLD.teeth[1]]: 20,
  [SIMS4_HOUSEHOLD.hands[1]]: 10,
  [SIMS4_HOUSEHOLD.dishes[1]]: 15,
  [SIMS4_HOUSEHOLD.cleanSink[1]]: 12,
  [SIMS4_HOUSEHOLD.cleanCounter[1]]: 12,
  [SIMS4_HOUSEHOLD.bath[1]]: 18,
  [SIMS4_HOUSEHOLD.shower[0]]: 12,
  [SIMS4_HOUSEHOLD.shower[1]]: 8,
  [SIMS4_HOUSEHOLD.lounge[0]]: 12,
  [SIMS4_HOUSEHOLD.relax[0]]: 12,
  [SIMS4_HOUSEHOLD.nap[1]]: 20,
  [SIMS4_HOUSEHOLD.sunbathe[1]]: 15,
  [SIMS4_HOUSEHOLD.sunbatheLegUp[1]]: 15,
};

export function createHygienePlayback(mixer: AnimationMixer, clips: AnimationClip[]) {
  const getClip = (name: string) => {
    const clip = clips.find(clip => clip.name === name);
    if (!clip) throw new Error(`Animation d’hygiène auRig introuvable : ${name}`);
    return clip;
  };
  const sequences = new Map([...Object.entries(SIMS4_HOUSEHOLD), ...LOUNGE_DRINK_SEQUENCES.map(drink => ['loungeDrink', drink.clips] as const)].map(([name, sequence]) => [
    sequence[0] as string, { status: (name === 'relax' ? 'lounge' : name === 'sunbatheLegUp' ? 'sunbathe' : name.startsWith('oven') ? 'oven'
      : name.startsWith('fridge') ? 'fridge' : name.startsWith('freezer') ? 'freezer' : name) as HygieneStatus,
    actions: (APPLIANCES[sequence[0] as ApplianceAnimation]?.clips ?? sequence).map(clip => {
      const animation = getClip(clip);
      const action = mixer.clipAction(animation);
      if (name !== 'toilet') {
        const seconds = GESTURE_SECONDS[clip];
        const repeats = name === 'eat' ? SIMS_MEAL_BITES : seconds ? Math.ceil(seconds / animation.duration) : 1;
        action.setLoop(repeats === 1 ? LoopOnce : LoopRepeat, repeats);
        action.clampWhenFinished = true;
      }
      return action;
    }) },
  ]));
  let current = '';
  let phase = 0;
  let doorEventPhase = -1;
  return {
    getClip,
    sample(animation: string) {
      const sequence = sequences.get(animation);
      if (animation !== current) {
        current = animation;
        phase = 0;
        doorEventPhase = -1;
        if (sequence) return { status: sequence.status, action: sequence.actions[0], final: sequence.actions.length === 1 };
      }
      if (!sequence) return;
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
