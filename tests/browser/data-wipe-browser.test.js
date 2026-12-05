'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const http = require('node:http');
const path = require('node:path');
const { chromium } = require('playwright');

const ROOT = path.resolve(__dirname, '../..');
const FIXTURE_HTML = `<!doctype html>
<html><head><meta charset="utf-8"><title>Diagnostics wipe browser fixture</title></head>
<body>
  <div id="wipeGrid"></div>
  <div id="wipeModal" class="">
    <h2 id="wipeModalTitle"></h2>
    <p id="wipeModalDescription"></p>
    <pre id="wipeModalScope"></pre>
    <p id="wipePhrase"></p>
    <input id="wipeConfirmInput">
    <button id="wipeConfirm" disabled>Confirm</button>
    <button id="wipeCancel">Cancel</button>
  </div>
  <p id="diagnosticsStatus"></p>
  <button id="refreshBtn">Refresh</button>
  <button id="exportBtn">Export</button>
  <button id="importBtn">Import</button>
  <input id="yearInput">
  <button id="setYearBtn">Set year</button>
</body></html>`;

async function startFixtureServer() {
    const server = http.createServer((_request, response) => {
        response.writeHead(200, { 'content-type': 'text/html; charset=utf-8' });
        response.end(FIXTURE_HTML);
    });
    await new Promise((resolve, reject) => {
        server.once('error', reject);
        server.listen(0, '127.0.0.1', resolve);
    });
    return {
        server,
        url: 'http://127.0.0.1:' + server.address().port + '/'
    };
}

async function openDiagnostics(browser, url, data, relationshipRecords) {
    const page = await browser.newPage();
    await page.goto(url);
    await page.evaluate(({ data, relationshipRecords }) => {
        window.masterData = {
            schemaVersion: 1,
            savedAt: '2026-12-05T00:00:00.000Z',
            data: data
        };
        window.__relationshipRecords = JSON.parse(JSON.stringify(relationshipRecords || []));
        window.__familyEdges = [];
        window.__lastSaveError = null;
        window.__failWrites = false;

        window.RelationshipState = {
            snapshot: function () {
                return JSON.parse(JSON.stringify(window.__relationshipRecords));
            },
            replaceAll: function (records) {
                window.__relationshipRecords = JSON.parse(JSON.stringify(records || []));
            }
        };
        window.FamilyState = {
            snapshot: function () {
                return JSON.parse(JSON.stringify(window.__familyEdges));
            },
            replaceAll: function (records) {
                window.__familyEdges = JSON.parse(JSON.stringify(records || []));
                return true;
            }
        };

        window.initializeStorage = function () { return { ok: true }; };
        window.markDataDirty = function () {};
        window.invalidateAccessorCaches = function () {};
        window.getLastSaveError = function () { return window.__lastSaveError; };
        window.saveMasterData = function () {
            try {
                localStorage.setItem('currents-wipe-fixture', JSON.stringify(window.masterData));
                window.__lastSaveError = null;
                return true;
            } catch (error) {
                window.__lastSaveError = error;
                return false;
            }
        };

        // Seed the durable pre-operation world before failure injection.
        localStorage.setItem('currents-wipe-fixture', JSON.stringify(window.masterData));
        const nativeSetItem = Storage.prototype.setItem;
        Storage.prototype.setItem = function (key, value) {
            if (window.__failWrites) {
                throw new DOMException('Injected localStorage quota failure', 'QuotaExceededError');
            }
            return nativeSetItem.call(this, key, value);
        };
    }, { data, relationshipRecords: relationshipRecords || [] });

    await page.addScriptTag({ path: path.join(ROOT, 'js/diagnostics/data-wipe.js') });
    await page.locator('#diagnosticsStatus').waitFor();
    return page;
}

async function confirmWipe(page, scope, phrase) {
    await page.locator('[data-wipe="' + scope + '"]').click();
    await page.locator('#wipeConfirmInput').fill(phrase);
    await page.locator('#wipeConfirm').click();
}

test('Diagnostics wipe uses real browser localStorage for success, failure rollback, and persisted-payload verification', async () => {
    const { server, url } = await startFixtureServer();
    const browser = await chromium.launch({ headless: true });
    try {
        const locationData = {
            currentYear: 42,
            places: [{ id: 'place-1', name: 'Old Town' }],
            settlementData: { 'place-1': { rankId: 'rank-1', population: 120 } },
            cultures: [{ id: 'culture-1', locations: ['place-1'] }],
            events: [{ id: 'event-1', locationId: 'place-1', description: 'Old Town festival' }]
        };
        const successPage = await openDiagnostics(browser, url, locationData);
        await confirmWipe(successPage, 'locations', 'DELETE LOCATIONS');

        const success = await successPage.evaluate(() => ({
            status: document.getElementById('diagnosticsStatus').textContent,
            data: window.masterData.data,
            persisted: JSON.parse(localStorage.getItem('currents-wipe-fixture')).data
        }));
        assert.match(success.status, /wiped and saved successfully/);
        assert.equal(success.data.places.length, 0);
        assert.deepEqual(success.data.settlementData, {});
        assert.deepEqual(success.data.cultures[0].locations, []);
        assert.equal(success.data.events[0].locationId, 'place-1', 'historical event provenance must remain');
        assert.equal(success.persisted.places.length, 0, 'successful wipe must be durable');
        assert.deepEqual(success.persisted.settlementData, {});

        const characterData = {
            currentYear: 42,
            characters: [{ id: 'char-1', name: 'A' }],
            relationships: [{ id: 'rel-1', participantA: 'char-1', participantB: 'char-2' }],
            parentChildEdges: [],
            pregnancyRecords: [],
            surrogacyArrangements: [],
            adoptionRecords: [],
            subjectProgress: {},
            households: [{ id: 'house-1', members: [{ characterId: 'char-1' }] }],
            educationalInstitutions: [{
                id: 'school-1',
                students: [{ studentId: 'char-1' }],
                teachers: [{ teacherId: 'char-1' }],
                headmaster: { characterId: 'char-1' }
            }],
            enterprises: [{
                id: 'enterprise-1',
                ownerType: 'character',
                ownerId: 'char-1',
                workerList: ['char-1'],
                workerWages: { 'char-1': 100 }
            }]
        };
        const relationshipRecords = [
            { id: 'rel-1', participantA: 'char-1', participantB: 'char-2', type: 'friendship' }
        ];
        const failurePage = await openDiagnostics(browser, url, characterData, relationshipRecords);
        const originalStored = await failurePage.evaluate(() =>
            localStorage.getItem('currents-wipe-fixture')
        );
        await failurePage.evaluate(() => { window.__failWrites = true; });
        await confirmWipe(failurePage, 'characters', 'DELETE CHARACTERS');

        const failed = await failurePage.evaluate(() => ({
            status: document.getElementById('diagnosticsStatus').textContent,
            data: window.masterData.data,
            relationships: window.RelationshipState.snapshot(),
            family: window.FamilyState.snapshot(),
            persisted: localStorage.getItem('currents-wipe-fixture')
        }));
        assert.match(failed.status, /durable restoration could not be confirmed/);
        assert.deepEqual(failed.data, characterData, 'complete canonical world must be restored in memory');
        assert.deepEqual(failed.relationships, relationshipRecords, 'RelationshipState must be restored');
        assert.deepEqual(failed.family, [], 'FamilyState must be restored');
        assert.equal(failed.persisted, originalStored, 'failed writes must leave the prior durable world intact');

        await successPage.close();
        await failurePage.close();
    } finally {
        await browser.close();
        await new Promise(resolve => server.close(resolve));
    }
});
