// Submission counts by object, including shadow and mirror passes. No per-draw GPU timers.
const fs = require('node:fs');
const path = require('node:path');
const { execFileSync } = require('node:child_process');
const { withBrowser } = require('../tests/support/browser.cjs');
process.env.ROOM_TEST_SUITE = 'perf';
process.env.ROOM_TEST_COMMIT = execFileSync('git', ['rev-parse', 'HEAD'], { encoding: 'utf8' }).trim();
process.env.ROOM_TEST_DIRTY = String(!!execFileSync('git', ['status', '--porcelain'], { encoding: 'utf8' }).trim());
fs.mkdirSync('test-results', { recursive: true });
const directory = fs.mkdtempSync(path.resolve('test-results/draw-submissions-'));
process.env.ROOM_TEST_RESULTS = directory;
const fixture = { ...require('../tests/fixtures/cases.cjs').performance[`studio-11-high-${process.argv.includes('--night') ? 'night' : 'day'}`], id: 'draw-submissions' };
fixture.captureReadPixels = process.argv.includes('--read-pixels');
fixture.localResourcesOnly = true;
// The BNF label uses Troika's remote Unicode fallback. Exclude this overlay
// from the offline object diagnostic, without changing the app or FPS cases.
fixture.query = { ...fixture.query, bnfMarker: '0' };
withBrowser(fixture, async (page, result) => {
  await new Promise(resolve => setTimeout(resolve, fixture.stableMs));
  let cpuRows;
  if (process.argv.includes('--cpu')) {
    console.log('Profil CPU : capture de 20 secondes…');
    const client = await page.createCDPSession();
    await client.send('Profiler.enable');
    await client.send('Profiler.start');
    await new Promise(resolve => setTimeout(resolve, 20000));
    const { profile } = await client.send('Profiler.stop');
    await client.detach();
    fs.writeFileSync(`${directory}/cpu.json`, JSON.stringify(profile));
    const nodes = new Map(profile.nodes.map(node => [node.id, node]));
    const parents = new Map(), self = new Map(), total = new Map();
    for (const node of profile.nodes) for (const child of node.children ?? []) parents.set(child, node.id);
    for (let i = 0; i < profile.samples.length; i++) {
      let id = profile.samples[i];
      const ms = profile.timeDeltas[i] / 1000;
      self.set(id, (self.get(id) ?? 0) + ms);
      while (id !== undefined) { total.set(id, (total.get(id) ?? 0) + ms); id = parents.get(id); }
    }
    cpuRows = [...nodes.values()].map(node => ({ ...node.callFrame, selfMs: self.get(node.id) ?? 0, totalMs: total.get(node.id) ?? 0 }))
      .filter(row => row.url.includes('/src/')).sort((a, b) => b.selfMs - a.selfMs);
    fs.writeFileSync(`${directory}/cpu-summary.json`, JSON.stringify(cpuRows, null, 2));
  }
  const data = await page.evaluate(async () => {
    const { resolveEntityKey } = await import('/src/features/scene/DevToolsCollector.tsx');
    const renderer = window.__THREE_GL__, main = window.__THREE_SCENE__;
    const render = renderer.render, direct = renderer.renderBufferDirect, shadow = renderer.shadowMap.render;
    const rows = new Map(), entities = new WeakMap();
    const initialReadPixels = window.__testReadPixels?.length;
    let pass = 'main', frames = 0;
    renderer.shadowMap.render = function(...args) {
      const previous = pass; pass = 'shadow';
      try { return shadow.apply(this, args); } finally { pass = previous; }
    };
    renderer.renderBufferDirect = function(camera, scene, geometry, material, object, group) {
      let entity = entities.get(object);
      if (!entity) { entity = resolveEntityKey(object, main); entities.set(object, entity); }
      const key = `${pass}: ${entity}`;
      const row = rows.get(key) ?? { pass, entity, calls: 0, triangles: 0, materials: new Map() };
      rows.set(key, row);
      const calls = renderer.info.render.calls, triangles = renderer.info.render.triangles;
      try { return direct.apply(this, arguments); }
      finally {
        row.calls += renderer.info.render.calls - calls;
        row.triangles += renderer.info.render.triangles - triangles;
        row.materials.set(material.uuid, material.name || material.type);
      }
    };
    await new Promise(resolve => {
      renderer.render = function(scene, camera) {
        const primary = scene === main && renderer.getRenderTarget() === null;
        const previous = pass; pass = primary ? 'main' : 'mirror';
        try { return render.call(this, scene, camera); }
        finally {
          pass = previous;
          if (primary && ++frames === 60) {
            renderer.render = render; renderer.renderBufferDirect = direct; renderer.shadowMap.render = shadow; resolve();
          }
        }
      };
    });
    return { frames, readPixels: window.__testReadPixels, readPixelsDuringCapture: initialReadPixels === undefined ? undefined : window.__testReadPixels.length - initialReadPixels,
      rows: [...rows.values()].map(row => ({ ...row, calls: row.calls / frames, triangles: row.triangles / frames, materials: [...row.materials.values()] })).sort((a, b) => b.calls - a.calls) };
  });
  fs.writeFileSync(`${directory}/submissions.json`, JSON.stringify(data, null, 2));
  if (fixture.captureReadPixels) console.log(`ReadPixels tracés dans la page : ${data.readPixels.length} ; pendant la capture : ${data.readPixelsDuringCapture}. Piles dans le rapport JSON.`);
  const markdown = ['# Dessins par objet et par image', '', `Commit : ${result.commit}. GPU : ${result.loaded.renderer}. Rendu : ${result.loaded.drawingBuffer.join(' × ')}.`, '',
    'Moyennes sur 60 images, PNJ actifs. Mesure de soumissions, pas de temps GPU par objet. Requêtes externes bloquées et repère BNF masqué (police distante).', '', '| Passe | Objet | Dessins/image | Triangles/image | Matériaux |', '| --- | --- | ---: | ---: | ---: |',
    ...data.rows.map(row => `| ${row.pass} | ${row.entity.replaceAll('|', '/')} | ${row.calls.toFixed(1)} | ${Math.round(row.triangles)} | ${row.materials.length} |`)];
  if (cpuRows) markdown.push('', '## Profil CPU applicatif', '', 'Échantillonnage sur 20 secondes avant le relevé des dessins. Temps propre et inclusif ; les temps inclusifs ne s’additionnent pas. Profil brut : cpu.json.', '',
    '| Fonction | Source | Propre (ms) | Inclusif (ms) |', '| --- | --- | ---: | ---: |',
    ...cpuRows.map(row => `| ${row.functionName.replaceAll('|', '/')} | ${new URL(row.url).pathname}:${row.lineNumber + 1} | ${row.selfMs.toFixed(1)} | ${row.totalMs.toFixed(1)} |`));
  fs.writeFileSync(`${directory}/report.md`, markdown.join('\n') + '\n');
  console.log(`Rapport Markdown : ${directory}/report.md`);
  console.log(`Rapport JSON : ${directory}/submissions.json`);
}).catch(error => { console.error(error); process.exitCode = 1; });
