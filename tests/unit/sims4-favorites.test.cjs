const { test } = require('node:test');
const assert = require('node:assert/strict');
require('../support/load-ts.cjs');
const {
  SIMS4_FAVORITES_STORAGE_KEY,
  loadSims4Favorites,
  saveSims4Favorites,
  toggleSims4FavoriteKey,
} = require('../../src/features/sims4-comparison/sims4Favorites.ts');

function createMockStorage(initial = {}) {
  const map = new Map(Object.entries(initial));
  return {
    getItem(key) {
      return map.has(key) ? map.get(key) : null;
    },
    setItem(key, value) {
      map.set(key, String(value));
    },
  };
}

test('loadSims4Favorites lit les favoris valides depuis localStorage', () => {
  const storage = createMockStorage({
    [SIMS4_FAVORITES_STORAGE_KEY]: JSON.stringify(['a_dance_01', '', 42, 'a2o_bed_sleep', 'a_dance_01']),
  });
  const loaded = loadSims4Favorites(storage);
  assert.deepEqual([...loaded], ['a_dance_01', 'a2o_bed_sleep']);
});

test('loadSims4Favorites gère le stockage absent ou corrompu sans planter', () => {
  assert.equal(loadSims4Favorites(null).size, 0);
  assert.equal(loadSims4Favorites(createMockStorage()).size, 0);
  assert.equal(loadSims4Favorites(createMockStorage({ [SIMS4_FAVORITES_STORAGE_KEY]: '{invalid' })).size, 0);
  assert.equal(loadSims4Favorites(createMockStorage({ [SIMS4_FAVORITES_STORAGE_KEY]: '{"a":1}' })).size, 0);
});

test('toggleSims4FavoriteKey ajoute, persiste et retire les animations favorites', () => {
  const storage = createMockStorage();

  const afterAdd = toggleSims4FavoriteKey('a_walk_happy', storage);
  assert.deepEqual([...afterAdd], ['a_walk_happy']);
  assert.deepEqual(JSON.parse(storage.getItem(SIMS4_FAVORITES_STORAGE_KEY)), ['a_walk_happy']);

  const afterSecond = toggleSims4FavoriteKey('a2a_hug_loop_x', storage);
  assert.deepEqual([...afterSecond], ['a_walk_happy', 'a2a_hug_loop_x']);

  const afterRemove = toggleSims4FavoriteKey('a_walk_happy', storage);
  assert.deepEqual([...afterRemove], ['a2a_hug_loop_x']);
  assert.deepEqual(JSON.parse(storage.getItem(SIMS4_FAVORITES_STORAGE_KEY)), ['a2a_hug_loop_x']);
});

test('saveSims4Favorites déduplique et ignore les clés vides', () => {
  const storage = createMockStorage();
  saveSims4Favorites(['clip_a', '', 'clip_b', 'clip_a'], storage);
  assert.deepEqual(JSON.parse(storage.getItem(SIMS4_FAVORITES_STORAGE_KEY)), ['clip_a', 'clip_b']);
});
