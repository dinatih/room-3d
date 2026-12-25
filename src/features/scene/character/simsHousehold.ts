import { SIMS_LABELS, type StudioSimId } from './simsProfiles';

export const HOUSEHOLD_SIZE = Object.keys(SIMS_LABELS).length;
const STORAGE_KEY = 'studio-sims-household';
export const FRIDGE_CAPACITY = HOUSEHOLD_SIZE * 3;
export const DAILY_GROCERY_CREDITS = 12;
const GROCERY_THRESHOLD = HOUSEHOLD_SIZE;
const INITIAL = { portions: 0, ingredients: FRIDGE_CAPACITY, dishes: 0, counter: 0, sink: 0, basin: 0, toilet: 0, bathtub: 0, shower: 0, groceryCredits: DAILY_GROCERY_CREDITS, groceryDay: 1 };
export type SimsHouseholdState = typeof INITIAL & { lastPurchase?: { minutes: number; quantity: number } };
export const HOUSEHOLD_CHORES = [
  'dishes',
  'cleanCounter',
  'cleanSink',
  'cleanBasin',
  'cleanToilet',
  'cleanBathtub',
  'cleanShower',
] as const;
export type HouseholdChore = typeof HOUSEHOLD_CHORES[number];

export function isHouseholdChore(task: string): task is HouseholdChore {
  return (HOUSEHOLD_CHORES as readonly string[]).includes(task);
}

export function loadSimsHousehold(storage: Storage): SimsHouseholdState {
  const raw = storage.getItem(STORAGE_KEY);
  if (!raw) return { ...INITIAL };
  try {
    const recorded = JSON.parse(raw) as Partial<SimsHouseholdState> | null;
    const state: SimsHouseholdState = { ...INITIAL };
    for (const key of Object.keys(INITIAL) as (keyof typeof INITIAL)[]) {
      const value = recorded?.[key];
      if (typeof value === 'number' && Number.isSafeInteger(value) && value >= 0) state[key] = value;
    }
    const purchase = recorded?.lastPurchase;
    if (purchase && Number.isFinite(purchase.minutes) && purchase.minutes >= 0
      && Number.isSafeInteger(purchase.quantity) && purchase.quantity > 0) state.lastPurchase = purchase;
    return state;
  } catch (error) {
    console.warn('État de la maison Sims illisible', error);
    return { ...INITIAL };
  }
}

export function createSimsHousehold(onChange: (snapshot: SimsHouseholdState) => void, storage?: Storage) {
  let state: SimsHouseholdState = storage ? loadSimsHousehold(storage) : { ...INITIAL };
  let temporary = false;
  const portions = new Map<StudioSimId, number>();
  const ingredients = new Map<StudioSimId, number>();
  const availableIngredients = () => state.ingredients - [...ingredients.values()].reduce((total, count) => total + count, 0);
  const availablePortions = () => state.portions - [...portions.values()].reduce((total, count) => total + count, 0);
  const snapshot = () => ({ ...state, portions: availablePortions(), ingredients: availableIngredients() });
  const update = () => {
    if (!temporary) storage?.setItem(STORAGE_KEY, JSON.stringify(state));
    onChange(snapshot());
  };
  return {
    snapshot,
    persist: update,
    setTemporary(value: boolean) { temporary = value; },
    restore(snapshot: SimsHouseholdState) {
      portions.clear();
      ingredients.clear();
      state = { ...snapshot };
      update();
    },
    inventory: () => ({ ...state }),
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
    usedBasin() { state.basin++; update(); },
    usedToiletForBowel() { state.toilet++; update(); },
    usedBathtub() { state.bathtub++; update(); },
    usedShower() { state.shower++; update(); },
    release(actor: StudioSimId, eaten = false) {
      const released = portions.delete(actor);
      const cancelledIngredients = ingredients.delete(actor);
      if (released && eaten) { state.portions--; update(); }
      else if (released || cancelledIngredients) onChange(snapshot());
    },
    needsCleaning(task: HouseholdChore) {
      if (task === 'dishes') return state.dishes >= 2;
      if (task === 'cleanCounter') return state.counter > 0;
      if (task === 'cleanBasin') return state.basin > 0;
      if (task === 'cleanToilet') return state.toilet > 0;
      if (task === 'cleanBathtub') return state.bathtub > 0;
      if (task === 'cleanShower') return state.shower > 0;
      return state.sink > 0;
    },
    cleaned(task: HouseholdChore) {
      if (task === 'dishes' && state.dishes) { state.dishes = 0; state.sink++; }
      else if (task === 'cleanCounter' && state.counter) state.counter = 0;
      else if (task === 'cleanSink' && state.sink) state.sink = 0;
      else if (task === 'cleanBasin' && state.basin) state.basin = 0;
      else if (task === 'cleanToilet' && state.toilet) state.toilet = 0;
      else if (task === 'cleanBathtub' && state.bathtub) state.bathtub = 0;
      else if (task === 'cleanShower' && state.shower) state.shower = 0;
      else return;
      update();
    },
  };
}
export type SimsHousehold = ReturnType<typeof createSimsHousehold>;

export function simsGroceryWait(stock: SimsHouseholdState) {
  if (stock.ingredients <= GROCERY_THRESHOLD && !stock.groceryCredits) return 'Budget épuisé · prochaines courses au réveil';
}
