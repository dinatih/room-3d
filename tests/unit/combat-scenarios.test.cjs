const { test } = require('node:test');
const assert = require('node:assert/strict');
require('../support/load-ts.cjs');
const {
  COMBAT_PRESETS,
  MILEY_COMBAT_MULTI_ACTORS,
  combatScenarioToMultiActorClips,
  generateCombatScenario,
  getAvailableCombatMultiActorIds,
} = require('../../src/features/scene/animations/combatScenarios.ts');
const { getMultiActorAnimationDef } = require('../../src/features/scene/animations/multiActorAnimations.ts');

test('tous les duos Miley combat sont présents et valides dans MULTI_ACTOR_ANIMATIONS', () => {
  assert.equal(MILEY_COMBAT_MULTI_ACTORS.length, 21);
  const available = getAvailableCombatMultiActorIds();
  assert.equal(available.length, 21);
  for (const meta of MILEY_COMBAT_MULTI_ACTORS) {
    const def = getMultiActorAnimationDef(meta.multiActorId);
    assert.ok(def, `MultiActor manquant : ${meta.multiActorId}`);
    assert.equal(def.isCombat, true);
    assert.ok(def.duration > 0);
  }
});

test('les presets de combat génèrent des étapes cohérentes et ajoutent le CPR après un KO', () => {
  assert.equal(COMBAT_PRESETS.length, 3);
  for (const preset of COMBAT_PRESETS) {
    assert.ok(preset.steps.length >= 5);
    assert.ok(preset.totalDuration > 0);
    const flat = combatScenarioToMultiActorClips(preset);
    assert.equal(flat.length, preset.steps.length);
  }
  const sparring = COMBAT_PRESETS.find(p => p.id === 'sparring_amical');
  assert.ok(sparring);
  assert.notEqual(sparring.steps[sparring.steps.length - 1].multiActorId, 'cpr');

  for (const id of ['duel_technique', 'bagarre_intense']) {
    const preset = COMBAT_PRESETS.find(p => p.id === id);
    assert.ok(preset);
    assert.notEqual(preset.winner, 'draw');
    const ko = preset.steps[preset.steps.length - 2];
    const cpr = preset.steps[preset.steps.length - 1];
    assert.equal(ko.phase, 'ko');
    assert.ok(ko.hpAfter[0] === 0 || ko.hpAfter[1] === 0);
    assert.equal(cpr.multiActorId, 'cpr');
    assert.equal(cpr.phase, 'recovery');
    assert.equal(cpr.swapRoles, preset.winner === 1);
    assert.equal(preset.winner === 0 ? cpr.animA : cpr.animB, 'administering-cpr');
    assert.equal(preset.winner === 0 ? cpr.animB : cpr.animA, 'receiving-cpr');
  }
});

test('generateCombatScenario est déterministe avec une seed et respecte le vainqueur demandé', () => {
  const a = generateCombatScenario({ seed: 42, preferredWinner: 1 });
  const b = generateCombatScenario({ seed: 42, preferredWinner: 1 });
  assert.deepEqual(a, b);
  assert.equal(a.winner, 1);
  assert.equal(a.steps[0].phase, 'standoff');
  const ko = a.steps[a.steps.length - 2];
  const cpr = a.steps[a.steps.length - 1];
  assert.equal(ko.phase, 'ko');
  assert.equal(ko.hpAfter[0], 0);
  assert.equal(cpr.multiActorId, 'cpr');
  assert.equal(cpr.animB, 'administering-cpr');
  assert.equal(cpr.animA, 'receiving-cpr');

  const noKo = generateCombatScenario({ seed: 42, allowKo: false });
  assert.notEqual(noKo.steps[noKo.steps.length - 1].multiActorId, 'cpr');
});
