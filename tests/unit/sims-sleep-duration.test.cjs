const { it } = require('node:test');
const assert = require('node:assert/strict');
const { load } = require('../support/load-ts.cjs');
const three = require('three');
const { AnimationClip, AnimationMixer, BoxGeometry, Mesh, MeshBasicMaterial, NumberKeyframeTrack, Object3D } = three;
const simulationTime = require('../../src/features/scene/simulationTime.ts');
const { scheduledWakeMinute } = require('../../src/features/scene/sims4/autonomy/routines.ts');
const { SLEEP_BLOCK_MINUTES, advanceSimulationClock, lifeClock, restoreSimulationClock, simulationClock,
  sleepDurationMinutes, sleepRestRecovery, useSimulationTime } = simulationTime;
const cuddlePose = require('../../src/features/sims4-comparison/sims4CuddlePose.ts');
const bedRig = require('../../src/features/scene/items/utakerBedRig.ts');
const { BED_FRAME_WIDTH, BED_FRAME_LENGTH } = require('../../src/features/scene/furniturePositions.ts');
const sceneState = { furniture: { bedDouble: false, cabinet: false }, extraStates: {}, triggerAction() {} };
const reservedSleepSlots = new Map();
const { applySleepOutcome, canSleepDuringRound, createDomesticPlayer, domesticClipNames } = load('src/features/scene/sims4/postures/domestic.ts', {
  three,
  './seatedAnimations': require('../../src/features/scene/sims4/postures/seatedAnimations.ts'),
  '../../../sims4-comparison/sims4CuddlePose': cuddlePose,
  '../routing/avoidance': { isSimDestinationFree: () => true },
  '../reservations/reservationHandler': { ReservationHandler: {
    canUseObject: () => true,
    isSlotOccupied: (object, slot, actor) => reservedSleepSlots.has(`${object}:${slot}`) && reservedSleepSlots.get(`${object}:${slot}`) !== actor,
  } },
  '../routing/groundElevation': { getWalkableGroundY: () => 0 },
  '../../items/KitchenCabinet': { KITCHEN_CABINET_HINGE: 'hinge', KITCHEN_CABINET_OPEN_ANGLE: 1, KITCHEN_CUP: 'cup', KITCHEN_CUP_SHELF: 'shelf' },
  '../../items/utakerBedRig': bedRig,
  '../../simulationTime': simulationTime,
  '../../store/useSceneStore': { useSceneStore: { getState: () => sceneState } },
});
const { createMotives, tickMotives } = load('src/features/scene/sims4/autonomy/life.ts', {
  '../reservations/reservationHandler': { ReservationHandler: { isSlotOccupied: () => false } },
  '../routing/obstacles': { furnitureObstacles: new Map() },
  '../../simulationTime': simulationTime,
  '../../../sims4-comparison/sims4HouseholdAnimations': require('../../src/features/sims4-comparison/sims4HouseholdAnimations.ts'),
  '../interactions/registry': {},
  '../objects/definitionManager': {},
  '../postures/seating': {},
  './simInfo': require('../../src/features/scene/sims4/autonomy/simInfo.ts'),
  './household': require('../../src/features/scene/sims4/autonomy/household.ts'),
  './motives': require('../../src/features/scene/sims4/autonomy/motives.ts'),
  './traits': require('../../src/features/scene/sims4/autonomy/traits.ts'),
  '../postures/toilet': require('../../src/features/scene/sims4/postures/toilet.ts'),
});

const { sleep: { idle: SIMS_SLEEP_LABELS } } = require('../../src/features/sims4-comparison/sims4DomesticClips.json');
function sleepContact(clip, blend, namespace, position) {
  return {
    clip, blend, offsetPosition: [0, 0, 0], offsetRotation: [0, 0, 0, 1], tickDuration: 1 / 30,
    rootContacts: [{ namespace, chain: 4, bone: 'b__ROOT__', weights: [[0, 1]],
      positions: [[0, position]], rotations: [[0, [0, 0, 0, 1]]] }],
  };
}
const manifest = {
  cup: { clips: ['pick', 'drink', 'put'], attach: 0.3, release: 0.4, grip: 'b__R_Stigmata' },
  sleep: {
    enter: sleepContact('enter', 0, 'x', [0, 1, 0]),
    idle: Object.keys(SIMS_SLEEP_LABELS).map((clip, index) => sleepContact(clip, 0.25, 'bed', [index / 100, 0.6, 0])),
    exit: sleepContact('exit', 0, 'x', [0, 1, 0]),
  },
};

function buildSleepRig() {
  const rig = new Object3D();
  const root = new Object3D();
  root.name = 'b__ROOT_bind__';
  root.position.set(0, 1, 0);
  const upperArm = new Object3D();
  upperArm.name = 'b__R_UpperArm__';
  const forearm = new Object3D();
  forearm.name = 'b__R_Forearm__';
  const hand = new Object3D();
  hand.name = 'b__R_Hand__';
  const grip = new Object3D();
  grip.name = 'b__R_Stigmata';
  hand.add(grip);
  forearm.add(hand);
  upperArm.add(forearm);
  root.add(upperArm);
  const torso = new Mesh(new BoxGeometry(0.2, 0.2, 0.2), new MeshBasicMaterial());
  torso.position.set(0, 0.5, 0);
  rig.add(root, torso);
  const world = new Object3D();
  world.add(rig);
  return { world, rig };
}

function makeClip(name, duration) {
  return new AnimationClip(name, duration, [
    new NumberKeyframeTrack('b__ROOT_bind__.position[1]', [0, duration], [1, 1]),
  ]);
}

it('attribue les deux côtés puis le milieu du lit double, avec trois approches depuis le bord libre', t => {
  const { world, rig } = buildSleepRig();
  const clips = [makeClip('idle_standing', 1), ...domesticClipNames(manifest).map(name => makeClip(name, 2))];
  const player = createDomesticPlayer(world, rig, new AnimationMixer(rig), manifest, clips);
  const root = rig.getObjectByName('b__ROOT_bind__');
  t.mock.method(Math, 'random', () => 0);
  const start = { x: 0, z: 0 }, graph = { canReach: () => true };
  const slots = bedRig.UTAKER_DOUBLE_SLEEP_SLOTS;
  for (const [side, sign] of [['west', -1], ['east', 1]]) {
    const surface = new Object3D();
    surface.name = bedRig.utakerSleepSurfaceName(side);
    surface.position.set(sign * BED_FRAME_WIDTH / 2, 35, 0);
    surface.rotation.y = side === 'east' ? Math.PI : 0;
    world.add(surface);
  }
  try {
    sceneState.furniture.bedDouble = true;
    for (const wall of ['west', 'east']) {
      sceneState.extraStates['bed-position'] = wall === 'east';
      const freeSide = bedRig.utakerFreeSide(wall);
      const plans = [slots[wall], slots[freeSide], slots.middle].map((expected, index) => {
        const actor = `sleeper-${index}`;
        const plan = player.sleepPlan(actor, start, graph);
        assert.equal(plan.objectId, 'bed-double');
        assert.equal(plan.slotId, expected.slotId);
        assert.equal(plan.surface.name, bedRig.utakerSleepSurfaceName(freeSide));
        assert.ok(Math.abs(plan.bedPosition[0] - expected.x) < 1e-8);
        reservedSleepSlots.set(`bed-double:${plan.slotId}`, actor);
        return plan;
      });
      assert.ok(Math.abs(plans[2].bedPosition[0] - (plans[0].bedPosition[0] + plans[1].bedPosition[0]) / 2) < 1e-8);
      assert.ok(Math.abs(Math.abs(plans[2].position[2] - plans[1].position[2]) - BED_FRAME_LENGTH / 3) < 1e-8);
      const sleepingPositions = plans.map(plan => {
        player.start(plan);
        assert.equal(player.update(2).status, 'sleeping');
        player.update(0.25);
        const x = root.position.x;
        player.stop(true);
        return x;
      });
      assert.ok(Math.abs(sleepingPositions[2] - (sleepingPositions[0] + sleepingPositions[1]) / 2) < 1e-8);
      assert.equal(player.sleepPlan('fourth', start, graph), undefined);
      assert.equal(player.sleepPlan('fourth', start, graph, { objectId: 'bed-west', slotId: 'lie-down' }), undefined);
      reservedSleepSlots.delete(`bed-double:${slots.middle.slotId}`);
      assert.equal(player.sleepPlan('fourth', start, graph, { objectId: 'bed-double', slotId: slots.middle.slotId }).slotId, slots.middle.slotId);
      reservedSleepSlots.delete(`bed-double:${slots[freeSide].slotId}`);
      const onlyMiddleReachable = { canReach: (_from, to) => to.z === plans[2].position[2] };
      assert.equal(player.sleepPlan('fourth', start, onlyMiddleReachable), undefined);
      reservedSleepSlots.clear();
    }
  } finally {
    sceneState.furniture.bedDouble = false;
    delete sceneState.extraStates['bed-position'];
    reservedSleepSlots.clear();
  }
});

it('avance à la cadence des Sims 4 à ×1, ×3 et ×10 et reprend à l’heure sauvegardée', () => {
  const savedMinutes = simulationClock.minutes;
  const savedSpeed = useSimulationTime.getState().speed;
  try {
    for (const speed of [1, 3, 10]) {
      useSimulationTime.setState({ speed });
      restoreSimulationClock(0);
      advanceSimulationClock(1.5);
      assert.equal(simulationClock.minutes, speed);
    }

    useSimulationTime.setState({ speed: 1 });
    restoreSimulationClock(0);
    advanceSimulationClock(36 * 60);
    assert.equal(lifeClock(simulationClock.minutes).day, 2);
    assert.equal(lifeClock(simulationClock.minutes).time, '08:00');
    assert.equal(sleepRestRecovery(3 * 60), 1);

    restoreSimulationClock(959.5);
    assert.equal(lifeClock(simulationClock.minutes).time, '23:59');
    advanceSimulationClock(0.75);
    assert.equal(lifeClock(simulationClock.minutes).day, 2);
    assert.equal(lifeClock(simulationClock.minutes).time, '00:00');
  } finally {
    useSimulationTime.setState({ speed: savedSpeed });
    restoreSimulationClock(savedMinutes);
  }
});

it('calcule les durées de sommeil par tranches de 2 heures virtuelles (minimum 2 h)', () => {
  assert.equal(SLEEP_BLOCK_MINUTES, 120);
  // Journée (08:00, 15:00) : sieste de 2 h virtuelles
  assert.equal(sleepDurationMinutes(0), 120);
  assert.equal(sleepDurationMinutes(7 * 60), 120);
  // Nuit (22:00 -> 8 h, 00:00 -> 6 h, 02:00 -> 4 h, 04:00 -> 2 h, 05:30 -> 2 h)
  assert.equal(sleepDurationMinutes(14 * 60), 480);
  assert.equal(sleepDurationMinutes(16 * 60), 360);
  assert.equal(sleepDurationMinutes(18 * 60), 240);
  assert.equal(sleepDurationMinutes(20 * 60), 120);
  assert.equal(sleepDurationMinutes(21 * 60 + 30), 120);
  for (let minutes = 0; minutes < 24 * 60; minutes += 15) {
    const duration = sleepDurationMinutes(minutes);
    assert.equal(duration >= SLEEP_BLOCK_MINUTES, true);
    assert.equal(duration % SLEEP_BLOCK_MINUTES, 0);
  }
});

it('maintient le Sim endormi pendant au moins 2 h virtuelles avant le réveil', () => {
  const { world, rig } = buildSleepRig();
  const mixer = new AnimationMixer(rig);
  const normalClips = [makeClip('idle_standing', 1), ...domesticClipNames(manifest).map(name => makeClip(name, 3))];
  const player = createDomesticPlayer(world, rig, mixer, manifest, normalClips);
  const surface = new Object3D();
  surface.position.set(100, 50, 100);
  world.add(surface);

  const savedMinutes = simulationClock.minutes;
  try {
    // 04:00 du matin (nuit du jour 1 -> tranche de 2 h virtuelles = 120 min, réveil à 06:00)
    restoreSimulationClock(20 * 60);
    player.start({ kind: 'sleep', objectId: 'bed-west', slotId: 'lie-down-1', position: [0, 0, 0], yaw: 0, surface, bedYaw: 0 });
    assert.equal(player.isSleeping(), true);

    // Phase d'installation (3 s)
    let frame = player.update(3);
    assert.equal(frame.status, 'sleeping');
    assert.equal(frame.reason, 'Jusqu’à 06:00');

    // Après plusieurs cycles d'animation (ex. 15 s = 30 min virtuelles à ×1), le Sim dort toujours
    for (let i = 0; i < 15; i++) {
      simulationClock.minutes += 2;
      frame = player.update(1);
      assert.equal(frame.status, 'sleeping');
      assert.equal(frame.reason, 'Jusqu’à 06:00');
    }

    // Juste avant 06:00 (119 min écoulées), le Sim dort toujours
    restoreSimulationClock(20 * 60 + 119);
    frame = player.update(0.5);
    assert.equal(frame.status, 'sleeping');

    // À 06:00 (2 h virtuelles écoulées), le Sim passe au réveil
    restoreSimulationClock(20 * 60 + 120);
    frame = player.update(0.1);
    assert.equal(frame.status, 'waking-up');

    // Fin de l'animation de réveil (3 s)
    assert.equal(player.update(3), null);
    assert.equal(player.isSleeping(), false);
    const outcome = player.takeSleepOutcome();
    assert.deepEqual(outcome, { completed: true, nightDay: 1 });

    const needs = createMotives();
    needs.energy = -40;
    let relaxed = false;
    const nextSleepDay = applySleepOutcome(outcome, needs, 0, () => { relaxed = true; });
    assert.equal(needs.energy, 100);
    assert.equal(relaxed, true);
    assert.equal(nextSleepDay, 1);
    assert.equal(canSleepDuringRound(1, 100, 4, nextSleepDay), false);
    assert.equal(canSleepDuringRound(2, 0, 4, nextSleepDay), true);
  } finally {
    restoreSimulationClock(savedMinutes);
  }
});

it('programme le sommeil de David de 23 h 30 à 8 h, même si le coucher est retardé', () => {
  const { world, rig } = buildSleepRig();
  const clips = [makeClip('idle_standing', 1), ...domesticClipNames(manifest).map(name => makeClip(name, 2))];
  const player = createDomesticPlayer(world, rig, new AnimationMixer(rig), manifest, clips);
  const surface = new Object3D();
  world.add(surface);
  const saved = simulationClock.minutes;
  try {
    assert.equal(scheduledWakeMinute('dinatih', '23:29', 929.9), undefined);
    assert.equal(scheduledWakeMinute('dinatih', '23:30', 930.5), 1440);
    assert.equal(scheduledWakeMinute('dinatih', '08:00', 1440), undefined);
    restoreSimulationClock(1410);
    const wakeMinute = scheduledWakeMinute('dinatih', lifeClock(simulationClock.minutes).time, simulationClock.minutes);
    assert.equal(wakeMinute, 1440);
    player.start({ ...player.sleepTargetPlan(surface, 'bed-east', 'lie-down'), wakeMinute });
    assert.equal(player.update(2).reason, 'Jusqu’à 08:00');
    restoreSimulationClock(1439.9);
    assert.equal(player.update(0.5).status, 'sleeping');
    restoreSimulationClock(1440);
    assert.equal(player.update(0.1).status, 'waking-up');
  } finally {
    restoreSimulationClock(saved);
  }
});

it('permet un réveil anticipé sur interruption sans marquer le sommeil comme complet', () => {
  const { world, rig } = buildSleepRig();
  const mixer = new AnimationMixer(rig);
  const clips = [makeClip('idle_standing', 1), ...domesticClipNames(manifest).map(name => makeClip(name, 2))];
  const player = createDomesticPlayer(world, rig, mixer, manifest, clips);
  const surface = new Object3D();
  world.add(surface);

  const savedMinutes = simulationClock.minutes;
  const savedSpeed = useSimulationTime.getState().speed;
  try {
    restoreSimulationClock(14 * 60); // 22:00
    player.start({ kind: 'sleep', objectId: 'bed-west', slotId: 'lie-down-1', position: [0, 0, 0], yaw: 0, surface, bedYaw: 0 });
    assert.equal(player.update(2).status, 'sleeping');
    assert.equal(player.update(0.1, true).status, 'waking-up');
    assert.equal(player.update(2), null);

    const outcome = player.takeSleepOutcome();
    assert.deepEqual(outcome, { completed: false, nightDay: 1 });

    const needs = createMotives();
    needs.energy = -20;
    useSimulationTime.setState({ speed: 1 });
    tickMotives(needs, 15, true, sleepRestRecovery(15));
    assert.equal(needs.energy > -20, true);
    assert.equal(applySleepOutcome(outcome, needs, 0, () => { throw new Error('ne doit pas relaxer'); }), 0);
  } finally {
    useSimulationTime.setState({ speed: savedSpeed });
    restoreSimulationClock(savedMinutes);
  }
});

it('permute les variantes sans répétition sur chaque repère de lit et garde la même échéance', t => {
  const saved = simulationClock.minutes;
  const { world, rig } = buildSleepRig();
  const clips = [makeClip('idle_standing', 1), ...domesticClipNames(manifest).map(name => makeClip(name, 2))];
  const player = createDomesticPlayer(world, rig, new AnimationMixer(rig), manifest, clips);
  const root = rig.getObjectByName('b__ROOT_bind__');
  try {
    let draw = 0;
    t.mock.method(Math, 'random', () => draw);
    for (const [objectId, x, yaw] of [['bed-west', 80, 0], ['bed-east', 200, Math.PI]]) {
      draw = 0;
      restoreSimulationClock(20 * 60);
      const surface = new Object3D();
      surface.position.set(x, 50, 100);
      surface.rotation.y = yaw;
      world.add(surface);
      player.start(player.sleepTargetPlan(surface, objectId, 'lie-down-1'));
      const variants = new Set([player.update(2).animation]);
      for (let index = 1; index < manifest.sleep.idle.length; index++) {
        draw = (index - 0.5) / (manifest.sleep.idle.length - 1);
        simulationClock.minutes++;
        const frame = player.update(2);
        assert.equal(frame.reason, 'Jusqu’à 06:00');
        variants.add(frame.animation);
        player.update(0.25);
        assert.equal(root.position.x, x + Math.cos(yaw) * index);
      }
      assert.deepEqual([...variants], Object.keys(SIMS_SLEEP_LABELS));
      assert.equal(player.update(2, true).status, 'waking-up');
      assert.equal(player.update(2), null);
      assert.deepEqual(player.takeSleepOutcome(), { completed: false, nightDay: 1 });
    }
  } finally {
    restoreSimulationClock(saved);
  }
});

it('les besoins initiaux sont décalés entre les 4 Sims pour éviter qu’ils dorment tous en même temps', () => {
  const actors = ['simsa', 'marissa-sim', 'rosanna-sim', 'dinatih'];
  const allNeeds = actors.map((actor) => createMotives(actor));
  const energyValues = allNeeds.map((needs) => needs.energy);
  assert.equal(new Set(energyValues).size, actors.length);
  assert.deepEqual([...actors].sort((a, b) => createMotives(b).energy - createMotives(a).energy),
    ['rosanna-sim', 'dinatih', 'marissa-sim', 'simsa']);
});
