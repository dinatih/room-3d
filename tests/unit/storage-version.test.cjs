const { it } = require('node:test');
const assert = require('node:assert/strict');
const { load } = require('../support/load-ts.cjs');

const { STORAGE_VERSION, STORAGE_VERSION_KEY, syncStorageVersion } = load('src/storageVersion.ts');

function memoryStorage(initial) {
  const data = new Map(Object.entries(initial));
  return {
    get length() { return data.size; },
    key: index => [...data.keys()][index] ?? null,
    getItem: key => data.get(key) ?? null,
    setItem: (key, value) => { data.set(key, String(value)); },
    removeItem: key => { data.delete(key); },
    clear: () => { data.clear(); },
    snapshot: () => Object.fromEntries(data),
  };
}

it('réinitialise les clés Studio/prod et préserve les outils dev quand la version change', () => {
  const storage = memoryStorage({
    'studio-sims-day': '{"day":{"minutes":1230}}',
    'studio-sims-household': '{"dishes":1}',
    'room-3d-weather': '{"version":1}',
    'room-3d-life': '{"huge":true}',
    'inventory-preview-view': '{}',
    'sims4_comparison_favorites': '["clip-a"]',
    'sims4_comparison_to_delete': '["clip-b"]',
    'sims4_comparison_anomalies': '["clip-c"]',
    'room3d_dev_annotations_v1': '{"x":1}',
    'room3d_dev_recent_custom_tags': '["tag"]',
    'room3d:ea-sims4-store-favorites-v1': '[]',
    'room3d:ea-sims4-store-cat-overrides-v1': '{}',
    'room3d:sims4-celebrities-review-v1': '{}',
    'room-3d:sims-furniture-contacts': '{}',
    'room-3d:sims4-styles:looks:dinatih': '[]',
    'room-3d:sims4-styles:looks:standard': '[]',
  });

  const removed = syncStorageVersion(storage);
  assert.deepEqual(removed.sort(), [
    'inventory-preview-view',
    'room-3d-life',
    'room-3d-weather',
    'studio-sims-day',
    'studio-sims-household',
  ]);
  assert.deepEqual(storage.snapshot(), {
    [STORAGE_VERSION_KEY]: String(STORAGE_VERSION),
    'sims4_comparison_favorites': '["clip-a"]',
    'sims4_comparison_to_delete': '["clip-b"]',
    'sims4_comparison_anomalies': '["clip-c"]',
    'room3d_dev_annotations_v1': '{"x":1}',
    'room3d_dev_recent_custom_tags': '["tag"]',
    'room3d:ea-sims4-store-favorites-v1': '[]',
    'room3d:ea-sims4-store-cat-overrides-v1': '{}',
    'room3d:sims4-celebrities-review-v1': '{}',
    'room-3d:sims-furniture-contacts': '{}',
    'room-3d:sims4-styles:looks:dinatih': '[]',
    'room-3d:sims4-styles:looks:standard': '[]',
  });
});

it('ne supprime rien quand la version est déjà à jour', () => {
  const storage = memoryStorage({
    [STORAGE_VERSION_KEY]: String(STORAGE_VERSION),
    'room-3d-weather': '{"version":1}',
    'studio-sims-household': '{"dishes":2}',
  });

  assert.deepEqual(syncStorageVersion(storage), []);
  assert.equal(storage.getItem('room-3d-weather'), '{"version":1}');
  assert.equal(storage.getItem('studio-sims-household'), '{"dishes":2}');
});
