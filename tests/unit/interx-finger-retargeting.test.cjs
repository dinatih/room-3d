const { it } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs/promises');
require('../support/load-ts.cjs');
const THREE = require('three');
const { retargetClip } = require('../../src/features/scene/retargeting/retargetClip.ts');
const { resolveTargetBoneName } = require('../../src/features/scene/retargeting/boneResolver.ts');
const { captureAnimationRig, restoreAnimationRig } = require('../../src/features/scene/character/animationSerialization.ts');

async function loadRig(file) {
  const { GLTFLoader } = await import('three/examples/jsm/loaders/GLTFLoader.js');
  const loader = new GLTFLoader().setDRACOLoader({ preload() {} });
  loader.register(() => ({ name: 'SkeletonOnly', loadMesh: () => Promise.resolve(new THREE.Group()) }));
  const bytes = await fs.readFile(`public/${file}`);
  const gltf = await loader.parseAsync(bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength), '');
  gltf.scene.traverse(node => {
    node.defaultPosition = node.position.clone();
    node.restLocalQuaternion = node.quaternion.clone();
    node.restWorldQuaternion = node.getWorldQuaternion(new THREE.Quaternion());
    node.restWorldPosition = node.getWorldPosition(new THREE.Vector3());
  });
  return gltf;
}

function rightMiddleBend(root) {
  const direction = segment => {
    const name = resolveTargetBoneName(root, `RightHandMiddle${segment}`);
    const bone = root.getObjectByName(name);
    return new THREE.Vector3(0, 1, 0).applyQuaternion(bone.getWorldQuaternion(new THREE.Quaternion()));
  };
  return direction(1).angleTo(direction(2));
}

function mixerFor(root, clip) {
  const mixer = new THREE.AnimationMixer(root);
  mixer.clipAction(clip).play();
  return mixer;
}

it('conserve la flexion Inter-X sur les doigts MakeHuman et ignore les extrémités absentes', async () => {
  const source = await loadRig('animations/npz/interx/g031t008a034r024-p1.glb');
  const clip = source.animations[0];
  const sourceMixer = mixerFor(source.scene, clip);
  const frames = [0, 1.92, 3.2];
  const sourceBends = frames.map(time => {
    sourceMixer.setTime(time);
    return rightMiddleBend(source.scene);
  });
  sourceMixer.stopAllAction();
  const sourceRig = captureAnimationRig(source.scene);

  for (const [model, hasTips] of [
    ['lara_native', false],
    ['lara-GPT-6.2-Astra xhigh', false],
    ['lara-gemini-4-neon-xhight-mka', true],
  ]) {
    const { scene } = await loadRig(`characters/lara/${model}.glb`);
    scene.userData.matchSourceFingerPose = model !== 'lara_native';
    const target = restoreAnimationRig(captureAnimationRig(scene));
    assert.equal(Boolean(resolveTargetBoneName(target, 'RightHandMiddle4')), hasTips, model);
    const result = retargetClip(clip, target, restoreAnimationRig(sourceRig), 'world-meters');
    const fingerTracks = result.tracks.filter(track => /(?:finger|hand(?:thumb|index|middle|ring|pinky)).*\.quaternion$/i.test(track.name));
    assert.equal(new Set(fingerTracks.map(track => track.name)).size, hasTips ? 40 : 30, model);
    assert.equal(fingerTracks.length, hasTips ? 40 : 30, model);

    if (model === 'lara_native') continue;
    const mixer = mixerFor(target, result);
    for (const [index, time] of frames.entries()) {
      mixer.setTime(time);
      const deviation = Math.abs(rightMiddleBend(target) - sourceBends[index]);
      assert.ok(deviation < THREE.MathUtils.degToRad(1), `${model} à ${time}s : écart de ${THREE.MathUtils.radToDeg(deviation).toFixed(2)}°`);
    }
  }
});

it('reconstruit l’axe distal quand le clip Sims 4 ne fournit pas de bout de doigt', async () => {
  const source = await loadRig('animations/sims4/sims4-walk-female.glb');
  const { scene: target } = await loadRig('characters/lara/lara-GPT-6.2-Astra xhigh.glb');
  const sourceClip = source.animations[0];
  target.userData.matchSourceFingerPose = true;
  const findJoint = (root, name) => root.getObjectByName(resolveTargetBoneName(root, name));
  const sourceTip = findJoint(source.scene, 'LeftHandIndex3');
  const sourceAxis = sourceTip.position.clone().normalize();
  assert.equal(resolveTargetBoneName(source.scene, 'LeftHandIndex4'), null);
  const targetTip = findJoint(target, 'LeftHandIndex3');
  const bindAngle = (tip, axis) => {
    const parentQ = tip.parent.getWorldQuaternion(new THREE.Quaternion());
    const tipQ = tip.getWorldQuaternion(new THREE.Quaternion());
    return axis.clone().applyQuaternion(parentQ).angleTo(axis.clone().applyQuaternion(tipQ));
  };
  const retargeted = retargetClip(sourceClip, target, source.scene);
  const sourceMixer = mixerFor(source.scene, sourceClip);
  const targetMixer = mixerFor(target, retargeted);
  for (const time of [0, 0.4, 0.7]) {
    sourceMixer.setTime(time);
    targetMixer.setTime(time);
    const error = Math.abs(bindAngle(sourceTip, sourceAxis) - bindAngle(targetTip, new THREE.Vector3(0, 1, 0)));
    assert.ok(error < THREE.MathUtils.degToRad(1), `Index distal à ${time}s : écart de ${THREE.MathUtils.radToDeg(error).toFixed(2)}°`);
  }
});
