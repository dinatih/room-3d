const { test } = require('node:test');
const assert = require('node:assert/strict');
require('../support/load-ts.cjs');
const { groupSims4Duos, DuoSequence } = require('../../src/features/sims4-comparison/sims4Duos.ts');

const catalogClip = (name, prefix = 'a2a') => ({ name, prefix, category: 'bed', ticks: 31, duration: 1 });

test('regroupe les paires par interaction et ordonne les phases numériquement', () => {
  const phaseNames = ['loop10', 'stop', 'loop2', 'start', 'idle'];
  const phases = phaseNames.flatMap(phase => ['x', 'y'].map(role => catalogClip(`a2a_bed_example_${phase}_${role}`)));
  const clips = [...phases, catalogClip('a2a_bed_example_loop3_x'), catalogClip('a2o_idle_x', 'a2o')];
  const [duo, ...others] = groupSims4Duos(clips);
  assert.equal(duo.id, 'a2a_bed_example');
  assert.deepEqual(duo.phases.map(phase => phase.name), ['start', 'idle', 'loop2', 'loop10', 'stop']);
  assert.ok(duo.phases.every(phase => phase.x.name.replace(/_x$/, '_y') === phase.y.name));
  assert.deepEqual(others, []);
});

test('la timeline du duo conserve les deux rôles et permet de rejoindre la dernière image', () => {
  const variants = ['start', 'loop', 'stop'].map(id => ({
    id, controllers: {
      x: { clip: id + '_x', transitionIn: id === 'loop' ? 0.25 : null },
      y: { clip: id + '_y' },
    },
  }));
  const player = new DuoSequence({}, variants, [1, 3, 2]);
  player.seek(1.125);
  assert.deepEqual(player.frame.map(part => [part.variant.id, part.time, part.weight]),
    [['start', 1, 0.5], ['loop', 0.125, 0.5]]);
  player.seek(player.clock.duration);
  assert.equal(player.frame[0].variant.controllers.y.clip, 'stop_y');
  assert.equal(player.frame[0].time, 2);
});
