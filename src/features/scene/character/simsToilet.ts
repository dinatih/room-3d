import type { StudioSimId } from './simsProfiles';

/** 1 virtual day = 24h (86 400 virtual s) at LIFE_MINUTES_PER_SECOND (2 min/s at x1) = 720 real s. */
export const VIRTUAL_DAY_SECONDS = 720;
export const REAL_DAY_SECONDS = 24 * 60 * 60;

/** Exact virtual time scale (720 / 86400 = 1/120) matching 12 real minutes = 24 virtual hours. */
export const TOILET_ACTION_SCALE = VIRTUAL_DAY_SECONDS / REAL_DAY_SECONDS;

/** Real human average urination (21s) adapted to virtual time (0.175s at x1). */
export const TOILET_URINATION_DURATION = 21 * TOILET_ACTION_SCALE;

/** Real human bowel movement (1 to 5 minutes) adapted to virtual time (0.5s to 2.5s at x1). */
export const TOILET_BOWEL_MIN_DURATION = 60 * TOILET_ACTION_SCALE;
export const TOILET_BOWEL_MAX_DURATION = 300 * TOILET_ACTION_SCALE;

/** Bladder evolution period in seconds at x1 (yields ~4 to 6 visits per 720s virtual day). */
export const TOILET_NEED_PERIOD = 180;

/** Minimum toilet need before Sims spontaneously head to the bathroom. */
export const TOILET_NEED_THRESHOLD = 0.7;

/** Bowel movement interval bounds on the 720s virtual day: 3/day to 3/week, mode at 1/day. */
export const BOWEL_MIN_INTERVAL = VIRTUAL_DAY_SECONDS / 3;
export const BOWEL_MODE_INTERVAL = VIRTUAL_DAY_SECONDS;
export const BOWEL_MAX_INTERVAL = (VIRTUAL_DAY_SECONDS * 7) / 3;

const INITIAL_BOWEL_FACTORS: Record<StudioSimId, number> = {
  'sims-mannequin': 0.25,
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

/** Sample a virtual bowel movement duration corresponding to 1 to 5 real minutes. */
export function sampleDefecationDuration(random: () => number = Math.random) {
  const u = Math.min(Math.max(random(), 0), 1);
  return TOILET_BOWEL_MIN_DURATION + u * (TOILET_BOWEL_MAX_DURATION - TOILET_BOWEL_MIN_DURATION);
}

/** Advance an actor's bowel countdown; returns true when a bowel movement is due. */
export function tickToiletSchedule(actor: string, elapsedSeconds: number) {
  const state = getToiletState(actor);
  state.bowelDueIn = Math.max(0, state.bowelDueIn - elapsedSeconds);
  return state.bowelDueIn <= 0;
}

export function isBowelDue(actor: string) {
  return getToiletState(actor).bowelDueIn <= 0;
}

/** Choose and record the toilet visit type and seated duration for an actor. */
export function nextToiletDuration(actor: string, random: () => number = Math.random) {
  const state = getToiletState(actor);
  if (state.bowelDueIn <= 0) {
    state.activeVisit = 'defecate';
    return sampleDefecationDuration(random);
  }
  state.activeVisit = 'urinate';
  return TOILET_URINATION_DURATION;
}

/** Finalize a completed toilet visit on flush/wash-hands without resetting prematurely on cancel. */
export function completeToiletVisit(actor: string, random: () => number = Math.random) {
  const state = getToiletState(actor);
  if (state.activeVisit === 'defecate' || state.bowelDueIn <= 0) {
    state.bowelDueIn = sampleBowelInterval(random);
  }
  state.activeVisit = undefined;
}

export function resetToiletSchedule(actor?: string) {
  if (actor !== undefined) {
    toiletStates.delete(actor);
    return;
  }
  toiletStates.clear();
}
