const { test } = require('node:test');
const assert = require('node:assert/strict');
require('../support/load-ts.cjs');
const { listSims4DuoLoops } = require('../../src/features/sims4-comparison/sims4Duos.ts');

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
  const loops = listSims4DuoLoops(clips);
  assert.deepEqual(loops.map(({ x, y }) => [x.name, y.name, x.category]), [
    ['a2a_bed_example_loop2_x', 'a2a_bed_example_loop2_y', 'bed'],
    ['a2a_bed_example_loop10_x', 'a2a_bed_example_loop10_y', 'bed'],
    ['a2a_simRay_transform_loop_x', 'a2a_simRay_transform_loop_y', 'simray'],
  ]);
});
