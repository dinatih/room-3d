const { it } = require('node:test');
const assert = require('node:assert/strict');
const { load } = require('../support/load-ts.cjs');
const geometry = require('../../src/features/scene/sims4/routing/geometry.ts');
const salsaManifest = require('../../src/features/scene/animations/salsaManifest.json');

const { createSimsSalsaSession } = load('src/features/scene/sims4/autonomy/salsaSession.ts', {
  '../routing/avoidance': { isSimDestinationFree: () => true },
  '../routing/destinations': {
    studioGardenBounds: () => ({ xMin: -100, xMax: 450, zMin: -800, zMax: 0 }),
  },
  '../routing/geometry': geometry,
  '../routing/groundElevation': { getWalkableGroundY: () => 0 },
  '../../animations/salsaManifest': { SALSA_PAIRS: salsaManifest.pairs },
  './autonomousInteractions': { drawWithoutReplacement: (pool, count) => pool.slice(0, count) },
});

const start = { x: 100, z: -300 };
const graph = { obstacles: [], canReach: () => true };

function fakeRelationships() {
  const calls = [];
  return {
    calls,
    met(actors, track, moments) {
      calls.push({ actors, track, moments });
    },
  };
}

it('apparie deux Sims face-à-face, synchronise le couple et accepte jusqu’à 2 couples (4 PNJ)', () => {
  const rel = fakeRelationships();
  const salsa = createSimsSalsaSession(rel);

  const a1 = salsa.join('marissa-sim', start, graph, undefined, 'standard');
  assert.equal(a1.role, 'a');
  assert.equal(a1.openedNewCouple, true);
  assert.equal(salsa.hasOpenCouple(), true);

  // Leader arrivé avant le partenaire : attend en idle.
  const waiting = salsa.sample('marissa-sim');
  assert.equal(waiting.done, false);
  assert.equal(waiting.waitingForPartner, true);
  assert.equal(waiting.clipId, 'salsa-idle-a');

  // Deuxième Sim rejoint le couple ouvert.
  const b1 = salsa.join('dinatih', start, graph);
  assert.equal(b1.role, 'b');
  assert.equal(b1.openedNewCouple, false);
  assert.equal(b1.partner, 'marissa-sim');
  assert.equal(salsa.hasOpenCouple(), false);
  assert.equal(Math.abs(a1.spot.z - b1.spot.z), 104);

  // Deuxième couple simultané : bien séparé du premier.
  const a2 = salsa.join('lucia-sim', start, graph);
  const b2 = salsa.join('sandra-sim', start, graph);
  assert.equal(a2.openedNewCouple, true);
  assert.equal(b2.partner, 'lucia-sim');
  assert.equal(salsa.activeCoupleCount(), 2);
  const dx = Math.abs(a1.spot.x - a2.spot.x);
  const dz = Math.abs(a1.spot.z - a2.spot.z);
  assert.ok(dx >= 179 || dz >= 359, `Couples trop proches: dx=${dx}, dz=${dz}`);

  // 5e Sim refusé.
  assert.equal(salsa.join('helena-sim', start, graph), undefined);

  // Synchronisation exacte intra-couple dès que les deux partenaires sont arrivés.
  salsa.sample('dinatih');
  const sA = salsa.sample('marissa-sim');
  const sB = salsa.sample('dinatih');
  assert.equal(sA.waitingForPartner, false);
  assert.equal(sB.waitingForPartner, false);
  assert.equal(sA.clipTime, sB.clipTime);
  assert.equal(sA.clipId.replace(/-a$/, ''), sB.clipId.replace(/-b$/, ''));

  salsa.tick(12);
  const tA = salsa.sample('marissa-sim');
  const tB = salsa.sample('dinatih');
  assert.equal(tA.clipTime, tB.clipTime);
  assert.equal(tA.clipId.replace(/-a$/, ''), tB.clipId.replace(/-b$/, ''));
});

it('couvre les 8 figures, termine proprement pour les deux partenaires et n’enregistre relationships.met qu’une fois', () => {
  const rel = fakeRelationships();
  const salsa = createSimsSalsaSession(rel);
  salsa.join('marissa-sim', start, graph, undefined, 'extended');
  salsa.join('dinatih', start, graph);
  salsa.sample('marissa-sim');
  salsa.sample('dinatih');

  const seen = new Set();
  for (let i = 0; i < 400; i++) {
    const sample = salsa.sample('marissa-sim');
    if (sample.done) {
      assert.equal(sample.aborted, false);
      break;
    }
    seen.add(sample.clipId.replace(/-[ab]$/, ''));
    salsa.tick(0.5);
  }
  assert.equal(seen.size, 8);

  // Leader quitte en premier après la fin : le partenaire doit quand même obtenir aborted=false.
  salsa.leave('marissa-sim');
  const partnerEnd = salsa.sample('dinatih');
  assert.deepEqual(partnerEnd, { done: true, aborted: false, mode: 'extended', partner: 'marissa-sim' });
  salsa.leave('dinatih');
  assert.equal(salsa.activeCoupleCount(), 0);
  assert.equal(rel.calls.length, 1);
  assert.deepEqual(rel.calls[0].actors, ['marissa-sim', 'dinatih']);
  assert.deepEqual(rel.calls[0].moments, ['danceTogether']);
});

it('réouvre la place si le partenaire annule avant le début et avorte proprement en cours de danse', () => {
  const rel = fakeRelationships();
  const salsa = createSimsSalsaSession(rel);
  salsa.join('marissa-sim', start, graph, undefined, 'standard');
  salsa.join('dinatih', start, graph);
  // Annulation avant démarrage : le slot se rouvre.
  salsa.leave('dinatih');
  assert.equal(salsa.hasOpenCouple(), true);
  const replacement = salsa.join('lucia-sim', start, graph);
  assert.equal(replacement.partner, 'marissa-sim');

  // Démarrage puis abandon du leader.
  salsa.sample('marissa-sim');
  salsa.sample('lucia-sim');
  salsa.tick(5);
  salsa.leave('marissa-sim');
  const aborted = salsa.sample('lucia-sim');
  assert.equal(aborted.done, true);
  assert.equal(aborted.aborted, true);
  salsa.leave('lucia-sim');
  assert.equal(salsa.activeCoupleCount(), 0);
  assert.equal(rel.calls.length, 0);
});
