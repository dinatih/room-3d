const { it } = require('node:test');
const assert = require('node:assert/strict');
const { load } = require('../support/load-ts.cjs');
const profiles = require('../../src/features/scene/sims4/autonomy/simInfo.ts');
const { createHousehold } = require('../../src/features/scene/sims4/autonomy/household.ts');
const { relationship, createRelationships } = require('../../src/features/scene/sims4/autonomy/relationships.ts');
const { APERITIF_SEQUENCE, studioSequenceFrame, studioSequenceDuration } = require('../../src/features/scene/sims4/postures/asm.ts');
const { SIMS4_HOUSEHOLD } = require('../../src/features/sims4-comparison/sims4HouseholdAnimations.ts');
const { CARE_POSE, careDuration, completeSimsScene, SIMS_EXERCISE_CLIP } = require('../../src/features/scene/sims4/interactions/care.ts');
const { createBuffManager } = require('../../src/features/scene/sims4/autonomy/buffs.ts');

const ids = ['simsa', 'dinatih', 'marissa-sim', 'rosanna-sim'];
it('lit les rôles et les trois phases d’un apéro sur une horloge commune', () => {
  const { transition, loop } = APERITIF_SEQUENCE;
  assert.equal(studioSequenceFrame(APERITIF_SEQUENCE, 0, 'host').animation, SIMS4_HOUSEHOLD.tableTalk[0]);
  assert.equal(studioSequenceFrame(APERITIF_SEQUENCE, 0, 'guest').animation, SIMS4_HOUSEHOLD.tableListen[0]);
  assert.deepEqual(studioSequenceFrame(APERITIF_SEQUENCE, transition.seconds, 'guest'), {
    state: 'loop', animation: SIMS4_HOUSEHOLD.visitDrink[0], time: 0, loop: true,
  });
  assert.equal(studioSequenceFrame(APERITIF_SEQUENCE, transition.seconds + loop.seconds, 'guest').loop, false);
  assert.equal(studioSequenceDuration(APERITIF_SEQUENCE), transition.seconds + loop.seconds + APERITIF_SEQUENCE.exit.seconds);
});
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
  return { scenes: createSocialScenes(tableReserved, house, relationships, undefined, mealService, seekShelter, undefined, onSocial), bindSimsMultiActor, multiActorMealProps, seats, house };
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

it('garde le tabouret pendant la retouche et clôt la coiffure après le choix', () => {
  let social;
  const { scenes, bindSimsMultiActor, seats } = fixture(undefined, undefined, undefined, value => { social = value; });
  const [guest, host] = ids;
  const command = 'hairStyling';
  const request = { id: 1, command, phase: 'running', partner: guest, hair: { style: 'braid', path: '/braid' } };
  for (const id of [host, guest]) scenes.register(id, () => true, () => ({}), () => id === host ? request : undefined);
  assert(scenes.invite(host, command, {}, request));
  const actors = [host, guest].map(id => bindSimsMultiActor(id, scenes, () => {}, () => false, () => {}));
  const frames = actors.map(actor => { assert(actor.boundary()); return actor.frame(CARE_POSE, true); });
  assert(frames[0].seated && !frames[1].seated);
  scenes.tick(1);
  scenes.tick(careDuration(command));
  assert(social.reviewing);
  assert(!frames[0].complete);
  assert(scenes.decide({ type: 'hair', action: 'retouch', hair: { style: 'bun', path: '/bun' } }));
  assert(!social.reviewing);
  assert.equal(seats.size, 1);
  scenes.tick(careDuration(command));
  assert.equal(social.hair.style, 'bun');
  assert(scenes.decide({ type: 'hair', action: 'keep' }));
  assert(frames.every(frame => frame.complete));
  actors.forEach(actor => actor.boundary());
  assert.equal(seats.size, 0);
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

it('réserve deux assises voisines et applique le réconfort seulement à la fin du geste', () => {
  const { scenes, bindSimsMultiActor, seats } = fixture(undefined, undefined, () => true);
  const [host, guest] = ids;
  const request = { id: 1, command: 'comfortHug', phase: 'running', partner: guest };
  const moods = createBuffManager(() => 0, () => {});
  moods.set(host, 'upset');
  for (const id of [host, guest]) scenes.register(id, () => true, () => ({}), () => id === host ? request : undefined);
  assert(scenes.invite(host, request.command, {}, request));
  const actors = [host, guest].map(id => bindSimsMultiActor(id, scenes, () => {}, () => false, (scene, success) => {
    if (success) completeSimsScene(id === host, scene.kind, id, { company: 0.4 }, moods);
  }));
  actors.forEach(actor => assert(actor.boundary()));
  const [[firstObj, firstSlot], [secondObj, secondSlot]] = [...seats.keys()].map(key => key.split(':'));
  assert.equal(firstObj, secondObj);
  assert.equal(Math.abs(Number(firstSlot.slice(5)) - Number(secondSlot.slice(5))), 1);
  const frames = () => actors.map(actor => actor.frame(CARE_POSE, true));
  assert(frames().every(frame => frame.seated && !frame.pose));
  const seatedClips = {
    standing: [],
    seated: [{
      duration: 8.8,
      partnerOnLeft: true,
      spacingCm: 75,
      segments: [
        { clips: ['a2a_seated_intimate_snuggle_start_x', 'a2a_seated_intimate_snuggle_start_y'], duration: 2.5 },
        { clips: ['a2a_seated_intimate_snuggle_look_x', 'a2a_seated_intimate_snuggle_look_y'], duration: 3.1 },
        { clips: ['a2a_seated_intimate_snuggle_stop_x', 'a2a_seated_intimate_snuggle_stop_y'], duration: 3.2 },
      ],
    }],
  };
  scenes.tick(0, false, false, seatedClips);
  assert.equal(scenes.current.seatedHug.duration, 8.8);
  scenes.tick(1, false, false, seatedClips);
  frames().forEach(frame => frame.played());
  assert(!frames()[0].complete);
  assert.equal(moods.has(host, 'upset'), true);
  scenes.tick(8, false, false, seatedClips);
  frames();
  assert(frames()[0].complete);
  actors.forEach(actor => actor.boundary());
  actors.forEach(actor => actor.boundary());
  assert.equal(moods.has(host, 'comforted'), true);
  assert.equal(moods.emotion(host).emotion, 'happy');
  assert.equal(moods.snapshot()[guest], undefined);
  assert.equal(seats.size, 0);
});

it('suspend le câlin collectif pendant l’approche du troisième Sim et partage le souvenir', () => {
  let relations;
  const { scenes, bindSimsMultiActor } = fixture(undefined, value => { relations = value; });
  const [host, guest, joiner, fourth] = ids;
  const request = { id: 1, command: 'groupHug', phase: 'running', partner: guest };
  for (const id of ids) scenes.register(id, () => true, () => ({ x: 0, z: 0 }), () => id === host ? request : undefined);
  assert(scenes.invite(host, request.command, {}, request));
  const actors = [host, guest, joiner].map(id => bindSimsMultiActor(id, scenes, () => {}, () => false, () => {}));
  const frames = () => actors.map(actor => actor.frame(CARE_POSE, true));
  actors.slice(0, 2).forEach(actor => assert(actor.boundary()));
  frames();
  scenes.tick(1);
  scenes.tick(1);
  assert(scenes.requestJoin(joiner));
  assert(!scenes.requestJoin(fourth));
  assert(actors[2].boundary());
  scenes.tick(careDuration(request.command));
  assert.equal(scenes.current.time, 1);
  frames();
  assert.equal(scenes.current.time, 0);
  scenes.tick(careDuration(request.command));
  frames();
  assert(frames().every(frame => frame.complete));
  actors.forEach(actor => actor.boundary());
  assert.equal(scenes.current, undefined);
  assert.equal(Object.keys(relations).length, 3);
  assert(Object.values(relations).every(relation => relation.memories[0].kind === 'groupHug'));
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

it('déplace une discussion du jardin aux assises intérieures quand il pleut', () => {
  let rain = false;
  const { scenes, bindSimsMultiActor, seats } = fixture(undefined, undefined, () => rain, undefined, () => false);
  const members = ids.slice(0, 3);
  const request = { id: 1, command: 'groupTable', guests: members.slice(1), phase: 'waiting' };
  const routes = new Map(), settled = [];
  members.forEach(id => scenes.register(id, () => true, () => ({}), () => id === 'simsa' ? request : undefined));
  assert(scenes.invite('simsa', 'groupTable', {}, request));
  const scene = scenes.current;
  const actors = members.map(id => bindSimsMultiActor(id, scenes, route => routes.set(id, route), () => false, (_, success) => settled.push(success)));
  const frame = index => actors[index].frame(index === 0 ? 'tableTalk' : 'tableListen', true);
  actors.forEach(actor => assert(actor.boundary()));
  actors.forEach((_, index) => frame(index));
  scenes.tick(1);
  scenes.tick(4);
  rain = true;
  scenes.tick(1);
  assert.equal(scene.group.venue, 'beds');
  assert(frame(0).complete);
  assert.equal(seats.size, 6);
  actors.forEach(actor => assert(actor.boundary()));
  assert.equal(scenes.current, scene);
  assert.equal(settled.length, 0);
  assert([...routes.values()].every(([step]) => step.objectId.startsWith('bed')));
  assert.equal(seats.size, 3);
  frame(0);
  scenes.tick(1);
  assert.equal(scene.time, null);
  frame(1); frame(2);
  scenes.tick(1);
  assert.equal(scene.time, 0);
  assert(!frame(0).complete);
  scenes.tick(28);
  actors.forEach(actor => actor.boundary());
  assert.equal(seats.size, 0);
});

it('attend que la table soit libérée par un convive en route', () => {
  let reserved = true;
  const { scenes } = fixture(() => reserved);
  scenes.register('simsa', () => true, () => ({}), () => undefined);
  scenes.register('dinatih', () => true, () => ({}), () => undefined);
  assert.equal(scenes.invite('simsa', 'table', {}), false);
  reserved = false;
  assert.equal(scenes.invite('simsa', 'table', {}), true);
});

it('réserve quatre places, attend le dernier invité et crédite les six relations', () => {
  let observed;
  const { scenes, bindSimsMultiActor, seats } = fixture(undefined, state => { observed = state; });
  const request = { id: 1, command: 'groupTable', phase: 'waiting', guests: ids.slice(1) };
  for (const id of ids) scenes.register(id, () => true, () => ({}), () => id === 'simsa' ? request : undefined);
  assert(scenes.invite('simsa', 'groupTable', {}, request));
  assert.equal(seats.size, 4);
  const actors = ids.map(id => bindSimsMultiActor(id, scenes, () => {}, () => false, () => {}));
  actors.forEach(actor => assert(actor.boundary()));
  const frames = actors.slice(0, 3).map((actor, index) => actor.frame(index === 0 ? 'tableTalk' : 'tableListen', true));
  scenes.tick(1);
  assert.equal(scenes.current.time, null);
  frames.push(actors[3].frame('tableListen', true));
  scenes.tick(1);
  assert.equal(scenes.current.time, 0);
  frames.forEach(frame => frame.played());
  scenes.tick(28);
  actors.forEach(actor => actor.boundary());
  assert.equal(seats.size, 0);
  assert.equal(Object.keys(observed).length, 6);
});

it('garde une discussion active pendant un départ, une arrivée et un retour', () => {
  const { scenes, bindSimsMultiActor, seats } = fixture();
  const request = { id: 1, command: 'groupTable', guests: ids.slice(1, 3), phase: 'waiting' };
  ids.forEach(id => scenes.register(id, () => true, () => ({}), () => id === 'simsa' ? request : undefined));
  assert(scenes.invite('simsa', 'groupTable', {}, request));
  const actors = ids.map(id => bindSimsMultiActor(id, scenes, () => {}, () => false, () => {}));
  const frame = index => actors[index].frame(index === 0 ? 'tableTalk' : 'tableListen', true);
  actors.slice(0, 3).forEach(actor => assert(actor.boundary()));
  [0, 1, 2].forEach(frame);
  scenes.tick(0);
  scenes.tick(8);
  assert(scenes.requestJoin(ids[3]));
  assert(actors[3].boundary());
  assert.equal(frame(0).time, 8);
  assert.equal(frame(0).conversationTurn, 1);
  assert.equal(frame(0).clipTime(10), 3);
  assert.equal(frame(3).time, 8);
  assert.equal(seats.size, 4);
  assert(scenes.requestBreak(ids[2]));
  assert(frame(2).complete);
  assert(!frame(0).complete);
  assert(!actors[2].boundary());
  scenes.tick(24);
  assert(!frame(0).complete);
  scenes.returnFromBreak(ids[2]);
  assert(actors[2].boundary());
  assert.equal(frame(2).time, 32);
  scenes.requestLeave(ids[1]);
  assert(frame(1).complete);
  assert(!actors[1].boundary());
  assert.equal(seats.size, 3);
  scenes.tick(1);
  assert(!frame(0).complete);
  scenes.tick(19);
  assert(frame(0).complete);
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

it('accueille le visiteur, passe la tasse de la table à sa main puis l’emporte à l’évier avant de se quitter', () => {
  const { scenes, bindSimsMultiActor, multiActorMealProps, seats } = fixture();
  const [host, guest] = ids;
  const request = { id: 1, command: 'visit', partner: guest, phase: 'waiting' };
  const routes = new Map(), finished = [];
  for (const id of [host, guest]) scenes.register(id, () => true, () => ({}), () => id === host ? request : undefined);
  const makeActor = id => bindSimsMultiActor(id, scenes, route => routes.set(id, route), () => false, (_, success) => finished.push(success));
  const presenter = makeActor(host), visitor = makeActor(guest);
  assert(scenes.invite(host, 'visit', {}, request));
  const scene = scenes.current;
  presenter.boundary(); visitor.boundary();
  assert.equal(routes.get(host)[0].targetZoneId, 'entrance-host');
  assert.equal(routes.get(guest)[0].targetZoneId, 'entrance-outside');
  presenter.boundary();
  scenes.tick(1);
  assert.equal(scene.visit.stage, 'welcome');
  visitor.boundary();
  scenes.tick(1);
  presenter.boundary(); visitor.boundary();
  assert.equal(routes.get(guest)[0].targetZoneId, 'entrance-inside');
  assert.equal(multiActorMealProps(scene, host, '').cup, 'hand');
  presenter.frame('tableTalk', true); visitor.frame('tableListen', true);
  scenes.tick(1);
  assert.equal(multiActorMealProps(scene, host, '').cup, 'table');
  presenter.frame('tableTalk', true).played();
  const talking = visitor.frame('tableListen', true);
  talking.played();
  assert(!talking.complete);
  scenes.tick(1);
  assert.equal(visitor.frame('tableListen', true).animation, 'sip');
  assert.equal(multiActorMealProps(scene, guest, '').cup, 'hand');
  presenter.frame('tableTalk', true).played(); visitor.frame('tableListen', true).played();
  assert.equal(multiActorMealProps(scene, host, '').cup, 'table');
  presenter.boundary(); visitor.boundary();
  scenes.tick(1);
  presenter.boundary(); visitor.boundary();
  const [sink, door] = routes.get(host);
  assert.equal(sink.slotId, 'wash-dishes');
  assert.equal(multiActorMealProps(scene, host, '', sink).cup, 'hand');
  assert.equal(multiActorMealProps(scene, host, '', door).cup, 'sink');
  assert.equal(seats.size, 0);
  presenter.boundary(); visitor.boundary(); presenter.boundary();
  assert.deepEqual(finished, [true, true]);
});

it('restitue les portions si l’accueil échoue puis les décompte quand la visite va au bout', () => {
  const { scenes, house, seats, bindSimsMultiActor } = fixture();
  const [host, guest] = ids;
  const request = { id: 1, command: 'visit', partner: guest, phase: 'waiting' };
  for (const id of [host, guest]) scenes.register(id, () => true, () => ({}), () => id === host ? request : undefined, () => -20);
  house.cooked(2);
  assert(scenes.invite(host, 'visit', {}, request));
  assert(scenes.current.visit.meal);
  assert.equal(house.portions, 0);
  const [first, second] = [host, guest].map(id => bindSimsMultiActor(id, scenes, () => {}, () => false, () => {}));
  first.boundary(); second.boundary();
  first.boundary(false); second.boundary();
  assert.equal(house.portions, 2);
  assert.equal(seats.size, 0);
  first.boundary();
  assert(scenes.invite(host, 'visit', {}, request));
  first.boundary(); second.boundary();
  first.boundary(); second.boundary();
  scenes.tick(1);
  first.boundary(); second.boundary();
  first.frame('eat', true); second.frame('eat', true);
  scenes.tick(1);
  first.frame('eat', true).played(); second.frame('eat', true).played();
  first.boundary(); second.boundary();
  scenes.tick(1);
  first.boundary(); second.boundary();
  first.boundary(); second.boundary();
  assert.equal(house.portions, 0);
  assert.equal(house.snapshot().dishes, 2);
  assert.equal(scenes.current, undefined);
});

it('fait discuter les convives assis avant de commencer le repas ensemble', () => {
  const { scenes, house, bindSimsMultiActor, multiActorMealProps } = fixture();
  const [host, guest, late] = ['simsa', 'dinatih', 'marissa-sim'];
  const diners = [host, guest, late];
  const ate = [];
  for (const id of diners) scenes.register(id, () => true, () => ({}), () => undefined);
  const actors = diners.map(id => bindSimsMultiActor(id, scenes, () => {}, () => false, () => {}, () => ate.push(id)));
  assert(scenes.invite(host, 'mealTogether', {}, undefined, [guest, late]));
  actors.forEach(actor => assert(actor.boundary()));
  const frame = index => actors[index].frame('eat', true);

  const alone = frame(0);
  assert(alone.waitingForDiners && alone.waitingAtSeat && alone.seated);
  assert.equal(alone.time, null);
  const listener = frame(1);
  assert.equal(listener.animation, 'tableListen');
  assert.equal(listener.waitingAtSeat, false);
  assert.equal(listener.conversationTurn, 0);
  assert.equal(frame(0).animation, 'tableTalk');
  scenes.tick(5);
  assert.equal(frame(0).animation, 'tableListen');
  assert.equal(frame(1).animation, 'tableTalk');
  assert.equal(frame(1).conversationTurn, 1);
  assert.equal(multiActorMealProps(scenes.current, guest, 'tableTalk').plate, 'hand');
  listener.played();
  assert.deepEqual(ate, []);
  assert.equal(scenes.current.time, null);
  assert.equal(house.snapshot().dishes, 0);

  frame(2);
  scenes.tick(0);
  assert.equal(frame(0).waitingForDiners, false);
  assert.equal(frame(0).animation, undefined);
  const biteSeconds = 3;
  scenes.tick(biteSeconds - 0.5);
  assert.equal(frame(0).clipTime(biteSeconds), biteSeconds - 0.5);
  assert.equal(frame(2).complete, false);

  scenes.tick(3 * biteSeconds + 0.5);
  for (const index of [0, 1, 2]) {
    assert.equal(frame(index).clipTime(biteSeconds), biteSeconds);
    frame(index).played();
  }
  assert(frame(0).complete);
  assert.deepEqual(ate, diners);
  actors.forEach(actor => actor.boundary());
  assert.equal(house.snapshot().dishes, diners.length);
});

it('répartit trois participants entre les deux lits et forme une paire face à face', () => {
  const { scenes, seats } = fixture();
  const request = { id: 1, command: 'groupTable', phase: 'waiting', guests: ['dinatih', 'rosanna-sim'], venue: 'beds' };
  ids.forEach(id => scenes.register(id, () => true, () => ({}), () => id === 'simsa' ? request : undefined));
  assert(scenes.invite('simsa', 'groupTable', {}, request));
  assert.deepEqual([...scenes.current.places.keys()], ['simsa', ...request.guests]);
  assert.equal(seats.size, 3);
  assert.deepEqual([...seats.keys()], ['bed-west:seat-0', 'bed-east:seat-0', 'bed-west:seat-1']);
});

it('répartit quatre Sims sur les deux canapés du jardin', () => {
  const { scenes, seats } = fixture();
  const request = { id: 1, command: 'groupTable', phase: 'waiting', venue: 'sofas', guests: ids.slice(1) };
  ids.forEach(id => scenes.register(id, () => true, () => ({}), () => id === 'simsa' ? request : undefined));
  assert(scenes.invite('simsa', 'groupTable', {}, request));
  assert.equal(seats.size, 4);
  assert.deepEqual(new Set([...seats.keys()].map(slot => slot.split(':')[0])), new Set(['sofa-garden-west', 'sofa-garden-east']));
});

it('garde une conversation abritée sur ses deux canapés quand le temps change', () => {
  let weather = 'clear';
  const { scenes, bindSimsMultiActor, seats } = fixture(undefined, undefined, () => weather !== 'clear');
  const [host, ...guests] = ['simsa', 'dinatih', 'marissa-sim', 'rosanna-sim'];
  const request = { id: 1, command: 'groupTable', phase: 'running', venue: 'sofas', guests };
  [host, ...guests].forEach(id => scenes.register(id, () => true, () => ({}), () => id === host ? request : undefined));
  assert(scenes.invite(host, request.command, {}, request));
  const actors = [host, ...guests].map(id => bindSimsMultiActor(id, scenes, () => {}, () => false, () => {}));
  actors.forEach((actor, index) => {
    assert(actor.boundary());
    actor.frame(index === 0 ? 'tableTalk' : 'tableListen', true);
  });
  const original = [...seats.entries()];
  for (const change of ['rain', 'snow']) {
    weather = change;
    scenes.tick(1);
    assert.equal(scenes.current.group.venue, 'sofas');
    assert.deepEqual([...seats.entries()], original);
    assert([...scenes.current.places.values()].every(place => !place.replacement));
  }
});

for (const weather of ['rain', 'snow']) it(`replie une conversation exposée par temps de ${weather}`, () => {
  let currentWeather = 'clear';
  for (const destination of ['sofas', 'beds']) {
    const [host, guest] = ['simsa', 'dinatih'];
    const { scenes, bindSimsMultiActor, seats } = fixture(undefined, undefined,
      () => currentWeather !== 'clear', undefined, () => destination === 'sofas');
    const request = { id: 1, command: 'table', phase: 'running', table: 'sims-table-west', partner: guest };
    [host, guest].forEach(id => scenes.register(id, () => true, () => ({}), () => id === host ? request : undefined));
    currentWeather = 'clear';
    assert(scenes.invite(host, 'table', {}, request));
    const routes = new Map();
    const actors = [host, guest].map(id => bindSimsMultiActor(id, scenes, route => routes.set(id, route), () => false, () => {}));
    const frame = index => actors[index].frame(index === 0 ? 'tableTalk' : 'tableListen', true);
    actors.forEach((actor, index) => { assert(actor.boundary()); frame(index); });
    assert.equal(scenes.current.venue, 'tables');
    currentWeather = weather;
    scenes.tick(1);
    assert.equal(scenes.current.venue, destination);
    actors.forEach((actor, index) => { assert(frame(index).complete); assert(actor.boundary()); frame(index); });
    assert.equal(seats.size, 2);
    assert([...routes.values()].every(([step]) => step.objectId.startsWith(destination === 'beds' ? 'bed-' : 'sofa-')));
    scenes.tick(1);
    assert.equal(scenes.current.time, 0);
    assert(actors.every((_, index) => !frame(index).complete));
  }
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

it('assigne deux places et attend les deux acteurs pour les six paires dans les deux sens', () => {
  for (const host of ids) for (const partner of ids.filter(id => id !== host)) {
    const { scenes, bindSimsMultiActor, seats } = fixture();
    const request = { id: 1, command: 'table', phase: 'waiting', partner };
    scenes.register(host, () => true, () => ({}), () => request);
    scenes.register(partner, () => true, () => ({}), () => undefined);
    const entered = new Map();
    const outcome = new Map();
    const participant = id => bindSimsMultiActor(id, scenes, route => entered.set(id, route[0]), () => false, (_, success) => outcome.set(id, success));
    const initiator = participant(host), guest = participant(partner);
    assert(scenes.invite(host, 'table', {}, request));
    assert(initiator.boundary());
    assert(guest.boundary());
    assert.equal(entered.get(host).animation, 'tableTalk');
    assert.equal(entered.get(partner).animation, 'tableListen');
    assert.notEqual(entered.get(host).slotId, entered.get(partner).slotId);
    assert.equal(initiator.frame('tableTalk', true).time, null);
    scenes.tick(1);
    assert.equal(initiator.frame('tableTalk', true).time, null);
    assert.equal(guest.frame('tableListen', true).time, null);
    scenes.tick(1);
    assert.equal(initiator.frame('tableTalk', true).time, 0);
    scenes.tick(1);
    const actorFrame = initiator.frame('tableTalk', true), guestFrame = guest.frame('tableListen', true);
    assert.equal(actorFrame.time, guestFrame.time);
    actorFrame.played();
    assert.equal(actorFrame.complete, false);
    guestFrame.played();
    assert(actorFrame.complete);
    assert(initiator.boundary());
    assert.equal(guest.boundary(), false);
    assert.equal(initiator.boundary(), false);
    assert.equal(seats.size, 0);
    assert.deepEqual([...outcome.values()], [true, true]);
  }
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

it('interrompt une conversation à la table choisie et reprend au même moment', () => {
  const { scenes, bindSimsMultiActor, seats } = fixture();
  const [host, guest] = ids;
  const request = { id: 1, command: 'table', partner: guest, table: 'sims-table-west', phase: 'waiting' };
  const routes = new Map();
  for (const id of [host, guest]) scenes.register(id, () => true, () => ({}), () => id === host ? request : undefined);
  const a = bindSimsMultiActor(host, scenes, route => routes.set(host, route), () => false, () => {});
  const b = bindSimsMultiActor(guest, scenes, route => routes.set(guest, route), () => false, () => {});
  assert(scenes.invite(host, 'table', {}, request));
  a.boundary(); b.boundary();
  assert([...routes.values()].every(([step]) => step.objectId === 'sims-table-west'));
  a.frame('tableTalk', true); b.frame('tableListen', true);
  scenes.tick(1);
  scenes.tick(1);
  const time = scenes.current.time;
  assert(scenes.requestBreak(host));
  assert(a.frame('tableTalk', true).complete);
  assert(!b.frame('tableListen', true).complete);
  assert.equal(a.boundary(), false);
  assert(scenes.isOnBreak(host));
  assert.equal(seats.size, 1);
  scenes.tick(10);
  assert.equal(scenes.current.time, time);
  scenes.returnFromBreak(host);
  assert(a.boundary());
  assert.equal(seats.size, 2);
  assert.equal(a.frame('tableTalk', true).time, time);
  scenes.tick(1);
  assert.equal(scenes.current.time, time + 1);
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
