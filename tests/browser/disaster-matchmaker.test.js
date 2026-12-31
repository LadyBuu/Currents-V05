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
        const file = path.join(root, decodeURIComponent(req.url.split('?')[0]));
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

// Two same-named towns, a skipped hierarchy level, and residents located only
// by birthplace or move history.
async function seededPage(name) {
    const context = await browser.newContext();
    await context.route(/fonts\.(googleapis|gstatic)\.com/, route => route.abort());
    const page = await context.newPage();
    const errors = [];
    page.on('pageerror', error => errors.push(error.message));
    await page.goto(base + name);
    await page.evaluate(() => {
        const data = window.masterData.data;
        data.locationTypes = ['World', 'Country', 'Region', 'Town'].map((label, i) =>
            ({ id: 'type-' + i, name: label, displayName: label, priority: i }));
        const place = (id, displayName, type, parentId) =>
            ({ id, name: displayName, displayName, typeId: 'type-' + type, parentId, status: 'active' });
        data.places = [
            place('world', 'World', 0, null),
            place('land', 'Land', 1, 'world'),
            place('region', 'Region', 2, 'land'),
            place('harbour-a', 'Harbour', 3, 'region'),
            // Town directly under a Country: the Region level is skipped.
            place('harbour-b', 'Harbour', 3, 'land')
        ];
        const person = (id, gender, birthplaceId, moves) => ({
            id, name: id, surname: 'Test', gender, birthYear: 1,
            birthplaceId, moves: moves || [], isDeceased: false
        });
        data.characters = [
            person('ana', 'female', 'harbour-a'),
            person('bo', 'male', 'harbour-b', [{ year: 5, locationId: 'harbour-a' }]),
            person('cy', 'male', 'harbour-b')
        ];
        window.masterData.currentYear = 30;
        if (window.saveMasterData() !== true) throw new Error('seed save failed');
    });
    await page.reload();
    return { context, page, errors };
}

test('a disaster kills by location ID and records a consistent toll', async () => {
    const { context, page, errors } = await seededPage('EventsManager.html');
    const result = await page.evaluate(() => {
        const run = window.DisasterCommands.triggerDisaster('harbour-a', 'flood', 30, {
            applyEffects: true,
            customEffects: { deaths: 2, prosperityLoss: 0, crimeIncrease: 0, applyStructuralDamage: false }
        });
        const stored = window.DisasterState.getAllDisasters()[0];
        return {
            run: { success: run.success, reason: run.reason, data: run.data && run.data.failures },
            stored,
            dead: window.masterData.data.characters.filter(c => c.isDeceased).map(c => c.id).sort()
        };
    });
    assert.deepEqual(result.dead, ['ana', 'bo'], JSON.stringify(result.run));
    assert.equal(result.stored.deaths, 2);
    assert.equal(result.stored.actualDeaths, 2);
    assert.match(result.stored.description, /claiming 2 lives/);
    assert.deepEqual(errors, []);
    await context.close();
});

test('the disaster location picker follows the hierarchy and accepts a percentage', async () => {
    const { context, page, errors } = await seededPage('EventsManager.html');
    await page.evaluate(() => window.DisasterModals.openCreateDisasterModal({}));
    const levels = page.locator('select.disaster-location-level');
    for (const [index, id] of ['world', 'land', 'region', 'harbour-a'].entries()) {
        await levels.nth(index).selectOption(id);
    }
    assert.equal(await page.locator('#disasterLocation').inputValue(), 'harbour-a');
    // Both children of Land are offered, including the one that skips Region.
    assert.equal(await levels.nth(2).locator('option').count(), 3);
    await page.selectOption('#disasterEffectsMode', 'custom');
    await page.selectOption('#disasterDeathsMode', 'percent');
    await page.fill('#disasterCustomDeaths', '250');
    assert.match(await page.locator('#disasterPreview').innerText(), /2 \(100%\)/);
    assert.deepEqual(errors, []);
    await context.close();
});

test('Matchmaker resolves locations from birthplace and move history', async () => {
    const { context, page, errors } = await seededPage('Matchmaker.html');
    const headings = await page.locator('.mm-location .rm-place-title strong').allInnerTexts();
    assert.deepEqual(headings.map(h => h.toLowerCase()), ['world', 'land', 'region', 'harbour', 'harbour']);
    assert.deepEqual(errors, []);
    await context.close();
});

test('location filters, co-residence and disaster population use resolved residence', async () => {
    const { context, page, errors } = await seededPage('EventsManager.html');
    await page.evaluate(() => {
        window.masterData.data.characters.push({ id: 'baby', name: 'baby', surname: 'Test',
            gender: 'female', birthYear: 40, birthplaceId: 'harbour-a', moves: [], isDeceased: false });
        if (window.saveMasterData() !== true) throw new Error('save failed');
    });
    await page.reload();
    const result = await page.evaluate(() => {
        const roster = window.EventsQueries.getCharacterRoster('harbour-a');
        return {
            roster: roster.characters.map(c => c.id).sort(),
            population: window.DisasterCommands.previewDisaster('harbour-a', 'flood', 30).data.disaster.population
        };
    });
    // bo moved there and ana was born there; neither has currentLocationId.
    assert.deepEqual(result.roster, ['ana', 'baby', 'bo']);
    // ana and bo live there; baby is born ten years after the flood.
    assert.equal(result.population, 2);
    for (const tab of ['Surrogacy', 'Adoption']) {
        await page.getByRole('tab', { name: tab }).or(page.locator(`[data-tab="${tab.toLowerCase()}"]`)).first().click();
    }
    assert.deepEqual(errors, []);
    await context.close();
});

test('Diagnostics flags a description that contradicts the recorded toll', async () => {
    const { context, page, errors } = await seededPage('Diagnostics.html');
    const codes = await page.evaluate(() => {
        window.masterData.data.disasters = [{ id: 'd1', year: 3, deaths: 0, locationId: 'world',
            description: 'A flood. A minor event (severity: 8) claiming 18 lives.' }];
        return JSON.stringify(window.DataIntegrity.audit());
    });
    assert.match(codes, /disaster-description-toll-mismatch/);
    assert.deepEqual(errors, []);
    await context.close();
});

test('a backdated disaster uses residence in that year and spares provable survivors', async () => {
    const { context, page, errors } = await seededPage('EventsManager.html');
    const result = await page.evaluate(() => {
        // In year 3 ana and bo are apart: bo only reaches harbour-a in year 5.
        // cy moves in during year 2 and out again in year 10.
        window.masterData.data.characters.find(c => c.id === 'cy').moves = [
            { year: 2, locationId: 'harbour-a' }, { year: 10, locationId: 'harbour-b' }
        ];
        const preview = window.DisasterCommands.previewDisaster('harbour-a', 'flood', 3).data;
        window.DisasterCommands.triggerDisaster('harbour-a', 'flood', 3, {
            applyEffects: true,
            customEffects: { deaths: 2, prosperityLoss: 0, crimeIncrease: 0, applyStructuralDamage: false }
        });
        return {
            population: preview.disaster.population,
            survivors: preview.laterHistoryExcluded,
            dead: window.masterData.data.characters.filter(c => c.isDeceased).map(c => c.id)
        };
    });
    assert.equal(result.population, 2);
    assert.equal(result.survivors, 1);
    assert.deepEqual(result.dead, ['ana']);
    assert.deepEqual(errors, []);
    await context.close();
});

test('later children prove survival, allowing for posthumous births', async () => {
    const { context, page, errors } = await seededPage('EventsManager.html');
    const survivors = await page.evaluate(() => {
        const data = window.masterData.data;
        const child = (id, birthYear) => ({ id, name: id, surname: 'Test', gender: 'female',
            birthYear, birthplaceId: 'world', moves: [], isDeceased: false });
        data.characters.push(child('later', 8), child('next', 4));
        const edge = (parentId, childId, parentRole) => ({ id: parentId + childId, parentId,
            childId, parentRole, parentType: 'biological', status: 'ongoing' });
        const count = edges => {
            window.FamilyState.replaceAll(edges);
            return window.DisasterCommands.previewDisaster('harbour-a', 'flood', 3).data.laterHistoryExcluded;
        };
        // bo only arrives in year 5, so ana is the sole resident in year 3.
        return [
            count([]),
            count([edge('ana', 'later', 'mother')]),
            count([edge('ana', 'next', 'mother')]),
            count([edge('ana', 'next', 'father')])
        ];
    });
    assert.deepEqual(survivors, [0, 1, 1, 0]);
    // The same link must count when it comes from a saved world.
    await page.evaluate(() => {
        const data = window.masterData.data;
        data.parentChildEdges = window.FamilyState.snapshot().map(e => ({ ...e, parentRole: 'mother' }));
        if (window.saveMasterData() !== true) throw new Error('save failed');
    });
    await page.reload();
    assert.equal(await page.evaluate(() =>
        window.DisasterCommands.previewDisaster('harbour-a', 'flood', 3).data.laterHistoryExcluded), 1);
    assert.deepEqual(errors, []);
    await context.close();
});

test('the Educational tab lists school and apprenticeship events by location', async () => {
    const { context, page, errors } = await seededPage('EventsManager.html');
    await page.evaluate(() => {
        const data = window.masterData.data;
        data.characters[0].education = { school: {
            institutionName: 'Old School', enrolledYear: 8, graduated: true, graduationYear: 12
        } };
        data.characters[0].educationHistory = [
            { institutionId: 'school', institutionName: 'Old School', enrolledYear: 8, graduationYear: 12 }
        ];
        if (window.saveMasterData() !== true) throw new Error('save failed');
    });
    await page.reload();
    const all = await page.evaluate(() => window.EventsQueries.getEducationalEvents(null));
    assert.deepEqual(all.events.map(e => [e.type, e.year]), [['graduation', 12], ['enrolment', 8]]);
    await page.locator('#eventsTabStrip [data-tab="educational"]').click();
    const pane = page.locator('#events-pane-educational');
    assert.match(await pane.innerText(), /2 of 2 event\(s\)[\s\S]*ana Test · Old School/);
    await pane.locator('[data-edu-type]').selectOption('graduation');
    assert.match(await pane.innerText(), /1 of 2 event\(s\)/);
    assert.deepEqual(errors, []);
    await context.close();
});

test('a stale death toll in a description can be fixed from the disaster tab', async () => {
    const { context, page, errors } = await seededPage('EventsManager.html');
    await page.evaluate(() => {
        window.DisasterCommands.triggerDisaster('harbour-a', 'flood', 30, {
            applyEffects: false,
            customEffects: { deaths: 0, prosperityLoss: 0, crimeIncrease: 0, applyStructuralDamage: false }
        });
        const d = window.DisasterState.getAllDisasters()[0];
        window.DisasterState.updateDisaster(d.id, {
            deaths: 3, description: 'Hand-written. It ended up claiming 18 lives. Still remembered.'
        });
    });
    await page.locator('#eventsTabStrip [data-tab="disasters"]').click();
    await page.locator('[data-action="toggle-expand"]').first().click();
    await page.locator('[data-action="fix-description"]').click();
    assert.equal(await page.locator('[data-action="fix-description"]').count(), 0);
    await page.reload();
    const description = await page.evaluate(() => window.DisasterState.getAllDisasters()[0].description);
    assert.equal(description, 'Hand-written. It ended up claiming 3 lives. Still remembered.');
    assert.deepEqual(errors, []);
    await context.close();
});
