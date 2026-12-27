const assert = require('node:assert/strict');
const { readFileSync } = require('node:fs');
const { resolve } = require('node:path');
const test = require('node:test');
const { Matrix4, Quaternion, Vector3 } = require('three');

function readRig(path) {
  const glb = readFileSync(resolve(__dirname, '../..', path));
  const jsonEnd = 20 + glb.readUInt32LE(12);
  const { nodes, skins: [skin], accessors, bufferViews } = JSON.parse(glb.toString('utf8', 20, jsonEnd));
  const parents = new Map(nodes.flatMap((node, id) => (node.children ?? []).map(child => [child, id])));
  const joints = new Set(skin.joints);
  const bind = accessors[skin.inverseBindMatrices];
  const bindOffset = jsonEnd + 8 + (bufferViews[bind.bufferView].byteOffset ?? 0) + (bind.byteOffset ?? 0);

  function worldMatrix(id) {
    const node = nodes[id];
    const local = node.matrix
      ? new Matrix4().fromArray(node.matrix)
      : new Matrix4().compose(
        new Vector3(...(node.translation ?? [0, 0, 0])),
        new Quaternion(...(node.rotation ?? [0, 0, 0, 1])),
        new Vector3(...(node.scale ?? [1, 1, 1])),
      );
    const parent = parents.get(id);
    return parent === undefined ? local : worldMatrix(parent).multiply(local);
  }

  return new Map(skin.joints.map((id, index) => {
    const { name, translation, rotation, scale } = nodes[id];
    const parent = parents.get(id);
    const inverseBind = new Matrix4().fromArray(Array.from({ length: 16 }, (_, k) => glb.readFloatLE(bindOffset + (index * 16 + k) * 4)));
    return [name, {
      parent: joints.has(parent) ? nodes[parent].name : null,
      translation: translation ?? [0, 0, 0],
      rotation: rotation ?? [0, 0, 0, 1],
      scale: scale ?? [1, 1, 1],
      skinAtRest: worldMatrix(id).multiply(inverseBind).elements,
    }];
  }));
}

test('Ulotte keeps the native alRig hierarchy, local rest transforms and consistent skin binding', () => {
  const reference = readRig('public/models/sims4_dog_al_reference.glb');
  const ulotte = readRig('public/characters/ulotte/ulotte_alrig.glb');
  assert.equal(reference.size, 178);
  assert.equal(ulotte.size, reference.size);
  const identity = new Matrix4().elements;
  const tolerance = 1e-6;
  const near = (a, b) => a.every((value, i) => Math.abs(value - b[i]) < tolerance);

  for (const [name, expected] of reference) {
    const actual = ulotte.get(name);
    assert(actual, name);
    assert.equal(actual.parent, expected.parent, name);
    assert(near(actual.translation, expected.translation), `${name} native translation`);
    assert(near(actual.scale, expected.scale), `${name} native scale`);
    assert(near(actual.rotation, expected.rotation) || near(actual.rotation, expected.rotation.map(v => -v)), `${name} native rotation`);
    assert(near(actual.skinAtRest, identity), `${name} inverse bind`);
  }
});
