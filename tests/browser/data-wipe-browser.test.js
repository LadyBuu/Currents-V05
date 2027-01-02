'use strict';

require('./helpers/world-ready');

const test = require('node:test');
const assert = require('node:assert/strict');
const http = require('node:http');
const fs = require('node:fs');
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
    const server = http.createServer((request, response) => {
        const pathname = decodeURIComponent(new URL(request.url, 'http://127.0.0.1').pathname);
        if (pathname === '/' || pathname === '/fixture.html') {
            response.writeHead(200, { 'content-type': 'text/html; charset=utf-8' });
            response.end(FIXTURE_HTML);
            return;
        }
        const filePath = path.resolve(ROOT, '.' + pathname);
        if (filePath !== ROOT && !filePath.startsWith(ROOT + path.sep)) {
            response.writeHead(403);
            response.end('Forbidden');
            return;
        }
        fs.readFile(filePath, (error, content) => {
            if (error) {
                response.writeHead(404);
                response.end('Not found');
                return;
            }
            const extension = path.extname(filePath).toLowerCase();
            const contentType = {
                '.html': 'text/html; charset=utf-8',
                '.js': 'text/javascript; charset=utf-8',
                '.css': 'text/css; charset=utf-8',
                '.svg': 'image/svg+xml',
                '.json': 'application/json; charset=utf-8',
                '.png': 'image/png',
                '.jpg': 'image/jpeg',
                '.woff': 'font/woff',
                '.woff2': 'font/woff2'
            }[extension] || 'application/octet-stream';
            response.writeHead(200, { 'content-type': contentType });
            response.end(content);
        });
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


test('actual Diagnostics page persists and rolls back a representative world through storage.js', async () => {
    const { server, url } = await startFixtureServer();
    const browser = await chromium.launch({ headless: true });
    try {
        const page = await browser.newPage();
        await page.goto(url + 'Diagnostics.html');
        await page.waitForFunction(() =>
            document.getElementById('diagnosticsStatus') &&
            document.getElementById('diagnosticsStatus').textContent.includes('Loaded')
        );
        await page.locator('[data-tab="data-wipe"]').click();

        await page.evaluate(() => {
            const data = window.masterData.data;
            data.currentYear = 42;
            data.places = [{ id: 'place-live', name: 'Old Town' }];
            data.settlementData = { 'place-live': { population: 120 } };
            data.cultures = [{ id: 'culture-live', locations: ['place-live'] }];
            data.eventLog = [{ id: 'event-live', locationId: 'place-live', description: 'Festival' }];
            window.markDataDirty();
            if (window.saveMasterData() !== true) throw new Error('Could not seed actual storage fixture');
        });
        await page.reload();
        await page.waitForFunction(() =>
            document.getElementById('diagnosticsStatus') &&
            document.getElementById('diagnosticsStatus').textContent.includes('Loaded')
        );
        await page.locator('[data-tab="data-wipe"]').click();
        await page.waitForFunction(() => {
            const panel = document.getElementById('dataWipePanel');
            return panel && !panel.hidden && getComputedStyle(panel).display !== 'none';
        });
        await page.locator('[data-wipe="locations"]').click();
        await page.locator('#wipeConfirmInput').fill('DELETE LOCATIONS');
        await page.locator('#wipeConfirm').click();
        await page.waitForFunction(() =>
            document.getElementById('diagnosticsStatus').textContent.includes('wiped and saved successfully')
        );

        await page.reload();
        await page.waitForFunction(() =>
            document.getElementById('diagnosticsStatus') &&
            document.getElementById('diagnosticsStatus').textContent.includes('Loaded')
        );
        await page.locator('[data-tab="data-wipe"]').click();
        const reloaded = await page.evaluate(() => ({
            places: window.masterData.data.places,
            settlementData: window.masterData.data.settlementData,
            cultureLocations: window.masterData.data.cultures[0].locations,
            eventLocation: window.masterData.data.eventLog[0].locationId
        }));
        assert.equal(reloaded.places.length, 0);
        assert.deepEqual(reloaded.settlementData, {});
        assert.deepEqual(reloaded.cultureLocations, []);
        assert.equal(reloaded.eventLocation, 'place-live', 'historical event location remains as provenance');

        await page.evaluate(() => {
            const data = window.masterData.data;
            data.currentYear = 42;
            data.characters = [{ id: 'char-live', name: 'A' }];
            data.relationships = [];
            data.parentChildEdges = [];
            data.pregnancyRecords = [];
            data.surrogacyArrangements = [];
            data.adoptionRecords = [];
            data.subjectProgress = {};
            data.households = [{ id: 'house-live', members: [{ characterId: 'char-live' }] }];
            data.educationalInstitutions = [{
                id: 'school-live',
                students: [{ studentId: 'char-live' }],
                teachers: [{ teacherId: 'char-live' }],
                headmaster: { characterId: 'char-live' }
            }];
            data.enterprises = [{
                id: 'enterprise-live',
                ownerType: 'character',
                ownerId: 'char-live',
                workerList: ['char-live'],
                workerWages: { 'char-live': 100 }
            }];
            window.markDataDirty();
            if (window.saveMasterData() !== true) throw new Error('Could not seed character fixture');
        });
        await page.reload();
        await page.waitForFunction(() =>
            document.getElementById('diagnosticsStatus') &&
            document.getElementById('diagnosticsStatus').textContent.includes('Loaded')
        );
        await page.locator('[data-tab="data-wipe"]').click();
        const originalStorage = await page.evaluate(() =>
            Object.fromEntries(Array.from({ length: localStorage.length }, (_, index) => {
                const key = localStorage.key(index);
                return [key, localStorage.getItem(key)];
            }))
        );
        await page.evaluate(() => {
            window.__failStorageWrites = true;
            const nativeSetItem = Storage.prototype.setItem;
            Storage.prototype.setItem = function (key, value) {
                if (window.__failStorageWrites) {
                    throw new DOMException('Injected localStorage quota failure', 'QuotaExceededError');
                }
                return nativeSetItem.call(this, key, value);
            };
            const nativePut = IDBObjectStore.prototype.put;
            IDBObjectStore.prototype.put = function (...args) {
                if (window.__failStorageWrites) {
                    throw new DOMException('Injected database quota failure', 'QuotaExceededError');
                }
                return nativePut.apply(this, args);
            };
        });
        await page.locator('[data-wipe="characters"]').click();
        await page.locator('#wipeConfirmInput').fill('DELETE CHARACTERS');
        await page.locator('#wipeConfirm').click();
        await page.waitForFunction(() =>
            document.getElementById('diagnosticsStatus').textContent.includes('durable restoration could not be confirmed')
        );

        const rolledBack = await page.evaluate(() => ({
            characters: window.masterData.data.characters,
            members: window.masterData.data.households[0].members,
            students: window.masterData.data.educationalInstitutions[0].students,
            ownerType: window.masterData.data.enterprises[0].ownerType,
            workerList: window.masterData.data.enterprises[0].workerList,
            storage: Object.fromEntries(Array.from({ length: localStorage.length }, (_, index) => {
                const key = localStorage.key(index);
                return [key, localStorage.getItem(key)];
            }))
        }));
        assert.equal(rolledBack.characters[0].id, 'char-live');
        assert.equal(rolledBack.members[0].characterId, 'char-live');
        assert.equal(rolledBack.students[0].studentId, 'char-live');
        assert.equal(rolledBack.ownerType, 'character');
        assert.deepEqual(rolledBack.storage, originalStorage, 'failed writes must leave the persisted world unchanged');

        await page.reload();
        await page.waitForFunction(() =>
            document.getElementById('diagnosticsStatus') &&
            document.getElementById('diagnosticsStatus').textContent.includes('Loaded')
        );
        const afterReload = await page.evaluate(() => ({
            characterId: window.masterData.data.characters[0].id,
            householdMemberId: window.masterData.data.households[0].members[0].characterId,
            schoolStudentId: window.masterData.data.educationalInstitutions[0].students[0].studentId
        }));
        assert.deepEqual(afterReload, {
            characterId: 'char-live',
            householdMemberId: 'char-live',
            schoolStudentId: 'char-live'
        });
        await page.close();
    } finally {
        await browser.close();
        await new Promise(resolve => server.close(resolve));
    }
});


test('actual Diagnostics page renders the unified integrity report without mutating the world', async () => {
    const { server, url } = await startFixtureServer();
    const browser = await chromium.launch({ headless: true });
    try {
        const page = await browser.newPage();
        await page.goto(url + 'Diagnostics.html');
        await page.waitForFunction(() =>
            document.getElementById('auditStatus') &&
            document.getElementById('auditStatus').textContent.includes('World integrity')
        );
        const result = await page.evaluate(() => {
            const data = window.masterData.data;
            data.characters = [
                { id: 'char-a', name: 'Ada', currentLocationId: 'missing-place', professions: [{ id: 'missing-role' }], rankAssignments: [{ rankId: 'missing-rank' }], apprentices: [] },
                { id: 'char-a', name: 'Duplicate Ada' }
            ];
            data.places = [
                { id: 'place-a', name: 'A', parentId: 'place-b' },
                { id: 'place-b', name: 'B', parentId: 'place-a' }
            ];
            data.ranks = [{ id: 'rank-1', name: 'Town' }];
            data.settlementData = {
                'place-a': {
                    locationId: 'place-a',
                    rankId: 'rank-1',
                    governmentType: 'none',
                    justiceSeverity: 'medium',
                    stateReligionId: null,
                    useReligiousLawsAsCivil: false,
                    featureIds: [],
                    hasWatch: false,
                    watchSize: 0,
                    taxRate: 10,
                    tradeTariff: 5,
                    industryTaxRate: 8,
                    educationBudget: 0,
                    governmentSalaryBudget: 0,
                    infrastructureBudget: 0,
                    militaryBudget: 0,
                    civilLaws: []
                }
            };
            data.crimes = [{
                id: 'crime-a', year: 10, solved: false, solvedAt: null,
                witnesses: [], evidence: [], violatedLaws: [], metadata: {}
            }];
            data.vendettas = [];
            data.disasters = [{
                id: 'disaster-a', year: 10, locationId: 'place-a', metadata: {},
                structuralDamageStatus: 'complete',
                structuralDamageStartedAt: 1,
                structuralDamageCompletedAt: 2,
                structuralDamage: {
                    destructionList: { features: [], schools: [], enterprises: [], residences: [], households: [] },
                    featuresDestroyed: 0, schoolsDestroyed: 0, enterprisesDestroyed: 0,
                    residencesDemolished: 0, householdsDestroyed: 0, totalLoss: 0
                }
            }];
            data.eventLog = [{
                id: 'event-a', year: 10, category: 'test', type: 'test',
                message: 'A historical event', subjects: [], subjectNames: [], timestamp: 1
            }];
            data.households = [{ id: 'house-a', name: 'House', members: [{ characterId: 'missing-member' }], departments: [] }];
            data.relationships = [{ id: 'rel-a', participantA: 'missing-character', participantB: 'char-a' }];
            data.parentChildEdges = [{ id: 'edge-a', parentId: 'char-a', childId: 'missing-child' }];
            window.invalidateAccessorCaches();
            const before = JSON.stringify(data);
            const report = window.DataIntegrity.audit();
            window.dispatchEvent(new Event('masterDataUpdated'));
            return {
                summary: report.summary,
                codes: report.issues.map(issue => issue.code),
                unchanged: JSON.stringify(data) === before,
                rendered: document.getElementById('auditGroups').textContent,
                settlementDefinitionsLoaded: !!window.SettlementGovernmentDefinitions &&
                    !!window.SettlementGovernmentRules && !!window.SettlementFeatureDefinitions &&
                    !!window.SettlementLawDefinitions && !!window.SettlementFiscalDefinitions &&
                    !!window.SettlementFiscalRules && !!window.CrimeConstants
            };
        });
        assert.equal(result.settlementDefinitionsLoaded, true, 'Diagnostics must load pure Settlement definitions before integrity checks');
        assert.equal(result.summary.validatorsFailed, 0, 'all required domain validators must load and execute');
        assert.equal(result.codes.some(code => code.indexOf('settlement-') === 0), false,
            'a valid Settlement fixture should pass the actual Settlement validators');
        assert.equal(result.codes.some(code => /^(crime|vendetta|disaster|event-log)-/.test(code)), false,
            'valid Crime, Disaster and EventLog fixtures should pass their actual validators');
        assert.equal(result.unchanged, true, 'audit must not mutate canonical world data');
        assert.equal(result.codes.includes('duplicate-id'), true);
        assert.equal(result.codes.includes('character-location'), true);
        assert.equal(result.codes.includes('place-parent'), true);
        assert.equal(result.codes.includes('household-member'), true);
        assert.equal(result.codes.includes('relationship-participant'), true);
        assert.equal(result.codes.includes('family-edge'), true);
        assert.match(result.rendered, /World integrity/);
        assert.match(result.rendered, /Duplicate ID/);
        assert.match(result.rendered, /Characters/);
        assert.ok(result.summary.total >= 6);
        await page.close();
    } finally {
        await browser.close();
        await new Promise(resolve => server.close(resolve));
    }
});


test('two real browser tabs cannot silently overwrite a newer world with a stale debounced save', async () => {
    const { server, url } = await startFixtureServer();
    const browser = await chromium.launch({ headless: true });
    const context = await browser.newContext();
    try {
        const first = await context.newPage();
        await first.goto(url + 'Diagnostics.html');
        await first.waitForFunction(() =>
            document.getElementById('diagnosticsStatus') &&
            document.getElementById('diagnosticsStatus').textContent.includes('Loaded')
        );
        await first.evaluate(() => {
            window.masterData.data.characters = [{ id: 'char-shared', name: 'Original' }];
            window.markDataDirty();
            if (window.saveMasterData() !== true) throw new Error('Could not seed shared browser world');
        });

        const second = await context.newPage();
        await second.goto(url + 'Diagnostics.html');
        await second.waitForFunction(() =>
            document.getElementById('diagnosticsStatus') &&
            document.getElementById('diagnosticsStatus').textContent.includes('Loaded')
        );

        await first.evaluate(() => {
            window.masterData.data.characters[0].name = 'First tab local edit';
            window.markDataDirty();
        });
        await second.evaluate(() => {
            window.masterData.data.characters[0].name = 'Second tab committed';
            window.markDataDirty();
            if (window.saveMasterData() !== true) throw new Error('Second tab could not save its update');
        });

        await first.waitForFunction(() =>
            window.hasCrossTabConflict() === true && window.hasUnsavedChanges() === true
        );
        const beforeResolution = await second.evaluate(() => {
            const result = window.forceReloadData();
            if (!result.ok) throw new Error('Could not reload the durable second-tab payload');
            return window.masterData.data;
        });
        assert.equal(beforeResolution.characters[0].name, 'Second tab committed');
        assert.equal(beforeResolution.characters[0].name, 'Second tab committed',
            'the first tab must not silently overwrite the second tab');

        const staleStored = await second.evaluate(() => localStorage.getItem('world_revision'));
        const resolution = await first.evaluate(() => window.resolveCrossTabConflict('keep-local'));
        assert.equal(resolution.ok, true);
        // localStorage reaches other tabs asynchronously: wait before reading.
        // The stored value is compressed, so wait for it to change.
        await second.waitForFunction(stale =>
            localStorage.getItem('world_revision') !== stale, staleStored);
        const afterResolution = await second.evaluate(() => {
            const result = window.forceReloadData();
            if (!result.ok) throw new Error('Could not reload the chosen local payload');
            return window.masterData.data;
        });
        assert.equal(afterResolution.characters[0].name, 'First tab local edit');
        assert.equal(afterResolution.characters[0].name, 'First tab local edit',
            'explicit keep-local resolution intentionally chooses the first tab copy');

        await first.close();
        await second.close();
    } finally {
        await context.close();
        await browser.close();
        await new Promise(resolve => server.close(resolve));
    }
});


test('Government Manager boots and routes every registered tab in the real page', async () => {
    const { server, url } = await startFixtureServer();
    const browser = await chromium.launch({ headless: true });
    const page = await browser.newPage();
    const pageErrors = [];
    const consoleErrors = [];
    const failedRequests = [];
    page.on('pageerror', error => pageErrors.push(error.message));
    page.on('console', message => {
        if (message.type() === 'error') consoleErrors.push(message.text());
    });
    page.on('requestfailed', request => failedRequests.push(
        request.url() + ': ' + (request.failure() && request.failure().errorText)
    ));
    try {
        await page.goto(url + 'GovernmentManager.html', { waitUntil: 'load' });
        await page.waitForFunction(() => {
            const ready = window.GovernmentManagerBootstrap &&
                document.querySelectorAll('#governmentTabStrip [data-tab]').length === 5;
            const failed = document.getElementById('panelContent') &&
                /failed to start|could not load|could not initialise/i.test(
                    document.getElementById('panelContent').textContent
                );
            return ready || failed;
        });
        const startupState = await page.locator('#panelContent').innerText();
        assert.equal(
            await page.locator('#governmentTabStrip [data-tab]').count(),
            5,
            'Government Manager should build all five tabs. Startup panel: ' + startupState +
            '\nPage errors: ' + pageErrors.join(' | ') +
            '\nConsole errors: ' + consoleErrors.join(' | ') +
            '\nFailed requests: ' + failedRequests.join(' | ')
        );

        const expected = ['details', 'departments', 'history', 'laws', 'economy'];
        for (const tabId of expected) {
            await page.locator('#governmentTabStrip [data-tab="' + tabId + '"]').click();
            await page.waitForFunction(id => {
                const button = document.querySelector('#governmentTabStrip [data-tab="' + id + '"]');
                const pane = document.querySelector('#government-pane-' + id);
                return button && button.classList.contains('active') &&
                    pane && pane.classList.contains('active');
            }, tabId);
        }

        assert.deepEqual(pageErrors, [], 'Government Manager must not throw during boot or tab navigation');
        const registered = await page.evaluate(() => window.TabManager.listTabs('government'));
        assert.deepEqual(registered, expected);
    } finally {
        await page.close();
        await browser.close();
        await new Promise(resolve => server.close(resolve));
    }
});


test('Government Manager stops visibly when persisted world data cannot be loaded', async () => {
    const { server, url } = await startFixtureServer();
    const browser = await chromium.launch({ headless: true });
    const page = await browser.newPage();
    try {
        await page.goto(url + 'fixture.html');
        await page.evaluate(() => localStorage.setItem('stillwaters_master', '{ definitely not valid json'));

        // world-boot now rejects corrupt persisted data before any deferred
        // domain or manager script can execute. The patched page.goto helper
        // deliberately surfaces that boot failure as a rejected navigation.
        await assert.rejects(
            page.goto(url + 'GovernmentManager.html', { waitUntil: 'load' }),
            /World boot failed:/
        );

        const alert = page.locator('[role="alert"]');
        await alert.waitFor();
        const message = await alert.innerText();
        assert.match(message, /saved world could not be opened/i);
        assert.match(message, /Storage initialization failed/i);
        assert.equal(await page.locator('#governmentTabStrip [data-tab]').count(), 0,
            'the manager must not continue into an apparently usable but unhydrated state');
        assert.equal(
            await page.evaluate(() => localStorage.getItem('stillwaters_master_backup')),
            '{ definitely not valid json',
            'failed boot must leave the migrated backup payload untouched'
        );
    } finally {
        await page.close();
        await browser.close();
        await new Promise(resolve => server.close(resolve));
    }
});


test('Events Manager renders the Educational facet', async () => {
    const { server, url } = await startFixtureServer();
    const browser = await chromium.launch({ headless: true });
    const page = await browser.newPage();
    const pageErrors = [];
    page.on('pageerror', error => pageErrors.push(error.message));
    try {
        await page.goto(url + 'EventsManager.html', { waitUntil: 'load' });
        await page.waitForFunction(() =>
            window.EventsManagerBootstrap &&
            document.querySelector('#eventsTabStrip [data-tab="educational"]')
        );
        await page.locator('#eventsTabStrip [data-tab="educational"]').click();
        await page.waitForFunction(() =>
            document.getElementById('events-pane-educational').textContent.includes(
                'No education or apprenticeship events to show.'
            )
        );
        assert.deepEqual(pageErrors, [], 'Events Manager should not throw when opening the Educational facet');
    } finally {
        await page.close();
        await browser.close();
        await new Promise(resolve => server.close(resolve));
    }
});


test('priority manager pages boot and every declared tab activates its pane', async () => {
    const specs = [
        { page: 'HouseholdManager.html', root: '#householdsTabStrip', tabs: ['details', 'members', 'positions', 'economy', 'holdings', 'activity'] },
        { page: 'CultureManager.html', root: '#panelSubtabs', tabs: ['details', 'appearance', 'mythology', 'characters', 'names'] },
        { page: 'ReligionManager.html', root: '#panelSubtabs', tabs: ['details', 'gods', 'laws', 'places', 'followers'] },
        { page: 'LocationManager.html', root: '#locationTabStrip', tabs: ['details', 'hierarchy', 'population', 'movement', 'leadership'] },
        { page: 'SettlementManager.html', root: '#settlementTabStrip', tabs: ['overview', 'economy', 'features', 'residents', 'roles', 'industry', 'residence', 'education', 'religion', 'crime', 'history'] },
        { page: 'EducationManager.html', root: '#educationTabStrip', tabs: ['overview', 'institutions', 'students', 'finances', 'analytics', 'apprenticeships', 'history'] },
        { page: 'RoleManager.html', root: '#panelSubtabs', tabs: ['details', 'characters', 'apprenticeships', 'analytics', 'assignments', 'categories'] },
        { page: 'DataManager.html', root: '.data-manager-app', tabs: ['locationtypes', 'governmenttypes', 'ranks', 'categories', 'history', 'worldpatch'] }
    ];

    const { server, url } = await startFixtureServer();
    const browser = await chromium.launch({ headless: true });
    const failures = [];
    try {
        for (const spec of specs) {
            const context = await browser.newContext();
            const page = await context.newPage();
            const pageErrors = [];
            const scriptFailures = [];
            const consoleErrors = [];
            page.on('pageerror', error => pageErrors.push(error.message));
            page.on('console', message => {
                if (message.type() === 'error') consoleErrors.push(message.text());
            });
            page.on('response', response => {
                const request = response.request();
                if (request.resourceType() === 'script' &&
                    response.url().startsWith(url) &&
                    response.status() >= 400) {
                    scriptFailures.push(response.status() + ' ' + response.url());
                }
            });

            let stage = 'navigation';
            try {
                await page.goto(url + spec.page, { waitUntil: 'load' });
                stage = 'waiting for expected tab count';
                await page.waitForFunction(({ root, count }) =>
                    document.querySelectorAll(root + ' [data-tab]').length === count,
                    { root: spec.root, count: spec.tabs.length },
                    { timeout: 7000 }
                );
                const actualTabs = await page.locator(spec.root + ' [data-tab]').evaluateAll(
                    buttons => buttons.map(button => button.getAttribute('data-tab'))
                );
                assert.deepEqual(actualTabs, spec.tabs,
                    spec.page + ' tab set changed unexpectedly');

                for (const tabId of spec.tabs) {
                    stage = 'activating tab ' + tabId;
                    await page.locator(spec.root + ' [data-tab="' + tabId + '"]').click();
                    await page.waitForFunction(({ root, id }) => {
                        const button = Array.from(document.querySelectorAll(root + ' [data-tab]'))
                            .find(item => item.getAttribute('data-tab') === id);
                        const pane = document.querySelector('[data-tab-content="' + id + '"]') ||
                            document.getElementById('tab-' + id);
                        return button && (button.classList.contains('active') ||
                            button.getAttribute('aria-selected') === 'true') &&
                            pane && pane.classList.contains('active');
                    }, { root: spec.root, id: tabId }, { timeout: 5000 });
                }

                assert.deepEqual(pageErrors, [],
                    spec.page + ' uncaught page errors: ' + pageErrors.join(' | ') +
                    '\nConsole errors: ' + consoleErrors.join(' | ') +
                    '\nFailed local scripts: ' + scriptFailures.join(' | '));
                assert.deepEqual(scriptFailures, [],
                    spec.page + ' local script failures: ' + scriptFailures.join(' | '));
            } catch (error) {
                let domState = null;
                try {
                    domState = await page.evaluate(root => ({
                        tabCount: document.querySelectorAll(root + ' [data-tab]').length,
                        stripHtml: document.querySelector(root) ? document.querySelector(root).outerHTML : null,
                        panelText: document.getElementById('panelContent') ?
                            document.getElementById('panelContent').innerText.slice(0, 300) : null,
                        registeredLocationTabs: window.TabManager &&
                            typeof window.TabManager.listTabs === 'function' ?
                            window.TabManager.listTabs('location') : null
                    }), spec.root);
                } catch (diagnosticError) {
                    domState = { diagnosticError: diagnosticError.message };
                }
                failures.push(spec.page + ' [' + stage + ']: ' +
                    (error && error.message ? error.message : String(error)) +
                    '\nDOM state: ' + JSON.stringify(domState) +
                    '\nPage errors: ' + pageErrors.join(' | ') +
                    '\nConsole errors: ' + consoleErrors.join(' | ') +
                    '\nFailed local scripts: ' + scriptFailures.join(' | '));
            } finally {
                await context.close();
            }
        }
        assert.deepEqual(failures, [], 'Manager smoke failures:\n' + failures.join('\n\n'));
    } finally {
        await browser.close();
        await new Promise(resolve => server.close(resolve));
    }
});

test('priority managers persist and reload canonical world state through the real storage module', async () => {
    const specs = [
        { page: 'HouseholdManager.html', root: '#householdsTabStrip', count: 6 },
        { page: 'CultureManager.html', root: '#panelSubtabs', count: 5 },
        { page: 'ReligionManager.html', root: '#panelSubtabs', count: 5 },
        { page: 'LocationManager.html', root: '#locationTabStrip', count: 5 },
        { page: 'SettlementManager.html', root: '#settlementTabStrip', count: 11 },
        { page: 'EducationManager.html', root: '#educationTabStrip', count: 7 },
        { page: 'RoleManager.html', root: '#panelSubtabs', count: 6 },
        { page: 'DataManager.html', root: '.data-manager-app', count: 6 }
    ];

    const { server, url } = await startFixtureServer();
    const browser = await chromium.launch({ headless: true });
    const failures = [];
    try {
        for (let index = 0; index < specs.length; index++) {
            const spec = specs[index];
            const expectedYear = 2100 + index;
            const context = await browser.newContext();
            const page = await context.newPage();
            const pageErrors = [];
            page.on('pageerror', error => pageErrors.push(error.message));

            try {
                await page.goto(url + spec.page, { waitUntil: 'load' });
                await page.waitForFunction(({ root, count }) =>
                    document.querySelectorAll(root + ' [data-tab]').length === count &&
                    window.masterData && window.masterData.data &&
                    typeof window.markDataDirty === 'function' &&
                    typeof window.saveMasterData === 'function',
                    { root: spec.root, count: spec.count },
                    { timeout: 10000 }
                );

                const saved = await page.evaluate(year => {
                    window.masterData.data.currentYear = year;
                    window.markDataDirty();
                    const ok = window.saveMasterData();
                    return {
                        ok: ok === true,
                        hasStoredPayload: window.WorldStore.getItem() !== null,
                        currentYear: window.masterData.data.currentYear
                    };
                }, expectedYear);

                assert.equal(saved.ok, true, spec.page + ' must save through storage.js');
                assert.equal(saved.hasStoredPayload, true, spec.page + ' must write the canonical storage key');
                assert.equal(saved.currentYear, expectedYear);

                await page.reload({ waitUntil: 'load' });
                await page.waitForFunction(({ root, count, year }) =>
                    document.querySelectorAll(root + ' [data-tab]').length === count &&
                    window.masterData && window.masterData.data &&
                    window.masterData.data.currentYear === year,
                    { root: spec.root, count: spec.count, year: expectedYear },
                    { timeout: 10000 }
                );

                const reloadedYear = await page.evaluate(() => window.masterData.data.currentYear);
                assert.equal(reloadedYear, expectedYear,
                    spec.page + ' must hydrate the saved canonical state after a real page reload');
                assert.deepEqual(pageErrors, [],
                    spec.page + ' threw during save/reload: ' + pageErrors.join(' | '));
            } catch (error) {
                failures.push(spec.page + ': ' + (error && error.message ? error.message : String(error)) +
                    '\\nPage errors: ' + pageErrors.join(' | '));
            } finally {
                await context.close();
            }
        }

        assert.deepEqual(failures, [], 'Manager save/reload failures:\\n' + failures.join('\\n\\n'));
    } finally {
        await browser.close();
        await new Promise(resolve => server.close(resolve));
    }
});


test('Diagnostics completeness audit prefers a known current location over birthplace', async () => {
    const { server, url } = await startFixtureServer();
    const browser = await chromium.launch({ headless: true });
    try {
        const page = await browser.newPage();
        await page.goto(url + 'Diagnostics.html');
        await page.waitForFunction(() =>
            document.getElementById('auditStatus') &&
            document.getElementById('auditStatus').textContent.includes('World integrity')
        );
        const result = await page.evaluate(() => {
            const data = window.masterData.data;
            data.places = [{ id: 'current-place', name: 'Current Town' }];
            data.characters = [
                {
                    id: 'known-current-location',
                    name: 'Current',
                    birthplaceId: 'missing-birthplace',
                    currentLocationId: 'current-place',
                    moves: []
                },
                {
                    id: 'birthplace-fallback',
                    name: 'Born',
                    birthplaceId: 'current-place',
                    currentLocationId: null,
                    moves: []
                },
                {
                    id: 'no-known-location',
                    name: 'Missing',
                    birthplaceId: 'missing-birthplace',
                    currentLocationId: null,
                    moves: []
                },
                {
                    id: 'deceased-no-location',
                    name: 'Deceased',
                    isDeceased: true,
                    birthplaceId: null,
                    currentLocationId: null,
                    moves: []
                }
            ];
            window.dispatchEvent(new Event('masterDataUpdated'));
            const group = document.querySelector('[data-audit-check="no-location"]');
            return {
                count: group.querySelector('.audit-group-count').textContent,
                rows: group.querySelectorAll('.audit-issue-name').length,
                text: group.textContent
            };
        });
        assert.equal(result.count, '1');
        assert.equal(result.rows, 1);
        assert.match(result.text, /Missing/);
        assert.doesNotMatch(result.text, /Current|Born|Deceased/);
        await page.close();
    } finally {
        await browser.close();
        await new Promise(resolve => server.close(resolve));
    }
});


test('household wipe clears deleted membership history but preserves residence provenance', async () => {
    const { server, url } = await startFixtureServer();
    const browser = await chromium.launch({ headless: true });
    try {
        const page = await openDiagnostics(browser, url, {
            currentYear: 42,
            households: [{ id: 'house-1', members: [{ characterId: 'char-1' }] }],
            householdPositions: [],
            householdAssignments: [],
            characters: [{
                id: 'char-1',
                household: 'house-1',
                householdId: 'house-1',
                householdHistory: [{ householdId: 'house-1', joinedYear: 10, leftYear: null }]
            }],
            residences: [{
                id: 'residence-1',
                units: [{
                    unitNumber: 1,
                    householdId: 'house-1',
                    householdName: 'House One',
                    isVacant: false,
                    associationHistory: [{ householdId: 'house-1', startedYear: 10, endedYear: null }]
                }],
                associationHistory: [{ householdId: 'house-1', unitNumber: 1, startedYear: 10, endedYear: null }],
                vacancyHistory: [],
                history: [],
                timeline: []
            }],
            enterprises: [],
            educationalInstitutions: []
        });
        await page.locator('[data-wipe="households"]').click();
        const description = await page.locator('#wipeModalDescription').textContent();
        assert.match(description, /clears character household membership history/i);
        assert.match(description, /Residence association and vacancy history are retained/i);
        await page.locator('#wipeConfirmInput').fill('DELETE HOUSEHOLDS');
        await page.locator('#wipeConfirm').click();
        const result = await page.evaluate(() => ({
            status: document.getElementById('diagnosticsStatus').textContent,
            character: window.masterData.data.characters[0],
            residence: window.masterData.data.residences[0]
        }));
        assert.match(result.status, /wiped and saved successfully/);
        assert.deepEqual(result.character.householdHistory, []);
        assert.equal(result.character.householdId, '');
        assert.equal(result.residence.units[0].householdId, null);
        assert.equal(result.residence.units[0].isVacant, true);
        assert.equal(result.residence.units[0].associationHistory[0].endedYear, 42);
        assert.equal(result.residence.associationHistory[0].endedYear, 42);
        assert.equal(result.residence.vacancyHistory.length, 1);
        await page.close();
    } finally {
        await browser.close();
        await new Promise(resolve => server.close(resolve));
    }
});
