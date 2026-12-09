import { useCallback, useEffect, useState } from 'react';

export const SIMS4_FAVORITES_STORAGE_KEY = 'sims4_comparison_favorites';

const listeners = new Set<(next: Set<string>) => void>();

function getDefaultStorage(): Storage | null {
  return typeof window !== 'undefined' ? window.localStorage : null;
}

export function loadSims4Favorites(storage: Storage | null = getDefaultStorage()): Set<string> {
  if (!storage) return new Set();
  try {
    const raw = storage.getItem(SIMS4_FAVORITES_STORAGE_KEY);
    if (!raw) return new Set();
    const parsed: unknown = JSON.parse(raw);
    if (!Array.isArray(parsed)) return new Set();
    return new Set(parsed.filter((item): item is string => typeof item === 'string' && item.length > 0));
  } catch (error) {
    if (!(error instanceof SyntaxError || error instanceof DOMException)) throw error;
    return new Set();
  }
}

export function saveSims4Favorites(favorites: Iterable<string>, storage: Storage | null = getDefaultStorage()): void {
  if (!storage) return;
  const list = Array.from(new Set(favorites)).filter((item) => item.length > 0);
  try {
    storage.setItem(SIMS4_FAVORITES_STORAGE_KEY, JSON.stringify(list));
  } catch (error) {
    if (!(error instanceof DOMException)) throw error;
  }
}

export function toggleSims4FavoriteKey(
  key: string,
  storage: Storage | null = getDefaultStorage()
): Set<string> {
  const next = loadSims4Favorites(storage);
  if (next.has(key)) next.delete(key);
  else if (key) next.add(key);
  saveSims4Favorites(next, storage);
  return next;
}

export function useSims4Favorites() {
  const [favorites, setFavorites] = useState<Set<string>>(() => loadSims4Favorites());

  useEffect(() => {
    listeners.add(setFavorites);
    const onStorage = (event: StorageEvent) => {
      if (event.key === null || event.key === SIMS4_FAVORITES_STORAGE_KEY) {
        setFavorites(loadSims4Favorites());
      }
    };
    window.addEventListener('storage', onStorage);
    return () => {
      listeners.delete(setFavorites);
      window.removeEventListener('storage', onStorage);
    };
  }, []);

  const toggleFavorite = useCallback((key: string) => {
    if (!key) return;
    const next = toggleSims4FavoriteKey(key);
    for (const listener of listeners) listener(next);
  }, []);

  return { favorites, toggleFavorite };
}
