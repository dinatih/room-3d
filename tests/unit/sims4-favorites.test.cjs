const { test } = require('node:test');
const assert = require('node:assert/strict');
require('../support/load-ts.cjs');
const {
  SIMS4_FAVORITES_STORAGE_KEY,
  SIMS4_TO_DELETE_STORAGE_KEY,
  SIMS4_ANOMALIES_STORAGE_KEY,
  loadSims4Favorites,
  saveSims4Favorites,
  toggleSims4FavoriteKey,
  loadSims4ToDelete,
  saveSims4ToDelete,
  toggleSims4ToDeleteKey,
  loadSims4Anomalies,
  saveSims4Anomalies,
  toggleSims4AnomalyKey,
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

test('toDelete lit, bascule et persiste indépendamment des favoris', () => {
  const storage = createMockStorage({
    [SIMS4_FAVORITES_STORAGE_KEY]: JSON.stringify(['a_dance_01']),
    [SIMS4_TO_DELETE_STORAGE_KEY]: JSON.stringify(['a_bad_clip', '', 12, 'a_bad_clip']),
  });

  assert.deepEqual([...loadSims4ToDelete(storage)], ['a_bad_clip']);

  const afterAdd = toggleSims4ToDeleteKey('a2a_glitch_x', storage);
  assert.deepEqual([...afterAdd], ['a_bad_clip', 'a2a_glitch_x']);
  assert.deepEqual([...loadSims4Favorites(storage)], ['a_dance_01']);

  const afterRemove = toggleSims4ToDeleteKey('a_bad_clip', storage);
  assert.deepEqual([...afterRemove], ['a2a_glitch_x']);

  saveSims4ToDelete(['clip_x', '', 'clip_y', 'clip_x'], storage);
  assert.deepEqual(JSON.parse(storage.getItem(SIMS4_TO_DELETE_STORAGE_KEY)), ['clip_x', 'clip_y']);
});

test('anomalies lit, bascule et persiste indépendamment des favoris et toDelete', () => {
  const storage = createMockStorage({
    [SIMS4_FAVORITES_STORAGE_KEY]: JSON.stringify(['a_dance_01']),
    [SIMS4_TO_DELETE_STORAGE_KEY]: JSON.stringify(['a_bad_clip']),
    [SIMS4_ANOMALIES_STORAGE_KEY]: JSON.stringify(['a_glitched', '', 7, 'a_glitched']),
  });

  assert.deepEqual([...loadSims4Anomalies(storage)], ['a_glitched']);

  const afterAdd = toggleSims4AnomalyKey('a2a_twist_x', storage);
  assert.deepEqual([...afterAdd], ['a_glitched', 'a2a_twist_x']);
  assert.deepEqual([...loadSims4Favorites(storage)], ['a_dance_01']);
  assert.deepEqual([...loadSims4ToDelete(storage)], ['a_bad_clip']);

  const afterRemove = toggleSims4AnomalyKey('a_glitched', storage);
  assert.deepEqual([...afterRemove], ['a2a_twist_x']);

  saveSims4Anomalies(['clip_m', '', 'clip_n', 'clip_m'], storage);
  assert.deepEqual(JSON.parse(storage.getItem(SIMS4_ANOMALIES_STORAGE_KEY)), ['clip_m', 'clip_n']);
});
