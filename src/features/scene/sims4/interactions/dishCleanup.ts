import type { SimInstruction } from '../objects/types';

export type DishCleanupStage = 'idle' | 'pending' | 'carrying' | 'washing';

/**
 * Post-meal Sims 4 dish cleanup: keeps the empty plate in hand while walking
 * to the kitchen sink, deposits it into the sink pile on arrival, and washes
 * right away if the sink is free (never deadlocking when multiple Sims finish).
 */
export function createSimsDishCleanup(onDeposit: () => void) {
  let stage: DishCleanupStage = 'idle';

  return {
    get active() { return stage !== 'idle'; },
    get stage(): DishCleanupStage { return stage; },
    get reason(): string | undefined {
      if (stage === 'carrying') return 'Va déposer son assiette à l’évier';
      if (stage === 'washing') return 'Lave la vaisselle';
      return undefined;
    },
    queuePlate() {
      if (stage === 'idle') stage = 'pending';
    },
    carriesPlate(step?: SimInstruction) {
      return stage === 'carrying' || (stage === 'pending' && Boolean(step));
    },
    boundary(
      reached: boolean,
      washRoute: () => SimInstruction[],
      configure: (steps: SimInstruction[]) => void,
      enabled: boolean,
      canWash: () => boolean,
    ): boolean {
      if (stage === 'idle') return false;

      if (stage === 'washing') {
        stage = 'idle';
        return false;
      }

      if (stage === 'carrying') {
        onDeposit();
        if (reached && enabled && canWash()) {
          const route = washRoute();
          if (route.length) {
            stage = 'washing';
            configure(route);
            return true;
          }
        }
        stage = 'idle';
        return false;
      }

      if (!enabled) {
        onDeposit();
        stage = 'idle';
        return false;
      }
      stage = 'carrying';
      configure([{ type: 'MOVE_TO', objectId: 'cuisine-group', slotId: 'wash-dishes' }]);
      return true;
    },
    reset() {
      if (stage === 'pending' || stage === 'carrying') onDeposit();
      stage = 'idle';
    },
  };
}
