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
const tabs = ['identity', 'location', 'family', 'romance', 'friendship', 'skills', 'economy', 'overview'];

let server, browser, base;

test.before(async () => {
    server = http.createServer((req, res) => {
        const requested = decodeURIComponent(req.url.split('?')[0]);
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
    base = 'http://127.0.0.1:' + server.address().port + '/';
    browser = await chromium.launch({ executablePath: process.env.CHROMIUM_PATH || undefined });
});

test.after(async () => {
    await browser?.close();
    server?.close();
});

async function openSeededCharacter(pageName) {
    const context = await browser.newContext();
    await context.route(/fonts\.(googleapis|gstatic)\.com/, route => route.abort());
    const page = await context.newPage();
    const errors = [];
    let dialogs = 0;
    page.on('pageerror', error => errors.push(error.message));
    page.on('dialog', async dialog => {
        dialogs++;
        await dialog.dismiss();
    });
    await page.goto(base + (pageName || 'CharacterManager.html'));
    await page.evaluate(() => {
        const data = window.masterData.data;
        data.locationTypes = [{ id: 'town-type', name: 'Town', displayName: 'Town', priority: 1 }];
        data.places = [{ id: 'town', name: 'Test Town', displayName: 'Test Town',
            typeId: 'town-type', parentId: null, status: 'active' }];
        data.characters = [
            { id: 'ana', name: 'Ana', surname: 'Test', gender: 'female', birthYear: 1,
                birthplaceId: 'town', moves: [], isDeceased: false, wealth: 100 },
            { id: 'bo', name: 'Bo', surname: 'Test', gender: 'male', birthYear: 2,
                birthplaceId: 'town', moves: [], isDeceased: false, wealth: 50 },
            { id: 'cy', name: 'Cy', surname: 'Test', gender: 'unknown', birthYear: 3,
                birthplaceId: 'town', moves: [], isDeceased: false, wealth: 25 }
        ];
        data.currentYear = 30;
        window.masterData.currentYear = 30;
        if (window.saveMasterData() !== true) throw new Error('seed save failed');
        if (window.CharacterUIState) window.CharacterUIState.setSelectedCharacterId('ana');
    });
    await page.reload();
    return { context, page, errors, getDialogs: () => dialogs };
}

async function snapshot(page) {
    return page.evaluate(() => JSON.stringify({
        html: document.body.innerHTML,
        values: Array.from(document.querySelectorAll('input,select,textarea'))
            .map(el => [el.name || el.id, el.value, el.checked]),
        data: window.masterData && window.masterData.data
    }));
}

test('all eight Character Manager tabs activate their matching panes', async () => {
    const { context, page, errors } = await openSeededCharacter();
    for (const tab of tabs) {
        const button = page.locator('#characterTabStrip [data-tab="' + tab + '"]');
        await button.click();
        assert.equal(await button.getAttribute('aria-selected'), 'true', tab + ' tab was not selected');
        assert.equal(await page.locator('#character-pane-' + tab).getAttribute('class').then(v => v.includes('active')),
            true, tab + ' pane was not activated');
        assert.equal(await page.locator('#panelContent .tab-pane.active').count(), 1,
            tab + ' left more than one pane active');
    }
    assert.deepEqual(errors, []);
    await context.close();
});

test('Character Manager tabs support arrow, Home and End keyboard navigation on narrow screens', async () => {
    const { context, page, errors } = await openSeededCharacter();
    await page.setViewportSize({ width: 320, height: 740 });
    const strip = page.locator('#characterTabStrip');
    const tabs = strip.locator('[role="tab"]');
    await tabs.nth(0).focus();
    await page.keyboard.press('ArrowRight');
    assert.equal(await tabs.nth(1).getAttribute('aria-selected'), 'true');
    assert.equal(await page.evaluate(() => document.activeElement.getAttribute('data-tab')), 'location');
    await page.keyboard.press('ArrowLeft');
    assert.equal(await tabs.nth(0).getAttribute('aria-selected'), 'true');
    await page.keyboard.press('End');
    assert.equal(await tabs.nth(7).getAttribute('aria-selected'), 'true');
    await page.keyboard.press('Home');
    assert.equal(await tabs.nth(0).getAttribute('aria-selected'), 'true');
    const dimensions = await strip.evaluate(el => ({
        client: el.clientWidth, scroll: el.scrollWidth,
        overflow: getComputedStyle(el).overflowX
    }));
    assert.equal(dimensions.overflow, 'auto');
    assert.ok(dimensions.scroll >= dimensions.client);
    assert.deepEqual(errors, []);
    await context.close();
});

test('sidebar search, filters and filter-collapse controls respond', async () => {
    const { context, page, errors } = await openSeededCharacter();
    const list = page.locator('#characterListContainer');
    assert.equal(await list.locator('[data-action="select-character"]').count(), 3);

    await page.locator('#characterSearchInput').fill('Bo');
    await page.waitForTimeout(300);
    assert.equal(await list.locator('[data-action="select-character"]').count(), 1);
    assert.match(await list.innerText(), /Bo Test/);

    await page.locator('#characterSearchInput').fill('');
    await page.waitForTimeout(300);
    await page.locator('#characterGenderFilter').selectOption('female');
    assert.equal(await list.locator('[data-action="select-character"]').count(), 1);
    assert.match(await list.innerText(), /Ana Test/);

    const filters = page.locator('#characterFilters');
    const toggle = page.locator('#characterFiltersToggle');
    await toggle.click();
    assert.equal(await filters.isHidden(), true);
    assert.equal(await toggle.getAttribute('aria-expanded'), 'false');
    await toggle.click();
    assert.equal(await filters.isVisible(), true);
    assert.equal(await toggle.getAttribute('aria-expanded'), 'true');
    assert.deepEqual(errors, []);
    await context.close();
});


test('sidebar location, life-status, relationship and deceased filters compose correctly', async () => {
    const { context, page, errors } = await openSeededCharacter();
    await page.evaluate(() => {
        const death = window.CharacterCommands.markDeceased('cy', {
            deathYear: 25, deathCause: 'natural'
        });
        if (!death || death.success !== true) throw new Error('death fixture failed: ' + (death && death.reason));
        const relation = window.RomanceCommands.startCommittedRelationship('ana', 'bo', { startYear: 20 });
        if (!relation || relation.success !== true) throw new Error('relationship fixture failed');
    });
    // The filter composition is an in-session UI test. Reloading here adds no
    // coverage and can hang Chromium while the app's save lifecycle is flushing.
    const list = page.locator('#characterListContainer');
    await page.locator('#characterLocation1').selectOption('town');
    await page.locator('#characterRelationshipFilter').selectOption('committed');
    await page.waitForTimeout(100);
    assert.equal(await list.locator('[data-action="select-character"]').count(), 2);

    await page.locator('#characterRelationshipFilter').selectOption('');
    await page.locator('#characterLifeStatusFilter').selectOption('deceased');
    await page.waitForTimeout(100);
    assert.equal(await list.locator('[data-action="select-character"]').count(), 0,
        'deceased characters remain excluded until Include deceased is enabled');
    await page.locator('#characterIncludeDeceased').check();
    await page.waitForTimeout(100);
    assert.equal(await list.locator('[data-action="select-character"]').count(), 1);
    assert.match(await list.innerText(), /Cy Test/);
    await page.locator('#characterLifeStatusFilter').selectOption('living');
    await page.waitForTimeout(100);
    assert.equal(await list.locator('[data-action="select-character"]').count(), 2);
    assert.deepEqual(errors, []);
    await context.close();
});

test('sidebar role filter includes only characters holding the selected profession', async () => {
    const { context, page, errors } = await openSeededCharacter();
    const seeded = await page.evaluate(() => {
        const result = window.CharacterCommands.addProfession('ana', {
            id: 'profession-role-filter', name: 'Role Filter Test', skillLevel: 20, startYear: 10
        });
        if (!result || result.success !== true) throw new Error('role filter fixture failed: ' + (result && result.reason));
        return true;
    });
    assert.equal(seeded, true);
    assert.equal(await page.evaluate(() => window.flushPendingSave()), true);
    await page.reload({ waitUntil: 'commit' });
    await page.waitForFunction(() => window.CharacterQueries && document.querySelector('#characterRoleFilter option[value="profession-role-filter"]'));
    await page.locator('#characterRoleFilter').selectOption('profession-role-filter');
    const list = page.locator('#characterListContainer');
    await page.waitForFunction(() => document.querySelectorAll('#characterListContainer [data-action="select-character"]').length === 1);
    assert.match(await list.innerText(), /Ana Test/);
    assert.doesNotMatch(await list.innerText(), /Bo Test|Cy Test/);
    await page.locator('#characterRoleFilter').selectOption('');
    await page.waitForFunction(() => document.querySelectorAll('#characterListContainer [data-action="select-character"]').length === 3);
    assert.deepEqual(errors, []);
    await context.close();
});

test('topbar year, random-character and create-character buttons work', async () => {
    const { context, page, errors } = await openSeededCharacter();

    await page.locator('#yearInput').fill('31');
    await page.locator('#setYearBtn').click();
    assert.equal(await page.evaluate(() => window.getCurrentYear()), 31);
    await page.reload();
    assert.equal(await page.evaluate(() => window.getCurrentYear()), 31);

    await page.locator('#generateCharacterBtn').click();
    assert.equal(await page.evaluate(() => window.getCharacters().length), 4);

    await page.locator('#addCharacterBtn').click();
    const modal = page.locator('.modal').filter({ hasText: /Create Character/ }).first();
    await modal.waitFor({ timeout: 5000 });
    assert.equal(await modal.getByRole('button', { name: 'Cancel' }).count(), 1);
    await modal.getByRole('button', { name: 'Cancel' }).click();
    assert.equal(await page.locator('.modal').count(), 0);

    assert.deepEqual(errors, []);
    await context.close();
});

test('every rendered tab action button produces a response instead of silently doing nothing', async () => {
    const discovery = await openSeededCharacter();
    const actionsByTab = {};
    for (const tab of tabs) {
        await discovery.page.locator('#characterTabStrip [data-tab="' + tab + '"]').click();
        actionsByTab[tab] = await discovery.page.locator('#character-pane-' + tab + ' button[data-action]:visible:not(:disabled)')
            .evaluateAll(buttons => buttons.map((button, index) => ({ action: button.getAttribute('data-action'), index: index, label: (button.innerText || button.getAttribute('aria-label') || '').trim() })));
    }
    assert.deepEqual(discovery.errors, []);
    await discovery.context.close();

    const cases = [];
    for (const tab of tabs) {
        for (const button of actionsByTab[tab]) {
            cases.push({ tab, action: button.action, index: button.index, label: button.label });
        }
    }
    assert.ok(cases.length >= 20, 'Expected broad button coverage, found only ' + cases.length + ' actions');

    const failures = [];
    for (const item of cases) {
        const tab = item.tab, action = item.action;
        const session = await openSeededCharacter();
        try {
            await session.page.locator('#characterTabStrip [data-tab="' + tab + '"]').click();
            const button = session.page.locator('#character-pane-' + tab + ' button[data-action]:visible:not(:disabled)').nth(item.index);
            await button.waitFor({ timeout: 5000 });
            const before = await snapshot(session.page);
            await button.click();
            await session.page.waitForTimeout(120);
            const after = await snapshot(session.page);
            const responded = before !== after || session.getDialogs() > 0;
            if (!responded) failures.push(tab + '/' + action + ' [' + item.label + '] #' + item.index + ': click produced no visible, input, or data response');
            if (session.errors.length) failures.push(tab + '/' + action + ' #' + item.index + ': ' + session.errors.join('; '));
        } catch (error) {
            failures.push(tab + '/' + action + ': ' + error.message);
        } finally {
            await session.context.close();
        }
    }
    assert.deepEqual(failures, [], failures.join('\n'));
});

test('every rendered action has a matching delegated handler in its tab module', async () => {
    const modules = {
        identity: 'js/tabs/character-identity-tab.js',
        location: 'js/tabs/character-location-tab.js',
        family: 'js/tabs/character-family-tab.js',
        romance: 'js/tabs/character-romance-tab.js',
        friendship: 'js/tabs/character-friendship-tab.js',
        skills: 'js/tabs/character-skills-tab.js',
        economy: 'js/tabs/character-economy-tab.js'
    };
    const { context, page } = await openSeededCharacter();
    for (const tab of tabs) {
        await page.locator('#characterTabStrip [data-tab="' + tab + '"]').click();
        const actions = await page.locator('#character-pane-' + tab + ' button[data-action]')
            .evaluateAll(buttons => Array.from(new Set(buttons.map(button => button.getAttribute('data-action')))));
        if (!actions.length) continue;
        const source = fs.readFileSync(path.join(root, modules[tab]), 'utf8');
        for (const action of actions) {
            if (action === 'toggle-section') continue;
            const handled = source.includes("case '" + action + "':")
                || source.includes('case "' + action + '":')
                || source.includes("dataset.action==='" + action + "'")
                || source.includes("dataset.action === '" + action + "'")
                || source.includes("getAttribute('data-action') === '" + action + "'");
            assert.equal(handled, true, tab + '/' + action + ' has no matching handler in ' + modules[tab]);
        }
    }
    await context.close();
});


test('remaining topbar controls open, export, import and recover saves', async () => {
    const { context, page, errors } = await openSeededCharacter();
    await page.setViewportSize({ width: 390, height: 844 });

    await page.locator('#menuToggle').click();
    assert.equal(await page.locator('#characterSidebar').evaluate(el => el.classList.contains('visible')), true);
    assert.equal(await page.locator('#sidebarOverlay').evaluate(el => el.classList.contains('active')), true);
    await page.locator('#sidebarOverlay').click();
    assert.equal(await page.locator('#characterSidebar').evaluate(el => el.classList.contains('visible')), false);

    const themeButton = page.locator('#themeBtn');
    const themeMenu = page.locator('#themeMenu');
    await themeButton.click();
    assert.equal(await themeMenu.isVisible(), true);
    assert.ok(await themeMenu.locator('[data-theme-id]').count() > 0);
    await themeMenu.locator('[data-theme-id]').first().click();
    assert.equal(await themeMenu.isHidden(), true);
    assert.equal(await themeButton.getAttribute('aria-expanded'), 'false');

    const worldDownload = page.waitForEvent('download');
    await page.locator('#exportBtn').click();
    assert.match((await worldDownload).suggestedFilename(), /^worldbuilder_world_.*\.json$/);

    const storyDownload = page.waitForEvent('download');
    await page.locator('#storyExportBtn').click();
    assert.match((await storyDownload).suggestedFilename(), /^worldbuilder_story_characters_.*\.json$/);

    const worldChooserPromise = page.waitForEvent('filechooser');
    await page.locator('#importBtn').click();
    const worldChooser = await worldChooserPromise;
    await worldChooser.setFiles({ name: 'invalid-world.json', mimeType: 'application/json', buffer: Buffer.from('{') });
    await page.waitForTimeout(100);
    assert.match(await page.locator('body').innerText(), /Import failed|valid JSON/i);

    const malformedWorldChooserPromise = page.waitForEvent('filechooser');
    await page.locator('#importBtn').click();
    await (await malformedWorldChooserPromise).setFiles({
        name: 'malformed-world.json', mimeType: 'application/json',
        buffer: Buffer.from(JSON.stringify({ data: { characters: 'not-an-array' } }))
    });
    await page.waitForFunction(() => document.body.innerText.includes('Import failed:'));
    assert.equal(await page.evaluate(() => window.getCharacters().length), 3);

    const storyChooserPromise = page.waitForEvent('filechooser');
    await page.locator('#storyImportBtn').click();
    const storyChooser = await storyChooserPromise;
    await storyChooser.setFiles({ name: 'invalid-story.json', mimeType: 'application/json', buffer: Buffer.from('{') });
    await page.waitForTimeout(100);
    assert.match(await page.locator('body').innerText(), /Story import failed/i);

    const malformedStoryChooserPromise = page.waitForEvent('filechooser');
    await page.locator('#storyImportBtn').click();
    await (await malformedStoryChooserPromise).setFiles({
        name: 'malformed-story.json', mimeType: 'application/json',
        buffer: Buffer.from(JSON.stringify({ format: 'hollow-blades', data: {} }))
    });
    await page.waitForFunction(() => document.body.innerText.includes('Choose a Story Organiser Hollow export'));
    assert.equal(await page.evaluate(() => window.getCharacters().length), 3);

    await page.setViewportSize({ width: 1280, height: 900 });
    await page.evaluate(() => window.dispatchEvent(new CustomEvent('masterDataSaveStatus', {
        detail: { status: 'error', error: 'test failure' }
    })));
    assert.equal(await page.locator('#saveRetryBtn').isVisible(), true);
    await page.locator('#saveRetryBtn').click();
    assert.equal(await page.locator('#saveStatus').getAttribute('data-state'), 'saved');
    assert.equal(await page.locator('#saveRetryBtn').isVisible(), false);

    assert.deepEqual(errors, []);
    await context.close();
});


test.skip('Story Organiser export/import round-trip (deferred to INTEROP-01)', async () => {
    const { context, page, errors } = await openSeededCharacter();
    const before = await page.evaluate(() => window.getCharacters().length);

    const worldDownloadPromise = page.waitForEvent('download');
    await page.locator('#exportBtn').click();
    const worldDownload = await worldDownloadPromise;
    const worldPath = await worldDownload.path();
    page.removeAllListeners('dialog');
    page.once('dialog', dialog => dialog.accept());
    const worldChooserPromise = page.waitForEvent('filechooser');
    await page.locator('#importBtn').click();
    await (await worldChooserPromise).setFiles(worldPath);
    await page.waitForFunction(() => document.body.innerText.includes('Import complete.'));
    assert.equal(await page.evaluate(() => window.getCharacters().length), before);

    const storyDownloadPromise = page.waitForEvent('download');
    await page.locator('#storyExportBtn').click();
    const storyDownload = await storyDownloadPromise;
    const storyPath = await storyDownload.path();
    const storyChooserPromise = page.waitForEvent('filechooser');
    await page.locator('#storyImportBtn').click();
    await (await storyChooserPromise).setFiles(storyPath);
    await page.waitForFunction(() => document.body.innerText.includes('Story merge complete'));
    assert.equal(await page.evaluate(() => window.getCharacters().length), before);
    assert.deepEqual(errors, []);
    await context.close();
});

test('Culture character mortality filter reflects Character Manager death changes', async () => {
    const { context, page, errors } = await openSeededCharacter('CultureManager.html');
    const created = await page.evaluate(() => {
        const result = window.CultureCommands.createCulture({
            name: 'Test Culture', displayName: 'Test Culture'
        });
        if (!result || result.success !== true) throw new Error('culture creation failed: ' + (result && result.reason));
        const assigned = window.CharacterCommands.updateCharacterFields('ana', { cultureId: result.data.id });
        if (!assigned || assigned.success !== true) throw new Error('culture assignment failed');
        if (window.saveMasterData() !== true) throw new Error('culture seed save failed');
        return result.data.id;
    });
    assert.ok(created);
    await page.reload();
    await page.locator('[data-tab="characters"]').click();
    const pane = page.locator('[data-tab-content="characters"]');
    await pane.locator('.ct-character-row').waitFor({ timeout: 5000 });
    assert.match(await pane.innerText(), /Ana Test/);

    const death = await page.evaluate(() => window.CharacterLifecycle.killCharacter('ana', {
        deathCause: 'natural', deathYear: 30
    }));
    assert.equal(death.success, true, death.reason);
    assert.equal(await page.evaluate(() => window.flushPendingSave()), true);
    await page.reload();
    await page.locator('[data-tab="characters"]').click();
    const status = page.locator('.ct-characters-status-filter');
    await status.selectOption('deceased');
    assert.match(await pane.innerText(), /Ana Test/);
    assert.match(await pane.innerText(), /Deceased/);
    await status.selectOption('living');
    assert.doesNotMatch(await pane.innerText(), /Ana Test/);
    assert.deepEqual(errors, []);
    await context.close();
});

test('Matchmaker Surprise Me can be accepted, cancelled and manually created', async () => {
    const { context, page, errors } = await openSeededCharacter('Matchmaker.html');
    await page.locator('[data-rm="surprise"]').click();
    const surprise = page.locator('.modal').filter({ hasText: /Surprise Matches/ }).last();
    await surprise.waitFor({ timeout: 5000 });
    assert.ok(await surprise.locator('[data-accept]').count() > 0);

    await surprise.locator('[data-accept]').first().click();
    const create = page.locator('.modal').filter({ hasText: /Create Relationship/ }).last();
    await create.waitFor({ timeout: 5000 });
    await create.getByRole('button', { name: 'Cancel' }).click();
    assert.equal(await page.evaluate(() => window.RelationshipQueries.getAll().length), 0);
    await page.locator('.modal').filter({ hasText: /Surprise Matches/ }).last()
        .locator('.modal-footer .cancel-btn').click();

    await page.locator('[data-rm="pick"][data-id="ana"]').click();
    await page.locator('[data-rm="pick"][data-id="bo"]').click();
    const createButton = page.locator('[data-rm="create"]');
    assert.equal(await createButton.isEnabled(), true);
    await createButton.click();
    const manual = page.locator('.modal').filter({ hasText: /Create Relationship/ }).last();
    await manual.waitFor({ timeout: 5000 });
    await manual.locator('#relStartYear').fill('30');
    await manual.getByRole('button', { name: 'Create' }).click();
    await page.waitForFunction(() => window.RelationshipQueries.getAll().length === 1);
    assert.deepEqual(errors, []);
    await context.close();
});


test('Create Character modal rejects missing data and saves a valid character', async () => {
    const { context, page, errors } = await openSeededCharacter();
    await page.locator('#addCharacterBtn').click();
    const modal = page.locator('.modal').filter({ hasText: /Create Character/ }).last();
    await modal.waitFor({ timeout: 5000 });

    await modal.getByRole('button', { name: 'Create' }).click();
    assert.equal(await modal.isVisible(), true);
    assert.match(await modal.locator('.modal-validation-error').innerText(), /first name/i);
    assert.equal(await page.evaluate(() => window.getCharacters().length), 3);

    await modal.locator('#char-first-name').fill('Dara');
    await modal.locator('#char-surname').fill('Test');
    await modal.locator('#char-birth-year').fill('10');
    await modal.getByRole('button', { name: 'Create' }).click();
    await page.waitForFunction(() => window.getCharacters().length === 4);
    assert.equal(await page.locator('.modal').count(), 0);
    assert.deepEqual(errors, []);
    await context.close();
});


test('existing romance and friendship rows open their view and edit workflows', async () => {
    const { context, page, errors } = await openSeededCharacter();
    const seeded = await page.evaluate(() => {
        const romance = window.RomanceCommands.startCommittedRelationship('ana', 'bo', { startYear: 20 });
        const friendship = window.FriendshipCommands.createFriendship('ana', 'cy', { startYear: 20 });
        if (!romance || romance.success !== true) throw new Error('romance seed failed: ' + (romance && romance.reason));
        if (!friendship || friendship.success !== true) throw new Error('friendship seed failed: ' + (friendship && friendship.reason));
        return true;
    });
    assert.equal(seeded, true);
    assert.equal(await page.evaluate(() => window.flushPendingSave()), true);
    await page.reload();

    await page.locator('[data-tab="romance"]').click();
    const viewRomance = page.locator('[data-action="view-romance"]').first();
    await viewRomance.waitFor({ timeout: 5000 });
    await viewRomance.click();
    const romanceDetails = page.locator('.modal').filter({ hasText: /Relationship Details/ }).last();
    await romanceDetails.waitFor({ timeout: 5000 });
    assert.match(await romanceDetails.innerText(), /Bo Test/);
    await romanceDetails.locator('.modal-footer .cancel-btn').click();

    await page.locator('[data-action="edit-romance"]').first().click();
    const romanceEdit = page.locator('.modal').last();
    await romanceEdit.waitFor({ timeout: 5000 });
    assert.match(await romanceEdit.innerText(), /Start Year/);
    await romanceEdit.locator('.modal-footer .cancel-btn').click();

    await page.locator('[data-tab="friendship"]').click();
    const viewFriend = page.locator('[data-action="view-friend"]').first();
    await viewFriend.waitFor({ timeout: 5000 });
    await viewFriend.click();
    const friendDetails = page.locator('.modal').last();
    await friendDetails.waitFor({ timeout: 5000 });
    assert.match(await friendDetails.innerText(), /Cy Test/);
    await friendDetails.locator('.modal-footer .cancel-btn').click();

    await page.locator('[data-action="edit-friend"]').first().click();
    const friendEdit = page.locator('.modal').last();
    await friendEdit.waitFor({ timeout: 5000 });
    await friendEdit.locator('.modal-footer .cancel-btn').click();

    assert.deepEqual(errors, []);
    await context.close();
});


test('Economy account closure and payment reversal update the stored records', async () => {
    const { context, page, errors } = await openSeededCharacter();
    const seeded = await page.evaluate(() => {
        const account = window.CharacterEconomy.addBankAccount('ana', {
            name: 'Empty Test Account', currency: 'G', openedYear: 20
        });
        const payment = window.CharacterEconomy.recordPayment({
            toCharacterId: 'ana', amount: 10, currency: 'G', year: 30,
            category: 'income', description: 'Test income'
        });
        const asset = window.WealthSystem.createAsset({
            name: 'Test Property', type: 'other_property', ownerType: 'character',
            ownerId: 'ana', estimatedValue: 50, currency: 'G', acquiredYear: 20
        });
        if (!account || account.success !== true) throw new Error('account seed failed');
        if (!payment || payment.success !== true) throw new Error('payment seed failed');
        if (!asset || asset.success !== true) throw new Error('asset seed failed');
        return { accountId: account.account.id, transactionId: payment.transaction.id, assetId: asset.asset.id };
    });
    assert.ok(seeded.accountId);
    assert.ok(seeded.transactionId);
    assert.ok(seeded.assetId);
    assert.equal(await page.evaluate(() => window.flushPendingSave()), true);
    await page.reload();
    await page.locator('[data-tab="economy"]').click();

    await page.locator('[data-action="close-account"][data-id="' + seeded.accountId + '"]').click();
    assert.equal(await page.evaluate(id =>
        window.CharacterEconomy.getBankAccounts('ana', { includeClosed: true })
            .find(account => account.id === id).status, seeded.accountId), 'closed');

    await page.locator('[data-action="reverse"][data-id="' + seeded.transactionId + '"]').click();
    const reversed = await page.evaluate(id => {
        const transactions = window.CharacterEconomy.getTransactions('ana');
        const original = transactions.find(item => item.id === id);
        return {
            reversedBy: original && original.reversedBy,
            reversal: transactions.find(item => item.reversalOf === id),
            wealth: window.getCharacterById('ana').wealth
        };
    }, seeded.transactionId);
    assert.ok(reversed.reversedBy);
    assert.ok(reversed.reversal);
    assert.equal(reversed.wealth, 100);

    const valuation = page.locator('form[data-form="asset-value"][data-id="' + seeded.assetId + '"]');
    await valuation.locator('input[name="estimatedValue"]').fill('75');
    await valuation.getByRole('button', { name: 'Update value' }).click();
    await page.waitForFunction(id => window.WealthSystem.getAsset(id).estimatedValue === 75, seeded.assetId);

    await page.locator('[data-action="dispose-asset"][data-id="' + seeded.assetId + '"]').click();
    assert.equal(await page.evaluate(id => window.WealthSystem.getAsset(id).status, seeded.assetId), 'disposed');
    assert.deepEqual(errors, []);
    await context.close();
});





test('Skills apprenticeship controls open the master selector and enforce teaching eligibility', async () => {
    const { context, page, errors } = await openSeededCharacter();
    await page.locator('[data-tab="skills"]').click();
    await page.locator('[data-action="assign-master"]').click();
    const selector = page.locator('.modal').filter({ hasText: /Select Master/ }).last();
    await selector.waitFor({ timeout: 5000 });
    await selector.getByRole('button', { name: /Cancel|Close/ }).first().click();
    await page.locator('[data-action="take-apprentice"]').click();
    await page.waitForFunction(() => document.body.innerText.includes(
        'Needs a profession at skill 51% or higher to teach.'
    ));
    assert.deepEqual(errors, []);
    await context.close();
});

test('Skills tab adds and removes a canonical trait through its controls', async () => {
    const { context, page, errors } = await openSeededCharacter();
    await page.locator('[data-tab="skills"]').click();
    await page.locator('[data-action="add-trait"]').click();
    const modal = page.locator('.modal').filter({ hasText: /Add Trait/ }).last();
    await modal.waitFor({ timeout: 5000 });
    const traitId = await modal.locator('#skills-add-trait option').nth(1).getAttribute('value');
    assert.ok(traitId, 'trait vocabulary should offer at least one selectable trait');
    await modal.locator('#skills-add-trait').selectOption(traitId);
    await modal.getByRole('button', { name: 'Add' }).click();
    await page.waitForFunction(id => window.CharacterCommands.hasTrait('ana', id), traitId);
    assert.equal(await page.evaluate(() => window.flushPendingSave()), true);
    await page.reload();
    await page.locator('[data-tab="skills"]').click();
    const remove = page.locator('[data-action="remove-trait"][data-trait-id="' + traitId + '"]');
    await remove.waitFor({ timeout: 5000 });
    await remove.click();
    assert.equal(await page.evaluate(id => window.CharacterCommands.hasTrait('ana', id), traitId), false);
    assert.deepEqual(errors, []);
    await context.close();
});

test('apprenticeship creation and skill progression complete through the modal and domain command', async () => {
    const { context, page, errors } = await openSeededCharacter();
    const roleId = await page.evaluate(() => {
        const created = window.RoleCommands.createRole({
            name: 'Apprenticeship Test Role',
            category: 'uncategorized',
            baseSalary: 0,
            specializations: []
        });
        if (!created || created.success !== true || !created.role) {
            throw new Error('role fixture creation failed: ' + (created && created.reason));
        }
        const role = created.role;
        const result = window.CharacterCommands.addProfession('ana', {
            id: role.id, name: role.name, skillLevel: 75, startYear: 10
        });
        if (!result || result.success !== true) throw new Error('master profession seed failed');
        return role.id;
    });
    await page.evaluate(() => window.openCreateApprenticeshipModal(
        window.getCharacterById('ana'), window.getCharacterById('bo')
    ));
    const modal = page.locator('.modal').filter({ hasText: /Create Apprenticeship/ }).last();
    await modal.waitFor({ timeout: 5000 });
    const role = await modal.locator('#appRoleSelect option').first().getAttribute('value');
    assert.equal(role, roleId, 'modal should expose the seeded master profession');
    await modal.locator('#appRoleSelect').selectOption(role);
    await modal.locator('#appStartYear').fill('20');
    await modal.locator('#appInitialSkill').fill('10');
    await modal.getByRole('button', { name: /Create Apprenticeship/ }).click();
    await page.waitForFunction(() => window.ApprenticeshipQueries
        .getApprenticeshipRelationships('ana', 'bo').length > 0);
    const progress = await page.evaluate(roleId =>
        window.ApprenticeshipCommands.progressApprenticeship('ana', 'bo', 15, roleId), role);
    assert.equal(progress.success, true, progress.reason);
    const history = await page.evaluate(roleId => {
        const record = window.ApprenticeshipQueries.getApprenticeship('ana', 'bo', roleId);
        return record && record.metadata && record.metadata.teachingHistory;
    }, role);
    assert.ok(Array.isArray(history) && history.some(entry => entry.type === 'progress' && entry.newLevel >= 25),
        'progression should be recorded in apprenticeship teaching history');
    assert.deepEqual(errors, []);
    await context.close();
});

test('movement history edit changes the selected record and survives reload', async () => {
    const { context, page, errors } = await openSeededCharacter();
    const seeded = await page.evaluate(() => {
        const result = window.LocationCommands.recordMove('ana', 'town', {
            year: 20, note: 'Original movement note'
        });
        if (!result || result.success !== true) throw new Error('move seed failed: ' + (result && result.reason));
        return true;
    });
    assert.equal(seeded, true);
    assert.equal(await page.evaluate(() => window.flushPendingSave()), true);
    await page.reload({ waitUntil: 'commit' });
    await page.waitForFunction(() => window.CharacterQueries && typeof window.openEditMoveModal === 'function');
    const moveState = await page.evaluate(() => ({
        editor: typeof window.openEditMoveModal,
        moves: window.CharacterQueries.getMoveHistory('ana').length
    }));
    assert.equal(moveState.editor, 'function', JSON.stringify(moveState));
    assert.equal(moveState.moves, 1, JSON.stringify(moveState));
    // Re-select explicitly after reload. The editor API and stored move history
    // being present do not guarantee the tab shell has restored its selection.
    await page.locator('#characterListContainer [data-action="select-character"]').filter({ hasText: 'Ana Test' }).click();
    await page.locator('#characterTabStrip [data-tab="location"]').click();
    const moveSection = page.locator('#character-pane-location [data-section="moves"]');
    await moveSection.waitFor({ state: 'visible', timeout: 10000 });
    await moveSection.locator('[data-action="toggle-section"]').waitFor({ state: 'visible', timeout: 10000 });
    if (await moveSection.locator('[data-action="toggle-section"]').getAttribute('aria-expanded') === 'false') {
        await moveSection.locator('[data-action="toggle-section"]').click();
    }
    await page.locator('[data-action="edit-move"]').first().click();
    const modal = page.locator('.modal').filter({ hasText: /Edit Move/ }).last();
    await modal.waitFor({ timeout: 5000 });
    await modal.locator('input[name="year"]').fill('21');
    await modal.locator('textarea[name="note"]').fill('Corrected movement note');
    await modal.getByRole('button', { name: 'Save' }).click();
    await page.waitForFunction(() => {
        const moves = window.CharacterQueries.getMoveHistory('ana');
        return moves.some(move => move.year === 21 && move.note === 'Corrected movement note');
    });
    assert.equal(await page.evaluate(() => window.flushPendingSave()), true);
    await page.reload();
    const persisted = await page.evaluate(() => window.CharacterQueries.getMoveHistory('ana')
        .some(move => move.year === 21 && move.note === 'Corrected movement note'));
    assert.equal(persisted, true);
    assert.deepEqual(errors, []);
    await context.close();
});

test('move history deletion cancellation leaves the historical record untouched', async () => {
    const { context, page, errors } = await openSeededCharacter();
    await page.evaluate(() => {
        const result = window.LocationCommands.recordMove('ana', 'town', { year: 20, note: 'Keep this move' });
        if (!result || result.success !== true) throw new Error('move fixture failed');
        window.__deleteMoveConfirmation = null;
        window.confirmDialog = function (message, title, onConfirm) {
            window.__deleteMoveConfirmation = { message, title, callbackCaptured: typeof onConfirm === 'function' };
            // Deliberately do not invoke onConfirm: this represents Cancel.
        };
    });
    await page.locator('[data-tab="location"]').click();
    await page.locator('[data-action="delete-move"]').first().click();
    const confirmation = await page.evaluate(() => window.__deleteMoveConfirmation);
    assert.ok(confirmation && confirmation.callbackCaptured);
    assert.match(confirmation.message, /Test Town in 20/);
    assert.equal(await page.evaluate(() => window.CharacterQueries.getMoveHistory('ana').length), 1);
    assert.deepEqual(errors, []);
    await context.close();
});

test('adoption metadata editor updates type, status, year, end year and notes', async () => {
    const { context, page, errors } = await openSeededCharacter();
    const adoptionId = await page.evaluate(() => {
        const edge = window.FamilyCommands.setParent('bo', 'ana', {
            parentType: 'legal', parentRole: 'mother', startYear: 15
        });
        if (!edge || edge.success !== true) throw new Error('legal parent fixture failed: ' + (edge && edge.reason));
        const result = window.ChildrenCommands.recordAdoptionMetadata('bo', 'ana', {
            type: 'legal', year: 15, notes: 'Original adoption note'
        });
        if (!result || result.success !== true) throw new Error('adoption fixture failed: ' + (result && result.reason));
        return result.adoptionId || (result.adoption && result.adoption.id);
    });
    assert.ok(adoptionId);
    await page.evaluate(() => window.CharacterManagerBootstrap.renderActive());
    await page.locator('[data-tab="family"]').click();
    await page.locator('[data-action="edit-adoption"]').first().click();
    const modal = page.locator('.modal').filter({ hasText: /Edit Adoption/ }).last();
    await modal.waitFor({ timeout: 5000 });
    await modal.locator('#edit-adoption-type').selectOption('foster');
    await modal.locator('#edit-adoption-status').selectOption('ended');
    await modal.locator('#edit-adoption-year').fill('16');
    await modal.locator('#edit-adoption-end-year').fill('27');
    await modal.locator('#edit-adoption-notes').fill('Corrected adoption note');
    await modal.getByRole('button', { name: 'Save' }).click();
    await page.waitForFunction(id => {
        const record = window.ChildrenQueries.getAdoptionRecord(id);
        return record && record.type === 'foster' && record.status === 'ended' && record.year === 16 && record.endYear === 27 && record.notes === 'Corrected adoption note';
    }, adoptionId);
    assert.equal(await page.evaluate(() => window.flushPendingSave()), true);
    await page.reload();
    const persisted = await page.evaluate(id => {
        const record = window.ChildrenQueries.getAdoptionRecord(id);
        return record && { type: record.type, status: record.status, year: record.year, endYear: record.endYear, notes: record.notes };
    }, adoptionId);
    assert.deepEqual(persisted, { type: 'foster', status: 'ended', year: 16, endYear: 27, notes: 'Corrected adoption note' });
    assert.deepEqual(errors, []);
    await context.close();
});

test('foster relationship details can be edited from both family directions', async () => {
    const { context, page, errors } = await openSeededCharacter();
    await page.evaluate(() => {
        const data = window.masterData.data;
        data.characters.push({
            id: 'dan', name: 'Dan', surname: 'Test', gender: 'male', birthYear: 20,
            birthplaceId: 'town', moves: [], isDeceased: false
        });
        if (window.saveMasterData() !== true) throw new Error('foster child seed save failed');
    });
    await page.reload();
    const adoptionId = await page.evaluate(() => {
        const edge = window.FamilyCommands.setParent('dan', 'ana', {
            parentType: 'legal', parentRole: 'parent', startYear: 20
        });
        if (!edge || edge.success !== true) throw new Error('foster edge fixture failed');
        const record = window.ChildrenCommands.recordAdoptionMetadata('dan', 'ana', {
            type: 'foster', year: 20, notes: 'Initial foster note'
        });
        if (!record || record.success !== true) throw new Error('foster metadata fixture failed');
        return record.adoptionId || (record.adoption && record.adoption.id);
    });
    assert.ok(adoptionId);
    await page.evaluate(() => window.flushPendingSave());
    await page.reload();
    await page.locator('[data-tab="family"]').click();

    async function editFrom(sectionKey, characterId, expectedAction) {
        await page.evaluate(id => {
            window.CharacterUIState.setSelectedCharacterId(id);
            window.CharacterManagerBootstrap.renderActive();
        }, characterId);
        const section = page.locator('#character-pane-family [data-section="' + sectionKey + '"]');
        if (await section.locator('[data-action="toggle-section"]').getAttribute('aria-expanded') === 'false') {
            await section.locator('[data-action="toggle-section"]').click();
        }
        const edit = section.locator('[data-action="edit-adoption"]');
        assert.equal(await edit.count(), 1, expectedAction + ' edit action missing');
        await edit.click();
        const modal = page.locator('.modal').filter({ hasText: /Edit Adoption/ }).last();
        await modal.waitFor({ timeout: 5000 });
        await modal.locator('#edit-adoption-notes').fill(expectedAction);
        await modal.getByRole('button', { name: 'Save' }).click();
        await page.waitForFunction(({ id, notes }) => {
            const record = window.ChildrenQueries.getAdoptionRecord(id);
            return record && record.notes === notes;
        }, { id: adoptionId, notes: expectedAction });
    }

    await editFrom('children', 'ana', 'Edited from child-side view');
    await editFrom('fosterAsChild', 'dan', 'Edited from parent-side view');
    assert.equal(await page.evaluate(() => window.flushPendingSave()), true);
    await page.reload();
    assert.equal(await page.evaluate(id => window.ChildrenQueries.getAdoptionRecord(id).notes, adoptionId),
        'Edited from parent-side view');
    assert.deepEqual(errors, []);
    await context.close();
});

test('surname history edit and delete controls update the character and history', async () => {
    const { context, page, errors } = await openSeededCharacter();
    const recorded = await page.evaluate(() =>
        window.CharacterCommands.recordCharacterSurnameChange('ana', 'New', 20, 'marriage')
    );
    assert.equal(recorded.success, true, recorded.reason);
    assert.equal(await page.evaluate(() => window.flushPendingSave()), true);
    await page.reload();
    await page.locator('[data-tab="identity"]').click();

    await page.locator('[data-action="edit-surname-entry"]').first().click();
    const edit = page.locator('.modal').filter({ hasText: /Edit Surname Change/ }).last();
    await edit.waitFor({ timeout: 5000 });
    await edit.locator('#tab-se-surname').fill('Newer');
    await edit.locator('#tab-se-year').fill('21');
    await edit.getByRole('button', { name: 'Save' }).click();
    await page.waitForFunction(() => window.getCharacterById('ana').surname === 'Newer'
        && window.getCharacterById('ana').surnameHistory.entries[0].surname === 'Newer');
    assert.equal(await page.locator('.modal').count(), 0);

    page.removeAllListeners('dialog');
    page.once('dialog', dialog => dialog.accept());
    await page.locator('[data-action="delete-surname-entry"]').first().click();
    await page.waitForFunction(() => window.getCharacterById('ana').surnameHistory.entries.length === 0);
    assert.equal(await page.evaluate(() => window.getCharacterById('ana').surname), 'Test');
    assert.deepEqual(errors, []);
    await context.close();
});


test('rank assignment edit, activation, deprecation and removal controls work', async () => {
    const { context, page, errors } = await openSeededCharacter();
    const seeded = await page.evaluate(() => {
        const first = window.CharacterCommands.addRankAssignment('ana', {
            rankId: 'rank-duke', customTitle: 'Duke', assignedYear: 20, isActive: true, order: 1
        });
        const second = window.CharacterCommands.addRankAssignment('ana', {
            rankId: 'rank-count', customTitle: 'Count', assignedYear: 21, order: 2
        });
        if (!first || first.success !== true) throw new Error('first rank seed failed');
        if (!second || second.success !== true) throw new Error('second rank seed failed');
        return true;
    });
    assert.equal(seeded, true);
    assert.equal(await page.evaluate(() => window.flushPendingSave()), true);
    await page.reload();
    await page.locator('[data-tab="identity"]').click();

    await page.locator('[data-action="edit-rank"][data-rank-id="rank-count"]').click();
    const edit = page.locator('.modal').filter({ hasText: /Edit Rank:/ }).last();
    await edit.waitFor({ timeout: 5000 });
    await edit.locator('#tab-er-title').fill('Countess');
    await edit.getByRole('button', { name: 'Save' }).click();
    await page.waitForFunction(() => window.getCharacterById('ana').rankAssignments
        .some(rank => rank.rankId === 'rank-count' && rank.customTitle === 'Countess'));

    await page.locator('[data-action="set-active-rank"][data-rank-id="rank-count"]').click();
    await page.waitForFunction(() => window.getCharacterById('ana').activeRankId === 'rank-count');

    page.removeAllListeners('dialog');
    page.once('dialog', dialog => dialog.accept());
    await page.locator('[data-action="deprecate-rank"][data-rank-id="rank-duke"]').click();
    await page.waitForFunction(() => window.getCharacterById('ana').rankAssignments
        .some(rank => rank.rankId === 'rank-duke' && rank.isDeprecated === true));

    page.once('dialog', dialog => dialog.accept());
    await page.locator('[data-action="remove-rank"][data-rank-id="rank-duke"]').click();
    await page.waitForFunction(() => !window.getCharacterById('ana').rankAssignments
        .some(rank => rank.rankId === 'rank-duke'));

    page.once('dialog', dialog => dialog.accept());
    await page.locator('[data-action="remove-rank"][data-rank-id="rank-count"]').click();
    await page.waitForFunction(() => window.getCharacterById('ana').rankAssignments.length === 0);
    assert.deepEqual(errors, []);
    await context.close();
});


test('profession and employment controls update, end and remove their records', async () => {
    const { context, page, errors } = await openSeededCharacter();
    const seeded = await page.evaluate(() => {
        const profession = window.CharacterCommands.addProfession('ana', {
            id: 'profession-doctor', name: 'Doctor', skillLevel: 70, startYear: 20
        });
        const employment = window.CharacterCommands.addEmploymentRecord('ana', {
            id: 'employment-doctor', employerName: 'Test Hospital', roleName: 'Doctor',
            startDate: '0020-01-01', employmentType: 'full_time', salary: 100,
            currency: 'G', paymentFrequency: 'annual'
        });
        if (!profession || profession.success !== true) throw new Error('profession seed failed');
        if (!employment || employment.success !== true) throw new Error('employment seed failed');
        return true;
    });
    assert.equal(seeded, true);
    assert.equal(await page.evaluate(() => window.flushPendingSave()), true);
    await page.reload();
    await page.locator('[data-tab="skills"]').click();

    await page.locator('[data-action="set-profession-level"][data-profession-id="profession-doctor"]').click();
    const levelModal = page.locator('.modal').filter({ hasText: /Set skill:/ }).last();
    await levelModal.waitFor({ timeout: 5000 });
    await levelModal.locator('#skills-level').fill('90');
    await levelModal.getByRole('button', { name: 'Save' }).click();
    await page.waitForFunction(() => window.CharacterCommands.getProfessions('ana')
        .some(profession => profession.id === 'profession-doctor' && profession.skillLevel === 90));

    await page.locator('[data-action="set-primary"][data-profession-id="profession-doctor"]').click();
    await page.waitForFunction(() => window.CharacterCommands.getProfessions('ana')
        .some(profession => profession.id === 'profession-doctor' && profession.primary === true));

    await page.locator('[data-action="add-specialization"][data-profession-id="profession-doctor"]').click();
    const specializationModal = page.locator('.modal').filter({ hasText: /Add Specialization/ }).last();
    await specializationModal.waitFor({ timeout: 5000 });
    await specializationModal.locator('#skills-add-spec').fill('Cardiology');
    await specializationModal.getByRole('button', { name: 'Add' }).click();
    await page.waitForFunction(() => window.CharacterCommands.getProfessions('ana')
        .some(profession => profession.id === 'profession-doctor' && profession.specs.includes('Cardiology')));

    await page.locator('[data-action="end-employment"][data-employment-id="employment-doctor"]').click();
    await page.waitForFunction(() => window.CharacterCommands.getEmploymentHistory('ana')
        .some(job => job.id === 'employment-doctor' && job.endDate === '0030-12-31'));

    await page.locator('[data-action="remove-employment"][data-employment-id="employment-doctor"]').click();
    const removeEmployment = page.locator('.modal').filter({ hasText: /Remove Employment/ }).last();
    await removeEmployment.waitFor({ timeout: 5000 });
    await removeEmployment.locator('.modal-footer .confirm-btn').click();
    await page.waitForFunction(() => window.CharacterCommands.getEmploymentHistory('ana')
        .every(job => job.id !== 'employment-doctor'));

    await page.locator('[data-action="remove-profession"][data-profession-id="profession-doctor"]').click();
    const removeProfession = page.locator('.modal').filter({ hasText: /Remove Profession/ }).last();
    await removeProfession.waitFor({ timeout: 5000 });
    await removeProfession.locator('.modal-footer .confirm-btn').click();
    await page.waitForFunction(() => window.CharacterCommands.getProfessions('ana')
        .every(profession => profession.id !== 'profession-doctor'));

    assert.deepEqual(errors, []);
    await context.close();
});


test('affair discovery and end controls provide their modal and persistence paths', async () => {
    const { context, page, errors } = await openSeededCharacter();
    const seeded = await page.evaluate(() => {
        const result = window.AffairCommands.createAffair('ana', 'cy', { startYear: 20 });
        if (!result || result.success !== true) throw new Error('affair seed failed: ' + (result && result.reason));
        return result.relationship.id || result.relationship.relationshipId;
    });
    assert.ok(seeded);
    assert.equal(await page.evaluate(() => window.flushPendingSave()), true);
    await page.reload();
    await page.locator('[data-tab="romance"]').click();

    await page.locator('[data-action="reveal-affair"][data-relationship-id="' + seeded + '"]').first().click();
    assert.ok(await page.evaluate(id => {
        const relation = window.RelationshipQueries.getById(id);
        return relation && relation.status === 'ongoing';
    }, seeded));

    await page.locator('[data-action="end-affair"][data-relationship-id="' + seeded + '"]').first().click();
    const cancel = page.locator('.modal').filter({ hasText: /End Affair/ }).last();
    await cancel.waitFor({ timeout: 5000 });
    await cancel.locator('.modal-footer .cancel-btn').click();
    assert.equal(await page.evaluate(id => window.RelationshipQueries.getById(id).status, seeded), 'ongoing');

    await page.locator('[data-action="end-affair"][data-relationship-id="' + seeded + '"]').first().click();
    const confirm = page.locator('.modal').filter({ hasText: /End Affair/ }).last();
    await confirm.waitFor({ timeout: 5000 });
    await confirm.locator('.modal-footer .confirm-btn').click();
    await page.waitForFunction(id => window.RelationshipQueries.getById(id).status === 'ended', seeded);
    assert.deepEqual(errors, []);
    await context.close();
});



test('ended affair end year can be edited and persists after reload', async () => {
    const { context, page, errors } = await openSeededCharacter();
    const seeded = await page.evaluate(() => {
        const result = window.AffairCommands.createAffair('ana', 'cy', { startYear: 20 });
        if (!result || result.success !== true) throw new Error('affair seed failed');
        const id = result.relationship.id || result.relationship.relationshipId;
        const ended = window.AffairCommands.endAffair(id, { endYear: 24, reason: 'test' });
        if (!ended || ended.success !== true) throw new Error('affair end fixture failed: ' + (ended && ended.reason));
        return id;
    });
    assert.ok(seeded);
    assert.equal(await page.evaluate(() => window.flushPendingSave()), true);
    await page.reload();
    await page.locator('[data-tab="romance"]').click();

    const editButton = page.locator('[data-action="edit-romance"][data-relationship-id="' + seeded + '"]').first();
    await editButton.waitFor({ timeout: 5000 });
    await editButton.click();
    const edit = page.locator('.modal').filter({ hasText: /Edit Relationship/ }).last();
    await edit.waitFor({ timeout: 5000 });
    const endYear = edit.locator('#romEditEndYear');
    assert.equal(await endYear.inputValue(), '24');
    await endYear.fill('26');
    await edit.locator('.modal-footer .confirm-btn').click();
    await page.waitForFunction(id => window.RelationshipQueries.getById(id).endYear === 26, seeded);
    assert.equal(await page.evaluate(() => window.flushPendingSave()), true);
    await page.reload();
    assert.equal(await page.evaluate(id => window.RelationshipQueries.getById(id).endYear, seeded), 26);
    assert.deepEqual(errors, []);
    await context.close();
});


test('romance breakup and permanent deletion support cancellation and confirmation', async () => {
    const { context, page, errors } = await openSeededCharacter();
    const seeded = await page.evaluate(() => {
        const result = window.RomanceCommands.startCommittedRelationship('ana', 'bo', { startYear: 20 });
        if (!result || result.success !== true) throw new Error('relationship seed failed');
        return result.relationship.relationshipId || result.relationship.id;
    });
    assert.ok(seeded);
    assert.equal(await page.evaluate(() => window.flushPendingSave()), true);
    await page.reload();
    await page.locator('[data-tab="romance"]').click();

    await page.locator('[data-action="break-up"][data-relationship-id="' + seeded + '"]').click();
    const cancelBreakup = page.locator('.modal').filter({ hasText: /End Relationship/ }).last();
    await cancelBreakup.waitFor({ timeout: 5000 });
    await cancelBreakup.locator('.modal-footer .cancel-btn').click();
    assert.equal(await page.evaluate(id => window.RelationshipQueries.getById(id).status, seeded), 'ongoing');

    await page.locator('[data-action="break-up"][data-relationship-id="' + seeded + '"]').click();
    const confirmBreakup = page.locator('.modal').filter({ hasText: /End Relationship/ }).last();
    await confirmBreakup.waitFor({ timeout: 5000 });
    await confirmBreakup.locator('.modal-footer .confirm-btn').click();
    await page.waitForFunction(id => window.RelationshipQueries.getById(id).status === 'ended', seeded);

    await page.locator('[data-action="delete-relationship"][data-relationship-id="' + seeded + '"]').click();
    const cancelDelete = page.locator('.modal').filter({ hasText: /Delete Relationship/ }).last();
    await cancelDelete.waitFor({ timeout: 5000 });
    await cancelDelete.locator('.modal-footer .cancel-btn').click();
    assert.ok(await page.evaluate(id => window.RelationshipQueries.getById(id), seeded));

    await page.locator('[data-action="delete-relationship"][data-relationship-id="' + seeded + '"]').click();
    const confirmDelete = page.locator('.modal').filter({ hasText: /Delete Relationship/ }).last();
    await confirmDelete.waitFor({ timeout: 5000 });
    await confirmDelete.locator('.modal-footer .confirm-btn').click();
    await page.waitForFunction(id => window.RelationshipQueries.getById(id) === null, seeded);
    assert.deepEqual(errors, []);
    await context.close();
});


test('adoption edit and end controls support cancellation and confirmed termination', async () => {
    const { context, page, errors } = await openSeededCharacter();
    const seeded = await page.evaluate(() => {
        const result = window.FamilyCommands.createAdoption('cy', 'ana', {
            startYear: 20, parentRole: 'mother', bypassConsent: true, notes: 'Test adoption'
        });
        if (!result || result.success !== true) throw new Error('adoption seed failed: ' + (result && result.reason));
        const metadata = window.ChildrenCommands.recordAdoptionMetadata('cy', 'ana', {
            year: 20, type: 'legal', notes: 'Test adoption'
        });
        if (!metadata || metadata.success !== true) throw new Error('adoption metadata seed failed: ' + (metadata && metadata.reason));
        return result.edgeId;
    });
    assert.ok(seeded);
    assert.equal(await page.evaluate(() => window.flushPendingSave()), true);
    await page.reload();
    const adoptionRecord = await page.evaluate(() => {
        const record = window.ChildrenQueries.getAdoptionRecordForPair('ana', 'cy');
        return record ? { id: record.id, status: record.status } : null;
    });
    assert.ok(adoptionRecord && adoptionRecord.id, JSON.stringify(adoptionRecord));
    await page.locator('[data-tab="family"]').click();

    await page.locator('[data-action="edit-adoption"][data-child-id="cy"]').click();
    const edit = page.locator('.modal').filter({ hasText: /Edit Adoption/ }).last();
    await edit.waitFor({ timeout: 5000 });
    await edit.locator('.modal-footer .cancel-btn').click();
    assert.ok(await page.evaluate(id => window.FamilyQueries.getEdgesForChild('cy', { status: 'ongoing' })
        .some(edge => edge.id === id), seeded));

    await page.locator('[data-action="end-adoption"][data-child-id="cy"]').click();
    const cancel = page.locator('.modal').filter({ hasText: /End Adoption/ }).last();
    await cancel.waitFor({ timeout: 5000 });
    await cancel.locator('.modal-footer .cancel-btn').click();
    assert.ok(await page.evaluate(id => window.FamilyQueries.getEdgesForChild('cy', { status: 'ongoing' })
        .some(edge => edge.id === id), seeded));

    await page.locator('[data-action="end-adoption"][data-child-id="cy"]').click();
    const confirm = page.locator('.modal').filter({ hasText: /End Adoption/ }).last();
    await confirm.waitFor({ timeout: 5000 });
    await confirm.locator('.modal-footer .confirm-btn').click();
    await page.waitForFunction(id => !window.FamilyQueries.getEdgesForChild('cy', { status: 'ongoing' })
        .some(edge => edge.id === id), seeded);
    assert.deepEqual(errors, []);
    await context.close();
});

test('friendship deletion supports cancellation, confirmation and persisted removal', async () => {
    const { context, page, errors } = await openSeededCharacter();
    const seeded = await page.evaluate(() => {
        const result = window.FriendshipCommands.createFriendship('ana', 'cy', { startYear: 20 });
        if (!result || result.success !== true) throw new Error('friendship seed failed: ' + (result && result.reason));
        return result.relationship && (result.relationship.id || result.relationship.relationshipId)
            || result.relationshipId || result.id;
    });
    assert.ok(seeded, 'friendship relationship id was not returned');
    assert.equal(await page.evaluate(() => window.flushPendingSave()), true);
    await page.reload();
    await page.locator('[data-tab="friendship"]').click();

    const remove = page.locator('[data-action="delete-relationship"][data-relationship-id="' + seeded + '"]').first();
    await remove.waitFor({ timeout: 5000 });
    await remove.click();
    const cancel = page.locator('.modal').filter({ hasText: /Delete Relationship/ }).last();
    await cancel.waitFor({ timeout: 5000 });
    await cancel.locator('.modal-footer .cancel-btn').click();
    assert.ok(await page.evaluate(id => window.RelationshipQueries.getById(id), seeded),
        'cancelling deletion must preserve the friendship');

    await page.locator('[data-action="delete-relationship"][data-relationship-id="' + seeded + '"]').first().click();
    const confirm = page.locator('.modal').filter({ hasText: /Delete Relationship/ }).last();
    await confirm.waitFor({ timeout: 5000 });
    await confirm.locator('.modal-footer .confirm-btn').click();
    await page.waitForFunction(id => window.RelationshipQueries.getById(id) === null, seeded);
    assert.equal(await page.evaluate(() => window.flushPendingSave()), true);
    await page.reload();
    assert.equal(await page.evaluate(id => window.RelationshipQueries.getById(id), seeded), null,
        'confirmed deletion must survive reload');
    assert.deepEqual(errors, []);
    await context.close();
});

test('Family tab creates foster children, wards, foster parents and guardians with metadata', async () => {
    const { context, page, errors } = await openSeededCharacter();
    await page.evaluate(() => {
        const data = window.masterData.data;
        const bo = data.characters.find(character => character.id === 'bo');
        const cy = data.characters.find(character => character.id === 'cy');
        bo.birthYear = 20;
        cy.birthYear = 21;
        data.characters.push(
            { id: 'dan', name: 'Dan', surname: 'Test', gender: 'male', birthYear: 20,
                birthplaceId: 'town', moves: [], isDeceased: false },
            { id: 'eve', name: 'Eve', surname: 'Test', gender: 'female', birthYear: 22,
                birthplaceId: 'town', moves: [], isDeceased: false },
            { id: 'far', name: 'Far', surname: 'Test', gender: 'male', birthYear: 1,
                birthplaceId: 'town', moves: [], isDeceased: false },
            { id: 'gia', name: 'Gia', surname: 'Test', gender: 'female', birthYear: 2,
                birthplaceId: 'town', moves: [], isDeceased: false }
        );
        window.saveMasterData();
    });
    await page.reload();
    await page.locator('[data-tab="family"]').click();

    async function selectCharacter(id) {
        await page.locator('#characterListContainer [data-action="select-character"][data-character-id="' + id + '"]').click();
        await page.waitForFunction(selectedId => window.CharacterUIState.getSelectedCharacterId() === selectedId, id);
    }


    async function addViaPicker(action, modalTitle, pickerList, candidateId, confirmLabel) {
        await page.locator('[data-action="' + action + '"]').click();
        const modal = page.locator('.modal').filter({ hasText: modalTitle }).last();
        await modal.waitFor({ timeout: 5000 });
        await modal.locator('#' + pickerList + ' [data-character-id="' + candidateId + '"]').click();
        const selectedId = await modal.locator('#' + pickerList + ' .is-current').getAttribute('data-character-id');
        assert.equal(selectedId, candidateId, modalTitle + ' selected the wrong character');
        await modal.getByRole('button', { name: confirmLabel || /^Add / }).click();
        await page.waitForTimeout(100);
    }

    await addViaPicker('add-foster-child', 'Add Foster Child', 'afw-list', 'dan', 'Add Foster Child');
    await addViaPicker('add-ward', 'Add Ward', 'afw-list', 'eve', 'Add Ward');

    // Add a foster parent and guardian to different children to avoid
    // deliberately conflicting legal-parent roles.
    await selectCharacter('bo');
    await page.waitForTimeout(100);
    const boFosterParents = page.locator('#character-pane-family [data-section="fosterAsChild"]');
    if (await boFosterParents.locator('[data-action="toggle-section"]').getAttribute('aria-expanded') === 'false') {
        await boFosterParents.locator('[data-action="toggle-section"]').click();
    }
    await addViaPicker('add-foster-parent', 'Add Foster Parent', 'adoption-pick-list', 'far', 'Select');
    const fosterParentRecord = await page.evaluate(() =>
        window.ChildrenQueries.getAdoptionsForChild('bo')
            .map(record => ({ adopterId: record.adopterId, type: record.type, status: record.status }))
    );
    assert.ok(fosterParentRecord.some(record => record.adopterId === 'far' && record.type === 'foster'),
        'Add Foster Parent saved unexpected metadata: ' + JSON.stringify(fosterParentRecord));

    // Reboot the tab between parent-side pickers so each action is bound to
    // the newly selected character, not a prior render's context.
    await page.reload();
    await page.locator('[data-tab="family"]').click();
    await selectCharacter('cy');
    await page.waitForTimeout(100);
    const cyGuardians = page.locator('#character-pane-family [data-section="wardAsChild"]');
    if (await cyGuardians.locator('[data-action="toggle-section"]').getAttribute('aria-expanded') === 'false') {
        await cyGuardians.locator('[data-action="toggle-section"]').click();
    }
    await addViaPicker('add-guardian', 'Add Guardian', 'adoption-pick-list', 'gia', 'Select');

    const records = await page.evaluate(() => ({
        dan: window.ChildrenQueries.getAdoptionsForChild('dan').map(x => x.type),
        eve: window.ChildrenQueries.getAdoptionsForChild('eve').map(x => x.type),
        bo: window.ChildrenQueries.getAdoptionsForChild('bo').map(x => x.type),
        cy: window.ChildrenQueries.getAdoptionsForChild('cy').map(x => x.type)
    }));
    assert.ok(records.dan.includes('foster'), 'foster child metadata missing');
    assert.ok(records.eve.includes('guardianship'), 'ward metadata missing');
    assert.ok(records.bo.includes('foster'), 'foster parent metadata missing');
    assert.ok(records.cy.includes('guardianship'), 'guardian metadata missing');

    // Foster and guardianship are social parent edges, not adoptions. Their
    // rows must expose the parent-edge removal action, never adoption actions.
    await selectCharacter('dan');
    await page.waitForTimeout(100);
    const danChildren = page.locator('#character-pane-family [data-section="children"]');
    if (await danChildren.locator('[data-action="toggle-section"]').getAttribute('aria-expanded') === 'false') {
        await danChildren.locator('[data-action="toggle-section"]').click();
    }
    assert.equal(await page.locator('[data-action="remove-child"][data-parent-id="ana"][data-child-id="dan"]').count(), 1,
        'foster child must be able to end the foster-parent relationship');
    assert.equal(await page.locator('[data-action="end-adoption"][data-child-id="bo"]').count(), 0,
        'foster relationship must not use adoption termination');

    await selectCharacter('bo');
    const fosterProjection = await page.evaluate(() => {
        const model = window.CharacterViewModels.buildFamilyModel('bo');
        return {
            parents: model && model.fosterAsChild.map(parent => parent.id),
            errors: model && model.errors,
            all: window.ChildrenQueries.getAdoptionsForChild('bo')
                .map(record => ({ adopterId: record.adopterId, type: record.type, status: record.status })),
            active: window.ChildrenQueries.getActiveAdoptionsForChild('bo')
                .map(record => ({ adopterId: record.adopterId, type: record.type, status: record.status }))
        };
    });
    assert.ok(fosterProjection.parents && fosterProjection.parents.includes('far'),
        'foster parent projection missing: ' + JSON.stringify(fosterProjection));
    await page.evaluate(() => window.CharacterManagerBootstrap.renderActive());
    const boParentRows = page.locator('#character-pane-family [data-section="fosterAsChild"]');
    if (await boParentRows.locator('[data-action="toggle-section"]').getAttribute('aria-expanded') === 'false') {
        await boParentRows.locator('[data-action="toggle-section"]').click();
    }
    assert.equal(await boParentRows.locator('[data-action="remove-child"][data-parent-id="far"][data-child-id="bo"]').count(), 1,
        'foster child must be able to end a foster-parent relationship');
    assert.equal(await page.locator('[data-action="end-adoption"][data-parent-id="dan"]').count(), 0,
        'foster child must not expose adoption termination');

    await selectCharacter('cy');
    await page.waitForTimeout(100);
    const cyGuardianRows = page.locator('#character-pane-family [data-section="wardAsChild"]');
    if (await cyGuardianRows.locator('[data-action="toggle-section"]').getAttribute('aria-expanded') === 'false') {
        await cyGuardianRows.locator('[data-action="toggle-section"]').click();
    }
    assert.equal(await cyGuardianRows.locator('[data-action="remove-child"][data-parent-id="gia"][data-child-id="cy"]').count(), 1,
        'ward must be able to end the guardian relationship');
    assert.equal(await page.locator('[data-action="end-adoption"][data-parent-id="gia"]').count(), 0,
        'guardianship must not use adoption termination');

    assert.deepEqual(errors, []);
    await context.close();
});

test('Family tab creates biological and adoptive sibling relationships', async () => {
    const { context, page, errors } = await openSeededCharacter();
    await page.evaluate(() => {
        window.CharacterState.updateCharacter('bo', { birthYear: 20 });
        window.CharacterState.updateCharacter('cy', { birthYear: 21 });
        const added = window.CharacterState.addCharacters([
            { id: 'far', name: 'Far', surname: 'Test', gender: 'male', birthYear: 1,
                birthplaceId: 'town', moves: [], isDeceased: false },
            { id: 'dan', name: 'Dan', surname: 'Test', gender: 'male', birthYear: 22,
                birthplaceId: 'town', moves: [], isDeceased: false },
            { id: 'gia', name: 'Gia', surname: 'Test', gender: 'female', birthYear: 2,
                birthplaceId: 'town', moves: [], isDeceased: false },
            { id: 'eve', name: 'Eve', surname: 'Test', gender: 'female', birthYear: 23,
                birthplaceId: 'town', moves: [], isDeceased: false }
        ]);
        if (!added || added.success === false) throw new Error('family fixture characters were not added');
        const biological = window.FamilyCommands.setParent('bo', 'far', {
            parentType: 'biological', parentRole: 'father', startYear: 20
        });
        if (!biological || biological.success !== true) throw new Error('biological parent seed failed: ' + (biological && biological.reason));
        const legal = window.FamilyCommands.createAdoption('cy', 'gia', {
            parentRole: 'mother', startYear: 20, bypassConsent: true
        });
        if (!legal || legal.success !== true) throw new Error('adoptive parent seed failed: ' + (legal && legal.reason));
        const metadata = window.ChildrenCommands.recordAdoptionMetadata('cy', 'gia', {
            type: 'legal', year: 20
        });
        if (!metadata || metadata.success !== true) throw new Error('adoption metadata seed failed: ' + (metadata && metadata.reason));
        if (window.saveMasterData() !== true) throw new Error('family seed save failed');
    });
    await page.reload();
    await page.evaluate(() => {
        window.CharacterUIState.setSelectedCharacterId('bo');
        window.CharacterManagerBootstrap.renderActive();
    });
    await page.locator('[data-tab="family"]').click();

    await page.locator('[data-action="add-biological-sibling"]').click();
    const biologicalModal = page.locator('.modal').filter({ hasText: 'Add Existing Sibling' }).last();
    await biologicalModal.waitFor({ timeout: 5000 });
    await biologicalModal.locator('#asib-list [data-character-id="dan"]').click();
    await biologicalModal.getByRole('button', { name: 'Add Sibling' }).click();

    // Add an adoptive parent through the Family tab's parent-side control.
    await page.evaluate(() => {
        window.CharacterUIState.setSelectedCharacterId('dan');
        window.CharacterManagerBootstrap.renderActive();
    });
    await page.waitForTimeout(100);
    await page.locator('[data-action="add-adoptive-parent"]').click();
    const adoptiveParentModal = page.locator('.modal').filter({ hasText: 'Add Adoptive Parent' }).last();
    await adoptiveParentModal.waitFor({ timeout: 5000 });
    await adoptiveParentModal.locator('#adoption-pick-list [data-character-id="gia"]').click();
    await adoptiveParentModal.getByRole('button', { name: 'Select' }).click();

    await page.evaluate(() => {
        window.CharacterUIState.setSelectedCharacterId('cy');
        window.CharacterManagerBootstrap.renderActive();
    });
    await page.waitForTimeout(100);
    await page.locator('[data-action="add-adopted-sibling"]').click();
    const adoptedModal = page.locator('.modal').filter({ hasText: 'Add Adopted Sibling' }).last();
    await adoptedModal.waitFor({ timeout: 5000 });
    await adoptedModal.locator('#adoptsib-list [data-character-id="eve"]').click();
    await adoptedModal.getByRole('button', { name: 'Add Sibling' }).click();

    const siblings = await page.evaluate(() => ({
        biological: window.FamilyQueries.getSiblings('bo').map(item => item.siblingId),
        adopted: window.FamilyQueries.getSiblings('cy').map(item => item.siblingId),
        danAdoptions: window.ChildrenQueries.getAdoptionsForChild('dan').map(item => item.type)
    }));
    assert.ok(siblings.biological.includes('dan'), 'biological sibling edge missing');
    assert.ok(siblings.adopted.includes('eve'), 'adoptive sibling edge missing');
    assert.ok(siblings.danAdoptions.includes('legal'), 'adoptive parent metadata missing');
    assert.deepEqual(errors, []);
    await context.close();
});
