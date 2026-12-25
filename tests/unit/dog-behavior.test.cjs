const { it } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const THREE = require('three');
const { load } = require('../support/load-ts.cjs');

const clips = require('../../src/features/scene/items/dogLifeClips.ts');

const dogs = load('src/features/scene/items/dogBehavior.ts', {
  './dogLifeClips': clips,
  three: THREE,
  '../sims4/objects/SpatialZone': { SpatialZoneManager: { getZoneAt: () => null } },
  '../sims4/routing/routeService': {
    randomReachableTarget: () => ({ x: 100, z: 100 }),
    getNavigationGraph: () => ({ canReach: () => true }),
    followRoute: (_route, _id, _start, target) => ({ x: target.x, z: target.z }),
    resetRoute() {},
    createRouteState: () => ({}),
  },
  '../sims4/routing/groundElevation': { getWalkableGroundY: () => 0 },
  '../sims4/routing/obstacles': { getAgentProfile: () => ({ radius: 10, height: 30 }) },
  '../sims4/routing/avoidance': {
    computeSteeringVector: () => ({ steerX: 0, steerZ: 0 }),
    computeRotYStep: (_yaw, target) => target,
    reserveAgentDestination() {},
    isAgentDestinationFree: () => true,
  },
  '@features/ui/AppConsole': { appLog() {} },
  './dogBowlData': { dogFeedingStation: { position: null } },
  '../sims4/routing/navigationScope': {
    NavigationScope: class { poll(fn) { fn(); } clear() {} },
    navigationValue: (_k, fn) => fn(),
  },
  '../camera/subjectControls': { SubjectDriver: class {} },
});

it('joue le reniflement sur place en one-shot puis enchaîne une autre pause', () => {
  assert(clips.DOG_PAUSES.includes('sniff'));
  assert(clips.DOG_ONE_SHOTS.includes('sniff'));

  const parent = new THREE.Group();
  const root = new THREE.Group();
  parent.add(root);
  const calls = [];
  const state = dogs.createDogBehavior();
  const context = {
    id: 'shiba',
    root,
    walkSpeed: 50,
    lieTransitions: false,
    pauses: ['sniff'],
    play(action, once = false) {
      calls.push({ action, once });
      return 4.367;
    },
  };

  dogs.startDogPause(state, context);
  assert.equal(state.mode, 'rest');
  assert.equal(state.action, 'sniff');
  assert.deepEqual(calls.at(-1), { action: 'sniff', once: true });

  dogs.updateDogBehavior(state, { ...context, pauses: ['idle'] }, state.remaining);
  assert.equal(state.mode, 'rest');
  assert.equal(state.action, 'idle');
  assert.equal(root.position.x, 0);
  assert.equal(root.position.z, 0);
});

it('n’utilise jamais le reniflement comme allure de déplacement autonome', () => {
  const parent = new THREE.Group();
  const root = new THREE.Group();
  parent.add(root);

  for (let i = 0; i < 40; i++) {
    const state = dogs.createDogBehavior();
    state.mode = 'rest';
    state.action = 'idle';
    state.remaining = 0.01;
    const calls = [];
    const context = {
      id: 'shiba',
      root,
      walkSpeed: 50,
      canWalk: true,
      lieTransitions: false,
      pauses: ['idle', 'rest', 'sniff'],
      play(action, once = false) {
        calls.push({ action, once });
        return 2;
      },
    };

    dogs.updateDogBehavior(state, context, 0.02);
    assert.equal(state.mode, 'move');
    assert(state.gait === 'walk' || state.gait === 'run', `Unexpected gait ${state.gait}`);
    assert.notEqual(state.action, 'sniff');
    assert.notEqual(calls.at(-1)?.action, 'sniff');
  }
});

it('déclare sniff dans SIMS4_DOG_PAUSES sans activer canSniff sur SimsDogActor', () => {
  const src = fs.readFileSync('src/features/scene/items/SimsDogActor.tsx', 'utf8');
  assert.match(src, /SIMS4_DOG_PAUSES[^;]*'sniff'/);
  assert.doesNotMatch(src, /canSniff\s*:/);
});
