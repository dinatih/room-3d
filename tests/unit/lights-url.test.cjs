const { it, afterEach } = require('node:test');
const assert = require('node:assert/strict');
const { load } = require('../support/load-ts.cjs');
const camera = load('src/features/scene/camera/cameraUrlParams.ts', {
  './cameraSubjects': require('../../src/features/scene/camera/cameraSubjects.ts'),
});
const previousWindow = global.window;
afterEach(() => { if (previousWindow === undefined) delete global.window; else global.window = previousWindow; });
const { parseUrlLayerOverrides, updateUrlLayer } = load('src/features/scene/store/layerUrlParams.ts', {
  '../character/laraOutfits': require('../../src/features/scene/character/laraOutfits.ts'),
  '../character/simsProfiles': require('../../src/features/scene/character/simsProfiles.ts'),
  './debugPresets': require('../../src/features/scene/store/debugPresets.ts'),
  '../camera/cameraUrlParams': camera,
});
function browser(href) {
  global.window = { location: new URL(href), history: {
    replaceState(_, __, url) { window.location = new URL(url); },
  } };
}
it('active et désactive les ombres lunaires indépendamment des ombres générales et conserve le choix dans l’URL', () => {
  browser('https://room.test/?shadows=1&perfGraph=1');
  updateUrlLayer('moonShadows', true);
  assert.equal(window.location.searchParams.get('moonShadows'), '1');
  assert.equal(parseUrlLayerOverrides().moonShadows, true);
  assert.equal(parseUrlLayerOverrides().shadows, true);
  assert.equal(window.location.searchParams.get('perfGraph'), '1');
  updateUrlLayer('moonShadows', false);
  assert.equal(window.location.searchParams.has('moonShadows'), false);
});
it('reads HD lighting on, off and hash URL flags', () => {
  for (const [query, expected] of [['?lightsHD=1', true], ['?lightsHD=0', false], ['?lightsHD', true], ['#/?lightsHD=1', true]]) {
    browser(`https://room.test/${query}`);
    assert.equal(parseUrlLayerOverrides().lightsHD, expected);
  }
});
it('persists the lighting toggle and preserves unrelated URL parameters', () => {
  browser('https://room.test/?perfGraph=1');
  updateUrlLayer('lightsHD', true);
  assert.equal(window.location.searchParams.get('lightsHD'), '1');
  assert.equal(parseUrlLayerOverrides().lightsHD, true);
  updateUrlLayer('lightsHD', false);
  assert.equal(window.location.searchParams.has('lightsHD'), false);
  assert.equal(window.location.searchParams.get('perfGraph'), '1');
});
it('restaure la grille perruques depuis son paramètre et le retire à la fermeture', () => {
  browser('https://room.test/?target=inventoryObjectGrid&wigGrid=1');
  assert.equal(parseUrlLayerOverrides().wigGrid, true);
  updateUrlLayer('wigGrid', false);
  assert.equal(window.location.searchParams.has('wigGrid'), false);
  assert.equal(window.location.searchParams.get('target'), 'inventoryObjectGrid');
});
it('désactive le repère BNF depuis l’URL et conserve son état après rechargement', () => {
  browser('https://room.test/?target=studio&bnfMarker=0');
  assert.equal(parseUrlLayerOverrides().bnfMarker, false);
  updateUrlLayer('bnfMarker', true);
  assert.equal(window.location.searchParams.has('bnfMarker'), false);
  updateUrlLayer('bnfMarker', false);
  assert.equal(window.location.searchParams.get('bnfMarker'), '0');
  assert.equal(parseUrlLayerOverrides().bnfMarker, false);
  assert.equal(window.location.searchParams.get('target'), 'studio');
});
it('partage le squelette entre scène et inventaire via son paramètre URL', () => {
  for (const [query, expected] of [['?skeleton=1', true], ['?skeleton=0', false], ['?skeleton', true], ['#/?skeleton=1', true]]) {
    browser(`https://room.test/${query}`);
    assert.equal(parseUrlLayerOverrides().skeleton, expected);
  }
  browser('https://room.test/?inventory=animals&item=ushiro&perfGraph=1');
  updateUrlLayer('skeleton', true);
  assert.equal(window.location.searchParams.get('skeleton'), '1');
  assert.equal(parseUrlLayerOverrides().skeleton, true);
  assert.equal(window.location.searchParams.get('item'), 'ushiro');
  updateUrlLayer('skeleton', false);
  assert.equal(window.location.searchParams.has('skeleton'), false);
  assert.equal(window.location.searchParams.get('inventory'), 'animals');
});

it('retire aussi le squelette des anciens liens à paramètres dans le hash', () => {
  browser('https://room.test/#/?inventory=animals&skeleton=1');
  updateUrlLayer('skeleton', false);
  assert.equal(window.location.hash, '#/?inventory=animals');
  assert.equal(parseUrlLayerOverrides().skeleton, undefined);
  updateUrlLayer('skeleton', true);
  assert.equal(window.location.searchParams.get('skeleton'), '1');
  assert.equal(window.location.hash, '#/?inventory=animals');
});

it('masque et réaffiche le foyer sans effacer le personnage actif', () => {
  browser('https://room.test/?character=marissa-sim&characterCount=4');
  assert.equal(parseUrlLayerOverrides().characterCount, 4);
  assert.equal(parseUrlLayerOverrides().character, true);
  updateUrlLayer('character', false);
  assert.equal(parseUrlLayerOverrides().character, false);
  assert.equal(window.location.search, '?character=marissa-sim&characterCount=0');
  updateUrlLayer('character', true, 4);
  assert.equal(window.location.search, '?character=marissa-sim&characterCount=4');
  updateUrlLayer('character', true);
  assert.equal(parseUrlLayerOverrides().character, undefined);
  assert.equal(window.location.search, '?character=marissa-sim');
});

it('lit les effectifs réduits et le foyer complet depuis les liens du Studio', () => {
  for (const [value, count] of [['0', 0], ['1', 1], ['8', 8], ['all', 11]]) {
    browser(`https://room.test/?debug=studio-only&characterCount=${value}`);
    const overrides = parseUrlLayerOverrides();
    assert.equal(overrides.characterCount, count);
    assert.equal(overrides.character, count > 0);
  }
  browser('https://room.test/#/?target=studio&characterCount=2');
  updateUrlLayer('character', true, 6);
  assert.equal(parseUrlLayerOverrides().characterCount, 6);
  assert.equal(camera.getUrlParams().get('target'), 'studio');
});
