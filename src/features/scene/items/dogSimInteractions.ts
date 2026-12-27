import { getAurigClipUrl } from '../sims4/assetPaths';
import type { SimId } from '../sims4/autonomy/simInfo';
import type { DogAction } from './dogLifeClips';
import type { StudioDogId } from '../../sims4-comparison/sims4DogTypes';

export const DOG_SIM_INTERACTIONS = {
  pet: {
    label: 'Caresser (avec le Sim)',
    simClip: 'a2al_soc_T_Pet_x',
    dogAction: 'simPet' as DogAction,
    dogClip: 'a2al_soc_T_Pet_y',
    distanceCm: 49.2,
    duration: 8.833,
  },
  treat: {
    label: 'Donner une friandise (avec le Sim)',
    simClip: 'a2al_soc_T_giveTreat_x',
    dogAction: 'simTreat' as DogAction,
    dogClip: 'a2al_soc_T_giveTreat_y',
    distanceCm: 100,
    duration: 7.0,
  },
  sniffHand: {
    label: 'Renifler la main (avec le Sim)',
    simClip: 'a2al_soc_T_friendly_sniffHand_x',
    dogAction: 'simSniffHand' as DogAction,
    dogClip: 'a2al_soc_T_friendly_sniffHand_y',
    distanceCm: 105,
    duration: 6.0,
  },
  shakePaw: {
    label: 'Donner la patte (avec le Sim)',
    simClip: 'a2al_tricksAndTraining_shake_succeed_x',
    dogAction: 'simShakePaw' as DogAction,
    dogClip: 'a2al_tricksAndTraining_shake_succeed_y',
    distanceCm: 69.9,
    duration: 4.7,
  },
  nuzzle: {
    label: 'Câlin / museau (avec le Sim)',
    simClip: 'al2a_soc_T_Nuzzle_y',
    dogAction: 'simNuzzle' as DogAction,
    dogClip: 'al2a_soc_T_Nuzzle_x',
    distanceCm: 40,
    duration: 6.7,
  },
} as const;

export type DogSimInteractionKind = keyof typeof DOG_SIM_INTERACTIONS;

export const DOG_SIM_CLIP_URLS = Object.values(DOG_SIM_INTERACTIONS).map(spec => getAurigClipUrl(spec.simClip));

export interface DogSimSession {
  kind: DogSimInteractionKind;
  dogId: StudioDogId;
  simId: SimId;
  phase: 'approaching' | 'playing';
  dogX: number;
  dogY: number;
  dogZ: number;
  dogYaw: number;
  simTargetX: number;
  simTargetZ: number;
  simYaw: number;
  time: number;
  duration: number;
  dogStarted: boolean;
  simStarted: boolean;
  simRouting: boolean;
}

class DogSimSessionStore {
  current: DogSimSession | null = null;

  start(kind: DogSimInteractionKind, dogId: StudioDogId, simId: SimId, dogPos: { x: number; y: number; z: number }, dogYaw: number): DogSimSession {
    const spec = DOG_SIM_INTERACTIONS[kind];
    const simTargetX = dogPos.x + Math.sin(dogYaw) * spec.distanceCm;
    const simTargetZ = dogPos.z + Math.cos(dogYaw) * spec.distanceCm;
    const session: DogSimSession = {
      kind,
      dogId,
      simId,
      phase: 'approaching',
      dogX: dogPos.x,
      dogY: dogPos.y,
      dogZ: dogPos.z,
      dogYaw,
      simTargetX,
      simTargetZ,
      simYaw: dogYaw + Math.PI,
      time: 0,
      duration: spec.duration,
      dogStarted: false,
      simStarted: false,
      simRouting: false,
    };
    this.current = session;
    return session;
  }

  beginPlaying(): void {
    if (!this.current || this.current.phase === 'playing') return;
    this.current.phase = 'playing';
    this.current.time = 0;
  }

  cancel(dogId: StudioDogId): void {
    if (this.current?.dogId === dogId) this.current = null;
  }
}

export const dogSimSession = new DogSimSessionStore();
