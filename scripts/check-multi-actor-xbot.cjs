const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const ts = require('typescript');

const root = path.resolve(__dirname, '..');
function load(relativePath, dependencies) {
  const filename = path.join(root, relativePath);
  const code = ts.transpileModule(fs.readFileSync(filename, 'utf8'), {
    compilerOptions: { module: ts.ModuleKind.CommonJS, jsx: ts.JsxEmit.ReactJSX, target: ts.ScriptTarget.ES2022 },
  }).outputText;
  const module = { exports: {} };
  vm.runInNewContext(code, {
    module, exports: module.exports,
    require(id) {
      if (!(id in dependencies)) throw new Error(`Unexpected dependency: ${id}`);
      return dependencies[id];
    },
    document: { dispatchEvent(event) { events.push(event.detail); } },
    CustomEvent: class { constructor(type, options) { this.type = type; this.detail = options.detail; } },
  }, { filename });
  return module.exports;
}
const events = [];
const interx = load('src/features/scene/animations/interxManifest.ts', {
  './interx_manifest.json': { default: require('../src/features/scene/animations/interx_manifest.json') },
});
const registry = load('src/features/scene/animations/animationRegistry.ts', {
  './interxManifest': interx,
  './fabManifest': load('src/features/scene/animations/fabManifest.ts', {}),
  './kitManifest': load('src/features/scene/animations/kitManifest.ts', {}),
});
const multiActor = load('src/features/scene/animations/multiActorAnimations.ts', { './animationRegistry': registry, './interxManifest': interx });
const combatIds = new Set([
  'b1', 'd1', 'd4', 'f2', 'h1', 'h2', 'h4', 'ko1', 'ko2', 'ko3', 'p1', 'p2',
  's1', 's2', 's3', 's4', 's5', 't1', 't3', 't4', 't5', 'double_leg_takedown',
  'double_leg_takedown_pair', 'release_hostage', 'fist_fight', 'taken_hostage',
  'shoulder_throw', 'hell_slammer', 'brutal_assassination', 'multi-actor-martial-arts-combat',
  ...interx.INTERX_MULTI_ACTOR_ANIMATIONS.filter(def => def.isCombat).map(def => def.id),
]);
for (const def of multiActor.MULTI_ACTOR_ANIMATIONS) {
  assert.equal(def.isCombat, combatIds.has(def.id), def.id);
  assert.equal(multiActor.canCharacterPerformMultiActor('xbot', def), def.isCombat);
  assert.equal(multiActor.canCharacterPerformMultiActor('native', def), true);
  for (const leader of ['xbot', 'native', 'rosanna']) {
    for (const partner of ['xbot', 'native', 'rosanna', undefined]) {
      const result = multiActor.resolveMultiActorPreviewParticipants(leader, partner);
      assert.notEqual(result.leaderId, result.partnerId);
      assert.equal(result.leaderId, leader);
      if (partner && partner !== leader) assert.equal(result.partnerId, partner);
    }
  }
}
const fight = multiActor.getMultiActorAnimationDef('fist_fight');
const dance = multiActor.getMultiActorAnimationDef('slow_dance');
assert.equal(multiActor.resolveMultiActorPreviewParticipants('xbot', 'native').leaderId, 'xbot');
assert.equal(multiActor.resolveMultiActorPreviewParticipants('native', 'xbot').partnerId, 'xbot');

const npcIds = new Set(['xbot', 'native', 'rosanna', 'marissa']);
let visible = new Set(npcIds);
const store = { activeCharacterId: 'xbot', layers: { laraCount: 4 }, activeExtraIds: [], activeMainIds: [] };
const cameraState = { positions: { xbot: { x: 0, z: 0 }, native: { x: 10, z: 0 }, rosanna: { x: 20, z: 0 }, marissa: { x: 30, z: 0 } } };
const reservations = new Map();
const objects = {};
for (const [id, pool] of [['dance', ['slow_dance']], ['fight', ['fist_fight']], ['mixed', ['fist_fight', 'slow_dance']]]) {
  objects[id] = { name: id, slots: [{ slotId: 'session', isMultiActor: true, multiActorPool: pool, multiActorCount: pool.length, offset: [0, 0, 0] }] };
}
const manager = load('src/features/scene/ai/multiActorSessionManager.ts', {
  '../animations/multiActorAnimations': multiActor,
  '../animations/multiActorWorldTransform': load('src/features/scene/animations/multiActorWorldTransform.ts', {}),
  './occupancyManager': { ReservationHandler: {
    canUseObject(object, id) { return !objects[object]?.ownerCharacterId || objects[object].ownerCharacterId === id; },
    claimSlot(object, slot, id) { reservations.set(`${object}:${slot}`, id); return true; },
    releaseSlot(object, slot, id) { if (reservations.get(`${object}:${slot}`) === id) reservations.delete(`${object}:${slot}`); },
  } },
  '@features/ui/AppConsole': { appLog() {} },
  '../cameraState': { cameraState },
  '../characterConfig': { AUTONOMOUS_NPC_IDS: npcIds, isCharacterVisibleInMode: id => visible.has(id) },
  './smartObjectRegistry': { getObjectDefinition: id => objects[id] },
  './autonomousActivities': { INITIAL_SMART_OBJECT_BY_CHAR: {} },
  './navigation/multiActorPlacement': { findMultiActorAnchor: anchor => anchor },
  './navigation/service': { getNavigationGraph: () => ({}) },
  './navigation/obstacles': { getSimProfile: () => ({}) },
  '../store/useSceneStore': { useSceneStore: { getState: () => store } },
}).multiActorSessionManager;
function reset() {
  manager.leaveAllSessions();
  events.length = 0;
  reservations.clear();
  visible = new Set(npcIds);
}
function excludesXbot(result) {
  assert.ok(result);
  assert.notEqual(result.targetA, 'xbot');
  assert.notEqual(result.targetB, 'xbot');
  assert.ok(events.every(event => event.targetId !== 'xbot'));
  assert.ok([...reservations.values()].every(id => id !== 'xbot'));
}
objects.private = { ...objects.fight, ownerCharacterId: 'xbot' };
assert.equal(manager.startMultiActorSession('private', 'session', 'native', 'rosanna'), null);
assert.equal(manager.startMultiActorSession('private', 'session', 'xbot', 'native'), null);
assert.equal(events.length, 0, 'Private objects do not invite unauthorized participants');
assert.equal(reservations.size, 0, 'Private objects do not reserve unauthorized multiActor slots');
for (const object of ['dance', 'mixed']) {
  reset(); excludesXbot(manager.startMultiActorSession(object, 'session', 'xbot', 'native'));
  assert.ok(events.some(event => event.forceRole === 'roleA'), 'Replacement leader is invited');
  reset(); excludesXbot(manager.startMultiActorSession(object, 'session', 'native', 'xbot'));
  reset(); excludesXbot(manager.startMultiActorSession(object, 'session'));
}
reset(); assert.equal(manager.startMultiActorSession('fight', 'session', 'xbot', 'native').targetA, 'xbot');
reset(); assert.equal(manager.startMultiActorSession('fight', 'session', 'native', 'xbot').targetB, 'xbot');
reset();
const existing = manager.startMultiActorSession('dance', 'session', 'native', 'rosanna');
assert.ok(existing);
excludesXbot(manager.startMultiActorSession('dance', 'session', 'xbot'));
assert.equal(manager.getSessionFor('xbot'), null);
reset();
visible = new Set(['xbot']);
assert.equal(manager.startMultiActorSession('dance', 'session', 'xbot'), null);
assert.equal(manager.getSessionByObjectId('dance'), null);
assert.equal(events.length, 0);
assert.equal(reservations.size, 0);
reset(); excludesXbot(manager.forceMultiActorAnimation(dance, 'xbot', 'native'));
reset(); excludesXbot(manager.forceMultiActorAnimation(dance, 'native', 'xbot'));
reset();
assert.equal(manager.forceMultiActorAnimation(fight, 'xbot', 'native').targetA, 'xbot');
events.length = 0;
excludesXbot(manager.forceMultiActorAnimation(dance));
assert.equal(manager.getSessionFor('xbot'), null);
reset();
visible = new Set(['xbot']);
assert.equal(manager.forceMultiActorAnimation(dance, 'xbot'), null);
assert.equal(manager.getSessionByObjectId('multi-actor-zone'), null);
assert.equal(reservations.size, 0);
assert.equal(events.length, 0);
reset();
manager.forceMultiActorAnimation(fight, 'native', 'xbot');
const session = manager.getSessionByObjectId('multi-actor-zone');
const snapshot = JSON.stringify(session);
visible = new Set(['xbot']);
events.length = 0;
const before = [...reservations];
assert.equal(manager.forceMultiActorAnimation(dance), null);
assert.equal(JSON.stringify(session), snapshot, 'Failed replacement preserves existing session');
assert.deepEqual([...reservations], before);
assert.equal(events.length, 0);
reset();
manager.startMultiActorSession('dance', 'session', 'native', 'rosanna');
manager.leaveMultiActorZone('rosanna');
events.length = 0;
assert.equal(manager.inviteNearestNpc('native'), 'rosanna');
assert.ok(events.every(event => event.targetId !== 'xbot'));

// Inspect the actual rendered CharacterGroup with lightweight React/Three mocks.
const characters = [...npcIds].map(id => ({ id, name: id, path: `${id}.glb`, isLara: id !== 'xbot', height: 170, variant: 'native' }));
const jsx = (type, props) => ({ type, props });
const group = load('src/features/scene/character/CharacterGroup.tsx', {
  react: { Suspense: 'Suspense', useMemo: fn => fn(), useState: initial => [initial, () => {}], useEffect() {}, createElement: jsx },
  'react/jsx-runtime': { jsx, jsxs: jsx, Fragment: 'Fragment' },
  '@react-three/drei': { useGLTF: { preload() {} } },
  '@features/scene/store/useSceneStore': { useSceneStore: selector => selector({ ...store, layers: { character: true, characterGrid: true, showAllLaraStyles: true, laraCount: 4 } }) },
  './Character': { Character: 'Character' },
  './useCharacterAnimations': { cacheDynamicGLTF() {} },
  '../characterConfig': { CHARACTERS: characters, isCharacterVisibleInMode: () => true },
  '../animations/multiActorAnimations': multiActor,
  '../animations/animationResolver': { getMultiActorAnimationTransformOverride: () => undefined, subscribeAnimationOverrides: () => () => {} },
  './characterGridUtils': { getCharacterGridPosition: index => ({ x: index * 300, y: 0, z: 0 }), getCharacterGridCenterIndex: () => 1 },
});
function renderedCharacters(props) {
  const wrapped = group.CharacterGroup(props);
  const internal = wrapped.props.children;
  const tree = internal.type(internal.props);
  const rendered = [];
  function visit(node) {
    if (!node) return;
    if (Array.isArray(node)) return node.forEach(visit);
    if (node.type === 'Character') rendered.push(node.props);
    else visit(node.props?.children);
  }
  visit(tree);
  return rendered;
}
for (const def of [dance, fight]) {
  for (const leader of ['xbot', 'native']) {
    const rendered = renderedCharacters({ isPreview: true, previewCharacterId: leader, multiActorPartnerId: 'xbot', multiActorAnimDef: def });
    assert.equal(rendered.length, 2);
    assert.equal(rendered[0].id, leader);
    assert.equal(rendered[1].id, leader === 'xbot' ? 'native' : 'xbot');
    assert.equal(rendered[0].characterAnim, def.animA);
    assert.equal(rendered[1].characterAnim, def.animB);
  }
}
const grid = renderedCharacters({ multiActorAnimDef: dance, multiActorPartnerId: 'xbot' });
const xbot = grid.filter(char => char.id === 'xbot');
assert.equal(xbot.length, 1);
assert.equal(xbot[0].characterAnim, 'idle');
assert.equal(xbot[0].multiActorAnimDef, undefined);
assert.equal(grid.filter(char => char.isAnimationMaster).length, 1);
assert.equal(renderedCharacters({ multiActorAnimDef: fight, multiActorPartnerId: 'xbot' }).filter(char => char.id === 'xbot').length, 5);
console.log('MultiActor xbot: classification, previews, grid and session regression checks passed.');
