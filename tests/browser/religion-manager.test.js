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

let server;
let browser;
let base;

test.before(async () => {
    server = http.createServer((req, res) => {
        const requested = decodeURIComponent((req.url || '/').split('?')[0]);
        const file = path.resolve(root, '.' + requested);
        if (!file.startsWith(root + path.sep)) {
            res.statusCode = 403;
            return res.end();
        }
        fs.readFile(file, (error, body) => {
            if (error) {
                res.statusCode = 404;
                return res.end();
            }
            res.setHeader('content-type', types[path.extname(file)] || 'text/plain');
            res.end(body);
        });
    });
    await new Promise(resolve => server.listen(0, '127.0.0.1', resolve));
    base = `http://127.0.0.1:${server.address().port}/`;
    browser = await chromium.launch({
        executablePath: process.env.CHROMIUM_PATH || undefined
    });
});

test.after(async () => {
    await browser?.close();
    server?.close();
});

test('Religion Manager renders every tab, creates a religion and persists it', async (t) => {
    const context = await browser.newContext({ viewport: { width: 390, height: 844 } });
    t.after(() => context.close());
    await context.route(/fonts\.(googleapis|gstatic)\.com/, route => route.abort());
    const page = await context.newPage();
    const errors = [];
    page.on('pageerror', error => errors.push(error.message));

    await page.goto(base + 'ReligionManager.html');
    await page.waitForFunction(() =>
        window.ReligionBootstrap &&
        window.ReligionState &&
        window.TabManager &&
        window.worldReady === true
    );

    const registeredTabs = await page.evaluate(() =>
        window.TabManager.listTabs('religion').sort()
    );
    assert.deepEqual(registeredTabs, ['details', 'followers', 'gods', 'laws', 'places']);

    for (const tabId of ['details', 'gods', 'laws', 'places', 'followers']) {
        const tab = page.locator('#panelSubtabs [data-tab="' + tabId + '"]');
        const pane = page.locator('#tab-' + tabId);
        await tab.click();
        await page.waitForFunction(id => {
            const button = document.querySelector('#panelSubtabs [data-tab="' + id + '"]');
            const panel = document.getElementById('tab-' + id);
            return button && button.getAttribute('aria-selected') === 'true'
                && panel && panel.classList.contains('active');
        }, tabId);

        assert.equal(await pane.isVisible(), true, tabId + ' pane should be visible');
        assert.equal(await pane.locator('.rt-unavailable').count(), 0,
            tabId + ' pane must not render a missing-dependency error');
    }

    // Exercise the real create modal, command path and durable save rather
    // than merely asserting that the page's buttons exist.
    await page.locator('#createReligionBtn').click();
    await page.locator('#religionName').fill('Browser Test Faith');
    await page.locator('#religionDisplayName').fill('The Browser Test Faith');
    await page.locator('#religionDescription').fill('A temporary browser regression fixture.');
    await page.locator('.modal-container .confirm-btn').click();
    await page.waitForFunction(() => {
        const modal = document.querySelector('.modal-container');
        return !modal || !modal.classList.contains('active');
    });
    await page.waitForFunction(() =>
        window.ReligionQueries.getAllReligions({ includeDeprecated: true })
            .some(religion => religion.name === 'Browser Test Faith')
    );

    const createdId = await page.evaluate(() => {
        const religion = window.ReligionQueries.getAllReligions({ includeDeprecated: true })
            .find(item => item.name === 'Browser Test Faith');
        return religion && religion.id;
    });
    assert.ok(createdId, 'create modal should create a canonical religion record');
    assert.match(await page.locator('#religionListContainer').innerText(), /Browser Test Faith/);

    await page.reload();
    const reloaded = await page.evaluate(id => {
        const religion = window.ReligionQueries.getReligion(id);
        return religion && {
            name: religion.name,
            displayName: religion.displayName,
            description: religion.description
        };
    }, createdId);
    assert.deepEqual(reloaded, {
        name: 'Browser Test Faith',
        displayName: 'The Browser Test Faith',
        description: 'A temporary browser regression fixture.'
    }, 'created religion should survive a real page reload');

    const persistedCount = await page.evaluate(() =>
        window.ReligionQueries.getAllReligions({ includeDeprecated: true })
            .filter(religion => religion.name === 'Browser Test Faith').length
    );
    assert.equal(persistedCount, 1, 'reload must hydrate one canonical record, not duplicate it');
    assert.match(await page.locator('#religionListContainer').innerText(), /Browser Test Faith/,
        'the persisted religion should remain visible in the manager after reload');

    const toggle = page.locator('#menuToggle');
    const sidebar = page.locator('#religionSidebar');
    const overlay = page.locator('#sidebarOverlay');
    assert.equal(await toggle.isVisible(), true);

    await toggle.click();
    assert.equal(await sidebar.evaluate(el => el.classList.contains('visible')), true);
    assert.equal(await overlay.evaluate(el => el.classList.contains('active')), true);

    // The sidebar covers the left side of the overlay. Click the exposed
    // right-hand area, as a real user tapping outside the drawer would.
    await overlay.click({ position: { x: 380, y: 400 } });
    assert.equal(await sidebar.evaluate(el => el.classList.contains('visible')), false);
    assert.equal(await overlay.evaluate(el => el.classList.contains('active')), false);

    await toggle.click();
    assert.equal(await sidebar.evaluate(el => el.classList.contains('visible')), true);
    await page.keyboard.press('Escape');
    assert.equal(await sidebar.evaluate(el => el.classList.contains('visible')), false);
    assert.equal(await overlay.evaluate(el => el.classList.contains('active')), false);

    assert.deepEqual(errors, [], 'Religion Manager uncaught errors: ' + errors.join(' | '));
});
