const { test } = require('node:test');
const assert = require('node:assert/strict');
const { load } = require('../support/load-ts.cjs');

const wall = { axis: 'x', x1: -50, x2: 50, zc: -110 };
const distantPillar = [[1000, 1000], [1010, 1000], [1000, 1010]];
const { createSmartFollowState, solveSmartFollowCamera } = load('src/features/scene/camera/smartFollowCamera.ts', {
  three: require('three'),
  '../wallData': {
    WALL_DEFS: [wall], PILLAR_DEFS: [], DIAG_WALL_DEFS: [], PILLAR_KITE_NE: distantPillar, PILLAR_KITE_SW: distantPillar,
    WALL_THICKNESS: 10, WALL_H: 250,
  },
  '../doorObstacles': {},
  '../sims4/routing/obstacles': {},
  '../photo/clipGeometryY': { MAGAZINE_CUT_HEIGHT: 135 },
  '../building/roofData': {},
});

const focus = { x: 0, y: 120, z: 0 };
const head = { ...focus, y: 155 };
const hips = { ...focus, y: 105 };
const layers = { wallStructure: true, pillarsOnly: false, doors: false, furniture: false, equipment: false, structure: false, cutWalls: true };
const solve = (distance, state = createSmartFollowState(0, distance), side = 0, dt = 0) =>
  solveSmartFollowCamera(head, hips, focus, side, 0, distance, state, dt, false, layers);

test('Smart Follow conserve la vue quand le mur est derrière la caméra', () => {
  assert.deepEqual(solve(100), { pitch: 0, distance: 100 });
  assert.deepEqual(solve(100, undefined, Math.PI), { pitch: 0, distance: 100 });
});

test('Smart Follow contourne le mur en coupe quand il masque le Sim et libère la vue au retour', () => {
  const state = createSmartFollowState(0, 130);
  assert(solve(130, state).pitch > 0);
  for (let frame = 0; frame < 60; frame++) solve(100, state, 0, 1 / 60);
  assert.equal(state.isAdjusted, false);
  assert(state.effectivePitch < 0.1);
});
