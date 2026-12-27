const { it } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const { load } = require('../support/load-ts.cjs');
const THREE = require('three');
const { retargetClip } = require('../../src/features/scene/retargeting/retargetClip.ts');
const { resolveTargetBoneName } = require('../../src/features/scene/retargeting/boneResolver.ts');
const { captureAnimationRig, restoreAnimationRig } = require('../../src/features/scene/character/animationSerialization.ts');
const { CuddleActorPose } = require('../../src/features/sims4-comparison/sims4CuddlePose.ts');
const { createAurigPoseBinder } = require('../../src/features/scene/character/bindStudioSkinToAurig.ts');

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

function worldPos(scene, baseName) {
  const name = resolveTargetBoneName(scene, baseName);
  assert.ok(name, `Missing target bone ${baseName}`);
  return scene.getObjectByName(name).getWorldPosition(new THREE.Vector3());
}

it('transfère la direction des clavicules SMPL-H dans Vasso Salsa Shines 01', async () => {
  const { scene, animations: [clip] } = await loadGlb('animations/aurig/dancedb/vasso_salsa_shines_01_poses.aurig.glb');
  const torso = scene.getObjectByName('b__Spine2__');
  const restInverse = torso.getWorldQuaternion(new THREE.Quaternion()).invert();
  const mixer = new THREE.AnimationMixer(scene);
  mixer.clipAction(clip).play();
  mixer.setTime(1122 / 30);
  const removeTorsoMotion = torso.getWorldQuaternion(new THREE.Quaternion()).multiply(restInverse).invert();

  // Axes clavicule → épaule du fichier SMPL-H, image source 5032 à 120 Hz.
  const sourceDirections = [
    ['L', [0.99398987, -0.03513312, 0.10368123]],
    ['R', [-0.98370757, 0.17796061, -0.02548421]],
  ];
  for (const [side, expected] of sourceDirections) {
    const clavicle = scene.getObjectByName(`b__${side}_Clavicle__`).getWorldPosition(new THREE.Vector3());
    const shoulder = scene.getObjectByName(`b__${side}_UpperArm__`).getWorldPosition(new THREE.Vector3());
    const direction = shoulder.sub(clavicle).normalize().applyQuaternion(removeTorsoMotion);
    assert.ok(direction.distanceTo(new THREE.Vector3(...expected)) < 3e-5, `Clavicule ${side}`);
  }
});

it('conserve le mouvement du thorax et du cou des deux idles Motifect', async () => {
  // Mesures sur les FBX à 30 Hz, en Y-up. Le segment cervical joint Neck1 à Head.
  const sourceRestSpan = new THREE.Vector3(0, 0.955811, 0.293982);
  const cases = [
    { name: 'idle-looking-around', frame: 225, chest: [0.0299055, -0.24598765, 0.00834715, 0.96877563],
      neckSpan: [-0.27849665, 0.96022123, -0.02036922] },
    { name: 'idle-neutral', frame: 230, chest: [0.02162895, -0.01663871, -0.0103499, 0.99957407],
      neckSpan: [-0.01033801, 0.93676251, 0.34981281] },
  ];
  for (const { name, frame, chest, neckSpan } of cases) {
    const { scene, animations: [clip] } = await loadGlb(`animations/aurig/fab/locomotion/${name}.aurig.glb`);
    const joints = ['b__Spine1__', 'b__Spine2__', 'b__Neck__'].map(bone => scene.getObjectByName(bone));
    const restInverse = joints.map(joint => joint.getWorldQuaternion(new THREE.Quaternion()).invert());
    const mixer = new THREE.AnimationMixer(scene);
    mixer.clipAction(clip).play();
    mixer.setTime(frame / 30);
    const [ribCage, upperTorso, neck] = joints.map((joint, i) =>
      joint.getWorldQuaternion(new THREE.Quaternion()).multiply(restInverse[i]));
    const sourceChest = new THREE.Quaternion(...chest).normalize();
    assert.ok(ribCage.angleTo(sourceChest) < 1e-4, `Orientation de la cage thoracique sur ${name}`);
    assert.ok(upperTorso.angleTo(sourceChest) < 1e-4, `Orientation du haut du torse sur ${name}`);
    const span = sourceRestSpan.clone().applyQuaternion(neck);
    assert.ok(span.distanceTo(new THREE.Vector3(...neckSpan)) < 1e-5, `Direction du cou sur ${name}`);
  }
});

it('rapproche les épaules des idles FAB et Miley du CAS sans plier les bras', async () => {
  const { retargetAurigShoulders } = require('../../src/features/scene/character/retargetAurigShoulders.ts');
  const paths = [
    'animations/aurig/fab/locomotion/idle-neutral.aurig.glb',
    'animations/aurig/miley/miley_armature_idle01_f.aurig.glb',
  ];
  for (const path of paths) {
    const { scene, animations: [original] } = await loadGlb(path);
    const corrected = original.clone();
    retargetAurigShoulders(corrected, scene, true);
    const up = scene.getObjectByName('b__Neck__').position.clone().normalize();
    for (const side of ['L', 'R']) {
      const name = `b__${side}_Clavicle__`;
      const clavicle = scene.getObjectByName(name);
      const armOffset = scene.getObjectByName(`b__${side}_UpperArm__`).position;
      const restHeight = armOffset.clone().applyQuaternion(clavicle.quaternion).dot(up);
      const track = corrected.tracks.find(track => track.name === `${name}.quaternion`);
      let totalHeight = 0;
      const rotation = new THREE.Quaternion();
      const offset = new THREE.Vector3();
      for (let frame = 0; frame < track.times.length; frame++) {
        rotation.fromArray(track.values, frame * 4);
        totalHeight += offset.copy(armOffset).applyQuaternion(rotation).dot(up);
      }
      const drop = restHeight - totalHeight / track.times.length;
      assert.ok(Math.abs(drop - armOffset.length() * 8.8 / 140) < 1e-5, `${original.name} · clavicule ${side}`);
      for (const joint of ['Forearm', 'Hand']) {
        const findTrack = clip => clip.tracks.find(track => track.name === `b__${side}_${joint}__.quaternion`);
        assert.deepEqual(findTrack(corrected).values, findTrack(original).values);
      }
    }
  }
});

it('corrige les épaules affaissées de Stand & Talk en conservant les gestes', async () => {
  const mileyPath = 'animations/aurig/miley/miley_armature_stand_talk.aurig.glb';
  class Loader {
    setDRACOLoader() { return this; }
    loadAsync(url) { return loadGlb(url.slice(1)); }
  }
  const { loadAurigAnimationAsset, prepareAurigAnimationAsset } = load('src/features/scene/sims4/aurigRuntime.ts', {
    react: require('react'),
    three: THREE,
    'three/examples/jsm/loaders/GLTFLoader.js': { GLTFLoader: Loader },
    'three/examples/jsm/loaders/DRACOLoader.js': {
      DRACOLoader: class { setDecoderPath() { return this; } dispose() {} },
    },
    '../animations/animationResolver': {},
    '../../sims4-comparison/sims4Types': {},
    '../character/retargetAurigShoulders': require('../../src/features/scene/character/retargetAurigShoulders.ts'),
  });

  const asset = await loadGlb(mileyPath);
  const { scene, animations: [original] } = asset;
  assert.equal(prepareAurigAnimationAsset('/animations/sims4/cache/native.aurig.glb', asset), original);
  const corrected = await loadAurigAnimationAsset(`/${mileyPath}`);
  assert.equal(await loadAurigAnimationAsset(`/${mileyPath}`), corrected);
  assert.deepEqual(prepareAurigAnimationAsset(`/${mileyPath}`, asset).tracks, corrected.tracks);
  assert.equal(corrected.duration, original.duration);
  for (const track of original.tracks) {
    if (!/^b__[LR]_(?:Clavicle|UpperArm|Forearm|Hand)__\.quaternion$/.test(track.name)) {
      assert.deepEqual(corrected.tracks.find(candidate => candidate.name === track.name), track);
    }
  }

  const chest = scene.getObjectByName('b__Spine2__');
  const neck = scene.getObjectByName('b__Neck__');
  const axis = neck.position.clone().normalize();
  const measure = clip => {
    const mixer = new THREE.AnimationMixer(scene);
    mixer.clipAction(clip).play();
    const times = clip.tracks[0].times;
    const samples = [0, 0.25, 0.5, 0.75].map(fraction => {
      mixer.setTime(times[Math.floor(times.length * fraction)]);
      return ['L', 'R'].map(side => {
        const shoulder = scene.getObjectByName(`b__${side}_UpperArm__`);
        const hand = scene.getObjectByName(`b__${side}_Hand__`);
        return {
          height: chest.worldToLocal(shoulder.getWorldPosition(new THREE.Vector3())).dot(axis),
          position: hand.getWorldPosition(new THREE.Vector3()),
          rotation: hand.getWorldQuaternion(new THREE.Quaternion()),
        };
      });
    });
    mixer.stopAllAction();
    return samples;
  };
  const before = measure(original);
  const after = measure(corrected);
  let maximumLift = 0;
  after.forEach((frame, i) => frame.forEach((pose, side) => {
    const lift = pose.height - before[i][side].height;
    assert.ok(lift >= -1e-6);
    maximumLift = Math.max(maximumLift, lift);
    assert.ok(pose.position.distanceTo(before[i][side].position) < 1e-5, `Déplacement du poignet à l’échantillon ${i} côté ${side} · ${pose.position.distanceTo(before[i][side].position)} m`);
    assert.ok(pose.rotation.angleTo(before[i][side].rotation) < 1e-5, 'La main garde son orientation');
  }));
  assert.ok(maximumLift > 0.025, 'La correction remonte une épaule de plus de 2,5 cm');

  for (const path of [
    'animations/aurig/mixamo/anim_talking.aurig.glb',
    ...['falling', 'falling-idle', 'pistol-kneel-to-stand'].map(name => `animations/aurig/arrival/${name}.aurig.glb`),
  ]) {
    const asset = await loadGlb(path);
    assert.equal(prepareAurigAnimationAsset(`/${path}`, asset).duration, asset.animations[0].duration);
  }
});

it('charge chaque piste Cuddle en auRig une seule fois', async t => {
  const role = clip => ({ clip });
  const variant = { controllers: { x: role('cuddle_x'), y: role('cuddle_y') } };
  const asm = { states: { Asleep_Idle: { variants: [variant, variant] } } };
  t.mock.method(globalThis, 'fetch', async () => Response.json(asm));
  const requests = [];
  class Loader {
    register() { return this; }
    async loadAsync(url) {
      requests.push(url);
      return { animations: [{ name: url }], scene: new THREE.Group() };
    }
  }
  const { loadCuddle } = load('src/features/sims4-comparison/sims4Asm.ts', {
    three: THREE,
    'three/examples/jsm/loaders/GLTFLoader.js': { GLTFLoader: Loader },
    '../scene/character/animationSource': require('../../src/features/scene/character/animationSource.ts'),
    './sims4Types': require('../../src/features/sims4-comparison/sims4Types.ts'),
  });
  const assets = await loadCuddle(new AbortController().signal);
  assert.deepEqual(requests, [
    '/animations/sims4/cache/cuddle_x.aurig.glb',
    '/animations/sims4/cache/cuddle_y.aurig.glb',
  ]);
  assert.deepEqual(Object.keys(assets.aurig), ['cuddle_x', 'cuddle_y']);
});

it('déplace tout auRig quand le Cuddle aligne le bassin sur le lit', async () => {
  const { scene } = await loadGlb('models/sims4_reference_animations.glb');
  new THREE.Group().add(scene);
  scene.scale.setScalar(100);
  const actor = new CuddleActorPose(scene, {});
  const head = scene.getObjectByName('b__Head__');
  const headFromPelvis = head.getWorldPosition(new THREE.Vector3())
    .sub(actor.pelvis.getWorldPosition(new THREE.Vector3()));
  const position = new THREE.Vector3(-24, 78, -48);
  const rotation = new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(1, 0, 0), Math.PI / 12);

  actor.placePelvis(position, rotation);

  assert.ok(actor.pelvis.getWorldPosition(new THREE.Vector3()).distanceTo(position) < 1e-6);
  const actual = head.getWorldPosition(new THREE.Vector3()).sub(position);
  assert.ok(actual.distanceTo(headFromPelvis.applyQuaternion(rotation)) < 1e-6,
    'La colonne et le bassin doivent suivre la même transformation rigide');
});

it('transfère les paumes et les trois phalanges auRig aux modèles Studio', async () => {
  const { scene: driver, animations } = await loadGlb('models/sims4_reference_animations.glb');
  const root = new THREE.Group();
  root.add(driver);
  const bind = createAurigPoseBinder(driver);
  const skins = [];
  for (const path of [
    'characters/lara/lara_native.glb',
    'characters/mannequin/mannequin.glb',
    'characters/lara/lara-GPT-6.2-Astra xhigh.glb',
  ]) {
    const { scene } = await loadGlb(path);
    root.add(scene);
    scene.updateWorldMatrix(true, true);
    skins.push({ path, scene, update: bind(scene) });
  }
  const mixer = new THREE.AnimationMixer(driver);
  mixer.clipAction(THREE.AnimationClip.findByName(animations, 'wave_friendly')).play();
  mixer.setTime(0.7);

  const direction = (scene, from, to) => worldPos(scene, to).sub(worldPos(scene, from)).normalize();
  const terminalDirection = (scene, finger) => {
    const joint = scene.getObjectByName(resolveTargetBoneName(scene, finger + 3));
    return joint.position.clone().normalize().applyQuaternion(joint.getWorldQuaternion(new THREE.Quaternion()));
  };
  for (const { path, scene, update } of skins) {
    update();
    const matches = (actual, expected, label, tolerance = 1e-5) => {
      assert.ok(actual.distanceTo(expected) < tolerance, `${path}: ${label}`);
    };
    for (const armSide of ['Left', 'Right']) {
      matches(direction(scene, armSide + 'Arm', armSide + 'ForeArm'),
        direction(driver, armSide + 'Arm', armSide + 'ForeArm'), armSide + 'Arm', 1e-4);
      matches(direction(scene, armSide + 'ForeArm', armSide + 'Hand'),
        direction(driver, armSide + 'ForeArm', armSide + 'Hand'), armSide + 'ForeArm', 1e-4);
    }
    for (const side of ['LeftHand', 'RightHand']) {
      const forward = rig => direction(rig, side, side + 'Middle1');
      const normal = rig => direction(rig, side + 'Pinky1', side + 'Index1').cross(forward(rig)).normalize();
      matches(forward(scene), forward(driver), side);
      matches(normal(scene), normal(driver), side + ' normal');
      for (const name of ['Thumb', 'Index', 'Middle', 'Ring', 'Pinky']) {
        const finger = side + name;
        for (const segment of [1, 2]) {
          matches(direction(scene, finger + segment, finger + (segment + 1)),
            direction(driver, finger + segment, finger + (segment + 1)), finger + segment);
        }
        const tip = resolveTargetBoneName(scene, finger + 4);
        const terminal = tip ? direction(scene, finger + 3, finger + 4)
          : terminalDirection(scene, finger);
        matches(terminal, terminalDirection(driver, finger), finger + 3);
      }
    }
  }
});

it('retargete les animations Sims 4 sur le Sim standard, Lara Native, Xbot, MakeHuman et David avec parité Worker', async () => {
  const targets = [
    { path: 'models/sims4_real_sim.glb', minTracks: 45 },
    { path: 'characters/lara/lara_native.glb', minTracks: 20 },
    { path: 'characters/xbot/Xbot_official.glb', minTracks: 45 },
    { path: 'characters/david/david.glb', minTracks: 45 },
  ];

  const clipsToCheck = [
    'animations/sims4/sims4-idle-standing.glb',
    'animations/sims4/sims4-walk-default.glb',
    'animations/sims4/sims4-dance-arm-swing.glb',
    'animations/sims4/sims4-wave-friendly.glb',
  ];

  const sources = [];
  for (const clipPath of clipsToCheck) {
    const gltf = await loadGlb(clipPath);
    assert.equal(gltf.animations.length, 1, `${clipPath} should have 1 animation`);
    sources.push({ clipPath, gltf });
  }

  for (const { path: targetPath, minTracks } of targets) {
    const targetGltf = await loadGlb(targetPath);
    const target = targetGltf.scene;
    prepRig(target);

    const restHeadY = worldPos(target, 'Head').y;
    const restHipsY = worldPos(target, 'Hips').y;
    const restFootY = Math.min(worldPos(target, 'LeftFoot').y, worldPos(target, 'RightFoot').y);
    const scaleHint = restHeadY - restFootY; // ~1.6 m or ~160 cm

    for (const { clipPath, gltf } of sources) {
      const workerSrc = restoreAnimationRig(captureAnimationRig(gltf.scene));
      const workerTgt = restoreAnimationRig(captureAnimationRig(target));

      const mainClip = retargetClip(gltf.animations[0], target, gltf.scene);
      const workerClip = retargetClip(gltf.animations[0], workerTgt, workerSrc);

      assert.ok(mainClip.tracks.length >= minTracks, `${targetPath} <- ${clipPath}: expected >= ${minTracks} tracks, got ${mainClip.tracks.length}`);
      assert.equal(workerClip.tracks.length, mainClip.tracks.length, `${targetPath} <- ${clipPath}: worker track count`);

      for (const tr of mainClip.tracks) {
        for (let i = 0; i < tr.values.length; i++) {
          assert.ok(Number.isFinite(tr.values[i]), `${targetPath} <- ${clipPath} ${tr.name} has non-finite value`);
        }
      }

      // Verify exact worker parity on Hips, Spine2, LeftArm, RightArm, LeftUpLeg, RightUpLeg
      for (const base of ['Hips', 'Spine2', 'LeftArm', 'RightArm', 'LeftUpLeg', 'RightUpLeg']) {
        const bName = resolveTargetBoneName(target, base);
        const mTr = mainClip.tracks.find(t => t.name === `${bName}.quaternion`);
        const wTr = workerClip.tracks.find(t => t.name === `${bName}.quaternion`);
        assert.ok(mTr && wTr, `${targetPath} <- ${clipPath} missing ${bName}.quaternion`);
        assert.deepEqual([...wTr.values], [...mTr.values], `${targetPath} <- ${clipPath} worker parity on ${bName}`);
      }

      // Pose sanity check via AnimationMixer
      const mixer = new THREE.AnimationMixer(target);
      mixer.clipAction(mainClip).play();
      mixer.setTime(0);
      target.updateMatrixWorld(true);

      const head = worldPos(target, 'Head');
      const hips = worldPos(target, 'Hips');
      const lHand = worldPos(target, 'LeftHand');
      const rHand = worldPos(target, 'RightHand');
      const lFoot = worldPos(target, 'LeftFoot');
      const rFoot = worldPos(target, 'RightFoot');

      // Character must stay upright (head well above hips, hips well above lowest foot)
      assert.ok(head.y > hips.y + scaleHint * 0.25, `${targetPath} <- ${clipPath}: head not upright (${head.y.toFixed(3)} vs hips ${hips.y.toFixed(3)})`);
      assert.ok(hips.y > Math.min(lFoot.y, rFoot.y) + scaleHint * 0.35, `${targetPath} <- ${clipPath}: hips collapsed (${hips.y.toFixed(3)})`);

      // During standing idle / walk, hands must hang below head (not stuck upright in T-pose or inverted above head)
      if (clipPath.includes('idle-standing') || clipPath.includes('walk-default')) {
        assert.ok(lHand.y < head.y - scaleHint * 0.25, `${targetPath} <- ${clipPath}: LeftHand too high (${lHand.y.toFixed(3)} vs head ${head.y.toFixed(3)})`);
        assert.ok(rHand.y < head.y - scaleHint * 0.25, `${targetPath} <- ${clipPath}: RightHand too high (${rHand.y.toFixed(3)} vs head ${head.y.toFixed(3)})`);
      }

      // During walk frame 0, one foot is lifted higher than the planted foot
      if (clipPath.includes('walk-default')) {
        assert.ok(lFoot.y > rFoot.y + scaleHint * 0.03, `${targetPath} <- ${clipPath}: expected LeftFoot lifted at t=0 (${lFoot.y.toFixed(3)} vs ${rFoot.y.toFixed(3)})`);
      }

      mixer.stopAllAction();
      mixer.uncacheRoot(target);
      // Restore rest pose before next clip
      target.traverse(node => {
        if (node.defaultPosition) node.position.copy(node.defaultPosition);
        if (node.restLocalQuaternion) node.quaternion.copy(node.restLocalQuaternion);
      });
      target.updateMatrixWorld(true);
    }
  }
});

it('génère à la demande (.glb Mixamo, .aurig.glb, et objets a2o_) depuis le catalogue adulte et lie sur auRig + sims4_real_sim', async () => {
  const { execFileSync } = require('node:child_process');
  const os = require('node:os');
  const path = require('node:path');
  const catalogPath = path.resolve('public/animations/sims4/catalog.json');
  assert.ok(fs.existsSync(catalogPath), 'Missing catalog.json');
  const catalog = JSON.parse(fs.readFileSync(catalogPath, 'utf8'));
  assert.ok(catalog.clips.length > 0, 'Le catalogue adulte doit contenir des clips');
  assert.equal(catalog.clips.length, catalog.categoryCounts.reduce((total, count) => total + count, 0));
  assert.deepEqual(catalog.prefixes, ['a', 'a2a', 'a2o']);
  assert.ok(
    !catalog.clips.some(([n]) => /^(a2c|a2i|a2p|a2b)_/i.test(n)),
    'Adult catalog must not contain child/baby/toddler clips'
  );
  assert.ok(
    !catalog.clips.some(([n]) => n === 'a2o_plate_eat_chopstick_playWithFood_seatedTable_utensil'),
    'Catalog must exclude object-only utensil clips that leave Sims in A-pose'
  );

  const objIndexPath = path.resolve('public/animations/sims4/objects_index.json');
  assert.ok(fs.existsSync(objIndexPath), 'Missing objects_index.json');
  const objIndex = JSON.parse(fs.readFileSync(objIndexPath, 'utf8'));
  assert.ok(objIndex.categories.bed && objIndex.categories.guitar, 'Expected bed and guitar in objects_index.json');
  assert.ok(objIndex.categories.plate?.name.startsWith('foodPlate'), `Expected foodPlate for plate, got ${objIndex.categories.plate?.name}`);
  assert.ok(!objIndex.categories.crow && objIndex.categories.microphone?.name !== 'microwaveDS_01_set1', 'Token matcher must avoid substring false positives');

  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'sims4-ondemand-'));
  try {
    const testClip = 'a_dance_headBobBounce_x';
    const mixamoOut = path.join(tmpDir, `${testClip}.glb`);
    const aurigOut = path.join(tmpDir, `${testClip}.aurig.glb`);
    const objOut = path.join(tmpDir, 'obj_bed.glb');
    const outfitOut = path.join(tmpDir, 'outfit_curvy_t0_0_0_0.glb');
    const bedRoles = ['x', 'y'].map(role => {
      const name = `a2a_bed_cuddle_asleep_loop1_${role}`;
      return { name, mixamo: path.join(tmpDir, `${name}.glb`), aurig: path.join(tmpDir, `${name}.aurig.glb`) };
    });
    const cleaningLoops = [
      ['a2o_shower_clean_loopSpray_x', { spraybottle: 'b__L_Stigmata', sponge: 'b__R_Stigmata' }],
      ['a2o_microwave_clean_spray_loop1_x', { bottlespray: 'b__R_Stigmata', sponge: 'b__L_Stigmata' }],
      ['a2o_counter_clean_scrubFar_x', { sponge: 'b__R_Stigmata' }],
    ].map(([clip, grips]) => ({ clip, grips, out: path.join(tmpDir, `${clip}.placement.json`) }));
    const clothingIdxPath = path.resolve('public/animations/sims4/clothing_index.json');
    assert.ok(fs.existsSync(clothingIdxPath), 'Missing clothing_index.json');
    const clothingIdx = JSON.parse(fs.readFileSync(clothingIdxPath, 'utf8'));
    assert.ok(clothingIdx.counts.total > 5000, `Expected >5000 extractable clothing items, got ${clothingIdx.counts.total}`);
    const inputPayload = [
      JSON.stringify({ id: 1, clip: testClip, mode: 'mixamo', out: mixamoOut }),
      JSON.stringify({ id: 2, clip: testClip, mode: 'aurig', out: aurigOut }),
      JSON.stringify({ id: 3, clip: 'bed', mode: 'object', out: objOut }),
      JSON.stringify({ id: 4, clip: 'curvy_t0_0_0_0', mode: 'outfit', out: outfitOut }),
      ...bedRoles.flatMap((role, i) => [
        JSON.stringify({ id: 5 + i * 2, clip: role.name, mode: 'mixamo', out: role.mixamo }),
        JSON.stringify({ id: 6 + i * 2, clip: role.name, mode: 'aurig', out: role.aurig }),
      ]),
      ...cleaningLoops.map(({ clip, out }, i) => JSON.stringify({ id: 9 + i, clip, out, mode: 'placement', comparison: true })),
    ].join('\n') + '\n';

    const requestPath = path.join(tmpDir, 'requests.jsonl');
    fs.writeFileSync(requestPath, inputPayload);
    const requests = fs.openSync(requestPath, 'r');
    let stdout;
    try {
      stdout = execFileSync('python3', ['scripts/sims4_pipeline/sims4_ondemand_worker.py', catalogPath], {
        stdio: [requests, 'pipe', 'pipe'],
        encoding: 'utf8',
      });
    } finally {
      fs.closeSync(requests);
    }
    const lines = stdout.trim().split('\n').map(l => JSON.parse(l));
    assert.equal(lines[0].ready, true);
    assert.equal(lines.length, 9 + cleaningLoops.length);
    for (const result of lines.slice(1)) assert.equal(result.ok, true, result.error);
    for (const { out, grips } of cleaningLoops) {
      const { propAttachment } = JSON.parse(fs.readFileSync(out, 'utf8'));
      assert.deepEqual(propAttachment.inheritedBones, grips);
    }
    assert.ok(fs.statSync(objOut).size > 10000, 'Expected non-empty extracted bed GLB');
    assert.ok(fs.statSync(outfitOut).size > 50000, 'Expected non-empty extracted custom outfit GLB');

    const { GLTFLoader } = await import('three/examples/jsm/loaders/GLTFLoader.js');
    const loader = new GLTFLoader();
    loader.setDRACOLoader({ preload() {} });
    loader.register(() => ({ name: 'SkeletonOnly', loadMesh: () => Promise.resolve(new THREE.Group()) }));

    const parseFile = (absPath) => {
      const b = fs.readFileSync(absPath);
      return loader.parseAsync(b.buffer.slice(b.byteOffset, b.byteOffset + b.byteLength), '');
    };

    const refGltf = await parseFile(path.resolve('public/models/sims4_reference_animations.glb'));
    const realSimGltf = await parseFile(path.resolve('public/models/sims4_real_sim.glb'));
    const curvySimGltf = await parseFile(path.resolve('public/models/sims4_real_sim_curvy.glb'));
    const thinSimGltf = await parseFile(path.resolve('public/models/sims4_real_sim_thin.glb'));
    const fitSimGltf = await parseFile(path.resolve('public/models/sims4_real_sim_fit.glb'));
    const petiteSimGltf = await parseFile(path.resolve('public/models/sims4_real_sim_petite.glb'));
    const aurigGltf = await parseFile(aurigOut);
    assert.equal(aurigGltf.animations.length, 1);

    // Bind external .aurig.glb clip onto reference skeleton and all 5 Real Sim variants
    for (const [label, gltfRoot] of [
      ['reference', refGltf],
      ['real_sim', realSimGltf],
      ['real_sim_curvy', curvySimGltf],
      ['real_sim_thin', thinSimGltf],
      ['real_sim_fit', fitSimGltf],
      ['real_sim_petite', petiteSimGltf],
    ]) {
      const refMixer = new THREE.AnimationMixer(gltfRoot.scene);
      const refAction = refMixer.clipAction(aurigGltf.animations[0]);
      refAction.play();
      refMixer.setTime(0.5);
      gltfRoot.scene.updateMatrixWorld(true);
      const headBone = gltfRoot.scene.getObjectByName('b__Head__');
      assert.ok(headBone, `Missing b__Head__ in ${label} GLB`);
      if (label !== 'reference') {
        assert.ok(gltfRoot.scene.getObjectByName('b__CAS_L_Breast__'), `Missing b__CAS_L_Breast__ in ${label} GLB`);
        assert.ok(gltfRoot.scene.getObjectByName('b__CAS_R_Breast__'), `Missing b__CAS_R_Breast__ in ${label} GLB`);
      }
      const headPos = headBone.getWorldPosition(new THREE.Vector3());
      const minY = label === 'real_sim_petite' ? 1.15 : 1.4;
      assert.ok(headPos.y > minY && headPos.y < 1.9, `Unexpected ${label} auRig head Y=${headPos.y}`);
      refMixer.stopAllAction();
      refMixer.uncacheRoot(gltfRoot.scene);
    }

    // Retarget on-demand Mixamo GLB onto Lara Native
    const laraGltf = await loadGlb('characters/lara/lara_native.glb');
    prepRig(laraGltf.scene);
    const mixGltf = await parseFile(mixamoOut);
    const mixTracks = mixGltf.animations[0].tracks;
    assert.equal(mixTracks.filter(track => /Twist\.quaternion$/.test(track.name)).length, 6);
    assert.ok(mixTracks.some(track => /Face.+\.(position|quaternion)$/.test(track.name)));
    const retargeted = retargetClip(mixGltf.animations[0], laraGltf.scene, mixGltf.scene);
    assert.ok(retargeted.tracks.length >= 20);

    for (const role of bedRoles) {
      const aurig = await parseFile(role.aurig);
      const mixamo = await parseFile(role.mixamo);
      const source = await parseFile(path.resolve('public/models/sims4_reference_animations.glb'));
      const sourceMixer = new THREE.AnimationMixer(source.scene);
      sourceMixer.clipAction(aurig.animations[0]).play();

      for (const model of ['lara_native', 'lara-GPT-6.2-Astra xhigh']) {
        const { scene } = await loadGlb(`characters/lara/${model}.glb`);
        scene.scale.setScalar(100);
        prepRig(scene);
        const target = restoreAnimationRig(captureAnimationRig(scene));
        const targetMixer = new THREE.AnimationMixer(target);
        const clip = retargetClip(mixamo.animations[0], target, mixamo.scene);
        targetMixer.clipAction(clip).play();
        for (const time of [0, clip.duration / 2]) {
          sourceMixer.setTime(time);
          targetMixer.setTime(time);
          const pelvis = source.scene.getObjectByName('b__Pelvis__').getWorldPosition(new THREE.Vector3());
          assert.ok(worldPos(target, 'Hips').distanceTo(pelvis.multiplyScalar(100)) < 0.01,
            `${model} doit conserver la position du bassin de ${role.name}`);
          const thigh = source.scene.getObjectByName('b__L_Thigh__').getWorldPosition(new THREE.Vector3());
          const calf = source.scene.getObjectByName('b__L_Calf__').getWorldPosition(new THREE.Vector3());
          const laraThigh = worldPos(target, 'LeftLeg').sub(worldPos(target, 'LeftUpLeg'));
          assert.ok(laraThigh.angleTo(calf.sub(thigh)) < THREE.MathUtils.degToRad(1),
            `${model} doit conserver l’axe de cuisse de ${role.name}`);
        }
      }
    }
  } finally {
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
});

it('retargete les 6 twist bones (Sims 4 explicites + swing-twist procedural Mixamo) et les expressions faciales Sims 4 avec parite Worker', async () => {
  // 1. Sims 4 explicit twist tracks on Sims 4 Sim with 6 twist bones
  const twistRigGltf = await loadGlb('models/sims4_real_sim.glb');
  const twistRig = twistRigGltf.scene;
  prepRig(twistRig);

  const robotGltf = await loadGlb('animations/sims4/sims4-dance-robot.glb');
  const twistMain = retargetClip(robotGltf.animations[0], twistRig, robotGltf.scene);
  const twistWorker = retargetClip(
    robotGltf.animations[0],
    restoreAnimationRig(captureAnimationRig(twistRig)),
    restoreAnimationRig(captureAnimationRig(robotGltf.scene)),
  );
  assert.equal(twistWorker.tracks.length, twistMain.tracks.length, 'twist worker track count parity');

  const twistBases = [
    'LeftArmTwist', 'RightArmTwist',
    'LeftForeArmTwist', 'RightForeArmTwist',
    'LeftUpLegTwist', 'RightUpLegTwist',
  ];
  for (const base of twistBases) {
    const bName = resolveTargetBoneName(twistRig, base);
    assert.ok(bName, `Missing twist bone ${base} on models/sims4_real_sim.glb`);
    const mTr = twistMain.tracks.find(t => t.name === `${bName}.quaternion`);
    const wTr = twistWorker.tracks.find(t => t.name === `${bName}.quaternion`);
    assert.ok(mTr && wTr, `Missing retargeted twist track ${bName}.quaternion`);
    assert.deepEqual([...wTr.values], [...mTr.values], `Worker parity on twist bone ${base}`);
  }
  // Verify LeftForeArmTwist actually twists non-trivially during dance-robot
  const lFaTwistName = resolveTargetBoneName(twistRig, 'LeftForeArmTwist');
  const lFaBone = twistRig.getObjectByName(lFaTwistName);
  const lFaTrack = twistMain.tracks.find(t => t.name === `${lFaTwistName}.quaternion`);
  let maxTwistAngleDeg = 0;
  for (let i = 0; i < lFaTrack.times.length; i++) {
    const q = new THREE.Quaternion(lFaTrack.values[4 * i], lFaTrack.values[4 * i + 1], lFaTrack.values[4 * i + 2], lFaTrack.values[4 * i + 3]);
    const deg = THREE.MathUtils.radToDeg(lFaBone.restLocalQuaternion.angleTo(q));
    if (deg > maxTwistAngleDeg) maxTwistAngleDeg = deg;
  }
  assert.ok(maxTwistAngleDeg > 10, `Expected LeftForeArmTwist > 10° in dance-robot, got ${maxTwistAngleDeg.toFixed(2)}°`);

  // 2. Procedural swing-twist fallback when source clip has NO twist tracks (synthetic Mixamo-style hand pronation)
  const strippedTracks = robotGltf.animations[0].tracks.filter(t => !/Twist/i.test(t.name));
  const strippedClip = new THREE.AnimationClip('mixamo-no-twist', robotGltf.animations[0].duration, strippedTracks);
  const procMain = retargetClip(strippedClip, twistRig, robotGltf.scene);
  const procWorker = retargetClip(
    strippedClip,
    restoreAnimationRig(captureAnimationRig(twistRig)),
    restoreAnimationRig(captureAnimationRig(robotGltf.scene)),
  );
  assert.equal(procWorker.tracks.length, procMain.tracks.length, 'procedural twist worker parity');
  for (const base of twistBases) {
    const bName = resolveTargetBoneName(twistRig, base);
    const mTr = procMain.tracks.find(t => t.name === `${bName}.quaternion`);
    const wTr = procWorker.tracks.find(t => t.name === `${bName}.quaternion`);
    assert.ok(mTr && wTr, `Procedural twist fallback missing ${bName}.quaternion`);
    assert.deepEqual([...wTr.values], [...mTr.values], `Procedural twist worker parity on ${base}`);
  }

  // 3. Sims 4 facial expressions (rotations + translations + lower mouth corner sync) on Lara Native
  const laraGltf = await loadGlb('characters/lara/lara_native.glb');
  const lara = laraGltf.scene;
  prepRig(lara);
  const cuteGltf = await loadGlb('animations/sims4/sims4-wave-cute.glb');
  const faceMain = retargetClip(cuteGltf.animations[0], lara, cuteGltf.scene);
  const faceWorker = retargetClip(
    cuteGltf.animations[0],
    restoreAnimationRig(captureAnimationRig(lara)),
    restoreAnimationRig(captureAnimationRig(cuteGltf.scene)),
  );
  assert.equal(faceWorker.tracks.length, faceMain.tracks.length, 'facial worker track count parity');

  for (const reqTrack of [
    'head_jaw.quaternion',
    'head_eyeball_left.quaternion',
    'head_eyelid_left_upper.quaternion',
    'head_eyebrow_left_1.position',
    'head_cheek_left.position',
    'head_lip_upper_left_2.position',
    'head_lip_lower_left_2.position',
    'head_lip_lower_middle.position',
  ]) {
    const mTr = faceMain.tracks.find(t => t.name === reqTrack);
    const wTr = faceWorker.tracks.find(t => t.name === reqTrack);
    assert.ok(mTr && wTr, `Missing facial track ${reqTrack} on Lara Native`);
    assert.deepEqual([...wTr.values], [...mTr.values], `Worker parity on facial track ${reqTrack}`);
  }
});
