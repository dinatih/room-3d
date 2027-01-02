const { it } = require('node:test');
const assert = require('node:assert/strict');
const { load } = require('../support/load-ts.cjs');
const { CAMERA_SUBJECTS, selectCameraSubject } = load('src/features/scene/camera/cameraSubjects.ts', {
  '../sims4/autonomy/simInfo': require('../../src/features/scene/sims4/autonomy/simInfo.ts'),
});

it('déduit la cible observée du store, sans événement DOM ni copie d’état React', () => {
  for (const cameraMode of ['orbit', 'top', 'iso', 'plane', 'follow', 'fpv']) {
    for (const { id, target } of CAMERA_SUBJECTS) {
      const expected = id !== 'character' && ['follow', 'fpv'].includes(cameraMode) ? id : null;
      assert.equal(selectCameraSubject({ cameraMode, cameraTarget: id }), expected);
      assert.equal(selectCameraSubject({ cameraMode, cameraTarget: target }), expected);
    }
    for (const cameraTarget of ['studio', 'charactersGrid', 'inventoryObjectGrid', 'character', 'plane']) {
      assert.equal(selectCameraSubject({ cameraMode, cameraTarget }), null);
    }
  }
});

it('actualise immédiatement la cible quand le mode ou le sujet sélectionné change', () => {
  const { create } = require('zustand');
  const store = create(() => ({ cameraMode: 'fpv', cameraTarget: 'character' })), changes = [];
  const stop = store.subscribe(state => changes.push(selectCameraSubject(state)));
  store.setState({ cameraTarget: 'unitree-g1' });
  store.setState({ cameraMode: 'follow' });
  store.setState({ cameraTarget: 'ushiro' });
  store.setState({ cameraMode: 'orbit' });
  assert.deepEqual(changes, ['unitree-g1', 'unitree-g1', 'ushiro', null]);
  stop();
});
