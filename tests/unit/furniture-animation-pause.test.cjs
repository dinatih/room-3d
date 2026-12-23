const { test } = require('node:test');
const assert = require('node:assert/strict');
const THREE = require('three');
const { load } = require('../support/load-ts.cjs');

for (const [name, key, clipName, scale] of [
  ['ChestBench', 'chest-bench-open', 'lid_open', 100],
  ['Vatterso20562909', 'vatterso-open', 'lid_open', 100],
  ['VacuumCleaner', 'vacuum-detach-tube', 'detach_tube', 100],
  ['TrashBin', 'bin-toggle', 'bin_open', 1],
]) test(`${name}: pause, resume, endpoint, reversal and mixer disposal`, () => {
  const scene = new THREE.Group();
  const moving = new THREE.Object3D(); moving.name = 'Moving'; scene.add(moving);
  const pedal = new THREE.Object3D(); pedal.name = 'Pedal'; scene.add(pedal);
  const clip = new THREE.AnimationClip(clipName, 2, [new THREE.NumberKeyframeTrack('Moving.position[x]', [0, 2], [0, 10])]);
  const animations = name === 'TrashBin' ? [clip, new THREE.AnimationClip('pedal_press', 2, [new THREE.NumberKeyframeTrack('Pedal.position[y]', [0, 2], [0, 4])])] : [clip];
  const actionState = { [key]: true, previewPaused: true };
  let frame, invalidations = 0, effectIndex = 0;
  const effects = [], sizes = [];
  const runtimeRef = { current: null };
  const dependencies = {
    react: { useRef: () => runtimeRef, useLayoutEffect: (fn, deps) => {
      const index = effectIndex++, previous = effects[index];
      if (!previous || deps.some((value, i) => value !== previous.deps[i])) {
        previous?.cleanup?.(); effects[index] = { deps, cleanup: fn() };
      }
    } },
    'react/jsx-runtime': require('react/jsx-runtime'),
    '@react-three/drei': { useGLTF: { preload() {} } },
    '@react-three/fiber': { useFrame: fn => { frame = fn; }, useThree: () => ({ invalidate: () => invalidations++ }) },
    three: THREE,
    '../useGLTFClone': { preloadSceneGLTF() {}, useGLTFClone: () => ({ scene, animations }) },
    '../utils/useSceneGlass': { useSceneGlass() {} },
    '../glbUtils': { glbLocalBBox: () => new THREE.Box3(new THREE.Vector3(), new THREE.Vector3(1, 1, 1)) },
    '../objectActions': { getObjectActionIds: () => [key] },
    './useDoorOpen': { useDoorOpen: (id, preview, state) => !!state[id] },
  };
  dependencies['./createAnimatedGlbItem'] = load('src/features/scene/items/createAnimatedGlbItem.tsx', dependencies);
  const component = load(`src/features/scene/items/${name}.tsx`, dependencies)[name];
  const render = () => { effectIndex = 0; component({ actionState, isPreview: true, onSize: size => sizes.push(size.toArray()) }); };
  render();
  assert.deepEqual(scene.userData.hoverAction.actions, [key]);
  frame({}, 1);
  assert.equal(moving.position.x, 0);
  actionState.previewPaused = false;
  frame({}, 1);
  assert.equal(moving.position.x, 5);
  const playing = runtimeRef.current;
  render();
  assert.equal(runtimeRef.current, playing, 'un nouveau callback ne recrée pas le lecteur');
  assert.equal(moving.position.x, 5, 'la pose animée est conservée');
  assert.deepEqual(sizes[1], sizes[0]);
  if (name === 'TrashBin') assert.equal(pedal.position.y, 2, 'la pédale avance avec le couvercle');
  frame({}, 1);
  assert.equal(moving.position.x, 10, 'uses clip duration, not a hardcoded endpoint');
  if (name === 'TrashBin') assert.equal(pedal.position.y, 4);
  const count = invalidations;
  frame({}, 1);
  assert.equal(invalidations, count, 'settled animation does not request continuous rendering');
  actionState[key] = false;
  render();
  frame({}, 1);
  assert.equal(moving.position.x, 5, 'closing resumes from the open pose');
  if (name === 'TrashBin') assert.equal(pedal.position.y, 2, 'la pédale revient avec le couvercle');
  frame({}, 1);
  assert.equal(moving.position.x, 0);
  effects.forEach(effect => effect.cleanup?.());
  assert.equal(runtimeRef.current, null);
  assert.equal(scene.scale.x, scale);
});
test('Air Performer respects the selected arc, preview isolation and pause; docked remote follows the model', () => {
  const { AIR_PERFORMER_CONTROLS } = require('../../src/features/home-assistant/airPerformer.ts');
  for (const arc of [45, 90, 180, 270, 350]) {
    const scene = new THREE.Group(), remote = new THREE.Object3D(), pivot = new THREE.Group();
    remote.name = 'RemoteControl'; scene.add(remote);
    let frame, refIndex = 0, linked = true;
    const refs = [{ current: pivot }, { current: 1 }];
    const { AirPerformer } = load('src/features/scene/items/AirPerformer.tsx', {
      react: { useRef: () => refs[refIndex++], useMemo: fn => fn(), useEffect() {}, useLayoutEffect: fn => fn() },
      'zustand/react/shallow': { useShallow: select => select },
      'react/jsx-runtime': require('react/jsx-runtime'),
      '@react-three/drei': { useGLTF: { preload() {} } },
      '@react-three/fiber': { useFrame: fn => { frame = fn; }, useThree: () => ({ invalidate() {} }) },
      three: THREE,
      '../useGLTFClone': { preloadSceneGLTF() {}, useGLTFClone: () => ({ scene }) },
      '../glbUtils': { glbLocalBBox: () => new THREE.Box3(new THREE.Vector3(), new THREE.Vector3(1, 106, 1)) },
      '../objectActions': { getObjectActionIds: () => [] },
      '../utils/useFurnitureToggles': { useFurnitureToggles: () => ({ airPerformerOscillation: 0 }) },
      '../utils/useSceneGlass': { useSceneGlass() {} },
      '../store/useSceneStore': { useSceneStore: selector => selector({}) },
      '../../home-assistant/connection': { useHomeAssistant: () => ({ entities: {} }), isHomeAssistantLinked: () => linked },
      '../../home-assistant/appliances': { applianceValue: () => { throw Error('Preview must not read HA state'); } },
      '../../home-assistant/airPerformer': { AIR_PERFORMER_CONTROLS, AIR_PERFORMER_ACTION_IDS: Object.keys(AIR_PERFORMER_CONTROLS) },
    });
    const actionState = { airPerformerPower: true, airPerformerOscillation: arc, previewPaused: true };
    const rendered = AirPerformer({ isPreview: true, actionState });
    assert.equal(rendered.props.children.props.children.props.object, scene);
    assert.equal(remote.visible, true);
    frame({}, 1);
    assert.equal(pivot.rotation.y, 0);
    actionState.previewPaused = false;
    for (let i = 0; i < 100; i++) {
      frame({}, 1);
      assert(Math.abs(pivot.rotation.y) <= THREE.MathUtils.degToRad(arc) / 2 + Number.EPSILON);
    }
    refIndex = 0;
    linked = false;
    AirPerformer({ remoteDocked: false });
    assert.equal(remote.visible, false, 'external remote must not be duplicated in the GLB');
  }
});
