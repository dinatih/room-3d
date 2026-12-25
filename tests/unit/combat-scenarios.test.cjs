const { test } = require('node:test');
const assert = require('node:assert/strict');
require('../support/load-ts.cjs');
const {
  COMBAT_PRESETS,
  MILEY_COMBAT_DUOS,
  combatScenarioToDuoClips,
  generateCombatScenario,
  getAvailableCombatDuoIds,
} = require('../../src/features/scene/animations/combatScenarios.ts');
const { getDuoAnimationDef } = require('../../src/features/scene/animations/duoAnimations.ts');

test('tous les duos Miley combat sont présents et valides dans DUO_ANIMATIONS', () => {
  assert.equal(MILEY_COMBAT_DUOS.length, 21);
  const available = getAvailableCombatDuoIds();
  assert.equal(available.length, 21);
  for (const meta of MILEY_COMBAT_DUOS) {
    const def = getDuoAnimationDef(meta.duoId);
    assert.ok(def, `Duo manquant : ${meta.duoId}`);
    assert.equal(def.isCombat, true);
    assert.ok(def.duration > 0);
  }
});

test('les presets de combat génèrent des étapes cohérentes avec relevés automatiques', () => {
  assert.equal(COMBAT_PRESETS.length, 3);
  for (const preset of COMBAT_PRESETS) {
    assert.ok(preset.steps.length >= 5);
    assert.ok(preset.totalDuration > 0);
    const flat = combatScenarioToDuoClips(preset);
    assert.equal(flat.length, preset.steps.length);
  }
  const duel = COMBAT_PRESETS.find(p => p.id === 'duel_technique');
  assert.ok(duel);
  assert.ok(duel.steps.some(step => step.kind === 'recovery'));
  assert.notEqual(duel.winner, 'draw');
  const last = duel.steps[duel.steps.length - 1];
  assert.equal(last.phase, 'ko');
  assert.ok(last.hpAfter[0] === 0 || last.hpAfter[1] === 0);
});

test('generateCombatScenario est déterministe avec une seed et respecte le vainqueur demandé', () => {
  const a = generateCombatScenario({ seed: 42, preferredWinner: 1 });
  const b = generateCombatScenario({ seed: 42, preferredWinner: 1 });
  assert.deepEqual(a, b);
  assert.equal(a.winner, 1);
  assert.equal(a.steps[0].phase, 'standoff');
  assert.equal(a.steps[a.steps.length - 1].phase, 'ko');
  assert.equal(a.steps[a.steps.length - 1].hpAfter[0], 0);
});
