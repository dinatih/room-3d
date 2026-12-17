const { it } = require('node:test');
const assert = require('node:assert/strict');
require('../support/load-ts.cjs');
const {
  buildClipUrl,
  parseClipParam,
  resolveClipParam,
} = require('../../src/features/sims4-comparison/sims4UrlClip.ts');
const { listLocalAurigLoops } = require('../../src/features/sims4-comparison/localAurigScenes.ts');
const { DUO_ANIMATIONS } = require('../../src/features/scene/animations/duoAnimations.ts');

it('parseClipParam extrait et nettoie le paramètre clip de l’URL', () => {
  assert.equal(parseClipParam('?clip=a2o_coffin_sleep_getIn_x&skeleton=1'), 'a2o_coffin_sleep_getIn_x');
  assert.equal(parseClipParam('?clip=%20dance_loop%20'), 'dance_loop');
  assert.equal(parseClipParam('?clip=%20%20'), null);
  assert.equal(parseClipParam(''), null);
});

it('buildClipUrl met à jour ou supprime clip tout en préservant les autres paramètres', () => {
  assert.equal(
    buildClipUrl('http://localhost:5173/sims4-comparison.html?skeleton=1&laraAurig=lara', 'a2o_coffin_sleep_getIn_x'),
    '/sims4-comparison.html?skeleton=1&laraAurig=lara&clip=a2o_coffin_sleep_getIn_x'
  );
  assert.equal(
    buildClipUrl('http://localhost:5173/sims4-comparison.html?clip=old&skeleton=1', 'new_clip'),
    '/sims4-comparison.html?clip=new_clip&skeleton=1'
  );
  assert.equal(
    buildClipUrl('http://localhost:5173/sims4-comparison.html?clip=old&skeleton=1', null),
    '/sims4-comparison.html?skeleton=1'
  );
});

it('resolveClipParam résout catalogue EA, scènes importées et presets sans casse sensible', () => {
  const catalogClips = [
    { source: 'Base', name: 'a2o_coffin_sleep_getIn_x', prefix: 'a2o', category: 'coffin', ticks: 195, duration: 6.5 },
  ];
  const importedClips = [
    {
      source: 'Mods · WickedWhims',
      sceneId: 'ww-scene-01',
      name: 'ww-actor-x',
      prefix: 'a2a',
      category: 'WickedWhims',
      ticks: 120,
      duration: 4.0,
    },
  ];
  const presetClips = [
    {
      id: 'dance',
      name: 'dance_arm_swing',
      label: 'Danse',
      category: 'dance',
      sourceClip: 'a_dance_loop_x',
      ticks: 90,
      fps: 30,
      duration: 3.0,
      animatedBones: 60,
    },
  ];
  const sources = { catalogClips, importedClips, presetClips };

  assert.deepEqual(resolveClipParam('a2o_coffin_sleep_getIn_x', sources), {
    kind: 'catalog',
    clip: catalogClips[0],
  });
  assert.deepEqual(resolveClipParam('A2O_COFFIN_SLEEP_GETIN_X', sources), {
    kind: 'catalog',
    clip: catalogClips[0],
  });
  assert.deepEqual(resolveClipParam('ww-scene-01', sources), {
    kind: 'catalog',
    clip: importedClips[0],
  });
  assert.deepEqual(resolveClipParam('dance_arm_swing', sources), {
    kind: 'preset',
    clip: presetClips[0],
  });
  assert.deepEqual(resolveClipParam('a_dance_loop_x', sources), {
    kind: 'preset',
    clip: presetClips[0],
  });
  assert.equal(resolveClipParam('clip_inexistant_xyz', sources), null);
});

it('chaque rôle Miley ou Mixamo ouvre son duo sans entrée solo en double', () => {
  const loops = listLocalAurigLoops();
  const sources = { catalogClips: [], importedClips: loops.map(loop => loop.x), presetClips: [] };
  for (const { id, animA, animB } of DUO_ANIMATIONS) {
    const matches = loops.filter(loop => loop.scene.actors.some(actor => actor.asset === animA || actor.asset === animB));
    assert.equal(matches.length, 1, id);
    const [loop] = matches;
    assert.deepEqual(loop.scene.actors.map(actor => actor.asset), [animA, animB]);
    for (const query of [`duo-${id}`, animA, animB.toUpperCase()]) {
      assert.deepEqual(resolveClipParam(query, sources), { kind: 'catalog', clip: loop.x });
    }
  }
  assert.equal(resolveClipParam('blow-a-kiss', sources).clip.prefix, 'a');
});
