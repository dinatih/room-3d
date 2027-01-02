const { it } = require('node:test');
const assert = require('node:assert/strict');
const THREE = require('three');
const { load } = require('../support/load-ts.cjs');
const wallData = { WALL_H: 250 };
const environmentData = load('src/features/scene/environmentData.ts', { './wallData': require('../../src/features/scene/wallData.ts') });
const { SLAB_FOOTPRINT } = environmentData;
const { CEILING_Y, CEILING_CANOPY, roofHeightAt } = load('src/features/scene/building/roofData.ts', {
  '../environmentData': environmentData,
  '../wallData': wallData,
});

it('les collisions météo suivent la géométrie du plafond, y compris diagonale et auvent', () => {
  const group = new THREE.Group();
  const geometry = new THREE.ShapeGeometry(new THREE.Shape(SLAB_FOOTPRINT.map(([x,z]) => new THREE.Vector2(x,-z))));
  geometry.rotateX(-Math.PI/2);
  const slab = new THREE.Mesh(geometry, new THREE.MeshBasicMaterial({ side: THREE.DoubleSide }));
  slab.position.y = CEILING_Y; group.add(slab);
  const c = CEILING_CANOPY;
  const canopy = new THREE.Mesh(new THREE.BoxGeometry(c.width,c.height,c.depth), new THREE.MeshBasicMaterial());
  canopy.position.set(c.x, CEILING_Y+c.height/2,c.z); group.add(canopy); group.updateMatrixWorld(true);
  const ray = new THREE.Raycaster(new THREE.Vector3(), new THREE.Vector3(0,-1,0));
  for (let x = -50.3; x < 400; x += 23) for (let z = -300.7; z < 800; z += 31) {
    ray.ray.origin.set(x,1000,z);
    assert.ok(Math.abs(roofHeightAt(x,z) - (ray.intersectObject(group,true)[0]?.point.y ?? 0)) < 1e-6, `roof at ${x},${z}`);
  }
  assert.equal(roofHeightAt(300,700),0, 'The diagonal leaves this area open despite the enclosing box');
  assert.equal(roofHeightAt(150,-200),0, 'The gap before the canopy remains open');
  for (const object of group.children) { object.geometry.dispose(); object.material.dispose(); }
});

it('le studio de Damien est abrité lorsque le calque voisins est actif', () => {
  const damien = environmentData.NEIGHBOR_OFFSETS[1];
  assert.equal(roofHeightAt(damien.x + 158, damien.z + 198, false), 0);
  assert.equal(roofHeightAt(damien.x + 158, damien.z + 198, true), CEILING_Y);
  // Points intérieurs de est-neighbor-flat abrités ; points terrasse nord exposés.
  for (const [x, z] of [[500, 100], [500, -100], [400, 100], [400, -100], [500, 300], [400, 300]]) {
    assert.equal(roofHeightAt(x, z, true), CEILING_Y, `Damien interior slot (${x}, ${z}) should be sheltered`);
  }
  for (const [x, z] of [[500, -300], [400, -300]]) {
    assert.equal(roofHeightAt(x, z, true), 0, `Damien north terrace slot (${x}, ${z}) should remain exposed`);
  }
});
