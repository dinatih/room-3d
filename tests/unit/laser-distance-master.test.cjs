const { it } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const { NodeIO, getBounds } = require('@gltf-transform/core');

it('utilise le modèle du télémètre, avec les dimensions du modèle exporté', async () => {
  const item = 'items/distancemaster-compact/distancemaster-compact.glb';
  const catalog = fs.readFileSync('src/features/scene/items/staticGlbCatalog.tsx', 'utf8');
  assert.ok(catalog.includes(`LaserDistanceMaster = createStaticGlbItem('/${item}')`));
  const document = await new NodeIO().read(`public/${item}`);
  const scene = document.getRoot().getDefaultScene();
  assert.ok(scene, 'Le télémètre doit avoir une scène par défaut');
  const { min, max } = getBounds(scene);
  for (const [axis, expected] of [4.78, 10.08, 2.865].entries()) {
    const size = (max[axis] - min[axis]) * 100;
    assert.ok(Math.abs(size - expected) < 0.001, `dimension ${axis} du télémètre : ${size} cm`);
  }
});
