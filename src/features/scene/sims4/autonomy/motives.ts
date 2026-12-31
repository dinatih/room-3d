export const MOTIVE_MIN = -100;
export const MOTIVE_MAX = 100;
export const MOTIVE_SPAN = MOTIVE_MAX - MOTIVE_MIN;
export const motiveToPercent = (value: number) => Math.round(((value - MOTIVE_MIN) / MOTIVE_SPAN) * 100);
export const clampMotive = (value: number) => Math.max(MOTIVE_MIN, Math.min(MOTIVE_MAX, value));

export type MotiveKey = 'bladder' | 'hunger' | 'energy' | 'fun' | 'social' | 'hygiene';

/**
 * Exact EA Commodity definitions extracted from Steam `SimulationDeltaBuild0.package`.
 * `decayRate` is expressed in motive units per Sim minute on the [-100, +100] scale.
 */
export const COMMODITIES: Record<MotiveKey, {
  id: number;
  tuningName: string;
  label: string;
  decayRate: number;
  distressThreshold: number;
}> = {
  bladder: { id: 16652, tuningName: 'motive_Bladder', label: 'Vessie', decayRate: 0.1736, distressThreshold: -75 },
  hunger: { id: 16656, tuningName: 'motive_Hunger', label: 'Faim', decayRate: 0.2083, distressThreshold: -75 },
  energy: { id: 16654, tuningName: 'motive_Energy', label: 'Énergie', decayRate: 0.1389, distressThreshold: -75 },
  fun: { id: 16655, tuningName: 'motive_Fun', label: 'Divertissement', decayRate: 0.1488, distressThreshold: -75 },
  social: { id: 16658, tuningName: 'motive_Social', label: 'Social', decayRate: 0.0868, distressThreshold: -75 },
  hygiene: { id: 16657, tuningName: 'motive_Hygiene', label: 'Hygiène', decayRate: 0.0694, distressThreshold: -75 },
};

/**
 * EA `basic_content: flexible_length` tuning (`periodic_stat_change` + `conditional_actions`).
 * All rates are per Sim minute; `minTimeMinutes` / `maxTimeMinutes` are in Sim minutes.
 */
export interface FlexibleLengthSpec {
  id: number;
  tuningName: string;
  periodicStatChange: {
    stat: MotiveKey;
    /** Effective change per Sim minute on a clean object. */
    amount: number;
    /** Effective change per Sim minute when the object is dirty (e.g. Dirty_Dirty >= 15133). */
    dirtyAmount?: number;
  };
  conditionalActions: {
    /** Target value for `stat_based` EXIT_NATURALLY (`value_threshold`). */
    exitValue: number;
    /** `time_based.min_time` (Sim minutes) before EXIT_NATURALLY may fire. */
    minTimeMinutes: number;
    /** Optional `time_based.max_time` (Sim minutes) forcing EXIT_NATURALLY. */
    maxTimeMinutes?: number;
  };
}

export const FLEXIBLE_LENGTH_INTERACTIONS = {
  // toilet-use-sitting (14427): motive_Bladder +10 (owning_si=False) + +10 (owning_si=True); min_time=2
  'toilet-use-sitting': {
    id: 14427,
    tuningName: 'toilet-use-sitting',
    periodicStatChange: { stat: 'bladder', amount: 20 },
    conditionalActions: { exitValue: MOTIVE_MAX, minTimeMinutes: 2 },
  },
  // toilet-use-standing (14428): motive_Bladder +10 (owning_si=False) + +10 (owning_si=True); min_time=2
  'toilet-use-standing': {
    id: 14428,
    tuningName: 'toilet-use-standing',
    periodicStatChange: { stat: 'bladder', amount: 20 },
    conditionalActions: { exitValue: MOTIVE_MAX, minTimeMinutes: 2 },
  },
  // shower_TakeShower (13950): motive_Hygiene +5.6 clean / +4 dirty; min_time=5 (+ not shaving)
  shower_TakeShower: {
    id: 13950,
    tuningName: 'shower_TakeShower',
    periodicStatChange: { stat: 'hygiene', amount: 5.6, dirtyAmount: 4 },
    conditionalActions: { exitValue: MOTIVE_MAX, minTimeMinutes: 5 },
  },
  // bathtub_TakeBath (13084) + ExitCondition_MotiveHygieneBathing (30697): motive_Hygiene +2.22; min=20, max=60
  bathtub_TakeBath: {
    id: 13084,
    tuningName: 'bathtub_TakeBath',
    periodicStatChange: { stat: 'hygiene', amount: 2.22 },
    conditionalActions: { exitValue: MOTIVE_MAX, minTimeMinutes: 20, maxTimeMinutes: 60 },
  },
} as const satisfies Record<string, FlexibleLengthSpec>;

export type FlexibleLengthKey = keyof typeof FLEXIBLE_LENGTH_INTERACTIONS;

export function applyPeriodicStatChange(
  needs: Record<MotiveKey, number>,
  spec: FlexibleLengthSpec,
  elapsedSimMinutes: number,
  dirty = false,
) {
  if (elapsedSimMinutes <= 0) return;
  const { stat, amount, dirtyAmount } = spec.periodicStatChange;
  const rate = dirty && dirtyAmount !== undefined ? dirtyAmount : amount;
  needs[stat] = clampMotive(needs[stat] + rate * elapsedSimMinutes);
}

export function shouldExitNaturally(
  needs: Record<MotiveKey, number>,
  spec: FlexibleLengthSpec,
  elapsedSimMinutes: number,
  blocked = false,
): boolean {
  if (blocked) return false;
  const { stat } = spec.periodicStatChange;
  const { exitValue, minTimeMinutes, maxTimeMinutes } = spec.conditionalActions;
  if (maxTimeMinutes !== undefined && elapsedSimMinutes >= maxTimeMinutes) return true;
  return elapsedSimMinutes >= minTimeMinutes && needs[stat] >= exitValue;
}
