import { SIMS_TABLE_IDS, SIMS_TABLES, TABLE_SEATS } from '../simsDining';
import { SmartObjectDef, SmartObjectCategory, AgentInstruction, ResolvedSmartObject } from './aiTypes';
import { OccupancyManager } from './occupancyManager';
import { getObjectTransform } from '../objectTransforms';
import { DUO_ANIMATIONS, getAllDuoAnimationIds } from '../animations/duoAnimations';
import { INTERX_DUO_ANIMATIONS } from '../animations/interxManifest';
import { DOOR_CONFIGS, HUMAN_BODY_RADIUS } from '../doorObstacles';
import { BATH_WEST_WALL, BATH_EAST_WALL, BATH_NORTH_WALL, CORRIDOR_NORTH_WALL, KITCHEN_WEST_WALL, DiagWall, ROOM_D, ROOM_W, pNorth } from '../wallData';
import { TOILET_HINGE_DURATION } from '../items/toiletAnimation';
import { TOILET_BOWL_CENTER, TOILET_D } from '../items/Toilet';
import { NINJA_DOOR_DURATION } from '../items/NinjaSP101';
import { FREEZER_DOOR_DURATION } from '../items/Freezer';
import { FRIDGE_DOOR_DURATION, FRIDGE_CRISPER_DURATION } from '../items/Fridge';
import { DRONA_CATCHALL_POSITION } from '../items/kallaxNeDrona';
import { DRONA_SE_ITEMS, KALLAX_SE_DRONA_POSITIONS } from '../items/kallaxSeDrona';
import { DRONA_SPECIAL_ITEMS } from '../items/dronaStorage';
import { getAnimationDef } from '../animations/animationResolver';
import { positionState } from '../positionState';
import { DOUBLE_BED_POSITIONS, SINGLE_BED_POSITIONS, BED_FRAME_WIDTH, BED_FRAME_LENGTH } from '../furniturePositions';
import { BATHROOM_STORAGE_ITEMS, BATHROOM_BOX_APPROACH } from '../items/bathroomStorage';
import { KITCHEN_DRONA_ITEMS, KALLAX_CUISINE_DRONA_POSITIONS } from '../items/kallaxCuisineDrona';
import { BATHTUB } from '../bathtubData';
import { TV_POSITION } from '../tvData';
import { EXTERIOR_GROUND } from '../environmentData';

import { HOME_TASKS, type HomeRoom } from './lifeHousekeeping';

export const CLOSET_DOOR_DURATION = 0.8;

// Align Z with pick-laundry: closet centre (7 cm rail depth), then 35 cm in front.
const showerDoor = DOOR_CONFIGS.shower;
const SHOWER_APPROACH: [number, number, number] = [
  showerDoor.pivot.x + showerDoor.closedDir.x * (showerDoor.length + HUMAN_BODY_RADIUS + showerDoor.margin),
  0,
  pNorth('shower-ne') + 7 / 2 - 35,
];

// At 90°, p2 starts in the chest-bench; date_bearhug's walk crosses the fence and garden furniture.
const INYEONG_CHA_DUO_IDS = ['slow_dance', 'eye_to_eye', 'farewell_kiss', 'kiss_man_woman', 'kiss', 'pop_dance', 'energetic_dance'];
const INTERX_MASSAGE_DUO_IDS = INTERX_DUO_ANIMATIONS.filter(duo => duo.tags?.some(tag => tag.startsWith('massage-'))).map(duo => duo.id);
const INTERX_AFFECTION_DUO_IDS = INTERX_DUO_ANIMATIONS.filter(duo => duo.tags?.some(tag => [
  'hug', 'kiss-on-cheek', 'pat-on-cheek', 'touch-head', 'imitate',
  'massage-shoulder', 'carry-back', 'posing', 'pat-on-back',
].includes(tag))).map(duo => duo.id);

/**
 * SMART_OBJECTS — Registre des objets intelligents avec affordances (Sims-like).
 * Chaque meuble déclare ses slots d'interaction, ses animations, ses positions et ses orientations.
 */
const diagonalZ = (x: number) => DiagWall.A.z + (x - DiagWall.A.x) * DiagWall.slope;
const bathX = (BATH_WEST_WALL + BATH_EAST_WALL) / 2, corridorX = (BATH_EAST_WALL + ROOM_W) / 2;
const floorCenters: Record<HomeRoom, [number, number, number]> = {
  living: [ROOM_W / 2, 0, ROOM_D / 2], bathroom: [bathX, 0, (BATH_NORTH_WALL + diagonalZ(bathX)) / 2],
  corridor: [corridorX, 0, (CORRIDOR_NORTH_WALL + diagonalZ(corridorX)) / 2], garden: BATHTUB.position,
};
const BED_SEAT_EDGE = (BED_FRAME_WIDTH - HUMAN_BODY_RADIUS) / 2;
const BED_SEAT_TRANSITIONS = { entryAnimation: 'stand-to-sit', exitAnimation: 'sit-to-stand' };

export const SMART_OBJECTS: Record<string, SmartObjectDef> = {
  ...Object.fromEntries(Object.values(HOME_TASKS).filter(task => task.slotId === 'sweep').map(task => [task.objectId, {
    id: task.objectId, name: task.label, category: 'hygiene', position: floorCenters[task.room],
    slots: [{ slotId: task.slotId, name: task.label, animationsRandom: ['sweeping-floor', 'cmu-sweep-floor-alt'] }],
  }])),
  'tv-view': {
    id: 'tv-view', name: 'Regarder la télé', category: 'appliance',
    exclusiveGroup: 'desk-tv-standing',
    position: [ROOM_W / 2, 0, TV_POSITION[2]],
    slots: [{ slotId: 'watch', name: 'Regarder la télé', rotY: Math.PI / 2, animation: 'looking', triggerEventKey: 'tv-toggle', triggerEventValue: true }],
  },
  'garden-conversation': {
    id: 'garden-conversation', name: 'Discussion au jardin', category: 'outdoor', position: [150, 0, -250],
    slots: [{ slotId: 'chat', name: 'Discuter', offset: [150, 0, -250], isDuo: true,
      duoPool: ['conversation', 'interx-g022t008a029r019', 'interx-g041t009a029r008'], duoCount: 1 }],
  },
  // ── LITS ───────────────────────────────────────────────────────────────────
  'bed-arrangement': {
    id: 'bed-arrangement', name: 'Préparer les lits', category: 'storage', exclusive: true,
    position: [ROOM_W / 2, 0, Math.max(SINGLE_BED_POSITIONS.west.z, SINGLE_BED_POSITIONS.east.z) + BED_FRAME_LENGTH / 2 + HUMAN_BODY_RADIUS * 2],
    slots: [
      { slotId: 'double', name: 'Préparer le lit double', animation: 'lifting', triggerEventKey: 'bed-double', triggerEventValue: true },
      { slotId: 'single', name: 'Ranger en lits simples', animation: 'lifting', triggerEventKey: 'bed-double', triggerEventValue: false },
    ],
  },
  'bed-double': {
    id: 'bed-double',
    name: 'Lit Utåker Double',
    category: 'bed',
    itemId: 'bed-double',
    slots: [
      ...['north', 'middle', 'south'].map((side, index) => ({
        slotId: `seat-${side}`,
        name: `S’asseoir au bord libre (${['Nord', 'Milieu', 'Sud'][index]})`,
        relative: true,
        offset: [(1 - index) * BED_FRAME_LENGTH / 3, 0, 0] as [number, number, number],
        ...BED_SEAT_TRANSITIONS,
        animationsRandom: 'seated-front',
      })),
      ...Array.from({ length: 3 }, (_, i) => ({
        slotId: `lie-down-length-${i + 1}`,
        name: `Dormir dans la longueur (${['Gauche', 'Milieu', 'Droite'][i]})`,
        excludes: ['seat-north', 'seat-middle', 'seat-south'],
        relative: true,
        offset: [0, 45, 2 * BED_FRAME_WIDTH * (i - 1) / 3] as [number, number, number],
        approachOffset: [-BED_FRAME_LENGTH / 2 - HUMAN_BODY_RADIUS, 0, 2 * BED_FRAME_WIDTH * (i - 1) / 3] as [number, number, number],
        rotY: Math.PI / 2,
        animationsRandom: 'sleep',
      })),
    ]
  },
  'bed-west': {
    id: 'bed-west',
    name: 'Lit Utåker Ouest (Principal)',
    category: 'bed',
    itemId: 'bed-west',
    position: [74, 0, 151.5],
    rotationY: Math.PI / 2,
    slots: [
      {
        slotId: 'seat-north',
        name: 'S\'asseoir (Nord)',
        offset: [71.5, 0, BED_SEAT_EDGE],
        ...BED_SEAT_TRANSITIONS,
        approachOffset: [71.5, 0, 40 + HUMAN_BODY_RADIUS],
        animationsRandom: 'seated-front',
      },
      {
        slotId: 'seat-middle',
        name: 'S\'asseoir (Milieu)',
        offset: [1.5, 0, BED_SEAT_EDGE],
        ...BED_SEAT_TRANSITIONS,
        approachOffset: [1.5, 0, 40 + HUMAN_BODY_RADIUS],
        animationsRandom: 'seated-front',
      },
      {
        slotId: 'seat-south',
        name: 'S\'asseoir (Sud)',
        offset: [-68.5, 0, BED_SEAT_EDGE],
        ...BED_SEAT_TRANSITIONS,
        approachOffset: [-68.5, 0, 40 + HUMAN_BODY_RADIUS],
        animationsRandom: 'seated-front',
      },
      {
        slotId: 'lie-down',
        excludes: ['seat-north', 'seat-middle', 'seat-south'],
        name: 'Dormir couché',
        offset: [1.5, 45, 0],
        approachOffset: [1.5, 0, 40 + HUMAN_BODY_RADIUS],
        animationsRandom: 'sleep',
        rotY: Math.PI / 2,
      }
    ]
  },
  'bed-east': {
    id: 'bed-east',
    name: 'Lit Utåker Est (Secondaire)',
    category: 'bed',
    itemId: 'bed-east',
    position: [270, 0, 190],
    rotationY: Math.PI / 2,
    slots: [
      {
        slotId: 'seat-north',
        name: 'S\'asseoir (Nord)',
        offset: [70, 0, -BED_SEAT_EDGE],
        ...BED_SEAT_TRANSITIONS,
        approachOffset: [70, 0, -40 - HUMAN_BODY_RADIUS],
        rotY: Math.PI,
        animationsRandom: 'seated-front',
      },
      {
        slotId: 'seat-middle',
        name: 'S\'asseoir (Milieu)',
        offset: [0, 0, -BED_SEAT_EDGE],
        ...BED_SEAT_TRANSITIONS,
        approachOffset: [0, 0, -40 - HUMAN_BODY_RADIUS],
        rotY: Math.PI,
        animationsRandom: 'seated-front',
      },
      {
        slotId: 'seat-south',
        name: 'S\'asseoir (Sud)',
        offset: [-70, 0, -BED_SEAT_EDGE],
        ...BED_SEAT_TRANSITIONS,
        approachOffset: [0, 0, -40 - HUMAN_BODY_RADIUS],
        rotY: Math.PI,
        animationsRandom: 'seated-front',
      },
      {
        slotId: 'lie-down',
        excludes: ['seat-north', 'seat-middle', 'seat-south'],
        name: 'Dormir couché',
        offset: [0, 45, 0],
        approachOffset: [0, 0, -40 - HUMAN_BODY_RADIUS],
        animationsRandom: 'sleep',
        rotY: Math.PI / 2,
      }
    ]
  },

  // ── BUREAUX & ASSISES TRAVAIL ──────────────────────────────────────────────
  'desk-bollsidan-1': {
    id: 'desk-bollsidan-1',
    name: 'Bureau Bollsidan 1',
    category: 'surface',
    itemId: 'desk-bollsidan-1',
    slots: [
      // {
      //   slotId: 'work-sitting',
      //   name: 'Travailler assis',
      //   arrival: 'approach',
      //   relative: true,
      //   offset: [0, 0, 60],
      //   rotY: Math.PI,
      //   animationsRandom: ['having-a-meeting-female', 'having-a-meeting-male'],
      // }
    ]
  },
  'chair-office': {
    id: 'chair-office',
    name: 'Chaise de Bureau',
    category: 'seating',
    itemId: 'chair-office',
    slots: [
      {
        slotId: 'sit',
        name: 'S\'asseoir',
        relative: true,
        offset: [0, 0, 0],
        approachOffset: [0, 0, 66 / 2 + HUMAN_BODY_RADIUS], // Devant la chaise (profondeur 66 cm).
        entryAnimation: 'stand-to-sit',
        exitAnimation: 'sit-to-stand',
        rotY: 0,
        animationsRandom: 'seated-front',
      }
    ]
  },
  'desk-bollsidan-2': {
    id: 'desk-bollsidan-2',
    exclusive: true,
    exclusiveGroup: 'desk-tv-standing',
    name: 'Bureau Bollsidan 2',
    category: 'surface',
    itemId: 'desk-bollsidan-2',
    slots: [
      {
        slotId: 'work-standing',
        arrival: 'approach',
        name: 'Travailler debout',
        relative: true,
        offset: [0, 0, -36],
        animationsRandom: 'standing-using-touchscreen-tablet',
        duration: 24,
        triggerEventKey: 'desk2-smart-action',
      }
    ]
  },

  // ── HYGIÈNE & SDB ─────────────────────────────────────────────────────────
  'toilet': {
    id: 'toilet',
    name: 'Toilettes WC',
    itemId: 'toilet',
    category: 'hygiene',
    exclusive: true,
    slots: [
      {
        slotId: 'use',
        name: 'Faire ses besoins',
        offset: [TOILET_BOWL_CENTER[0], 0, TOILET_BOWL_CENTER[2]],
        approachOffset: [TOILET_BOWL_CENTER[0], 0, TOILET_D / 2 + HUMAN_BODY_RADIUS],
        entryAnimation: 'stand-to-sit',
        exitAnimation: 'sit-to-stand',
        rotY: 0,
        animation: 'sit-idle',
        duration: 6.0,
      },
      {
        slotId: 'flush',
        name: 'Tirer la chasse',
        relative: false,
        offset: [50, 0, 550],
        rotY: Math.PI,
        animation: 'button-pushing',
        duration: 2.0,
        triggerEventKey: 'wc-flush'
      },
      { slotId: 'clean', name: 'Nettoyer les toilettes',
        offset: [TOILET_BOWL_CENTER[0], 0, TOILET_D / 2 + HUMAN_BODY_RADIUS], rotY: 0,
        animation: 'wiping-table', repeatCount: 3, repeatVariation: true }
    ]
  },
  'vasque-sdb': {
    id: 'vasque-sdb',
    name: 'Vasque Salle de bain',
    category: 'hygiene',
    exclusive: true,
    position: [116, 0, 540],
    slots: [
      {
        slotId: 'wash-hands',
        name: 'Se laver les mains',
        rotY: Math.PI,
        animation: 'fab-daily-life-wash-hands',
      },
      { slotId: 'clean', name: 'Nettoyer le lavabo', rotY: Math.PI, animation: 'wiping-table' },
      {
        slotId: 'brush-teeth',
        name: 'Se brosser les dents',
        rotY: Math.PI,
        animation: 'fab-daily-life-brush-teeth',
      },
      {
        slotId: 'shave-makeup',
        name: 'Se Raser / Maquiller',
        rotY: Math.PI,
        animation: 'fab-daily-life-comb-hair',
      }
    ]
  },

  'shower': {
    id: 'shower',
    approachDoor: 'shower',
    name: 'Douche',
    category: 'hygiene',
    position: [25, 15, 645],
    slots: [
      {
        slotId: 'take-shower-1',
        name: 'Prendre une douche (Droite)',
        approachOffset: SHOWER_APPROACH,
        offset: [8, 15, 650],
        rotY: Math.PI / 2,
        animationsRandom: ['take-off-tshirt', 'fab-daily-life-wash-hands', 'decoupe-shower-short'],
        repeatCount: 4,
        repeatVariation: true,
      },
      {
        slotId: 'take-shower-2',
        name: 'Prendre une douche (Gauche)',
        approachOffset: SHOWER_APPROACH,
        offset: [42, 15, 660],
        rotY: -Math.PI / 2,
        animationsRandom: ['take-off-tshirt', 'fab-daily-life-wash-hands', 'decoupe-shower-short'],
        repeatCount: 4,
        repeatVariation: true,
      }
    ]
  },
  'sdb-closet': {
    id: 'sdb-closet',
    name: 'Placard Salle de bain',
    category: 'storage',
    itemId: 'sdb-closet',
    slots: [
      {
        slotId: 'pick-laundry',
        name: 'Faire la lessive',
        relative: true,
        offset: [-30, 0, -35], // 35 cm devant la porte de droite (collée à la douche)
        rotY: 0,
        animation: 'kit-1229-take-book-from-shelf-right-arm-01-poses',
        triggerEventKey: 'sdbClosetR',
      }
    ]
  },

  ...Object.fromEntries(Object.entries(KITCHEN_DRONA_ITEMS).map(([id, item]) => [id, {
    id, name: item.label, itemId: id, category: 'storage' as const,
    exclusiveGroup: 'kallax-cuisine',
    slots: [{
      slotId: 'pick-item', name: item.interaction, relative: true,
      arrival: (id === 'drona-kitchen-diy' || id === 'drona-kitchen-electronics') ? 'front' as const : 'approach' as const,
      approachWidth: (id === 'drona-kitchen-diy' || id === 'drona-kitchen-electronics') ? 33 : undefined,
      navigationOwner: 'kallax-cuisine',
      offset: [0, -KALLAX_CUISINE_DRONA_POSITIONS[item.index][1], id === 'drona-kitchen-diy' ? -65 : -50] as [number, number, number],
      rotY: 0, animation: 'take-book-shelf',
    }],
  }])),
  ...Object.fromEntries(Object.entries(BATHROOM_STORAGE_ITEMS).map(([id, item]) => [id, {
    id, name: item.label, itemId: id, category: 'storage' as const,
    slots: [{
      slotId: 'pick-item', name: item.kind === 'cabinet' ? 'Prendre un objet dans l’armoire' : 'Prendre un objet dans la Dröna',
      relative: true, arrival: 'approach' as const, navigationOwner: item.cabinetId,
      offset: [0, -item.position[1], item.kind === 'cabinet' ? 60 : -BATHROOM_BOX_APPROACH] as [number, number, number],
      rotY: item.kind === 'cabinet' ? Math.PI : 0, animation: 'take-book-shelf',
    }],
  }])),

  'bathtub-garden': {
    id: 'bathtub-garden',
    name: 'Baignoire Jardin',
    category: 'hygiene',
    position: BATHTUB.position,
    rotationY: BATHTUB.rotation[1],
    slots: [
      {
        slotId: 'native-bath',
        name: 'Prendre un bain',
        relative: true,
        // The native clip enters backwards from the foot end.
        offset: [0, 0, BATHTUB.length / 2],
        rotY: 0,
        animation: 'idle',
        excludes: ['center', 'west', 'east'],
      },
      {
        slotId: 'center',
        name: 'Se relaxer au centre',
        rotY: Math.PI / 4,
        animationsRandom: 'seated-front',
        duration: 30.0,
        excludes: ['native-bath'],
      },
      {
        slotId: 'west',
        name: 'Bain Côté Ouest',
        offset: [80, 0, -330],
        rotY: Math.PI / 4,
        animationsRandom: ['seated-front', 'interx-g056t005a026r007-p1', 'interx-g039t002a006r007-p1'],
        duration: 30.0,
        excludes: ['native-bath'],
      },
      {
        slotId: 'east',
        name: 'Bain Côté Est',
        offset: [160, 0, -270],
        rotY: Math.PI + Math.PI / 4,
        animationsRandom: 'seated-front',
        duration: 30.0,
        excludes: ['native-bath'],
      }
    ]
  },

  // ── CANAPÉS JARDIN ────────────────────────────────────────────────────────
  'sofa-garden-east': {
    id: 'sofa-garden-east',
    name: 'Canapé Jardin Est',
    category: 'seating',
    position: [270, 0, -110],
    rotationY: -Math.PI / 2,
    slots: [
      {
        slotId: 'seat-1',
        name: 'Place assise 1',
        offset: [270, 0, -80],
        approachOffset: [270 - 61 / 2 - HUMAN_BODY_RADIUS, 0, -80],
        entryAnimation: 'stand-to-sit',
        exitAnimation: 'sit-to-stand',
        rotY: - Math.PI / 2,
        animationsRandom: 'seated-front',
        excludes: ['lie-down', 'lounge'],
      },
      {
        slotId: 'seat-2',
        name: 'Place assise 2',
        offset: [270, 0, -140],
        approachOffset: [270 - 61 / 2 - HUMAN_BODY_RADIUS, 0, -140],
        entryAnimation: 'stand-to-sit',
        exitAnimation: 'sit-to-stand',
        rotY: - Math.PI / 2,
        animationsRandom: 'seated-front',
        excludes: ['lie-down', 'lounge'],
      },
      {
        slotId: 'lounge',
        name: 'Se détendre au centre',
        offset: [270, 0, -110],
        approachOffset: [270 - 61 / 2 - HUMAN_BODY_RADIUS, 0, -110],
        entryAnimation: 'stand-to-sit',
        exitAnimation: 'sit-to-stand',
        rotY: -Math.PI / 2,
        animationsRandom: 'seated-front',
        excludes: ['seat-1', 'seat-2', 'lie-down'],
      },
      {
        slotId: 'lie-down',
        name: 'Allongé',
        offset: [270, 48, -110],
        approachOffset: [270 - 61 / 2 - HUMAN_BODY_RADIUS, 0, -110],
        rotY: 0,
        animationsRandom: 'sitting-idle-1',
        excludes: ['seat-1', 'seat-2', 'lounge'],
      }
    ]
  },
  'sofa-garden-west': {
    id: 'sofa-garden-west',
    name: 'Canapé Jardin Ouest',
    category: 'seating',
    position: [100, 0, -80],
    rotationY: Math.PI / 2,
    slots: [
      {
        slotId: 'seat-1',
        name: 'Place assise 1',
        offset: [100, 0, -60],
        approachOffset: [100 + 60 / 2 + HUMAN_BODY_RADIUS, 0, -60],
        entryAnimation: 'stand-to-sit',
        exitAnimation: 'sit-to-stand',
        rotY: Math.PI / 2,
        animationsRandom: 'seated-front',
      },
      {
        slotId: 'seat-2',
        name: 'Place assise 2',
        offset: [100, 0, -100],
        approachOffset: [100 + 60 / 2 + HUMAN_BODY_RADIUS, 0, -100],
        entryAnimation: 'stand-to-sit',
        exitAnimation: 'sit-to-stand',
        rotY: Math.PI / 2,
        animationsRandom: 'seated-front',
      }
    ]
  },

  // ── CUISINE & APPAREILS ───────────────────────────────────────────────────
  'cuisine-group': {
    id: 'cuisine-group',
    exclusive: true,
    exclusiveGroup: 'kallax-cuisine',
    name: 'Meuble Cuisine',
    category: 'surface',
    position: [80, 0, 370],
    slots: [
      {
        slotId: 'cook-oven',
        arrival: 'approach',
        navigationOwner: 'kallax-cuisine',
        name: 'Cuisiner Four',
        // Ninja : Kallax de profondeur 39 cm, four de profondeur 37 cm,
        // décalage local X = -8, rotation monde Y = PI/2 (façade vers +X).
        offset: [BATH_WEST_WALL + 39 / 2 + 37 / 2 + HUMAN_BODY_RADIUS, 0, ROOM_D - 75.5 / 2 - 8],
        rotY: -Math.PI / 2,
        animation: 'entering-code',
        triggerEventKey: 'ninja',
        triggerEventValue: true,
      },
      {
        slotId: 'cook-stove',
        name: 'Cuisiner Plaques',
        animation: 'cooking-stir-pan',
        duration: 15,
        repeatCount: 1,
        offset: [80, 0, ROOM_D - HUMAN_BODY_RADIUS],
        rotY: 0,
      },
      { slotId: 'clean-sink', name: 'Nettoyer l’évier',
        offset: [KITCHEN_WEST_WALL + 40 / 2, 0, ROOM_D - HUMAN_BODY_RADIUS], rotY: 0, animation: 'wiping-table' },
      { slotId: 'clean-counter', name: 'Nettoyer le plan de travail',
        offset: [KITCHEN_WEST_WALL + 40 + 60 / 2, 0, ROOM_D - HUMAN_BODY_RADIUS], rotY: 0, animation: 'wiping-table' },
      { slotId: 'wash-dishes', name: 'Faire la vaisselle',
        // Évier centré sur le caisson de 40 cm, devant le plan de travail.
        offset: [KITCHEN_WEST_WALL + 40 / 2, 0, ROOM_D - HUMAN_BODY_RADIUS], rotY: 0,
        animation: 'washing-dishes-sink', repeatCount: 1 },
    ]
  },
  ...Object.fromEntries(SIMS_TABLE_IDS.map(id => [id, {
    id, name: SIMS_TABLES[id].label, category: 'seating' as const,
    position: [...SIMS_TABLES[id].position] as [number, number, number],
    // Enter from the side of the chairs, then turn toward the table in the seated pose.
    slots: TABLE_SEATS.map(slot => ({ ...slot, rotY: Math.PI / 2 })),
  }])),
  'simsa-cabinet': {
    id: 'simsa-cabinet', name: 'Placard sous évier', category: 'surface', itemId: 'cuisine-group',
    exclusiveGroup: 'kallax-cuisine', ownerCharacterId: 'simsa',
    slots: [{ slotId: 'cup', name: 'Prendre une tasse', animation: 'idle', navigationOwner: 'cuisine-group' }],
  },
  'fridge': {
    id: 'fridge',
    name: 'Réfrigérateur LAGAN',
    category: 'appliance',
    itemId: 'fridge',
    slots: [
      {
        slotId: 'open-pick',
        name: 'Prendre un ingrédient',
        arrival: 'approach',
        relative: true,
        navigationOwner: 'cuisine-group',
        // Door depth (~30 cm), forward knee (~54 cm), and knee clearance.
        offset: [0, 0, -95],
        rotY: 0,
        animation: 'kneeling-inspecting',
      },
    ],
  },
  'freezer': {
    id: 'freezer',
    exclusiveGroup: 'kallax-se',
    name: 'Congélateur CHIQ',
    category: 'appliance',
    itemId: 'freezer',
    slots: [
      {
        slotId: 'open-pick',
        name: 'Prendre un ingrédient',
        navigationOwner: 'kallax-se',
        relative: true,
        offset: [85, 0, 0],
        rotY: -Math.PI / 2,
        animation: 'pick-fruit-3',
      }
    ]
  },

  // ── RANGEMENTS, KALLAX & COULOIR ──────────────────────────────────────────
  ...Object.fromEntries(Object.entries(DRONA_SE_ITEMS).map(([id, item]) => [id, {
    id, name: item.label, category: 'storage' as const, itemId: id,
    exclusiveGroup: 'kallax-se',
    slots: [{
      slotId: 'pick-item', name: id === 'drona-se-pyjama' ? 'Prendre un pyjama' : 'Prendre du linge de maison',
      relative: true, arrival: 'approach' as const, navigationOwner: 'kallax-se',
      offset: [0, -KALLAX_SE_DRONA_POSITIONS[item.index][1], -80] as [number, number, number],
      rotY: 0, animation: 'take-book-shelf',
    }],
  }])),
  ...Object.fromEntries(Object.entries(DRONA_SPECIAL_ITEMS).map(([id, item]) => [id, {
    id, name: item.label, category: 'storage' as const, itemId: id,
    exclusiveGroup: `kallax-${item.shelf}`,
    slots: [{
      slotId: 'pick-item', name: item.interaction, relative: true, arrival: 'approach' as const,
      navigationOwner: `kallax-${item.shelf}`,
      offset: [0, -item.position[1], -item.approach] as [number, number, number],
      rotY: 0, animation: 'take-book-shelf',
    }],
  }])),
  'drona-ne-catchall': {
    id: 'drona-ne-catchall',
    exclusiveGroup: 'kallax-ne',
    name: 'Dröna fourre-tout Nord-Est (droite)',
    category: 'storage',
    itemId: 'drona-ne-catchall',
    slots: [{
      slotId: 'pick-item',
      name: 'Prendre un objet dans le fourre-tout',
      relative: true,
      arrival: 'approach',
      navigationOwner: 'kallax-ne',
      offset: [0, -DRONA_CATCHALL_POSITION[1], -80],
      rotY: 0,
      animation: 'searching-files-high',
    }],
  },
  'kallax-ne': {
    id: 'kallax-ne',
    exclusiveGroup: 'kallax-ne',
    name: 'Kallax Nord-Est',
    category: 'storage',
    position: [240, 0, 38],
    slots: [
      {
        slotId: 'inspect',
        name: 'Prendre un livre sur étagère',
        rotY: Math.PI / 2,
        animation: 'take-book-shelf',
      }
    ]
  },
  'corridor-closet': {
    id: 'corridor-closet',
    name: 'Placard Couloir',
    category: 'storage',
    itemId: 'corridor-closet',
    slots: [
      {
        slotId: 'open-tidy',
        name: 'Ranger des affaires',
        relative: true,
        offset: [58, 0, 15], // Dans le couloir face aux étagères
        rotY: -Math.PI / 2,
        animation: 'entering-code',
        triggerEventKey: 'corrDoors',
      }
    ]
  },
  'mirror-south': {
    id: 'mirror-south',
    name: 'Miroir Sud',
    category: 'decor',
    position: [160, 0, 350],
    slots: [
      {
        slotId: 'admire',
        name: 'Se recoiffer devant le miroir',
        offset: [160, 0, 340],
        rotY: 0,
        animation: 'groom-hair-mirror',
        duration: 3.5,
      }
    ]
  },



  // ── EXTÉRIEUR & ESPACES JARDIN ─────────────────────────────────────────────
  'garden-fresh-air': {
    id: 'garden-fresh-air',
    name: 'Fond du Jardin',
    category: 'outdoor',
    position: [150, 0, -650],
    slots: [
      {
        slotId: 'breathe',
        name: 'Prendre l\'air au fond',
        offset: [150, 0, -600],
        rotY: 0,
        animationsRandom: 'dance',
        repeatCount: 2,
        repeatVariation: false,
      }
    ]
  },
  'building-b-corridor-end': {
    id: 'building-b-corridor-end',
    name: 'Couloir Bâtiment B (Bout)',
    category: 'outdoor',
    position: [650, 0, 600],
    slots: [
      {
        slotId: 'watchdog',
        name: 'Gardien',
        rotY: Math.PI / 2,
        animationsRandom: 'dance',
      },
      {
        slotId: 'visit',
        name: 'Attente couloir',
        rotY: Math.PI / 2,
        animation: 'texting-while-standing',
      },
    ]
  },
  'building-b-corridor': {
    id: 'building-b-corridor',
    name: 'Entrée Bâtiment B (Couloir)',
    category: 'outdoor',
    exclusive: true,
    position: [-350, 0, EXTERIOR_GROUND.z + EXTERIOR_GROUND.depth / 2 - HUMAN_BODY_RADIUS],
    slots: [
      {
        slotId: 'trash',
        name: 'Jeter les poubelles',
        rotY: Math.PI / 2,
        animationsRandom: 'dance',
      },
      {
        slotId: 'visit',
        name: 'Consulter son téléphone',
        rotY: Math.PI / 2,
        animation: 'texting-while-standing',
      }
    ]
  },
  'laundry-living': {
    id: 'laundry-living', name: 'Rangement du linge', category: 'storage',
    position: [175, 0, 120],
    slots: [{ slotId: 'sort', name: 'Ranger le linge', rotY: Math.PI }],
  },
  'building-b-garden': {
    id: 'building-b-garden',
    name: 'Entrée Cours Bâtiment B (Jardin)',
    category: 'outdoor',
    position: [-350, 0, -200],
    slots: [
      {
        slotId: 'laundromat',
        name: 'Faire la lessive',
        offset: [-300, 0, -200],
        rotY: Math.PI / 2,
      },
      {
        slotId: 'admire',
        name: 'Observer la cour',
        offset: [-300, 0, -200],
        rotY: Math.PI / 2,
        animationsRandom: 'dance',
      }
    ]
  },
  'west-neighbor-flat': {
    id: 'west-neighbor-flat',
    name: 'Studio voisin Ouest (Églantine)',
    category: 'outdoor',
    position: [-200, 0, 500],
    slots: [
      {
        slotId: 'yoga',
        name: 'Yoga',
        offset: [-160, 0, 500],
        animationsRandom: 'yoga',
        repeatCount: 6,
        repeatVariation: true,
      },
      {
        slotId: 'yoga-3',
        name: 'Yoga Terasse (Églantine)',
        offset: [-160, 0, 100],
        animationsRandom: 'yoga',
        repeatCount: 6,
        repeatVariation: true,
      },
      {
        slotId: 'yoga-2',
        name: 'Yoga 2',
        offset: [-160, 0, 300],
        animationsRandom: 'yoga',
        repeatCount: 6,
        repeatVariation: true,
      },
      {
        slotId: 'yoga-4',
        name: 'Yoga Ouest',
        offset: [-300, 0, 500],
        animationsRandom: 'yoga',
        repeatCount: 6,
        repeatVariation: true,
      },
      {
        slotId: 'yoga-5',
        name: 'Yoga Terasse (Églantine)',
        offset: [-300, 0, 100],
        animationsRandom: 'yoga',
        repeatCount: 6,
        repeatVariation: true,
      },
      {
        slotId: 'yoga-6',
        name: 'Yoga 2',
        offset: [-300, 0, 300],
        animationsRandom: 'yoga',
        repeatCount: 6,
        repeatVariation: true,
      },
      {
        slotId: 'yoga-7',
        name: 'Yoga 7',
        offset: [-200, 0, 700],
        animationsRandom: 'yoga',
        repeatCount: 6,
        repeatVariation: true,
      },
      {
        slotId: 'yoga-8',
        name: 'Yoga 8',
        offset: [-300, 0, 700],
        animationsRandom: 'yoga',
        repeatCount: 6,
        repeatVariation: true,
      },
    ]
  },
  'est-neighbor-flat': {
    id: 'est-neighbor-flat',
    name: 'Studio voisin Est (Damien)',
    category: 'outdoor',
    position: [500, 0, 100],
    slots: [
      {
        slotId: 'salsa-samba',
        name: 'Salsa Samba',
        animationsRandom: ['salsa', 'samba'],
        repeatCount: 6,
        repeatVariation: true,
      },
      {
        slotId: 'bachata-2',
        name: 'Bachata 2',
        offset: [500, 0, -300],
        animationsRandom: ['bachata'],
        repeatCount: 6,
        repeatVariation: true,
      },
      {
        slotId: 'combat-3',
        name: 'Combat 3',
        offset: [500, 0, -100],
        animationsRandom: 'combat',
        repeatCount: 6,
        repeatVariation: true,
      },
      {
        slotId: 'locomotion-4',
        name: 'Locomotion 4',
        offset: [400, 0, 100],
        animationsRandom: 'locomotion',
        repeatCount: 6,
        repeatVariation: true,
      },
      {
        slotId: 'interactions-5',
        name: 'Interactions 5',
        offset: [400, 0, -300],
        animationsRandom: 'interactions',
        repeatCount: 6,
        repeatVariation: true,
      },
      {
        slotId: 'poses-6',
        name: 'Poses 6',
        offset: [400, 0, -100],
        animationsRandom: 'poses-idles',
        repeatCount: 6,
        repeatVariation: true,
      },
      {
        slotId: 'hip-hop-breakdance',
        name: 'Hip-hop Breakdance',
        offset: [500, 0, 300],
        animationsRandom: ['hiphop', 'breakdance'],
        repeatCount: 6,
        repeatVariation: true,
      },
      {
        slotId: 'pnz',
        name: 'PNZ',
        offset: [400, 0, 300],
        animationsRandom: ['reggaeton', 'musical-theater', 'zumba', 'oriental'],
        repeatCount: 6,
        repeatVariation: true,
      },
    ]
  },
  'rain-dance': {
    id: 'rain-dance',
    name: 'Jardin Nord (Pluie)',
    category: 'dance',
    position: [0, 0, -430],
    rotationY: Math.PI / 2,
    slots: [
      {
        slotId: 'dance-in-rain',
        name: 'Danser sous la pluie',
        rotY: 0,
        animationsRandom: 'dance-from-npz',
        repeatCount: 4,
        repeatVariation: true,
      }
    ]
  },
  'duo-zone': {
    id: 'duo-zone',
    name: '✨ Scène Duo',
    category: 'outdoor',
    position: [-100, 0, -200],
    slots: [
      {
        slotId: 'duo-random',
        name: 'Session Duo Aléatoire',
        isDuo: true,
        offset: [-100, 0, -200],
        rotY: 0,
        get duoPool() {
          return getAllDuoAnimationIds();
        },
        duoCount: 3,
      }
    ]
  },
  'hugs-point': {
    id: 'hugs-point',
    get exclusiveGroup() { return positionState['bed-double']?.idx === 1 ? 'interx-garden' : undefined; },
    name: '💖 Point Câlins',
    category: 'decor',
    position: [180, 0, 200],
    slots: [
      {
        slotId: 'hugs-trio',
        name: 'Enchaîner 3 Câlins & Baisers',
        isDuo: true,
        rotY: 0,
        duoPool: ['pop_dance', 'eye_to_eye', 'kiss_man_woman', 'kiss'],
        duoCount: 3,
      }
    ]
  },
  'interx-affection-point': {
    id: 'interx-affection-point',
    get exclusiveGroup() { return positionState['bed-double']?.idx === 1 ? 'interx-garden' : undefined; },
    name: '🫂 Point Duo Inter-X',
    category: 'decor',
    position: [180, 0, 100],
    slots: [{
      slotId: 'interx-random',
      name: 'Jouer un duo Inter-X aléatoire',
      isDuo: true,
      duoPool: INTERX_AFFECTION_DUO_IDS,
      duoCount: 1,
    }, { slotId: 'massage', name: 'Massage', isDuo: true, duoRole: 'roleB', duoPool: INTERX_MASSAGE_DUO_IDS, duoCount: 1 }],
  },
  'interx-affection-sequence-point': {
    id: 'interx-affection-sequence-point',
    name: '🫂 Point Duo Inter-X ×10',
    category: 'outdoor',
    position: [0, 0, -250],
    slots: [{
      slotId: 'interx-random-10',
      name: 'Enchaîner 10 duos Inter-X aléatoires',
      isDuo: true,
      duoPool: INTERX_AFFECTION_DUO_IDS,
      duoCount: 10,
    }],
  },
  'interx-affection-garden-point': {
    id: 'interx-affection-garden-point',
    exclusiveGroup: 'interx-garden',
    name: '🫂 Point Duo Inter-X Jardin',
    category: 'outdoor',
    position: [150, 0, -200],
    slots: [{
      slotId: 'interx-random',
      name: 'Jouer un duo Inter-X aléatoire',
      isDuo: true,
      duoPool: INTERX_AFFECTION_DUO_IDS,
      duoCount: 1,
    }, { slotId: 'massage', name: 'Massage', isDuo: true, duoRole: 'roleB', duoPool: INTERX_MASSAGE_DUO_IDS, duoCount: 1 }],
  },
  'inyeong-cha-hugs-point': {
    id: 'inyeong-cha-hugs-point',
    name: '💖 Point Câlins Inyeong-Cha',
    category: 'decor',
    position: [200, 0, -400],
    rotationY: Math.PI / 2,
    slots: [
      {
        slotId: 'hugs-6',
        name: 'Enchaîner 3 Câlins & Baisers',
        isDuo: true,
        duoPool: INYEONG_CHA_DUO_IDS,
        duoCount: 6,
      }
    ]
  },
  'combat-point': {
    id: 'combat-point',
    name: '🥋 Zone de Combat',
    category: 'outdoor',
    position: [500, 0, 700],
    slots: [
      {
        slotId: 'combat-session',
        name: 'Duo Combat Aléatoire',
        isDuo: true,
        rotY: 0,
        duoPool: DUO_ANIMATIONS.filter(def => def.isCombat).map(def => def.id),
        duoCount: 3,
      }
    ]
  },

  // ── POINTS DE DANSE (SALON & SDB) ──────────────────────────────────────────
  // 'dance-bed-west-north': {
  //   id: 'dance-bed-west-north',
  //   name: 'Danse (Lit Ouest Nord)',
  //   category: 'dance',
  //   position: [150, 0, 80],
  //   slots: [
  //     {
  //       slotId: 'dance',
  //       name: 'Danse devant Lit Ouest (Nord)',
  //       rotY: Math.PI / 2,
  //       animationsRandom: 'dance-tight',
  //     }
  //   ]
  // },
  // 'dance-bed-west-mid': {
  //   id: 'dance-bed-west-mid',
  //   name: 'Danse (Lit Ouest Milieu)',
  //   category: 'dance',
  //   position: [150, 0, 150],
  //   slots: [
  //     {
  //       slotId: 'dance',
  //       name: 'Danse devant Lit Ouest (Milieu)',
  //       rotY: Math.PI / 2,
  //       animationsRandom: 'dance-tight',
  //     }
  //   ]
  // },
  // 'dance-bed-west-south': {
  //   id: 'dance-bed-west-south',
  //   name: 'Danse (Lit Ouest Sud)',
  //   category: 'dance',
  //   position: [140, 0, 220],
  //   slots: [
  //     {
  //       slotId: 'dance',
  //       name: 'Danse devant Lit Ouest (Sud)',
  //       rotY: Math.PI / 2,
  //       animationsRandom: 'dance-tight',
  //     }
  //   ]
  // },
  'dance-bed-east-north': {
    id: 'dance-bed-east-north',
    name: 'Danse (Lit Est Nord)',
    category: 'dance',
    position: [175, 0, 120],
    slots: [
      {
        slotId: 'dance',
        name: 'Danse devant Lit Est (Nord)',
        rotY: -Math.PI / 2,
        animationsRandom: 'dance-tight',
      }
    ]
  },
  // 'dance-bed-east-mid': {
  //   id: 'dance-bed-east-mid',
  //   name: 'Danse (Lit Est Milieu)',
  //   category: 'dance',
  //   position: [195, 0, 190],
  //   slots: [
  //     {
  //       slotId: 'dance',
  //       name: 'Danse devant Lit Est (Milieu)',
  //       rotY: -Math.PI / 2,
  //       animationsRandom: 'dance-tight',
  //     }
  //   ]
  // },
  // 'dance-bed-east-south': {
  //   id: 'dance-bed-east-south',
  //   name: 'Danse (Lit Est Sud)',
  //   category: 'dance',
  //   position: [195, 0, 260],
  //   slots: [
  //     {
  //       slotId: 'dance',
  //       name: 'Danse devant Lit Est (Sud)',
  //       rotY: -Math.PI / 2,
  //       animationsRandom: 'dance-tight',
  //       repeatCount: 4,
  //       repeatVariation: false,
  //     }
  //   ]
  // },
  // 'dance-chair-office': {
  //   id: 'dance-chair-office',
  //   name: 'Danse (Devant Chaise Bureau)',
  //   category: 'dance',
  //   position: [135, 0, 280],
  //   slots: [
  //     {
  //       slotId: 'dance',
  //       name: 'Danse devant Chaise Bureau',
  //       rotY: Math.PI / 2,
  //       animationsRandom: 'dance-tight',
  //       repeatCount: 4,
  //       repeatVariation: true,
  //     }
  //   ]
  // },
  'dance-mirror-south': {
    id: 'dance-mirror-south',
    name: 'Danse (Devant Miroir Sud)',
    category: 'dance',
    position: [160, 0, 290],
    slots: [
      {
        slotId: 'dance',
        name: 'Danse devant Miroir Sud',
        rotY: 0,
        animationsRandom: 'dance-tight',
      }
    ]
  },
  // 'dance-glass-door-right': {
  //   id: 'dance-glass-door-right',
  //   name: 'Danse (Devant Porte-fenêtre Droite)',
  //   category: 'dance',
  //   position: [215, 0, 50],
  //   slots: [
  //     {
  //       slotId: 'dance',
  //       name: 'Danse devant Porte-fenêtre Droite',
  //       offset: [215, 0, 50],
  //       rotY: Math.PI,
  //       animationsRandom: 'dance-tight',
  //       duration: 15.0,
  //     }
  //   ]
  // },
  // 'dance-bathroom': {
  //   id: 'dance-bathroom',
  //   name: 'Danse (Salle de Bain)',
  //   category: 'dance',
  //   position: [100, 0, 530],
  //   slots: [
  //     {
  //       slotId: 'dance',
  //       name: 'Danse dans la Salle de Bain',
  //       offset: [100, 0, 530],
  //       rotY: Math.PI,
  //       animationsRandom: 'dance-tight',
  //       duration: 15.0,
  //     }
  //   ]
  // }
};

/**
 * Utilitaires d'accès et de requêtage pour les Smart Objects
 */
export function getAllSmartObjects(): ResolvedSmartObject[] {
  return getAllSmartObjectIds()
    .map(id => getSmartObject(id))
    .filter((obj): obj is ResolvedSmartObject => Boolean(obj));
}

export function getAllSmartObjectIds(): string[] {
  const isDouble = positionState['bed-double']?.idx === 1;
  return Object.keys(SMART_OBJECTS).filter(id => id !== 'laundry-living').filter(id => id === 'bed-double' ? isDouble : (id !== 'bed-west' && id !== 'bed-east') || !isDouble);
}

export function getSmartObjectsByCategory(category: SmartObjectCategory): ResolvedSmartObject[] {
  return getAllSmartObjects().filter(obj => obj.category === category);
}

export function isDuoSlot(objectId?: string, slotId?: string): boolean {
  if (!objectId) return false;
  const obj = SMART_OBJECTS[objectId];
  if (!obj) return false;
  if (!slotId) return obj.slots.some(s => s.isDuo);
  // Accepter les slotIds avec suffixe ':roleA' / ':roleB' (ex: 'sit-cuddle:roleB')
  const baseSlotId = slotId.replace(/:role[AB]$/, '');
  const slot = obj.slots.find(s => s.slotId === baseSlotId || s.slotId === slotId);
  return Boolean(slot?.isDuo);
}

/**
 * Convertit une interaction de Smart Object en instruction d'agent prête pour le contrôleur.
 */
export function buildSmartObjectInstructionSequence(
  objectId: string,
  slotId?: string,
  characterId?: string
): AgentInstruction[] {
  const obj = getSmartObject(objectId) || SMART_OBJECTS[objectId];
  if (!obj || !obj.slots.length || !OccupancyManager.canUseObject(objectId, characterId)) return [];

  // Trouver un slot disponible si un characterId est fourni, ou utiliser le slot demandé
  let chosenSlotId = slotId;
  if (!chosenSlotId && characterId) {
    chosenSlotId = OccupancyManager.getAvailableSlot(objectId, characterId) ?? undefined;
    // Duo-only objects still participate in free activities through the duo manager.
    chosenSlotId ??= obj.slots.find(slot => slot.isDuo && !OccupancyManager.isSlotOccupied(objectId, slot.slotId, characterId))?.slotId;
    if (!chosenSlotId) return [];
  }

  if (chosenSlotId && !obj.slots.some(s => s.slotId === chosenSlotId)) throw new Error(`Unknown slot ${objectId}:${chosenSlotId}`);
  const slot = chosenSlotId
    ? obj.slots.find(s => s.slotId === chosenSlotId)!
    : obj.slots[Math.floor(Math.random() * obj.slots.length)];

  const baseInstruction: AgentInstruction = {
    type: 'USE_OBJECT',
    smartObjectId: obj.id,
    slotId: slot.slotId,
    animation: slot.animationsRandom ? undefined : slot.animation,
    duration: slot.duration,
    repeatCount: slot.repeatCount,
    repeatVariation: slot.repeatVariation,
    rotY: slot.rotY,
    triggerEventKey: slot.triggerEventKey,
    triggerEventValue: slot.triggerEventValue,
  };

  // Keep the shared standing area reserved until its user has actually left it.
  if (obj.exclusiveGroup === 'desk-tv-standing') return [baseInstruction,
    { type: 'MOVE_TO', smartObjectId: obj.id, slotId: slot.slotId, targetZoneId: 'living' }];

  if (objectId.startsWith('clean-floor-')) return [{ ...baseInstruction, targetZoneId: objectId.slice('clean-floor-'.length) }];

  if (objectId === 'fridge') {
    return [
      { type: 'MOVE_TO', smartObjectId: obj.id, slotId: slot.slotId },
      {
        type: 'WAIT', smartObjectId: obj.id, slotId: slot.slotId,
        animation: 'idle', duration: FRIDGE_CRISPER_DURATION, rotY: slot.rotY,
        triggerEventKey: 'fridge-crisper-toggle', triggerEventValue: false,
      },
      {
        type: 'WAIT', smartObjectId: obj.id, slotId: slot.slotId,
        animation: 'idle', duration: FRIDGE_DOOR_DURATION, rotY: slot.rotY,
        triggerEventKey: 'fridge', triggerEventValue: true,
      },
      baseInstruction,
      {
        type: 'WAIT', smartObjectId: obj.id, slotId: slot.slotId,
        animation: 'crouch-to-stand', duration: getAnimationDef('crouch-to-stand')!.duration,
        rotY: slot.rotY,
      },
      {
        type: 'WAIT', smartObjectId: obj.id, slotId: slot.slotId,
        animation: 'idle', duration: FRIDGE_DOOR_DURATION, rotY: slot.rotY,
        triggerEventKey: 'fridge', triggerEventValue: false,
      },
    ];
  }

  const storageInteraction = BATHROOM_STORAGE_ITEMS[objectId as keyof typeof BATHROOM_STORAGE_ITEMS] ?? KITCHEN_DRONA_ITEMS[objectId as keyof typeof KITCHEN_DRONA_ITEMS];
  if (storageInteraction) {
    return [
      { type: 'MOVE_TO', smartObjectId: obj.id, slotId: slot.slotId },
      ...((objectId === 'drona-kitchen-diy' || objectId === 'drona-kitchen-electronics') ? [
        { type: 'PREPARE_OBJECT' as const, smartObjectId: obj.id, slotId: slot.slotId },
        { type: 'MOVE_TO' as const, smartObjectId: obj.id, slotId: slot.slotId },
      ] : []),
      { ...baseInstruction, repeatCount: 1, waitForAnimation: true },
      // Leave the chair's original footprint before restoring it.
      ...((objectId === 'drona-kitchen-diy' || objectId === 'drona-kitchen-electronics') ? [{ type: 'MOVE_TO' as const, smartObjectId: obj.id, slotId: slot.slotId, targetPos: [ROOM_W * 2 / 3, 0, slot.offset![2]] as [number, number, number] }] : []),
    ];
  }

  const storage = DRONA_SPECIAL_ITEMS[objectId as keyof typeof DRONA_SPECIAL_ITEMS];
  if (storage || DRONA_SE_ITEMS[objectId] || objectId === 'drona-ne-catchall') {
    const protectedDoor = storage?.shelf === 'nw' ? undefined
      : DRONA_SE_ITEMS[objectId] || storage?.shelf === 'se' ? 'living' as const : 'glassRight' as const;
    return [
      { type: 'MOVE_TO', smartObjectId: obj.id, slotId: slot.slotId, protectedDoor },
      { ...baseInstruction, repeatCount: 1, waitForAnimation: true, protectedDoor },
    ];
  }

  if (objectId === 'freezer' || objectId === 'kallax-ne') {
    const doorKey: 'living' | 'glassRight' = objectId === 'freezer' ? 'living' : 'glassRight';
    return [
      { type: 'MOVE_TO', smartObjectId: obj.id, slotId: slot.slotId, ...(objectId === 'freezer' ? { protectedDoor: doorKey } : { doorKey }) },
      ...(objectId === 'freezer' ? [
        {
          type: 'WAIT' as const, smartObjectId: obj.id, slotId: slot.slotId,
          animation: 'idle', duration: FREEZER_DOOR_DURATION, rotY: slot.rotY,
          protectedDoor: doorKey, triggerEventKey: 'freezer', triggerEventValue: true,
        },
      ] : []),
      { ...baseInstruction, repeatCount: 1, waitForAnimation: true, protectedDoor: doorKey },
      ...(objectId === 'freezer' ? [
        {
          type: 'WAIT' as const, smartObjectId: obj.id, slotId: slot.slotId,
          animation: 'idle', duration: FREEZER_DOOR_DURATION, rotY: slot.rotY,
          protectedDoor: doorKey, triggerEventKey: 'freezer', triggerEventValue: false,
        },
      ] : []),
      ...(objectId === 'kallax-ne' ? [{ type: 'MOVE_TO' as const, smartObjectId: obj.id, slotId: slot.slotId, doorKey, protectedDoor: doorKey }] : []),
    ];
  }

  // Lit Utåker (couché) : montée sur le lit et descente à pied sur le lit plutôt que de traverser le lit au sol
  if (objectId === 'bed-double' && slot.slotId.startsWith('lie-down')) {
    const localSlot = SMART_OBJECTS[objectId].slots.find(s => s.slotId === slot.slotId);
    if (!localSlot?.offset) throw new Error(`Missing bed surface position for ${slot.slotId}`);
    return [
      { type: 'MOVE_TO', smartObjectId: obj.id, slotId: slot.slotId },
      { type: 'MOVE_TO', targetLocalPos: localSlot.offset, smartObjectId: obj.id, slotId: slot.slotId, navigation: 'interaction' },
      baseInstruction,
      { type: 'MOVE_TO', smartObjectId: obj.id, slotId: slot.slotId },
    ];
  }
  if ((objectId === 'bed-west' || objectId === 'bed-east') && slot.slotId === 'lie-down') {
    const isWest = objectId === 'bed-west';
    // Utåker is rotated by PI/2: local +Z faces the room for west, -Z for east.
    const side = isWest ? 1 : -1;
    const edge: [number, number, number] = [0, 45, side * 28];
    return [
      { type: 'MOVE_TO', smartObjectId: obj.id, slotId: slot.slotId },
      { type: 'MOVE_TO', targetLocalPos: edge, smartObjectId: obj.id, slotId: slot.slotId, navigation: 'interaction' },
      baseInstruction,
      { type: 'MOVE_TO', targetLocalPos: edge, smartObjectId: obj.id, slotId: slot.slotId, navigation: 'interaction' },
      { type: 'MOVE_TO', smartObjectId: obj.id, slotId: slot.slotId },
    ];
  }

  // Routines composées
  if (objectId === 'cuisine-group' && slot.slotId === 'cook-oven') {
    return [
      { type: 'MOVE_TO', smartObjectId: 'cuisine-group', slotId: 'cook-oven' },
      {
        type: 'WAIT',
        smartObjectId: 'cuisine-group',
        slotId: 'cook-oven',
        animation: 'idle',
        duration: NINJA_DOOR_DURATION,
        rotY: slot.rotY ?? -Math.PI / 2,
        triggerEventKey: 'ninja',
        triggerEventValue: true,
      },
      baseInstruction,
      {
        type: 'WAIT',
        smartObjectId: 'cuisine-group',
        slotId: 'cook-oven',
        animation: 'idle',
        duration: NINJA_DOOR_DURATION,
        rotY: slot.rotY ?? -Math.PI / 2,
        triggerEventKey: 'ninja',
        triggerEventValue: false,
      },
    ];
  }

  if (objectId === 'shower') {
    return [
      { type: 'MOVE_TO', smartObjectId: 'shower', slotId: slot.slotId, rotY: 0 },
      baseInstruction,
      { type: 'MOVE_TO', smartObjectId: 'shower', slotId: slot.slotId, rotY: Math.PI },
    ];
  }


  if (objectId === 'toilet' && slot.slotId === 'use') {
    return [
      { type: 'MOVE_TO', smartObjectId: 'toilet', slotId: 'use' },
      {
        type: 'WAIT', smartObjectId: 'toilet', slotId: 'flush',
        animation: 'idle', duration: TOILET_HINGE_DURATION, rotY: Math.PI,
        triggerEventKey: 'wc-lid-toggle', triggerEventValue: true,
      },
      { type: 'USE_OBJECT', smartObjectId: 'toilet', slotId: 'use' },
      {
        type: 'WAIT', smartObjectId: 'toilet', slotId: 'flush',
        animation: 'idle', duration: TOILET_HINGE_DURATION, rotY: Math.PI,
        triggerEventKey: 'wc-lid-toggle', triggerEventValue: false,
      },
      { type: 'USE_OBJECT', smartObjectId: 'toilet', slotId: 'flush', animation: 'button-pushing', duration: 2.0, rotY: Math.PI, triggerEventKey: 'wc-flush', triggerEventValue: true },
      { type: 'USE_OBJECT', smartObjectId: 'vasque-sdb', slotId: 'wash-hands' }
    ];
  }

  if (objectId === 'sdb-closet') {
    const doorKey = slot.triggerEventKey ?? 'sdbClosetR';
    return [
      { type: 'MOVE_TO', smartObjectId: obj.id, slotId: slot.slotId },
      {
        type: 'WAIT',
        smartObjectId: obj.id,
        slotId: slot.slotId,
        animation: 'idle',
        duration: CLOSET_DOOR_DURATION,
        rotY: slot.rotY,
        triggerEventKey: doorKey,
        triggerEventValue: true,
      },
      { ...baseInstruction, waitForAnimation: true, triggerEventKey: undefined, triggerEventValue: undefined },
      {
        type: 'WAIT',
        smartObjectId: obj.id,
        slotId: slot.slotId,
        animation: 'idle',
        duration: CLOSET_DOOR_DURATION,
        rotY: slot.rotY,
        triggerEventKey: doorKey,
        triggerEventValue: false,
      },
    ];
  }

  if (objectId === 'corridor-closet') {
    const doorKey = slot.triggerEventKey ?? 'corrDoors';
    return [
      { type: 'MOVE_TO', smartObjectId: obj.id, slotId: slot.slotId },
      {
        type: 'WAIT',
        smartObjectId: obj.id,
        slotId: slot.slotId,
        animation: 'idle',
        duration: CLOSET_DOOR_DURATION,
        rotY: slot.rotY,
        triggerEventKey: doorKey,
        triggerEventValue: true,
      },
      { ...baseInstruction, triggerEventKey: undefined, triggerEventValue: undefined },
      {
        type: 'WAIT',
        smartObjectId: obj.id,
        slotId: slot.slotId,
        animation: 'idle',
        duration: CLOSET_DOOR_DURATION,
        rotY: slot.rotY,
        triggerEventKey: doorKey,
        triggerEventValue: false,
      },
    ];
  }

  return [baseInstruction];
}

type SmartObjectCacheEntry = {
  x: number; y: number; z: number; ry: number;
  bedDouble: number; bedPos: number;
  value: ResolvedSmartObject;
};
const smartObjectCache = new Map<string, SmartObjectCacheEntry>();

/**
 * Résout un SmartObject en coordonnées monde.
 * Si l'objet est lié à un objet 3D réel (itemId), sa position monde et son orientation Ry
 * sont résolues dynamiquement, et tous les slots déclarés comme `relative` voient leur offset
 * et rotY transformés dans le repère monde de l'objet.
 */
export function getSmartObject(objectId: string): ResolvedSmartObject | undefined {
  const base = SMART_OBJECTS[objectId];
  if (!base) return undefined;

  const bedDouble = positionState['bed-double']?.idx ?? 0;
  const bedPos = positionState['bed-position']?.idx ?? 0;

  // 1. Résolution de la transformation monde via getObjectTransform
  let transform = base.itemId ? getObjectTransform(base.itemId) : undefined;
  if (bedDouble === 1) {
    if (objectId === 'interx-affection-point' || objectId === 'hugs-point') {
      // Inter-X includes travelling duos: use the existing open garden area.
      transform = { position: SMART_OBJECTS['interx-affection-garden-point'].position!, rotationY: 0 };
    } else if (objectId === 'clean-floor-living' || objectId === 'dance-mirror-south' || objectId === 'dance-bed-east-north') {
      const bed = DOUBLE_BED_POSITIONS[bedPos];
      const westDesk = getObjectTransform('desk-bollsidan-1')!;
      const eastDesk = getObjectTransform('desk-bollsidan-2')!;
      // Centre of the aisle between the double bed (83 cm per frame) and desks (36 cm deep).
      const westSide = bed.west.x > ROOM_W / 2;
      const x = westSide
        ? (Math.max(westDesk.position[0], eastDesk.position[0]) + 36 / 2 + bed.west.x - 83 / 2) / 2
        : (bed.east.x + 83 / 2 + Math.min(westDesk.position[0], eastDesk.position[0]) - 36 / 2) / 2;
      transform = { position: [x, 0, base.position![2]], rotationY: base.rotationY ?? 0 };
    }
  }

  const objX = transform ? transform.position[0] : (base.position?.[0] ?? 0);
  const objY = transform ? transform.position[1] : (base.position?.[1] ?? 0);
  const objZ = transform ? transform.position[2] : (base.position?.[2] ?? 0);
  const objRy = transform ? transform.rotationY : (base.rotationY ?? 0);

  const cached = smartObjectCache.get(objectId);
  if (cached && cached.x === objX && cached.y === objY && cached.z === objZ &&
      cached.ry === objRy && cached.bedDouble === bedDouble && cached.bedPos === bedPos) {
    return cached.value;
  }

  const cos = Math.cos(objRy);
  const sin = Math.sin(objRy);

  // 2. Transformation locale -> monde avec rotation Ry pour les slots
  const resolvedSlots = base.slots.map(slot => {
    // Si l'objet est lié à un objet 3D réel et que slot.relative n'est pas faux, ou si slot.relative === true
    const isRelative = slot.relative !== undefined ? slot.relative : Boolean(base.itemId);

    if (!isRelative) {
      return {
        ...slot,
        offset: slot.offset ?? [objX, objY, objZ],
        rotY: slot.rotY ?? objRy,
      };
    }

    const bedSeat = objectId === 'bed-double' && slot.slotId.startsWith('seat-');
    const bedSide = positionState['bed-position']?.idx === 1 ? -1 : 1;
    const localOffset = bedSeat
      ? [slot.offset![0], 0, bedSide * (BED_FRAME_WIDTH / 2 + BED_SEAT_EDGE)]
      : slot.offset || [0, 0, 0];
    const localApproach = bedSeat
      ? [localOffset[0], 0, bedSide * (BED_FRAME_WIDTH + HUMAN_BODY_RADIUS)]
      : slot.approachOffset;

    const ox = localOffset[0];
    const oy = localOffset[1];
    const oz = localOffset[2];

    const worldOffset: [number, number, number] = [
      objX + ox * cos + oz * sin,
      objY + oy,
      objZ - ox * sin + oz * cos,
    ];

    let worldApproach: [number, number, number] | undefined = undefined;
    if (localApproach) {
      const ax = localApproach[0];
      const ay = localApproach[1];
      const az = localApproach[2];
      worldApproach = [
        objX + ax * cos + az * sin,
        objY + ay,
        objZ - ax * sin + az * cos,
      ];
    }

    // Orientation finale : slot.rotY relatif à l'objet, ou rotation propre de l'objet si rotY absent
    const slotRot = bedSeat ? (bedSide === 1 ? 0 : Math.PI) : slot.rotY ?? 0;
    const worldRotY = (objRy + slotRot) % (Math.PI * 2);

    return {
      ...slot,
      offset: worldOffset,
      approachOffset: worldApproach,
      rotY: worldRotY,
    };
  });

  const value: ResolvedSmartObject = {
    ...base,
    position: [objX, objY, objZ],
    rotationY: objRy,
    slots: resolvedSlots,
  };
  smartObjectCache.set(objectId, { x: objX, y: objY, z: objZ, ry: objRy, bedDouble, bedPos, value });
  return value;
}
