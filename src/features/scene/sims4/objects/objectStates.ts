import type { HouseholdChore, SimsHouseholdState } from '../autonomy/household';

export type CleanlinessState = 'clean' | 'used' | 'dirty';

export interface ObjectStateSnapshot {
  objectId: string;
  chore?: HouseholdChore;
  dirt: number;
  cleanliness: CleanlinessState;
  needsCleaning: boolean;
  servings?: number;
  ingredients?: number;
  power?: boolean;
}

export const OBJECT_CHORE_MAP: Readonly<Record<string, HouseholdChore>> = {
  'cuisine-group': 'dishes',
  'kallax-cuisine': 'cleanCounter',
  'vasque-sdb': 'cleanBasin',
  toilet: 'cleanToilet',
  'bathtub-garden': 'cleanBathtub',
  shower: 'cleanShower',
};

const CHORE_COUNTERS: Readonly<Record<HouseholdChore, keyof Pick<
  SimsHouseholdState,
  'dishes' | 'counter' | 'sink' | 'basin' | 'toilet' | 'bathtub' | 'shower'
>>> = {
  dishes: 'dishes',
  cleanCounter: 'counter',
  cleanSink: 'sink',
  cleanBasin: 'basin',
  cleanToilet: 'toilet',
  cleanBathtub: 'bathtub',
  cleanShower: 'shower',
};

const CHORE_DIRTY_THRESHOLDS: Readonly<Record<HouseholdChore, number>> = {
  dishes: 2,
  cleanCounter: 1,
  cleanSink: 1,
  cleanBasin: 1,
  cleanToilet: 1,
  cleanBathtub: 1,
  cleanShower: 1,
};

export function cleanlinessFromDirt(dirt: number, threshold = 1): CleanlinessState {
  if (dirt <= 0) return 'clean';
  return dirt >= threshold ? 'dirty' : 'used';
}

export function getHouseholdObjectState(objectId: string, stock: SimsHouseholdState): ObjectStateSnapshot {
  const chore = OBJECT_CHORE_MAP[objectId];
  if (objectId === 'fridge') {
    return {
      objectId,
      dirt: 0,
      cleanliness: 'clean',
      needsCleaning: false,
      servings: stock.portions,
      ingredients: stock.ingredients,
    };
  }
  const dirt = chore ? stock[CHORE_COUNTERS[chore]] : 0;
  const threshold = chore ? CHORE_DIRTY_THRESHOLDS[chore] : 1;
  return {
    objectId,
    chore,
    dirt,
    cleanliness: cleanlinessFromDirt(dirt, threshold),
    needsCleaning: chore ? dirt >= threshold : false,
  };
}

export function householdObjectStates(stock: SimsHouseholdState): ObjectStateSnapshot[] {
  return ['fridge', ...Object.keys(OBJECT_CHORE_MAP)].map(objectId => getHouseholdObjectState(objectId, stock));
}

export function isObjectDirty(objectId: string, stock: SimsHouseholdState): boolean {
  return getHouseholdObjectState(objectId, stock).needsCleaning;
}

export function createObjectStateStore() {
  const states = new Map<string, Partial<ObjectStateSnapshot>>();
  const listeners = new Set<() => void>();
  const notify = () => listeners.forEach(listener => listener());
  return {
    get(objectId: string): Partial<ObjectStateSnapshot> | undefined {
      return states.get(objectId);
    },
    set(objectId: string, patch: Partial<ObjectStateSnapshot>) {
      const prev = states.get(objectId);
      const next = { ...prev, ...patch, objectId };
      if (next.dirt !== undefined && patch.cleanliness === undefined) {
        const threshold = next.chore ? CHORE_DIRTY_THRESHOLDS[next.chore] : 1;
        next.cleanliness = cleanlinessFromDirt(next.dirt, threshold);
        next.needsCleaning = next.dirt >= threshold;
      }
      states.set(objectId, next);
      notify();
    },
    setPower(objectId: string, on: boolean) {
      this.set(objectId, { power: on });
    },
    syncHousehold(stock: SimsHouseholdState) {
      for (const snap of householdObjectStates(stock)) {
        const prev = states.get(snap.objectId);
        states.set(snap.objectId, { ...prev, ...snap });
      }
      notify();
    },
    snapshot(): Record<string, Partial<ObjectStateSnapshot>> {
      return Object.fromEntries([...states.entries()].map(([id, value]) => [id, { ...value }]));
    },
    restore(snapshot: Record<string, Partial<ObjectStateSnapshot>>) {
      states.clear();
      for (const [id, value] of Object.entries(snapshot)) states.set(id, { ...value });
      notify();
    },
    subscribe(listener: () => void) {
      listeners.add(listener);
      return () => { listeners.delete(listener); };
    },
  };
}

export type ObjectStateStore = ReturnType<typeof createObjectStateStore>;
