import { SIMS_LABELS, type SimId } from './simInfo';
import { getSimTraits } from './traits';

export const HOUSEHOLD_SIZE = Object.keys(SIMS_LABELS).length;
const STORAGE_KEY = 'studio-sims-household';
export const FRIDGE_CAPACITY = HOUSEHOLD_SIZE * 3;
export const DAILY_GROCERY_CREDITS = HOUSEHOLD_SIZE * 2;
const GROCERY_THRESHOLD = HOUSEHOLD_SIZE;

export const VACUUM_ROOMS = [
  'living',
  'bathroom',
  'corridor',
  'west_neighbor',
  'east_neighbor',
] as const;
export type VacuumRoom = typeof VACUUM_ROOMS[number];

export const ROOM_LABELS: Readonly<Record<VacuumRoom, string>> = {
  living: 'Séjour',
  bathroom: 'Salle de bain',
  corridor: 'Couloir',
  west_neighbor: 'Studio Églantine',
  east_neighbor: 'Studio Damien',
};

export const VACUUM_ROOM_CHORES = {
  living: 'vacuumLiving',
  bathroom: 'vacuumBathroom',
  corridor: 'vacuumCorridor',
  west_neighbor: 'vacuumWestNeighbor',
  east_neighbor: 'vacuumEastNeighbor',
} as const satisfies Record<VacuumRoom, string>;
export type VacuumChore = typeof VACUUM_ROOM_CHORES[VacuumRoom];

const VACUUM_CHORE_TO_ROOM: Readonly<Record<VacuumChore, VacuumRoom>> = {
  vacuumLiving: 'living',
  vacuumBathroom: 'bathroom',
  vacuumCorridor: 'corridor',
  vacuumWestNeighbor: 'west_neighbor',
  vacuumEastNeighbor: 'east_neighbor',
};

export function isVacuumRoom(id: string | undefined): id is VacuumRoom {
  return id !== undefined && (VACUUM_ROOMS as readonly string[]).includes(id);
}

export function isVacuumChore(task: string): task is VacuumChore {
  return task in VACUUM_CHORE_TO_ROOM;
}

export function vacuumRoomForChore(task: VacuumChore): VacuumRoom {
  return VACUUM_CHORE_TO_ROOM[task];
}

export const STUDIO_VACUUM_RESOURCE = 'vacuum-cleaner';

export const VACUUM_CHORES = Object.values(VACUUM_ROOM_CHORES) as readonly VacuumChore[];

export const FIXTURE_CHORES = [
  'dishes',
  'cleanCounter',
  'cleanSink',
  'cleanBasin',
  'cleanToilet',
  'cleanBathtub',
  'cleanShower',
] as const;
export type FixtureChore = typeof FIXTURE_CHORES[number];

export const HOUSEHOLD_CHORES = [...FIXTURE_CHORES, ...VACUUM_CHORES] as const;
export type HouseholdChore = typeof HOUSEHOLD_CHORES[number];

export const DUST_MAX = 100;
export const DUST_DIRTY_THRESHOLD = 60;
export const DUST_PASSIVE_PER_MINUTE = 0.03;
export const DUST_PRESENCE_PER_MINUTE = 0.08;

export const CHORE_DIRTY_THRESHOLDS: Readonly<Record<HouseholdChore, number>> = {
  dishes: 4,
  cleanCounter: 4,
  cleanSink: 5,
  cleanBasin: 6,
  cleanToilet: 5,
  cleanBathtub: 5,
  cleanShower: 6,
  vacuumLiving: DUST_DIRTY_THRESHOLD,
  vacuumBathroom: DUST_DIRTY_THRESHOLD,
  vacuumCorridor: DUST_DIRTY_THRESHOLD,
  vacuumWestNeighbor: DUST_DIRTY_THRESHOLD,
  vacuumEastNeighbor: DUST_DIRTY_THRESHOLD,
};

export const HOUSEHOLD_CLEANING_LEAD: SimId = 'dinatih';

export function isHouseholdCleaningLead(actor: SimId): boolean {
  return actor === HOUSEHOLD_CLEANING_LEAD;
}

/** Threshold multiplier by housekeeping responsibility: lead cleans first, neat Sims on overflow, others last. */
export function choreThresholdMultiplier(actor: SimId, leadSleeping = false): number {
  if (isHouseholdCleaningLead(actor) || leadSleeping) return 1;
  return getSimTraits(actor).includes('neat') ? 1.5 : 2;
}

export function effectiveChoreThreshold(task: HouseholdChore, actor: SimId, leadSleeping = false): number {
  const scaled = Math.ceil(CHORE_DIRTY_THRESHOLDS[task] * choreThresholdMultiplier(actor, leadSleeping));
  return isVacuumChore(task) ? Math.min(DUST_MAX, scaled) : scaled;
}

export const FIXTURE_CHORE_COUNTERS: Readonly<Record<FixtureChore,
  'dishes' | 'counter' | 'sink' | 'basin' | 'toilet' | 'bathtub' | 'shower'
>> = {
  dishes: 'dishes',
  cleanCounter: 'counter',
  cleanSink: 'sink',
  cleanBasin: 'basin',
  cleanToilet: 'toilet',
  cleanBathtub: 'bathtub',
  cleanShower: 'shower',
};

const emptyDust = (): Record<VacuumRoom, number> => ({
  living: 0,
  bathroom: 0,
  corridor: 0,
  west_neighbor: 0,
  east_neighbor: 0,
});

const INITIAL = {
  portions: 0,
  ingredients: FRIDGE_CAPACITY,
  dishes: 0,
  counter: 0,
  sink: 0,
  basin: 0,
  toilet: 0,
  bathtub: 0,
  shower: 0,
  dust: emptyDust(),
  groceryCredits: DAILY_GROCERY_CREDITS,
  groceryDay: 1,
};
export type SimsHouseholdState = Omit<typeof INITIAL, 'dust'> & {
  dust: Record<VacuumRoom, number>;
  lastPurchase?: { minutes: number; quantity: number };
};

export function isHouseholdChore(task: string): task is HouseholdChore {
  return (HOUSEHOLD_CHORES as readonly string[]).includes(task);
}

const cloneInitial = (): SimsHouseholdState => ({ ...INITIAL, dust: emptyDust() });

export function loadSimsHousehold(storage: Storage): SimsHouseholdState {
  const raw = storage.getItem(STORAGE_KEY);
  if (!raw) return cloneInitial();
  try {
    const recorded = JSON.parse(raw) as Partial<SimsHouseholdState> | null;
    const state = cloneInitial();
    for (const key of Object.keys(INITIAL) as (keyof typeof INITIAL)[]) {
      if (key === 'dust') continue;
      const value = recorded?.[key];
      if (typeof value === 'number' && Number.isSafeInteger(value) && value >= 0) state[key] = value;
    }
    if (recorded?.dust && typeof recorded.dust === 'object') {
      for (const room of VACUUM_ROOMS) {
        const value = recorded.dust[room];
        if (typeof value === 'number' && Number.isFinite(value) && value >= 0) {
          state.dust[room] = Math.min(DUST_MAX, value);
        }
      }
    }
    const purchase = recorded?.lastPurchase;
    if (purchase && Number.isFinite(purchase.minutes) && purchase.minutes >= 0
      && Number.isSafeInteger(purchase.quantity) && purchase.quantity > 0) state.lastPurchase = purchase;
    return state;
  } catch (error) {
    console.warn('État de la maison Sims illisible', error);
    return cloneInitial();
  }
}

export function createHousehold(onChange: (snapshot: SimsHouseholdState) => void, storage?: Storage) {
  let state: SimsHouseholdState = storage ? loadSimsHousehold(storage) : cloneInitial();
  let temporary = false;
  const portions = new Map<SimId, number>();
  const ingredients = new Map<SimId, number>();
  const availableIngredients = () => state.ingredients - [...ingredients.values()].reduce((total, count) => total + count, 0);
  const availablePortions = () => state.portions - [...portions.values()].reduce((total, count) => total + count, 0);
  const snapshot = (): SimsHouseholdState => ({
    ...state,
    dust: { ...state.dust },
    portions: availablePortions(),
    ingredients: availableIngredients(),
  });
  const update = () => {
    if (!temporary) storage?.setItem(STORAGE_KEY, JSON.stringify(state));
    onChange(snapshot());
  };
  const dirtOf = (task: HouseholdChore) => isVacuumChore(task)
    ? state.dust[vacuumRoomForChore(task)]
    : state[FIXTURE_CHORE_COUNTERS[task]];
  return {
    snapshot,
    persist: update,
    setTemporary(value: boolean) { temporary = value; },
    restore(saved: SimsHouseholdState) {
      portions.clear();
      ingredients.clear();
      state = { ...saved, dust: { ...emptyDust(), ...saved.dust } };
      update();
    },
    inventory: (): SimsHouseholdState => ({ ...state, dust: { ...state.dust } }),
    shop(minutes: number, wakeDay: number) {
      const newDay = wakeDay > state.groceryDay;
      if (newDay) {
        state.groceryDay = wakeDay;
        state.groceryCredits = DAILY_GROCERY_CREDITS;
      }
      const quantity = state.ingredients <= GROCERY_THRESHOLD ? Math.min(FRIDGE_CAPACITY - state.ingredients, state.groceryCredits) : 0;
      if (quantity) {
        state.ingredients += quantity;
        state.groceryCredits -= quantity;
        state.lastPurchase = { minutes, quantity };
      }
      if (newDay || quantity) update();
    },
    get portions() { return availablePortions(); },
    get ingredients() { return availableIngredients(); },
    reserve(actor: SimId, count = 1) {
      if (availablePortions() < count || portions.has(actor)) return false;
      portions.set(actor, count);
      onChange(snapshot());
      return true;
    },
    share(host: SimId, guests: SimId[]) {
      const reserved = portions.get(host) ?? 0;
      if (reserved <= guests.length || guests.some(actor => portions.has(actor))) return false;
      portions.set(host, reserved - guests.length);
      for (const actor of guests) portions.set(actor, 1);
      return true;
    },
    reserveIngredients(actor: SimId, count: number) {
      if (availableIngredients() < count || ingredients.has(actor)) return false;
      ingredients.set(actor, count);
      onChange(snapshot());
      return true;
    },
    collectIngredients(actor: SimId) {
      state.ingredients -= ingredients.get(actor) ?? 0;
      ingredients.delete(actor);
      update();
    },
    prepared() { state.counter++; update(); },
    cooked(count: number) { if (count) { state.portions += count; update(); } },
    ate() { state.dishes++; update(); },
    usedBasin() { state.basin++; update(); },
    usedToilet() { state.toilet++; update(); },
    usedBathtub() { state.bathtub++; update(); },
    usedShower() { state.shower++; update(); },
    addDust(room: VacuumRoom, amount: number) {
      if (amount <= 0) return;
      const prev = state.dust[room];
      const next = Math.min(DUST_MAX, prev + amount);
      if (next === prev) return;
      state.dust[room] = next;
      if (Math.floor(next) !== Math.floor(prev) || next === DUST_MAX) update();
    },
    vacuumed(room: VacuumRoom) {
      if (state.dust[room] <= 0) return false;
      state.dust[room] = 0;
      update();
      return true;
    },
    needsVacuum(room: VacuumRoom) {
      return state.dust[room] >= DUST_DIRTY_THRESHOLD;
    },
    release(actor: SimId, eaten = false) {
      const released = portions.delete(actor);
      const cancelledIngredients = ingredients.delete(actor);
      if (released && eaten) { state.portions--; update(); }
      else if (released || cancelledIngredients) onChange(snapshot());
    },
    dirtLevel(task: HouseholdChore) {
      return { dirt: dirtOf(task), threshold: CHORE_DIRTY_THRESHOLDS[task] };
    },
    needsCleaning(task: HouseholdChore) {
      return dirtOf(task) >= CHORE_DIRTY_THRESHOLDS[task];
    },
    cleaned(task: HouseholdChore) {
      if (isVacuumChore(task)) {
        const room = vacuumRoomForChore(task);
        if (state.dust[room] <= 0) return false;
        state.dust[room] = 0;
        update();
        return true;
      }
      if (task === 'dishes' && state.dishes) { state.dishes = 0; state.sink++; }
      else if (task === 'cleanCounter' && state.counter) state.counter = 0;
      else if (task === 'cleanSink' && state.sink) state.sink = 0;
      else if (task === 'cleanBasin' && state.basin) state.basin = 0;
      else if (task === 'cleanToilet' && state.toilet) state.toilet = 0;
      else if (task === 'cleanBathtub' && state.bathtub) state.bathtub = 0;
      else if (task === 'cleanShower' && state.shower) state.shower = 0;
      else return false;
      update();
      return true;
    },
  };
}
export type SimsHousehold = ReturnType<typeof createHousehold>;

export function simsGroceryWait(stock: SimsHouseholdState) {
  if (stock.ingredients <= GROCERY_THRESHOLD && !stock.groceryCredits) return 'Budget épuisé · prochaines courses au réveil';
}
