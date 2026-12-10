const { it } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
require('../support/load-ts.cjs');
const THREE = require('three');
const { retargetH2FromAurig } = require('../../src/features/scene/retargeting/unitreeH2Retarget.ts');
const { measureHumanProfile } = require('../../src/features/scene/ai/navigation/profiles.ts');
const { measureWalkCycleSpeed } = require('../../src/features/scene/character/walkCadence.ts');
const { resolveTargetBoneName } = require('../../src/features/scene/retargeting/boneResolver.ts');
const { captureAnimationRig, restoreAnimationRig } = require('../../src/features/scene/character/animationSerialization.ts');
const { CHARACTERS, AUTONOMOUS_NPC_IDS, UNITREE_H2, isExtraCharacter } = require('../../src/features/scene/characterConfig.ts');

it('garde le H2 parmi les robots lorsque les personnages supplémentaires sont désactivés', () => {
  assert.equal(isExtraCharacter(UNITREE_H2.id), false);
  assert.equal(isExtraCharacter(UNITREE_H2), false);
  assert.equal(isExtraCharacter('ybot'), true);
});

it('anime le H2 avec ses 31 moteurs URDF, face au déplacement (+Z), sans déplacer ni déformer ses pièces', async t => {
  assert(UNITREE_H2.isRobot);
  assert(!CHARACTERS.some(character => character.id === UNITREE_H2.id));
  assert(!AUTONOMOUS_NPC_IDS.has(UNITREE_H2.id));
  const { GLTFLoader } = await import('three/examples/jsm/loaders/GLTFLoader.js');
  const { NodeIO } = await import('@gltf-transform/core');
  const { KHRDracoMeshCompression } = await import('@gltf-transform/extensions');
  const io = new NodeIO().registerExtensions([KHRDracoMeshCompression]).registerDependencies({
    'draco3d.decoder': await require('draco3d').createDecoderModule(),
  });
  const document = await io.read('public/items/unitree-h2/unitree-h2.glb');
  document.getRoot().listExtensionsUsed().forEach(extension => extension.dispose());
  const data = await io.writeBinary(document);
  const { scene } = await new GLTFLoader().parseAsync(data.buffer.slice(data.byteOffset, data.byteOffset + data.byteLength), '');
  scene.scale.setScalar(100);
  scene.updateMatrixWorld(true);
  let meshes = 0;
  const motors = [];
  scene.traverse(node => {
    node.defaultPosition = node.position.clone();
    node.restLocalQuaternion = node.quaternion.clone();
    node.restWorldQuaternion = node.getWorldQuaternion(new THREE.Quaternion());
    node.restWorldPosition = node.getWorldPosition(new THREE.Vector3());
    if (node.userData.robotJoint) motors.push(node);
    if (!node.isMesh) return;
    assert(node.isSkinnedMesh);
    meshes++;
    const weights = node.geometry.getAttribute('skinWeight');
    const indices = node.geometry.getAttribute('skinIndex');
    for (let i = 0; i < weights.count; i++) {
      assert.equal(weights.getX(i), 1, 'chaque pièce reste rigide');
      assert.equal(weights.getY(i) + weights.getZ(i) + weights.getW(i), 0);
      assert.equal(indices.getX(i), indices.getX(0), 'un moteur unique par pièce');
    }
  });
  assert.equal(meshes, 34);
  assert.equal(motors.length, 31);
  const urdf = fs.readFileSync('public/items/unitree-h2/H2.urdf', 'utf8');
  const originalFrames = new Map();
  const urdfWorld = node => {
    if (node.name === 'pelvis') return node.matrixWorld.clone();
    if (originalFrames.has(node)) return originalFrames.get(node);
    const xml = urdf.match(new RegExp(`<joint name="${node.name}"[^>]*>([\\s\\S]*?)</joint>`))[1];
    const origin = xml.match(/<origin xyz="([^"]+)" rpy="([^"]+)"/);
    const matrix = new THREE.Matrix4().compose(new THREE.Vector3(...origin[1].split(' ').map(Number)),
      new THREE.Quaternion().setFromEuler(new THREE.Euler(...origin[2].split(' ').map(Number), 'XYZ')), new THREE.Vector3(1, 1, 1));
    const world = urdfWorld(node.parent).clone().multiply(matrix);
    originalFrames.set(node, world);
    return world;
  };
  for (const motor of motors) {
    const xml = urdf.match(new RegExp(`<joint name="${motor.name}"[^>]*>([\\s\\S]*?)</joint>`))[1];
    const axis = xml.match(/<axis xyz="([^"]+)"/)[1].split(' ').map(Number);
    assert.equal(new THREE.Vector3().fromArray(motor.userData.robotJoint.axis).distanceTo(new THREE.Vector3(...axis)), 0);
    const limits = xml.match(/<limit lower="([^"]+)" upper="([^"]+)"/);
    assert.equal(motor.userData.robotJoint.lower, Number(limits[1]));
    assert.equal(motor.userData.robotJoint.upper, Number(limits[2]));
    const origin = xml.match(/<origin xyz="([^"]+)" rpy="([^"]+)"/);
    const originalWorld = urdfWorld(motor);
    const originalAxis = new THREE.Vector3(...axis).transformDirection(originalWorld);
    const displacement = motor.getWorldPosition(new THREE.Vector3()).sub(new THREE.Vector3().setFromMatrixPosition(originalWorld));
    assert(displacement.cross(originalAxis).length() < 1e-4, `${motor.name}: droite de rotation URDF conservée (${displacement.length()} cm)`);
    const rest = new THREE.Quaternion().setFromEuler(new THREE.Euler(...origin[2].split(' ').map(Number), 'XYZ'));
    assert(motor.restLocalQuaternion.clone().normalize().angleTo(rest) < 1e-6, `${motor.name}: repère URDF`);
  }
  const head = scene.getObjectByName(resolveTargetBoneName(scene, 'Head'));
  const forward = new THREE.Vector3().fromArray(head.userData.lookForward).transformDirection(head.matrixWorld);
  assert(forward.z < -0.999, 'avant du GLB brut orienté nord (-Z), avant conversion des animations');
  const pelvis = scene.getObjectByName('pelvis');
  for (const semantic of ['Spine', 'Spine1', 'Spine2', 'Neck', 'Head']) {
    const bone = scene.getObjectByName(resolveTargetBoneName(scene, semantic));
    assert(Math.abs(bone.getWorldPosition(new THREE.Vector3()).x - pelvis.getWorldPosition(new THREE.Vector3()).x) < 1e-4, `${semantic}: axe central du buste et de la tête`);
  }
  const profile = measureHumanProfile(scene, 183.23);
  assert(profile.radius > 0 && Number.isFinite(profile.radius));
  const height = new THREE.Box3().setFromObject(scene).getSize(new THREE.Vector3()).y;
  assert(Math.abs(height - 183.23) < 0.1);
  async function loadDecompressedGlb(relPath) {
    const doc = await io.read(relPath);
    doc.getRoot().listExtensionsUsed().forEach(extension => extension.dispose());
    const glb = await io.writeBinary(doc);
    const loader = new GLTFLoader();
    loader.register(() => ({ name: 'NoTexture', loadTexture: () => Promise.resolve(new THREE.Texture()) }));
    return loader.parseAsync(glb.buffer.slice(glb.byteOffset, glb.byteOffset + glb.byteLength), '');
  }
  const aurigTemplate = await loadDecompressedGlb('public/models/sims4_real_sim.glb');
  const aurigAnims = await loadDecompressedGlb('public/models/sims4_reference_animations.glb');
  const walkRaw = aurigAnims.animations.find(a => a.name === 'walk_default');
  assert(walkRaw, 'clip Sims 4 natif walk_default présent');
  const clip = retargetH2FromAurig(walkRaw, scene, aurigTemplate.scene);
  const transferred = restoreAnimationRig(structuredClone(captureAnimationRig(scene)));
  const workerClip = retargetH2FromAurig(walkRaw, transferred, aurigTemplate.scene);
  assert.deepEqual(workerClip.tracks.map(track => [...track.values]), clip.tracks.map(track => [...track.values]), 'axes conservés après transfert au worker');
  for (const motor of motors) {
    assert(clip.tracks.some(track => track.name === `${motor.name}.quaternion`), motor.name);
  }
  assert(clip.tracks.every(track => track.name.endsWith('.quaternion') || track.name === 'pelvis.position'));
  const speed = measureWalkCycleSpeed(clip, scene);
  assert(speed > 0 && Number.isFinite(speed));
  const mixer = new THREE.AnimationMixer(scene);
  mixer.clipAction(clip).play();
  for (let frame = 0; frame < 60; frame++) {
    mixer.update(clip.duration / 60);
    scene.updateMatrixWorld(true);
    scene.traverse(node => assert(node.matrixWorld.elements.every(Number.isFinite)));
    assert(new THREE.Vector3().fromArray(head.userData.lookUp).transformDirection(head.matrixWorld).y > 0.8, 'la marche reste debout');
    assert(new THREE.Vector3().fromArray(head.userData.lookForward).transformDirection(head.matrixWorld).z > 0.8, 'la marche Sims 4 auRig fait face au déplacement (+Z)');
    for (const motor of motors) {
      assert(motor.position.equals(motor.defaultPosition), `${motor.name}: pivot URDF fixe`);
      const delta = motor.restLocalQuaternion.clone().invert().multiply(motor.quaternion);
      const axis = new THREE.Vector3().fromArray(motor.userData.robotJoint.axis);
      assert(new THREE.Vector3(delta.x, delta.y, delta.z).cross(axis).length() < 1e-6, `${motor.name}: axe moteur respecté`);
      const angle = 2 * Math.atan2(new THREE.Vector3(delta.x, delta.y, delta.z).dot(axis), delta.w);
      const { lower, upper } = motor.userData.robotJoint;
      assert([-1, 0, 1].some(turn => angle + turn * 2 * Math.PI >= lower - 1e-6 && angle + turn * 2 * Math.PI <= upper + 1e-6), `${motor.name}: limites respectées`);
    }
  }
  const idleRaw = aurigAnims.animations.find(a => a.name === 'idle_standing');
  assert(idleRaw, 'clip Sims 4 natif idle_standing présent');
  mixer.stopAllAction();
  const idle = retargetH2FromAurig(idleRaw, scene, aurigTemplate.scene);
  mixer.clipAction(idle).setLoop(THREE.LoopOnce, 1).play().clampWhenFinished = true;
  for (const seconds of [0, idle.duration / 2, idle.duration]) {
    mixer.setTime(seconds);
    scene.updateMatrixWorld(true);
    const direction = new THREE.Vector3().fromArray(head.userData.lookForward).transformDirection(head.matrixWorld);
    assert(direction.z > 0.8, 'le repos Sims 4 auRig conserve le même avant (+Z) que la marche');
  }
  t.diagnostic(`H2 : ${height.toFixed(2)} cm, rayon ${profile.radius.toFixed(2)} cm, marche ${speed.toFixed(2)} cm/s`);
});
