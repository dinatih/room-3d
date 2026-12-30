import { useCallback, useEffect, useState } from 'react';

export const SIMS4_FAVORITES_STORAGE_KEY = 'sims4_comparison_favorites';
export const SIMS4_TO_DELETE_STORAGE_KEY = 'sims4_comparison_to_delete';
export const SIMS4_ANOMALIES_STORAGE_KEY = 'sims4_comparison_anomalies';

type SetListener = (next: Set<string>) => void;

const favoriteListeners = new Set<SetListener>();
const toDeleteListeners = new Set<SetListener>();
const anomalyListeners = new Set<SetListener>();

function getDefaultStorage(): Storage | null {
  return typeof window !== 'undefined' ? window.localStorage : null;
}

function loadStoredKeySet(storageKey: string, storage: Storage | null = getDefaultStorage()): Set<string> {
  if (!storage) return new Set();
  try {
    const raw = storage.getItem(storageKey);
    if (!raw) return new Set();
    const parsed: unknown = JSON.parse(raw);
    if (!Array.isArray(parsed)) return new Set();
    return new Set(parsed.filter((item): item is string => typeof item === 'string' && item.length > 0));
  } catch (error) {
    if (!(error instanceof SyntaxError || error instanceof DOMException)) throw error;
    return new Set();
  }
}

function saveStoredKeySet(
  storageKey: string,
  items: Iterable<string>,
  storage: Storage | null = getDefaultStorage()
): void {
  if (!storage) return;
  const list = Array.from(new Set(items)).filter((item) => item.length > 0);
  try {
    storage.setItem(storageKey, JSON.stringify(list));
  } catch (error) {
    if (!(error instanceof DOMException)) throw error;
  }
}

function toggleStoredKey(
  storageKey: string,
  key: string,
  storage: Storage | null = getDefaultStorage()
): Set<string> {
  const next = loadStoredKeySet(storageKey, storage);
  if (next.has(key)) next.delete(key);
  else if (key) next.add(key);
  saveStoredKeySet(storageKey, next, storage);
  return next;
}

function useStoredKeySet(storageKey: string, listeners: Set<SetListener>) {
  const [items, setItems] = useState<Set<string>>(() => loadStoredKeySet(storageKey));

  useEffect(() => {
    listeners.add(setItems);
    const onStorage = (event: StorageEvent) => {
      if (event.key === null || event.key === storageKey) {
        setItems(loadStoredKeySet(storageKey));
      }
    };
    window.addEventListener('storage', onStorage);
    return () => {
      listeners.delete(setItems);
      window.removeEventListener('storage', onStorage);
    };
  }, [storageKey, listeners]);

  const toggle = useCallback((key: string) => {
    if (!key) return;
    const next = toggleStoredKey(storageKey, key);
    for (const listener of listeners) listener(next);
  }, [storageKey, listeners]);

  return { items, toggle };
}

export function loadSims4Favorites(storage: Storage | null = getDefaultStorage()): Set<string> {
  return loadStoredKeySet(SIMS4_FAVORITES_STORAGE_KEY, storage);
}

export function saveSims4Favorites(favorites: Iterable<string>, storage: Storage | null = getDefaultStorage()): void {
  saveStoredKeySet(SIMS4_FAVORITES_STORAGE_KEY, favorites, storage);
}

export function toggleSims4FavoriteKey(
  key: string,
  storage: Storage | null = getDefaultStorage()
): Set<string> {
  return toggleStoredKey(SIMS4_FAVORITES_STORAGE_KEY, key, storage);
}

export function useSims4Favorites() {
  const { items: favorites, toggle: toggleFavorite } = useStoredKeySet(
    SIMS4_FAVORITES_STORAGE_KEY,
    favoriteListeners
  );
  return { favorites, toggleFavorite };
}

export function loadSims4ToDelete(storage: Storage | null = getDefaultStorage()): Set<string> {
  return loadStoredKeySet(SIMS4_TO_DELETE_STORAGE_KEY, storage);
}

export function saveSims4ToDelete(toDelete: Iterable<string>, storage: Storage | null = getDefaultStorage()): void {
  saveStoredKeySet(SIMS4_TO_DELETE_STORAGE_KEY, toDelete, storage);
}

export function toggleSims4ToDeleteKey(
  key: string,
  storage: Storage | null = getDefaultStorage()
): Set<string> {
  return toggleStoredKey(SIMS4_TO_DELETE_STORAGE_KEY, key, storage);
}

export function useSims4ToDelete() {
  const { items: toDelete, toggle: toggleToDelete } = useStoredKeySet(
    SIMS4_TO_DELETE_STORAGE_KEY,
    toDeleteListeners
  );
  return { toDelete, toggleToDelete };
}

export function loadSims4Anomalies(storage: Storage | null = getDefaultStorage()): Set<string> {
  return loadStoredKeySet(SIMS4_ANOMALIES_STORAGE_KEY, storage);
}

export function saveSims4Anomalies(anomalies: Iterable<string>, storage: Storage | null = getDefaultStorage()): void {
  saveStoredKeySet(SIMS4_ANOMALIES_STORAGE_KEY, anomalies, storage);
}

export function toggleSims4AnomalyKey(
  key: string,
  storage: Storage | null = getDefaultStorage()
): Set<string> {
  return toggleStoredKey(SIMS4_ANOMALIES_STORAGE_KEY, key, storage);
}

export function useSims4Anomalies() {
  const { items: anomalies, toggle: toggleAnomaly } = useStoredKeySet(
    SIMS4_ANOMALIES_STORAGE_KEY,
    anomalyListeners
  );
  return { anomalies, toggleAnomaly };
}
