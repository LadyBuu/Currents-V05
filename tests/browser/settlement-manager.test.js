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

test('Settlement Manager burger opens and closes its mobile sidebar', async (t) => {
    const context = await browser.newContext({ viewport: { width: 390, height: 844 } });
    t.after(() => context.close());
    await context.route(/fonts\.(googleapis|gstatic)\.com/, route => route.abort());
    const page = await context.newPage();
    const errors = [];
    page.on('pageerror', error => errors.push(error.message));

    await page.goto(base + 'SettlementManager.html');
    const toggle = page.locator('#menuToggle');
    const sidebar = page.locator('#locationsSidebar');
    const overlay = page.locator('#sidebarOverlay');

    assert.equal(await toggle.isVisible(), true);
    assert.equal(await toggle.getAttribute('aria-expanded'), 'false');

    await toggle.click();
    assert.equal(await sidebar.evaluate(el => el.classList.contains('visible')), true);
    assert.equal(await overlay.evaluate(el => el.classList.contains('active')), true);
    assert.equal(await toggle.getAttribute('aria-expanded'), 'true');
    assert.equal(await sidebar.getAttribute('aria-hidden'), 'false');

    // Click the exposed backdrop area, beyond the sidebar's 280px width.
    await overlay.click({ position: { x: 350, y: 400 } });
    assert.equal(await sidebar.evaluate(el => el.classList.contains('visible')), false);
    assert.equal(await toggle.getAttribute('aria-expanded'), 'false');

    await toggle.click();
    await page.keyboard.press('Escape');
    assert.equal(await sidebar.evaluate(el => el.classList.contains('visible')), false);
    assert.equal(await overlay.getAttribute('aria-hidden'), 'true');
    assert.equal(await toggle.getAttribute('aria-expanded'), 'false');

    const seeded = await page.evaluate(() => {
        const data = window.masterData.data;
        data.locationTypes = [
            { id: 'type-country', displayName: 'Country', priority: 1 },
            { id: 'type-region', displayName: 'Region', priority: 2 },
            { id: 'type-district', displayName: 'District', priority: 3 },
            { id: 'type-town', displayName: 'Town', priority: 4 },
            { id: 'type-locality', displayName: 'Locality', priority: 5 }
        ];
        data.places = [
            { id: 'country-a', displayName: 'Aster', typeId: 'type-country', parentId: null },
            { id: 'region-a', displayName: 'North Reach', typeId: 'type-region', parentId: 'country-a' },
            { id: 'district-a', displayName: 'Grey County', typeId: 'type-district', parentId: 'region-a' },
            { id: 'town-a', displayName: 'Springfield', typeId: 'type-town', parentId: 'district-a' },
            { id: 'locality-a', displayName: 'Mill Compound', typeId: 'type-locality', parentId: 'town-a' },
            { id: 'region-only', displayName: 'Far Reach', typeId: 'type-region', parentId: 'country-a' },
            { id: 'region-b', displayName: 'South Reach', typeId: 'type-region', parentId: 'country-a' },
            { id: 'district-only', displayName: 'Low County', typeId: 'type-district', parentId: 'region-b' },
            { id: 'town-only', displayName: 'Old Town', typeId: 'type-town', parentId: 'country-a' }
        ];
        window.LocationState.hydrateFromMasterData();
        const results = ['region-only', 'district-only', 'town-only'].map(id =>
            window.SettlementFactory.createSettlement(id)
        );
        const blocked = ['region-a', 'district-a', 'town-a'].map(id =>
            window.SettlementFactory.createSettlement(id)
        );
        const country = window.SettlementFactory.createSettlement('country-a');
        if (results.some(result => !result.success)) {
            throw new Error('Leaf locations at priorities 2-4 should be eligible: ' +
                results.map(result => result.code || 'unknown').join(', '));
        }
        if (blocked.some(result => result.success || result.code !== 'LOCATION_HAS_MORE_SPECIFIC_DESCENDANT')) {
            throw new Error('An ancestor with a more specific descendant must be rejected.');
        }
        if (country.success || country.code !== 'LOCATION_TYPE_NOT_SETTLEMENT_ELIGIBLE') {
            throw new Error('Country-level locations must remain ineligible for settlements.');
        }
        return results.every(result => result.success)
            && blocked.every(result => !result.success) && !country.success;
    });
    assert.equal(seeded, true);
    await page.evaluate(() => window.SettlementManagerBootstrap.refresh());
    assert.equal(await page.locator('#settlementList .location-tree-item[data-node-id="region-only"]').count(), 1);
    assert.equal(await page.locator('#settlementList .location-tree-item[data-node-id="district-only"]').count(), 1);
    assert.equal(await page.locator('#settlementList .location-tree-item[data-node-id="town-only"]').count(), 1);
    // The shared Location tree keeps ancestor and non-settlement locations visible
    // for navigation, but only eligible leaf locations receive settlement records.
    for (const id of ['region-a', 'district-a', 'town-a']) {
        assert.equal(await page.locator('#settlementList .location-tree-item[data-node-id="' + id + '"]').count(), 1);
    }
    const settlementEligibility = await page.evaluate(() =>
        ['region-a', 'district-a', 'town-a'].map(id => window.SettlementQueries.hasSettlement(id))
    );
    assert.deepEqual(settlementEligibility, [false, false, false]);

    // Settlements are generated automatically for the most-specific eligible
    // locations. There is intentionally no manual Add Settlement workflow.
    await page.evaluate(() => window.SettlementFactory.ensureAllSettlements());
    assert.equal(await page.evaluate(() => window.SettlementQueries.hasSettlement('locality-a')), true);
    await page.evaluate(() => window.SettlementManagerBootstrap.refresh());
    await toggle.click();
    assert.equal(await sidebar.evaluate(el => el.classList.contains('visible')), true);
    await page.locator('#settlementList').evaluate(el => { el.scrollTop = 0; });
    for (const id of ['country-a', 'region-a', 'district-a', 'town-a']) {
        const treeToggle = page.locator('#settlementList [data-toggle-id="' + id + '"]');
        await treeToggle.evaluate(button => button.click());
        assert.equal(await treeToggle.getAttribute('aria-label'), 'Collapse', id + ' should expand');
    }

    const settlementButton = page.locator('#settlementList .location-tree-item[data-node-id="locality-a"]');
    await settlementButton.waitFor({ timeout: 5000 });
    const hierarchy = await page.evaluate(() => {
        const ids = ['country-a', 'region-a', 'district-a', 'town-a', 'locality-a'];
        return ids.map(id => {
            const node = document.querySelector('#settlementList .location-tree-node[data-node-id="' + id + '"]');
            if (!node) return { id, parent: null, name: null };
            const parent = node.parentElement && node.parentElement.closest('.location-tree-node');
            const item = node.querySelector(':scope > .location-tree-item');
            return { id, parent: parent ? parent.dataset.nodeId : null, name: item ? item.textContent.trim() : null };
        });
    });
    assert.deepEqual(hierarchy.map(item => item.id), ['country-a', 'region-a', 'district-a', 'town-a', 'locality-a']);
    assert.deepEqual(hierarchy.map(item => item.parent), [null, 'country-a', 'region-a', 'district-a', 'town-a']);
    assert.deepEqual(hierarchy.map(item => item.name), ['Aster Country 0', 'North Reach Region 0', 'Grey County District 0', 'Springfield Town 0', 'Mill Compound Locality 0']);

    await settlementButton.click();
    assert.equal(await sidebar.evaluate(el => el.classList.contains('visible')), false);
    assert.equal(await toggle.getAttribute('aria-expanded'), 'false');

    const selectors = await page.evaluate(() => ({
        characterSelector: typeof window.openCharacterSelector,
        locationDropdown: typeof window.buildLocationDropdown
    }));
    assert.deepEqual(selectors, {
        characterSelector: 'function',
        locationDropdown: 'function'
    });
    assert.deepEqual(errors, []);
});


test('Settlement budget allocations can be edited and persist without changing actual spending', async (t) => {
    const context = await browser.newContext({ viewport: { width: 900, height: 900 } });
    t.after(() => context.close());
    await context.route(/fonts\.(googleapis|gstatic)\.com/, route => route.abort());
    const page = await context.newPage();
    const errors = [];
    page.on('pageerror', error => errors.push(error.message));

    await page.goto(base + 'SettlementManager.html');
    await page.evaluate(() => {
        const data = window.masterData.data;
        data.locationTypes = [
            { id: 'type-town', displayName: 'Town', priority: 4 }
        ];
        data.places = [
            { id: 'town-budget-test', displayName: 'Budget Test Town', typeId: 'type-town', parentId: null }
        ];
        window.LocationState.hydrateFromMasterData();
        const created = window.SettlementFactory.createSettlement('town-budget-test');
        if (!created.success) throw new Error('Could not create settlement fixture: ' + created.code);
        const seeded = window.SettlementFiscalCommands.setBudgetAllocation('town-budget-test', {
            educationBudget: 10,
            governmentSalaryBudget: 20,
            infrastructureBudget: 30,
            militaryBudget: 40
        });
        if (!seeded.success) throw new Error('Could not seed allocation fixture: ' + seeded.code);
        const settlement = window.SettlementQueries.getSettlementData('town-budget-test');
        settlement.educationSpending = 7;
        settlement.infrastructureSpending = 8;
        settlement.militarySpending = 9;
        // Seed actual spending through the canonical record only in this test fixture.
        window.masterData.data.settlementData['town-budget-test'].educationSpending = 7;
        window.masterData.data.settlementData['town-budget-test'].infrastructureSpending = 8;
        window.masterData.data.settlementData['town-budget-test'].militarySpending = 9;
        if (window.saveMasterData() !== true) throw new Error('Could not persist settlement fixture.');
        window.SettlementUIState.setSelectedLocationId('town-budget-test');
        window.SettlementUIState.setActiveTabId('economy');
        window.SettlementManagerBootstrap.refresh();
    });

    const editAllocations = page.getByRole('button', { name: 'Edit allocations', exact: true });
    await editAllocations.waitFor();
    await editAllocations.click();
    const modal = page.locator('.modal-container');
    await modal.locator('input[name="educationBudget"]').fill('125.5');
    await modal.locator('.modal-footer .confirm-btn').click();

    const saved = await page.evaluate(() => ({
        allocation: window.SettlementQueries.getBudgetAllocation('town-budget-test'),
        spending: window.SettlementQueries.getSettlementData('town-budget-test')
    }));
    assert.equal(saved.allocation.educationBudget, 125.5);
    assert.equal(saved.allocation.governmentSalaryBudget, 20);
    assert.equal(saved.allocation.infrastructureBudget, 30);
    assert.equal(saved.allocation.militaryBudget, 40);
    assert.equal(saved.spending.educationSpending, 7);
    assert.equal(saved.spending.infrastructureSpending, 8);
    assert.equal(saved.spending.militarySpending, 9);
    assert.deepEqual(errors, []);

    await page.reload();
    const persisted = await page.evaluate(() => ({
        allocation: window.SettlementQueries.getBudgetAllocation('town-budget-test'),
        selected: window.SettlementUIState.getSelectedLocationId(),
        currentYear: window.getCurrentYear()
    }));
    assert.equal(persisted.selected, 'town-budget-test');
    assert.equal(persisted.allocation.educationBudget, 125.5);
    assert.equal(persisted.allocation.budgetAllocationYear, persisted.currentYear);
    await context.close();
});

test('The world era renames settlement features and persists', async (t) => {
    const context = await browser.newContext({ viewport: { width: 390, height: 900 } });
    t.after(() => context.close());
    await context.route(/fonts\.(googleapis|gstatic)\.com/, route => route.abort());
    const page = await context.newPage();
    const errors = [];
    page.on('pageerror', error => errors.push(error.message));

    await page.goto(base + 'SettlementManager.html');
    await page.evaluate(() => {
        const data = window.masterData.data;
        data.locationTypes = [{ id: 'type-town', displayName: 'Town', priority: 4 }];
        data.places = [{ id: 'town-era', displayName: 'Era Town', typeId: 'type-town', parentId: null }];
        window.LocationState.hydrateFromMasterData();
        window.SettlementFactory.createSettlement('town-era');
        if (window.saveMasterData() !== true) throw new Error('Could not persist settlement fixture.');
        window.SettlementUIState.setSelectedLocationId('town-era');
        window.SettlementUIState.setActiveTabId('features');
        window.SettlementManagerBootstrap.refresh();
    });

    const build = id => page.locator('[data-action="build"][data-feature-id="' + id + '"]');
    await page.selectOption('[data-role="world-era"]', 'modern');
    await build('paved_roads').getByText('Asphalt Roads').waitFor();
    assert.equal(await build('moat').count(), 0);
    if (process.env.SHOT) await page.screenshot({ path: process.env.SHOT, fullPage: true });

    await page.reload();
    assert.equal(await page.evaluate(() => window.SettlementFeatureQueries.getWorldEra()), 'modern');
    assert.deepEqual(errors, []);
});

test('A settlement facility can be staffed, paid from the treasury and unstaffed', async (t) => {
    const context = await browser.newContext({ viewport: { width: 390, height: 900 } });
    t.after(() => context.close());
    await context.route(/fonts\.(googleapis|gstatic)\.com/, route => route.abort());
    const page = await context.newPage();
    const errors = [];
    page.on('pageerror', error => errors.push(error.message));

    await page.goto(base + 'SettlementManager.html');
    await page.evaluate(() => {
        const data = window.masterData.data;
        data.locationTypes = [{ id: 'type-town', displayName: 'Town', priority: 4 }];
        data.places = [{ id: 'town-staff', displayName: 'Staff Town', typeId: 'type-town', parentId: null }];
        data.characters = [{ id: 'doc', name: 'Dana', surname: 'Doctor', gender: 'female', birthYear: window.getCurrentYear() - 30 }];
        window.LocationState.hydrateFromMasterData();
        window.CharacterState.hydrateFromMasterData && window.CharacterState.hydrateFromMasterData();
        window.SettlementFactory.createSettlement('town-staff');
        window.SettlementFeatureCommands.buildFeature('town-staff', 'infirmary');
        if (window.saveMasterData() !== true) throw new Error('Could not persist settlement fixture.');
    });
    await page.reload();
    await page.evaluate(() => {
        window.SettlementUIState.setSelectedLocationId('town-staff');
        window.SettlementUIState.setActiveTabId('features');
        window.SettlementManagerBootstrap.refresh();
    });

    await page.click('[data-action="add-staff"][data-feature-id="infirmary"]');
    await page.getByText('Dana Doctor').first().click();
    if (await page.locator('#stStaffTitle').count() === 0) {
        await page.getByRole('button', { name: 'Confirm', exact: true }).click();
    }
    await page.fill('#stStaffWage', '40');
    await page.getByRole('button', { name: 'Add', exact: true }).click();
    await page.locator('.st-staff li').getByText('Dana Doctor').waitFor();
    if (process.env.SHOT) {
        await page.locator('.st-staff').scrollIntoViewIfNeeded();
        await page.screenshot({ path: process.env.SHOT });
    }

    await page.reload();
    const money = await page.evaluate(() => ({
        wages: window.SettlementEconomyQueries.getBudgetSummary('town-staff').expenses.facilityWages,
        employed: window.SettlementEmploymentQueries.getEmployment('town-staff')
    }));
    assert.equal(money.wages, 40);
    if (money.employed) assert.equal(money.employed.publicEmployed, 1);

    await page.evaluate(() => {
        window.SettlementUIState.setSelectedLocationId('town-staff');
        window.SettlementUIState.setActiveTabId('features');
        window.SettlementManagerBootstrap.refresh();
    });
    await page.click('[data-action="end-staff"]');
    await page.locator('.st-staff li').waitFor({ state: 'detached' });

    // Removing the facility also ends its appointments.
    const left = await page.evaluate(() => {
        window.SettlementFeatureCommands.assignStaff('town-staff', 'infirmary',
            { characterId: 'doc', title: 'Nurse', annualWage: 10 });
        window.SettlementFeatureCommands.removeFeature('town-staff', 'infirmary');
        return window.SettlementQueries.getSettlementData('town-staff').facilityStaff.length;
    });
    assert.equal(left, 0);
    assert.deepEqual(errors, []);
});
