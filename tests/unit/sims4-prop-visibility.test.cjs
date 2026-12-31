const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const test = require('node:test');

require('../support/load-ts.cjs');
const { resolveSims4PropBone, resolveSims4PropVisible } = require('../../src/features/sims4-comparison/sims4Types.ts');

const PLACEMENTS = path.resolve(__dirname, '../../public/animations/sims4/studio/placements');
const readAttachment = (clip) =>
  JSON.parse(fs.readFileSync(path.join(PLACEMENTS, `${clip}.placement.json`), 'utf8')).propAttachment;

test('shaveFace_mirror_start_x follows dynamic EA shavingCream and razor events', () => {
  const pa = readAttachment('a2o_pubertyBodyChanges_shaveFace_mirror_start_x');
  assert.equal(resolveSims4PropBone('shavingCream', pa, 0.5), 'b__R_Stigmata');
  assert.equal(resolveSims4PropBone('razor', pa, 6.3), 'b__R_Stigmata');

  assert.equal(resolveSims4PropVisible('shavingCream', pa, 0.0, false), false);
  assert.equal(resolveSims4PropVisible('shavingCream', pa, 0.3333, false), true);
  assert.equal(resolveSims4PropVisible('shavingCream', pa, 2.2, false), true);
  assert.equal(resolveSims4PropVisible('shavingCream', pa, 3.0667, false), false);

  assert.equal(resolveSims4PropVisible('razor', pa, 0.0), false);
  assert.equal(resolveSims4PropVisible('razor', pa, 2.2), false);
  assert.equal(resolveSims4PropVisible('razor', pa, 6.19), false);
  assert.equal(resolveSims4PropVisible('razor', pa, 6.2), true);
});

test('shaveFace_mirror_stop_x hides razor dynamically at EA event', () => {
  const pa = readAttachment('a2o_pubertyBodyChanges_shaveFace_mirror_stop_x');
  assert.equal(resolveSims4PropVisible('razor', pa, 0.0), true);
  assert.equal(resolveSims4PropVisible('razor', pa, 0.56), true);
  assert.equal(resolveSims4PropVisible('razor', pa, 0.5667), false);
});

test('shaveFace_mirror_loop1_x keeps razor visible with no visibilityEvents', () => {
  const pa = readAttachment('a2o_pubertyBodyChanges_shaveFace_mirror_loop1_x');
  assert.equal(resolveSims4PropVisible('razor', pa, 2.5), true);
});

test('cologne follows dynamic EA visibility events on left hand', () => {
  const pa = readAttachment('a2a_romantic_NT_cologne_m_succeed_x');
  assert.equal(resolveSims4PropBone('cologne', pa, 2.0), 'b__L_Stigmata');
  assert.equal(resolveSims4PropVisible('cologne', pa, 0.0), false);
  assert.equal(resolveSims4PropVisible('cologne', pa, 1.4667), true);
  assert.equal(resolveSims4PropVisible('cologne', pa, 2.4), true);
  assert.equal(resolveSims4PropVisible('cologne', pa, 3.7333), false);
});
