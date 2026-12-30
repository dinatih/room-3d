const { it } = require('node:test');
const assert = require('node:assert/strict');
const THREE = require('three');
const { load } = require('../support/load-ts.cjs');
const config = { LAYER_STRUCTURE: 28, LAYER_DOORS: 7, LAYER_WALL_STRUCTURE: 8, LAYER_FLOOR_COVERINGS: 9 };
const clipping = load('src/features/scene/photo/clipGeometryY.ts', { three: THREE, '@config': config });
const { applyMagazineCut } = clipping;
const { applyMagazineRenderCut } = load('src/features/scene/building/magazineRenderCut.ts', {
  three: THREE, '../photo/clipGeometryY': clipping, '../wallData': { WALL_H: 250 },
});

it('keeps high closet shelves and contents visible while cutting the doors at 135 cm', () => {
  const root = new THREE.Group();
  const closet = new THREE.Group();
  closet.userData.magazineCut = false;
  root.add(closet);
  const shelf = new THREE.Mesh(new THREE.BoxGeometry(60, 3, 50));
  shelf.position.y = 180;
  shelf.layers.set(config.LAYER_DOORS);
  const contents = new THREE.Mesh(new THREE.BoxGeometry(10, 20, 10));
  contents.position.y = 192;
  const door = new THREE.Group();
  door.userData.magazineCut = true;
  const panel = new THREE.Mesh(new THREE.BoxGeometry(60, 250, 2));
  panel.position.y = 125;
  const handle = new THREE.Mesh(new THREE.BoxGeometry(2, 10, 2));
  handle.position.y = 180;
  door.add(panel, handle);
  closet.add(shelf, contents, door);
  const originalShelf = shelf.geometry;
  const originalPanel = panel.geometry;
  const geometry = new Map(), hidden = [];
  applyMagazineCut(root, 135, geometry, hidden);
  assert.equal(shelf.visible, true);
  assert.equal(shelf.geometry, originalShelf);
  assert.equal(contents.visible, true);
  assert.equal(panel.visible, true);
  assert.notEqual(panel.geometry, originalPanel);
  assert.equal(new THREE.Box3().setFromObject(panel).max.y, 135);
  assert.equal(handle.visible, false);
  assert.deepEqual(hidden, [handle]);
  assert.equal(geometry.get(panel), originalPanel);
});

it('draws the settled cut with shortened meshes and restores their shared geometry for movement', () => {
  const scene = new THREE.Scene();
  const gl = { localClippingEnabled: false, shadowMap: { needsUpdate: false } };
  const plane = new THREE.Plane(new THREE.Vector3(0, -1, 0), 135);
  const material = new THREE.MeshStandardMaterial();
  const geometry = new THREE.BoxGeometry(50, 250, 10);
  const panel = new THREE.Mesh(geometry, material);
  panel.position.y = 125;
  panel.layers.set(config.LAYER_DOORS);
  const above = new THREE.Mesh(new THREE.BoxGeometry(30, 20, 10), material);
  above.position.y = 190;
  above.layers.set(config.LAYER_DOORS);
  const uncut = new THREE.Mesh(geometry, material);
  scene.add(panel, above, uncut);

  const settled = applyMagazineRenderCut(scene, gl, plane, true);
  assert.equal(new THREE.Box3().setFromObject(panel).max.y, 135);
  assert.equal(panel.material, material);
  assert.equal(panel.material.clippingPlanes, null);
  assert.equal(gl.localClippingEnabled, false);
  assert.equal(above.visible, false);
  assert.equal(uncut.geometry, geometry);
  let disposed = false;
  panel.geometry.addEventListener('dispose', () => { disposed = true; });
  settled.restore();
  assert.equal(disposed, true);
  assert.equal(panel.geometry, geometry);
  assert.equal(above.visible, true);

  gl.shadowMap.needsUpdate = false;
  const moving = applyMagazineRenderCut(scene, gl, plane, false);
  assert.equal(panel.material.clippingPlanes[0], plane);
  assert.equal(panel.material.clipShadows, true);
  assert.equal(panel.geometry, geometry);
  assert.equal(gl.localClippingEnabled, true);
  assert.equal(gl.shadowMap.needsUpdate, true);
  moving.restore();
  assert.equal(panel.material, material);
  assert.equal(gl.localClippingEnabled, false);
});

it('keeps cutting shader-driven meshes and an initially raised instanced shutter', () => {
  const scene = new THREE.Scene();
  const gl = { localClippingEnabled: false, shadowMap: { needsUpdate: false } };
  const plane = new THREE.Plane(new THREE.Vector3(0, -1, 0), 135);
  const material = new THREE.MeshStandardMaterial();
  const geometry = new THREE.BoxGeometry(5, 200, 1);
  geometry.setAttribute('uv1', geometry.getAttribute('uv').clone());
  const window = new THREE.Mesh(geometry, material);
  window.position.y = 110;
  window.layers.set(config.LAYER_DOORS);
  const shutterGeometry = new THREE.BoxGeometry(50, 4, 1);
  const shutter = new THREE.InstancedMesh(shutterGeometry, material, 1);
  shutter.layers.set(config.LAYER_DOORS);
  shutter.count = 0;
  scene.add(window, shutter);

  const settled = applyMagazineRenderCut(scene, gl, plane, true);
  assert.equal(window.geometry, geometry);
  assert.equal(window.material.clippingPlanes[0], plane);
  assert.equal(shutter.geometry, shutterGeometry);
  assert.equal(shutter.material.clippingPlanes[0], plane);
  shutter.count = 1;
  assert.equal(shutter.visible, true);
  settled.restore();
  assert.equal(window.material, material);
  assert.equal(shutter.material, material);
  assert.equal(gl.localClippingEnabled, false);
});
