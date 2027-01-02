const { it, afterEach } = require('node:test');
const assert = require('node:assert/strict');
const { load } = require('../support/load-ts.cjs');
const subjects = require('../../src/features/scene/camera/cameraSubjects.ts');
const camera = load('src/features/scene/camera/cameraUrlParams.ts', { './cameraSubjects': subjects });
const characters = require('../../src/features/scene/characterConfig.ts');
const previousWindow = global.window;
afterEach(() => { if (previousWindow === undefined) delete global.window; else global.window = previousWindow; });
function browser(query) {
  global.window = { location: new URL(`https://room.test/${query}`), history: {
    replaceState(_, __, url) { window.location = new URL(url); },
  } };
}
it('ouvre Dinatih en vue Studio sauf demande explicite d’une autre vue', () => {
  for (const [query, expected] of [['', 'fpv'], ['&fpv=1', 'fpv'], ['&follow=1', 'follow'], ['&target=plane', 'orbit']]) {
    browser(`?${query.replace(/^&/, '')}`);
    assert.equal(camera.parseUrlCameraMode(), expected);
  }
});
it('distingue le personnage actif de la cible dans les deux modes', () => {
  for (const mode of ['follow', 'fpv']) {
    browser(`?${mode}=1&target=character&character=marissa-sim`);
    assert.equal(camera.parseUrlCameraMode(), mode);
    assert.equal(camera.parseUrlCameraTarget(), 'character');
    assert.equal(characters.parseUrlActiveCharacter().id, 'marissa-sim');
    camera.updateUrlCameraMode(mode === 'fpv' ? 'follow' : 'fpv');
    assert.equal(window.location.searchParams.get('target'), mode === 'fpv' ? 'character' : null);
    assert.equal(window.location.searchParams.get('character'), 'marissa-sim');
  }
});
it('lit les noms publics et internes des sujets', () => {
  for (const subject of subjects.CAMERA_SUBJECTS) for (const value of [subject.target, subject.id]) {
    browser(`?target=${value}&character=marissa-sim`);
    assert.equal(camera.parseUrlCameraSubject(), subject.id);
    assert.equal(camera.parseUrlCameraTarget(), subject.id);
    assert.equal(camera.parseUrlCameraMode(), subjects.isSimsCameraSubject(subject.id) ? 'follow' : 'fpv');
    camera.updateUrlCameraMode('follow');
    assert.equal(window.location.searchParams.get('target'), subject.target);
    assert.equal(characters.parseUrlActiveCharacter().id, 'marissa-sim');
  }
});
it('conserve le mode suivi ou FPV demandé pour chacun des Sims', () => {
  for (const id of ['simsa', 'dinatih', 'marissa-sim', 'rosanna-sim']) for (const key of ['follow', 'fpv']) {
    browser(`?${key}=${id}`);
    assert.equal(camera.parseUrlCameraSubject(), id);
    assert.equal(camera.parseUrlCameraMode(), key);
  }
});
it('normalise les raccourcis fpv=objet, follow=objet et cameraTarget=objet sans perdre la cible', () => {
  for (const key of ['fpv', 'follow', 'cameraTarget']) for (const value of ['ushiro', 'ulotte', 'microduck', 'jumper']) {
    browser(`?${key}=${value}&character=marissa-sim&lightsHD=1`);
    const subject = subjects.resolveCameraSubject(value);
    assert.equal(camera.parseUrlCameraSubject(), subject);
    assert.equal(camera.parseUrlCameraMode(), key === 'follow' ? 'follow' : 'fpv');
    camera.updateUrlCameraMode('follow');
    assert.equal(window.location.searchParams.get('target'), value);
    assert.equal(window.location.searchParams.get('follow'), '1');
    if (key !== 'follow') assert.equal(window.location.searchParams.has(key), false);
    assert.equal(window.location.searchParams.get('character'), 'marissa-sim');
    assert.equal(window.location.searchParams.get('lightsHD'), '1');
    camera.updateUrlCameraMode('fpv');
    assert.equal(camera.parseUrlCameraMode(), 'fpv');
    assert.equal(camera.parseUrlCameraSubject(), subject);
  }
});
it('donne priorité à target sur les raccourcis et traite les drapeaux booléens comme des modes', () => {
  browser('?fpv=ulotte&target=ushiro');
  assert.equal(camera.parseUrlCameraSubject(), 'ushiro');
  for (const query of ['?fpv', '?fpv=1', '?fpv=true']) {
    browser(query); assert.equal(camera.parseUrlCameraSubject(), null); assert.equal(camera.parseUrlCameraMode(), 'fpv');
  }
  browser('?follow=0&target=studio');
  assert.equal(camera.parseUrlCameraSubject(), null);
  assert.equal(camera.parseUrlCameraMode(), 'orbit');
});
it('conserve le mode FPV explicite après sérialisation', () => {
  for (const query of ['', '?mode=fpv', '?fpv=1', '?camera=follow', '?cam=orbit', '?cameraMovement=orbit']) {
    browser(query);
    camera.updateUrlCameraMode('fpv', 'character');
    camera.updateUrlCameraTarget('character');
    camera.updateUrlArrowControl('camera');
    assert.equal(window.location.search, '?fpv=1');
    assert.equal(camera.parseUrlCameraMode(), 'fpv');
  }
});
it('décrit les vues et les grilles sans mode et permet leur relecture', () => {
  for (const target of ['studio', 'inventoryObjectGrid', 'character', 'ushiro']) {
    browser('?character=marissa-sim&lightsHD=1');
    camera.updateUrlCameraMode('orbit', target);
    assert.equal(camera.parseUrlCameraMode(), 'orbit');
    assert.equal(camera.parseUrlCameraTarget(), target);
    assert.equal(window.location.searchParams.has('mode'), false);
    assert.equal(window.location.searchParams.get('lightsHD'), '1');
    camera.updateUrlCameraMode('fpv', 'character');
    assert.equal(camera.parseUrlCameraMode(), 'fpv');
    assert.equal(window.location.search, '?character=marissa-sim&lightsHD=1&fpv=1');
  }
  for (const mode of ['iso', 'top']) {
    browser('');
    camera.updateUrlCameraMode(mode, 'studio');
    assert.equal(camera.parseUrlCameraMode(), 'orbit');
    assert.equal(camera.parseUrlCameraProjection(), 'ortho');
    if (mode === 'top') assert.equal(camera.parseUrlCameraElevation(), 90);
  }
});
it('conserve les pivots et les angles orbitaux, y compris dans les liens hash', () => {
  for (const query of ['?target=studio&cameraPos=north-east', '#/?target=studio&cameraPos=north-east']) {
    browser(query);
    assert.equal(camera.parseUrlCameraMode(), 'orbit');
    assert.equal(camera.parseUrlCameraSubject(), null);
    assert.equal(camera.parseUrlCameraPos().posKey, 'north-east');
    camera.updateUrlCameraMode('orbit');
    assert.equal(window.location.searchParams.get('target'), 'studio');
    assert.equal(window.location.searchParams.get('cameraPos'), 'north-east');
  }
});
it('refuse les cibles inconnues au lieu de choisir silencieusement un personnage', () => {
  browser('?target=inconnu');
  assert.throws(() => camera.parseUrlCameraTarget(), /Cible caméra inconnue/);
  assert.throws(() => camera.parseUrlCameraMode(), /Cible caméra inconnue/);
  browser('?target=marissa');
  assert.equal(characters.parseUrlActiveCharacter(), undefined);
  assert.throws(() => camera.parseUrlCameraTarget(), /Cible caméra inconnue/);
});
it('préserve les paramètres étrangers dans une URL avec recherche et hash', () => {
  browser('?target=studio&character=marissa-sim#/?keep=yes&mode=orbit');
  camera.updateUrlCameraMode('orbit');
  assert.equal(window.location.hash, '#/?keep=yes');
  assert.equal(window.location.searchParams.get('character'), 'marissa-sim');
});

it('ouvre le debug raytracing en perspective fixe sur le studio, sans intro', () => {
  browser('?raytracing=debug&fpv=1&follow=shiba&target=ushiro&projection=ortho&cameraPos=top&cameraMovement=orbit');
  assert.equal(camera.isRaytracingUrl(), true);
  assert.equal(camera.parseUrlCameraMode(), 'orbit');
  assert.equal(camera.parseUrlCameraTarget(), 'studio');
  assert.equal(camera.parseUrlCameraProjection(), 'persp');
  assert.equal(camera.parseUrlCameraMovement(), 'fix');
  assert.equal(camera.parseUrlCameraPos(), null);
  assert.equal(camera.parseUrlSkipIntro(), true);
});
it('construit une URL ?raytracing=debug sans la vue courante', () => {
  browser('studio.html?fpv=1&follow=shiba&target=ushiro#section');
  assert.equal(camera.isRaytracingUrl(), false);
  assert.equal(camera.getDefaultRaytracingUrl(), '/studio.html?raytracing=debug');
});
it('place la caméra debug sous la TV et vise le centre au tiers des murs', () => {
  browser('?raytracing=debug');
  const THREE = require('three');
  const constants = load('src/features/scene/camera/cameraConstants.ts', {
    three: THREE,
    '../wallData': { ROOM_W: 316, ROOM_D: 405, WALL_H: 250 },
    '../tvData': { TV_POSITION: [288, 219.5, 50], TV_H: 41 },
    '../cameraState': { cameraState: {} },
  });
  const { getIntroTargetPose } = load('src/features/scene/camera/cameraIntroTransition.ts', {
    three: THREE, '../cameraState': { cameraState: {} },
    './cameraConstants': constants, './cameraUrlParams': camera,
  });
  const pose = getIntroTargetPose('orbit');
  assert.deepEqual(pose.pos.toArray(), [288, 178.5, 50]);
  assert.deepEqual(pose.target.toArray(), [158, 250 / 3, 202.5]);
});

it('utilise camera comme contrôle par défaut pour tous les modes et toutes les cibles', () => {
  for (const query of ['', '?fpv=1', '?fpv=1&target=character', '?follow=1&target=ushiro', '?target=studio']) {
    browser(query);
    assert.equal(camera.parseUrlArrowControl(), 'camera');
    camera.updateUrlArrowControl('camera');
    assert.equal(window.location.searchParams.has('arrowControl'), false);
    camera.updateUrlArrowControl('character');
    assert.equal(window.location.searchParams.get('arrowControl'), 'character');
    assert.equal(camera.parseUrlArrowControl(), 'character');
  }
});
