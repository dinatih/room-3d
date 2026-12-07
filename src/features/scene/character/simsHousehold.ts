import { SIMS_LABELS, type StudioSimId } from './simsProfiles';

export const HOUSEHOLD_SIZE = Object.keys(SIMS_LABELS).length;
const STORAGE_KEY = 'studio-sims-household';
export const FRIDGE_CAPACITY = HOUSEHOLD_SIZE * 3;
const INITIAL = { portions: 0, ingredients: FRIDGE_CAPACITY, dishes: 0, counter: 0, sink: 0 };
export type SimsHouseholdState = typeof INITIAL;
type KitchenChore = 'dishes' | 'cleanCounter' | 'cleanSink';

export function loadSimsHousehold(storage: Storage): SimsHouseholdState {
  const raw = storage.getItem(STORAGE_KEY);
  if (!raw) return { ...INITIAL };
  try {
    const recorded = JSON.parse(raw) as Partial<SimsHouseholdState> | null;
    const state = { ...INITIAL };
    for (const key of Object.keys(state) as (keyof SimsHouseholdState)[]) {
      const value = recorded?.[key];
      if (typeof value === 'number' && Number.isSafeInteger(value) && value >= 0) state[key] = value;
    }
    return state;
  } catch (error) {
    console.warn('État de la maison Sims illisible', error);
    return { ...INITIAL };
  }
}

export function createSimsHousehold(onChange: (snapshot: SimsHouseholdState) => void, storage?: Storage) {
  const state = storage ? loadSimsHousehold(storage) : { ...INITIAL };
  const portions = new Map<StudioSimId, number>();
  const ingredients = new Map<StudioSimId, number>();
  const availableIngredients = () => state.ingredients - [...ingredients.values()].reduce((total, count) => total + count, 0);
  const availablePortions = () => state.portions - [...portions.values()].reduce((total, count) => total + count, 0);
  const snapshot = () => ({ ...state, portions: availablePortions(), ingredients: availableIngredients() });
  const update = () => {
    storage?.setItem(STORAGE_KEY, JSON.stringify(state));
    onChange(snapshot());
  };
  return {
    snapshot,
    inventory: () => ({ ...state }),
    restock() { state.ingredients = Math.max(state.ingredients, FRIDGE_CAPACITY); update(); },
    get portions() { return availablePortions(); },
    get ingredients() { return availableIngredients(); },
    reserve(actor: StudioSimId, count = 1) {
      if (availablePortions() < count || portions.has(actor)) return false;
      portions.set(actor, count);
      onChange(snapshot());
      return true;
    },
    share(host: StudioSimId, guests: StudioSimId[]) {
      const reserved = portions.get(host) ?? 0;
      if (reserved <= guests.length || guests.some(actor => portions.has(actor))) return false;
      portions.set(host, reserved - guests.length);
      for (const actor of guests) portions.set(actor, 1);
      return true;
    },
    reserveIngredients(actor: StudioSimId, count: number) {
      if (availableIngredients() < count || ingredients.has(actor)) return false;
      ingredients.set(actor, count);
      onChange(snapshot());
      return true;
    },
    collectIngredients(actor: StudioSimId) {
      state.ingredients -= ingredients.get(actor) ?? 0;
      ingredients.delete(actor);
      update();
    },
    prepared() { state.counter++; update(); },
    cooked(count: number) { if (count) { state.portions += count; update(); } },
    ate() { state.dishes++; update(); },
    release(actor: StudioSimId, eaten = false) {
      const released = portions.delete(actor);
      const cancelledIngredients = ingredients.delete(actor);
      if (released && eaten) { state.portions--; update(); }
      else if (released || cancelledIngredients) onChange(snapshot());
    },
    needsCleaning(task: KitchenChore) {
      if (task === 'dishes') return state.dishes >= 2;
      if (task === 'cleanCounter') return state.counter > 0;
      return state.sink > 0;
    },
    cleaned(task: KitchenChore) {
      if (task === 'dishes' && state.dishes) { state.dishes = 0; state.sink++; }
      else if (task === 'cleanCounter' && state.counter) state.counter = 0;
      else if (task === 'cleanSink' && state.sink) state.sink = 0;
      else return;
      update();
    },
  };
}
export type SimsHousehold = ReturnType<typeof createSimsHousehold>;
