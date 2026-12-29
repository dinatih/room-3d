import { CHAIR_SEAT_HEIGHT } from '../../furniturePositions';
import { SOFA_CUSHION_TOP } from '../postures/furnitureContacts';
import { ObjectDefinition, ObjectCategory, ResolvedObjectDefinition } from './types';
import { getObjectTransform } from '../../objectTransforms';
import { DOOR_CONFIGS, HUMAN_BODY_RADIUS } from '../../doorObstacles';
import { BATH_WEST_WALL, KITCHEN_WEST_WALL, ROOM_D, ROOM_W, SHOWER_SOUTH_WALL, pWest } from '../../wallData';
import {
  TOILET_BONE_BUTT,
  TOILET_BUTT_POS,
  TOILET_SEAT_Y,
  TOILET_STANDING_POS,
  TOILET_STANDING_ROT_Y,
  toiletBoneName,
} from '../../items/toiletRig';
import { VASQUE_STANDING_OFFSET, VASQUE_STANDING_ROT_Y } from '../../items/bathroomRigs';
import { DRONA_CATCHALL_POSITION } from '../../items/kallaxNeDrona';
import { DRONA_SE_ITEMS, KALLAX_SE_DRONA_POSITIONS } from '../../items/kallaxSeDrona';
import { DRONA_SPECIAL_ITEMS } from '../../items/dronaStorage';
import { positionState } from '../../positionState';
import { DOUBLE_BED_POSITIONS, SINGLE_BED_POSITIONS, BED_FRAME_WIDTH, SOFA_EAST_TRANSFORM, SOFA_WEST_TRANSFORM, GARDEN_SOFA_SEAT_Y } from '../../furniturePositions';
import { BATHROOM_STORAGE_ITEMS, BATHROOM_BOX_APPROACH } from '../../items/bathroomStorage';
import { KITCHEN_DRONA_ITEMS, KALLAX_CUISINE_DRONA_POSITIONS } from '../../items/kallaxCuisineDrona';
import { BATHTUB, BATH_STANDING_POSITION, BATH_STANDING_YAW } from '../../bathtubData';
import { BONFIRE_OBJECT_ID, BONFIRE_POSITION, BONFIRE_SLOT_RADIUS } from '../../items/bonfireData';
import { EXTERIOR_GROUND, NEIGHBOR_OFFSETS } from '../../environmentData';
import { SALON_SEAT_POSITION, SIMS_SALON_SEAT } from '../postures/salonSeat';
import { UTAKER_DOUBLE_SLEEP_SLOTS, utakerFreeSide, utakerSeatAnchors, type UtakerSide } from '../../items/utakerBedRig';
import { OBJECT_ADVERTISEMENTS } from '../autonomy/autonomyScorer';



const SHOWER_EAST_WALL = pWest('shower-ne');
// Amplitudes réelles mesurées sur les os des clips (cm, axe local Z → +X à rotY = π/2).
// Chaque slot centre son enveloppe dans [BATH_WEST_WALL, SHOWER_EAST_WALL] sans traverser le mur Ouest.
const SHOWER_TAKE_EXTENTS = { rear: 22.4, front: 43.5 };   // washHair / washBody / washFace
const SHOWER_CLEAN_EXTENTS = { rear: 21.6, front: 53.2 };  // clean_loopSpray / clean_loopScrub
const showerInsideX = ({ rear, front }: { rear: number; front: number }) =>
  Math.max(BATH_WEST_WALL + rear, (BATH_WEST_WALL + rear + SHOWER_EAST_WALL - front) / 2);
const SHOWER_CENTER_Z = (DOOR_CONFIGS.shower.pivot.z + SHOWER_SOUTH_WALL) / 2;
const SHOWER_TAKE_INSIDE: [number, number, number] = [showerInsideX(SHOWER_TAKE_EXTENTS), 15, SHOWER_CENTER_Z];
const SHOWER_CLEAN_INSIDE: [number, number, number] = [showerInsideX(SHOWER_CLEAN_EXTENTS), 15, SHOWER_CENTER_Z];

const EGLANTINE = NEIGHBOR_OFFSETS[0];
const shiftEglantine = ([x, y, z]: [number, number, number]): [number, number, number] => [x + EGLANTINE.x, y, z + EGLANTINE.z];
function deriveEglantineFixture(base: ObjectDefinition, id: string, overrides?: Partial<ObjectDefinition>): ObjectDefinition {
  return {
    ...base,
    id,
    name: `${base.name} (Églantine)`,
    advertisement: OBJECT_ADVERTISEMENTS[id],
    ...(base.itemId ? { itemId: id } : {}),
    ...(base.position ? { position: shiftEglantine(base.position) } : {}),
    slots: base.slots.map(slot => {
      const isRelative = slot.relative !== undefined ? slot.relative : Boolean(base.itemId);
      return !isRelative && slot.offset ? { ...slot, offset: shiftEglantine(slot.offset) } : { ...slot };
    }),
    ...overrides,
  };
}

const TOILET_DEFINITION: ObjectDefinition = {
  id: 'toilet',
  name: 'Toilettes WC',
  itemId: 'toilet',
  category: 'hygiene',
  advertisement: OBJECT_ADVERTISEMENTS.toilet,
  exclusive: true,
  slots: [
    {
      slotId: 'use',
      name: 'Aller à la selle',
      offset: [TOILET_BUTT_POS[0], 0, TOILET_BUTT_POS[2]],
      entryAnimation: 'stand-to-sit',
      exitAnimation: 'sit-to-stand',
      rotY: 0,
      seatY: TOILET_SEAT_Y,
      seatAnchor: toiletBoneName('toilet', TOILET_BONE_BUTT),
    },
    {
      slotId: 'use-standing',
      name: 'Pisser',
      offset: [...TOILET_STANDING_POS],
      rotY: TOILET_STANDING_ROT_Y,
    },
    {
      slotId: 'flush',
      name: 'Tirer la chasse',
      offset: [...TOILET_STANDING_POS],
      rotY: TOILET_STANDING_ROT_Y,
    },
    {
      slotId: 'clean-toilet',
      name: 'Nettoyer les toilettes',
      offset: [...TOILET_STANDING_POS],
      rotY: TOILET_STANDING_ROT_Y,
    },
  ],
};

const VASQUE_DEFINITION: ObjectDefinition = {
  id: 'vasque-sdb',
  name: 'Vasque Salle de bain',
  itemId: 'vasque-sdb',
  category: 'hygiene',
  advertisement: OBJECT_ADVERTISEMENTS['vasque-sdb'],
  exclusive: true,
  slots: [
    { slotId: 'wash-hands', name: 'Se laver les mains', offset: VASQUE_STANDING_OFFSET, rotY: VASQUE_STANDING_ROT_Y },
    { slotId: 'clean-basin', name: 'Nettoyer le lavabo', offset: VASQUE_STANDING_OFFSET, rotY: VASQUE_STANDING_ROT_Y },
    { slotId: 'brush-teeth', name: 'Se brosser les dents', offset: VASQUE_STANDING_OFFSET, rotY: VASQUE_STANDING_ROT_Y },
    { slotId: 'shave-makeup', name: 'Se Raser / Maquiller', offset: VASQUE_STANDING_OFFSET, rotY: VASQUE_STANDING_ROT_Y },
  ],
};

const SHOWER_DEFINITION: ObjectDefinition = {
  id: 'shower',
  builtInFixture: true,
  approachDoor: 'shower',
  itemId: 'shower',
  name: 'Douche',
  category: 'hygiene',
  advertisement: OBJECT_ADVERTISEMENTS.shower,
  exclusive: true,
  slots: [
    {
      slotId: 'shower',
      name: 'Prendre une douche',
      relative: false,
      offset: SHOWER_TAKE_INSIDE,
      rotY: Math.PI / 2,
    },
    {
      slotId: 'clean-shower',
      name: 'Nettoyer la douche',
      relative: false,
      offset: SHOWER_CLEAN_INSIDE,
      rotY: Math.PI / 2,
    },
  ],
};

/**
 * OBJECT_DEFINITIONS — Registre des objets intelligents avec affordances (Sims-like).
 * Chaque meuble déclare ses slots d'interaction, ses animations, ses positions et ses orientations.
 */
function utakerSeatSlots(side: UtakerSide, doubleWall?: UtakerSide): ObjectDefinition['slots'] {
  return utakerSeatAnchors(side, doubleWall).map(({ label, ...anchor }) => ({
    ...anchor,
    name: doubleWall ? `S’asseoir au bord libre (${label})` : `S’asseoir (${label})`,
    relative: true,
    entryAnimation: 'stand-to-sit',
    exitAnimation: 'sit-to-stand',
  }));
}

export const OBJECT_DEFINITIONS: Record<string, ObjectDefinition> = {
  'garden-conversation': {
    id: 'garden-conversation', name: 'Discussion au jardin', category: 'outdoor', position: [150, 0, -250],
    slots: [{ slotId: 'chat', name: 'Discuter', offset: [150, 0, -250], isMultiActor: true }],
  },
  // ── EXTÉRIEUR & ESPACES JARDIN (slots virtuels sans objet 3D) ──────────────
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
      },
      {
        slotId: 'visit',
        name: 'Attente couloir',
        rotY: Math.PI / 2,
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
      },
      {
        slotId: 'visit',
        name: 'Consulter son téléphone',
        rotY: Math.PI / 2,
      }
    ]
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
      }
    ]
  },
  'est-neighbor-flat': {
    id: 'est-neighbor-flat',
    name: 'Studio voisin Est (Damien)',
    category: 'outdoor',
    position: [500, 0, 100],
    slots: [
      { slotId: 'salsa-samba', name: 'Salsa Samba' },
      { slotId: 'bachata-2', name: 'Bachata 2', offset: [500, 0, -300] },
      { slotId: 'hip-hop-breakdance', name: 'Hip-hop Breakdance', offset: [500, 0, 300] },
      { slotId: 'pnz', name: 'PNZ', offset: [400, 0, 300] },
    ]
  },
  'rain-dance': {
    id: 'rain-dance',
    name: 'Jardin Nord (Pluie)',
    category: 'dance',
    position: [0, 0, -430],
    rotationY: Math.PI / 2,
    slots: [{ slotId: 'dance-in-rain', name: 'Danser sous la pluie', rotY: 0 }]
  },
  [BONFIRE_OBJECT_ID]: {
    id: BONFIRE_OBJECT_ID,
    name: 'Feu de bois (Damien)',
    category: 'outdoor',
    advertisement: OBJECT_ADVERTISEMENTS[BONFIRE_OBJECT_ID],
    position: BONFIRE_POSITION,
    rotationY: 0,
    slots: [
      { slotId: 'warm-hands', name: 'Se réchauffer les mains', relative: true, offset: [0, 0, BONFIRE_SLOT_RADIUS], rotY: Math.PI },
      { slotId: 'warm-back', name: 'Se réchauffer le dos', relative: true, offset: [-Math.round(BONFIRE_SLOT_RADIUS * 0.707), 0, Math.round(BONFIRE_SLOT_RADIUS * 0.707)], rotY: (3 * Math.PI) / 4 },
      { slotId: 'add-log', name: 'Ajouter une bûche', relative: true, offset: [Math.round(BONFIRE_SLOT_RADIUS * 0.707), 0, Math.round(BONFIRE_SLOT_RADIUS * 0.707)], rotY: -(3 * Math.PI) / 4 },
      { slotId: 'poke-fire', name: 'Attiser le feu', relative: true, offset: [BONFIRE_SLOT_RADIUS, 0, 0], rotY: -Math.PI / 2 },
      { slotId: 'toss-twigs', name: 'Jeter des brindilles', relative: true, offset: [-BONFIRE_SLOT_RADIUS, 0, 0], rotY: Math.PI / 2 },
      { slotId: 'light-fire', name: 'Allumer le feu', relative: true, offset: [0, 0, -BONFIRE_SLOT_RADIUS], rotY: 0 },
      { slotId: 'extinguish-fire', name: 'Éteindre le feu', relative: true, offset: [Math.round(BONFIRE_SLOT_RADIUS * 0.707), 0, -Math.round(BONFIRE_SLOT_RADIUS * 0.707)], rotY: -Math.PI / 4 },
    ],
  },
  'multi-actor-zone': {
    id: 'multi-actor-zone',
    name: '✨ Scène multi-acteurs',
    category: 'outdoor',
    position: [-100, 0, -200],
    slots: [{ slotId: 'multi-actor-random', name: 'Session multi-acteurs Aléatoire', isMultiActor: true, offset: [-100, 0, -200], rotY: 0 }]
  },
  'hugs-point': {
    id: 'hugs-point',
    name: '💖 Point Câlins',
    category: 'decor',
    position: [180, 0, 200],
    slots: [{ slotId: 'hugs-trio', name: 'Enchaîner 3 Câlins & Baisers', isMultiActor: true, rotY: 0 }]
  },
  'inyeong-cha-hugs-point': {
    id: 'inyeong-cha-hugs-point',
    name: '💖 Point Câlins Inyeong-Cha',
    category: 'decor',
    position: [200, 0, -400],
    rotationY: Math.PI / 2,
    slots: [{ slotId: 'hugs-6', name: 'Enchaîner 3 Câlins & Baisers', isMultiActor: true }],
  },
  'combat-point': {
    id: 'combat-point',
    name: '🥋 Zone de Combat',
    category: 'outdoor',
    position: [500, 0, 700],
    slots: [{ slotId: 'combat-session', name: 'Combat multi-acteurs Aléatoire', isMultiActor: true, rotY: 0 }],
  },
};

/**
 * SIMS4_RIG_OBJECTS — Objets 3D migrés vers un rig d'os Sims 4.
 * Ils ne figurent plus dans OBJECT_DEFINITIONS ni dans LotZonesHelper (aucun disque cyan).
 */
export const SIMS4_RIG_OBJECTS: Record<string, ObjectDefinition> = {
  // ── LITS ───────────────────────────────────────────────────────────────────
  'bed-double': {
    id: 'bed-double',
    name: 'Lit Utåker Double',
    category: 'bed',
    itemId: 'bed-double',
    slots: [
      ...utakerSeatSlots('east', 'west'),
      ...Object.values(UTAKER_DOUBLE_SLEEP_SLOTS).map(({ slotId, label, x }) => ({
        slotId,
        name: `Dormir dans la longueur (${label})`,
        relative: true,
        offset: [x, 45, 0] as [number, number, number],
        rotY: 0,
      })),
    ],
  },
  'bed-west': {
    id: 'bed-west',
    name: 'Lit Utåker Ouest (Principal)',
    category: 'bed',
    advertisement: OBJECT_ADVERTISEMENTS['bed-west'],
    itemId: 'bed-west',
    position: [SINGLE_BED_POSITIONS.west.x, 0, SINGLE_BED_POSITIONS.west.z],
    rotationY: 0,
    slots: [
      ...utakerSeatSlots('west'),
      {
        slotId: 'lie-down',
        name: 'Dormir couché',
        offset: [-BED_FRAME_WIDTH / 6, 45, 1.5],
        rotY: 0,
      },
    ],
  },
  'bed-east': {
    id: 'bed-east',
    name: 'Lit Utåker Est (Secondaire)',
    category: 'bed',
    advertisement: OBJECT_ADVERTISEMENTS['bed-east'],
    itemId: 'bed-east',
    position: [SINGLE_BED_POSITIONS.east.x, 0, SINGLE_BED_POSITIONS.east.z],
    rotationY: 0,
    slots: [
      ...utakerSeatSlots('east'),
      {
        slotId: 'lie-down',
        name: 'Dormir couché',
        offset: [BED_FRAME_WIDTH / 6, 45, 0],
        rotY: 0,
      },
    ],
  },

  // ── BUREAUX & ASSISES TRAVAIL ──────────────────────────────────────────────
  'desk-bollsidan-1': {
    id: 'desk-bollsidan-1',
    name: 'Bureau Bollsidan 1',
    category: 'surface',
    itemId: 'desk-bollsidan-1',
    slots: [],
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
        entryAnimation: 'stand-to-sit',
        exitAnimation: 'sit-to-stand',
        rotY: 0,
        seatY: CHAIR_SEAT_HEIGHT,
      },
    ],
  },
  'desk-bollsidan-2': {
    id: 'desk-bollsidan-2',
    exclusive: true,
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
      },
    ],
  },

  // ── JARDIN (MEUBLES 3D) ────────────────────────────────────────────────────
  'bathtub-garden': {
    id: 'bathtub-garden',
    name: 'Baignoire Jardin',
    category: 'hygiene',
    advertisement: OBJECT_ADVERTISEMENTS['bathtub-garden'],
    exclusive: true,
    position: BATHTUB.position,
    rotationY: BATHTUB.rotation[1],
    slots: [
      {
        slotId: 'native-bath',
        name: 'Prendre un bain',
        relative: true,
        offset: BATH_STANDING_POSITION,
        rotY: BATH_STANDING_YAW,
        seatY: 0,
      },
      {
        slotId: 'clean-bathtub',
        name: 'Nettoyer la baignoire',
        relative: true,
        offset: BATH_STANDING_POSITION,
        rotY: BATH_STANDING_YAW,
      },
    ],
  },
  'sofa-garden-east': {
    id: 'sofa-garden-east',
    name: 'Canapé Jardin Est',
    category: 'seating',
    advertisement: OBJECT_ADVERTISEMENTS['sofa-garden-east'],
    position: [SOFA_EAST_TRANSFORM.x, 0, SOFA_EAST_TRANSFORM.z],
    rotationY: SOFA_EAST_TRANSFORM.ry,
    slots: [
      {
        slotId: 'seat-1',
        name: 'Place assise 1',
        relative: true,
        offset: [30, 0, -6],
        entryAnimation: 'stand-to-sit',
        exitAnimation: 'sit-to-stand',
        rotY: 0,
        seatY: SOFA_CUSHION_TOP,
        excludes: ['lounge'],
      },
      {
        slotId: 'seat-2',
        name: 'Place assise 2',
        relative: true,
        offset: [-30, 0, -6],
        entryAnimation: 'stand-to-sit',
        exitAnimation: 'sit-to-stand',
        rotY: 0,
        seatY: SOFA_CUSHION_TOP,
        excludes: ['lounge'],
      },
      {
        slotId: 'lounge',
        name: 'Se détendre au centre',
        relative: true,
        offset: [0, 0, -2],
        entryAnimation: 'stand-to-sit',
        exitAnimation: 'sit-to-stand',
        rotY: 0,
        seatY: SOFA_CUSHION_TOP,
        excludes: ['seat-1', 'seat-2'],
      },
    ],
  },
  'sofa-garden-west': {
    id: 'sofa-garden-west',
    name: 'Canapé Jardin Ouest',
    category: 'seating',
    position: [SOFA_WEST_TRANSFORM.x, 0, SOFA_WEST_TRANSFORM.z],
    rotationY: SOFA_WEST_TRANSFORM.ry,
    slots: [
      {
        slotId: 'seat-1',
        name: 'Place assise 1',
        relative: true,
        offset: [-20, 0, 0],
        entryAnimation: 'stand-to-sit',
        exitAnimation: 'sit-to-stand',
        rotY: 0,
        seatY: GARDEN_SOFA_SEAT_Y,
      },
      {
        slotId: 'seat-2',
        name: 'Place assise 2',
        relative: true,
        offset: [20, 0, 0],
        entryAnimation: 'stand-to-sit',
        exitAnimation: 'sit-to-stand',
        rotY: 0,
        seatY: GARDEN_SOFA_SEAT_Y,
      },
    ],
  },

  // ── CUISINE & APPAREILS ────────────────────────────────────────────────────
  'cuisine-group': {
    id: 'cuisine-group',
    itemId: 'cuisine-group',
    exclusive: true,
    exclusiveGroup: 'kallax-cuisine',
    name: 'Meuble Cuisine',
    category: 'surface',
    slots: [
      {
        slotId: 'cook-oven',
        arrival: 'approach',
        relative: false,
        navigationOwner: 'kallax-cuisine',
        name: 'Cuisiner Four',
        offset: [BATH_WEST_WALL + 39 / 2 + 37 / 2 + HUMAN_BODY_RADIUS, 0, ROOM_D - 75.5 / 2 - 8],
        rotY: -Math.PI / 2,
      },
      {
        slotId: 'cook-stove',
        relative: false,
        name: 'Cuisiner Plaques',
        offset: [80, 0, ROOM_D - HUMAN_BODY_RADIUS],
        rotY: 0,
      },
      { slotId: 'clean-sink', relative: false, name: 'Nettoyer l’évier',
        offset: [KITCHEN_WEST_WALL + 40 / 2, 0, ROOM_D - HUMAN_BODY_RADIUS], rotY: 0 },
      { slotId: 'clean-counter', relative: false, name: 'Nettoyer le plan de travail',
        offset: [KITCHEN_WEST_WALL + 40 + 60 / 2, 0, ROOM_D - HUMAN_BODY_RADIUS], rotY: 0 },
      { slotId: 'wash-dishes', relative: false, name: 'Faire la vaisselle',
        offset: [KITCHEN_WEST_WALL + 40 / 2, 0, ROOM_D - HUMAN_BODY_RADIUS], rotY: 0 },
    ],
  },
  'simsa-cabinet': {
    id: 'simsa-cabinet', name: 'Placard sous évier', category: 'surface', itemId: 'cuisine-group',
    exclusiveGroup: 'kallax-cuisine', ownerCharacterId: 'simsa',
    slots: [{ slotId: 'cup', name: 'Prendre une tasse', navigationOwner: 'cuisine-group' }],
  },
  'fridge': {
    id: 'fridge',
    name: 'Réfrigérateur LAGAN',
    category: 'appliance',
    advertisement: OBJECT_ADVERTISEMENTS.fridge,
    itemId: 'fridge',
    slots: [
      {
        slotId: 'open-pick',
        name: 'Prendre un ingrédient',
        arrival: 'approach',
        relative: true,
        navigationOwner: 'cuisine-group',
        offset: [0, 0, -95],
        rotY: 0,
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
      },
    ],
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
      rotY: 0,
    }],
  }])),

  // ── RANGEMENTS, KALLAX, COULOIR & MIROIR ───────────────────────────────────
  ...Object.fromEntries(Object.entries(DRONA_SE_ITEMS).map(([id, item]) => [id, {
    id, name: item.label, category: 'storage' as const, itemId: id,
    exclusiveGroup: 'kallax-se',
    slots: [{
      slotId: 'pick-item', name: id === 'drona-se-pyjama' ? 'Prendre un pyjama' : 'Prendre du linge de maison',
      relative: true, arrival: 'approach' as const, navigationOwner: 'kallax-se',
      offset: [0, -KALLAX_SE_DRONA_POSITIONS[item.index][1], -80] as [number, number, number],
      rotY: 0,
    }],
  }])),
  ...Object.fromEntries(Object.entries(DRONA_SPECIAL_ITEMS).map(([id, item]) => [id, {
    id, name: item.label, category: 'storage' as const, itemId: id,
    exclusiveGroup: `kallax-${item.shelf}`,
    slots: [{
      slotId: 'pick-item', name: item.interaction, relative: true, arrival: 'approach' as const,
      navigationOwner: `kallax-${item.shelf}`,
      offset: [0, -item.position[1], -item.approach] as [number, number, number],
      rotY: 0,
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
    }],
  },
  'kallax-ne': {
    id: 'kallax-ne',
    exclusiveGroup: 'kallax-ne',
    name: 'Kallax Nord-Est',
    category: 'storage',
    position: [240, 0, 38],
    slots: [{ slotId: 'inspect', name: 'Prendre un livre sur étagère', rotY: Math.PI / 2 }],
  },
  'corridor-closet': {
    id: 'corridor-closet',
    name: 'Placard Couloir',
    category: 'storage',
    itemId: 'corridor-closet',
    slots: [{ slotId: 'open-tidy', name: 'Ranger des affaires', relative: true, offset: [58, 0, 15], rotY: -Math.PI / 2 }],
  },
  'mirror-south': {
    id: 'mirror-south',
    name: 'Miroir Sud',
    category: 'decor',
    position: [160, 0, 350],
    slots: [{ slotId: 'admire', name: 'Se recoiffer devant le miroir', offset: [160, 0, 340], rotY: 0 }],
  },
  [SIMS_SALON_SEAT]: {
    id: SIMS_SALON_SEAT,
    name: 'Tabouret devant le miroir Sud',
    category: 'seating',
    position: SALON_SEAT_POSITION,
    slots: [{
      slotId: 'seat-salon', name: 'S’asseoir devant le miroir', relative: true,
      offset: [0, 0, 0],
      rotY: 0, entryAnimation: 'stand-to-sit', exitAnimation: 'sit-to-stand',
    }],
  },

  // ── SALLE DE BAINS ─────────────────────────────────────────────────────────
  'toilet': TOILET_DEFINITION,
  'vasque-sdb': VASQUE_DEFINITION,
  'towel-rack-sdb': {
    id: 'towel-rack-sdb',
    itemId: 'towel-rack-sdb',
    name: 'Porte-serviettes SDB (WY008-3)',
    category: 'hygiene',
    exclusive: true,
    slots: [
      {
        slotId: 'dry-with-towel',
        name: 'Se sécher avec une serviette rouge',
        relative: true,
        offset: [0, -111, -34],
        rotY: 0,
      },
    ],
  },
  'mixa-bebe': {
    id: 'mixa-bebe',
    itemId: 'mixa-bebe',
    name: 'Mixa Bébé — lait de toilette 750 ml',
    category: 'hygiene',
    exclusive: true,
    slots: [
      {
        slotId: 'apply-lotion',
        name: 'Appliquer du lait Mixa Bébé',
        relative: true,
        offset: [0, -60, 42],
        rotY: Math.PI,
      },
    ],
  },
  'shower': SHOWER_DEFINITION,
  'eglantine-toilet': deriveEglantineFixture(TOILET_DEFINITION, 'eglantine-toilet', {
    slots: TOILET_DEFINITION.slots.map(slot =>
      slot.seatAnchor ? { ...slot, seatAnchor: toiletBoneName('eglantine-toilet', TOILET_BONE_BUTT) } : { ...slot }),
  }),
  'eglantine-vasque-sdb': deriveEglantineFixture(VASQUE_DEFINITION, 'eglantine-vasque-sdb'),
  'eglantine-shower': deriveEglantineFixture(SHOWER_DEFINITION, 'eglantine-shower', { approachDoor: undefined }),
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
        offset: [-30, 0, -35],
        rotY: 0,
      },
    ],
  },
  ...Object.fromEntries(Object.entries(BATHROOM_STORAGE_ITEMS).map(([id, item]) => [id, {
    id, name: item.label, itemId: id, category: 'storage' as const,
    slots: [{
      slotId: 'pick-item', name: 'Prendre un objet dans la Dröna',
      relative: true, arrival: 'approach' as const, navigationOwner: item.cartId,
      offset: [0, -item.position[1], -BATHROOM_BOX_APPROACH] as [number, number, number],
      rotY: 0,
    }],
  }])),
};

export const getDefinedObject = (objectId: string): ObjectDefinition | undefined =>
  OBJECT_DEFINITIONS[objectId] ?? SIMS4_RIG_OBJECTS[objectId];

export const getAllDefinedObjects = (): ObjectDefinition[] =>
  [...Object.values(OBJECT_DEFINITIONS), ...Object.values(SIMS4_RIG_OBJECTS)];

/**
 * Utilitaires d'accès et de requêtage pour les Smart Objects
 */
export function getAllObjectDefinitions(): ResolvedObjectDefinition[] {
  return getAllObjectIds()
    .map(id => getObjectDefinition(id))
    .filter((obj): obj is ResolvedObjectDefinition => Boolean(obj));
}

export function getAllObjectIds(): string[] {
  const isDouble = positionState['bed-double']?.idx === 1;
  return Object.keys(OBJECT_DEFINITIONS).filter(id => id === 'bed-double' ? isDouble : (id !== 'bed-west' && id !== 'bed-east') || !isDouble);
}

export function getObjectDefinitionsByCategory(category: ObjectCategory): ResolvedObjectDefinition[] {
  return getAllObjectDefinitions().filter(obj => obj.category === category);
}

export function isMultiActorSlot(objectId?: string, slotId?: string): boolean {
  if (!objectId) return false;
  const obj = getDefinedObject(objectId);
  if (!obj) return false;
  if (!slotId) return obj.slots.some(s => s.isMultiActor);
  // Accepter les slotIds avec suffixe ':roleA' / ':roleB' (ex: 'sit-cuddle:roleB')
  const baseSlotId = slotId.replace(/:role[AB]$/, '');
  const slot = obj.slots.find(s => s.slotId === baseSlotId || s.slotId === slotId);
  return Boolean(slot?.isMultiActor);
}

type SmartObjectCacheEntry = {
  x: number; y: number; z: number; ry: number;
  bedDouble: number; bedPos: number;
  seatX?: number; seatZ?: number;
  value: ResolvedObjectDefinition;
};
const smartObjectCache = new Map<string, SmartObjectCacheEntry>();

/**
 * Résout un SmartObject en coordonnées monde.
 * Si l'objet est lié à un objet 3D réel (itemId), sa position monde et son orientation Ry
 * sont résolues dynamiquement, et tous les slots déclarés comme `relative` voient leur offset
 * et rotY transformés dans le repère monde de l'objet.
 */
export function getObjectDefinition(objectId: string): ResolvedObjectDefinition | undefined {
  const base = getDefinedObject(objectId);
  if (!base) return undefined;

  const bedDouble = positionState['bed-double']?.idx ?? 0;
  const bedPos = positionState['bed-position']?.idx ?? 0;

  // 1. Résolution de la transformation monde via getObjectTransform
  let transform = base.itemId ? getObjectTransform(base.itemId) : undefined;
  if (bedDouble === 1) {
    if (objectId === 'hugs-point') {
      // Use the open garden area when the double bed fills the studio floor.
      transform = { position: [150, 0, -200], rotationY: 0 };
    } else if (objectId === 'clean-floor-living') {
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
  const doubleWall = bedPos === 1 ? 'east' : 'west';
  const freeSide = utakerFreeSide(doubleWall);
  const seatTransform = objectId === 'bed-double' ? getObjectTransform(`bed-${freeSide}`) : undefined;
  if (objectId === 'bed-double' && !seatTransform) throw new Error('Repère Utåker du bord libre introuvable');
  const seatX = seatTransform?.position[0], seatZ = seatTransform?.position[2];

  const cached = smartObjectCache.get(objectId);
  if (cached && cached.x === objX && cached.y === objY && cached.z === objZ &&
      cached.ry === objRy && cached.bedDouble === bedDouble && cached.bedPos === bedPos &&
      cached.seatX === seatX && cached.seatZ === seatZ) {
    return cached.value;
  }

  const slots = seatTransform
    ? [...utakerSeatSlots(freeSide, doubleWall), ...base.slots.filter(slot => !slot.seatAnchor)]
    : base.slots;
  const resolvedSlots = slots.map(slot => {
    const isRelative = slot.relative !== undefined ? slot.relative : Boolean(base.itemId);

    if (!isRelative) {
      return {
        ...slot,
        offset: slot.offset ?? [objX, objY, objZ],
        rotY: slot.rotY ?? objRy,
      };
    }

    const frame = slot.seatAnchor ? seatTransform : undefined;
    const [x, y, z] = frame?.position ?? [objX, objY, objZ];
    const yaw = frame?.rotationY ?? objRy;
    const cos = Math.cos(yaw), sin = Math.sin(yaw);
    const toWorld = ([lx, ly, lz]: [number, number, number]): [number, number, number] =>
      [x + lx * cos + lz * sin, y + ly, z - lx * sin + lz * cos];

    return {
      ...slot,
      relative: false,
      offset: toWorld(slot.offset ?? [0, 0, 0]),
      approachOffset: slot.approachOffset && toWorld(slot.approachOffset),
      rotY: (yaw + (slot.rotY ?? 0)) % (Math.PI * 2),
    };
  });

  const value: ResolvedObjectDefinition = {
    ...base,
    position: [objX, objY, objZ],
    rotationY: objRy,
    slots: resolvedSlots,
  };
  smartObjectCache.set(objectId, { x: objX, y: objY, z: objZ, ry: objRy, bedDouble, bedPos, seatX, seatZ, value });
  return value;
}

/** Convert a SmartObject slot definition into furniture-local coordinates and yaw. */
export function objectSlotLocalTransform(
  smartObject: Pick<ObjectDefinition, 'position' | 'rotationY' | 'itemId'>,
  slot: ObjectDefinition['slots'][number],
): { localOffset: [number, number, number]; localRotY: number } {
  const isRelative = slot.relative !== undefined ? slot.relative : Boolean(smartObject.itemId);
  if (isRelative) {
    const [lx, ly, lz] = slot.offset ?? [0, 0, 0];
    return { localOffset: [lx, ly, lz], localRotY: slot.rotY ?? 0 };
  }
  const [objX, objY, objZ] = smartObject.position ?? [0, 0, 0];
  const objRy = smartObject.rotationY ?? 0;
  const [wx, wy, wz] = slot.offset ?? [objX, objY, objZ];
  const dx = wx - objX;
  const dz = wz - objZ;
  const cos = Math.cos(objRy);
  const sin = Math.sin(objRy);
  return {
    localOffset: [dx * cos - dz * sin, wy - objY, dx * sin + dz * cos],
    localRotY: (slot.rotY ?? objRy) - objRy,
  };
}
