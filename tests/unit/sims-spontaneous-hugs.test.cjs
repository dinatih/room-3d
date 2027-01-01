const { it } = require('node:test');
const assert = require('node:assert/strict');
const { load } = require('../support/load-ts.cjs');
const { AnimationClip, VectorKeyframeTrack, Vector3 } = require('three');
const { createRelationships, relationship } = require('../../src/features/scene/sims4/autonomy/relationships.ts');
const { sampleSeatedHug, prepareStandingHug, prepareSimsHugClips } = require('../../src/features/scene/sims4/interactions/hugClips.ts');
const { applyAxisContact, COMMUNITY_SEATED_HUG_SCENES, SEATED_HUG_PAIRS, SEATED_SNUGGLE_SPACING_CM, seatedSnugglePair } = require('../../src/features/sims4-comparison/sims4Hug.ts');

const pair = ['simsa', 'dinatih'];
const startSeg = { clips: seatedSnugglePair('start'), duration: 2.5 };
const rubSeg = { clips: seatedSnugglePair('rub'), duration: 1.9 };
const lookSeg = { clips: seatedSnugglePair('look'), duration: 3.1 };
const nuzzleSeg = { clips: seatedSnugglePair('nuzzle'), duration: 4.1 };
const stopSeg = { clips: seatedSnugglePair('stop'), duration: 3.2 };
const makeSnuggle = loops => {
  const segments = [startSeg, ...loops, stopSeg];
  return {
    segments,
    duration: segments.reduce((sum, seg) => sum + seg.duration, 0),
    partnerOnLeft: true,
    spacingCm: SEATED_SNUGGLE_SPACING_CM,
  };
};
const nativeClips = {
  standing: [{ duration: 3, clips: ['hug_x', 'hug_y'], offset: new Vector3(0, 0, 70), yaw: 0 }],
  seated: [
    makeSnuggle([rubSeg, lookSeg, nuzzleSeg]),
    makeSnuggle([rubSeg, lookSeg]),
    makeSnuggle([rubSeg, nuzzleSeg]),
    {
      segments: [{ clips: seatedSnugglePair('fail'), duration: 3.8 }],
      duration: 3.8,
      partnerOnLeft: true,
      spacingCm: SEATED_SNUGGLE_SPACING_CM,
      allowFail: true,
    },
  ],
};

function fixture(t, seatSeconds = 20) {
  let time = 0, roll = 0.4, rolls = 0, canReturn = true;
  const relations = createRelationships(() => {});
  const { createSpontaneousHugs, seatedHugShiftFor } = load('src/features/scene/sims4/interactions/spontaneousHugs.ts', {
    three: require('three'),
    '../../../sims4-comparison/sims4Hug': { applyAxisContact },
    './hugClips': { sampleSeatedHug },
    '../routing/avoidance': { isSimDestinationFree: () => true },
    '../routing/geometry': { BOOLEAN_PRECISION: 1e-6, distance: (a, b) => Math.hypot(a.x - b.x, a.z - b.z), segmentFree: () => true },
    '../routing/groundElevation': { getWalkableGroundY: () => 0 },
    '../routing/obstacles': { getSimProfile: id => id },
    '../routing/routingScope': require('../../src/features/scene/sims4/routing/routingScope.ts'),
    '../routing/routeService': { getNavigationGraph: () => ({ canReach: (_start, goal) => canReturn || Math.abs(goal.x) < 100 }) },
    '../../doorObstacles': { HUMAN_BODY_RADIUS: 28 },
    '../autonomy/relationships': { relationship },
    '../postures/seating': { neighbouringSimsSeats: (a, b) => a.objectId === b.objectId && a.slotId !== b.slotId },
  });
  const hugs = createSpontaneousHugs(relations, () => time);
  const members = pair.map((id, index) => {
    const side = index ? 1 : -1;
    const state = { x: side * 48, z: 0, rotY: 0 };
    const crossingWalk = { from: state, toward: { x: -side * 200, z: 0 }, destination: { x: -side * 200, z: 0 }, speed: 110 };
    const member = {
      seated: false, available: true, walking: false, phase: undefined, state, resume: [],
      step: { type: 'USE_OBJECT', objectId: 'sofa-garden-east', slotId: `seat-${index + 1}` },
    };
    hugs.register(id, {
      available: () => member.available,
      seat: () => member.seated ? { step: member.step, seconds: seatSeconds } : undefined,
      agent: {
        state,
        get crossingWalk() { return member.walking && !member.phase ? crossingWalk : undefined; },
        get passingHug() { return member.phase; },
        startPassingHug(target, yaw, name) { member.target = { target, yaw, name }; member.phase = 'approaching'; },
        positionPassingHug(point) { Object.assign(state, point); },
        resumeAfterHug() { member.resume.push(crossingWalk.destination); member.phase = undefined; },
      },
    });
    return member;
  });
  t.mock.method(Math, 'random', () => { rolls++; return roll; });
  return {
    hugs, members, seatedHugShiftFor,
    tick: (delta = 0, clips = nativeClips) => hugs.tick(delta, false, false, clips),
    count: () => rolls, friendship: () => relationship(relations.snapshot(), ...pair).friendship,
    roll: value => { roll = value; }, advance: ms => { time += ms; },
    blockReturn: blocked => { canReturn = !blocked; },
    meet: (friendship, memories, romance) => relations.met(pair, { friendship, romance }, memories),
    seated: value => members.forEach(member => { member.seated = value; }),
    walking: value => members.forEach(member => { member.walking = value; }),
  };
}

it('tire une seule fois par rencontre et attend une minute réelle avant la variante suivante', t => {
  const f = fixture(t);
  f.seated(true);
  f.tick();
  assert.equal(f.hugs.seatedFor(pair[0]), undefined);
  for (let i = 0; i < 10; i++) f.tick(1);
  assert.equal(f.count(), 1);
  f.seated(false);
  f.advance(200); f.tick();
  f.meet(1);
  f.seated(true);
  f.advance(200); f.tick();
  const firstSegments = f.hugs.seatedFor(pair[0]).segments;
  const firstDuration = f.hugs.seatedFor(pair[0]).duration;
  assert(firstSegments.length >= 4);
  assert.deepEqual(sampleSeatedHug(f.hugs.seatedFor(pair[0]), 0).clips, seatedSnugglePair('start'));
  assert.deepEqual(sampleSeatedHug(f.hugs.seatedFor(pair[0]), firstDuration - 0.1).clips, seatedSnugglePair('stop'));
  // Native spacing 75 cm vs initial 96 cm -> shift each actor inward by 10.5 cm.
  f.hugs.seatedFor(pair[0]).time = firstDuration / 2;
  assert(Math.abs(f.seatedHugShiftFor(f.hugs.seatedFor(pair[0]), pair[0]).x - 10.5) < 1e-5);
  assert(Math.abs(f.seatedHugShiftFor(f.hugs.seatedFor(pair[0]), pair[1]).x + 10.5) < 1e-5);
  f.hugs.seatedFor(pair[0]).time = 0;
  f.tick(firstDuration);
  assert.equal(f.friendship(), 11);
  f.seated(false);
  f.advance(200); f.tick();
  f.seated(true);
  f.advance(59_799);
  f.tick();
  assert.equal(f.hugs.seatedFor(pair[0]), undefined);
  f.advance(1);
  f.tick();
  assert.equal(f.hugs.seatedFor(pair[0]), undefined, 'Le délai est expiré, le prochain scan peut choisir le câlin');
  f.advance(199);
  f.tick();
  assert.notDeepEqual(f.hugs.seatedFor(pair[0]).segments, firstSegments);
  f.members[1].available = false;
  f.tick();
  assert.equal(f.hugs.seatedFor(pair[0]), undefined);
  assert.equal(f.friendship(), 11);
});

for (const romance of [79, 80]) {
  it(`applique le seuil de romance au Tongue Kiss lors d’un croisement à ${romance}/100`, t => {
    const seatedClips = [
      ...SEATED_HUG_PAIRS.flat(),
      ...COMMUNITY_SEATED_HUG_SCENES.flatMap(scene => scene.clips),
    ].map(name => new AnimationClip(name, 2, []));
    const { standing } = prepareSimsHugClips([], [], seatedClips);
    const tongueKiss = standing.find(clip => clip.clips[0] === 'Blacc Dot:PosePack_202404010259473478_set_7');
    assert.ok(tongueKiss);

    const f = fixture(t);
    f.meet(100, [], romance);
    f.walking(true);
    f.tick(0, { standing: [tongueKiss], seated: [] });
    assert.deepEqual(f.members.map(member => member.target?.name),
      romance === 80 ? tongueKiss.clips : [undefined, undefined]);
  });
}

it('écarte les séquences plus longues que le temps d’assise restant', t => {
  const f = fixture(t, 11);
  f.seated(true);
  f.meet(1);
  f.tick();
  assert(f.hugs.seatedFor(pair[0]).duration <= 11);
  assert.deepEqual(sampleSeatedHug(f.hugs.seatedFor(pair[0]), 0).clips, seatedSnugglePair('start'));
  assert.deepEqual(sampleSeatedHug(f.hugs.seatedFor(pair[0]), f.hugs.seatedFor(pair[0]).duration - 0.1).clips, seatedSnugglePair('stop'));
});

it('accepte une paire neutre sous 10 % et écarte les paires en désaccord', t => {
  const f = fixture(t);
  f.roll(0.09);
  f.meet(0, ['disagreement']);
  f.seated(true);
  f.tick();
  assert.equal(f.count(), 0);
  f.meet(0, ['reconciliation']);
  f.advance(200); f.tick();
  assert.deepEqual(f.hugs.seatedFor(pair[0]).pair, pair);
});

it('synchronise les deux rôles et restitue les destinations après un câlin ou un blocage', t => {
  const f = fixture(t);
  f.meet(1);
  f.walking(true);
  f.blockReturn(true);
  const { tick } = f;
  tick();
  assert.equal(f.count(), 0);
  f.blockReturn(false);
  f.advance(200); tick();
  const [a, b] = f.members;
  assert.equal(a.target.name, 'hug_x');
  assert.equal(b.target.name, 'hug_y');
  a.phase = 'arrived';
  tick(0.5);
  assert.equal(f.hugs.standingFrame(pair[0]).time, null);
  assert.equal(f.hugs.standingFrame(pair[1]), undefined);
  b.phase = 'arrived';
  tick(0.5);
  tick(0.5);
  assert.equal(f.hugs.standingFrame(pair[0]).time, 0.5);
  assert.equal(f.hugs.standingFrame(pair[1]).time, 0.5);
  tick(2.5);
  assert.deepEqual(a.resume, [{ x: 200, z: 0 }]);
  assert.deepEqual(b.resume, [{ x: -200, z: 0 }]);
  assert.equal(f.friendship(), 11);
  a.state.x = -150;
  b.state.x = 150;
  f.advance(200); tick();
  f.advance(59_800);
  a.state.x = -48;
  b.state.x = 48;
  tick();
  assert.equal(a.phase, 'approaching');
  b.phase = 'blocked';
  tick();
  assert.equal(a.phase, undefined);
  assert.equal(a.resume.length, 2);
  assert.equal(b.resume.length, 2);
  assert.equal(f.friendship(), 11);
});

it('joue le duo assis importé avec le rôle B du côté gauche du rôle A', t => {
  const f = fixture(t);
  f.seated(true);
  f.meet(1);
  // Positive local X is the auRig actor's left. The member registered first is already on that side.
  f.members[0].state.x = 48;
  f.members[1].state.x = -48;
  const clips = ['miley-a', 'miley-b'];
  const segment = { clips, start: 13.25, duration: 5.75 };
  f.tick(0, { standing: [], seated: [{ segments: [segment], duration: 5.75, partnerOnLeft: true }] });
  assert.deepEqual(f.hugs.seatedFor(pair[0]).pair, [...pair].reverse());
  const sample = sampleSeatedHug(f.hugs.seatedFor(pair[0]), 0);
  assert.deepEqual(sample.clips, clips);
  assert.equal(sample.time, 13.25);
});

it('joue le duo debout importé avec sa trajectoire relative puis repart depuis la fin du geste', t => {
  const f = fixture(t);
  f.meet(1);
  f.walking(true);
  const clip = (name, z) => new AnimationClip(name, 2, [
    new VectorKeyframeTrack('b__ROOT_bind__.position', [0, 1, 2], [0, 1, 0, 0, 1, z, 0, 1, z]),
  ]);
  const a = clip('miley-a', 0.2), b = clip('miley-b', -0.2);
  const { variant, actions } = prepareStandingHug({
    id: 'miley-test', offsetB: [0, 0, 70], spontaneousHug: { posture: 'standing', frames: [0, 31] },
  }, [a, b]);
  assert.equal(variant.duration, 1);
  assert.deepEqual([...actions[0].tracks[0].values], [0, 1, 0, 0, 1, 0]);
  assert(Math.abs(variant.motion[0].at(1).z - 20) < 1e-5);
  assert(Math.abs(a.tracks[0].values[5] - 0.2) < 1e-6);
  const tick = delta => f.tick(delta, { standing: [variant], seated: [] });
  tick(0);
  assert.deepEqual(f.members.map(member => member.target.name), ['miley-a', 'miley-b']);
  f.members.forEach(member => { member.phase = 'arrived'; });
  tick(0);
  const original = f.members.map(member => member.state.x);
  tick(1);
  assert(Math.abs(f.members[0].state.x - original[0] - 20) < 1e-5);
  assert(Math.abs(f.members[1].state.x - original[1] + 20) < 1e-5);
  assert.deepEqual(f.members.map(member => member.resume.length), [1, 1]);
});

it('joue deux câlins assis spontanés simultanément sur deux paires disjointes', t => {
  let time = 0;
  const relations = createRelationships(() => {});
  const { createSpontaneousHugs } = load('src/features/scene/sims4/interactions/spontaneousHugs.ts', {
    three: require('three'),
    '../../../sims4-comparison/sims4Hug': { applyAxisContact },
    './hugClips': { sampleSeatedHug },
    '../routing/avoidance': { isSimDestinationFree: () => true },
    '../routing/geometry': { BOOLEAN_PRECISION: 1e-6, distance: (a, b) => Math.hypot(a.x - b.x, a.z - b.z), segmentFree: () => true },
    '../routing/groundElevation': { getWalkableGroundY: () => 0 },
    '../routing/obstacles': { getSimProfile: id => id },
    '../routing/routingScope': require('../../src/features/scene/sims4/routing/routingScope.ts'),
    '../routing/routeService': { getNavigationGraph: () => ({ canReach: () => true }) },
    '../../doorObstacles': { HUMAN_BODY_RADIUS: 28 },
    '../autonomy/relationships': { relationship },
    '../postures/seating': { neighbouringSimsSeats: (a, b) => a.objectId === b.objectId && Math.abs(Number(a.slotId.slice(5)) - Number(b.slotId.slice(5))) === 1 },
  });
  const hugs = createSpontaneousHugs(relations, () => time);
  const actors = [
    ['simsa', 0, -74.5],
    ['dinatih', 1, -26.5],
    ['marissa-sim', 2, 26.5],
    ['rosanna-sim', 3, 74.5],
  ];
  relations.met(['simsa', 'dinatih'], { friendship: 10 });
  relations.met(['marissa-sim', 'rosanna-sim'], { friendship: 10 });
  for (const [id, slotIndex, z] of actors) {
    const state = { x: 27.5, z, rotY: Math.PI / 2 };
    const step = { type: 'USE_OBJECT', objectId: 'bed-west', slotId: `seat-${slotIndex}` };
    hugs.register(id, {
      available: () => true,
      seat: () => ({ step, seconds: 20 }),
      agent: { state, crossingWalk: undefined, passingHug: undefined, startPassingHug() {}, positionPassingHug() {}, resumeAfterHug() {} },
    });
  }
  t.mock.method(Math, 'random', () => 0);
  hugs.tick(0, false, false, nativeClips);
  const firstHug = hugs.seatedFor('simsa');
  const secondHug = hugs.seatedFor('marissa-sim');
  assert(firstHug);
  assert(secondHug);
  assert.notEqual(firstHug, secondHug);
  assert.equal(hugs.seatedFor('dinatih'), firstHug);
  assert.equal(hugs.seatedFor('rosanna-sim'), secondHug);
  hugs.tick(1, false, false, nativeClips);
  assert.equal(firstHug.time, 1);
  assert.equal(secondHug.time, 1);
});

it('pondère le décalage d’assise par acteur avec shiftWeights pour éviter tout glissement asymétrique', () => {
  const { pickSeatedHugState, seatedHugShiftFor } = load('src/features/scene/sims4/interactions/spontaneousHugs.ts', {
    three: require('three'),
    '../../../sims4-comparison/sims4Hug': { applyAxisContact },
    './hugClips': { sampleSeatedHug },
    '../routing/avoidance': { isSimDestinationFree: () => true },
    '../routing/geometry': { BOOLEAN_PRECISION: 1e-6, distance: (a, b) => Math.hypot(a.x - b.x, a.z - b.z), segmentFree: () => true },
    '../routing/groundElevation': { getWalkableGroundY: () => 0 },
    '../routing/obstacles': { getSimProfile: id => id },
    '../routing/routingScope': require('../../src/features/scene/sims4/routing/routingScope.ts'),
    '../routing/routeService': { getNavigationGraph: () => ({ canReach: () => true }) },
    '../../doorObstacles': { HUMAN_BODY_RADIUS: 28 },
    '../autonomy/relationships': { relationship },
    '../postures/seating': { neighbouringSimsSeats: () => true },
  });
  const clip = {
    segments: [{ clips: ['a_x', 'a_y'], duration: 4 }],
    duration: 4,
    partnerOnLeft: true,
    spacingCm: 100,
    shiftWeights: time => [Math.min(1, time / 1), Math.max(0, Math.min(1, (time - 1) / 1))],
  };
  const poses = [
    { x: 100, z: -55, rotY: Math.PI / 2 },
    { x: 100, z: -105, rotY: Math.PI / 2 },
  ];
  const { hug } = pickSeatedHugState(['simsa', 'dinatih'], poses, [clip], { friendship: 10, allowFail: false });
  assert.equal(seatedHugShiftFor(hug, 'simsa'), undefined);
  assert.equal(seatedHugShiftFor(hug, 'dinatih'), undefined);
  hug.time = 1;
  const midA = seatedHugShiftFor(hug, 'simsa');
  assert(Math.abs(midA.x) < 1e-6 && Math.abs(midA.z - 25) < 1e-6);
  assert.equal(seatedHugShiftFor(hug, 'dinatih'), undefined);
  hug.time = 2;
  const endA = seatedHugShiftFor(hug, 'simsa');
  const endB = seatedHugShiftFor(hug, 'dinatih');
  assert(Math.abs(endA.x) < 1e-6 && Math.abs(endA.z - 25) < 1e-6);
  assert(Math.abs(endB.x) < 1e-6 && Math.abs(endB.z + 25) < 1e-6);
});

it('adapte spacingCm à l’échelle réelle moyenne du couple pour les câlins assis', () => {
  const { pickSeatedHugState, seatedHugShiftFor } = load('src/features/scene/sims4/interactions/spontaneousHugs.ts', {
    three: require('three'),
    '../../../sims4-comparison/sims4Hug': { applyAxisContact },
    './hugClips': { sampleSeatedHug },
    '../routing/avoidance': { isSimDestinationFree: () => true },
    '../routing/geometry': { BOOLEAN_PRECISION: 1e-6, distance: (a, b) => Math.hypot(a.x - b.x, a.z - b.z), segmentFree: () => true },
    '../routing/groundElevation': { getWalkableGroundY: () => 0 },
    '../routing/obstacles': { getSimProfile: id => id },
    '../routing/routingScope': require('../../src/features/scene/sims4/routing/routingScope.ts'),
    '../routing/routeService': { getNavigationGraph: () => ({ canReach: () => true }) },
    '../../doorObstacles': { HUMAN_BODY_RADIUS: 28 },
    '../autonomy/relationships': { relationship },
    '../postures/seating': { neighbouringSimsSeats: () => true },
  });
  const clip = {
    segments: [{ clips: ['a_x', 'a_y'], duration: 4 }],
    duration: 4,
    partnerOnLeft: true,
    spacingCm: SEATED_SNUGGLE_SPACING_CM,
  };
  const poses = [
    { x: 100, z: -55, rotY: Math.PI / 2 },
    { x: 100, z: -105, rotY: Math.PI / 2 },
  ];
  const scales = [0.9183, 0.8618];
  const expectedHalf = (SEATED_SNUGGLE_SPACING_CM * (scales[0] + scales[1]) / 2 - 50) / 2;
  const { hug } = pickSeatedHugState(['rajaa-sim', 'helena-sim'], poses, [clip], { friendship: 10, allowFail: false, scales });
  hug.time = 2;
  const shiftA = seatedHugShiftFor(hug, 'rajaa-sim');
  const shiftB = seatedHugShiftFor(hug, 'helena-sim');
  assert(Math.abs(shiftA.x) < 1e-6 && Math.abs(shiftA.z - expectedHalf) < 1e-6);
  assert(Math.abs(shiftB.x) < 1e-6 && Math.abs(shiftB.z + expectedHalf) < 1e-6);
});

it('centre les yeux du partenaire allongé entre les cuisses via axisContact (échelles asymétriques, rotation, bascule)', t => {
  const { Object3D } = require('three');
  const lapScenes = COMMUNITY_SEATED_HUG_SCENES.filter(scene => scene.id.startsWith('mercuryfoam-lap-'));
  assert.deepEqual(
    lapScenes.map(scene => scene.id),
    ['mercuryfoam-lap-1', 'mercuryfoam-lap-2', 'mercuryfoam-lap-4', 'mercuryfoam-lap-5'],
  );
  for (const scene of lapScenes) {
    assert.equal(scene.spacingCm, undefined);
    assert.deepEqual(scene.axisContact.sourceAnchors, ['b__L_Eye__', 'b__R_Eye__']);
    assert.deepEqual(scene.axisContact.anchors, ['b__L_Thigh__', 'b__R_Thigh__']);
    assert.deepEqual(scene.axisContact.axis, [1, 0, 0]);
  }
  const lapGetInScene = lapScenes.find(scene => scene.id === 'mercuryfoam-lap-2');
  const lapSucceedScene = lapScenes.find(scene => scene.id === 'mercuryfoam-lap-1');
  assert.equal(lapGetInScene.axisContact.reclineEntry, true);

  const makeRig = (scale, thighX, eyeX) => {
    const body = new Object3D();
    const rig = new Object3D();
    rig.scale.setScalar(scale * 100);
    body.add(rig);
    const makeBone = (name, x, y, z = 0) => {
      const b = new Object3D();
      b.name = name;
      b.position.set(x, y, z);
      rig.add(b);
      return b;
    };
    makeBone('b__L_Thigh__', thighX + 0.06, 0.57);
    makeBone('b__R_Thigh__', thighX - 0.06, 0.57);
    makeBone('b__L_Eye__', eyeX + 0.02, 0.72);
    makeBone('b__R_Eye__', eyeX - 0.02, 0.72);
    makeBone('b__Pelvis__', 0, 0.60);
    makeBone('b__Head__', eyeX + 0.04, 1.15);
    return { body, rig };
  };

  const relations = createRelationships(() => {});
  const { createSpontaneousHugs } = load('src/features/scene/sims4/interactions/spontaneousHugs.ts', {
    three: require('three'),
    '../../../sims4-comparison/sims4Hug': { applyAxisContact },
    './hugClips': { sampleSeatedHug },
    '../routing/avoidance': { isSimDestinationFree: () => true },
    '../routing/geometry': { BOOLEAN_PRECISION: 1e-6, distance: (a, b) => Math.hypot(a.x - b.x, a.z - b.z), segmentFree: () => true },
    '../routing/groundElevation': { getWalkableGroundY: () => 0 },
    '../routing/obstacles': { getSimProfile: id => id },
    '../routing/routingScope': require('../../src/features/scene/sims4/routing/routingScope.ts'),
    '../routing/routeService': { getNavigationGraph: () => ({ canReach: () => true }) },
    '../../doorObstacles': { HUMAN_BODY_RADIUS: 28 },
    '../autonomy/relationships': { relationship },
    '../postures/seating': { neighbouringSimsSeats: (a, b) => a.objectId === b.objectId && a.slotId !== b.slotId },
  });
  const hugs = createSpontaneousHugs(relations, () => 0);
  relations.met(pair, { friendship: 20 });

  // Asymmetric scales (0.86 lead, 1.00 partner) on a sofa rotated by +90 deg.
  const lead = makeRig(0.86, 0.03, 0);
  const partner = makeRig(1.00, 0, -0.61);
  lead.body.position.set(100, 0, -55);
  lead.body.rotation.y = Math.PI / 2;
  partner.body.position.set(100, 0, -105);
  partner.body.rotation.y = Math.PI / 2;
  const poses = [
    { x: 100, z: -55, rotY: Math.PI / 2 },
    { x: 100, z: -105, rotY: Math.PI / 2 },
  ];
  [lead, partner].forEach((actor, index) => {
    hugs.register(pair[index], {
      available: () => true,
      seat: () => ({ step: { type: 'USE_OBJECT', objectId: 'sofa-garden-west', slotId: `seat-${index + 1}` } }),
      rig: actor.rig,
      agent: { state: poses[index], get crossingWalk() { return undefined; }, get passingHug() { return undefined; } },
    });
  });

  t.mock.method(Math, 'random', () => 0);
  // Two-segment ASM sequence: GetIn (reclineEntry) -> Succeed (steady axisContact).
  const lapClip = {
    segments: [
      { clips: ['lap_entry_x', 'lap_entry_y'], duration: 2, axisContact: lapGetInScene.axisContact },
      { clips: ['lap_x', 'lap_y'], duration: 4, axisContact: lapSucceedScene.axisContact },
    ],
    duration: 6,
    partnerOnLeft: true,
    positiveAffinity: true,
  };
  hugs.tick(0, false, false, { standing: [], seated: [lapClip] });
  const active = hugs.seatedFor(pair[0]);
  assert(active);

  // Recline entry curve during GetIn: head descends linearly from y=1.15 to y=0.68 over 2s -> weight 0 at t=0, 0.5 at t=1, 0.925 at t=1.85.
  const entryClip = new AnimationClip('lap_entry_y', 2, [
    new VectorKeyframeTrack('b__Head__.position', [0, 2], [-0.57, 1.15, 0, -0.57, 0.68, 0]),
  ]);
  partner.rig.position.set(0, 0, 0);
  active.time = 0;
  hugs.applySeatedContacts([entryClip]);
  assert(Math.abs(partner.rig.position.x) < 1e-6 && Math.abs(partner.rig.position.z) < 1e-6);

  partner.rig.position.set(0, 0, 0);
  active.time = 1;
  hugs.applySeatedContacts([entryClip]);
  const halfShift = partner.rig.position.x;
  assert(halfShift > 0, `expected positive half shift at t=1, got ${halfShift}`);

  partner.rig.position.set(0, 0, 0);
  active.time = 1.85; // fade=1, recline weight = 0.925
  hugs.applySeatedContacts([entryClip]);
  assert(Math.abs(partner.rig.position.x / halfShift - (1.85 / 2) / 0.5) < 1e-4);

  // Succeed segment (t=4): stays at full weight without re-evaluating reclineEntry.
  partner.rig.position.set(0, 0, 0);
  active.time = 4;
  hugs.applySeatedContacts([entryClip]);

  lead.body.updateMatrixWorld(true);
  partner.body.updateMatrixWorld(true);
  const thighMid = lead.rig.getObjectByName('b__L_Thigh__').getWorldPosition(new Vector3())
    .lerp(lead.rig.getObjectByName('b__R_Thigh__').getWorldPosition(new Vector3()), 0.5);
  const eyeMid = partner.rig.getObjectByName('b__L_Eye__').getWorldPosition(new Vector3())
    .lerp(partner.rig.getObjectByName('b__R_Eye__').getWorldPosition(new Vector3()), 0.5);
  // At rotY = +90 deg, local +X points along world -Z.
  assert(Math.abs(thighMid.z - eyeMid.z) < 1e-4, `expected eyes aligned with thighs along world Z, got ${thighMid.z} vs ${eyeMid.z}`);
  assert(Math.abs(lead.rig.position.x) < 1e-6 && Math.abs(lead.rig.position.z) < 1e-6);
});

it('filtre les câlins assis positiveAffinity lorsque l’amitié est nulle', t => {
  const f = fixture(t);
  f.roll(0.05);
  f.meet(0);
  f.seated(true);
  f.tick(0, {
    standing: [],
    seated: [{
      segments: [{ clips: ['lap_entry_x', 'lap_entry_y'], duration: 2 }, { clips: ['lap_x', 'lap_y'], duration: 4 }],
      duration: 6,
      partnerOnLeft: true,
      positiveAffinity: true,
    }],
  });
  assert.equal(f.hugs.seatedFor(pair[0]), undefined);
});

it('enchaîne Mercuryfoam_Cuddle_LieOnLap4_ASM en séquences GetIn (lap-2) -> Succeed (lap-1 | lap-4 | lap-5) sans lap-3', () => {
  const seatedNames = [
    ...SEATED_HUG_PAIRS.flat(),
    ...COMMUNITY_SEATED_HUG_SCENES.flatMap(scene => scene.clips),
  ];
  const seatedClips = seatedNames.map(name => new AnimationClip(name, 2, []));
  const { seated } = prepareSimsHugClips([], [], seatedClips);
  const lapEntries = seated.filter(entry =>
    entry.segments.some(seg => seg.clips[0].startsWith('Mercuryfoam:PosePack_202110011013365532_')),
  );
  assert.equal(lapEntries.length, 3);
  const getIn = 'Mercuryfoam:PosePack_202110011013365532_set_3';
  const succeedLeads = lapEntries.map(entry => {
    assert.equal(entry.segments.length, 2);
    assert.equal(entry.positiveAffinity, true);
    assert.equal(entry.spacingCm, undefined);
    assert.equal(entry.segments[0].clips[0], getIn);
    assert.equal(entry.segments[0].axisContact?.reclineEntry, true);
    assert.equal(entry.segments[1].axisContact?.reclineEntry, undefined);
    assert.deepEqual(entry.segments[1].axisContact?.axis, [1, 0, 0]);
    return entry.segments[1].clips[0];
  });
  assert.deepEqual(succeedLeads, [
    'Mercuryfoam:PosePack_202110011013365532_set_1',
    'Mercuryfoam:PosePack_202110011013365532_set_7',
    'Mercuryfoam:PosePack_202110011013365532_set_9',
  ]);
  for (const entry of seated) {
    for (const seg of entry.segments) {
      assert(!seg.clips.some(name => name.endsWith('202110011013365532_set_5') || name.endsWith('202110011013365532_set_6')));
    }
  }
});

it('maintient le décalage d’assise jusqu’à la fin du clip et le fond avec le crossfade de sortie sans rapprochement', () => {
  const { AnimationMixer, Object3D } = require('three');
  const { pickSeatedHugState, seatedHugShiftFor } = load('src/features/scene/sims4/interactions/spontaneousHugs.ts', {
    three: require('three'),
    '../../../sims4-comparison/sims4Hug': { applyAxisContact },
    './hugClips': { sampleSeatedHug },
    '../routing/avoidance': { isSimDestinationFree: () => true },
    '../routing/geometry': { BOOLEAN_PRECISION: 1e-6, distance: (a, b) => Math.hypot(a.x - b.x, a.z - b.z), segmentFree: () => true },
    '../routing/groundElevation': { getWalkableGroundY: () => 0 },
    '../routing/obstacles': { getSimProfile: id => id },
    '../routing/routingScope': require('../../src/features/scene/sims4/routing/routingScope.ts'),
    '../routing/routeService': { getNavigationGraph: () => ({ canReach: () => true }) },
    '../../doorObstacles': { HUMAN_BODY_RADIUS: 28 },
    '../autonomy/relationships': { relationship },
    '../postures/seating': { neighbouringSimsSeats: () => true },
  });
  const clip = {
    segments: [{ clips: ['snuggle_x', 'snuggle_y'], duration: 2 }],
    duration: 2,
    partnerOnLeft: true,
    spacingCm: SEATED_SNUGGLE_SPACING_CM,
  };
  const poses = [
    { x: -25, z: 0, rotY: 0 },
    { x: 25, z: 0, rotY: 0 },
  ];
  const { hug } = pickSeatedHugState(['simsa', 'dinatih'], poses, [clip], { friendship: 10, allowFail: false });
  // Full shift must persist through the last 0.15s of the clip instead of collapsing before the crossfade.
  for (const time of [0, 0.05, 1, 1.925, 1.99, 2]) {
    hug.time = time;
    assert(Math.abs(seatedHugShiftFor(hug, 'simsa').x + 12.5) < 1e-6, `lead shift dropped at t=${time}`);
    assert(Math.abs(seatedHugShiftFor(hug, 'dinatih').x - 12.5) < 1e-6, `partner shift dropped at t=${time}`);
  }

  // Real AnimationMixer crossfade check: hug -> seated pose must stay monotonically between 48.35 cm and 50.00 cm.
  const makeRig = (rootX, hugRootX) => {
    const root = new Object3D();
    const bone = new Object3D();
    bone.name = 'b__ROOT_bind__';
    root.add(bone);
    const mixer = new AnimationMixer(root);
    const seated = mixer.clipAction(new AnimationClip('seated', 1, [
      new VectorKeyframeTrack('b__ROOT_bind__.position', [0, 1], [rootX / 100, 0, 0, rootX / 100, 0, 0]),
    ]));
    const embrace = mixer.clipAction(new AnimationClip('hug', 2, [
      new VectorKeyframeTrack('b__ROOT_bind__.position', [0, 2], [hugRootX / 100, 0, 0, hugRootX / 100, 0, 0]),
    ]));
    embrace.play();
    embrace.paused = true;
    embrace.time = 2;
    mixer.update(0.016);
    embrace.crossFadeTo(seated.reset().play(), 0.15, false);
    return { mixer, bone, embrace };
  };
  const lead = makeRig(0.27, 13.34);
  const partner = makeRig(0.27, -13.31);
  const leadShift = seatedHugShiftFor(hug, 'simsa').x;
  const partnerShift = seatedHugShiftFor(hug, 'dinatih').x;
  let prevSep = 0;
  for (let i = 0; i < 12; i++) {
    lead.mixer.update(0.016);
    partner.mixer.update(0.016);
    const leadX = -25 + leadShift * Math.min(1, lead.embrace.getEffectiveWeight()) + lead.bone.position.x * 100;
    const partnerX = 25 + partnerShift * Math.min(1, partner.embrace.getEffectiveWeight()) + partner.bone.position.x * 100;
    const sep = partnerX - leadX;
    assert(sep >= 48.3, `separation collapsed to ${sep.toFixed(2)} cm at step ${i}`);
    assert(sep <= 50.01, `separation overshot to ${sep.toFixed(2)} cm at step ${i}`);
    assert(sep >= prevSep - 1e-4, `separation reversed: ${prevSep.toFixed(2)} -> ${sep.toFixed(2)} cm`);
    prevSep = sep;
  }
  assert(Math.abs(prevSep - 50) < 1e-4);
});
