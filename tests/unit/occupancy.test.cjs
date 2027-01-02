const { describe, it } = require('node:test');
const assert = require('node:assert/strict');
const { load } = require('../support/load-ts.cjs');

function fixture() {
    const ids = Array.from({ length: 12 }, (_, i) => `npc-${i}`);
    const slots = Array.from({ length: 12 }, (_, i) => ({ slotId: `seat-${i}`, offset: [100, 0, 100] }));
    const objects = { living: { id: 'living', position: [100, 0, 100], slots }, outside: { id: 'outside', position: [100, 0, -100], slots: [{ slotId: 'use', offset: [100, 0, -100] }] } };
    objects.corridor = { id: 'corridor', position: [250, 0, 550], slots: slots.map(slot => ({ ...slot, offset: [250, 0, 550] })) };
    for (const id of ['toilet', 'vasque-sdb', 'sdb-closet', 'shower', 'storage-box']) objects[id] = { id, position: [100, 0, 550], slots: [{ slotId: 'use', offset: [100, 0, 550], approachOffset: [250, 0, 550] }] };
    const camera = { positions: {} }, store = { activeCharacterId: 'player', furniture: { bedDouble: false }, extraStates: {} };
    const movingFurniture = new Set();
    const module = load('src/features/scene/sims4/reservations/reservationHandler.ts', {
        '../autonomy/simInfo': require('../../src/features/scene/sims4/autonomy/simInfo.ts'),
        '../objects/definitionManager': { getDefinedObject: id => objects[id], getObjectDefinition: id => objects[id] },
        '../../cameraState': { cameraState: camera }, '../../characterConfig': { CHARACTERS: [...ids, 'player', 'ybot'].map(id => ({ id })) },
        '../../store/useSceneStore': { useSceneStore: { getState: () => store } },
        '../../furniturePositions': { movingFurniture },
        '../../positionState': { positionState: {} },
        '../../wallData': { BATH_WEST_WALL: -10, BATH_EAST_WALL: 195, BATH_NORTH_WALL: 465, ROOM_NORTH_WALL: 0, ROOM_SOUTH_WALL: 400, ROOM_EAST_WALL: 316, CORRIDOR_WEST_WALL: 200, CORRIDOR_EAST_WALL: 316, CORRIDOR_NORTH_WALL: 410, WALL_H: 250, DiagWall: { A: { x: 0, z: 700 }, slope: -0.2 } },
    });
    return { ids, camera, store, objects, movingFurniture, ...module, manager: module.ReservationHandler };
}

it('interdit de réserver lits bureaux et chaise pendant leur déplacement', () => {
    const { manager, movingFurniture } = fixture();
    for (const [key, ids] of [['bed-west-position', ['bed-west', 'bed-double']], ['bed-east-position', ['bed-east', 'bed-double']],
        ['desk1-position', ['desk-bollsidan-1']], ['desk2-position', ['desk-bollsidan-2']], ['smorkull-position', ['chair-office']]]) {
        movingFurniture.add(key);
        for (const id of ids) assert.equal(manager.canUseObject(id, 'npc-0'), false);
        assert(manager.canUseObject('outside', 'npc-0'));
        movingFurniture.clear();
        for (const id of ids) assert(manager.canUseObject(id, 'npc-0'));
    }
});

it('autorise les Sims du Studio sur un objet sans propriétaire exclusif', () => {
    const { manager } = fixture();
    for (const id of Object.keys(require('../../src/features/scene/sims4/autonomy/simInfo.ts').SIMS_LABELS)) assert(manager.canUseObject('outside', id));
});

it('bloque les nouvelles arrivées dès la commande, avant le premier rendu du nouveau lit', () => {
    const { manager, store } = fixture();
    store.furniture.bedDouble = true;
    for (const id of ['bed-west', 'bed-east', 'bed-double', 'desk-bollsidan-2', 'chair-office']) {
        assert.equal(manager.canUseObject(id, 'npc-0'), false);
    }
    assert(manager.canUseObject('outside', 'npc-0'));
});

it('exclut réciproquement les objets et slots d’un groupe, puis les libère', () => {
    const { manager, objects } = fixture();
    for (const group of ['kallax-ne', 'kallax-se', 'kallax-nw', 'kallax-cuisine']) {
        for (const suffix of ['a', 'b']) objects[`${group}-${suffix}`] = {
            id: `${group}-${suffix}`, exclusiveGroup: group, position: [100, 0, -100],
            slots: [{ slotId: 'first' }, { slotId: 'second' }],
        };
    }
    for (const group of ['kallax-ne', 'kallax-se', 'kallax-nw', 'kallax-cuisine']) {
        for (const suffix of ['a', 'b']) {
            const owner = `${group}-${suffix}`, other = `${group}-${suffix === 'a' ? 'b' : 'a'}`;
            assert(manager.claimSlot(owner, 'first', 'npc-0'));
            for (const id of [owner, other]) {
                assert.equal(manager.getOccupant(id, 'second', 'npc-1'), 'npc-0');
                assert.equal(manager.claimSlot(id, 'second', 'npc-1'), false);
                assert.equal(manager.getAvailableSlot(id, 'npc-1'), null);
                assert(manager.isObjectFullyOccupied(id, 'npc-1'));
                assert.equal(manager.isSlotOccupied(id, 'second', 'npc-0'), false);
            }
            assert(manager.claimSlot('outside', 'use', 'npc-1'), 'Les autres groupes restent accessibles');
            manager.releaseAllForCharacter('npc-1');
            manager.releaseSlot(owner, 'first', 'npc-0');
            assert(manager.claimSlot(other, 'second', 'npc-1'));
            manager.releaseAllForCharacter('npc-1');
            assert(manager.claimSlot(owner, 'first', 'npc-0'));
            manager.releaseAllForCharacter('npc-0');
        }
    }
});

describe('Capacité des pièces', () => {
    it('décrit les mêmes intérieurs pour les détours et le comptage des occupants', () => {
        const { isInRoom, ROOM_FOOTPRINTS } = fixture();
        const { pointInRing } = require('../../src/features/scene/sims4/routing/geometry.ts');
        for (const room of ['living', 'bathroom', 'corridor']) {
            for (const point of [{ x: 100, z: 100 }, { x: 100, z: 430 }, { x: 100, z: 550 }, { x: 250, z: 550 }, { x: -100, z: -100 }])
                assert.equal(pointInRing(point, ROOM_FOOTPRINTS[room]), isInRoom(room, point));
        }
    });
    it('limite le couloir à trois présences ou arrivées, joueur et Ybot inclus', () => {
        const { ids, camera, manager, ROOM_CAPACITIES } = fixture();
        assert.equal(ROOM_CAPACITIES.corridor, 3);
        camera.positions.player = camera.positions.robin = { x: 250, y: 0, z: 550 };
        assert(manager.claimSlot('corridor', 'seat-0', 'ybot'));
        assert(manager.claimSlot('corridor', 'seat-1', ids[0]));
        assert.equal(manager.hasRoomCapacity('corridor', ids[1]), false);
        assert.equal(manager.getAvailableSlot('corridor', ids[1]), null);
        assert.equal(manager.isObjectFullyOccupied('corridor', ids[1]), true);
        assert.equal(manager.claimSlot('corridor', 'seat-2', ids[1]), false);
        camera.positions.ybot = { x: 250, y: 0, z: 550 };
        assert.equal(manager.getRoomOccupants('corridor').size, 3, 'An arrival and its reservation count once; animals are excluded');
        manager.releaseAllForCharacter('ybot');
        assert.equal(manager.hasRoomCapacity('corridor', ids[1]), false, 'The place remains occupied until departure');
        camera.positions.ybot.z = 350;
        assert.equal(manager.hasRoomCapacity('corridor', ids[1], ids[2]), false, 'A duo needs two available places');
        assert(manager.claimSlot('corridor', 'seat-2', ids[1]));
    });

    it('délimite le couloir intérieur sans compter séjour, salle de bains ni passage extérieur', () => {
        const { isInRoom } = fixture();
        for (const point of [{ x: 250, z: 430 }, { x: 250, z: 550 }]) assert(isInRoom('corridor', point));
        for (const point of [{ x: 250, z: 350 }, { x: 100, z: 550 }, { x: 330, z: 550 }, { x: 250, z: 660 }, { x: 250, y: 2500, z: 550 }]) assert.equal(isInRoom('corridor', point), false);
    });

    it('réserve dix places au séjour et refuse une onzième arrivée', () => {
        const { ids, manager, ROOM_CAPACITIES } = fixture();
        assert.equal(ROOM_CAPACITIES.living, 10);
        for (let i = 0; i < 10; i++) assert(manager.claimSlot('living', `seat-${i}`, ids[i]));
        assert.equal(manager.getRoomOccupants('living').size, 10);
        assert.equal(manager.claimSlot('living', 'seat-10', ids[10]), false);
        assert.equal(manager.getAvailableSlot('living', ids[10]), null);
        assert.equal(manager.isObjectFullyOccupied('living', ids[10]), true);
        assert(manager.getOccupant('living', 'seat-8', ids[10]));
        assert(manager.claimSlot('outside', 'use', ids[10]), 'A full living room must not prevent outdoor activities');
        manager.releaseAllForCharacter(ids[0]);
        assert(manager.claimSlot('living', 'seat-10', ids[10]), 'A released reservation must admit the next NPC');
    });

    it('compte les présences réelles et ne libère la place qu’après le départ', () => {
        const { ids, camera, manager } = fixture();
        for (let i = 0; i < 10; i++) camera.positions[ids[i]] = { x: 100, y: 0, z: 100 };
        assert.equal(manager.hasRoomCapacity('living', ids[10]), false);
        assert(manager.claimSlot('living', 'seat-0', ids[0]), 'An occupant can change activity within the same room');
        assert.equal(manager.getRoomOccupants('living').size, 10, 'Presence and reservation must not double-count an NPC');
        manager.releaseAllForCharacter(ids[0]);
        assert.equal(manager.hasRoomCapacity('living', ids[10]), false, 'Releasing an activity does not teleport its occupant outside');
        camera.positions[ids[0]].z = -100;
        assert(manager.hasRoomCapacity('living', ids[10]));
    });

    it('exclut le joueur et les animaux du plafond des PNJ', () => {
        const { ids, camera, manager } = fixture();
        camera.positions.player = camera.positions.robin = { x: 100, y: 0, z: 100 };
        for (let i = 0; i < 10; i++) assert(manager.claimSlot('living', `seat-${i}`, ids[i]));
        assert(manager.claimSlot('living', 'seat-10', 'player'));
        assert(manager.hasRoomCapacity('living', 'robin'), 'Animals do not consume NPC places');
        assert.equal(manager.getRoomOccupants('living').size, 10);
        assert.equal(manager.hasRoomCapacity('living', ids[10]), false);
    });

    it('réserve la capacité des deux partenaires avant de lancer un duo', () => {
        const { ids, manager } = fixture();
        for (let i = 0; i < 9; i++) assert(manager.claimSlot('living', `seat-${i}`, ids[i]));
        assert.equal(manager.hasRoomCapacity('living', ids[9], ids[10]), false);
        assert(manager.hasRoomCapacity('living', ids[0], ids[9]), 'An existing occupant only needs one additional place for their partner');
        assert(manager.hasRoomCapacity('living', 'player', ids[9]));
    });

    it('inclut la cuisine et exclut le couloir, les voisins, le jardin et les chutes en hauteur', () => {
        const { isInRoom } = fixture();
        assert(isInRoom('living', { x: 100, z: 100 }));
        assert(isInRoom('living', { x: 100, z: 430 }));
        for (const point of [{ x: 250, z: 430 }, { x: -100, z: 200 }, { x: 100, z: -100 }, { x: 100, z: 550 }, { x: 100, y: 2500, z: 100 }]) assert.equal(isInRoom('living', point), false);
    });

    it('conserve la limite de quatre personnages dans la salle de bains', () => {
        const { ids, manager, ROOM_CAPACITIES } = fixture();
        assert.equal(ROOM_CAPACITIES.bathroom, 4);
        for (const [i, objectId] of ['toilet', 'vasque-sdb', 'sdb-closet', 'shower'].entries()) assert(manager.claimSlot(objectId, 'use', ids[i]));
        assert.equal(manager.claimSlot('storage-box', 'use', ids[4]), false);
        manager.releaseAllForCharacter(ids[0]);
        assert(manager.claimSlot('storage-box', 'use', ids[4]));
    });

    it('compte les passages, le joueur et Ybot dans la salle de bains, même sans activité', () => {
        const { ids, camera, manager } = fixture();
        for (const id of ['player', 'ybot', ids[0], ids[1]]) camera.positions[id] = { x: 100, y: 0, z: 550 };
        camera.positions.robin = { x: 100, y: 0, z: 550 };
        assert.equal(manager.getRoomOccupants('bathroom').size, 4);
        assert.equal(manager.hasRoomCapacity('bathroom', ids[2]), false);
        assert.equal(manager.getAvailableSlot('storage-box', ids[2]), null);
        assert.equal(manager.isObjectFullyOccupied('storage-box', ids[2]), true);
        assert.equal(manager.claimSlot('shower', 'use', ids[2]), false);
        assert(manager.claimSlot('storage-box', 'use', 'ybot'), 'An existing occupant may change activity');
        manager.releaseAllForCharacter('ybot');
        assert.equal(manager.hasRoomCapacity('bathroom', ids[2]), false, 'Presence still consumes the place after releasing the activity');
        camera.positions.ybot.x = 250;
        assert(manager.claimSlot('storage-box', 'use', ids[2]), 'The place becomes available after departure');
        assert.equal(manager.getRoomOccupants('bathroom').size, 4, 'Incoming storage activity counts even with its approach in the corridor');
    });

    it('réserve les deux places du duo en salle de bains et exclut le couloir et le jardin', () => {
        const { ids, camera, manager, isInRoom } = fixture();
        for (const id of ids.slice(0, 3)) camera.positions[id] = { x: 100, y: 0, z: 550 };
        assert.equal(manager.hasRoomCapacity('bathroom', ids[3], 'ybot'), false);
        assert(manager.hasRoomCapacity('bathroom', ids[0], 'ybot'));
        assert(isInRoom('bathroom', { x: 100, z: 550 }));
        for (const point of [{ x: 250, z: 550 }, { x: 100, z: 430 }, { x: -100, z: 550 }, { x: 100, z: 690 }, { x: 100, y: 2500, z: 550 }]) assert.equal(isInRoom('bathroom', point), false);
    });
});

it('réserve le bureau à un seul Sim et ne lui impose aucune marche après utilisation', () => {
    const { objects, manager, ids } = fixture();
    const desk = load('src/features/scene/sims4/objects/definitionManager.ts', {}, source => {
        const deskStart = source.indexOf("  'desk-bollsidan-2': {");
        const deskEnd = source.indexOf('// ── JARDIN (MEUBLES 3D)', deskStart);
        assert(deskStart > 0 && deskEnd > deskStart);
        return `export const desk = ({${source.slice(deskStart, deskEnd)}})['desk-bollsidan-2'];`;
    }).desk;
    objects[desk.id] = { ...desk, position: [100, 0, 100] };
    const { buildSlotSequence } = load('src/features/scene/sims4/interactions/slotSequence.ts', {
        './affordancePools': { getAffordancePool: () => undefined },
        '../reservations/reservationHandler': { ReservationHandler: manager },
        './slotInteractions': { getSlotAnimation: slot => slot.animation, getSlotDuration: slot => slot.duration },
        '../objects/definitionManager': { getObjectDefinition: id => objects[id] },
        '../../items/bathroomStorage': { BATHROOM_STORAGE_ITEMS: [] },
        '../../items/dronaStorage': { DRONA_SPECIAL_ITEMS: [] },
        '../../items/kallaxCuisineDrona': { KITCHEN_DRONA_ITEMS: [] },
        '../../items/kallaxSeDrona': { DRONA_SE_ITEMS: [] },
        '../../wallData': { ROOM_W: 316 },
        './objectHooks': { buildClosetDoorSequence: () => [], CLOSET_DOOR_KEYS: new Set(), isKitchenPreparedObject: () => false },
    });
    const slot = 'work-standing';
    const route = buildSlotSequence(desk.id, slot, ids[0]);
    assert.deepEqual(route.map(step => step.type), ['USE_OBJECT']);
    assert.equal(route[0].slotId, slot);
    assert.equal(desk.exclusive, true);
    assert(manager.claimSlot(desk.id, slot, ids[0]));
    assert.equal(manager.claimSlot(desk.id, slot, ids[1]), false);
    assert.equal(manager.getAvailableSlot(desk.id, ids[1]), null);
    manager.releaseAllForCharacter(ids[0]);
    assert(manager.claimSlot(desk.id, slot, ids[1]));
});
