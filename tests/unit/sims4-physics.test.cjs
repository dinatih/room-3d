const assert = require('node:assert/strict');
const { it } = require('node:test');
const THREE = require('three');
require('../support/load-ts.cjs');
const { bindSims4Physics, DEFAULT_SIMS4_PHYSICS } = require('../../src/features/scene/character/sims4Physics.ts');

function makeSim(scale) {
  const rig = new THREE.Group();
  rig.scale.setScalar(scale);
  const spine = new THREE.Bone();
  spine.name = 'b__Spine2__';
  spine.position.y = 1.4;
  const head = new THREE.Bone();
  head.name = 'b__Head__';
  head.position.y = 0.25;
  const bust = new THREE.Bone();
  bust.name = 'b__CAS_L_Breast__';
  bust.position.set(0.08, 0.1, 0.12);
  spine.add(bust, head);
  rig.add(spine);

  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute('position', new THREE.Float32BufferAttribute([0, 1.8, 0, 0, 1.6, 0, 0, 1.3, 0], 3));
  const material = new THREE.MeshBasicMaterial({ name: 'Sims4_Hair_Mat' });
  const hair = new THREE.SkinnedMesh(geometry, material);
  rig.add(hair);
  const physics = bindSims4Physics(rig);
  return { rig, bust, hair, geometry, physics };
}

it('superpose le ressort du buste à la pose animée et la restitue à la désactivation', () => {
  const { bust, physics } = makeSim(100);
  bust.rotation.x = 0.2;
  bust.position.y += 0.03;
  const position = bust.position.clone();
  const rotation = bust.quaternion.clone();
  physics.step(0, DEFAULT_SIMS4_PHYSICS);
  assert.ok(bust.position.y < position.y);
  assert.ok(!bust.quaternion.equals(rotation));

  physics.restore();
  physics.step(1 / 60, { ...DEFAULT_SIMS4_PHYSICS, breastPhysics: false });
  assert.ok(bust.position.equals(position));
  assert.ok(bust.quaternion.equals(rotation));
  physics.dispose();
});

it('anime les pointes des cheveux dans les deux échelles et les remet à zéro individuellement', () => {
  const actors = [makeSim(100), makeSim(83)];
  for (const { rig, hair, physics } of actors) {
    const displacement = hair.geometry.morphAttributes.position[0];
    assert.equal(displacement.getX(0), 0);
    assert.ok(displacement.getX(2) > displacement.getX(1));
    for (const x of [0, 0.01, 0.03]) {
      rig.position.x = x * rig.scale.x;
      physics.restore();
      physics.step(1 / 60, DEFAULT_SIMS4_PHYSICS);
    }
    assert.ok(hair.morphTargetInfluences[0] < 0);
  }
  assert.ok(Math.abs(actors[0].hair.morphTargetInfluences[0] - actors[1].hair.morphTargetInfluences[0]) < 1e-8);

  const [{ hair, geometry, physics }, other] = actors;
  physics.restore();
  physics.step(1 / 60, { ...DEFAULT_SIMS4_PHYSICS, hairPhysics: false });
  assert.deepEqual(hair.morphTargetInfluences, [0, 0, 0]);
  assert.ok(other.hair.morphTargetInfluences[0] < 0);
  physics.dispose();
  assert.equal(hair.geometry, geometry);
  other.physics.dispose();
});

it('conserve le rebond sous 10 images par seconde et amplifie le mouvement avec les curseurs', () => {
  function sample(intensity) {
    const { rig, bust, hair, physics } = makeSim(100);
    const initialBust = bust.position.clone();
    for (const x of [0, 1, 3]) {
      rig.position.x = x;
      physics.restore();
      physics.step(1 / 8, {
        ...DEFAULT_SIMS4_PHYSICS,
        breastGravity: 0,
        breastIntensity: intensity,
        hairIntensity: intensity,
      });
    }
    const motion = {
      bust: bust.position.distanceTo(initialBust),
      hair: Math.abs(hair.morphTargetInfluences[0]),
    };
    physics.dispose();
    return motion;
  }

  const normal = sample(1);
  const strong = sample(3);
  assert.ok(normal.bust > 0 && normal.hair > 0);
  assert.ok(strong.bust > normal.bust && strong.hair > normal.hair);
});
