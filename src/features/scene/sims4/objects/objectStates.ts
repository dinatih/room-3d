import {
  CHORE_DIRTY_THRESHOLDS,
  DUST_DIRTY_THRESHOLD,
  FIXTURE_CHORE_COUNTERS,
  ROOM_LABELS,
  VACUUM_ROOMS,
  isVacuumChore,
  vacuumRoomForChore,
  type FixtureChore,
  type HouseholdChore,
  type SimsHouseholdState,
  type VacuumRoom,
} from '../autonomy/household';

export type CleanlinessState = 'clean' | 'used' | 'dirty';

export interface ObjectStateSnapshot {
  objectId: string;
  chore?: HouseholdChore;
  dirt: number;
  threshold?: number;
  cleanliness: CleanlinessState;
  needsCleaning: boolean;
  servings?: number;
  ingredients?: number;
  power?: boolean;
}

export interface RoomDustSnapshot {
  room: VacuumRoom;
  label: string;
  dust: number;
  threshold: number;
  cleanliness: CleanlinessState;
  needsVacuum: boolean;
}

export const OBJECT_CHORE_MAP: Readonly<Record<string, FixtureChore>> = {
  'cuisine-group': 'dishes',
  'kallax-cuisine': 'cleanCounter',
  'vasque-sdb': 'cleanBasin',
  toilet: 'cleanToilet',
  'bathtub-garden': 'cleanBathtub',
  shower: 'cleanShower',
};

export function cleanlinessFromDirt(dirt: number, threshold = 1): CleanlinessState {
  if (dirt <= 0) return 'clean';
  return dirt >= threshold ? 'dirty' : 'used';
}

export function getChoreState(chore: HouseholdChore, stock: SimsHouseholdState): {
  chore: HouseholdChore;
  dirt: number;
  threshold: number;
  cleanliness: CleanlinessState;
  needsCleaning: boolean;
} {
  const dirt = isVacuumChore(chore)
    ? stock.dust[vacuumRoomForChore(chore)]
    : stock[FIXTURE_CHORE_COUNTERS[chore]];
  const threshold = CHORE_DIRTY_THRESHOLDS[chore];
  return {
    chore,
    dirt,
    threshold,
    cleanliness: cleanlinessFromDirt(dirt, threshold),
    needsCleaning: dirt >= threshold,
  };
}

export function roomDustStates(stock: SimsHouseholdState): RoomDustSnapshot[] {
  return VACUUM_ROOMS.map(room => {
    const dust = Math.round(stock.dust[room]);
    return {
      room,
      label: ROOM_LABELS[room],
      dust,
      threshold: DUST_DIRTY_THRESHOLD,
      cleanliness: cleanlinessFromDirt(dust, DUST_DIRTY_THRESHOLD),
      needsVacuum: stock.dust[room] >= DUST_DIRTY_THRESHOLD,
    };
  });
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
  if (!chore) {
    return { objectId, dirt: 0, cleanliness: 'clean', needsCleaning: false };
  }
  const state = getChoreState(chore, stock);
  return { objectId, ...state };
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
        next.threshold = threshold;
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
