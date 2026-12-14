const assert = require('node:assert/strict');
const launchBrowser = require('../../scripts/browser-test-options.cjs');

const origin = process.env.ROOM_TEST_ORIGIN || 'http://127.0.0.1:5173';
const noWebGL = process.argv.includes('--no-webgl');
const canvasSelector = '.style-stage-canvas canvas[data-engine]';

async function waitForSim(page, name) {
  await page.waitForFunction(actorName => {
    const stage = document.querySelector('#style-preview');
    if (stage?.querySelector('h2')?.textContent !== actorName
        || stage.querySelector('[aria-busy]')?.getAttribute('aria-busy') !== 'false') return false;
    const canvas = stage.querySelector('.style-stage-screen');
    if (!canvas) return false;
    const context = canvas.getContext('2d', { willReadFrequently: true });
    // Sample the surface Chrome displays. The center of a full-body view falls on the torso.
    return context?.getImageData(canvas.width >> 1, canvas.height >> 1, 1, 1).data[3] > 0;
  }, {}, name);
}

async function main() {
  const args = ['--no-sandbox', '--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--disable-dev-shm-usage'];
  if (noWebGL) args.push('--disable-webgl');
  const browser = await launchBrowser({ args });
  try {
    const page = await browser.newPage();
    await page.setViewport({ width: 1250, height: 755, deviceScaleFactor: 1.25 });
    await page.setRequestInterception(true);
    page.on('request', request => {
      if (request.url().startsWith(`${origin}/`) || /^(blob|data):/.test(request.url())) void request.continue();
      else void request.abort();
    });
    await page.goto(`${origin}/create-sims-styles.html`, { waitUntil: 'domcontentloaded' });
    await page.waitForSelector('.style-catalogue-card', { timeout: 60000 });

    if (noWebGL) {
      await page.waitForFunction(() => document.querySelector('#style-preview [role="alert"]')
        ?.textContent.includes('WebGL indisponible'));
      await page.waitForFunction(() => [...document.querySelectorAll('#style-preview button')]
        .some(button => button.textContent.trim() === 'Réessayer l’aperçu'));
      assert.ok(await page.$('.style-catalogue-card'));
      console.log('Le diagnostic WebGL apparaît et le catalogue reste disponible.');
      return;
    }

    await waitForSim(page, 'Lucia Sims');
    const pageNumber = page.locator('#style-page-number');
    const firstItem = await page.$eval('.style-catalogue-card', card => card.textContent);
    await pageNumber.fill('10');
    await page.locator('nav[aria-label="Pages du catalogue"] button[type="submit"]').click();
    await page.waitForFunction(item => document.querySelector('.style-catalogue-card')?.textContent !== item, {}, firstItem);
    await pageNumber.fill('1');
    await page.keyboard.press('Enter');
    await page.waitForFunction(item => document.querySelector('.style-catalogue-card')?.textContent === item, {}, firstItem);
    await page.locator('.style-actor::-p-text(Curvy Max)').click();
    await waitForSim(page, 'Curvy Max');
    assert.equal(await page.$$eval('#style-animation option', options => options.length), 16);
    const surface = '.style-stage-screen';
    const fixed = await page.$eval(surface, canvas => canvas.toDataURL());
    await page.select('#style-animation', 'wave_friendly');
    const pause = page.locator('#style-preview button::-p-text(Pause)').setTimeout(15000);
    await pause.wait();
    await page.waitForFunction((selector, previous) => document.querySelector(selector).toDataURL() !== previous,
      {}, surface, fixed);
    await pause.click();
    await page.locator('#style-preview button::-p-text(Lire)').wait();
    await page.select('#style-animation', '');
    await page.waitForFunction((selector, previous) => document.querySelector(selector).toDataURL() === previous,
      {}, surface, fixed);
    console.log('Curvy Max joue une animation du lot de 15 et revient à la pose fixe.');
    await page.locator('.style-actor::-p-text(Lucia Sims)').click();
    await waitForSim(page, 'Lucia Sims');

    assert.equal(await page.$('::-p-text(Inclure les références sans aperçu)'), null);
    for (const style of ['Tresses', 'Couettes', 'Queues de cheval']) {
      await page.select('select[aria-label="Style"]', style);
      assert.ok(await page.$('.style-catalogue-card'), style);
    }
    await page.locator('.style-category::-p-text(Hauts)').click();
    assert.deepEqual(await page.select('select[aria-label="Style"]', 'Débardeurs'), ['Débardeurs']);
    assert.deepEqual(await page.select('select[aria-label="Matière"]', 'Coton'), ['Coton']);
    await page.waitForSelector('.style-catalogue-card');
    await page.locator('.style-category::-p-text(Coiffures)').click();
    const originalCanvas = await page.$(canvasSelector);
    const lookResponse = page.waitForResponse(response => response.url().includes('/preview/lucia~') && response.ok());
    await page.click('button[aria-label^="Afro Medium"]');
    await lookResponse;
    await waitForSim(page, 'Lucia Sims');
    const itemLink = new URL(page.url());
    assert.ok(itemLink.searchParams.get('item'));
    assert.equal(itemLink.searchParams.get('actor'), 'lucia');
    const linkedHair = await page.$eval('.style-look-part[title*="Afro"]', item => item.title);

    for (const view of ['Dos', 'Face']) {
      await page.locator(`#style-preview button::-p-text(${view})`).click();
      await waitForSim(page, 'Lucia Sims');
      assert.equal(await page.$eval('.style-view-button[aria-pressed="true"]', button => button.textContent), view);
    }

    for (const actor of ['dinatih', 'Sims standard', 'Curvy Max', 'Lucia Sims']) {
      const button = await page.evaluateHandle(name => [...document.querySelectorAll('.style-actor')]
        .find(element => element.textContent.trim() === name), actor);
      await button.asElement().click();
      await button.dispose();
      await waitForSim(page, actor);
      if (actor === 'Curvy Max') {
        const equipped = await page.$$eval('.style-look-part .font-monospace', items => items.map(item => item.textContent));
        assert.deepEqual(equipped, [
          'yfTop_BraSports_Black', 'yfBottom_ShortShorts_Black',
          'yfShoes_CrossTrainersAthletic_White', 'yfHair_PonyTailTight_Red',
        ]);
      }
      assert.equal(await originalCanvas.evaluate((canvas, selector) => canvas === document.querySelector(selector),
        canvasSelector), true, 'Les Sims doivent partager le même contexte de rendu');
    }

    const contextLoss = await originalCanvas.evaluateHandle(canvas => canvas.getContext('webgl2').getExtension('WEBGL_lose_context'));
    await contextLoss.evaluate(extension => extension.loseContext());
    await page.waitForFunction(() => document.querySelector('#style-preview [role="alert"]')
      ?.textContent.includes('Le rendu 3D a été interrompu'));
    await page.$eval('.style-stage-screen', canvas => canvas.getContext('2d').clearRect(0, 0, canvas.width, canvas.height));
    await contextLoss.evaluate(extension => extension.restoreContext());
    await waitForSim(page, 'Lucia Sims');
    assert.equal(await page.$('#style-preview [role="alert"]'), null);
    await page.goto(itemLink.href, { waitUntil: 'domcontentloaded' });
    await waitForSim(page, 'Lucia Sims');
    assert.equal(await page.$eval('.style-look-part[title*="Afro"]', item => item.title), linkedHair);
    assert.match(await page.$eval('.style-source', detail => detail.textContent), /Afro Medium/);
    console.log('Les quatre Sims sont visibles après essayage, changement de personnage et restauration du contexte.');
  } finally {
    await browser.close();
  }
}

main().catch(error => { console.error(error); process.exitCode = 1; });
