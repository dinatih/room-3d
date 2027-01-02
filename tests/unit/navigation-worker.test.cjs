const { describe, it } = require('node:test');
const assert = require('node:assert/strict');
const { load } = require('../support/load-ts.cjs');
const geometry = require('../../src/features/scene/sims4/routing/geometry.ts');
const meshModule = require('../../src/features/scene/sims4/routing/mesh.ts');
const queries = require('../../src/features/scene/sims4/routing/queries.ts');
const scopes = require('../../src/features/scene/sims4/routing/routingScope.ts');
const surfaces = [[geometry.rectangle(0, 0, 400, 400)]];
const definition = { solids: [], surfaces };
const snapshot = () => queries.buildNavigationGraph(definition).snapshot();
const approach = { owner: 'fixture', goal: { x: 0, z: 0 }, start: { x: -80, z: 0 }, owned: [], surfaces,
  actors: [], exiting: false, flexible: false, escape: [] };
const duo = { anchor: { x: 0, z: 0 }, offsets: [{ x: 20, z: 0 }], partner: definition, surfaces };
const clientModule = (journal = []) => load('src/features/scene/sims4/routing/pathfindingClient.ts', {
  '@/devLog': { devLog: entry => journal.push(entry), NAV_TRACE_ENABLED: true },
  './routingScope': scopes, './mesh': meshModule, './queries': queries, '../../cameraState': { cameraState: {} },
}, source => source.replaceAll('import.meta.url', "'file:///navigation.ts'").replace(/if \(import\.meta\.hot\)[\s\S]*$/, ''));

function withWorker(exercise) {
  const previous = globalThis.self, messages = [];
  globalThis.self = { postMessage: message => messages.push(message) };
  try {
    load('src/features/scene/sims4/routing/pathfinding.worker.ts', { './geometry': geometry, './queries': queries, './mesh': meshModule });
    let id = 0;
    exercise(request => { globalThis.self.onmessage({ data: { id: ++id, sentAt: performance.timeOrigin + performance.now(), ...request } }); return messages.pop(); });
  } finally { if (previous === undefined) delete globalThis.self; else globalThis.self = previous; }
}

describe('Construction du réseau et requêtes géométriques dans le worker', () => {
  it('envoie les constructions indépendantes sans attendre un aller-retour de la page', () => {
    const previous = globalThis.Worker, sent = [];
    let worker;
    globalThis.Worker = class { constructor() { worker = this; } postMessage(message) { sent.push(message); } };
    try {
      const client = clientModule();
      const definitions = Array.from({ length: 25 }, (_, i) => ({ ...definition, solids: [{ polygon: geometry.rectangle(i * 10, 0, 4, 4), radius: 1 }] }));
      const readers = definitions.map(d => client.prepareNavigationGraph(d));
      const builds = sent.filter(message => message.query?.kind === 'build');
      assert.equal(builds.length, definitions.length, 'All work must reach the worker before the first response is delivered');
      readers[0].cancel();
      for (const build of builds) worker.onmessage({ data: { id: build.id, graphId: build.graphId, ok: true, milliseconds: 0, queueMilliseconds: 0, result: queries.buildNavigationGraph(build.definition).snapshot() } });
      assert.equal(client.pathfindingStats.running, false);
      assert.equal(client.pathfindingStats.queued, 0);
      assert.equal(client.pathfindingStats.cancelled, 1);
      assert(readers.slice(1).every(reader => reader.read().id === reader.id));
      readers.forEach(reader => reader.cancel());
    } finally { if (previous === undefined) delete globalThis.Worker; else globalThis.Worker = previous; }
  });
  it('partage une seule construction entre 25 lecteurs et ne libère le réseau qu’au dernier départ', () => {
    const previous = globalThis.Worker, sent = [];
    let worker;
    globalThis.Worker = class { constructor() { worker = this; } postMessage(message) { sent.push(message); } };
    try {
      const client = clientModule();
      const readers = Array.from({ length: 25 }, () => client.prepareNavigationGraph(structuredClone(definition)));
      assert.equal(sent.length, 1, 'Identical geometry must be built once, including concurrent requests');
      const build = sent.shift();
      assert(readers.every(reader => reader.pending && reader.id === build.graphId));
      worker.onmessage({ data: { id: build.id, graphId: build.graphId, ok: true, milliseconds: 0, queueMilliseconds: 0, result: snapshot() } });
      const graph = readers[0].read();
      assert(readers.every(reader => !reader.pending && reader.read() === graph));
      for (const reader of readers.slice(0, -1)) { reader.cancel(); reader.cancel(); }
      assert.equal(sent.length, 0, 'One owner must not release another owner’s graph');
      readers.at(-1).cancel();
      assert.deepEqual(sent.shift(), { release: graph.id });
      const replacement = client.prepareNavigationGraph(definition);
      assert.notEqual(replacement.id, graph.id, 'Unused geometry must not remain cached forever');
      const different = client.prepareNavigationGraph({ ...definition, solids: [{ polygon: geometry.rectangle(0, 0, 10, 10), radius: 6 }] });
      assert.notEqual(different.id, replacement.id, 'Different collision geometry must remain separate');
      replacement.cancel(); different.cancel();
    } finally { if (previous === undefined) delete globalThis.Worker; else globalThis.Worker = previous; }
  });
  it('quitte un meuble du côté connecté à la prochaine destination', () => {
    const furniture = geometry.rectangle(0, 0, 40, 400);
    const graph = queries.buildNavigationGraph({ ...definition, solids: [{ polygon: furniture, radius: 0 }] });
    const goal = { x: 100, z: 0 };
    const candidates = queries.objectApproachCandidates({ ...approach, goal, start: { x: -15, z: 0 },
      owned: [{ polygon: furniture, radius: 0 }], exiting: true }, graph);
    assert(candidates.length > 0);
    assert(candidates.every(point => graph.canReach(point, goal)), 'La sortie la plus proche à gauche est une impasse');
    assert(candidates[0].x > 0);
  });
  it('sépare calcul, file, messages et reprise sans compter deux fois une lecture', () => {
    const previousWorker = globalThis.Worker, previousClock = globalThis.performance, sent = [];
    let worker, now = 10;
    globalThis.performance = { timeOrigin: 0, now: () => now };
    globalThis.Worker = class { constructor() { worker = this; } postMessage(message) { sent.push(message); } };
    try {
      const journal = [], client = clientModule(journal);
      const answer = (request, milliseconds, result, queueMilliseconds = 0) => worker.onmessage({ data: { id: request.id, graphId: request.graphId, ok: true, milliseconds, queueMilliseconds, result } });
      const preparation = client.prepareNavigationGraph(definition), build = sent.shift();
      assert.equal(preparation.pending, true);
      assert(!journal.some(entry => entry.action === 'nav_job_wait'), 'Checking preparation must not count as a blocked actor');
      assert.throws(() => preparation.read(), err => err instanceof scopes.RoutingPending);
      now = 30; answer(build, 7, snapshot());
      assert.equal(preparation.pending, false);
      now = 42; const graph = preparation.read(); preparation.read();
      const first = new scopes.RoutingScope(), second = new scopes.RoutingScope();
      const readFirst = () => client.readMultiActorAnchor(graph, duo), readDuo = () => client.readMultiActorAnchor(graph, { ...duo, anchor: { x: 10, z: 0 } });
      assert.throws(() => first.run(readFirst), err => err instanceof scopes.RoutingPending);
      const pendingApproach = sent.shift();
      now = 50; assert.throws(() => second.run(readDuo), err => err instanceof scopes.RoutingPending);
      assert.equal(sent.length, 1, 'The worker must receive the next request before the main thread consumes the previous response');
      const pendingDuo = sent.shift();
      now = 70; answer(pendingApproach, 20, duo.anchor);
      now = 90; answer(pendingDuo, 5, duo.anchor, 20);
      now = 95; assert.deepEqual(first.run(readFirst), duo.anchor);
      now = 100; assert.deepEqual(second.run(readDuo), duo.anchor);
      const completed = journal.find(entry => entry.action === 'nav_job_completed' && entry.data.jobId === pendingApproach.id);
      assert.equal(completed.data.graphId, graph.id);
      assert.equal(completed.data.workerMs, 20);
      assert(journal.some(entry => entry.action === 'nav_job_consumed' && entry.data.jobId === pendingApproach.id));
      const timing = (workerMs, deliveryMs, resumeMs, maxTotalMs, queueMs = 0) => ({ completed: 1, consumed: 1, queueMs, workerMs, localMs: 0, deliveryMs, resumeMs, maxTotalMs });
      assert.deepEqual(client.pathfindingStats.timings.build, timing(7, 13, 12, 32));
      assert.deepEqual(client.pathfindingStats.timings['multi-actor'], { completed: 2, consumed: 2, queueMs: 20, workerMs: 25, localMs: 0, deliveryMs: 23, resumeMs: 35, maxTotalMs: 53 });
      assert.deepEqual(client.findPath(graph, { x: 0, z: 0 }, { x: 30, z: 0 }), [{ x: 30, z: 0 }]);
      assert.equal(sent.length, 0, 'A route on the prepared network must not wait for the worker');
      assert.equal(client.pathfindingStats.timings.path.completed, 1);
      const error = Object.assign(new Error('invalid funnel'), { cause: { start: { x: 1, z: 2 } } });
      assert.throws(() => client.findPath({ ...graph, find() { throw error; } }, { x: 0, z: 0 }, { x: 30, z: 0 }), caught => caught === error);
      assert.equal(journal.at(-1).action, 'nav_path_error'); assert.equal(journal.at(-1).data.error, error);
      preparation.cancel();
    } finally { globalThis.performance = previousClock; if (previousWorker === undefined) delete globalThis.Worker; else globalThis.Worker = previousWorker; }
  });

  it('conserve les lecteurs actifs et calcule trajets et accessibilités sans aller-retour', () => {
    const previous = globalThis.Worker, sent = [];
    let worker;
    globalThis.Worker = class { constructor() { worker = this; } postMessage(message) { sent.push(message); } };
    try {
      const client = clientModule(), preparation = client.prepareNavigationGraph(definition), release = preparation.retain();
      const build = sent.shift();
      worker.onmessage({ data: { id: build.id, graphId: build.graphId, ok: true, milliseconds: 0, queueMilliseconds: 0, result: snapshot() } });
      const graph = preparation.read(), scope = new scopes.RoutingScope();
      const operation = () => client.readMultiActorAnchor(graph, duo);
      assert.throws(() => scope.run(operation), err => err instanceof scopes.RoutingPending);
      const pending = sent.shift();
      preparation.cancel();
      assert.equal(sent.length, 0, 'Cache replacement must not cancel an active reader');
      worker.onmessage({ data: { id: pending.id, graphId: pending.graphId, ok: true, milliseconds: 0, queueMilliseconds: 0, result: duo.anchor } });
      assert.deepEqual(scope.run(operation), duo.anchor);
      assert(graph.canReach({ x: 0, z: 0 }, { x: 20, z: 0 }));
      assert.deepEqual(graph.findReachable({ x: 0, z: 0 }, [{ x: 500, z: 0 }, { x: 20, z: 0 }]), { x: 20, z: 0 });
      assert(client.findPath(graph, { x: -80, z: 0 }, { x: 80, z: 0 }));
      assert.equal(sent.length, 0, 'Movement and availability use the persistent local network');
      assert.deepEqual(client.readObjectApproach(graph, approach), [approach.goal]);
      assert.equal(sent.length, 0, 'An accessible free slot is also resolved immediately');
      release(); assert.deepEqual(sent, [{ release: graph.id }]);
      preparation.cancel(); assert.equal(sent.length, 1);
      assert.throws(() => preparation.retain(), /released navigation graph/);
    } finally { if (previous === undefined) delete globalThis.Worker; else globalThis.Worker = previous; }
  });

  it('transfère un réseau réutilisable avec les mêmes collisions et les mêmes chemins', () => withWorker(send => {
    const fixture = { ...definition, solids: [{ polygon: geometry.rectangle(0, 0, 40, 80), radius: 4 }] };
    const reference = queries.buildNavigationGraph(fixture), built = send({ graphId: 1, definition: fixture, query: { kind: 'build' } });
    assert(built.ok);
    const restored = meshModule.NavigationMesh.restore(structuredClone(built.result));
    assert.deepEqual(restored.obstacles, reference.obstacles);
    for (const start of [{ x: -80, z: 0 }, { x: 0, z: 0 }]) {
      const target = { x: 80, z: 0 };
      assert.equal(restored.canReach(start, target), reference.canReach(start, target));
      assert.deepEqual(restored.find(start, target), reference.find(start, target));
    }
  }));

  it('libère explicitement les réseaux et signale les coordonnées invalides', () => withWorker(send => {
    for (const graphId of [1, 2]) assert(send({ graphId, definition, query: { kind: 'build' } }).ok);
    assert.equal(send({ release: 1 }), undefined);
    const released = send({ graphId: 1, query: { kind: 'multi-actor', multiActor: duo } });
    assert(!released.ok); assert.match(released.error, /unknown graph/);
    assert(send({ graphId: 2, query: { kind: 'multi-actor', multiActor: duo } }).ok);
    const invalid = send({ graphId: 2, query: { kind: 'multi-actor', multiActor: { ...duo, anchor: { x: NaN, z: 0 } } } });
    assert(!invalid.ok); assert.match(invalid.error, /Non-finite/);
  }));

  it('sélectionne une approche hors du meuble avec la contrainte de façade', () => withWorker(send => {
    const obstacle = geometry.rectangle(0, 0, 40, 40), fixture = { ...definition, solids: [{ polygon: obstacle, radius: 4 }] };
    const built = send({ graphId: 1, definition: fixture, query: { kind: 'build' } });
    const restored = meshModule.NavigationMesh.restore(built.result);
    const candidates = queries.objectApproachCandidates({ ...approach, owned: [{ polygon: obstacle, radius: 4 }], start: { x: 0, z: -80 },
      region: { x: 0, z: 0, rotation: 0, width: 40 } }, restored);
    assert(candidates.length > 0);
    const point = candidates[0];
    assert(point.z <= 0 && Math.abs(point.x) <= 20);
    assert(!geometry.insideObstacle(point, built.result.obstacles));
    assert(queries.buildNavigationGraph(fixture).canReach(approach.start, point));
  }));
});
