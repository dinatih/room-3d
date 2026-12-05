import { LoopOnce, type AnimationClip, type AnimationMixer } from 'three';
import type { AgentInstruction } from '../ai/aiTypes';
import { furnitureObstacles } from '../ai/navigation/obstacles';
import { OccupancyManager } from '../ai/occupancyManager';
import { buildSmartObjectInstructionSequence } from '../ai/smartObjectRegistry';
import { SIMS4_HOUSEHOLD, SIMS4_TOILET_TRANSITIONS } from '../../sims4-comparison/sims4HouseholdAnimations';

import { LOUNGE_DRINK_SEQUENCES } from '../../sims4-comparison/sims4LoungeDrinks';

const LOCATIONS = {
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
export type HygieneStatus = HygieneActivity | 'loungeDrink' | 'nap' | 'sunbathe' | 'flush' | 'hands';

export const HYGIENE_CLIPS = [...Object.values(SIMS4_HOUSEHOLD).flat(), ...LOUNGE_DRINK_SEQUENCES.flatMap(drink => drink.clips), ...SIMS4_TOILET_TRANSITIONS,
  'a2o_loungeChair_transStand2Relax_x', 'a2o_loungeChair_transRelax2Stand_x'];

export function hygieneRoute(activity: HygieneActivity, actor: string, hasShower: boolean): AgentInstruction[] {
  const [object, slot] = LOCATIONS[activity];
  const sofaClip = activity === 'lounge' ? SOFA_VARIANTS[Math.floor(Math.random() * SOFA_VARIANTS.length)] : undefined;
  if (activity === 'shower' ? !hasShower : ![...furnitureObstacles.values()].some(obstacle => obstacle.owner === object)) return [];
  if (OccupancyManager.isSlotOccupied(object, slot, actor)) return [];
  return buildSmartObjectInstructionSequence(object, slot, actor).map(instruction => {
    if (instruction.type !== 'USE_OBJECT') return { ...instruction, skipWhenUnavailable: true };
    const phase = instruction.slotId === 'flush' ? 'flush' : instruction.slotId === 'wash-hands' ? 'hands' : activity;
    return {
      ...instruction,
      animation: sofaClip ?? SIMS4_HOUSEHOLD[phase][0],
      waitForAnimation: phase !== 'toilet',
      repeatCount: 1,
      repeatVariation: false,
      skipWhenUnavailable: true,
    };
  });
}

export function createHygienePlayback(mixer: AnimationMixer, clips: AnimationClip[]) {
  const getClip = (name: string) => {
    const clip = clips.find(clip => clip.name === name);
    if (!clip) throw new Error(`Animation d’hygiène auRig introuvable : ${name}`);
    return clip;
  };
  const sequences = new Map([...Object.entries(SIMS4_HOUSEHOLD), ...LOUNGE_DRINK_SEQUENCES.map(drink => ['loungeDrink', drink.clips] as const)].map(([name, sequence]) => [
    sequence[0] as string, { status: (name === 'relax' ? 'lounge' : name === 'sunbatheLegUp' ? 'sunbathe' : name) as HygieneStatus, actions: sequence.map(clip => {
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
