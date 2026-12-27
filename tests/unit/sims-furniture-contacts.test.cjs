const { it } = require('node:test');
const assert = require('node:assert/strict');
const { readFile } = require('node:fs/promises');
const THREE = require('three');
const { load } = require('../support/load-ts.cjs');
const settingsModule = require('../../src/features/scene/sims4/postures/furnitureContacts.ts');
const { SIMS4_HOUSEHOLD, isSims4ShowerAnimation } = require('../../src/features/sims4-comparison/sims4HouseholdAnimations.ts');
const { FURNITURE_ANCHORS, editFurnitureOffset, furnitureOffset, initialFurnitureContacts, saveFurnitureContacts } = settingsModule;
const defaults = { target: 'counter', show: true, paused: false, ik: true, calibrations: { furniture: {}, animations: {}, models: {} } };

it('isole le calage d’un modèle et retrouve le réglage commun après réinitialisation', () => {
  const clip = SIMS4_HOUSEHOLD.prepare[0];
  const base = editFurnitureOffset(defaults, undefined, [1, 0, 0]);
  const model = editFurnitureOffset(base, undefined, [2, 0, 0], 'native');
  const adjusted = editFurnitureOffset(model, clip, [3, 0, 0], 'native');
  assert.deepEqual(furnitureOffset(adjusted, 'counter', clip, 'native'), [3, 0, 0]);
  assert.deepEqual(furnitureOffset(adjusted, 'counter', clip, 'mannequin'), [1, 0, 0]);
  assert.deepEqual(furnitureOffset(editFurnitureOffset(adjusted, clip, undefined, 'native'), 'counter', clip, 'native'), [2, 0, 0]);
});

it('enregistre les calages, avec priorité au clip et rétablissement du réglage du meuble', () => {
  const descriptor = Object.getOwnPropertyDescriptor(globalThis, 'localStorage');
  const storage = new Map();
  Object.defineProperty(globalThis, 'localStorage', { configurable: true, value: {
    getItem: key => storage.get(key), setItem: (key, value) => storage.set(key, value),
  } });
  try {
    const base = editFurnitureOffset(defaults, undefined, [2, -3, 5]);
    const clip = SIMS4_HOUSEHOLD.prepare[0];
    const adjusted = editFurnitureOffset(base, clip, [8, 1, 0]);
    saveFurnitureContacts(adjusted.calibrations);
    const loaded = { ...initialFurnitureContacts(), target: 'counter' };
    assert.deepEqual(furnitureOffset(loaded, 'counter'), [2, -3, 5]);
    assert.deepEqual(furnitureOffset(loaded, 'counter', clip), [8, 1, 0]);
    assert.deepEqual(furnitureOffset(editFurnitureOffset(loaded, clip), 'counter', clip), [2, -3, 5]);
    assert.deepEqual(furnitureOffset(loaded, 'oven', clip), [0, 0, 0]);
    saveFurnitureContacts({ furniture: { sofa: [0, 'incorrect', 1] }, animations: {} });
    assert.deepEqual(furnitureOffset(initialFurnitureContacts(), 'sofa'), [0, 0, 0]);
  } finally {
    if (descriptor) Object.defineProperty(globalThis, 'localStorage', descriptor);
    else delete globalThis.localStorage;
  }
});

function fixture() {
  const world = new THREE.Group(), body = new THREE.Group(), rig = new THREE.Group();
  world.add(body);
  body.add(rig);
  const bones = new Map();
  function node(parent, name, x, y, z) {
    const object = new THREE.Object3D();
    object.name = name;
    object.position.set(x, y, z);
    parent.add(object);
    bones.set(name, object);
    return object;
  }
  node(rig, 'b__Spine2__', 0, 100, 0);
  for (const [sign, side] of [[-1, 'R'], [1, 'L']]) {
    const arm = node(rig, `b__${side}_UpperArm__`, sign * 12, 118, 0);
    const elbow = node(arm, `b__${side}_Forearm__`, 0, -20, 9);
    const hand = node(elbow, `b__${side}_Hand__`, 0, -10, 14);
    node(hand, `b__${side}_Stigmata`, 0, 0, 3);
    const thigh = node(rig, `b__${side}_Thigh__`, sign * 8, 70, 0);
    const calf = node(thigh, `b__${side}_Calf__`, 0, -33, 6);
    const foot = node(calf, `b__${side}_Foot__`, 0, -32, -6);
    node(foot, `b__${side}_Toe__`, 0, -3, 6);
  }
  const calls = [];
  const { bindObjectContacts } = load('src/features/scene/sims4/interactions/objectContacts.ts', {
    three: THREE,
    '../../../sims4-comparison/sims4CuddlePose': { solveLimb(chain, goal) { calls.push({ chain, goal: goal.position.clone(), weight: goal.weight }); chain[0].rotateZ(0.1); } },
    '../../../sims4-comparison/sims4HouseholdAnimations': { SIMS4_HOUSEHOLD, isSims4ShowerAnimation },
    '../../items/NinjaSP101': { NINJA_DOOR_DURATION: 0.8 },
    '../postures/furnitureContacts': settingsModule,
    '../../utils/sceneAnchorCache': require('../../src/features/scene/utils/sceneAnchorCache.ts'),
  });
  const action = clip => ({ getClip: () => ({ name: clip, duration: 1 }), time: 0.5, getEffectiveWeight: () => 1 });
  return { world, body, node, bones, calls, action, contacts: bindObjectContacts(world, rig, body) };
}

it('projette la main dans le repère du meuble et restaure la rotation au démontage de la pose', () => {
  const { world, node, calls, action, contacts } = fixture();
  const counter = node(world, FURNITURE_ANCHORS.counter, 0, 93, 0);
  counter.rotateY(Math.PI / 2);
  counter.scale.setScalar(100);
  const adjusted = editFurnitureOffset(defaults, undefined, [4, 0, 0]);
  let marker;
  contacts.apply(action(SIMS4_HOUSEHOLD.prepare[0]), adjusted, (source, target) => { if (source) marker = target.clone(); });
  assert.equal(calls.length, 1);
  assert(Math.abs(marker.z - 22) < 1e-6);
  assert.equal(marker.y, 95);
  assert.notEqual(calls[0].chain[0].rotation.z, 0);
  contacts.restore();
  assert(calls[0].chain[0].quaternion.equals(new THREE.Quaternion()));
  contacts.apply(action(SIMS4_HOUSEHOLD.prepare[0]), { ...adjusted, ik: false });
  assert.equal(calls.length, 1);
});

it('corrige la semelle qui traverse la surface et conserve le pied levé', () => {
  const { world, body, node, bones, calls, action, contacts } = fixture();
  node(world, FURNITURE_ANCHORS.shower, 0, 0, 0);
  body.position.y = -2;
  bones.get('b__R_Thigh__').position.y += 8;
  contacts.apply(action(SIMS4_HOUSEHOLD.shower[0]), { ...defaults, target: 'shower' });
  assert.equal(calls.length, 1);
  assert.equal(calls[0].chain[0].name, 'b__L_Thigh__');
  assert.equal(calls[0].goal.y, 5);
  contacts.restore();
  assert.equal(body.position.y, -2);
});

it('utilise les deux os cibles du meuble pour caler les pieds pendant l’assise', () => {
  const { world, node, calls, action, contacts } = fixture();
  const feet = [node(world, 'LeftTarget', 10, 0, 12), node(world, 'RightTarget', -10, 0, 14)];
  contacts.apply(action('a2o_seated_posture_female_x'), defaults, undefined, 1, feet);
  assert.deepEqual(calls.map(call => call.chain[0].name), ['b__L_Thigh__', 'b__R_Thigh__']);
  assert.deepEqual(calls.map(call => call.goal.toArray()), [[10, 5, 6], [-10, 5, 8]]);
});

it('garde le même appui au changement de clip et le relâche progressivement au lever', () => {
  const { world, node, calls, action, contacts } = fixture();
  const feet = [node(world, 'LeftTarget', 8, 0, 6), node(world, 'RightTarget', -8, 0, 6)];
  const fading = { ...action('a2o_idle_seated_x'), getEffectiveWeight: () => 0.1 };
  contacts.apply(fading, defaults, undefined, 1, feet);
  assert.deepEqual(calls.map(call => call.weight), [1, 1]);
  contacts.restore();
  calls.length = 0;
  contacts.apply(fading, defaults, undefined, 0.5, feet);
  assert.deepEqual(calls.map(call => call.weight), [0.5, 0.5]);
});

it('garde le sol solide dès le début de la transition, même pendant le fondu', () => {
  const { body, bones, calls, action, contacts } = fixture();
  body.position.y = -4;
  bones.get('b__R_Thigh__').position.y += 8;
  const entry = { ...action('stand-to-sit'), time: 0, getEffectiveWeight: () => 0.1 };
  contacts.apply(entry, defaults, undefined, 0, undefined, true);
  assert.equal(calls.length, 1);
  assert.equal(calls[0].chain[0].name, 'b__L_Thigh__');
  assert.equal(calls[0].goal.y, 5);
  assert.equal(calls[0].weight, 1);
  contacts.restore();
  assert(calls[0].chain[0].quaternion.equals(new THREE.Quaternion()));
});

it('garde les personnages de tailles différentes centrés dans la baignoire', async () => {
  const { GLTFLoader } = await import('three/addons/loaders/GLTFLoader.js');
  const { fitBathClip } = require('../../src/features/scene/animations/postureTransition.ts');
  const { getAurigClipUrl } = require('../../src/features/scene/sims4/assetPaths.ts');
  const { BATHTUB, BATH_STANDING_POSITION, BATH_STANDING_YAW } = require('../../src/features/scene/bathtubData.ts');
  const cameraState = { positions: {} };
  const { createPostureDriver } = load('src/features/scene/sims4/postures/actorPostures.ts', {
    three: THREE,
    '../objects/definitionManager': {},
    '../../animations/animationResolver': {},
    '../../animations/postureTransition': {},
    '../../cameraState': { cameraState },
    '../../../sims4-comparison/sims4HouseholdAnimations': { SIMS4_HOUSEHOLD },
    '../interactions/registry': {},
    '../autonomy/life': {},
    './furnitureContacts': settingsModule,
    './seating': { applySeatOffset: rig => rig.position.set(0, 0, 0), SIMS_SEAT_IDLE: 'sitting-idle' },
    './postureGraph': require('../../src/features/scene/sims4/postures/postureGraph.ts'),
    '../../character/walkCadence': {},
  });
  const loader = new GLTFLoader();
  const tub = new THREE.Group();
  tub.position.fromArray(BATHTUB.position);
  tub.rotation.y = BATHTUB.rotation[1];
  const standing = tub.localToWorld(new THREE.Vector3(...BATH_STANDING_POSITION));
  const state = { x: standing.x, y: standing.y, z: standing.z, rotY: tub.rotation.y + BATH_STANDING_YAW };
  const phases = [
    [SIMS4_HOUSEHOLD.bath[0], 'entry'],
    ['a2o_bathtub_takebath_posture_x', undefined],
    [SIMS4_HOUSEHOLD.bath.at(-1), 'exit'],
  ];
  for (const [name, side] of phases) {
    const bytes = await readFile(`public${getAurigClipUrl(name)}`);
    const { scene: rig, animations: [clip] } = await loader.parseAsync(Uint8Array.from(bytes).buffer, '');
    const body = new THREE.Group().add(rig);
    const root = rig.getObjectByName('b__ROOT_bind__');
    const posture = createPostureDriver({ actorId: 'sim', rig });
    const mixer = new THREE.AnimationMixer(rig);
    const action = mixer.clipAction(fitBathClip(clip, side)).setLoop(THREE.LoopOnce, 1).play();
    action.clampWhenFinished = true;
    for (const time of [0, clip.duration / 2, clip.duration]) {
      mixer.setTime(time);
      const sample = scale => {
        rig.scale.setScalar(scale);
        posture.applyTransform({ body, state, action, interactionActive: true });
        return tub.worldToLocal(root.getWorldPosition(new THREE.Vector3()));
      };
      const reference = sample(100);
      if (!side) assert.ok(Math.abs(reference.x) < 0.1);
      for (const scale of [86, 103]) {
        const point = sample(scale);
        assert.ok(Math.hypot(point.x - reference.x, point.z - reference.z) < 0.001, `${name} à l’échelle ${scale}`);
        assert.ok(Math.abs(point.y - reference.y * scale / 100) < 0.001);
      }
    }
  }
});
