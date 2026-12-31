const { it } = require('node:test');
const assert = require('node:assert/strict');
const THREE = require('three');
const { load } = require('../support/load-ts.cjs');

function setup(mode = 'orbit', arrowControl = 'camera') {
  let frame;
  const state = { characterX: 0, characterZ: 0, followYaw: 0, positions: {}, recordUserControl() { this.isAIControlled = false; } };
  const constants = load('src/features/scene/camera/cameraConstants.ts', {
    three: THREE, '../wallData': { ROOM_W: 600, ROOM_D: 1000, WALL_H: 250 }, '../cameraState': { cameraState: state },
    '../tvData': require('../../src/features/scene/tvData.ts'),
  });
  const store = { arrowControl, layers: {} };
  const { useCameraFrameUpdate } = load('src/features/scene/camera/useCameraFrameUpdate.ts', {
    react: { useRef: value => ({ current: value }), useEffect() {} },
    '@react-three/fiber': { useFrame: callback => { frame = callback; } },
    three: THREE, './cameraConstants': constants, '../cameraState': { cameraState: state },
    '../store/useSceneStore': { useSceneStore: { getState: () => store } },
  });
  const camera = new THREE.PerspectiveCamera();
  camera.position.set(100, 100, 100);
  camera.lookAt(0, 0, 0);
  camera.updateMatrixWorld();
  const controls = { object: camera, target: new THREE.Vector3(), update() { camera.lookAt(this.target); camera.updateMatrixWorld(); } };
  const ref = current => ({ current });
  const params = {
    camera, ctrlRef: ref(controls), modeRef: ref(mode), planeModeRef: ref(false), topFollowRef: ref(false),
    followPos: ref({ x: 0, y: 100, z: 0 }), followYaw: ref(0), followPitch: ref(0),
    orbitYaw: ref(0), orbitPitch: ref(0), orbitDistance: ref(440), keys: ref(new Set()),
    minimapThrottle: ref(0), updateFollowLook() {}, invalidate() {},
  };
  useCameraFrameUpdate(params);
  return { state, store, params, constants, tick: () => frame(null, 1 / 60) };
}

for (const mode of ['orbit', 'top', 'iso', 'follow', 'fpv']) {
  it(`${mode}: la croix PNJ laisse la pose du personnage à son propre moteur`, () => {
    const { params, state, tick } = setup(mode);
    state.positions.simsa = { x: 12, y: 0, z: 25, yaw: Math.PI };
    const before = params.camera.position.clone();
    params.keys.current.add('character:ArrowUp');
    tick();
    assert.deepEqual(state.positions.simsa, { x: 12, y: 0, z: 25, yaw: Math.PI });
    assert.deepEqual(params.camera.position, before);
    assert.equal(params.orbitPitch.current, 0);
    params.keys.current.clear(); tick();
    assert.equal(state.isMoving, false);
  });

  it(`${mode}: la croix caméra reste indépendante du contrôle clavier PNJ`, () => {
    const { params, state, tick } = setup(mode, 'character');
    const before = params.camera.position.clone();
    params.keys.current.add('camera:ArrowUp');
    tick();
    assert.equal(state.characterZ, 0);
    assert.equal(state.isMoving, false);
    if (mode === 'follow') assert(params.orbitPitch.current > 0);
    else if (mode === 'fpv') assert(params.followPitch.current > 0);
    else assert.notDeepEqual(params.camera.position, before);
  });
}

it('les deux croix peuvent être maintenues et relâchées séparément', () => {
  const { params, state, tick } = setup('follow');
  params.keys.current.add('character:ArrowUp');
  params.keys.current.add('camera:ArrowRight');
  tick();
  assert.equal(state.characterZ, 0);
  assert(params.orbitYaw.current > 0);
  const yaw = params.orbitYaw.current;
  params.keys.current.delete('camera:ArrowRight'); tick();
  assert.equal(state.characterZ, 0);
  assert.equal(params.orbitYaw.current, yaw);
});

it('adresse les boutons et les flèches clavier au Sim sélectionné, en orbite et en FPV', () => {
  const previousDocument = global.document;
  const previousWindow = global.window;
  global.document = new EventTarget();
  global.window = new EventTarget();
  const calls = [];
  const { params, state, store } = setup('orbit', 'character');
  store.activeSimId = 'simsa';
  state.subjectViews = { simsa: {}, dinatih: {} };
  let cleanup;
  const { useCameraShortcuts } = load('src/features/scene/camera/useCameraShortcuts.ts', {
    react: { useRef: current => ({ current }), useEffect: effect => { cleanup = effect(); } },
    three: THREE,
    '../store/randomCharacter': {},
    '../store/useSceneStore': { useSceneStore: { getState: () => store, subscribe: () => () => {} } },
    '../cameraState': { cameraState: state }, '@/appLog': {},
    '../sidepanel/types': {}, './cameraConstants': {}, './cameraUrlParams': {},
    './cameraSubjects': { isSimsCameraSubject: id => id === 'simsa' || id === 'dinatih' },
    './subjectControls': { releaseSubjectInputs() {}, setSubjectInput: (...args) => calls.push(args) },
  });
  try {
    useCameraShortcuts(params);
    const keydown = new Event('keydown', { cancelable: true });
    keydown.key = 'ArrowLeft';
    window.dispatchEvent(keydown);
    assert.deepEqual(calls.shift(), ['simsa', 'character:ArrowLeft', true]);
    params.modeRef.current = 'fpv';
    state.subjectTarget = 'dinatih';
    const direction = (key, pressed) => document.dispatchEvent(new CustomEvent('camera-direction-input', { detail: { key, pressed } }));
    direction('character:ArrowUp', true);
    direction('camera:ArrowLeft', true);
    direction('character:ArrowUp', false);
    assert.deepEqual(calls, [
      ['dinatih', 'character:ArrowUp', true],
      ['dinatih', 'character:ArrowUp', false],
    ]);
    assert(params.keys.current.has('camera:ArrowLeft'));
    assert(!params.keys.current.has('character:ArrowUp'));
  } finally {
    cleanup?.();
    global.document = previousDocument;
    global.window = previousWindow;
  }
});

it('FPV : les virages IA conservent le décalage de vue relatif au regard', () => {
  const { params, state, tick } = setup('fpv');
  state.isAIControlled = true;
  params.keys.current.add('AltArrowLeft');
  tick();
  params.keys.current.clear();
  const offset = params.orbitYaw.current - params.followYaw.current;
  assert(offset > 0);
  for (const yaw of [Math.PI / 2, Math.PI, -Math.PI, 0]) {
    state.followYaw = yaw;
    tick();
    assert(Math.abs(params.orbitYaw.current - params.followYaw.current - offset) < 1e-12);
  }
});

it('FPV Sims : les flèches caméra et Alt inclinent le regard', () => {
  const { params, state, store, tick } = setup('fpv');
  state.subjectTarget = 'dinatih';
  state.subjectViews = { dinatih: { fpv: { anchor: new THREE.Vector3() } } };
  params.keys.current.add('ArrowDown');
  tick();
  assert(params.followPitch.current < 0);

  store.arrowControl = 'character';
  params.keys.current.clear();
  params.keys.current.add('AltArrowUp');
  tick();
  assert.equal(params.followPitch.current, 0);
});
