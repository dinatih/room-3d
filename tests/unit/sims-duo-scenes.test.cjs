const { it } = require('node:test');
const assert = require('node:assert/strict');
const { load } = require('../support/load-ts.cjs');
const profiles = require('../../src/features/scene/sims4/autonomy/simInfo.ts');
const { createHousehold } = require('../../src/features/scene/sims4/autonomy/household.ts');
const { relationship, createRelationships } = require('../../src/features/scene/sims4/autonomy/relationships.ts');
const { studioSequenceFrame, studioSequenceDuration } = require('../../src/features/scene/sims4/postures/asm.ts');
const { SIMS4_HOUSEHOLD } = require('../../src/features/sims4-comparison/sims4HouseholdAnimations.ts');
const { CARE_POSE, careDuration, completeSimsScene, SIMS_EXERCISE_CLIP } = require('../../src/features/scene/sims4/interactions/care.ts');
const { createBuffManager } = require('../../src/features/scene/sims4/autonomy/buffs.ts');

const ids = ['simsa', 'dinatih', 'marissa-sim', 'rosanna-sim'];
function fixture(tableReserved = () => false, onRelations = () => {}, seekShelter, onSocial, covered = () => true, mealService) {
  const seats = new Map();
  const house = createHousehold(() => {});
  const relationships = createRelationships(onRelations);
  const { createSocialScenes, bindSimsMultiActor, multiActorMealProps } = load('src/features/scene/sims4/interactions/multiActorScenes.ts', {
    three: {},
    '../routing/avoidance': { isSimDestinationFree: () => true },
    '../routing/destinations': {
      getZoneDestination: () => ({ x: 50, z: 50 }),
      studioGardenBounds: () => ({ xMin: -10, xMax: 316, zMin: -800, zMax: -30 }),
      sampleBoundsPoints: (bounds, maxStep) => {
        const pts = [];
        for (let z = bounds.zMin + maxStep / 2; z <= bounds.zMax - maxStep / 2; z += maxStep) {
          for (let x = bounds.xMin + maxStep / 2; x <= bounds.xMax - maxStep / 2; x += maxStep) {
            pts.push({ x, z });
          }
        }
        return pts;
      },
    },
    '../routing/geometry': {
      CLEARANCE_ERROR: 5,
      distance: (a, b) => Math.hypot(a.x - b.x, a.z - b.z),
      insideObstacle: () => false,
      segmentFree: () => true,
    },
    '../routing/groundElevation': { getWalkableGroundY: () => 0 },
    '../routing/obstacles': { getSimProfile: () => ({}) },
    '../routing/routeService': { getNavigationGraph: () => ({ obstacles: [], vertices: [], canReach: () => true }) },
    '../../doorObstacles': { HUMAN_BODY_RADIUS: 28 },
    '../routing/routingScope': require('../../src/features/scene/sims4/routing/routingScope.ts'),
    '../reservations/reservationHandler': { ReservationHandler: {
      claimSlot(object, seat, actor) {
        const key = `${object}:${seat}`;
        if (seats.has(key)) return false;
        seats.set(key, actor);
        return true;
      },
      releaseSlot(object, seat, actor) { const key = `${object}:${seat}`; if (seats.get(key) === actor) seats.delete(key); },
    } },
    '../autonomy/simInfo': profiles,
    '../../../sims4-comparison/sims4Hug': {}, '../../../sims4-comparison/sims4HouseholdAnimations': {
      SIMS4_HOUSEHOLD: { tableTalk: ['tableTalk'], tableListen: ['tableListen'], visitDrink: ['sip'], eat: ['eat'] },
    },
    '../autonomy/relationships': { relationship },
    '../postures/seating': {
      bedSeatObjects: () => ['bed-west', 'bed-east'], WEST_SOFA: 'sofa-garden-west', EAST_SOFA: 'sofa-garden-east',
      GARDEN_SOFAS: ['sofa-garden-west', 'sofa-garden-east'],
      OFFICE_CHAIR: 'chair-office',
      MEAL_EAT_REPEATS: 4,
      neighbouringSimsSeats: (a, b) => a.objectId === b.objectId && Math.abs(Number(a.slotId.slice(5)) - Number(b.slotId.slice(5))) === 1,
      isShelteredSeat: id => id.startsWith('bed') || id.startsWith('sofa') && covered(id),
      isRestSeat: step => step.slotId?.startsWith('seat-'),
      freeSimsSeats: (_actor, objects) => objects.flatMap(id =>
        Array.from({ length: id.startsWith('bed') ? 3 : 2 }, (_, index) => ({ id, slot: `seat-${index}`, approach: [index * 50, 0, 0] }))
          .filter(seat => !seats.has(`${seat.id}:${seat.slot}`))),
    },
    '../autonomy/autonomousInteractions': {},
    '../../animations/combatScenarios': {},
    './spontaneousHugs': {
      createSpontaneousHugs: () => ({ tick() {}, seatedFor: () => undefined, standingFrame: () => undefined }),
      pickSeatedHugState: (pair, _poses, clips) => clips?.length
        ? { clip: clips[0], hug: { kind: 'seated', pair, time: 0, duration: clips[0].duration, segments: clips[0].segments } }
        : undefined,
    },
    '../routing/jigs': require('../../src/features/scene/sims4/routing/jigs.ts'),
    '../autonomy/broadcasters': require('../../src/features/scene/sims4/autonomy/broadcasters.ts'),
    '../postures/asm': require('../../src/features/scene/sims4/postures/asm.ts'),
    './commands': require('../../src/features/scene/sims4/interactions/commands.ts'),
    './kissNGrind': require('../../src/features/scene/sims4/interactions/kissNGrind.ts'),
    './spaMassage': {},
    './hairSalon': { HAIR_SALON_DEFAULT_STYLIST: 'marissa-sim', loadHairSalonPlans: async () => new Map() },
    '../../objectTransforms': {},
    '../../furniturePositions': {},
    '../../positionState': {},
    '../../items/utakerBedRig': {},
    '../autonomy/weatherShelter': { simsNeedsShelter: () => false },
    './care': require('../../src/features/scene/sims4/interactions/care.ts'),
    './social': require('../../src/features/scene/sims4/interactions/social.ts'),
    '../postures/salonSeat': { SALON_SEAT_DIAMETER: 36, SALON_SEAT_POSITION: [150, 0, 270], SIMS_SALON_SEAT: 'sims-salon-seat' },
    '../autonomy/life': {
      preferredSimsTables: actor => [profiles.SIM_PROFILES[actor].table, ...dining.SIMS_TABLE_IDS.filter(table => table !== profiles.SIM_PROFILES[actor].table)],
      preferredTableSeat: actor => actor === 'simsa' || actor === 'marissa-sim' ? 'south' : 'north',
      tableRoute: (_actor, activity, seat, table) => [{ animation: activity, slotId: seat, objectId: table, type: 'USE_OBJECT' }],
      startSimsMeal: (_actor, _house, _request, guests, menu) => ({ guests, menu }),
    },
  });
  return { scenes: createSocialScenes(house, relationships, mealService, seekShelter, undefined, onSocial), bindSimsMultiActor, multiActorMealProps, seats, house };
}

it('échange les rôles et prolonge le massage sans rendre les assises', () => {
  let social;
  const { scenes, bindSimsMultiActor, seats } = fixture(undefined, undefined, undefined, value => { social = value; });
  const [host, guest] = ids;
  const command = 'mutualMassage';
  const request = { id: 1, command, phase: 'running', partner: guest };
  for (const id of [host, guest]) scenes.register(id, () => true, () => ({}), () => id === host ? request : undefined);
  assert(scenes.invite(host, command, {}, request));
  const actors = [host, guest].map(id => bindSimsMultiActor(id, scenes, () => {}, () => false, () => {}));
  actors.forEach(actor => { assert(actor.boundary()); actor.frame(CARE_POSE, true); });
  scenes.tick(1);
  const scene = scenes.current;
  assert.equal(social.receiver, host);
  scenes.tick(2);
  assert(scenes.decide({ type: 'massage', action: 'swap' }));
  assert.equal(social.receiver, guest);
  assert.equal(scene.time, 0);
  const reserved = [...seats.keys()];
  scenes.tick(2);
  assert(scenes.decide({ type: 'massage', action: 'extend' }));
  assert.deepEqual([...seats.keys()], reserved);
  assert(scenes.decide({ type: 'massage', action: 'finish' }));
  assert.deepEqual([...scene.massageReceivers], [host, guest]);
  assert(actors.every(actor => actor.frame(CARE_POSE, true).complete));
  actors.forEach(actor => actor.boundary());
  assert.equal(seats.size, 0);
  assert.equal(social, undefined);
});


it('attend la réponse à la danse et change le tempo sans réinitialiser les pas', () => {
  let social, relations;
  const { scenes, bindSimsMultiActor } = fixture(undefined, value => { relations = value; }, undefined, value => { social = value; });
  const [host, guest] = ids;
  const command = 'danceTogether';
  const request = { id: 1, command, phase: 'running', partner: guest };
  for (const id of [host, guest]) scenes.register(id, () => true, () => ({}), () => id === host ? request : undefined);
  const start = () => {
    assert(scenes.invite(host, command, {}, request));
    const actors = [host, guest].map(id => bindSimsMultiActor(id, scenes, () => {}, () => false, () => {}));
    actors.forEach(actor => { assert(actor.boundary()); actor.frame(CARE_POSE, true); });
    scenes.tick(1);
    return actors;
  };
  let actors = start();
  assert(!social.accepted);
  assert(scenes.decide({ type: 'dance', action: 'decline' }));
  actors.forEach(actor => actor.boundary());
  assert.equal(relations, undefined);
  actors = start();
  assert(scenes.decide({ type: 'dance', action: 'accept' }));
  scenes.tick(1);
  const frame = () => actors[0].frame(CARE_POSE, true);
  assert.equal(frame().time, 1);
  assert.equal(frame().animation, SIMS_EXERCISE_CLIP.dance);
  assert(scenes.decide({ type: 'dance', action: 'tempo', tempo: 'fast' }));
  assert.equal(frame().time, 1);
  scenes.tick(1);
  assert.equal(frame().time, 2.2);
  assert.equal(actors[1].frame(CARE_POSE, true).time, frame().time);
});



it('joue l’exercice en solo et distingue détente des épaules et récupération des jambes', () => {
  const { scenes, bindSimsMultiActor } = fixture();
  const [host] = ids;
  const request = { id: 1, command: 'dance', phase: 'running' };
  const moods = createBuffManager(() => 0, () => {});
  const needs = { bladder: 50, hunger: 50, energy: 50, fun: 40, social: 20, hygiene: 50 };
  scenes.register(host, () => true, () => ({}), () => request);
  assert(scenes.invite(host, request.command, {}, request));
  assert.equal(scenes.current.places.size, 1);
  const actor = bindSimsMultiActor(host, scenes, () => {}, () => false, (scene, success) => {
    if (success) completeSimsScene(true, scene.kind, host, needs, moods);
  });
  assert(actor.boundary());
  const frame = actor.frame(SIMS_EXERCISE_CLIP.dance, true);
  assert(!frame.seated && !frame.pose);
  scenes.tick(1);
  frame.played();
  assert(frame.complete);
  actor.boundary();
  const energy = needs.energy;
  assert(energy < 50);
  assert.equal(needs.social, 20);
  assert.equal(moods.has(host, 'exercised'), true);
  completeSimsScene(true, 'shoulderMassage', host, needs, moods);
  assert.equal(needs.energy, energy);
  assert.equal(moods.has(host, 'massaged'), true);
  completeSimsScene(true, 'legMassage', host, needs, moods);
  assert.equal(needs.energy, 50);
  assert.equal(moods.has(host, 'recovered'), true);
  assert.equal(moods.emotion(host).emotion, 'energized');
});

it('répartit la danse solo sur la surface en face du studio avec un jig par danseur', () => {
  const { scenes } = fixture();
  const [a, b, c, d] = ids;
  for (const id of [a, b, c, d]) {
    scenes.register(id, () => true, () => ({ x: 10, z: 20 }), () => undefined);
  }
  const positions = [];
  for (const id of [a, b, c, d]) {
    assert(scenes.invite(id, 'dance', {}));
    const route = scenes.sceneFor(id).places.get(id).route;
    assert.equal(route.length, 2);
    assert.equal(route[0].type, 'MOVE_TO');
    assert.equal(route[1].type, 'WAIT');
    assert.equal(route[1].animation, SIMS_EXERCISE_CLIP.dance);
    const [x, , z] = route[0].targetPos;
    assert(x >= -10 && x <= 316, `x hors façade studio: ${x}`);
    assert(z >= -800 && z <= -30, `z hors jardin nord: ${z}`);
    positions.push({ x, z });
  }
  assert.equal(scenes.jigs.active().length, 4);
  for (let i = 0; i < positions.length; i++) {
    for (let j = i + 1; j < positions.length; j++) {
      assert(Math.hypot(positions[i].x - positions[j].x, positions[i].z - positions[j].z) >= 110);
    }
  }
});





it('désigne un seul cuisinier autonome et prépare pour les Sims qui ont faim', () => {
  const { scenes } = fixture();
  ids.forEach((id, index) => scenes.register(id, () => true, () => ({}), () => undefined, () => index === 3 ? 80 : -30));
  assert.equal(scenes.startMeal('simsa', 'betweenMeals'), undefined);
  const cold = scenes.startMeal('simsa', 'mealtime');
  assert.deepEqual(cold.guests, ['dinatih', 'marissa-sim']);
  assert.equal(cold.menu, 'cold');
  assert.equal(scenes.startMeal('dinatih', 'mealtime'), undefined);
  scenes.releaseCook('simsa');
  assert.equal(scenes.startMeal('dinatih', 'mealtime').menu, 'hot');
  scenes.releaseCook('dinatih');
  assert.equal(scenes.startMeal('simsa', 'breakfast').menu, 'breakfast');
  scenes.releaseCook('simsa');
  scenes.register('simsa', () => true, () => ({}), () => undefined, () => -80);
  assert.equal(scenes.startMeal('simsa', 'mealtime').menu, 'cold');
});








it('inscrit le désaccord et la réconciliation seulement après une discussion terminée', () => {
  const members = ids.slice(0, 2);
  let observed, request;
  const { scenes, bindSimsMultiActor, seats } = fixture(undefined, state => { observed = state; }, () => true, undefined, () => false);
  members.forEach(id => scenes.register(id, () => true, () => ({}), () => id === members[0] ? request : undefined));
  const routes = new Map();
  const actors = members.map(id => bindSimsMultiActor(id, scenes, route => routes.set(id, route), () => false, () => {}));
  const play = (command, completes) => {
    request = { id: 1, command, phase: 'waiting', partner: members[1] };
    assert(scenes.invite(members[0], command, {}, request));
    actors.forEach(actor => assert(actor.boundary()));
    const [west, east] = [...routes.values()].map(([step]) => step);
    assert.deepEqual([west.objectId, east.objectId], ['bed-west', 'bed-east']);
    assert.equal(west.slotId, east.slotId);
    const frames = () => actors.map((actor, index) => actor.frame(index === 0 ? 'tableTalk' : 'tableListen', true));
    frames();
    scenes.tick(1);
    if (completes) frames().forEach(frame => frame.played());
    actors.forEach(actor => actor.boundary());
    actors.forEach(actor => actor.boundary());
    assert.equal(scenes.current, undefined);
    assert.equal(seats.size, 0);
  };
  play('disagreement', false);
  assert.equal(observed, undefined);
  play('disagreement', true);
  assert.equal(observed['dinatih:simsa'].disagreement, true);
  play('reconciliation', false);
  assert.equal(observed['dinatih:simsa'].disagreement, true);
  play('reconciliation', true);
  assert.equal(observed['dinatih:simsa'].disagreement, false);
  assert.deepEqual(observed['dinatih:simsa'].memories.map(memory => memory.kind), ['reconciliation', 'disagreement']);
});

it('privilégie une affinité durable et alterne après une rencontre récente', () => {
  const relations = createRelationships(() => {});
  const rank = () => relations.rank('simsa', ['dinatih', 'marissa-sim'], 'dinatih')[0];
  assert.equal(rank(), 'dinatih');
  relations.met(['simsa', 'dinatih'], { friendship: 5 });
  assert.equal(rank(), 'marissa-sim');
  relations.met(['simsa', 'dinatih'], { friendship: 10 });
  assert.equal(rank(), 'dinatih');
});


it('donne la priorité au plus ancien duo quand deux demandes ont un participant commun', () => {
  const { scenes } = fixture();
  const older = { id: 1, command: 'mealTogether', phase: 'waiting', partner: 'marissa-sim' };
  const newer = { id: 2, command: 'hug', phase: 'waiting', partner: 'simsa' };
  scenes.register('simsa', () => true, () => ({}), () => older);
  scenes.register('marissa-sim', () => true, () => ({}), () => newer);
  assert(scenes.hasPriority('simsa', older));
  assert.equal(scenes.hasPriority('marissa-sim', newer), false);
  assert(scenes.hasIncomingRequest('marissa-sim'));
  older.phase = 'cancelled';
  assert(scenes.hasPriority('marissa-sim', newer));
  assert.equal(scenes.hasIncomingRequest('marissa-sim'), false);
});


it('ne réserve plus le ménage à Dinatih : la restriction canDoCleaning est levée', () => {
  const { scenes } = fixture();
  assert.equal('canDoCleaning' in scenes, false);
  assert.equal('isDinatihSleepingAtNight' in scenes, false);
});

it('lance deux scènes comfortHug en parallèle pour deux paires disjointes', () => {
  const { scenes, seats } = fixture();
  const [a, b, c, d] = ids;
  const req1 = { id: 1, command: 'comfortHug', phase: 'running', partner: b };
  const req2 = { id: 2, command: 'comfortHug', phase: 'running', partner: d };
  const reqs = { [a]: req1, [c]: req2 };
  [a, b, c, d].forEach(id => scenes.register(id, () => true, () => ({}), () => reqs[id]));
  assert(scenes.invite(a, 'comfortHug', {}, req1));
  assert(scenes.invite(c, 'comfortHug', {}, req2));
  assert.equal(scenes.scenes.length, 2);
  assert.equal(seats.size, 4);
  assert.notEqual(scenes.sceneFor(a), scenes.sceneFor(c));
  assert.equal(scenes.sceneFor(b), scenes.sceneFor(a));
  assert.equal(scenes.sceneFor(d), scenes.sceneFor(c));
});
