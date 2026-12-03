const { it } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
require('../support/load-ts.cjs');
const THREE = require('three');
const { retargetClip } = require('../../src/features/scene/retargeting/retargetClip.ts');
const { resolveTargetBoneName } = require('../../src/features/scene/retargeting/boneResolver.ts');
const { captureAnimationRig, restoreAnimationRig } = require('../../src/features/scene/character/animationSerialization.ts');

async function loadGlb(relPath) {
  const { GLTFLoader } = await import('three/examples/jsm/loaders/GLTFLoader.js');
  const loader = new GLTFLoader();
  loader.setDRACOLoader({ preload() {} });
  loader.register(() => ({ name: 'SkeletonOnly', loadMesh: () => Promise.resolve(new THREE.Group()) }));
  const bytes = fs.readFileSync(`public/${relPath}`);
  return loader.parseAsync(bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength), '');
}

function prepRig(scene) {
  scene.updateMatrixWorld(true);
  scene.traverse(node => {
    node.defaultPosition = node.position.clone();
    node.restLocalQuaternion = node.quaternion.clone();
    node.restWorldQuaternion = node.getWorldQuaternion(new THREE.Quaternion());
    node.restWorldPosition = node.getWorldPosition(new THREE.Vector3());
  });
}

function torsoLocalClavicleElevationDeg(scene, side) {
  scene.updateMatrixWorld(true);
  const sh = scene.getObjectByName(resolveTargetBoneName(scene, `${side}Shoulder`));
  const arm = scene.getObjectByName(resolveTargetBoneName(scene, `${side}Arm`));
  const sp2 = scene.getObjectByName(resolveTargetBoneName(scene, 'Spine2'));
  const vWorld = arm.getWorldPosition(new THREE.Vector3()).sub(sh.getWorldPosition(new THREE.Vector3())).normalize();
  const sp2DeltaInv = sp2.getWorldQuaternion(new THREE.Quaternion()).multiply(sp2.restWorldQuaternion.clone().invert()).invert();
  const vTorso = vWorld.applyQuaternion(sp2DeltaInv);
  return Math.atan2(vTorso.y, Math.hypot(vTorso.x, vTorso.z)) * 180 / Math.PI;
}

it('limite l’abaissement claviculaire excessif sur les rigs externes et reporte l’angle exact sur le bras', async () => {
  const targets = [
    'characters/xbot/Xbot_official.glb',
    'characters/lara/lara-GPT-6.2-Astra xhigh.glb',
    'characters/lara/lara-gemini-4-neon-xhight-mka.glb',
    'characters/david/david.glb',
  ];

  for (const targetPath of targets) {
    const targetGltf = await loadGlb(targetPath);
    const target = targetGltf.scene;
    prepRig(target);

    const restL = torsoLocalClavicleElevationDeg(target, 'Left');
    const restR = torsoLocalClavicleElevationDeg(target, 'Right');

    const idleSrc = await loadGlb('animations/miley/miley_armature_idle01_f.glb');
    idleSrc.animations[0].name = 'idle';
    const workerSrc = restoreAnimationRig(captureAnimationRig(idleSrc.scene));
    const workerTgt = restoreAnimationRig(captureAnimationRig(target));

    const clip = retargetClip(idleSrc.animations[0], target, idleSrc.scene);
    const workerClip = retargetClip(idleSrc.animations[0], workerTgt, workerSrc);

    // Worker parity on clavicle & arm tracks
    for (const side of ['Left', 'Right']) {
      for (const part of ['Shoulder', 'Arm']) {
        const boneName = resolveTargetBoneName(target, `${side}${part}`);
        const mainTrack = clip.tracks.find(tr => tr.name === `${boneName}.quaternion`);
        const workerTrack = workerClip.tracks.find(tr => tr.name === `${boneName}.quaternion`);
        assert.ok(mainTrack && workerTrack, `${targetPath} ${boneName}`);
        assert.deepEqual([...workerTrack.values], [...mainTrack.values], `${targetPath} worker parity ${boneName}`);
      }
    }

    const mixer = new THREE.AnimationMixer(target);
    mixer.clipAction(clip).play();
    for (const t of [0, 0.5, 2.0, 5.0, clip.duration * 0.5]) {
      mixer.setTime(t);
      const animL = torsoLocalClavicleElevationDeg(target, 'Left');
      const animR = torsoLocalClavicleElevationDeg(target, 'Right');
      // Downward depression stays strictly within the anatomical 5° sternoclavicular bound.
      assert.ok(restL - animL < 5.1, `${targetPath} t=${t}: Left clavicle dropped ${(restL - animL).toFixed(2)}°`);
      assert.ok(restR - animR < 5.1, `${targetPath} t=${t}: Right clavicle dropped ${(restR - animR).toFixed(2)}°`);
      // Subtle downward motion is still alive (not rigidly frozen at 0°).
      assert.ok(restL - animL > 2.5, `${targetPath} t=${t}: Left clavicle lost subtle relaxation (${(restL - animL).toFixed(2)}°)`);
    }
    mixer.stopAllAction();
    mixer.uncacheRoot(target);
  }
});

it('préserve l’élévation claviculaire vers le haut et l’orientation mondiale exacte des bras', async () => {
  // Synthetic rig: Spine2 -> LeftShoulder -> LeftArm -> LeftForeArm
  const makeRig = (clavRestDeg) => {
    const root = new THREE.Group();
    const sp2 = new THREE.Bone(); sp2.name = 'mixamorigSpine2';
    const sh = new THREE.Bone(); sh.name = 'mixamorigLeftShoulder'; sh.position.set(0.05, 0.2, 0);
    const arm = new THREE.Bone(); arm.name = 'mixamorigLeftArm';
    const rad = THREE.MathUtils.degToRad(clavRestDeg);
    arm.position.set(0.12 * Math.cos(rad), 0.12 * Math.sin(rad), 0);
    const fore = new THREE.Bone(); fore.name = 'mixamorigLeftForeArm'; fore.position.set(0.28, 0, 0);
    root.add(sp2); sp2.add(sh); sh.add(arm); arm.add(fore);
    prepRig(root);
    return { root, sp2, sh, arm, fore };
  };

  const source = makeRig(0);
  const target = makeRig(-13);

  // Frame 0: -20° depression + 10° forward protraction; Frame 1: +25° elevation (overhead raise)
  const qDrop = new THREE.Quaternion().setFromEuler(new THREE.Euler(0, THREE.MathUtils.degToRad(-10), THREE.MathUtils.degToRad(-20), 'YXZ'));
  const qLift = new THREE.Quaternion().setFromEuler(new THREE.Euler(0, 0, THREE.MathUtils.degToRad(25), 'YXZ'));
  const qArmDown = new THREE.Quaternion().setFromEuler(new THREE.Euler(0, 0, THREE.MathUtils.degToRad(-60), 'YXZ'));
  const qArmUp = new THREE.Quaternion().setFromEuler(new THREE.Euler(0, 0, THREE.MathUtils.degToRad(50), 'YXZ'));

  const rawClip = new THREE.AnimationClip('synthetic-shoulder', 1, [
    new THREE.QuaternionKeyframeTrack('mixamorigLeftShoulder.quaternion', [0, 1], [...qDrop.toArray(), ...qLift.toArray()]),
    new THREE.QuaternionKeyframeTrack('mixamorigLeftArm.quaternion', [0, 1], [...qArmDown.toArray(), ...qArmUp.toArray()]),
  ]);

  const clip = retargetClip(rawClip, target.root, source.root);
  const mixer = new THREE.AnimationMixer(target.root);
  const action = mixer.clipAction(clip).setLoop(THREE.LoopOnce, 1).play();
  action.clampWhenFinished = true;

  // Frame 0 (depression): clavicle depressed < 5°, while arm world orientation equals exact qDrop * qArmDown!
  mixer.setTime(0);
  target.root.updateMatrixWorld(true);
  const dropElev = torsoLocalClavicleElevationDeg(target.root, 'Left');
  const depressionDeg = -13 - dropElev;
  assert.ok(depressionDeg > 3.5 && depressionDeg < 4.5, `Expected ~4.0° kept depression, got ${depressionDeg.toFixed(2)}°`);

  const expectedArmWorld0 = qDrop.clone().multiply(qArmDown);
  const actualArmWorld0 = target.arm.getWorldQuaternion(new THREE.Quaternion());
  assert.ok(expectedArmWorld0.angleTo(actualArmWorld0) < 1e-5, `Arm world orientation drifted by ${expectedArmWorld0.angleTo(actualArmWorld0)} rad`);

  // Frame 1 (upward elevation): clavicle elevation (+25°) is preserved 100%!
  mixer.setTime(1);
  target.root.updateMatrixWorld(true);
  const liftElev = torsoLocalClavicleElevationDeg(target.root, 'Left');
  assert.ok(Math.abs((liftElev - (-13)) - 25) < 1e-3, `Upward clavicle elevation must be preserved (+25°), got ${(liftElev + 13).toFixed(3)}°`);

  const expectedArmWorld1 = qLift.clone().multiply(qArmUp);
  const actualArmWorld1 = target.arm.getWorldQuaternion(new THREE.Quaternion());
  assert.ok(expectedArmWorld1.angleTo(actualArmWorld1) < 1e-5, `Raised arm world orientation drifted by ${expectedArmWorld1.angleTo(actualArmWorld1)} rad`);

  mixer.stopAllAction();
  mixer.uncacheRoot(target.root);
});
