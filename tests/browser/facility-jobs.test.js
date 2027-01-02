require('./helpers/world-ready');
const test = require('node:test');
const assert = require('node:assert/strict');
const http = require('node:http');
const fs = require('node:fs');
const path = require('node:path');
const { chromium } = require('playwright');

const ROOT = path.join(__dirname, '..', '..');
const TYPES = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css' };

const WORLD = {
    currentYear: 30,
    places: [{ id: 'town', name: 'Harbour', displayName: 'Harbour' }],
    characters: [{ id: 'a', name: 'Ada', gender: 'female', birthYear: 1, birthplaceId: 'town' }],
    settlementData: { town: { featureIds: ['infirmary'], facilityStaff: [
        { id: 's', featureId: 'infirmary', characterId: 'a', title: 'Nurse', annualWage: 10, startYear: 20, endYear: null }
    ] } }
};

test('a settlement facility post shows on the timeline and the character', async (t) => {
    const server = http.createServer((req, res) => {
        const file = path.resolve(ROOT, '.' + decodeURIComponent((req.url || '/').split('?')[0]));
        if (!file.startsWith(ROOT + path.sep)) { res.statusCode = 403; return res.end(); }
        fs.readFile(file, (err, body) => {
            if (err) { res.statusCode = 404; return res.end(); }
            res.setHeader('content-type', TYPES[path.extname(file)] || 'text/plain');
            res.end(body);
        });
    });
    await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
    const browser = await chromium.launch(process.env.CHROMIUM_PATH
        ? { executablePath: process.env.CHROMIUM_PATH } : {});
    t.after(async () => { await browser.close(); server.close(); });
    const page = await browser.newPage();
    await page.route(/fonts\.(googleapis|gstatic)/, (route) => route.abort());
    const errors = [];
    page.on('pageerror', (error) => errors.push(error.message));
    const base = `http://127.0.0.1:${server.address().port}/`;

    await page.goto(base + 'Timeline.html');
    await page.evaluate(async (world) => {
        Object.assign(window.masterData.data, world);
        await window.saveMasterData();
    }, WORLD);
    await page.waitForTimeout(500);
    await page.reload();
    await page.locator('#eventList', { hasText: 'Ada started as Nurse at the Infirmary' }).waitFor();
    await page.locator('#eventList [data-person="a"]').first().click();
    assert.match(await page.locator('#lifeView').textContent(), /Nurse at the Infirmary, Harbour/);

    await page.goto(base + 'CharacterManager.html');
    await page.locator('[data-action="select-character"]', { hasText: 'Ada' }).first().click();
    await page.click('[data-tab="skills"]');
    const employment = page.locator('[data-action="toggle-section"]', { hasText: 'Employment' });
    if (await employment.getAttribute('aria-expanded') !== 'true') await employment.click();
    const row = page.locator('.character-tab-rank-row', { hasText: 'Nurse' });
    await row.waitFor();
    await row.scrollIntoViewIfNeeded();
    if (process.env.SHOT) await page.screenshot({ path: process.env.SHOT });
    assert.match(await row.textContent(), /Infirmary.*20.*now.*10 G\/year.*Harbour/s);
    assert.deepEqual(errors, []);
});
