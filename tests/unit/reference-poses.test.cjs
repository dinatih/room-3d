const { it } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs/promises');
require('../support/load-ts.cjs');
const { getAnimationDef, resolveAnimationPath } = require('../../src/features/scene/animations/animationResolver.ts');
const { WALKER_ANIM_OPTIONS } = require('../../src/features/scene/animOptions.ts');
const { retargetClip } = require('../../src/features/scene/retargeting/retargetClip.ts');
const { captureAnimationRig, restoreAnimationRig } = require('../../src/features/scene/character/animationSerialization.ts');

it('abaisse uniquement les bras de Lara Native dans le clip de diagnostic A', async () => {
  const THREE = await import('three');
  const { GLTFLoader } = await import('three/examples/jsm/loaders/GLTFLoader.js');
  const loader = new GLTFLoader();
  loader.setDRACOLoader({ preload() {} });
  loader.register(() => ({ name: 'SkeletonOnly', loadMesh: () => Promise.resolve(new THREE.Group()) }));
  async function load(path) {
    const bytes = await fs.readFile(`public/${path}`);
    return loader.parseAsync(bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength), '');
  }

  const { path, duration, category } = getAnimationDef('a-pose');
  assert.equal(resolveAnimationPath('a-pose'), path);
  assert.equal(category, 'poses_idles');
  assert.deepEqual(WALKER_ANIM_OPTIONS.slice(1, 3).map(option => option.value), ['t-pose', 'a-pose']);
  const source = await load(path);
  const { scene: rig } = await load('characters/lara/lara_native.glb');
  rig.updateMatrixWorld(true);
  rig.traverse(object => {
    object.defaultPosition = object.position.clone();
    object.restLocalQuaternion = object.quaternion.clone();
    object.restWorldQuaternion = object.getWorldQuaternion(new THREE.Quaternion());
    object.restWorldPosition = object.getWorldPosition(new THREE.Vector3());
  });
  const clip = retargetClip(source.animations[0], restoreAnimationRig(captureAnimationRig(rig)), restoreAnimationRig(captureAnimationRig(source.scene)));
  assert(Math.abs(clip.duration - duration) < 1e-6);
  assert.deepEqual(clip.tracks.map(track => track.name).sort(), [
    'arm_left_shoulder_2.quaternion',
    'arm_right_shoulder_2.quaternion',
  ]);
  const direction = side => {
    const shoulder = rig.getObjectByName(`arm_${side}_shoulder_2`);
    const elbow = rig.getObjectByName(`arm_${side}_elbow`);
    return elbow.getWorldPosition(new THREE.Vector3()).sub(shoulder.getWorldPosition(new THREE.Vector3())).normalize();
  };
  const sides = [['left', -1], ['right', 1]];
  const expected = sides.map(([side, sign]) =>
    direction(side).applyAxisAngle(new THREE.Vector3(0, 0, 1), THREE.MathUtils.degToRad(sign * 33))
  );
  const mixer = new THREE.AnimationMixer(rig);
  mixer.clipAction(clip).play();
  for (const time of [0, duration / 2, duration * 4]) {
    mixer.setTime(time);
    rig.updateMatrixWorld(true);
    sides.forEach(([side], index) => {
      assert(direction(side).y < 0);
      assert(direction(side).distanceTo(expected[index]) < 1e-5, side);
    });
  }
});
