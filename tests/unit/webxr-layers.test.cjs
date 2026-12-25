const { it } = require('node:test');
const assert = require('node:assert/strict');
const { readFileSync } = require('node:fs');
const { ArrayCamera, Group, PerspectiveCamera, Vector3 } = require('three');

for (const layersGranted of [false, true]) {
  it(`WebXR utilise ${layersGranted ? 'les layers autorisés' : 'le framebuffer standard sans layers autorisés'}`, async () => {
    const { WebXRManager } = await import('three/src/renderers/webxr/WebXRManager.js');
    const saved = Object.fromEntries(['XRWebGLBinding', 'XRWebGLLayer'].map(key => [key, Object.getOwnPropertyDescriptor(global, key)]));
    let projectionLayers = 0;
    let baseLayers = 0;
    global.XRWebGLBinding = class {
      createProjectionLayer() { projectionLayers++; return { textureWidth: 800, textureHeight: 600 }; }
    };
    global.XRWebGLLayer = class {
      constructor() { baseLayers++; this.framebufferWidth = 800; this.framebufferHeight = 600; }
    };
    const renderer = { getRenderTarget: () => null, getPixelRatio: () => 1, getSize: size => size.set(800, 600), setRenderTarget() {}, setPixelRatio() {}, setSize() {} };
    const gl = { getContextAttributes: () => ({ xrCompatible: true, depth: true, stencil: false, antialias: true }) };
    const renderState = {};
    const session = { enabledFeatures: layersGranted ? ['layers'] : ['viewer', 'local-floor'], addEventListener() {}, requestReferenceSpace: async () => ({}), requestAnimationFrame: () => 1, updateRenderState: update => Object.assign(renderState, update) };
    try {
      const xr = new WebXRManager(renderer, gl);
      await xr.setSession(session);
      assert.equal(xr.isPresenting, true);
      assert.equal(projectionLayers, Number(layersGranted));
      assert.equal(baseLayers, Number(!layersGranted));
      assert.equal(Boolean(renderState.layers), layersGranted);
      assert.equal(Boolean(renderState.baseLayer), !layersGranted);
    } finally {
      for (const [key, descriptor] of Object.entries(saved)) {
        if (descriptor) Object.defineProperty(global, key, descriptor);
        else delete global[key];
      }
    }
  });
}

it('conserve le même frustum stéréo dans un rig en mètres et un rig en centimètres', () => {
  const source = readFileSync(require.resolve('three/src/renderers/webxr/WebXRManager.js'), 'utf8');
  const start = source.indexOf('function setProjectionFromUnion(');
  const end = source.indexOf('function updateCamera(', start);
  assert(start >= 0 && end > start);
  const project = new Function('cameraLPos', 'cameraRPos', `${source.slice(start, end)}\nreturn setProjectionFromUnion;`)(
    new Vector3(), new Vector3(),
  );
  const stereo = scale => {
    const rig = new Group();
    rig.scale.setScalar(scale);
    const left = new PerspectiveCamera(65, 1, 0.05, 500);
    const right = left.clone();
    left.position.x = -0.032;
    right.position.x = 0.032;
    rig.add(left, right);
    rig.updateMatrixWorld(true);
    const union = new ArrayCamera();
    project(union, left, right);
    return union;
  };
  const metres = stereo(1);
  const centimetres = stereo(100);
  for (const [index, value] of metres.projectionMatrix.elements.entries()) {
    assert(Math.abs(centimetres.projectionMatrix.elements[index] - value) < 1e-10);
  }
  assert(centimetres.position.distanceTo(metres.position.clone().multiplyScalar(100)) < 1e-10);
});
