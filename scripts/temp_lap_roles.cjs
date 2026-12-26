const fs = require('node:fs');
const file = 'src/features/scene/animations/interx_manifest.json';
const text = fs.readFileSync(file, 'utf8');
const manifest = JSON.parse(text);
require('../tests/support/load-ts.cjs');
const assert = require('node:assert/strict');
const THREE = require('three');
const { retargetClip } = require('../src/features/scene/retargeting/retargetClip.ts');
const { INTERX_MULTI_ACTOR_ANIMATIONS } = require('../src/features/scene/animations/interxManifest.ts');
const { captureAnimationRig, restoreAnimationRig } = require('../src/features/scene/character/animationSerialization.ts');
(async () => {
 const { GLTFLoader } = await import('three/examples/jsm/loaders/GLTFLoader.js');
 const loader = new GLTFLoader(); loader.setDRACOLoader({preload(){}});
 loader.register(() => ({name:'SkeletonOnly',loadMesh:()=>Promise.resolve(new THREE.Group())}));
 const read = async path => { const b = fs.readFileSync('public/'+path); return loader.parseAsync(b.buffer.slice(b.byteOffset,b.byteOffset+b.byteLength),''); };
 for (const entry of manifest.multiActors.filter(multiActor => multiActor.tags.some(tag => ['seated-front', 'with-seated-action'].includes(tag)))) {
  const multiActor = INTERX_MULTI_ACTOR_ANIMATIONS.find(multiActor => multiActor.id === entry.id);
  assert.equal(multiActor.animA, `${entry.id}-p1`);
  assert.equal(multiActor.animB, `${entry.id}-p2`);
  assert.equal(multiActor.offsetB[0], entry.start_offset[0] * 100);
  assert.equal(multiActor.offsetB[2], entry.start_offset[2] * 100);
  for (const person of ['p1','p2']) {
  assert.equal(require('node:crypto').createHash('sha256').update(fs.readFileSync('public/' + entry.clips[person].path)).digest('hex'), entry.clips[person].sha256);
  assert.equal(require('node:crypto').createHash('sha256').update(fs.readFileSync('/home/dinatih/3D Resources/animations/Inter-X_Dataset-motions/motions/' + entry.source[person])).digest('hex'), entry.source.sha256[person]);
  const source = await read(entry.clips[person].path);
  const target = (await read('characters/lara/lara_native.glb')).scene;
  target.scale.setScalar(100); target.updateMatrixWorld(true);
  target.traverse(n=>{n.defaultPosition=n.position.clone();n.restLocalQuaternion=n.quaternion.clone();n.restWorldQuaternion=n.getWorldQuaternion(new THREE.Quaternion());});
  const toes = []; target.traverse(n=>{if(/toe/i.test(n.name) && n.isBone)toes.push(n);});
  assert(toes.length);
  const support=()=>Math.min(...toes.map(n=>n.getWorldPosition(new THREE.Vector3()).y));
  const floor = support(); const raw=source.animations[0]; raw.name=`${entry.id}-${person}`;
  const clip=retargetClip(raw,target,source.scene,'world-meters');
  const worker=retargetClip(raw,restoreAnimationRig(captureAnimationRig(target)),restoreAnimationRig(captureAnimationRig(source.scene)),'world-meters');
  assert.deepEqual(clip.tracks.map(t=>[...t.values]),worker.tracks.map(t=>[...t.values]));
  const mixer = new THREE.AnimationMixer(target);mixer.clipAction(clip).play();mixer.setTime(0);target.updateMatrixWorld(true);
  assert(Math.abs(support()-floor)<0.001,`${person}: support ${support()} vs ${floor}`);
  console.log(entry.id, person, 'initial toe support error (cm):', support()-floor);
  }
 }
})().catch(e=>{console.error(e);process.exitCode=1;});
