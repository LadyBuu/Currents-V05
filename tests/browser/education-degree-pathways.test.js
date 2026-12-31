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

test('Education degree manager creates and persists earlier mandatory awards', async (t) => {
    const context = await browser.newContext();
    t.after(() => context.close());
    await context.route(/fonts\.(googleapis|gstatic)\.com/, route => route.abort());
    const page = await context.newPage();
    const errors = [];
    page.on('pageerror', error => errors.push(error.message));

    await page.goto(base + 'EducationManager.html');
    await page.evaluate(() => {
        const data = window.masterData.data;
        data.currentYear = 2025;
        data.locationTypes = [{
            id: 'type-town', name: 'Town', displayName: 'Town', priority: 2
        }];
        data.places = [{
            id: 'town', name: 'Harbour', displayName: 'Harbour',
            typeId: 'type-town', status: 'active'
        }];
        window.saveMasterData();
    });
    await page.reload();

    const institutionId = await page.evaluate(() => {
        const result = window.EducationCommands.createInstitution({
            name: 'Harbour College',
            typeId: 'college',
            locationId: 'town',
            foundedYear: 2020
        });
        if (!result || result.success !== true) {
            throw new Error('Could not create test institution: ' + (result && result.reason));
        }
        window.openInstitutionDetailsModal(result.institutionId);
        return result.institutionId;
    });

    await page.locator('#instDegreesBtn').click();
    await page.fill('#eduDegreeName', 'Integrated Medicine');
    await page.selectOption('#eduDegreeLevel', 'masters');
    await page.fill('#eduDegreeDuration', '4');
    await page.fill('#eduDegreeAward', 'Master of Medicine');
    await page.fill('#eduDegreeAwards', '2 | bachelors | Bachelor of Medicine');
    await page.locator('#eduDegreeCreate').click();

    const created = await page.evaluate(id => window.EducationDegrees.getDegrees(id)[0], institutionId);
    assert.ok(created, 'the degree programme should be created');
    assert.deepEqual(created.awards.map(award => [
        award.year, award.qualificationLevel, award.qualificationTitle
    ]), [
        [2, 'bachelors', 'Bachelor of Medicine'],
        [4, 'masters', 'Master of Medicine']
    ]);

    await page.evaluate(() => window.saveMasterData());
    await page.reload();
    const persisted = await page.evaluate(id => window.EducationDegrees.getDegrees(id)[0], institutionId);
    assert.deepEqual(persisted.awards, created.awards);
    assert.deepEqual(errors, []);
});
