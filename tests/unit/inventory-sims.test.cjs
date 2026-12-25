const { it } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { load } = require('../support/load-ts.cjs');

const ROOT = path.resolve(__dirname, '../..');

const { SIMS_LABELS } = require('../../src/features/scene/sims4/autonomy/simsProfiles.ts');
const { SIMS4_EXTRA_PRESETS } = require('../../src/features/sims4-comparison/sims4Characters.ts');
const { SIMS4_REAL_VARIANTS } = require('../../src/features/sims4-comparison/sims4Variants.ts');
const loadInventory = mode => load('src/features/inventory/inventoryData.ts', {
  '@features/scene/shoeHatRackData': { SHOE_HAT_RACK: { width: 60, depth: 30, height: 170 } },
  './householdShowcaseItems.json': [],
  './inventoryCategories': require('../../src/features/inventory/inventoryCategories.ts'),
  '@features/scene/sims4/autonomy/simsProfiles': require('../../src/features/scene/sims4/autonomy/simsProfiles.ts'),
  '@features/scene/characterConfig': require('../../src/features/scene/characterConfig.ts'),
  '@features/sims4-comparison/sims4Characters': { SIMS4_EXTRA_PRESETS },
  '@features/sims4-comparison/sims4Lucia': require('../../src/features/sims4-comparison/sims4Lucia.ts'),
  '@features/sims4-comparison/sims4Marissa': require('../../src/features/sims4-comparison/sims4Marissa.ts'),
  '@features/sims4-comparison/sims4Variants': { SIMS4_REAL_VARIANTS },
}, source => source
  .replace(/import\.meta\.env\.BASE_URL/g, "'/'")
  .replace(/import\.meta\.env\.MODE/g, JSON.stringify(mode)));
const inventoryData = loadInventory('development');

it('garde les fiches des Sims et réserve les liens vers les outils locaux au build standard', () => {
  const sims = inventoryData.INVENTORY.filter(item => item.category === 'characters');
  const publishedSims = loadInventory('pages').INVENTORY.filter(item => item.category === 'characters');
  const isLocalTool = link => /\/(?:sims4-comparison|create-sims-styles)\.html\b/.test(link.href);
  assert.ok(sims.some(item => item.links?.some(isLocalTool)));
  assert.deepEqual(publishedSims, sims.map(item => ({
    ...item,
    ...(item.links && { links: item.links.filter(link => !isLocalTool(link)) }),
  })));
});

it('inclut tous les Sims du foyer et les variantes Sims 4 dans Personnages', () => {
  const simItems = inventoryData.INVENTORY.filter(item => item.category === 'characters');
  const expectedIds = [
    ...Object.keys(SIMS_LABELS),
    ...SIMS4_REAL_VARIANTS.slice(1).map(v => `sims4-${v.id}`),
  ];
  assert.deepEqual(simItems.map(item => item.id).sort(), expectedIds.sort());
  for (const item of simItems) {
    assert.ok(item.glbPath, `${item.id} doit définir glbPath`);
    assert.ok(fs.existsSync(path.join(ROOT, 'public', item.glbPath)), `GLB introuvable : public/${item.glbPath}`);
  }
});

it('référence chaque Sim dans model-file-stats.json et previewRegistry.tsx', () => {
  const stats = JSON.parse(fs.readFileSync(path.join(ROOT, 'public/model-file-stats.json'), 'utf8'));
  const registrySrc = fs.readFileSync(path.join(ROOT, 'src/features/inventory/previewRegistry.tsx'), 'utf8');
  const simItems = inventoryData.INVENTORY.filter(item => item.category === 'characters');


  for (const item of simItems) {
    const key = '/' + item.glbPath.replace(/^\/+/, '');
    assert.ok(stats[key] && !stats[key].error, `Statistiques absentes pour ${key}`);
    if (item.id.startsWith('sims4-')) {
      assert.match(registrySrc, /SCENE_REGISTRY\[`sims4-\$\{variant\.id\}`\]/);
    } else if (Object.keys(SIMS4_EXTRA_PRESETS).some(id => `${id}-sim` === item.id)) {
      assert.match(registrySrc, /SCENE_REGISTRY\[`\$\{id\}-sim`\]/);
    } else {
      assert.ok(registrySrc.includes(`SCENE_REGISTRY['${item.id}']`), `${item.id} absent de previewRegistry.tsx`);
    }
  }
});
