const { it } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { load } = require('../support/load-ts.cjs');

const ROOT = path.resolve(__dirname, '../..');

const simsProfiles = load('src/features/scene/character/simsProfiles.ts', {});
const sims4Types = load('src/features/sims4-comparison/sims4Types.ts', {});
const sims4Lara = load('src/features/sims4-comparison/sims4Lara.ts', {
  './sims4LaraPreset.json': require('../../src/features/sims4-comparison/sims4LaraPreset.json'),
  './sims4Types': sims4Types,
});
const sims4Lucia = load('src/features/sims4-comparison/sims4Lucia.ts', {
  './sims4LuciaPreset.json': require('../../src/features/sims4-comparison/sims4LuciaPreset.json'),
});
const sims4Variants = load('src/features/sims4-comparison/sims4Variants.ts', { './sims4Types': sims4Types });
const characterConfig = load('src/features/scene/characterConfig.ts', { './LaraVariants': {} });
const inventoryData = load('src/features/inventory/inventoryData.ts', {
  '@features/scene/shoeHatRackData': { SHOE_HAT_RACK: { width: 60, depth: 30, height: 170 } },
  './householdShowcaseItems.json': [],
  '@features/scene/character/simsProfiles': simsProfiles,
  '@features/scene/characterConfig': characterConfig,
  '@features/sims4-comparison/sims4Lara': sims4Lara,
  '@features/sims4-comparison/sims4Lucia': sims4Lucia,
  '@features/sims4-comparison/sims4Variants': sims4Variants,
}, source => source.replace(/import\.meta\.env\.BASE_URL/g, "'/'"));

it('inclut tous les Sims du foyer, toutes les variantes Lara auRig et les variantes Sims 4 dans Personnages', () => {
  const simItems = inventoryData.INVENTORY.filter(item => item.category === 'characters');
  const expectedIds = [
    ...Object.keys(simsProfiles.SIMS_LABELS),
    'lucia-sim',
    ...sims4Variants.SIMS4_REAL_VARIANTS.slice(1).map(v => `sims4-${v.id}`),
    ...characterConfig.ALL_LARA_CHARACTERS.filter(c => c.id !== 'native').map(c => `sims-${c.id}`),
  ];
  assert.deepEqual(simItems.map(item => item.id), expectedIds);
  for (const item of simItems) {
    assert.equal(characterConfig.isExtraCharacter(item.id), false, `${item.id} ne doit pas être masqué par extraCharacters`);
    assert.ok(item.glbPath, `${item.id} doit définir glbPath`);
    assert.ok(fs.existsSync(path.join(ROOT, 'public', item.glbPath)), `GLB introuvable : public/${item.glbPath}`);
  }
});

it('référence chaque Sim dans model-file-stats.json et previewRegistry.tsx', () => {
  const stats = JSON.parse(fs.readFileSync(path.join(ROOT, 'public/model-file-stats.json'), 'utf8'));
  const registrySrc = fs.readFileSync(path.join(ROOT, 'src/features/inventory/previewRegistry.tsx'), 'utf8');
  const inventorySrc = fs.readFileSync(path.join(ROOT, 'src/features/inventory/Inventory.tsx'), 'utf8');
  const simItems = inventoryData.INVENTORY.filter(item => item.category === 'characters');

  assert.match(inventorySrc, /items\.filter\(item => item\.id === 'sims-native'\)/);

  for (const item of simItems) {
    const key = '/' + item.glbPath.replace(/^\/+/, '');
    assert.ok(stats[key] && !stats[key].error, `Statistiques absentes pour ${key}`);
    if (item.id.startsWith('sims4-')) {
      assert.match(registrySrc, /SCENE_REGISTRY\[`sims4-\$\{variant\.id\}`\]/);
    } else if (characterConfig.ALL_LARA_CHARACTERS.some(c => `sims-${c.id}` === item.id)) {
      assert.match(registrySrc, /SCENE_REGISTRY\[`sims-\$\{char\.id\}`\]/);
    } else {
      assert.ok(registrySrc.includes(`SCENE_REGISTRY['${item.id}']`), `${item.id} absent de previewRegistry.tsx`);
    }
  }
});
