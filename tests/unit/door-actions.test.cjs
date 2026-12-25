const { it } = require('node:test');
const assert = require('node:assert/strict');
const { load } = require('../support/load-ts.cjs');

const actions = load('src/features/scene/objectActionRegistry.ts', {
  '../home-assistant/airPerformer': load('src/features/home-assistant/airPerformer.ts', {}),
  './positionState': { positionState: {} },
  './furniturePositions': { DOUBLE_BED_POSITIONS: [] },
  './sims4/objects/smartObjectRegistry': {
    getSmartObject: id => id === 'sofa-garden-east' ? {
      id, name: 'Canapé Jardin Est',
      slots: [{ slotId: 'lounge', name: 'Se détendre au centre' }],
    } : undefined,
  },
  './objectActions': {},
  './sims4/interactions/simsaCommands': require('../../src/features/scene/sims4/interactions/simsaCommands.ts'),
  './simsDining': require('../../src/features/scene/simsDining.ts'),
  '@features/inventory/inventoryData': { WIGS_ITEMS: [] },
});
const scene = {};

it('utilise le registre du menu pour les commandes Sims et la table cliquée', () => {
  const table = actions.getActionDef('sims:::table:::sims-table-west');
  assert.equal(table.label, 'Discuter à table');
  assert.deepEqual(table.simsCommand, { command: 'table', table: 'sims-table-west' });
  assert.equal(table.sceneOnly, true);
  assert.equal(actions.getActionDef('sims:::table:::inconnue'), undefined);
  assert.equal(actions.getActionDef('sims:::leftover').label, 'Prendre une portion');
  const smart = actions.getActionDef('smart-object:::sofa-garden-east:::lounge');
  assert.equal(smart.label, '⚡ Utiliser (Se détendre au centre)');
  assert.equal(smart.sceneOnly, true);
  assert.deepEqual(smart.simsCommand, {
    command: 'smartObject',
    smartObject: { objectId: 'sofa-garden-east', slotId: 'lounge', label: 'Canapé Jardin Est · Se détendre au centre' },
  });
});

it('Air Performer : régler la vitesse passe en manuel sans changer la fonction chauffage', () => {
  const next = actions.toggleObjectAction('airPerformerSpeed', { airPerformerMode: 'heating', airPerformerPreset: 'auto' }, 7);
  assert.equal(next.airPerformerSpeed, 7);
  assert.equal(next.airPerformerPreset, 'manual');
  assert.equal(next.airPerformerMode, 'heating');
  assert.equal(actions.getNextActionValue('airPerformerPreset', next.airPerformerPreset), 'auto');
});

it('Ninja : sortir la grille ouvre la porte ; fermer rentre la grille sans éteindre la lumière', () => {
  const extended = actions.toggleObjectAction('ninja-rack', { 'ninja-light': true });
  assert.equal(extended.ninja, true);
  assert.equal(extended['ninja-rack'], true);
  const closed = actions.toggleObjectAction('ninja', extended);
  assert.equal(closed.ninja, false);
  assert.equal(closed['ninja-rack'], false);
  assert.equal(closed['ninja-light'], true);
});
const { useDoorOpen } = load('src/features/scene/items/useDoorOpen.ts', {
  '../utils/useFurnitureToggles': { useFurnitureToggles: () => scene },
});

for (const key of ['wc-lid-toggle', 'wc-seat-toggle', 'cabinet', 'cbnWest', 'cbnEast', 'utdrag', 'entryDoor', 'livingDoor', 'bathroomDoor', 'showerDoor', 'eastGlassDoor', 'glassDoorV2LeftOpen']) {
  it(`${key} : ouvrir, maintenir ouvert puis fermer, sans modifier la scène depuis l’aperçu`, () => {
    scene[key] = false;
    let preview = {};
    assert.match(actions.getActionLabel(key, false), /^(Ouvrir|Déplier)/);
    preview = actions.toggleObjectAction(key, preview);
    assert.equal(useDoorOpen(key, true, preview), true);
    assert.equal(useDoorOpen(key, false, preview), false);
    assert.match(actions.getActionLabel(key, preview[key]), /^(Fermer|Rentrer)/);
    scene[key] = true;
    preview = actions.toggleObjectAction(key, preview);
    assert.equal(useDoorOpen(key, true, preview), false);
    assert.equal(useDoorOpen(key, false, preview), true);
    scene[key] = false;
    assert.equal(useDoorOpen(key, false, preview), false);
  });
}

it('VIHALS : le pliage de la scène et celui de la preview restent indépendants', () => {
  const { Vihals } = load('src/features/scene/items/Vihals.tsx', {
    react: {}, three: require('three'), 'react/jsx-runtime': require('react/jsx-runtime'),
    '../objectActions': { getObjectActionIds: () => ['vihals-toggle'] },
    '../utils/useFurnitureToggles': { useFurnitureToggles: () => scene },
    '@react-three/fiber': { useFrame() {} },
    '@react-three/drei': { useGLTF: { preload() {} } },
    '@features/scene/useGLTFClone': {}, '@features/scene/glbUtils': {},
  });
  const label = (isPreview, folded) => Vihals({ isPreview, actionState: { 'vihals-toggle': folded } }).props.userData.hoverAction.label;
  scene['vihals-toggle'] = false;
  assert.equal(label(true, true), 'VIHALS (Pliée)');
  assert.equal(label(false, true), 'VIHALS (Dépliée)');
  scene['vihals-toggle'] = true;
  assert.equal(label(true, false), 'VIHALS (Dépliée)');
  assert.equal(label(false, false), 'VIHALS (Pliée)');
});

it('les états persistants VIHALS et WC sont résolus dans le store, sans anciennes clés', () => {
  const { resolveStoreKey } = load('src/features/scene/store/useSceneStore.ts', {}, source =>
    'const initialFurniture = {}; const initialLayers = {};\n' + source.slice(source.indexOf('const initialExtraStates:'), source.indexOf('const initialActiveChar =')));
  for (const key of ['vihals-toggle', 'wc-lid-toggle', 'wc-seat-toggle']) {
    assert.deepEqual(resolveStoreKey(key), { type: 'extra', name: key });
  }
  assert.equal(resolveStoreKey('wcLid').type, 'transient');
  assert.equal(resolveStoreKey('wc-flush').type, 'transient');
});
