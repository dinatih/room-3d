import type { StudioSimId } from '../autonomy/simInfo';
import { LIFE_MINUTES_PER_SECOND } from '../../simulationTime';

/** Needs periods and saved bowel countdowns use units of two virtual minutes. */
export const MINUTES_PER_NEED_UNIT = 2;
const NEED_UNITS_PER_DAY = 24 * 60 / MINUTES_PER_NEED_UNIT;

/** Real seconds of playback per virtual second at ×1. */
export const TOILET_ACTION_SCALE = 1 / (60 * LIFE_MINUTES_PER_SECOND);

/** Average human urination (21 virtual seconds). */
export const TOILET_URINATION_DURATION = 21 * TOILET_ACTION_SCALE;

/** Human bowel movement (1 to 5 virtual minutes). */
export const TOILET_BOWEL_MIN_DURATION = 60 * TOILET_ACTION_SCALE;
export const TOILET_BOWEL_MAX_DURATION = 300 * TOILET_ACTION_SCALE;

/** Bladder evolution period in need units. */
export const TOILET_NEED_PERIOD = 180;

/** Maximum bladder motive (-100..+100) before Sims spontaneously head to the bathroom. */
export const BLADDER_NEED_THRESHOLD = -40;

/** Bowel movement intervals in need units: 3/day to 3/week, mode at 1/day. */
export const BOWEL_MIN_INTERVAL = NEED_UNITS_PER_DAY / 3;
export const BOWEL_MODE_INTERVAL = NEED_UNITS_PER_DAY;
export const BOWEL_MAX_INTERVAL = (NEED_UNITS_PER_DAY * 7) / 3;

const INITIAL_BOWEL_FACTORS: Record<StudioSimId, number> = {
  simsa: 0.5,
  dinatih: 0.6,
  'marissa-sim': 0.85,
  'rosanna-sim': 0.35,
  'delphina-sim': 0.45,
  'cha-sim': 0.65,
  'sabira-sim': 0.15,
  'sara-sim': 0.90,
  'helena-sim': 0.55,
  'lucia-sim': 0.75,
  'inyeong-sim': 0.40,
  'angelina-sim': 0.52,
  'sandra-sim': 0.62,
  'safa-sim': 0.38,
  'rajaa-sim': 0.70,
  'lgbta-sim': 0.48,
  'romana-sim': 0.58,
};

export type ToiletVisitKind = 'urinate' | 'defecate';

type ToiletState = {
  bowelDueIn: number;
  activeVisit?: ToiletVisitKind;
};

const toiletStates = new Map<string, ToiletState>();

function initialBowelDueIn(actor: string) {
  const factor = INITIAL_BOWEL_FACTORS[actor as StudioSimId] ?? 0.5;
  return BOWEL_MODE_INTERVAL * factor;
}

function getToiletState(actor: string): ToiletState {
  let state = toiletStates.get(actor);
  if (!state) {
    state = { bowelDueIn: initialBowelDueIn(actor) };
    toiletStates.set(actor, state);
  }
  return state;
}

export function bowelTimeRemaining(actor: string) {
  return getToiletState(actor).bowelDueIn;
}

export function restoreToiletSchedule(actor: string, bowelDueIn: number) {
  if (!Number.isFinite(bowelDueIn) || bowelDueIn < 0) throw new Error(`Délai des toilettes invalide pour ${actor}`);
  toiletStates.set(actor, { bowelDueIn });
}

/** Sample a bowel interval between 3/day and 3/week with peak density at 1/day. */
export function sampleBowelInterval(random: () => number = Math.random) {
  const min = BOWEL_MIN_INTERVAL;
  const mode = BOWEL_MODE_INTERVAL;
  const max = BOWEL_MAX_INTERVAL;
  const split = (mode - min) / (max - min);
  const u = Math.min(Math.max(random(), 0), 1);
  return u < split
    ? min + Math.sqrt(u * (max - min) * (mode - min))
    : max - Math.sqrt((1 - u) * (max - min) * (max - mode));
}

/** Sample the playback duration for a bowel movement of 1 to 5 virtual minutes. */
export function sampleDefecationDuration(random: () => number = Math.random) {
  const u = Math.min(Math.max(random(), 0), 1);
  return TOILET_BOWEL_MIN_DURATION + u * (TOILET_BOWEL_MAX_DURATION - TOILET_BOWEL_MIN_DURATION);
}

/** Advance an actor's bowel countdown; returns true when a bowel movement is due. */
export function tickToiletSchedule(actor: string, elapsedNeedUnits: number) {
  const state = getToiletState(actor);
  state.bowelDueIn = Math.max(0, state.bowelDueIn - elapsedNeedUnits);
  return state.bowelDueIn <= 0;
}

export function isBowelDue(actor: string) {
  return getToiletState(actor).bowelDueIn <= 0;
}

/** Choose and record the toilet visit type and duration for an actor. */
export function nextToiletDuration(actor: string, random: () => number = Math.random, kind?: ToiletVisitKind) {
  const state = getToiletState(actor);
  state.activeVisit = kind ?? (isBowelDue(actor) ? 'defecate' : 'urinate');
  return state.activeVisit === 'defecate' ? sampleDefecationDuration(random) : TOILET_URINATION_DURATION;
}

/** Finalize a completed toilet visit on flush/wash-hands without resetting prematurely on cancel. */
export function completeToiletVisit(actor: string, random: () => number = Math.random): ToiletVisitKind | undefined {
  const state = getToiletState(actor);
  const completed: ToiletVisitKind | undefined = state.activeVisit ?? (state.bowelDueIn <= 0 ? 'defecate' : undefined);
  if (completed === 'defecate') {
    state.bowelDueIn = sampleBowelInterval(random);
  }
  state.activeVisit = undefined;
  return completed;
}

export function resetToiletSchedule(actor?: string) {
  if (actor !== undefined) {
    toiletStates.delete(actor);
    return;
  }
  toiletStates.clear();
}
