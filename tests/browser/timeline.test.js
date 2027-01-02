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
    places: [{ id: 'town', name: 'Harbour' }],
    characters: [
        { id: 'a', name: 'Ada', gender: 'female', birthYear: 1, birthplaceId: 'town' },
        { id: 'b', name: 'Bo', gender: 'male', birthYear: 2, birthplaceId: 'town', isDeceased: true, deathYear: 25 }
    ],
    relationships: [{ id: 'r', type: 'friendship', status: 'active', participantA: 'a', participantB: 'b', startYear: 10 }]
};

test('events can be filtered, and any person read in any year', async (t) => {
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
    await page.goto(`http://127.0.0.1:${server.address().port}/Timeline.html`);
    await page.evaluate(async (world) => {
        Object.assign(window.masterData.data, world);
        await window.saveMasterData();
    }, WORLD);
    await page.waitForTimeout(500);
    await page.reload();

    const titles = () => page.locator('#eventList .tl-event-title').allTextContents();
    assert.deepEqual(await titles(), ['Bo died', 'Ada and Bo became friends', 'Bo was born', 'Ada was born']);

    await page.click('[data-category="life"]');
    assert.deepEqual(await titles(), ['Ada and Bo became friends']);

    // The choice is still there after a reload.
    await page.reload();
    await page.waitForSelector('#eventList .tl-event');
    assert.deepEqual(await titles(), ['Ada and Bo became friends']);

    await page.locator('#eventList [data-person="a"]').click();
    assert.equal(await page.locator('.tl-who h2').textContent(), 'Ada');
    assert.equal(await page.locator('.tl-who p').textContent(), 'Alive, aged 9');
    assert.match(await page.locator('#lifeView').textContent(), /Friends.*Bo.*since 10/s);

    await page.fill('#lifeYear', '28');
    await page.locator('#lifeYear').press('Enter');
    assert.match(await page.locator('#lifeView').textContent(), /Bo †/);

    // Same default as the Character Manager: the dead are hidden until asked for.
    await page.check('#peopleSidebar input[type="checkbox"]');
    await page.locator('[data-character-id="b"]').click();
    assert.equal(await page.locator('.tl-who p').textContent(), 'Died in 25, aged 23');

    await page.click('#placeTab');
    await page.locator('.location-tree-name', { hasText: 'Harbour' }).click();
    assert.match(await page.locator('#residentCount').textContent(), /^1 person/);

    // Place-year controls update the place snapshot, not the character view.
    await page.locator('#placeYear').fill('10');
    await page.locator('#placeYear').press('Enter');
    assert.equal(await page.locator('#placeYear').inputValue(), '10');
    assert.match(await page.locator('#residentCount').textContent(), /^2 people/);
    await page.locator('#placeView [data-step="1"]').click();
    assert.equal(await page.locator('#placeYear').inputValue(), '11');
    assert.match(await page.locator('#residentCount').textContent(), /^2 people/);
    await page.locator('#placeView [data-goto]').click();
    assert.equal(await page.locator('#placeYear').inputValue(), '30');
    assert.match(await page.locator('#residentCount').textContent(), /^1 person/);
    await page.click('#lifeTab');

    await page.locator('#lifeYear').fill('-1');
    await page.locator('#lifeYear').press('Enter');
    assert.equal(await page.locator('#lifeYear').inputValue(), '-1');
    assert.equal(await page.locator('#lifeYear').getAttribute('min'), '-10000');
    assert.equal(await page.locator('#lifeYear').getAttribute('max'), '9999');

    await page.locator('#yearInput').fill('0');
    await page.locator('#setYearBtn').click();
    assert.equal(await page.locator('#yearInput').inputValue(), '0');
    await page.reload();
    await page.waitForSelector('#eventCount');
    assert.equal(await page.locator('#yearInput').inputValue(), '0');
    assert.deepEqual(errors, []);
});
