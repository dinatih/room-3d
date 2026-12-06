import { LoopOnce, type AnimationClip, type AnimationMixer } from 'three';
import type { AgentInstruction } from '../ai/aiTypes';
import { furnitureObstacles } from '../ai/navigation/obstacles';
import { OccupancyManager } from '../ai/occupancyManager';
import { buildSmartObjectInstructionSequence } from '../ai/smartObjectRegistry';
import { SIMS4_HOUSEHOLD, SIMS4_TOILET_TRANSITIONS } from '../../sims4-comparison/sims4HouseholdAnimations';

import { LOUNGE_DRINK_SEQUENCES } from '../../sims4-comparison/sims4LoungeDrinks';

import { SIM_PROFILES, type StudioSimId } from './simsProfiles';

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
  shower: ['shower', 'take-shower-1'],
  dishes: ['cuisine-group', 'wash-dishes'],
} as const;

const SOFA_VARIANTS = [
  SIMS4_HOUSEHOLD.lounge[0], SIMS4_HOUSEHOLD.relax[0], SIMS4_HOUSEHOLD.nap[0],
  SIMS4_HOUSEHOLD.sunbathe[0], SIMS4_HOUSEHOLD.sunbatheLegUp[0],
  ...LOUNGE_DRINK_SEQUENCES.map(drink => drink.clips[0]),
];

export type HygieneActivity = keyof typeof LOCATIONS;
export type HygieneStatus = HygieneActivity | 'cookMeal' | 'eat' | 'tableTalk' | 'tableListen' | 'loungeDrink' | 'nap' | 'sunbathe' | 'flush' | 'hands';

export const HYGIENE_CLIPS = [...Object.values(SIMS4_HOUSEHOLD).flat(), ...LOUNGE_DRINK_SEQUENCES.flatMap(drink => drink.clips), ...SIMS4_TOILET_TRANSITIONS,
  'a2o_loungeChair_transStand2Relax_x', 'a2o_loungeChair_transRelax2Stand_x'];

export function hygieneRoute(activity: HygieneActivity, actor: string, hasShower: boolean): AgentInstruction[] {
  const [object, slot] = LOCATIONS[activity];
  const owner = activity === 'oven' ? 'kallax-cuisine' : activity === 'fridge' ? 'cuisine-group' : activity === 'freezer' ? 'kallax-se' : object;
  const preferred = LOUNGE_DRINK_SEQUENCES.find(drink => drink.name === SIM_PROFILES[actor as StudioSimId]?.drink);
  const variants = preferred ? [...SOFA_VARIANTS, preferred.clips[0]] : SOFA_VARIANTS;
  const sofaClip = activity === 'lounge' ? variants[Math.floor(Math.random() * variants.length)] : undefined;
  if (activity === 'shower' ? !hasShower : ![...furnitureObstacles.values()].some(obstacle => obstacle.owner === owner)) return [];
  if (OccupancyManager.isSlotOccupied(object, slot, actor)) return [];
  return buildSmartObjectInstructionSequence(object, slot, actor).flatMap((instruction): AgentInstruction[] => {
    const event = instruction.triggerEventKey;
    if (instruction.type === 'WAIT' && (event === 'ninja' || event === 'freezer' || event === 'fridge')) {
      const open = instruction.triggerEventValue;
      const phase = event === 'ninja' ? open ? 'ovenOpen' : 'ovenClose'
        : event === 'freezer' ? open ? 'freezerOpen' : 'freezerClose' : open ? undefined : 'fridgeClose';
      if (phase) return [{ ...instruction, animation: SIMS4_HOUSEHOLD[phase][0], waitForAnimation: true, skipWhenUnavailable: true }];
    }
    if (activity === 'fridge' && (instruction.animation === 'crouch-to-stand' || event === 'fridge' && instruction.triggerEventValue)) return [];
    if (instruction.type !== 'USE_OBJECT') return [{ ...instruction, skipWhenUnavailable: true }];
    const phase = instruction.slotId === 'flush' ? 'flush' : instruction.slotId === 'wash-hands' ? 'hands' : activity === 'cleanBasin' ? 'cleanSink' : activity;
    return [{
      ...instruction,
      animation: sofaClip ?? SIMS4_HOUSEHOLD[phase][0],
      waitForAnimation: phase !== 'toilet',
      // The fridge's native retrieval includes its opening gesture.
      ...(activity === 'fridge' ? { triggerEventKey: 'fridge', triggerEventValue: true } : {}),
      repeatCount: 1,
      repeatVariation: false,
      skipWhenUnavailable: true,
    }];
  });
}

export function createHygienePlayback(mixer: AnimationMixer, clips: AnimationClip[]) {
  const getClip = (name: string) => {
    const clip = clips.find(clip => clip.name === name);
    if (!clip) throw new Error(`Animation d’hygiène auRig introuvable : ${name}`);
    return clip;
  };
  const sequences = new Map([...Object.entries(SIMS4_HOUSEHOLD), ...LOUNGE_DRINK_SEQUENCES.map(drink => ['loungeDrink', drink.clips] as const)].map(([name, sequence]) => [
    sequence[0] as string, { status: (name === 'relax' ? 'lounge' : name === 'sunbatheLegUp' ? 'sunbathe' : name.startsWith('oven') ? 'oven'
      : name.startsWith('fridge') ? 'fridge' : name.startsWith('freezer') ? 'freezer' : name) as HygieneStatus, actions: sequence.map(clip => {
      const action = mixer.clipAction(getClip(clip));
      if (name !== 'toilet') {
        action.setLoop(LoopOnce, 1);
        action.clampWhenFinished = true;
      }
      return action;
    }) },
  ]));
  let current = '';
  let phase = 0;
  return {
    getClip,
    sample(animation: string) {
      const sequence = sequences.get(animation);
      if (animation !== current) {
        current = animation;
        phase = 0;
        if (sequence) return { status: sequence.status, action: sequence.actions[0], final: sequence.actions.length === 1 };
      }
      if (!sequence) return;
      const action = sequence.actions[phase];
      if (action.time >= action.getClip().duration && phase < sequence.actions.length - 1) phase++;
      return { status: sequence.status, action: sequence.actions[phase], final: phase === sequence.actions.length - 1 };
    },
  };
}
