const { test } = require('node:test');
const assert = require('node:assert/strict');
require('../support/load-ts.cjs');
const { listSims4MultiActorLoops, listSims4MultiActorScenes } = require('../../src/features/sims4-comparison/sims4MultiActors.ts');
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

test('le catalogue multi-acteurs expose aussi les transitions, les poses et les paires ASM asymétriques', () => {
  const clips = [
    ...pair('a2a_bed_example_start'),
    ...pair('a2a_bed_intimate_breathe'),
    catalogClip('a2a_example_give_x'),
    catalogClip('a2a_example_receive_y'),
    catalogClip('a2a_example_unpaired_x'),
    catalogClip('a2o_idle_loop_x', 'other', 'a2o'),
  ];
  const scenes = listSims4MultiActorScenes(clips, new Set(clips.map(clip => clip.name)), {
    a2a_example_give_x: 'a2a_example_receive_y',
    a2a_example_receive_y: 'a2a_example_give_x',
  });
  assert.deepEqual(scenes.map(({ x, y }) => [x.name, y.name]), [
    ['a2a_bed_example_start_x', 'a2a_bed_example_start_y'],
    ['a2a_bed_intimate_breathe_x', 'a2a_bed_intimate_breathe_y'],
    ['a2a_example_give_x', 'a2a_example_receive_y'],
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

test('exclut du catalogue les packs Mercuryfoam capoeira, groupdancemod pack1/pack3, tango et volleyball', () => {
  const actor = { id: 0, asset: 'asset-0', clip: 'clip_0', position: [0, 0, 0], yaw: 0, ticks: 31, duration: 1 };
  const make = (id, sourcePackage) => ({ id, label: id, sourcePackage, locations: ['FLOOR'], actors: [actor], duration: 1 });
  const scenes = [
    make('keep-ballet', 'Mercuryfoam_Ballet_Barre_v2.1.1'),
    make('drop-capoeira-solo', 'Mercuryfoam_Capoeira_Solo_Animations'),
    make('drop-capoeira-mod', 'Mercuryfoam_TRMA_CapoeiraMod_v1.2'),
    make('drop-pack1', 'GroupDanceMod_Pack1_compiledby_Mercuryfoam_v1.3.1'),
    make('drop-pack3', 'Mercuryfoam_GroupDanceMod_Pack3_v1.1'),
    make('drop-tango', 'Mercuryfoam_Tango_AnimationOnly'),
    make('drop-volleyball', '[UTOPYA] Volleyball Mod a0.2.4'),
  ];
  assert.deepEqual(listImportedSims4Loops(scenes, 'Dance').map(loop => loop.scene.id), ['keep-ballet']);
  assert.deepEqual(listImportedSims4Loops(scenes, 'Activities').map(loop => loop.scene.id), ['keep-ballet']);
});

test('dédoublonne les scènes importées strictement identiques sans supprimer les variantes de lieu ou de libellé', () => {
  const actor = (id, clip) => ({ id, asset: `asset-${id}`, clip, position: [0, 0, 0], yaw: 0, ticks: 31, duration: 1 });
  const make = (id, label, locations, clips, props = []) => ({
    id, label, locations, props, duration: 1,
    actors: clips.map((clip, i) => actor(i, clip)),
  });
  const scenes = [
    make('keep-first', 'Scene A', ['FLOOR', 'WALL'], ['clip_1', 'clip_2']),
    make('drop-dup-order', 'Scene A', ['WALL', 'FLOOR'], ['clip_2', 'clip_1']),
    make('keep-diff-loc', 'Scene A', ['DOUBLE_BED'], ['clip_1', 'clip_2']),
    make('keep-diff-label', 'Scene A *CUSTOM VOICES*', ['FLOOR', 'WALL'], ['clip_1', 'clip_2']),
    make('keep-diff-props', 'Scene A', ['FLOOR', 'WALL'], ['clip_1', 'clip_2'], [{ prop: 'cup' }]),
  ];
  assert.deepEqual(
    listImportedSims4Loops(scenes, 'WickedWhims').map(loop => loop.scene.id),
    ['keep-first', 'keep-diff-loc', 'keep-diff-label', 'keep-diff-props']
  );
});
