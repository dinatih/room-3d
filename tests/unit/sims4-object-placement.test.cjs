const { it } = require('node:test');
const assert = require('node:assert/strict');
require('../support/load-ts.cjs');
const THREE = require('three');
const { computeSims4ObjectPlacement, estimateSims4PartnerPlacement, hasSims4ActorsSeparation } = require('../../src/features/sims4-comparison/sims4ObjectPlacement.ts');
const { fitSims4MassageBed } = require('../../src/features/sims4-comparison/sims4MassageBed.ts');
const { fitSectionalBedTravel, sectionalBedAnchor, sectionalBedTravel, SECTIONAL_BED_SEATS, WEST_BED_SEAT_INVERSE } = require('../../src/features/sims4-comparison/sims4SectionalBedRig.ts');
const { UTAKER_FOOT_FORWARD, utakerSeatAnchors, utakerTransitionSlots } = require('../../src/features/scene/items/utakerBedRig.ts');
const { HUMAN_BODY_RADIUS } = require('../../src/features/scene/doorObstacles.ts');
const { BED_FRAME_WIDTH } = require('../../src/features/scene/furniturePositions.ts');
const {
  resolveSims4ObjectCategories,
  resolveMissingSims4ObjectCategories,
  resolveSims4PropBone,
} = require('../../src/features/sims4-comparison/sims4Types.ts');
const objectsIndex = require('../../public/animations/sims4/objects_index.json');

it('place chaque Sim sur son côté du lit escamotable animé', () => {
  const identity = [0, 0, 0, 1];
  const bed = 'a2a_murphyBed_brokenBed_swallowed_bed';
  const clip = (role, x) => ({
    clip: `a2a_murphyBed_brokenBed_swallowed_${role}`,
    referenceName: 'bed', referenceNamespace: 446279778, objectClip: bed,
    initialPosition: [0, 0, 0], initialRotation: identity,
    rootBindStartPos: [x, 0.513, -0.348], rootBindStartRot: identity, handIks: [],
  });
  const lead = clip('x', -0.109);
  const partner = clip('y', 0.109);
  assert.deepEqual(resolveSims4ObjectCategories(lead.clip, null, objectsIndex, { [lead.clip]: ['bed'] }), ['murphybed']);
  const objectMeta = {
    rigAnchors: {
      b__subroot__0: { pos: [-0.38596, 0, 0], rot: identity },
      b__subroot__1: { pos: [0.386, 0, 0], rot: identity },
    },
  };
  for (const [first, second, side] of [[lead, partner, 1], [partner, lead, -1]]) {
    const solved = computeSims4ObjectPlacement(first, objectMeta, 'murphybed', [second]);
    assert.ok(Math.abs(solved.partners[0].position[0] - solved.leadPosition[0] - side * 77.196) < 0.001);
    assert.equal(hasSims4ActorsSeparation(first, [second], solved), true);
  }
});

it('distingue un siège générique des meubles nommés dans le clip', () => {
  const clipObjects = {
    a2o_computer_idle_read_x: ['computer', 'sit'],
    a2o_loungeChair_nap_loop_x: ['sit'],
    a2o_toilet_getIn_seated_x: ['sit'],
    a2o_phone_type_seated_x: ['sit'],
    a2a_hotTub_splash_fail_x: ['sit'],
    a2a_hotTub_splash_fail_y: ['sit'],
  };
  const resolve = clip => resolveSims4ObjectCategories(clip, null, objectsIndex, clipObjects);
  assert.deepEqual(resolve('a2o_computer_idle_read_x'), ['computer', 'sit']);
  assert.deepEqual(resolve('a2o_loungeChair_nap_loop_x'), ['loungechair']);
  assert.deepEqual(resolve('a2o_toilet_getIn_seated_x'), ['toilet']);
  assert.deepEqual(resolve('a2o_phone_type_seated_x'), ['sit', 'phone']);
  assert.deepEqual(resolve('a2a_hotTub_splash_fail_x'), ['hottub']);
  assert.deepEqual(resolve('a2a_hotTub_splash_fail_y'), ['hottub']);
});

it('détecte les équivalents Studio et évite de doubler le téléphone', () => {
  const clipObjects = {
    a2o_shower_clean_loopSpray_x: ['spraybottle', 'whiteboard'],
    a2o_phone_type_seated_x: ['sit', 'cellphone'],
  };
  const hasFallback = cat => ['spraybottle', 'cellphone', 'electrickettle'].includes(cat);
  const resolve = clip => resolveSims4ObjectCategories(clip, null, objectsIndex, clipObjects, hasFallback);
  assert.deepEqual(resolve('a2o_shower_clean_loopSpray_x'), ['spraybottle']);
  assert.deepEqual(resolveMissingSims4ObjectCategories('a2o_shower_clean_loopSpray_x', objectsIndex, clipObjects, hasFallback), ['whiteboard']);
  assert.deepEqual(resolve('a2o_phone_type_seated_x'), ['sit', 'cellphone']);
  assert.deepEqual(resolve('a2o_electricKettle_setDown_x'), ['electrickettle']);
});

it('garde la tasse de thé dans les accessoires des animations assises', () => {
  const clip = 'a2o_drinkCupTeaHandle_sip_normal_seated_x';
  const hasFallback = category => category === 'drinkcupteahandle';
  assert.deepEqual(resolveSims4ObjectCategories(clip, null, objectsIndex, {
    [clip]: ['sit'],
  }, hasFallback), ['sit', 'drinkcupteahandle']);
  assert.deepEqual(resolveSims4ObjectCategories(clip, null, objectsIndex, {
    [clip]: ['sit', 'drinkcupteahandle'],
  }, hasFallback), ['sit', 'drinkcupteahandle']);
});

it('garde le siège et l’ustensile indépendants du bol des clips assis', () => {
  const pickup = 'a2o_bowl_carry_pickUp_high_seated_x';
  const mixingPickup = 'a2o_mixingBowl_carry_pickUp_high_seated_x';
  const meal = 'a2o_bowl_eat_utensil_normal_seatedTable_x';
  const declared = { [pickup]: ['sit'], [mixingPickup]: ['sit'], [meal]: ['utensil', 'sit', 'table'] };
  const resolve = clip => resolveSims4ObjectCategories(clip, null, objectsIndex, declared, key => key === 'utensil');
  assert.deepEqual(resolve(pickup), ['sit', 'bowl']);
  assert.deepEqual(resolve(mixingPickup), ['sit', 'bowl']);
  assert.deepEqual(resolve(meal), ['utensil', 'sit', 'table', 'bowl']);
});

it('aligne le slot repas de la table sur le bol dans le repère du Sim', () => {
  const bowlAnchor = { pos: [0, 0.8, 0.43], rot: [0, 1, 0, 0] };
  const tableSlot = { pos: [0, 0.8, 0.27], rot: [0, 0, 0, 1] };
  const placement = computeSims4ObjectPlacement({
    rootBindStartPos: [0.1, 0.56, 0.2],
    bowl: { kind: 'table', anchor: bowlAnchor },
  }, { rigAnchors: { _ctnm_eat_0: tableSlot } }, 'table');
  const rotation = new THREE.Quaternion(...placement.objectQuaternion);
  const worldSlot = new THREE.Vector3(...tableSlot.pos).multiplyScalar(100).applyQuaternion(rotation)
    .add(new THREE.Vector3(...placement.objectPosition));
  const worldBowl = new THREE.Vector3(...bowlAnchor.pos).multiplyScalar(100)
    .add(new THREE.Vector3(...placement.leadPosition));
  assert.ok(worldSlot.distanceTo(worldBowl) < 1e-8);
  assert.equal(rotation.angleTo(new THREE.Quaternion(...bowlAnchor.rot)), 0);
});

it('résout chaque accessoire avec son grip hérité et ses propres événements', () => {
  const attachment = {
    bone: 'b__R_Stigmata',
    inheritedBones: { spraybottle: 'b__L_Stigmata' },
    events: [
      { time: 0, child: 'Sponge', bone: 'b__R_Stigmata' },
      { time: 1.5, child: 'Sponge', bone: 'b__L_Prop__' },
    ],
  };
  assert.equal(resolveSims4PropBone('spraybottle', attachment, 1.5), 'b__L_Stigmata');
  assert.equal(resolveSims4PropBone('sponge', attachment, 1), 'b__R_Stigmata');
  assert.equal(resolveSims4PropBone('sponge', attachment, 1.5), 'b__L_Prop__');
  assert.equal(resolveSims4PropBone('bottlespray', attachment, 1.5), undefined);
});

function approx(actual, expected, tol = 1e-2, msg = '') {
  assert.ok(Math.abs(actual - expected) <= tol, `${msg}: expected ${expected} ± ${tol}, got ${actual}`);
}

it('place un massage sans IK croisé sur le côté natif que vise le masseur', () => {
  const identity = [0, 0, 0, 1];
  const anchor = (pos) => ({ pos, rot: identity });
  const rigAnchors = {
    b__ROOT__: anchor([0, 0, 0]),
    b__subroot__0: anchor([0.58562, 0, 0.36181]),
    b__subroot__1: anchor([-0.586, 0, 0.36181]),
    b__subroot__2: anchor([0, 0, 0]),
  };
  const source = {
    referenceName: 'massageTable', initialPosition: [0, 0, 0], handIks: [],
    rootBindStartPos: [0, 0.87, 0], rootBindStartRot: identity,
  };
  const customer = {
    ...source, clip: 'a2a_massageTable_aromaTherapy_oilPour_loop_y', initialRotation: identity,
    rootIk: { namespace: 'massageTable', bone: 'b__ROOT__', weight: 1, pos: source.rootBindStartPos, rot: identity },
  };
  for (const sign of [-1, 1]) {
    const therapist = {
      ...source, clip: 'a2a_massageTable_aromaTherapy_oilPour_loop_x',
      initialRotation: [0, sign * Math.SQRT1_2, 0, Math.SQRT1_2],
    };
    for (const [lead, partner] of [[therapist, customer], [customer, therapist]]) {
      const solved = computeSims4ObjectPlacement(lead, { rigAnchors }, 'massagetable', [partner]);
      const inverse = new THREE.Quaternion(...solved.objectQuaternion).invert();
      const local = pos => new THREE.Vector3(...pos).sub(new THREE.Vector3(...solved.objectPosition)).applyQuaternion(inverse);
      const therapistPos = local(lead === therapist ? solved.leadPosition : solved.partners[0].position);
      const customerPos = local(lead === customer ? solved.leadPosition : solved.partners[0].position);
      approx(therapistPos.x, sign < 0 ? 58.562 : -58.6);
      approx(therapistPos.z, 36.181);
      approx(customerPos.length(), 0);
    }
  }
});

it('agenouille le masseur dans l’axe oblique de sa pose debout en gardant la trajectoire des mains', () => {
  const scene = new THREE.Group();
  const rig = new THREE.Group();
  scene.add(rig);
  const addBone = (parent, name, x, y, z) => {
    const bone = new THREE.Bone();
    bone.name = name;
    bone.position.set(x, y, z);
    parent.add(bone);
    return bone;
  };
  const legs = ['L', 'R'].map((side, index) => {
    const hip = addBone(rig, `b__${side}_Thigh__`, 60, 100, 10 * (1 - 2 * index));
    const knee = addBone(hip, `b__${side}_Calf__`, -1, -47, 0);
    const foot = addBone(knee, `b__${side}_Foot__`, 1, -42, 0);
    foot.rotation.y = 0.45 + index * 0.2;
    const toe = addBone(foot, `b__${side}_Toe__`, -13, -10, 0);
    return { knee, foot, toe };
  });
  const hands = ['L', 'R'].map((side, index) => {
    const upper = addBone(rig, `b__${side}_UpperArm__`, 50, 124, 10 * (1 - 2 * index));
    const lower = addBone(upper, `b__${side}_Forearm__`, -18, -20, 0);
    return addBone(lower, `b__${side}_Hand__`, -20, -4, 0);
  });
  const at = bone => bone.getWorldPosition(new THREE.Vector3());
  const toeHeights = legs.map(({ toe }) => at(toe).y);
  const footAxes = legs.map(({ foot, toe }) => at(foot).sub(at(toe)).setY(0).normalize());
  const shinAxis = footAxes[0].clone().add(footAxes[1]).normalize();
  const handTargets = hands.map(hand => at(hand).add(new THREE.Vector3(0, -42, 0)));
  fitSims4MassageBed(rig, {
    position: [0, 0, 0], quaternion: [0, 0, 0, 1], sourceHeight: 77, mattressHeight: 35, halfWidth: 41.5,
    massage: { customerTransition: false },
  }, () => {});

  for (const [index, { knee, foot, toe }] of legs.entries()) {
    approx(at(knee).y, 6);
    approx(at(foot).y, at(knee).y);
    assert.ok(at(knee).x > 41.5);
    approx(at(foot).sub(at(knee)).normalize().dot(shinAxis), 1, 1e-6);
    approx(at(toe).sub(at(foot)).setY(0).normalize().dot(footAxes[index]), 1, 1e-6);
    approx(at(toe).y, toeHeights[index]);
  }
  hands.forEach((hand, index) => approx(at(hand).distanceTo(handTargets[index]), 0));
});

it('signale les assises ambiguës et respecte les assises explicites du jacuzzi', () => {
  const clip = {
    clip: 'a2a_hotTub_splash_fail_x',
    referenceNamespace: 1,
    referenceName: 'sitTemplate',
    initialPosition: [0, 0, 0],
    initialRotation: [0, 0, 0, 1],
    rootBindStartPos: [0.00011, 0.56235, -0.02518],
    rootBindStartRot: [0.5, 0.5, 0.5, 0.5],
    rootIk: { namespace: 'sitTemplate', bone: '_IKtarget_butt_', weight: 1, pos: [0, 0, 0], rot: [0.5, 0.5, 0.5, 0.5] },
    handIks: [],
  };
  const partner = { ...clip, clip: 'a2a_hotTub_splash_fail_y', rootBindStartPos: [0.00106, 0.5622, 0.00251] };
  const tubMeta = { rigAnchors: {
    _IKtarget_butt_4: { pos: [-1.045, 0.562, -0.375], rot: [0, Math.SQRT1_2, 0, Math.SQRT1_2] },
    _IKtarget_butt_9: { pos: [1.04544, 0.562, -0.375], rot: [0, -Math.SQRT1_2, 0, Math.SQRT1_2] },
  } };
  const ambiguous = computeSims4ObjectPlacement(clip, tubMeta, 'hottub', [partner]);
  assert.equal(ambiguous.unresolvedSeat, true);
  assert.equal(hasSims4ActorsSeparation(clip, [partner], ambiguous), false);
  approx(ambiguous.partners[0].position[2] - ambiguous.leadPosition[2], 0);

  const estimate = estimateSims4PartnerPlacement(ambiguous, tubMeta, partner);
  const relative = new THREE.Vector3(...partner.rootBindStartPos)
    .multiplyScalar(100)
    .applyAxisAngle(new THREE.Vector3(0, 1, 0), estimate.yaw)
    .add(new THREE.Vector3(...estimate.position))
    .sub(new THREE.Vector3(...ambiguous.objectPosition));
  approx(relative.x, -104.5);
  approx(relative.y, 56.2);
  approx(relative.z, -37.5);

  const leadWithSeat = { ...clip, subrootBone: 'b__subroot__4' };
  const partnerWithSeat = { ...partner, subrootBone: 'b__subroot__9' };
  const explicit = computeSims4ObjectPlacement(leadWithSeat, tubMeta, 'hottub', [partnerWithSeat]);
  assert.equal(explicit.unresolvedSeat, false);
  assert.ok(hasSims4ActorsSeparation(leadWithSeat, [partnerWithSeat], explicit));
});

it('place le partenaire en face du premier acteur quand aucune assise ne convient', () => {
  const preview = { leadPosition: [12, 4, 20], leadYaw: Math.PI / 2 };
  const estimate = estimateSims4PartnerPlacement(preview);
  approx(estimate.position[0], 12 + 2 * HUMAN_BODY_RADIUS);
  approx(estimate.position[1], 4);
  approx(estimate.position[2], 20);
  approx(estimate.yaw, 3 * Math.PI / 2);
});

it('laisse la place aux pieds des deux acteurs assis pendant l’interrogatoire', () => {
  const rigAnchors = {
    _IKtarget_butt_: { pos: [0, 0.5, -0.025], rot: [0, 0, 0, 1] },
    _IKtarget_L_foot_: { pos: [0.099, 0.111, 0.49], rot: [0, 0, 0, 1] },
  };
  const seated = { rootIk: { bone: '_IKtarget_butt_' } };
  const estimate = estimateSims4PartnerPlacement(null, { rigAnchors }, seated, seated);
  approx(estimate.position[2], 2 * 51.5 + HUMAN_BODY_RADIUS);
});

it('détecte la superposition malgré la rotation et les décalages de racine compensés', () => {
  const lead = { referenceNamespace: 1, rootBindStartPos: [0, 0.56, 0] };
  const partner = { referenceNamespace: 1, rootBindStartPos: [0, 0.56, 0.7] };
  const placement = { leadPosition: [0, 0, 0], leadYaw: 0, partners: [{ position: [0, 0, 70], yaw: Math.PI }] };
  assert.equal(hasSims4ActorsSeparation(lead, [partner], placement), false);
  assert.equal(hasSims4ActorsSeparation(lead, [partner], {
    ...placement, partners: [{ position: [0, 0, 0], yaw: 0 }],
  }), true);
});

it('aligne le bassin et les transitions UTÅKER sur le bord avant du canapé Sims 4', () => {
  for (const [side, wall, facing] of [
    ['west', undefined, 1], ['east', undefined, -1], ['east', 'west', 1], ['west', 'east', -1],
  ]) {
    const front = BED_FRAME_WIDTH / 2;
    for (const { offset, approachOffset, rotY } of utakerSeatAnchors(side, wall)) {
      const pelvis = offset[0] * facing;
      approx(front - pelvis, 27);
      approx(approachOffset[0] * facing - front, HUMAN_BODY_RADIUS);
      assert.ok(pelvis + UTAKER_FOOT_FORWARD * Math.sin(rotY) * facing > front);
    }
    const transition = utakerTransitionSlots(side, wall).find(slot => slot.index === 6);
    approx(front - transition.position[0] * facing, 21.5);
  }
});

it('ancre les deux rôles sectionalSofas sur les os du lit canapé sans chaise Sims 4', () => {
  const clip = (role, referenceName, referenceNamespace, x) => ({
    clip: `a2a_sectionalSofas_seated_intimate_idle_breathe_${role}`,
    referenceName,
    referenceNamespace,
    initialPosition: [0, 0, 0],
    initialRotation: [0, 0, 0, 1],
    rootBindStartPos: [x, 0.5622, -0.025],
    rootBindStartRot: [0.5, 0.5, 0.5, 0.5],
    rootIk: { namespace: referenceName, bone: '_IKtarget_butt_', weight: 1, pos: [x, 0, 0], rot: [0.5, 0.5, 0.5, 0.5] },
    handIks: [],
  });
  const x = clip('x', 'sitTemplate', 116843973, 0.2835);
  const y = clip('y', 'sitTemplate1', 3148592430, -0.2331);
  for (const [lead, partner] of [[x, y], [y, x]]) {
    const solved = computeSims4ObjectPlacement(lead, null, 'sit', [partner]);
    const placed = solved.partners[0];
    assert.equal(solved.sectionalBedRig, true);
    assert.ok(hasSims4ActorsSeparation(lead, [partner], solved));
    approx(placed.yaw, solved.leadYaw);
    approx(placed.position[1], solved.leadPosition[1]);
    approx(placed.position[2], solved.leadPosition[2]);
    const worldLeadX = solved.leadPosition[0] + 100 * lead.rootBindStartPos[0];
    const worldPartnerX = placed.position[0] + 100 * partner.rootBindStartPos[0];
    approx(worldLeadX, solved.objectPosition[0] + 100 * sectionalBedAnchor(lead).pos[0]);
    approx(worldPartnerX, solved.objectPosition[0] + 100 * sectionalBedAnchor(partner).pos[0]);
  }
});

it('fait glisser chaque acteur entre les assises extérieures et rapprochées du lit canapé', () => {
  assert.equal(SECTIONAL_BED_SEATS.length, 4);
  for (const [index, anchor] of utakerSeatAnchors('west').entries()) {
    const seat = SECTIONAL_BED_SEATS[index];
    const rotated = new THREE.Vector3(anchor.offset[0], anchor.seatY, anchor.offset[2]).applyQuaternion(WEST_BED_SEAT_INVERSE);
    const rotQ = new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(0, 1, 0), anchor.rotY).premultiply(WEST_BED_SEAT_INVERSE);
    assert.equal(`b__subroot__${anchor.sofaIndex}`, seat.name);
    approx(rotated.x / 100, seat.anchor.pos[0]);
    approx(rotQ.angleTo(new THREE.Quaternion(0, 0, 0, 1)), 0);
    approx(rotated.y / 100, seat.anchor.pos[1]);
    approx(rotated.z / 100, seat.anchor.pos[2]);
  }
  for (const [role, namespace, direction] of [['x', 'sitTemplate', 1], ['y', 'sitTemplate1', -1]]) {
    const ik = { namespace, bone: '_IKtarget_butt_', weight: 1 };
    const inward = `a2a_sectionalSofas_trans_sit_to_intimate_${role}`;
    const outward = `a2a_sectionalSofas_trans_intimate_to_sit_${role}`;
    const outer = sectionalBedAnchor({ clip: inward, rootIk: ik });
    const inner = sectionalBedAnchor({ clip: outward, rootIk: ik });
    approx(outer.pos[0], -direction * 0.745);
    approx(inner.pos[0], -direction * 0.265);
    for (const [name, start, end, sourceX] of [[inward, outer, inner, 0], [outward, inner, outer, direction * 0.26]]) {
      const sourceEndX = sourceX === 0 ? direction * 0.26 : 0;
      const clip = new THREE.AnimationClip(name, 1, [
        new THREE.VectorKeyframeTrack('b__ROOT_bind__.position', [0, 0.25, 1], [
          sourceX, 0.56, 0, (sourceX + sourceEndX) / 2, 0.57, 0.02, sourceEndX, 0.56, 0,
        ]),
      ]);
      const fitted = fitSectionalBedTravel(clip, sectionalBedTravel(name));
      const values = fitted.tracks[0].values;
      approx(values[0], sourceX);
      approx(values[3] - sourceX, (end.pos[0] - start.pos[0]) / 2);
      approx(values[6] - sourceX, end.pos[0] - start.pos[0]);
      approx(values[4], 0.57);
      approx(values[5], 0.02);
      approx(clip.tracks[0].values[6], sourceEndX);
    }
  }
});

it('utilise le repère entre acteurs dans les deux sens pour la réparation du robot', () => {
  const repair = {
    clip: 'a2a_humanoidRobot_repair_loop_x',
    referenceNamespace: 84696422,
    referenceName: 'y',
    initialPosition: [0, 0, 0.7],
    initialRotation: [0, -1, 0, 0],
    rootBindStartPos: [-0.04458, 0.97876, 0.00995],
  };
  const robot = {
    ...repair,
    clip: 'a2a_humanoidRobot_repair_loop_y',
    referenceNamespace: 0,
    referenceName: null,
    initialRotation: [0, 1, 0, 0],
    rootBindStartPos: [-0.01949, 0.97106, -0.04707],
  };

  for (const [lead, partner] of [[repair, robot], [robot, repair]]) {
    const solved = computeSims4ObjectPlacement(lead, null, null, [partner]);
    assert.equal(solved.actorReferenceIssue, undefined);
    assert.ok(hasSims4ActorsSeparation(lead, [partner], solved));
    approx(solved.partners[0].position[0], solved.leadPosition[0]);
    approx(solved.partners[0].position[2] - solved.leadPosition[2], 70);
    approx(Math.abs(solved.partners[0].yaw), Math.PI);
  }

  const cyclic = computeSims4ObjectPlacement(repair, null, null, [{ ...robot, referenceName: 'x' }]);
  assert.equal(cyclic.actorReferenceIssue, 'cycle');
  const tilt = computeSims4ObjectPlacement({ ...repair, initialRotation: [Math.SQRT1_2, 0, 0, Math.SQRT1_2] }, null, null, [robot]);
  assert.equal(tilt.actorReferenceIssue, 'tilt');
  const movingFrame = computeSims4ObjectPlacement({ ...repair, hasReferenceFrameChanges: true }, null, null, [robot]);
  assert.equal(movingFrame.actorReferenceIssue, 'frameChange');
});

it('aligne le cercueil avec a2o_coffin_sleep_cry_start_x au centre de la grille', () => {
  const coffinMeta = {
    bbox: { min: [-1.412, 0, -0.589], max: [1.413, 0.644, 0.581] },
    rigAnchors: { b__ROOT__: { pos: [0, 0, 0], rot: [0, 0, 0, 1] } },
  };
  const clip = {
    clip: 'a2o_coffin_sleep_cry_start_x',
    referenceNamespace: 0x2fcf227e,
    referenceName: 'Coffin',
    initialPosition: [1.0, 0, 0],
    initialRotation: [0, Math.SQRT1_2, 0, Math.SQRT1_2],
    rootBindStartPos: [0.0023, 0.1599, -0.9917],
    rootBindStartRot: [-0.0909, 0.7012, -0.0909, 0.7012],
    hasReferenceFrameChanges: false,
    rootIk: null,
    handIks: [],
  };

  const solved = computeSims4ObjectPlacement(clip, coffinMeta, 'coffin');

  // Sim's b__ROOT_bind__ in world must land near (0, 16, 0) cm
  approx(solved.leadPosition[0] + clip.rootBindStartPos[0] * 100, 0, 0.1, 'lead body X');
  approx(solved.leadPosition[2] + clip.rootBindStartPos[2] * 100, 0, 0.1, 'lead body Z');

  // Coffin rotated -90 deg Y around (0, 0, 0)
  approx(solved.objectPosition[0], -0.23, 0.2, 'coffin X');
  approx(solved.objectPosition[1], 0, 0.1, 'coffin Y');
  approx(solved.objectPosition[2], -0.83, 0.2, 'coffin Z');
  const q = new THREE.Quaternion(...solved.objectQuaternion);
  const rotatedLongAxis = new THREE.Vector3(1, 0, 0).applyQuaternion(q);
  approx(Math.abs(rotatedLongAxis.z), 1, 1e-3, 'coffin elongated along Z');
});

it('place le cercueil devant le Sim pour a2o_coffin_sleep_getIn_x et sépare le duo a2a_coffin_woohoo_getIn', () => {
  const coffinMeta = {
    bbox: { min: [-1.412, 0, -0.589], max: [1.413, 0.644, 0.581] },
    rigAnchors: { b__ROOT__: { pos: [0, 0, 0], rot: [0, 0, 0, 1] } },
  };
  const clipX = {
    clip: 'a2a_coffin_woohoo_getIn_x',
    referenceNamespace: 0x8799471e,
    referenceName: 'coffin',
    initialPosition: [-0.682, 0, 0.875],
    initialRotation: [0, 1, 0, 0],
    rootBindStartPos: [0, 1.007, 0],
    rootBindStartRot: [0.5, 0.5, 0.5, 0.5],
    hasReferenceFrameChanges: true,
    rootIk: null,
    handIks: [],
  };
  const clipY = {
    ...clipX,
    clip: 'a2a_coffin_woohoo_getIn_y',
    initialPosition: [0.521, 0, 0.875],
  };

  const solved = computeSims4ObjectPlacement(clipX, coffinMeta, 'coffin', [clipY]);
  approx(solved.objectPosition[2], 87.5, 0.1, 'coffin Z ahead of Sim');
  approx(solved.partners[0].position[0], -120.3, 0.2, 'partner X separated from lead');
  approx(solved.partners[0].position[2], 0, 0.2, 'partner Z aligned with lead');
  approx(solved.partners[0].yaw, 0, 1e-3, 'partner facing +Z');
});

it('applique transformBone sur la baignoire pour a2o_bathTub_drinkBottle_idle_breathe_x', () => {
  const tubMeta = {
    bbox: { min: [-0.923, 0.001, -0.417], max: [0.92, 0.671, 0.417] },
    rigAnchors: {
      b__ROOT__: { pos: [0, 0, 0], rot: [0, 0, 0, 1] },
      transformBone: { pos: [-0.5, 0, 0], rot: [0, 0, 0, 1] },
    },
  };
  const clip = {
    clip: 'a2o_bathTub_drinkBottle_idle_breathe_x',
    referenceNamespace: 0x19bdf503,
    referenceName: 'bathtub',
    initialPosition: [0, 0, 0],
    initialRotation: [0, -Math.SQRT1_2, 0, Math.SQRT1_2],
    rootBindStartPos: [0, 0.298, -0.807],
    rootBindStartRot: [0.165, 0.688, 0.165, 0.688],
    hasReferenceFrameChanges: false,
    rootIk: null,
    handIks: [],
  };

  const solved = computeSims4ObjectPlacement(clip, tubMeta, 'bathtub');
  approx(solved.objectPosition[2], 30.7, 0.2, 'tub centered around seated Sim');
  approx(solved.objectPosition[1], 0, 0.1, 'tub grounded');
});

it('ajuste la hauteur assise via chain 4 IK sur chaise et canapé multi-slots', () => {
  const chairMeta = {
    bbox: { min: [-0.411, 0, -0.407], max: [0.411, 0.653, 0.344] },
    rigAnchors: {
      _IKtarget_butt_: { pos: [0, 0.5, -0.025], rot: [0, 0, 0, 1] },
    },
  };
  const sitClip = {
    clip: 'a2o_sit_kotatsu_sit_posture_x',
    referenceNamespace: 0x06f6e5c5,
    referenceName: 'sitTemplate',
    initialPosition: [0, 0, 0],
    initialRotation: [0, 0, 0, 1],
    rootBindStartPos: [0, 0.135, -0.025],
    rootBindStartRot: [0.5, 0.5, 0.5, 0.5],
    hasReferenceFrameChanges: false,
    rootIk: {
      namespace: 'sitTemplate',
      bone: '_IKtarget_adult_butt_',
      weight: 1,
      pos: [0, 0, 0],
      rot: [0.5, 0.5, 0.5, 0.5],
    },
    handIks: [],
  };

  const sitSolved = computeSims4ObjectPlacement(sitClip, chairMeta, 'sit');
  approx(sitSolved.objectPosition[1], 0, 0.1, 'chair grounded');
  approx(sitSolved.leadPosition[1], 36.5, 0.2, 'Sim raised from floor cushion to 50 cm chair');

  const sofaMeta = {
    bbox: { min: [-1.305, -0.002, -0.406], max: [1.305, 0.746, 0.349] },
    rigAnchors: {
      _IKtarget_butt_0: { pos: [-0.75, 0.485, 0.05], rot: [0, 0, 0, 1] },
      _IKtarget_butt_1: { pos: [0, 0.485, 0.05], rot: [0, 0, 0, 1] },
    },
  };
  const sofaClip = {
    clip: 'a2o_sofa_nap_LoopDoze_seated_x',
    referenceNamespace: 0x06f6e5c5,
    referenceName: 'sitTemplate',
    initialPosition: [0, 0, 0],
    initialRotation: [0, 0, 0, 1],
    rootBindStartPos: [0.285, 0.674, -0.079],
    rootBindStartRot: [0.706, 0.038, -0.01, 0.707],
    hasReferenceFrameChanges: false,
    rootIk: {
      namespace: 'sitTemplate',
      bone: '_IKtarget_butt_',
      weight: 1,
      pos: [0.284, 0.112, -0.053],
      rot: [0.706, 0.038, -0.01, 0.707],
    },
    handIks: [],
  };

  const sofaSolved = computeSims4ObjectPlacement(sofaClip, sofaMeta, 'sofa');
  approx(sofaSolved.objectPosition[1], 0, 0.1, 'sofa grounded');
  approx(sofaSolved.leadPosition[1], -7.7, 0.2, 'Sim lowered to 48.5 cm sofa seat');
});

it('place l’ordinateur sur le bureau devant les mains pour a2o_computer_idle_breathLoop_x', () => {
  const computerMeta = {
    bbox: { min: [-0.287, 0, 0.039], max: [0.235, 0.379, 0.393] },
    rigAnchors: {
      transformBone: { pos: [0, 0, 0], rot: [0, 0, 0, 1] },
      _IKTarget_mouse: { pos: [0.156, 0, 0.31], rot: [0, 0, 0, 1] },
    },
  };
  const compClip = {
    clip: 'a2o_computer_idle_breathLoop_x',
    referenceNamespace: 0x06f6e5c5,
    referenceName: 'sitTemplate',
    initialPosition: [0, 0, 0],
    initialRotation: [0, 0, 0, 1],
    rootBindStartPos: [0, 0.562, -0.002],
    rootBindStartRot: [0.5, 0.5, 0.5, 0.5],
    hasReferenceFrameChanges: false,
    rootIk: {
      namespace: 'sitTemplate',
      bone: '_IKtarget_butt_',
      weight: 1,
      pos: [0, 0, 0.023],
      rot: [0.5, 0.5, 0.5, 0.5],
    },
    handIks: [
      {
        chain: 0,
        namespace: 'computer',
        bone: 'transformBone',
        weight: 1,
        pos: [-0.138, 0.036, 0.473],
        rot: [0, 0, 0, 1],
        simHandPos: [0.138, 0.836, 0.227],
        simHandRot: [0, 0, 0, 1],
      },
      {
        chain: 1,
        namespace: 'computer',
        bone: '_IKTarget_mouse',
        weight: 1,
        pos: [0.043, 0.014, 0.112],
        rot: [0, 0, 0, 1],
        simHandPos: [-0.199, 0.814, 0.278],
        simHandRot: [0, 0, 0, 1],
      },
    ],
  };

  const solved = computeSims4ObjectPlacement(compClip, computerMeta, 'computer');
  approx(solved.objectPosition[0], 0, 0.2, 'computer X');
  approx(solved.objectPosition[1], 80, 0.2, 'computer desk height 80 cm');
  approx(solved.objectPosition[2], 70.2, 0.3, 'computer Z in front of Sim');
});

it('garde le chevalet au sol malgré ref=canvas et élève le micro-ondes sur le comptoir', () => {
  const easelMeta = { bbox: { min: [-0.42, 0, -0.439], max: [0.42, 2.691, 0.054] } };
  const easelClip = {
    clip: 'a2o_easel_idle_breath_x',
    referenceNamespace: 0xbc6bb669,
    referenceName: 'canvas',
    initialPosition: [0, -1.049, 0.619],
    initialRotation: [0, -0.999, -0.037, 0],
    rootBindStartPos: [0, 1.007, 0],
    rootBindStartRot: [0.5, 0.5, 0.5, 0.5],
    hasReferenceFrameChanges: false,
    rootIk: null,
    handIks: [],
  };
  const easelSolved = computeSims4ObjectPlacement(easelClip, easelMeta, 'easel');
  approx(easelSolved.objectPosition[1], 0, 0.1, 'easel stays on ground');

  const microwaveMeta = { bbox: { min: [-0.25, 0, -0.2], max: [0.25, 0.35, 0.2] } };
  const microClip = {
    clip: 'a2o_microwave_clean_scrub_loop_x',
    referenceNamespace: 0x11111111,
    referenceName: 'microwave',
    initialPosition: [0, -1.0, 0.743],
    initialRotation: [0, 1, 0, 0],
    rootBindStartPos: [0, 1.007, 0],
    rootBindStartRot: [0.5, 0.5, 0.5, 0.5],
    hasReferenceFrameChanges: false,
    rootIk: null,
    handIks: [],
  };
  const microSolved = computeSims4ObjectPlacement(microClip, microwaveMeta, 'microwave');
  approx(microSolved.objectPosition[1], 100, 0.1, 'microwave elevated to 100 cm counter');
});

it('place fountainPark via subrootBone b__subroot__8 pour a2o_fountain_playIn_idle_x et a2o_fountain_getIn_x', () => {
  const fountainMeta = {
    bbox: { min: [-2.705, 0, -2.705], max: [2.705, 2.24, 2.705] },
    rigAnchors: {
      b__ROOT__: { pos: [0, 0, 0], rot: [0, 0, 0, 1] },
      transformBone: { pos: [0, 0, 0], rot: [0, 0, 0, 1] },
      b__subroot__8: { pos: [-1.25, 0, 1.25], rot: [0, 0.92388, 0, 0.38268] },
    },
  };
  const playClip = {
    clip: 'a2o_fountain_playIn_idle_x',
    referenceNamespace: 1179461193,
    referenceName: 'fountainPark',
    subrootBone: 'b__subroot__8',
    initialPosition: [0, 0, 0],
    initialRotation: [0, 0, 0, 1],
    rootBindStartPos: [-0.00516, 0.9727, -0.0389],
    rootBindStartRot: [0.50334, 0.49664, 0.50334, 0.49664],
    hasReferenceFrameChanges: false,
    rootIk: null,
    handIks: [],
  };
  const playSolved = computeSims4ObjectPlacement(playClip, fountainMeta, 'fountain');
  approx(playSolved.objectPosition[0], 0.5, 0.5, 'fountain center X near 0 in water basin');
  approx(playSolved.objectPosition[1], 0, 0.1, 'fountain stays grounded');
  approx(playSolved.objectPosition[2], 180.7, 0.5, 'fountain center 1.77m ahead of Sim (-pelvisZ)');

  const getInClip = {
    ...playClip,
    clip: 'a2o_fountain_getIn_x',
    initialPosition: [-0.00591, 0, -1.39646],
    rootBindStartPos: [-0.00032, 1.00705, -0.00032],
    hasReferenceFrameChanges: true,
  };
  const getInSolved = computeSims4ObjectPlacement(getInClip, fountainMeta, 'fountain');
  approx(getInSolved.objectPosition[2], 316.4, 0.5, 'getIn starts outside 2.70m fountain rim');
});

it('signale un objet monde sans aucun repère de placement dans le clip', () => {
  const mirrorMeta = {
    bbox: { min: [-0.276, 0, -0.287], max: [0.276, 2.163, 0.245] },
    rigAnchors: {
      b__ROOT__: { pos: [0, 0, 0], rot: [0, 0, 0, 1] },
      transformBone: { pos: [0, 0, 0], rot: [0, 0, 0, 1] },
    },
  };
  const mirrorClip = {
    clip: 'a2o_mirror_female_checkMakeup_x',
    referenceNamespace: 0,
    referenceName: null,
    subrootBone: null,
    initialPosition: [0, 0, 0],
    initialRotation: [0, 0, 0, 1],
    rootBindStartPos: [0.00002, 1.00726, 0.00002],
    rootBindStartRot: [0.5, 0.5, 0.5, 0.5],
    hasReferenceFrameChanges: false,
    rootIk: null,
    handIks: [],
  };
  const solved = computeSims4ObjectPlacement(mirrorClip, mirrorMeta, 'mirror');
  assert.equal(solved.missingObjectReference, true);

  const referenced = { ...mirrorClip, referenceNamespace: 1, referenceName: 'mirror' };
  assert.equal(computeSims4ObjectPlacement(referenced, mirrorMeta, 'mirror').missingObjectReference, undefined);
});
