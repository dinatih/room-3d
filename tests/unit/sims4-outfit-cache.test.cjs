const { it } = require('node:test');
const assert = require('node:assert/strict');
const { mkdtemp, mkdir, rename, rm, utimes, writeFile } = require('node:fs/promises');
const { tmpdir } = require('node:os');
const path = require('node:path');
const { sims4AnimationPlugin } = require('../../scripts/sims4-animation-plugin.ts');

it('associe les choix du catalogue à la même révision que les tenues en cache', async () => {
  const publicDir = await mkdtemp(path.join(tmpdir(), 'sims4-outfit-cache-'));
  try {
    const root = path.resolve(__dirname, '../..');
    const catalogDir = path.join(publicDir, 'animations/sims4');
    const indexPath = path.join(catalogDir, 'clothing_worker_index.json');
    const cacheDir = path.join(catalogDir, 'cache');
    await mkdir(catalogDir, { recursive: true });

    const updateIndex = async hair => {
      await writeFile(indexPath + '.tmp', JSON.stringify({
        counts: { hair: hair.length },
        items: { hair: hair.map(name => [name]) },
      }));
      await rename(indexPath + '.tmp', indexPath);
    };

    const middlewares = [];
    sims4AnimationPlugin().configureServer({
      config: { root, publicDir },
      middlewares: { use: (...args) => middlewares.push(args.at(-1)) },
    });
    const request = (handler, url) => new Promise((resolve, reject) => {
      let status;
      handler({ url, method: 'GET' }, {
        writeHead: code => { status = code; },
        end: body => resolve({ status, body: body.toString() }),
      }, () => reject(new Error(`Requête non interceptée : ${url}`))).catch(reject);
    });
    const loadIndex = async () => {
      const { status, body } = await request(middlewares[0], '/animations/sims4/clothing_index.json');
      assert.equal(status, 200);
      return JSON.parse(body);
    };
    const outfitPath = (revision, hair) => `outfits/${revision}/outfit_standard_f0_-1_0_${hair}.glb`;
    const cacheOutfit = async (relativePath, body) => {
      const file = path.join(cacheDir, relativePath);
      await mkdir(path.dirname(file), { recursive: true });
      await writeFile(file, body);
    };

    await updateIndex(['Coupe A', 'Coupe B']);
    const old = await loadIndex();
    const oldOutfit = outfitPath(old.revision, 0);
    await cacheOutfit(oldOutfit, 'Coupe A');

    await updateIndex(['Coupe B', 'Coupe A']);
    const current = await loadIndex();
    assert.notEqual(current.revision, old.revision);
    assert.deepEqual(current.categories.hair, ['Coupe B', 'Coupe A']);
    const newOutfit = outfitPath(current.revision, 0);
    await cacheOutfit(newOutfit, 'Coupe B');
    assert.deepEqual(await request(middlewares[1], '/' + newOutfit), { status: 200, body: 'Coupe B' });
    assert.deepEqual(await request(middlewares[1], '/' + oldOutfit), { status: 200, body: 'Coupe A' });
    await utimes(path.join(cacheDir, oldOutfit), 0, 0);
    assert.equal((await request(middlewares[1], '/' + oldOutfit)).status, 409);
    assert.equal((await request(middlewares[1], '/' + outfitPath(old.revision, 1))).status, 409);
  } finally {
    await rm(publicDir, { recursive: true, force: true });
  }
});
