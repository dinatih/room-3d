const { it } = require('node:test');
const assert = require('node:assert/strict');
const { load } = require('../support/load-ts.cjs');
const simInfo = require('../../src/features/scene/sims4/autonomy/simInfo.ts');
const commands = require('../../src/features/scene/sims4/interactions/commands.ts');
const household = require('../../src/features/scene/sims4/autonomy/household.ts');
const relationships = require('../../src/features/scene/sims4/autonomy/relationships.ts');
const motives = require('../../src/features/scene/sims4/autonomy/motives.ts');
const traits = require('../../src/features/scene/sims4/autonomy/traits.ts');
const life = load('src/features/scene/sims4/autonomy/life.ts', {
  '../interactions/registry': { FRIDGE_PICKUP_TIME: 0.5, interactionResource: () => '', interactionRoute: () => [], interactionTarget: () => ({}) },
  '../objects/definitionManager': { getObjectDefinition: () => undefined },
  '../postures/seating': { eatSeatRoute: () => [] },
  '../routing/obstacles': { furnitureObstacles: new Map() },
  '../../simulationTime': { simulationMinutes: () => 0 },
  './simInfo': simInfo,
  './household': household,
  './motives': motives,
  './traits': traits,
  '../../../sims4-comparison/sims4HouseholdAnimations': {
    isSims4EatAnimation: () => false,
    SIMS4_HOUSEHOLD: require('../../src/features/sims4-comparison/sims4HouseholdAnimations.ts').SIMS4_HOUSEHOLD,
  },
});
const { advanceMealHunger, MOTIVE_MAX } = life;
const { SIMS_COMMANDS, mealTogetherLabel, simsCommandLabel } = commands;
const { createHousehold } = household;
const { createRelationships } = relationships;

function loadScenes(spa = {}) {
  const seatSlots = [
    { id: 'sofa-garden-west', slot: 'seat-0', approach: [0, 0, 0] },
    { id: 'sofa-garden-west', slot: 'seat-1', approach: [50, 0, 0] },
    { id: 'sofa-garden-east', slot: 'seat-0', approach: [100, 0, 0] },
  ];
  return load('src/features/scene/sims4/interactions/multiActorScenes.ts', {
    three: require('three'),
    '../reservations/reservationHandler': {
      ReservationHandler: {
        claimSlot: () => true,
        releaseSlot: () => {},
        isSlotOccupied: () => false,
        canUseObject: () => true,
        canReserveObject: () => !spa.reserved,
        hasRoomCapacity: () => true,
        reserveObject: id => {
          spa.reserved = id;
          return () => { spa.reserved = undefined; };
        },
      },
    },
    '../postures/seating': {
      WEST_SOFA: 'sofa-garden-west',
      EAST_SOFA: 'sofa-garden-east',
      GARDEN_SOFAS: ['sofa-garden-west', 'sofa-garden-east'],
      MEAL_EAT_REPEATS: 4,
      bedSeatObjects: () => [],
      freeSimsSeats: () => seatSlots,
      isRestSeat: () => true,
      isShelteredSeat: () => true,
      neighbouringSimsSeats: () => false,
      isSeatSlot: (_id, slot) => slot?.startsWith('seat-'),
    },
    '../postures/salonSeat': { SIMS_SALON_SEAT: 'salon-seat', SALON_SEAT_DIAMETER: 40, SALON_SEAT_POSITION: [0, 0, 0] },
    '../../../sims4-comparison/sims4HouseholdAnimations': {
      SIMS4_HOUSEHOLD: { eat: ['eat'], tableTalk: ['talk'], tableListen: ['listen'], visitDrink: ['drink'] },
    },
    '../../../sims4-comparison/sims4Hug': { hugPartnerTransform: () => ({}) },
    '../../doorObstacles': { HUMAN_BODY_RADIUS: 25 },
    './spontaneousHugs': { createSpontaneousHugs: () => ({ register: () => () => {}, tick: () => {}, seatedFor: () => undefined, standingFrame: () => undefined }) },
    './care': { CARE_POSE: 'care', SIMS_EXERCISE_CLIP: { dance: 'dance' }, careDuration: () => 5, isCarePose: () => false, poseSimsCare: () => {} },
    './commands': commands,
    './kissNGrind': require('../../src/features/scene/sims4/interactions/kissNGrind.ts'),
    './spaMassage': { loadSpaMassages: async () => new Map([['aromatherapy', spa.plan]]) },
    './hairSalon': { HAIR_SALON_DEFAULT_STYLIST: 'marissa-sim', loadHairSalonPlans: async () => new Map() },
    '../../objectTransforms': { getObjectTransform: id => id === 'bed-west' ? { position: [0, 0, 0], rotationY: 0 } : undefined },
    '../../furniturePositions': { BED_FRAME_WIDTH: 83, BED_FRAME_LENGTH: 205 },
    '../../positionState': { positionState: {} },
    '../../items/utakerBedRig': { utakerFreeSide: side => side, utakerHasTopper: () => false, utakerMattressTop: () => 35 },
    '../autonomy/weatherShelter': { simsNeedsShelter: () => false },
    './social': { SIMS_DANCE_TEMPOS: { normal: 1 } },
    '../autonomy/life': life,
    '../autonomy/simInfo': simInfo,
    '../autonomy/relationships': relationships,
    '../autonomy/broadcasters': require('../../src/features/scene/sims4/autonomy/broadcasters.ts'),
    '../routing/jigs': require('../../src/features/scene/sims4/routing/jigs.ts'),
    '../../animations/combatScenarios': { getCombatPreset: () => undefined, generateCombatScenario: () => ({}), combatScenarioToMultiActorClips: () => [] },
    '../autonomy/autonomousInteractions': { autonomousAffordance: () => undefined, autonomousMultiActorClips: () => [] },
    '../routing/avoidance': { actorClearance: () => 40, isSimDestinationFree: () => true },
    '../routing/destinations': {
      getZoneDestination: () => ({ x: 0, z: 0 }),
      studioGardenBounds: () => ({ xMin: -10, xMax: 316, zMin: -800, zMax: -30 }),
      sampleBoundsPoints: () => [{ x: 100, z: -200 }],
    },
    '../routing/geometry': {
      CLEARANCE_ERROR: 5,
      distance: (a, b) => Math.hypot(a.x - b.x, a.z - b.z),
      insideObstacle: () => false,
      segmentFree: () => true,
    },
    '../routing/groundElevation': { getWalkableGroundY: () => 0 },
    '../routing/obstacles': {
      getSimProfile: () => ({}),
      frontObstacleApproach: (_id, inside, yaw) => ({ x: Math.sign(Math.sin(yaw)) * 70, z: inside.z }),
      furnitureClearance: () => 27,
    },
    '../routing/routingScope': { RoutingPending: class RoutingPending extends Error {} },
    '../routing/routeService': {
      getNavigationGraph: () => ({ obstacles: [], vertices: [], canReach: () => true }),
      isPostureTransitionFree: () => true,
    },
  });
}

it('supprime groupTable et adapte le libellé mealTogether au nombre de participants', () => {
  assert.equal('groupTable' in SIMS_COMMANDS, false);
  assert.equal(mealTogetherLabel(2), 'Repas à deux');
  assert.equal(mealTogetherLabel(3), 'Repas partagé');
  assert.equal(simsCommandLabel({ command: 'mealTogether', guests: ['dinatih', 'cha-sim'] }), 'Repas partagé');
  const { requestedGuests } = loadScenes();
  assert.deepEqual(requestedGuests('simsa', { id: 1, command: 'mealTogether', guests: ['dinatih', 'cha-sim', 'dinatih'], phase: 'waiting' }), ['dinatih', 'cha-sim']);
});

it('exécute le flux Call to Meal : plat collectif, prise de portion, départ individuel et pas d’annulation en cascade', () => {
  const { createSocialScenes, bindSimsMultiActor, multiActorMealProps } = loadScenes();
  const house = createHousehold(() => {});
  const relations = createRelationships(() => {}, () => 0);
  const servingSnapshots = [];
  const sharedMeals = [];
  const scenes = createSocialScenes(house, relations, state => servingSnapshots.push(state), () => false, diners => sharedMeals.push(diners));

  const request = { id: 1, command: 'mealTogether', guests: ['dinatih', 'cha-sim'], phase: 'waiting' };
  const actors = ['simsa', 'dinatih', 'cha-sim'];
  for (const id of actors) {
    scenes.register(id, () => true, () => ({ x: 0, z: 0 }), () => id === 'simsa' ? request : undefined, () => -40, () => true);
  }

  assert.equal(scenes.invite('simsa', 'mealTogether', [], request), true);
  assert.deepEqual(servingSnapshots.at(-1), { remaining: 2, total: 3, menu: undefined });

  const routes = new Map();
  const binders = new Map(actors.map(id => [id, bindSimsMultiActor(id, scenes, route => routes.set(id, route), () => false, () => {})]));
  for (const binder of binders.values()) assert.equal(binder.boundary(), true);

  // L'hôte part déjà avec son assiette ; les invités vont d'abord au comptoir les mains vides.
  assert.equal(routes.get('simsa').length, 1);
  assert.equal(routes.get('dinatih')[0].objectId, 'cuisine-group');
  assert.equal(routes.get('dinatih')[0].slotId, 'clean-counter');
  assert.deepEqual(multiActorMealProps(scenes.current, 'simsa'), { plate: 'hand', eaten: false, menu: undefined });
  assert.deepEqual(multiActorMealProps(scenes.current, 'dinatih'), {});

  // Dinatih passe le comptoir et prend sa portion -> le plat décrémente.
  binders.get('dinatih').frame('walk', false, routes.get('dinatih')[1]);
  assert.deepEqual(servingSnapshots.at(-1), { remaining: 1, total: 3, menu: undefined });
  assert.deepEqual(multiActorMealProps(scenes.current, 'dinatih'), { plate: 'hand', eaten: false, menu: undefined });

  // Simsa s'assoit seule et commence à manger sans attendre les autres.
  const simsaFrame = binders.get('simsa').frame('eat', true);
  assert.equal(simsaFrame.time, 0);
  scenes.tick(5);
  assert.equal(binders.get('simsa').frame('eat', true).time, 5);

  // Cha Sim abandonne sans prendre sa portion -> ne doit PAS annuler le repas des deux autres.
  scenes.leave(scenes.current, 'cha-sim');
  assert.equal(scenes.current.aborted, false);
  assert.equal(servingSnapshots.at(-1), undefined);

  // Simsa et Dinatih finissent leurs repas -> repas partagé crédité.
  binders.get('dinatih').frame('eat', true).played();
  binders.get('simsa').frame('eat', true).played();
  scenes.leave(scenes.current, 'dinatih');
  scenes.leave(scenes.current, 'simsa');
  assert.deepEqual(sharedMeals, [['simsa', 'dinatih']]);
});

it('fait remonter la faim progressivement jusqu’à MOTIVE_MAX', () => {
  const needs = { bladder: 0, hunger: -30, energy: 0, fun: 0, social: 0, hygiene: 0 };
  advanceMealHunger(needs, 0, 0.25);
  assert.equal(needs.hunger, 2.5);
  advanceMealHunger(needs, 0.25, 0.5);
  assert.equal(needs.hunger, 35);
  advanceMealHunger(needs, 0.5, 1);
  assert.equal(needs.hunger, MOTIVE_MAX);
});

it('synchronise le massage du Spa et réserve le lit jusqu’au départ des deux Sims', async () => {
  const marks = [
    { position: [0, 0, 0], pelvis: [55, 96, -44], yaw: 0 },
    { position: [62, 0, 0], pelvis: [62, 99, 4], yaw: -Math.PI / 2 },
  ];
  const attachment = { tag: 'bottlemassage' };
  const spa = { plan: { label: 'Aromathérapie', sourceHeight: 77, stages: [
    { customer: 'getIn', therapist: 'wait', duration: 4, marks, customerTransition: true },
    { customer: 'receiveOil', therapist: 'pourOil', duration: 6, marks, attachment },
    { customer: 'getOut', therapist: 'wait', duration: 5, marks, customerTransition: true },
  ] } };
  const { createSocialScenes, bindSimsMultiActor } = loadScenes(spa);
  const scenes = createSocialScenes(createHousehold(() => {}), createRelationships(() => {}, () => 0));
  const request = { id: 1, command: 'spaMassage', partner: 'simsa', phase: 'waiting', spaMassageStyle: 'aromatherapy' };
  const routes = new Map();
  const actors = ['dinatih', 'simsa'];
  let queued = false;
  for (const id of actors) scenes.register(id, () => true, () => ({ x: 100, z: 0 }), () => queued && id === 'dinatih' ? request : undefined, () => 0, () => true);
  await scenes.prepareSpaMassages();
  assert.equal(scenes.canInitiateSpaMassage('dinatih'), true);
  queued = true;
  assert.equal(scenes.invite('dinatih', 'spaMassage', [], request), true);
  assert.equal(spa.reserved, 'bed-west');
  const binders = actors.map(id => bindSimsMultiActor(id, scenes, route => routes.set(id, route), () => false, () => {}));
  for (const binder of binders) assert.equal(binder.boundary(), true);
  const pose = index => binders[index].frame(routes.get(actors[index]).at(-1).animation, true);
  assert.equal(pose(0).time, null);
  scenes.tick(1);
  assert.equal(pose(0).time, null);
  pose(1);
  scenes.tick(1);
  assert.equal(pose(0).local.animation, 'getIn');
  assert.equal(pose(0).spa.support.massage.customerTransition, true);
  scenes.tick(5);
  assert.equal(pose(0).local.animation, 'receiveOil');
  assert.equal(pose(1).local.animation, 'pourOil');
  assert.equal(pose(0).local.time, pose(1).local.time);
  assert.equal(pose(0).spa.attachment, undefined);
  assert.equal(pose(1).spa.attachment, attachment);
  scenes.tick(5);
  assert.equal(pose(0).local.animation, 'getOut');
  assert.equal(pose(1).spa.attachment, undefined);
  scenes.tick(5);
  assert.equal(pose(0).complete, true);
  binders[0].boundary();
  assert.equal(spa.reserved, 'bed-west');
  binders[1].boundary();
  assert.equal(spa.reserved, undefined);
});

it('porte l’assiette vide à l’évier, dépose à l’arrivée et lave si libre sans bloquer', () => {
  const { createSimsDishCleanup } = require('../../src/features/scene/sims4/interactions/dishCleanup.ts');
  let deposits = 0;
  const routes = [];
  const cleanup = createSimsDishCleanup(() => { deposits++; });

  assert.equal(cleanup.active, false);
  cleanup.queuePlate();
  assert.equal(cleanup.active, true);

  // Départ vers l'évier avec l'assiette vide en main
  assert.equal(cleanup.boundary(true, () => [], steps => routes.push(steps), true, () => true), true);
  assert.deepEqual(routes.at(-1), [{ type: 'MOVE_TO', objectId: 'cuisine-group', slotId: 'wash-dishes' }]);
  assert.equal(cleanup.carriesPlate(), true);
  assert.equal(deposits, 0);

  // Arrivée à l'évier libre -> dépôt + lavage immédiat si autorisé
  const washSteps = [{ type: 'USE_OBJECT', objectId: 'cuisine-group', slotId: 'wash-dishes' }];
  assert.equal(cleanup.boundary(true, () => washSteps, steps => routes.push(steps), true, () => true), true);
  assert.equal(deposits, 1);
  assert.equal(cleanup.carriesPlate(), false);
  assert.equal(cleanup.stage, 'washing');
  assert.equal(cleanup.boundary(true, () => [], steps => routes.push(steps), true, () => true), false);
  assert.equal(cleanup.active, false);

  // Arrivée d'un Sim non responsable -> dépôt seul sans lancer le lavage
  let depositedBeforeCheck = false;
  cleanup.queuePlate();
  cleanup.boundary(true, () => [], steps => routes.push(steps), true, () => false);
  assert.equal(cleanup.boundary(true, () => washSteps, steps => routes.push(steps), true, () => {
    depositedBeforeCheck = deposits === 2;
    return false;
  }), false);
  assert.equal(depositedBeforeCheck, true);
  assert.equal(deposits, 2);
  assert.equal(cleanup.active, false);

  // Arrivée à l'évier occupé -> dépôt sans blocage
  cleanup.queuePlate();
  cleanup.boundary(true, () => [], steps => routes.push(steps), true, () => true);
  assert.equal(cleanup.boundary(true, () => [], steps => routes.push(steps), true, () => true), false);
  assert.equal(deposits, 3);
  assert.equal(cleanup.active, false);

  // Interruption pendant le trajet -> dépôt unique garanti
  cleanup.queuePlate();
  cleanup.boundary(true, () => [], steps => routes.push(steps), true, () => true);
  cleanup.reset();
  assert.equal(deposits, 4);
  assert.equal(cleanup.active, false);
});
