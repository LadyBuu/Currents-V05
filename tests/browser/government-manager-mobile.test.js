'use strict';

require('./helpers/world-ready');

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const http = require('node:http');
const path = require('node:path');
const { chromium } = require('playwright');

const root = path.resolve(__dirname, '../..');
const types = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css' };

let server, browser, base;

test.before(async () => {
    server = http.createServer((req, res) => {
        const requested = decodeURIComponent((req.url || '/').split('?')[0]);
        const file = path.resolve(root, '.' + requested);
        if (!file.startsWith(root + path.sep)) {
            res.statusCode = 403;
            return res.end();
        }
        fs.readFile(file, (error, body) => {
            if (error) { res.statusCode = 404; return res.end(); }
            res.setHeader('content-type', types[path.extname(file)] || 'text/plain');
            res.end(body);
        });
    });
    await new Promise(resolve => server.listen(0, '127.0.0.1', resolve));
    base = `http://127.0.0.1:${server.address().port}/`;
    browser = await chromium.launch({ executablePath: process.env.CHROMIUM_PATH || undefined });
});

test.after(async () => {
    await browser?.close();
    server?.close();
});

test('Government Manager burger opens and closes its mobile location sidebar', async (t) => {
    const context = await browser.newContext({ viewport: { width: 390, height: 844 } });
    t.after(() => context.close());
    await context.route(/fonts\.(googleapis|gstatic)\.com/, route => route.abort());
    const page = await context.newPage();
    const errors = [];
    page.on('pageerror', error => errors.push(error.message));

    await page.goto(base + 'GovernmentManager.html');
    await page.waitForFunction(() => window.GovernmentManagerBootstrap && window.TabManager);
    const registeredTabs = await page.evaluate(() => window.TabManager.listTabs('government').sort());
    assert.deepEqual(registeredTabs, ['departments', 'details', 'economy', 'history', 'laws']);

    const placeId = await page.evaluate(() => {
        const places = typeof window.getPlaces === 'function' ? window.getPlaces() : [];
        const place = places && places.length ? places[0] : null;
        if (place && window.GovernmentUIState) window.GovernmentUIState.setSelectedLocationId(place.id);
        return place ? place.id : null;
    });
    for (const tabId of ['details', 'departments', 'history', 'laws', 'economy']) {
        await page.locator('#governmentTabStrip [data-tab="' + tabId + '"]').click();
        assert.equal(await page.evaluate(() => window.GovernmentUIState.getActiveTabId()), tabId);
        assert.equal(await page.locator('#government-pane-' + tabId).isVisible(), true);
        const paneText = await page.locator('#government-pane-' + tabId).innerText();
        assert.equal(paneText.includes('is not loaded'), false, tabId + ' renderer should be registered');
        if (placeId) assert.equal(await page.evaluate(() => window.GovernmentUIState.getSelectedLocationId()), placeId);
    }

    const toggle = page.locator('#menuToggle');
    const sidebar = page.locator('#locationsSidebar');
    const overlay = page.locator('#sidebarOverlay');

    assert.equal(await toggle.isVisible(), true);
    await page.waitForFunction(() => document.getElementById('menuToggle').getAttribute('aria-expanded') === 'false');

    await toggle.click();
    assert.equal(await sidebar.evaluate(el => el.classList.contains('visible')), true);
    assert.equal(await overlay.evaluate(el => el.classList.contains('active')), true);
    assert.equal(await toggle.getAttribute('aria-expanded'), 'true');
    assert.equal(await sidebar.getAttribute('aria-hidden'), 'false');

    await overlay.click({ position: { x: 350, y: 400 } });
    assert.equal(await sidebar.evaluate(el => el.classList.contains('visible')), false);
    assert.equal(await toggle.getAttribute('aria-expanded'), 'false');
    assert.equal(await sidebar.getAttribute('aria-hidden'), 'true');

    await toggle.click();
    await page.keyboard.press('Escape');
    assert.equal(await sidebar.evaluate(el => el.classList.contains('visible')), false);
    assert.equal(await toggle.getAttribute('aria-expanded'), 'false');
    assert.deepEqual(errors, []);
});
