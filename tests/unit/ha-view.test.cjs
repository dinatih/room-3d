const { it, afterEach } = require('node:test');
const assert = require('node:assert/strict');
const ts = require('typescript');
const { load } = require('../support/load-ts.cjs');
const subjects = require('../../src/features/scene/camera/cameraSubjects.ts');

const camera = load('src/features/scene/camera/cameraUrlParams.ts', { './cameraSubjects': subjects });
const previousSessionStorage = global.sessionStorage;
global.sessionStorage = { getItem: () => null, setItem() {}, removeItem() {} };
const { isHomeAssistantAction } = load('src/features/home-assistant/connection.ts', {
  zustand: { create: () => Object.assign(() => ({}), { getState: () => ({}), setState() {}, subscribe: () => () => {} }) },
  './nameComparison': { compareTuyaNames: () => ({}) },
  './appliances': load('src/features/home-assistant/appliances.ts', {
    './airPerformer': require('../../src/features/home-assistant/airPerformer.ts'),
    './cecotecHeater': require('../../src/features/home-assistant/cecotecHeater.ts'),
  }),
  'home-assistant-js-websocket': {},
}, source => source.replace(/if \(import\.meta\.hot\).*$/m, ''));
if (previousSessionStorage === undefined) delete global.sessionStorage;
else global.sessionStorage = previousSessionStorage;
const { AIR_PERFORMER_ACTION_IDS } = require('../../src/features/home-assistant/airPerformer.ts');

const { isDomoticPieAction, filterPieMenuActions } = load('src/features/scene/PieMenu.tsx', {
  '../home-assistant/connection': { isHomeAssistantAction },
  './objectActionRegistry': { getActionDef: () => undefined },
  '@features/scene/store/useSceneStore': {
    resolveStoreKey(key) {
      const map = {
        freezer: 'freezerOpen',
        tv: 'tvOn',
        'tv-toggle': 'tvOn',
        'tv-clip-toggle': 'tvClip',
        'desk2-screen-toggle': 'desk2Screen',
        'lamp-toggle': 'lampOn',
        'lamp-bath-toggle': 'lampBath',
        'lamp-corridor-toggle': 'lampCorridor',
        'lamp-kitchen-toggle': 'lampKitchen',
        'kolvatten-toggle': 'lampKitchen',
        'lamp-window-toggle': 'lampWindow',
        'lamp-garden-toggle': 'lampGardenStrip',
        'socket-garden-toggle': 'socketGarden',
        'lamp-sink-toggle': 'lampSink',
      };
      return { type: 'transient', name: map[key] ?? key };
    },
  },
}, source => {
  const file = ts.createSourceFile('PieMenu.tsx', source, ts.ScriptTarget.Latest, true, ts.ScriptKind.TSX);
  const fns = file.statements
    .filter(node => ts.isFunctionDeclaration(node) && ['isDomoticPieAction', 'isReservationAction', 'filterPieMenuActions'].includes(node.name?.text))
    .map(node => node.getText(file))
    .join('\n\n');
  return `import { isHomeAssistantAction } from '../home-assistant/connection';
import { getActionDef } from './objectActionRegistry';
import { resolveStoreKey } from '@features/scene/store/useSceneStore';
${fns}`;
});

const previousWindow = global.window;
afterEach(() => {
  if (previousWindow === undefined) delete global.window;
  else global.window = previousWindow;
});

function browser(query) {
  global.window = {
    location: new URL(`https://room.test/${query}`),
    history: { replaceState(_, __, url) { window.location = new URL(url); } },
  };
}

it('configure la vue ?ha=1 en mode allégé et masque l’UI par défaut', () => {
  browser('?ha=1');
  const params = camera.getUrlParams();
  assert.equal(camera.isHaUrl(), true);
  assert.equal(params.get('projection'), 'ortho');
  assert.equal(params.get('mouseMode'), 'rotate');
  assert.equal(camera.parseUrlMouseMode(), 'rotate');
  assert.equal(params.get('cameraPos'), 'north-west');
  assert.equal(params.get('skipIntro'), '1');
  assert.equal(params.get('characters'), '0');
  assert.equal(params.get('animals'), '0');
  assert.equal(params.get('robots'), '0');
  assert.equal(params.get('decor'), '0');
  assert.equal(params.get('mirrors'), '0');
  assert.equal(params.get('shadows'), '0');
  assert.equal(params.get('moonShadows'), '0');
  assert.equal(params.get('weather'), '0');
  assert.equal(params.get('ui'), '0');
  assert.equal(camera.parseUrlHideUI(), true);

  camera.updateUrlHideUI(false);
  assert.equal(window.location.searchParams.get('ui'), '1');
  assert.equal(camera.parseUrlHideUI(), false);

  camera.updateUrlHideUI(true);
  assert.equal(window.location.searchParams.has('ui'), false);
  assert.equal(camera.parseUrlHideUI(), true);

  browser('?ha=1&ui=1&shadows=1');
  assert.equal(camera.parseUrlHideUI(), false);
  assert.equal(camera.getUrlParams().get('shadows'), '1');
});

it('filtre uniquement les hover menus domotiques dans la vue HA', () => {
  const domotic = [
    'lampCorridor',
    'lampBath',
    'lamp-toggle',
    'kolvatten-toggle',
    'lamp-window-toggle',
    'lamp-garden-toggle',
    'socket-garden-toggle',
    'lamp-sink-toggle',
    'glassDoorV2ShutterPos',
    'tv-toggle',
    'ceiling-camera-fisheye',
    ...AIR_PERFORMER_ACTION_IDS,
  ];
  for (const id of domotic) {
    assert.equal(isDomoticPieAction(id), true, `Action domotique attendue : ${id}`);
  }

  const nonDomotic = [
    'fridge',
    'fridge-crisper-toggle',
    'freezer',
    'smart-object:::cuisine-group:::cook-stove',
    'ninja',
    'syck-rc003a-lid',
    'entryDoor',
    'eastGlassDoor',
    'glassDoorV2LeftOpen',
    'tv-clip-toggle',
    'desk2-screen-toggle',
    'airperformer-position',
    'bed-double',
    'wc-flush',
  ];
  for (const id of nonDomotic) {
    assert.equal(isDomoticPieAction(id), false, `Action non domotique rejetée : ${id}`);
  }

  assert.deepEqual(filterPieMenuActions(['tv-toggle', 'tv-clip-toggle', 'desk2-screen-toggle'], true), ['tv-toggle']);
  assert.deepEqual(filterPieMenuActions(['eastGlassDoor', 'glassDoorV2LeftOpen', 'glassDoorV2ShutterPos'], true), ['glassDoorV2ShutterPos']);
  assert.deepEqual(filterPieMenuActions(['fridge', 'fridge-crisper-toggle'], true), []);
  assert.deepEqual(filterPieMenuActions(['fridge', 'tv-toggle'], false), ['fridge', 'tv-toggle']);
  const reservations = 'sims-reservations:::sims-table';
  const smartObject = 'smart-object:::sofa-garden-east:::lounge';
  assert.deepEqual(filterPieMenuActions([reservations, smartObject], false, true), [reservations, smartObject]);
  assert.deepEqual(filterPieMenuActions([reservations, smartObject], false), []);
  assert.deepEqual(filterPieMenuActions([reservations, smartObject], true, true), []);
  assert.deepEqual(filterPieMenuActions(['select-character-marissa-sim'], false), ['select-character-marissa-sim']);
  assert.deepEqual(filterPieMenuActions(['select-character-marissa-sim'], true), []);
});
