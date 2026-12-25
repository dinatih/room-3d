import fs from 'node:fs';
import { NodeIO } from '@gltf-transform/core';
import { ALL_EXTENSIONS } from '@gltf-transform/extensions';
import { dedup, prune, resample, draco, simplify } from '@gltf-transform/functions';
import { MeshoptSimplifier } from 'meshoptimizer';
import draco3d from 'draco3d';

await MeshoptSimplifier.ready;

const input = process.argv[2] || 'public/characters/robin/robin.glb';
const output = process.argv[3] || 'public/characters/robin/robin.glb';

const io = new NodeIO()
  .registerExtensions(ALL_EXTENSIONS)
  .registerDependencies({
    'draco3d.decoder': await draco3d.createDecoderModule(),
    'draco3d.encoder': await draco3d.createEncoderModule(),
  });

const doc = await io.read(input);
const root = doc.getRoot();

// Remove unused death animation clip
for (const anim of [...root.listAnimations()]) {
  if (anim.getName() === 'Robin_Bird_Die') {
    anim.dispose();
  }
}

const eps = 1e-4;

// Pass 1: Identify every (node, path) that genuinely moves in ANY clip.
// Channels for (node, path) that are constant AND match rest in ALL clips can be safely removed;
// if ANY clip animates (node, path), other clips keep a single keyframe so AnimationMixer
// never leaves a bone stuck at a previous clip's value.
const animatedTargets = new Set();
const targetKey = (node, path) => `${node.getName()}::${path}`;

for (const anim of root.listAnimations()) {
  for (const channel of anim.listChannels()) {
    const targetNode = channel.getTargetNode();
    const targetPath = channel.getTargetPath();
    const sampler = channel.getSampler();
    if (!targetNode || !sampler) continue;

    const outputAcc = sampler.getOutput();
    const arr = outputAcc?.getArray();
    const count = outputAcc?.getCount() ?? 0;
    const elemSize = outputAcc?.getElementSize() ?? 0;
    if (!arr || count <= 1 || elemSize === 0) continue;

    let isConst = true;
    for (let i = 1; i < count && isConst; i++) {
      for (let c = 0; c < elemSize; c++) {
        if (Math.abs(arr[c] - arr[i * elemSize + c]) > eps) {
          isConst = false;
          break;
        }
      }
    }
    if (!isConst) {
      animatedTargets.add(targetKey(targetNode, targetPath));
    }
  }
}

// Pass 2: Collapse constant channels to 1 keyframe, and remove only those never animated anywhere
// and matching the node's rest TRS.
let removed = 0;
let collapsed = 0;
let kept = 0;

for (const anim of root.listAnimations()) {
  const isWalk = anim.getName() === 'Robin_Bird_Walk';
  let maxTime = 0;
  for (const ch of anim.listChannels()) {
    const t = ch.getSampler()?.getInput()?.getArray();
    if (t && t.length) maxTime = Math.max(maxTime, t[t.length - 1]);
  }

  for (const channel of [...anim.listChannels()]) {
    const targetNode = channel.getTargetNode();
    const targetPath = channel.getTargetPath();
    const sampler = channel.getSampler();
    if (!targetNode || !sampler) continue;

    // Never collapse Root_06.translation on Robin_Bird_Walk (stride extraction reads start & end values)
    if (isWalk && targetNode.getName() === 'Root_06' && targetPath === 'translation') {
      kept++;
      continue;
    }

    const outputAcc = sampler.getOutput();
    const arr = outputAcc?.getArray();
    const count = outputAcc?.getCount() ?? 0;
    const elemSize = outputAcc?.getElementSize() ?? 0;
    if (!arr || count <= 1 || elemSize === 0) {
      kept++;
      continue;
    }

    let isConst = true;
    for (let i = 1; i < count && isConst; i++) {
      for (let c = 0; c < elemSize; c++) {
        if (Math.abs(arr[c] - arr[i * elemSize + c]) > eps) {
          isConst = false;
          break;
        }
      }
    }

    if (!isConst) {
      kept++;
      continue;
    }

    let rest = null;
    if (targetPath === 'translation') rest = targetNode.getTranslation();
    else if (targetPath === 'rotation') rest = targetNode.getRotation();
    else if (targetPath === 'scale') rest = targetNode.getScale();

    let matchesRest = false;
    if (rest && !animatedTargets.has(targetKey(targetNode, targetPath))
      && !(targetNode.getName() === 'Root_06' && targetPath === 'translation')) {
      matchesRest = true;
      for (let c = 0; c < elemSize; c++) {
        if (Math.abs(arr[c] - rest[c]) > eps) {
          matchesRest = false;
          break;
        }
      }
    }

    if (matchesRest) {
      channel.dispose();
      removed++;
    } else {
      const first = new Float32Array(elemSize);
      for (let c = 0; c < elemSize; c++) first[c] = arr[c];
      const newIn = doc.createAccessor().setType('SCALAR').setArray(new Float32Array([0]));
      const newOut = doc.createAccessor().setType(outputAcc.getType()).setArray(first);
      sampler.setInput(newIn);
      sampler.setOutput(newOut);
      collapsed++;
    }
  }

  // Ensure clip duration is preserved
  let newMaxTime = 0;
  for (const ch of anim.listChannels()) {
    const t = ch.getSampler()?.getInput()?.getArray();
    if (t && t.length) newMaxTime = Math.max(newMaxTime, t[t.length - 1]);
  }
  if (newMaxTime < maxTime - 1e-4) {
    const firstCh = anim.listChannels()[0];
    if (firstCh) {
      const s = firstCh.getSampler();
      const outArr = s.getOutput().getArray();
      const elem = s.getOutput().getElementSize();
      const endVal = new Float32Array(elem);
      for (let c = 0; c < elem; c++) endVal[c] = outArr[outArr.length - elem + c];
      const newIn = doc.createAccessor().setType('SCALAR').setArray(new Float32Array([0, maxTime]));
      const dupOut = doc.createAccessor().setType(s.getOutput().getType()).setArray(new Float32Array([...outArr.slice(0, elem), ...endVal]));
      s.setInput(newIn);
      s.setOutput(dupOut);
    }
  }
}

console.log({ animatedTargetCount: animatedTargets.size, removed, collapsed, kept });

await doc.transform(
  resample({ tolerance: 0.001 }),
  simplify({ simplifier: MeshoptSimplifier, ratio: 0.35, error: 0.001, lockBorder: true }),
  prune(),
  dedup(),
  draco(),
);

const mesh = root.listMeshes()[0];
const prim = mesh.listPrimitives()[0];
const verts = prim.getAttribute('POSITION').getCount();
const tris = prim.getIndices().getCount() / 3;
const skin = root.listSkins()[0];
const joints = skin.listJoints();
const ji = prim.getAttribute('JOINTS_0');
const wi = prim.getAttribute('WEIGHTS_0');
let leftToeVerts = 0, rightToeVerts = 0;
for (let i = 0; i < verts; i++) {
  let lw = 0, rw = 0;
  for (let c = 0; c < 4; c++) {
    const name = joints[ji.getElement(i, [0, 0, 0, 0])[c]]?.getName() || '';
    const w = wi.getElement(i, [0, 0, 0, 0])[c];
    if (/^L_Digit/.test(name)) lw += w;
    if (/^R_Digit/.test(name)) rw += w;
  }
  if (lw > 0.5) leftToeVerts++;
  if (rw > 0.5) rightToeVerts++;
}
console.log({ verts, tris, leftToeVerts, rightToeVerts });

const inSize = fs.statSync(input).size;
await io.write(output, doc);
const outSize = fs.statSync(output).size;
console.log(`Size: ${(inSize / 1024 / 1024).toFixed(2)} MB -> ${(outSize / 1024 / 1024).toFixed(2)} MB (${((1 - outSize / inSize) * 100).toFixed(1)}% smaller)`);
