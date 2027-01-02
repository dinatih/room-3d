const { it } = require('node:test');
const assert = require('node:assert/strict');
const THREE = require('three');
const { load } = require('../support/load-ts.cjs');

const geometry = require('../../src/features/scene/sims4/routing/geometry.ts');
const furniture = require('../../src/features/scene/furniturePositions.ts');
const { HUMAN_BODY_RADIUS } = require('../../src/features/scene/doorObstacles.ts');
const bedRig = require('../../src/features/scene/items/utakerBedRig.ts');
const { utakerSeatAnchors, utakerFreeSide, utakerPreviewEastX, utakerPreviewWestX } = bedRig;
const positionState = {};
const obstacles = load('src/features/scene/sims4/routing/obstacles.ts', {
  './geometry': geometry,
});
const { getDefinedObject, getObjectDefinition, objectSlotLocalTransform } = load('src/features/scene/sims4/objects/definitionManager.ts', {
  '../autonomy/autonomyScorer': { OBJECT_ADVERTISEMENTS: {} },
  '../reservations/reservationHandler': { ReservationHandler: {} },
  '../../objectTransforms': { getObjectTransform(id) {
    const side = id.slice(4);
    if (side === 'west' || side === 'east') {
      const { x, z } = positionState['bed-double']?.idx === 1
        ? furniture.DOUBLE_BED_POSITIONS[positionState['bed-position'].idx][side]
        : furniture.SINGLE_BED_POSITIONS[side];
      return { position: [x, 0, z], rotationY: Math.PI / 2 };
    }
    return { position: [0, 0, 0], rotationY: 0 };
  } },
  '../animations/duoAnimations': { DUO_ANIMATIONS: [], getAllDuoAnimationIds: () => [] },
  '../../doorObstacles': { DOOR_CONFIGS: { shower: { pivot: { x: 0, z: 0 }, closedDir: { x: 1, z: 0 }, length: 70, margin: 5 } }, HUMAN_BODY_RADIUS },
  '../../wallData': { BATH_WEST_WALL: 0, KITCHEN_WEST_WALL: 0, ROOM_D: 600, ROOM_W: 300, pWest: () => 100 },
  '../items/toiletAnimation': { TOILET_HINGE_DURATION: 0.5 },
  '../../items/toiletRig': require('../../src/features/scene/items/toiletRig.ts'),
  '../../items/bathroomRigs': require('../../src/features/scene/items/bathroomRigs.ts'),
  '../items/NinjaSP101': { NINJA_DOOR_DURATION: 0.5 },
  '../items/Freezer': { FREEZER_DOOR_DURATION: 0.5 },
  '../items/Fridge': { FRIDGE_DOOR_DURATION: 0.5, FRIDGE_CRISPER_DURATION: 0.5 },
  '../../items/kallaxNeDrona': { DRONA_CATCHALL_POSITION: [0, 0, 0] },
  '../../items/kallaxSeDrona': { DRONA_SE_ITEMS: [], KALLAX_SE_DRONA_POSITIONS: {} },
  '../../items/dronaStorage': { DRONA_SPECIAL_ITEMS: [] },
  '../../positionState': { positionState },
  '../../furniturePositions': furniture,
  '../../items/utakerBedRig': bedRig,
  '../../items/bonfireData': require('../../src/features/scene/items/bonfireData.ts'),
  '../postures/furnitureContacts': { SOFA_CUSHION_TOP: 48.4 },
  '../../items/bathroomStorage': { BATHROOM_STORAGE_ITEMS: [], BATHROOM_BOX_APPROACH: [0, 0, 0] },
  '../../items/kallaxCuisineDrona': { KITCHEN_DRONA_ITEMS: [], KALLAX_CUISINE_DRONA_POSITIONS: {} },
  '../../bathtubData': require('../../src/features/scene/bathtubData.ts'),
  '../tvData': { TV_POSITION: [0, 0, 0] },
  '../../environmentData': { EXTERIOR_GROUND: {}, NEIGHBOR_OFFSETS: [{ x: 0, y: 0, z: 0 }] },
  '../postures/salonSeat': { SALON_SEAT_POSITION: [0, 0, 0], SALON_SEAT_YAW: 0, SIMS_SALON_SEAT: 'sims-salon-seat' },
});

const sim = load('src/features/inventory/smartObjectPreviewSim.ts', {
  '@features/scene/sims4/objects/definitionManager': { getDefinedObject, getObjectDefinition, objectSlotLocalTransform },
  '@features/scene/sims4/routing/geometry': geometry,
  '@features/scene/sims4/routing/obstacles': obstacles,
  '@features/scene/furniturePositions': furniture,
  '@features/scene/items/utakerBedRig': bedRig,
});

it('résout les slots du canapé Est en repère aperçu et place un départ libre contournant le meuble', () => {
  const sofa = sim.getPreviewSmartObject('armrest-sofa');
  assert.equal(sofa?.id, 'sofa-garden-east');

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
    { itemId: 'utaker-stack', expectedId: 'bed-west', box: new THREE.Box3(new THREE.Vector3(-133, 0, -102.5), new THREE.Vector3(133, 45, 102.5)) },
    { itemId: 'utaker-stack', actionState: { 'bed-double': true }, expectedId: 'bed-double', box: new THREE.Box3(new THREE.Vector3(-83, 0, -102.5), new THREE.Vector3(83, 45, 102.5)) },
    { itemId: 'utaker-lower', expectedId: 'bed-east', box: new THREE.Box3(new THREE.Vector3(-41.5, 0, -102.5), new THREE.Vector3(41.5, 45, 102.5)) },
    { itemId: 'utaker-upper', expectedId: 'bed-west', box: new THREE.Box3(new THREE.Vector3(-41.5, 0, -102.5), new THREE.Vector3(41.5, 45, 102.5)) },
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
  const stackBox = new THREE.Box3(new THREE.Vector3(-133, 0, -102.5), new THREE.Vector3(133, 45, 102.5));
  const stackPlan = sim.buildPreviewSimPlan(stackBed, 'seat-north', stackBox, () => 0.25);
  assert.equal(stackPlan.obstaclePolys.length, 2, 'Les lits séparés doivent générer deux polygones distincts');
  assert.ok(Math.abs(stackPlan.slot.approach.x) < 50, 'L’approche du lit Ouest doit se trouver dans le couloir central');
  const corridor = sim.planLocalPathAroundObstacle({ x: 0, z: -140 }, stackPlan.slot.approach, stackPlan.inflatedPolys);
  assert.equal(corridor.length, 2, 'Depuis le côté du couloir central, le Sim doit y entrer directement sans contourner par l’extérieur');
});

it('projette les mêmes cibles Utåker en scène et en aperçu, quel que soit le mur du lit double', () => {
  const { DOUBLE_BED_POSITIONS, SINGLE_BED_POSITIONS } = furniture;
  for (const [doubleWall, index] of [['west', 0], ['east', 1], [undefined, -1]]) {
    positionState['bed-position'] = { idx: Math.max(0, index) };
    positionState['bed-double'] = { idx: Number(Boolean(doubleWall)) };
    const sides = doubleWall ? [utakerFreeSide(doubleWall)] : ['west', 'east'];
    for (const side of sides) {
      const id = doubleWall ? 'bed-double' : `bed-${side}`;
      const frame = doubleWall ? DOUBLE_BED_POSITIONS[index][side] : SINGLE_BED_POSITIONS[side];
      const anchors = utakerSeatAnchors(side, doubleWall);
      const object = getObjectDefinition(id);
      const seats = object.slots.filter(slot => slot.seatAnchor);
      assert.equal(seats.length, 4);
      for (const anchor of anchors) {
        const seat = seats.find(slot => slot.slotId === anchor.slotId);
        assert.equal(seat.seatAnchor, anchor.seatAnchor);
        assert.equal(seat.seatY, anchor.seatY);
        assert.ok(Math.abs(seat.offset[0] - frame.x - anchor.offset[2]) < 1e-8);
        assert.ok(Math.abs(seat.offset[2] - frame.z + anchor.offset[0]) < 1e-8);
        assert.ok(Math.abs(seat.approachOffset[0] - frame.x - anchor.approachOffset[2]) < 1e-8);
        assert.equal(seat.rotY, Math.PI / 2 + anchor.rotY);
      }
    }
  }
  positionState['bed-position'].idx = 1;
  positionState['bed-double'].idx = 1;
  const doublePreview = sim.getPreviewSmartObject('utaker-stack', { 'bed-double': true });
  const separatedPreview = sim.getPreviewSmartObject('utaker-stack', { 'bed-double': false });
  const eastAnchor = utakerSeatAnchors('east', 'west')[0];
  const westAnchor = utakerSeatAnchors('west')[0];
  assert.equal(doublePreview.slots[0].offset[0], eastAnchor.offset[0] + utakerPreviewEastX(true));
  assert.deepEqual(doublePreview.slots[0].offset.slice(1), eastAnchor.offset.slice(1));
  assert.equal(separatedPreview.slots[0].offset[0], westAnchor.offset[0] + utakerPreviewWestX(false));
});
