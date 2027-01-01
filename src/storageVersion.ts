export const STORAGE_VERSION_KEY = 'room-3d:storage-version';

/**
 * Incrémenter ce numéro pour réinitialiser les clés localStorage du Studio/prod
 * sur tous les clients (desktop, mobile Chrome) au prochain chargement.
 */
export const STORAGE_VERSION = 1;

const PRESERVED_KEYS = new Set([
  STORAGE_VERSION_KEY,
  'sims4_comparison_favorites',
  'sims4_comparison_to_delete',
  'sims4_comparison_anomalies',
  'room3d_dev_annotations_v1',
  'room3d_dev_recent_custom_tags',
  'room3d:ea-sims4-store-favorites-v1',
  'room3d:ea-sims4-store-cat-overrides-v1',
  'room3d:sims4-celebrities-review-v1',
  'room-3d:sims-furniture-contacts',
]);

const PRESERVED_PREFIXES = [
  'room-3d:sims4-styles:looks:',
];

function isPreservedKey(key: string): boolean {
  return PRESERVED_KEYS.has(key) || PRESERVED_PREFIXES.some(prefix => key.startsWith(prefix));
}

export function syncStorageVersion(storage: Storage = window.localStorage): string[] {
  const expected = String(STORAGE_VERSION);
  if (storage.getItem(STORAGE_VERSION_KEY) === expected) return [];
  const removed: string[] = [];
  for (let i = storage.length - 1; i >= 0; i--) {
    const key = storage.key(i);
    if (key !== null && !isPreservedKey(key)) {
      storage.removeItem(key);
      removed.push(key);
    }
  }
  storage.setItem(STORAGE_VERSION_KEY, expected);
  return removed;
}
