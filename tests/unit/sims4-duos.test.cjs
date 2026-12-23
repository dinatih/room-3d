const { test } = require('node:test');
const assert = require('node:assert/strict');
require('../support/load-ts.cjs');
const { listSims4MultiActorLoops } = require('../../src/features/sims4-comparison/sims4MultiActors.ts');
const { listImportedSims4Loops } = require('../../src/features/sims4-comparison/wickedWhimsScenes.ts');
const { sims4CatalogClipKey, sims4CatalogSearchText } = require('../../src/features/sims4-comparison/sims4Types.ts');

const catalogClip = (name, category = 'bed', prefix = 'a2a') => ({ name, prefix, category, ticks: 31, duration: 1 });
const pair = (clip, category) => ['x', 'y'].map(role => catalogClip(`${clip}_${role}`, category));

test('le catalogue de duos garde uniquement les boucles avec les deux rôles et leur catégorie', () => {
  const clips = [
    ...pair('a2a_bed_example_loop10'),
    ...pair('a2a_bed_example_loop2'),
    ...pair('a2a_bed_example_start'),
    ...pair('a2a_bed_example_stop'),
    ...pair('a2a_bed_intimate_armStretch_breathe'),
    ...pair('a2a_simRay_transform_loop', 'simray'),
    catalogClip('a2a_bed_example_loop3_x'),
    catalogClip('a2o_idle_loop_x', 'other', 'a2o'),
  ];
  const loops = listSims4MultiActorLoops(clips);
  assert.deepEqual(loops.map(({ x, y }) => [x.name, y.name, x.category]), [
    ['a2a_bed_example_loop2_x', 'a2a_bed_example_loop2_y', 'bed'],
    ['a2a_bed_example_loop10_x', 'a2a_bed_example_loop10_y', 'bed'],
    ['a2a_simRay_transform_loop_x', 'a2a_simRay_transform_loop_y', 'simray'],
  ]);
});

test('les scènes importées gardent tous leurs rôles et leur identité même si le premier clip est partagé', () => {
  const actors = Array.from({ length: 4 }, (_, id) => ({
    id, asset: `asset-${id}`, clip: `Original_Clip_${id}`,
    position: [id * 20, 0, id * -5], yaw: id / 2, ticks: 31, duration: 1,
  }));
  const scene = { id: 'scene-group', label: 'Groupe', locations: ['FLOOR'], actors, duration: 1 };
  const other = { ...scene, id: 'scene-duo', actors: actors.slice(0, 2) };
  const yoga = { ...scene, id: 'scene-yoga', actors: actors.slice(0, 1) };
  const [group, duo] = listImportedSims4Loops([scene, other, yoga], 'WickedWhims');
  assert.deepEqual(group.scene.actors, actors);
  assert.deepEqual(duo.scene.actors, actors.slice(0, 2));
  assert.equal(group.x.name, duo.x.name);
  assert.notEqual(sims4CatalogClipKey(group.x), sims4CatalogClipKey(duo.x));
  assert.match(sims4CatalogSearchText(group.x), /original_clip_3/);
  assert.doesNotMatch(sims4CatalogSearchText(duo.x), /original_clip_3/);
  assert.deepEqual(listImportedSims4Loops([scene, yoga], 'Yoga').map(loop => loop.x.prefix), ['a2a', 'a']);
});
