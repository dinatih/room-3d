const { it } = require('node:test');
const assert = require('node:assert/strict');
const THREE = require('three');
const { load } = require('../support/load-ts.cjs');

const geometry = require('../../src/features/scene/ai/navigation/geometry.ts');
const comfort = require('../../src/features/scene/ai/navigation/comfort.ts');
const obstacles = load('src/features/scene/ai/navigation/obstacles.ts', {
  './geometry': geometry,
});
const { SMART_OBJECTS, getSmartObject } = load('src/features/scene/ai/smartObjectRegistry.ts', {
  '../simsDining': { SIMS_TABLE_IDS: [], SIMS_TABLES: {}, TABLE_SEATS: [] },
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
  '../furniturePositions': { DOUBLE_BED_POSITIONS: {}, SINGLE_BED_POSITIONS: { west: { x: 0, z: 168 }, east: { x: 243, z: 168 } }, BED_FRAME_WIDTH: 83, BED_FRAME_LENGTH: 200 },
  '../items/bathroomStorage': { BATHROOM_STORAGE_ITEMS: [], BATHROOM_BOX_APPROACH: [0, 0, 0] },
  '../items/kallaxCuisineDrona': { KITCHEN_DRONA_ITEMS: [], KALLAX_CUISINE_DRONA_POSITIONS: {} },
  '../bathtubData': { BATHTUB: { position: [0, 0, 0], rotation: [0, 0, 0] } },
  '../tvData': { TV_POSITION: [0, 0, 0] },
  '../environmentData': { EXTERIOR_GROUND: {} },
  '../character/simsSalonSeat': { SALON_SEAT_POSITION: [0, 0, 0], SIMS_SALON_SEAT: 'sims-salon-seat' },
});

const sim = load('src/features/inventory/smartObjectPreviewSim.ts', {
  '@features/scene/ai/smartObjectRegistry': { getSmartObject },
  '@features/scene/ai/navigation/comfort': comfort,
  '@features/scene/ai/navigation/geometry': geometry,
  '@features/scene/ai/navigation/obstacles': obstacles,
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
    assert.equal(geometry.pointInRing(plan.spawn, plan.inflatedPoly), false, 'Le point de départ doit être hors de l’obstacle');
    assert.ok(plan.path.length >= 2);
    for (let i = 0; i < plan.path.length - 1; i++) {
      assert.equal(
        geometry.segmentFree(plan.path[i], plan.path[i + 1], [[plan.inflatedPoly]], true),
        true,
        `Segment ${i} doit contourner le canapé sans traverser l’obstacle`,
      );
    }
  }

  // Vérifie explicitement un départ derrière le canapé (-Z) vers l'approche devant (+Z)
  const poly = sim.buildPreviewObstaclePolygon(box);
  const inflated = geometry.inflate(poly, sim.PREVIEW_SOFA_CLEARANCE_RADIUS);
  const detour = sim.planLocalPathAroundObstacle({ x: 0, z: -120 }, { x: 0, z: 63 }, inflated);
  assert.ok(detour.length >= 3, 'Un contournement doit passer par au moins un sommet latéral');
  for (let i = 0; i < detour.length - 1; i++) {
    assert.equal(geometry.segmentFree(detour[i], detour[i + 1], [[inflated]], true), true);
  }
});
