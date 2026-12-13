const { it } = require('node:test');
const assert = require('node:assert/strict');
const THREE = require('three');
const { load } = require('../support/load-ts.cjs');

const geometry = require('../../src/features/scene/ai/navigation/geometry.ts');
const comfort = require('../../src/features/scene/ai/navigation/comfort.ts');
const obstacles = load('src/features/scene/ai/navigation/obstacles.ts', {
  './geometry': geometry,
});
const { SMART_OBJECTS, getSmartObject, smartObjectSlotLocalTransform } = load('src/features/scene/ai/smartObjectRegistry.ts', {
  '../simsDining': { CHAIR_SEAT_HEIGHT: 45, SIMS_TABLE_IDS: [], SIMS_TABLES: {}, TABLE_SEATS: [] },
  './occupancyManager': { OccupancyManager: {} },
  '../objectTransforms': { getObjectTransform: () => ({ position: [0, 0, 0], rotationY: 0 }) },
  '../animations/duoAnimations': { DUO_ANIMATIONS: [], getAllDuoAnimationIds: () => [] },
  '../doorObstacles': { DOOR_CONFIGS: { shower: { pivot: { x: 0, z: 0 }, closedDir: { x: 1, z: 0 }, length: 70, margin: 5 } }, HUMAN_BODY_RADIUS: 24 },
  '../wallData': { BATH_WEST_WALL: 0, KITCHEN_WEST_WALL: 0, ROOM_D: 600, ROOM_W: 300, pNorth: () => 500 },
  '../items/toiletAnimation': { TOILET_HINGE_DURATION: 0.5 },
  '../items/Toilet': { TOILET_BOWL_CENTER: [50, 0, 518], TOILET_D: 60 },
  '../items/NinjaSP101': { NINJA_DOOR_DURATION: 0.5 },
  '../items/Freezer': { FREEZER_DOOR_DURATION: 0.5 },
  '../items/Fridge': { FRIDGE_DOOR_DURATION: 0.5, FRIDGE_CRISPER_DURATION: 0.5 },
  '../items/kallaxNeDrona': { DRONA_CATCHALL_POSITION: [0, 0, 0] },
  '../items/kallaxSeDrona': { DRONA_SE_ITEMS: [], KALLAX_SE_DRONA_POSITIONS: {} },
  '../items/dronaStorage': { DRONA_SPECIAL_ITEMS: [] },
  '../positionState': { positionState: {} },
  '../furniturePositions': { DOUBLE_BED_POSITIONS: {}, SINGLE_BED_POSITIONS: { west: { x: 0, z: 168 }, east: { x: 243, z: 168 } }, BED_FRAME_WIDTH: 83, BED_FRAME_LENGTH: 200, SOFA_EAST_TRANSFORM: { x: 270, z: -110, ry: -Math.PI / 2 }, SOFA_WEST_TRANSFORM: { x: 100, z: -80, ry: Math.PI / 2 }, GARDEN_SOFA_SEAT_Y: 40 },
  '../character/simsFurnitureContacts': { SOFA_CUSHION_TOP: 48.4 },
  '../items/bathroomStorage': { BATHROOM_STORAGE_ITEMS: [], BATHROOM_BOX_APPROACH: [0, 0, 0] },
  '../items/kallaxCuisineDrona': { KITCHEN_DRONA_ITEMS: [], KALLAX_CUISINE_DRONA_POSITIONS: {} },
  '../bathtubData': { BATHTUB: { position: [0, 0, 0], rotation: [0, 0, 0], length: 150, waterHeight: 38, wallThickness: 4 } },
  '../tvData': { TV_POSITION: [0, 0, 0] },
  '../environmentData': { EXTERIOR_GROUND: {} },
  '../character/simsSalonSeat': { SALON_SEAT_POSITION: [0, 0, 0], SIMS_SALON_SEAT: 'sims-salon-seat' },
});

const sim = load('src/features/inventory/smartObjectPreviewSim.ts', {
  '@features/scene/ai/smartObjectRegistry': { getSmartObject, smartObjectSlotLocalTransform },
  '@features/scene/ai/navigation/comfort': comfort,
  '@features/scene/ai/navigation/geometry': geometry,
  '@features/scene/ai/navigation/obstacles': obstacles,
  '@features/scene/furniturePositions': { BED_FRAME_WIDTH: 83 },
});

it('résout les slots du canapé Est en repère aperçu et place un départ libre contournant le meuble', () => {
  const sofa = sim.getPreviewSmartObject('armrest-sofa');
  assert.equal(sofa?.id, SMART_OBJECTS['sofa-garden-east'].id);

  const box = new THREE.Box3(
    new THREE.Vector3(-78.5, 0, -35),
    new THREE.Vector3(78.5, 89, 35),
  );

  let seed = 0.1;
  const rng = () => {
    seed = (seed + 0.37) % 1;
    return seed;
  };

  for (const slot of sofa.slots) {
    const plan = sim.buildPreviewSimPlan(sofa, slot.slotId, box, rng);
    assert.ok(plan.slot.approach.z > 35, `L’approche de ${slot.slotId} doit être devant le canapé (+Z)`);
    assert.equal(plan.inflatedPolys.some(p => geometry.pointInRing(plan.spawn, p)), false, 'Le point de départ doit être hors de l’obstacle');
    assert.ok(plan.path.length >= 2);
    const obstacles = plan.inflatedPolys.map(p => [p]);
    for (let i = 0; i < plan.path.length - 1; i++) {
      assert.equal(
        geometry.segmentFree(plan.path[i], plan.path[i + 1], obstacles, true),
        true,
        `Segment ${i} doit contourner le canapé sans traverser l’obstacle`,
      );
    }
  }

  // Vérifie explicitement un départ derrière le canapé (-Z) vers l'approche devant (+Z)
  const polys = sim.buildPreviewObstaclePolygons(sofa.id, box);
  const inflated = polys.map(p => geometry.inflate(p, sim.PREVIEW_SOFA_CLEARANCE_RADIUS));
  const detour = sim.planLocalPathAroundObstacle({ x: 0, z: -120 }, { x: 0, z: 63 }, inflated);
  assert.ok(detour.length >= 3, 'Un contournement doit passer par au moins un sommet latéral');
  for (let i = 0; i < detour.length - 1; i++) {
    assert.equal(geometry.segmentFree(detour[i], detour[i + 1], inflated.map(p => [p]), true), true);
  }
});

it('prend en charge le canapé Ouest, la chaise de bureau, la baignoire et les lits Utåker', () => {
  const cases = [
    { itemId: 'armless-sofa', expectedId: 'sofa-garden-west', box: new THREE.Box3(new THREE.Vector3(-50, 0, -30), new THREE.Vector3(50, 75, 30)) },
    { itemId: 'smorkull-chair', expectedId: 'chair-office', box: new THREE.Box3(new THREE.Vector3(-32.5, 0, -33), new THREE.Vector3(32.5, 108, 33)) },
    { itemId: 'bathtub', expectedId: 'bathtub-garden', box: new THREE.Box3(new THREE.Vector3(-35, 0, -75), new THREE.Vector3(35, 50, 75)) },
    { itemId: 'utaker-stack', expectedId: 'bed-west', box: new THREE.Box3(new THREE.Vector3(-102.5, 0, -133), new THREE.Vector3(102.5, 45, 133)) },
    { itemId: 'utaker-stack', actionState: { 'bed-double': true }, expectedId: 'bed-double', box: new THREE.Box3(new THREE.Vector3(-102.5, 0, -83), new THREE.Vector3(102.5, 45, 83)) },
    { itemId: 'utaker-lower', expectedId: 'bed-east', box: new THREE.Box3(new THREE.Vector3(-102.5, 0, -41.5), new THREE.Vector3(102.5, 45, 41.5)) },
    { itemId: 'utaker-upper', expectedId: 'bed-west', box: new THREE.Box3(new THREE.Vector3(-102.5, 0, -41.5), new THREE.Vector3(102.5, 45, 41.5)) },
  ];

  for (const { itemId, actionState, expectedId, box } of cases) {
    const obj = sim.getPreviewSmartObject(itemId, actionState);
    assert.equal(obj?.id, expectedId, `${itemId} doit résoudre ${expectedId}`);
    for (const slot of obj.slots) {
      const plan = sim.buildPreviewSimPlan(obj, slot.slotId, box, () => 0.25);
      assert.equal(plan.inflatedPolys.some(p => geometry.pointInRing(plan.spawn, p)), false);
      assert.ok(plan.path.length >= 2);
      const obstacles = plan.inflatedPolys.map(p => [p]);
      for (let i = 0; i < plan.path.length - 1; i++) {
        assert.equal(
          geometry.segmentFree(plan.path[i], plan.path[i + 1], obstacles, true),
          true,
          `${itemId}/${slot.slotId} seg ${i} (${JSON.stringify(plan.path[i])} -> ${JSON.stringify(plan.path[i + 1])})`,
        );
      }
    }
  }

  // Vérifie que les deux lits séparés d'utaker-stack génèrent deux obstacles et laissent libre le couloir central
  const stackBed = sim.getPreviewSmartObject('utaker-stack', { 'bed-double': false });
  const stackBox = new THREE.Box3(new THREE.Vector3(-102.5, 0, -224.5), new THREE.Vector3(102.5, 45, 41.5));
  const stackPlan = sim.buildPreviewSimPlan(stackBed, 'seat-north', stackBox, () => 0.25);
  assert.equal(stackPlan.obstaclePolys.length, 2, 'Les lits séparés doivent générer deux polygones distincts');
  assert.ok(stackPlan.slot.approach.z > -141.5 && stackPlan.slot.approach.z < -41.5, 'L’approche du lit Ouest doit se trouver dans le couloir central');
  const corridor = sim.planLocalPathAroundObstacle({ x: 140, z: -91.5 }, stackPlan.slot.approach, stackPlan.inflatedPolys);
  assert.equal(corridor.length, 2, 'Depuis le côté du couloir central, le Sim doit y entrer directement sans contourner par l’extérieur');
});
