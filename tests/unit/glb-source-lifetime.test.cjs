const { it } = require('node:test');
const assert = require('node:assert/strict');
const THREE = require('three');
const { load } = require('../support/load-ts.cjs');
const { disposeModelResources } = require('../../src/features/scene/utils/disposeModelResources.ts');

it('preloads and decodes Draco models with the same local decoder', async t => {
    t.mock.timers.enable({ apis: ['setTimeout'] });
    const calls = [];
    class LocalLoader {
        setDecoderPath(path) { calls.push(['path', path]); return this; }
        preload() { calls.push(['preload', this]); }
        decodeDracoFile() { calls.push(['decode', this]); return Promise.resolve(); }
        dispose() { calls.push(['dispose', this]); }
    }
    class DreiLoader {
        preload() { assert.fail('Drei must use the local decoder for preload'); }
    }
    const { configureSceneDraco } = load('src/features/scene/utils/sceneDracoLoader.ts', {
        'three/examples/jsm/loaders/DRACOLoader.js': { DRACOLoader: LocalLoader },
        'three-stdlib': { DRACOLoader: DreiLoader },
    });
    let adapter;
    configureSceneDraco({ setDRACOLoader: draco => { adapter = draco; } });
    assert.equal(adapter.preload(), adapter);
    await adapter.decodeDracoFile();
    const decoder = calls[1][1];
    assert.deepEqual(calls, [['path', '/draco/'], ['preload', decoder], ['decode', decoder]]);
    t.mock.timers.tick(8000);
    assert.deepEqual(calls.at(-1), ['dispose', decoder]);
});

function fixture(sceneMode) {
    const scene = new THREE.Group(), geometry = new THREE.BoxGeometry(), texture = new THREE.Texture();
    const material = new THREE.MeshStandardMaterial({ map: texture });
    scene.add(new THREE.Mesh(geometry, material), new THREE.Mesh(geometry, material));
    const gltf = { scene, animations: [], parser: { binary: new ArrayBuffer(100) } };
    const effects = [], loads = [], clears = [], disposed = [];
    for (const resource of [geometry, material, texture]) resource.addEventListener('dispose', () => disposed.push(resource));
    const useGLTF = Object.assign(path => { loads.push(path); return gltf; }, { clear: path => clears.push(path), preload() {} });
    const category = {};
    const api = load('src/features/scene/useGLTFClone.ts', {
        react: { createContext: () => ({}), useContext: context => context === category ? null : sceneMode, useMemo: fn => fn(), useEffect: fn => effects.push(fn) },
        '@react-three/drei': { useGLTF }, three: THREE,
        'three/examples/jsm/utils/SkeletonUtils.js': { clone: root => root.clone(true) },
        './sceneLayer': { CategoryLayerContext: category }, '@config': { LAYER_WALKER_DETAIL: 1 },
        './utils/animatedFrustumCulling': {}, './utils/shareSkeletons': { shareSkeletons() {} },
        './sceneModelPaths': { sceneModelPath: path => path === '/model.glb' ? '/model-scene.glb' : path },
        './utils/sceneDracoLoader': { configureSceneDraco() {} },
        './utils/disposeModelResources': { disposeModelResources },
    });
    return { api, gltf, effects, loads, clears, disposed };
}

it('releases full-resolution preview sources only after their last clone unmounts', async () => {
    const f = fixture(false);
    f.api.useGLTFClone('/model.glb'); f.api.useGLTFClone('/model.glb');
    assert.equal(f.gltf.parser, undefined);
    assert.deepEqual(f.loads, ['/model.glb', '/model.glb']);
    const [first, second] = [f.effects.slice(0, 2), f.effects.slice(2)].map(effects => effects.map(effect => effect()));
    first.forEach(cleanup => cleanup());
    await new Promise(resolve => queueMicrotask(resolve));
    assert.deepEqual(f.clears, []); assert.deepEqual(f.disposed, []);
    second.forEach(cleanup => cleanup());
    await new Promise(resolve => queueMicrotask(resolve));
    assert.deepEqual(f.clears, ['/model.glb']); assert.equal(f.disposed.length, 3);
    assert.equal(f.api.hasMountedGLTFClones('/model.glb'), false);
});

it('keeps reduced scene sources cached and leaves unaudited sources alone', () => {
    for (const [sceneMode, path, expected] of [[true, '/model.glb', '/model-scene.glb'], [false, '/other.glb', '/other.glb']]) {
        const f = fixture(sceneMode);
        const clone = f.api.useGLTFClone(path);
        assert.deepEqual(f.loads, [expected]);
        assert.equal(clone.scene.userData.gltfPath, path);
        assert.equal(clone.scene.userData.loadedGltfPath, expected);
        f.effects[0]()();
        assert.deepEqual(f.clears, []); assert.deepEqual(f.disposed, []);
    }
});

it('clone un template préparé sans partager les objets mutables ni les matériaux possédés', () => {
    const f=fixture(true),template=f.gltf.scene.clone(true);
    const prepare=source=>{assert.equal(source,f.gltf.scene);return template;};
    const first=f.api.useGLTFClone('/other.glb',true,prepare).scene;
    const second=f.api.useGLTFClone('/other.glb',true,prepare).scene;
    assert.notEqual(first,template);assert.notEqual(first,second);
    first.children[0].visible=false;first.children[0].position.x=20;
    assert.equal(second.children[0].visible,true);assert.equal(second.children[0].position.x,0);
    assert.equal(template.children[0].visible,true);
    assert.equal(first.children[0].geometry,template.children[0].geometry);
    assert.notEqual(first.children[0].material,second.children[0].material);
    assert.notEqual(first.children[0].material,template.children[0].material);
});
