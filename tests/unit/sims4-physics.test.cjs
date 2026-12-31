const assert = require('node:assert/strict');
const { it } = require('node:test');
const THREE = require('three');
require('../support/load-ts.cjs');
const { bindSims4Physics, DEFAULT_SIMS4_PHYSICS } = require('../../src/features/scene/sims4/physics.ts');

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
  const bustR = new THREE.Bone();
  bustR.name = 'b__CAS_R_Breast__';
  bustR.position.set(0.08, 0.1, -0.12);
  spine.add(bust, bustR, head);
  rig.add(spine);

  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute('position', new THREE.Float32BufferAttribute([0, 1.8, 0, 0, 1.6, 0, 0, 1.3, 0], 3));
  const material = new THREE.MeshBasicMaterial({ name: 'Sims4_Hair_Mat' });
  const hair = new THREE.SkinnedMesh(geometry, material);
  rig.add(hair);
  const physics = bindSims4Physics(rig);
  return { rig, spine, bust, bustR, hair, geometry, physics };
}

it('superpose le ressort du buste à la pose animée et la restitue à la désactivation', () => {
  const { spine, bust, physics } = makeSim(100);
  bust.rotation.x = 0.2;
  bust.position.y += 0.03;
  const position = bust.position.clone();
  const rotation = bust.quaternion.clone();
  physics.step(0, DEFAULT_SIMS4_PHYSICS);
  assert.ok(bust.position.y < position.y);
  // Buste droit : la gravité pure sur -Y ne crée pas de torsion parasite.
  assert.ok(bust.quaternion.equals(rotation));

  physics.restore();
  spine.rotation.x = 0.35;
  physics.step(0, DEFAULT_SIMS4_PHYSICS);
  assert.ok(!bust.quaternion.equals(rotation));

  physics.restore();
  physics.step(1 / 60, { ...DEFAULT_SIMS4_PHYSICS, breastPhysics: false });
  assert.ok(bust.position.equals(position));
  assert.ok(bust.quaternion.equals(rotation));
  physics.dispose();
});

it('pilote les ressorts gauche et droit indépendamment lors d’une torsion du torse', () => {
  const { spine, bust, bustR, physics } = makeSim(100);
  const initialL = bust.position.clone();
  const initialR = bustR.position.clone();
  const settings = { ...DEFAULT_SIMS4_PHYSICS, breastGravity: 0 };
  for (const yaw of [0, 0.2, 0.5]) {
    spine.rotation.y = yaw;
    physics.restore();
    physics.step(1 / 60, settings);
  }
  const deltaL = bust.position.clone().sub(initialL);
  const deltaR = bustR.position.clone().sub(initialR);
  assert.ok(deltaL.length() > 0 && deltaR.length() > 0);
  assert.ok(deltaL.x * deltaR.x < 0);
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
