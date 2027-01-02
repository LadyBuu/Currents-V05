'use strict';

require('./helpers/world-ready');
const test = require('node:test');
const assert = require('node:assert');
const http = require('node:http');
const fs = require('node:fs');
const path = require('node:path');
const { chromium } = require('playwright');

const ROOT = path.join(__dirname, '..', '..');
const TYPES = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css' };

test('the family tree draws the cast and names relationships without changing data', async (t) => {
    const server = http.createServer((req, res) => {
        const file = path.join(ROOT, decodeURIComponent(req.url.split('?')[0]));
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
    page.on('pageerror', (err) => errors.push(err.message));
    const base = `http://127.0.0.1:${server.address().port}/`;

    await page.goto(base + 'CharacterManager.html');
    await page.evaluate(() => {
        const person = (id, gender) => ({ id, name: id, surname: '', gender, birthYear: 1 });
        const data = window.masterData.data;
        data.characters = [person('Ann', 'female'), person('Ben', 'male'), person('Cy', 'male'), person('Dan', 'male'), person('Eve', 'female')];
        data.parentChildEdges = [
            { parentId: 'Ann', childId: 'Ben', parentType: 'biological', status: 'ongoing' },
            { parentId: 'Ann', childId: 'Dan', parentType: 'social', status: 'ongoing' }
        ];
        window.saveMasterData();
        const romance = window.RelationshipCommands.create({
            type: 'committed', status: 'ongoing', participantA: 'Ben', participantB: 'Cy',
            startYear: 1, endYear: null, attributes: [], metadata: {}
        });
        if (!romance.success) throw new Error('Could not seed romance relationship: ' + romance.message);
    });
    await page.waitForTimeout(500);
    await page.goto(base + 'index.html');
    await page.click('a[data-label="Family & Social Circles"]');
    await page.waitForSelector('.node');
    assert.equal(await page.locator('#familyTab').getAttribute('aria-selected'), 'true');
    assert.equal(await page.locator('.node').count(), 3);
    await page.locator('#graphFilters summary').click();
    await page.uncheck('#show-romance');
    assert.equal(await page.locator('.link-couple').count(), 0);
    await page.click('#filterReset');
    assert.equal(await page.locator('.link-couple').count(), 1);

    // Branch focus follows parentage, not partner links, and respects depth/direction.
    await page.selectOption('#branchScope', 'branch');
    await page.selectOption('#branchDirection', 'descendants');
    await page.locator('#branchDepth').fill('1');
    await page.locator('#branchDepth').dispatchEvent('change');
    assert.equal(await page.locator('.node').count(), 2);
    assert.equal(await page.locator('.node[data-id="Ben"]').count(), 1);
    assert.equal(await page.locator('.node[data-id="Cy"]').count(), 0);
    await page.selectOption('#branchDirection', 'ancestors');
    assert.equal(await page.locator('.node').count(), 1);
    await page.selectOption('#branchScope', 'connected');
    assert.equal(await page.locator('.node').count(), 3);

    // Reset restores every relationship filter and branch control.
    await page.uncheck('#show-romance');
    await page.selectOption('#branchScope', 'branch');
    await page.selectOption('#branchDirection', 'ancestors');
    await page.locator('#branchDepth').fill('2');
    await page.locator('#branchDepth').dispatchEvent('change');
    await page.click('#filterReset');
    assert.equal(await page.locator('#branchScope').inputValue(), 'connected');
    assert.equal(await page.locator('#branchDirection').inputValue(), 'both');
    assert.equal(await page.locator('#branchDepth').inputValue(), '3');
    assert.equal(await page.locator('#show-romance').isChecked(), true);
    assert.equal(await page.locator('.link-couple').count(), 1);
    assert.equal(await page.locator('.node').count(), 3);

    await page.click('#socialTab');
    assert.equal(await page.locator('.node').count(), 2);
    assert.equal(await page.locator('.node[data-id="Dan"]').count(), 1);
    assert.equal(await page.locator('.node[data-id="Ben"]').count(), 0);
    assert.equal(await page.locator('.node[data-id="Cy"]').count(), 0);
    await page.click('#familyTab');
    assert.equal(await page.locator('.node').count(), 3);
    assert.equal(await page.locator('.node[data-id="Dan"]').count(), 0);
    assert.equal(await page.locator('.node[data-id="Cy"]').count(), 1);

    const before = await page.evaluate(() => window.WorldStore.getItem());
    assert.equal(await page.locator('.node').count(), 3);

    await page.click('#peopleFinderBtn');
    await page.check('#peopleList input[value="Ben"]');
    await page.click('#closeFinderBtn');
    await page.locator('.node[data-id="Ann"]').click();
    await page.click('#peopleFinderBtn');
    assert.match(await page.locator('#results').innerText(), /Ben is Ann's son\./);

    await page.click('#clearBtn');
    await page.check('#peopleList input[value="Ann"]');
    await page.check('#peopleList input[value="Eve"]');
    assert.match(await page.locator('#results').innerText(), /Not related or connected/);
    await page.click('#closeFinderBtn');

    await page.setViewportSize({ width: 390, height: 844 });
    await page.click('#menuToggle');
    assert.equal(await page.locator('#characterSidebar').evaluate(el => el.classList.contains('visible')), true);
    await page.click('#sidebarOverlay', { position: { x: 350, y: 400 } });
    assert.equal(await page.locator('#characterSidebar').evaluate(el => el.classList.contains('visible')), false);
    await page.click('#menuToggle');
    await page.click('#characterList [data-character-id="Eve"]');
    assert.equal(await page.locator('#characterList [data-character-id="Eve"]').getAttribute('aria-pressed'), 'true');
    assert.equal(await page.locator('.node[data-id="Eve"]').count(), 1);
    assert.equal(await page.locator('.node').count(), 1);
    assert.equal(await page.locator('#characterSidebar').evaluate(el => el.classList.contains('visible')), false);

    await page.click('#peopleFinderBtn');
    assert.equal(await page.locator('#peopleFinderModal').isVisible(), true);
    await page.click('#closeFinderBtn');
    assert.equal(await page.locator('#peopleFinderModal').isVisible(), false);

    assert.equal(await page.evaluate(() => window.WorldStore.getItem()), before);
    assert.deepEqual(errors, []);
});
