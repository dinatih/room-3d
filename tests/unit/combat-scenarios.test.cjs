const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
require('../support/load-ts.cjs');
const {
  COMBAT_PRESETS,
  MILEY_COMBAT_MULTI_ACTORS,
  combatScenarioToMultiActorClips,
  generateCombatScenario,
  getAvailableCombatMultiActorIds,
} = require('../../src/features/scene/animations/combatScenarios.ts');
const { getMultiActorAnimationDef } = require('../../src/features/scene/animations/multiActorAnimations.ts');
const manifest = require('../../src/features/scene/animations/mileyHugManifest.json');

const manifestById = new Map(manifest.map(entry => [entry.id, entry]));
const rootRangeCache = new Map();

function readRootRange(clipId) {
  if (rootRangeCache.has(clipId)) return rootRangeCache.get(clipId);
  const entry = manifestById.get(clipId);
  assert.ok(entry, `Manifest manquant pour ${clipId}`);
  const buf = fs.readFileSync(path.join(__dirname, '../../public', entry.path));
  const jsonLen = buf.readUInt32LE(12);
  const json = JSON.parse(buf.subarray(20, 20 + jsonLen).toString('utf8'));
  const bin = buf.subarray(20 + jsonLen + 8);
  const channel = json.animations[0].channels.find(ch =>
    json.nodes[ch.target.node]?.name === 'b__ROOT_bind__' && ch.target.path === 'translation');
  assert.ok(channel, `Piste b__ROOT_bind__.translation manquante pour ${clipId}`);
  const acc = json.accessors[json.animations[0].samplers[channel.sampler].output];
  const bv = json.bufferViews[acc.bufferView];
  const offset = (bv.byteOffset || 0) + (acc.byteOffset || 0);
  const readVec3 = idx => [
    bin.readFloatLE(offset + idx * 12),
    bin.readFloatLE(offset + idx * 12 + 4),
    bin.readFloatLE(offset + idx * 12 + 8),
  ];
  const range = { t0: readVec3(0), t1: readVec3(acc.count - 1) };
  rootRangeCache.set(clipId, range);
  return range;
}

function assertNoCutSwaps(scenario) {
  let prevEndDiffX = null;
  for (const step of scenario.steps) {
    if (step.kind !== 'multi-actor') continue;
    const r0 = readRootRange(step.animA);
    const r1 = readRootRange(step.animB);
    const startDiffX = r0.t0[0] - r1.t0[0];
    const endDiffX = r0.t1[0] - r1.t1[0];
    if (prevEndDiffX !== null) {
      assert.ok(
        prevEndDiffX * startDiffX > 0,
        `Inversion de place entre deux semi-scènes dans ${scenario.id} avant ${step.id} (fin=${prevEndDiffX.toFixed(2)}, début=${startDiffX.toFixed(2)})`,
      );
    }
    prevEndDiffX = endDiffX;
  }
}

test('tous les duos Miley combat sont présents et valides dans MULTI_ACTOR_ANIMATIONS', () => {
  assert.equal(MILEY_COMBAT_MULTI_ACTORS.length, 21);
  const available = getAvailableCombatMultiActorIds();
  assert.equal(available.length, 21);
  for (const meta of MILEY_COMBAT_MULTI_ACTORS) {
    const def = getMultiActorAnimationDef(meta.multiActorId);
    assert.ok(def, `MultiActor manquant : ${meta.multiActorId}`);
    assert.equal(def.isCombat, true);
    assert.ok(def.duration > 0);
    const a = readRootRange(def.animA);
    const b = readRootRange(def.animB);
    const dot = (a.t0[0] - b.t0[0]) * (a.t1[0] - b.t1[0]) + (a.t0[2] - b.t0[2]) * (a.t1[2] - b.t1[2]);
    assert.equal(meta.swapsSide, dot < 0, `swapsSide incohérent pour ${meta.multiActorId} (dot=${dot.toFixed(2)})`);
  }
});

test('les presets de combat génèrent des étapes cohérentes et ajoutent le CPR après un KO', () => {
  assert.equal(COMBAT_PRESETS.length, 3);
  for (const preset of COMBAT_PRESETS) {
    assert.ok(preset.steps.length >= 5);
    assert.ok(preset.totalDuration > 0);
    const flat = combatScenarioToMultiActorClips(preset);
    assert.equal(flat.length, preset.steps.length);
    assertNoCutSwaps(preset);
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

test('generateCombatScenario maintient la continuité des côtés entre toutes les semi-scènes', () => {
  for (let seed = 0; seed < 30; seed++) {
    assertNoCutSwaps(generateCombatScenario({ seed }));
    assertNoCutSwaps(generateCombatScenario({ seed, preferredWinner: 0 }));
    assertNoCutSwaps(generateCombatScenario({ seed, preferredWinner: 1 }));
    assertNoCutSwaps(generateCombatScenario({ seed, allowThrows: false, allowKo: false }));
  }
});
