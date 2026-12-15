const { it } = require('node:test');
const assert = require('node:assert/strict');
const { EventEmitter } = require('node:events');
const { mkdtemp, mkdir, rm, writeFile } = require('node:fs/promises');
const { tmpdir } = require('node:os');
const path = require('node:path');
const { sims4AnimationPlugin } = require('../../scripts/sims4-animation-plugin.ts');

it('réutilise les aperçus CAS et les régénère après une modification de préréglage', async () => {
  const root = await mkdtemp(path.join(tmpdir(), 'sims4-styles-cache-'));
  const httpServer = new EventEmitter();
  try {
    const scripts = path.join(root, 'scripts/sims4_pipeline');
    const presets = path.join(root, 'src/features/sims4-comparison');
    const publicDir = path.join(root, 'public');
    const catalog = path.join(publicDir, 'animations/sims4');
    await Promise.all([scripts, presets, catalog].map(dir => mkdir(dir, { recursive: true })));
    const preset = path.join(presets, 'sims4LuciaPreset.json');
    await writeFile(preset, 'a');
    await writeFile(path.join(catalog, 'catalog.json'), '{}');
    await writeFile(path.join(scripts, 'sims4_ondemand_worker.py'), `
import json
import sys
from pathlib import Path

root = Path(__file__).parents[2]
preset = (root / 'src/features/sims4-comparison/sims4LuciaPreset.json').read_text()
print(json.dumps({'ready': True}), flush=True)
for count, line in enumerate(sys.stdin, 1):
    request = json.loads(line)
    if request['clip'].endswith('0002') and count == 2:
        print(json.dumps({'id': request['id'], 'ok': False, 'error': 'échec temporaire'}), flush=True)
        continue
    result = f'{preset}:{count}'
    size = Path(request['out']).write_text(result)
    print(json.dumps({'id': request['id'], 'ok': True, 'bytes': size}), flush=True)
`);

    let styleHandler;
    sims4AnimationPlugin().configureServer({
      config: { root, publicDir },
      httpServer,
      middlewares: {
        use(prefix, handler) {
          if (prefix === '/api/sims4-styles') styleHandler = handler;
        },
      },
    });
    const preview = id => new Promise((resolve, reject) => {
      let status;
      styleHandler({ method: 'GET', url: `/preview/lucia~034aeecb:00000000:000000000000000${id}.glb` }, {
        writeHead: code => { status = code; },
        end: body => resolve([status, body.toString()]),
      }, () => reject(new Error('Aperçu non intercepté'))).catch(reject);
    });

    assert.deepEqual(await Promise.all([preview(1), preview(1)]), [[200, 'a:1'], [200, 'a:1']]);
    assert.deepEqual(await preview(2), [500, '{"error":"échec temporaire"}']);
    assert.deepEqual(await preview(2), [200, 'a:3']);
    assert.deepEqual(await preview(1), [200, 'a:1']);

    await writeFile(preset, 'b');
    assert.deepEqual(await preview(1), [200, 'b:1']);
  } finally {
    httpServer.emit('close');
    await rm(root, { recursive: true, force: true });
  }
});
