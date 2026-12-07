import { SIMS4_HOUSEHOLD } from '../../sims4-comparison/sims4HouseholdAnimations';

export const SCENE_CLIPS = { tableTalk: 'Parler', tableListen: 'Écouter', visitDrink: 'Boire', eat: 'Manger' } as const;
export type StudioSceneClip = keyof typeof SCENE_CLIPS;
export const SCENE_PHASES = { transition: 'Transition assise', loop: 'Boucle', exit: 'Dernier geste avant de se lever' } as const;
export type StudioScenePhase = keyof typeof SCENE_PHASES;
export type StudioSceneSequence = Record<StudioScenePhase, { host: StudioSceneClip; guest: StudioSceneClip; seconds: number }>;
export type StudioSceneProp = 'cup' | 'plate';

export const DEFAULT_STUDIO_SEQUENCE: StudioSceneSequence = {
  transition: { host: 'tableTalk', guest: 'tableListen', seconds: 4 },
  loop: { host: 'tableTalk', guest: 'tableListen', seconds: 16 },
  exit: { host: 'tableListen', guest: 'tableTalk', seconds: 4 },
};
export const APERITIF_SEQUENCE: StudioSceneSequence = {
  transition: DEFAULT_STUDIO_SEQUENCE.transition,
  loop: { host: 'visitDrink', guest: 'visitDrink', seconds: 12 },
  exit: DEFAULT_STUDIO_SEQUENCE.exit,
};

export function studioSequenceFrame(sequence: StudioSceneSequence, time: number, role: 'host' | 'guest') {
  const { transition, loop, exit } = sequence;
  const phase = time < transition.seconds ? transition : time < transition.seconds + loop.seconds ? loop : exit;
  const origin = phase === transition ? 0 : phase === loop ? transition.seconds : transition.seconds + loop.seconds;
  return { animation: SIMS4_HOUSEHOLD[phase[role]][0], time: time - origin, loop: phase === loop };
}

export const studioSequenceDuration = ({ transition, loop, exit }: StudioSceneSequence) => transition.seconds + loop.seconds + exit.seconds;
