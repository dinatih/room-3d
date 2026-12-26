import { SIMS4_HOUSEHOLD } from '../../../sims4-comparison/sims4HouseholdAnimations';
import { asmDuration, sampleAsmState, type AsmStateMachine } from '../tuning';

export const SCENE_CLIPS = { tableTalk: 'Parler', tableListen: 'Écouter', visitDrink: 'Boire', eat: 'Manger' } as const;
export type StudioSceneClip = keyof typeof SCENE_CLIPS;
export const SCENE_PHASES = { transition: 'Transition assise', loop: 'Boucle', exit: 'Dernier geste avant de se lever' } as const;
export type StudioScenePhase = keyof typeof SCENE_PHASES;
export type StudioSceneRole = 'host' | 'guest';
export type SceneSequence = Record<StudioScenePhase, { host: StudioSceneClip; guest: StudioSceneClip; seconds: number }>;
export type SceneProp = 'cup' | 'plate';

export const DEFAULT_SCENE_SEQUENCE: SceneSequence = {
  transition: { host: 'tableTalk', guest: 'tableListen', seconds: 4 },
  loop: { host: 'tableTalk', guest: 'tableListen', seconds: 16 },
  exit: { host: 'tableListen', guest: 'tableTalk', seconds: 4 },
};
export const APERITIF_SEQUENCE: SceneSequence = {
  transition: DEFAULT_SCENE_SEQUENCE.transition,
  loop: { host: 'visitDrink', guest: 'visitDrink', seconds: 12 },
  exit: DEFAULT_SCENE_SEQUENCE.exit,
};

export function toAsm(sequence: SceneSequence): AsmStateMachine<StudioSceneRole> {
  return {
    initialState: 'transition',
    states: {
      transition: {
        id: 'transition',
        roles: {
          host: { clip: SIMS4_HOUSEHOLD[sequence.transition.host][0] },
          guest: { clip: SIMS4_HOUSEHOLD[sequence.transition.guest][0] },
        },
        durationSeconds: sequence.transition.seconds,
        loop: false,
        next: 'loop',
      },
      loop: {
        id: 'loop',
        roles: {
          host: { clip: SIMS4_HOUSEHOLD[sequence.loop.host][0] },
          guest: { clip: SIMS4_HOUSEHOLD[sequence.loop.guest][0] },
        },
        durationSeconds: sequence.loop.seconds,
        loop: true,
        next: 'exit',
      },
      exit: {
        id: 'exit',
        roles: {
          host: { clip: SIMS4_HOUSEHOLD[sequence.exit.host][0] },
          guest: { clip: SIMS4_HOUSEHOLD[sequence.exit.guest][0] },
        },
        durationSeconds: sequence.exit.seconds,
        loop: false,
      },
    },
  };
}

export function studioSequenceFrame(sequence: SceneSequence, time: number, role: StudioSceneRole) {
  return sampleAsmState(toAsm(sequence), time, role);
}

export const studioSequenceDuration = (sequence: SceneSequence) => asmDuration(toAsm(sequence));
