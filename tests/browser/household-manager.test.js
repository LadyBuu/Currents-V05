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

// The Household page seeded with one town and three adults.
async function householdPage(t) {
    const context = await browser.newContext();
    t.after(() => context.close());
    await context.route(/fonts\.(googleapis|gstatic)\.com/, route => route.abort());
    const page = await context.newPage();
    const errors = [];
    page.on('pageerror', error => errors.push(error.message));
    await page.goto(base + 'CharacterManager.html');
    await page.evaluate(() => {
        const data = window.masterData.data;
        data.currentYear = 50;
        data.locationTypes = [{ id: 'type-town', name: 'Town', displayName: 'Town', priority: 1 }];
        data.places = [{ id: 'town', name: 'Harbour', displayName: 'Harbour', typeId: 'type-town', status: 'active' }];
        for (const [name, gender] of [['vic', 'female'], ['max', 'male'], ['sam', 'male']]) {
            window.CharacterCreationCommands.createCharacter(
                { name, surname: 'Test', gender, birthYear: 20, birthplaceId: 'town' });
        }
        window.saveMasterData();
    });
    await page.goto(base + 'HouseholdManager.html');
    return { page, errors };
}

test('a household can be created in a place from the Household page', async (t) => {
    const { page, errors } = await householdPage(t);
    const result = await page.evaluate(() =>
        window.HouseholdCommands.createHousehold({ name: 'Alpha', locationId: 'town' }));
    assert.equal(result.success, true, result.reason);
    assert.deepEqual(errors, []);
});

test('wealth, debt, resources and the yearly economy can all be changed', async (t) => {
    const { page, errors } = await householdPage(t);
    const result = await page.evaluate(() => {
        const id = window.HouseholdCommands.createHousehold({ name: 'Alpha', locationId: 'town' }).data.householdId;
        const E = window.HouseholdEconomy;
        const outcomes = [
            E.updateHouseholdWealth(id, 100, 'gift'),
            E.modifyHouseholdDebt(id, 25),
            E.updateHouseholdResources(id, 'food', 5),
            E.processAnnualEconomy(id)
        ].map(r => r.success || r.reason);
        const saved = window.masterData.data.households.find(h => h.id === id);
        return { outcomes, debt: saved.debt, food: saved.resources.food };
    });
    assert.deepEqual(result.outcomes, [true, true, true, true]);
    assert.equal(result.debt, 25);
    assert.deepEqual(errors, []);
});

test('Add School from Holdings creates a school owned by the household', async (t) => {
    const { page, errors } = await householdPage(t);
    await page.evaluate(() => {
        window.HouseholdCommands.createHousehold({ name: 'Alpha', locationId: 'town' });
        window.saveMasterData();
    });
    await page.reload();
    await page.getByText('Alpha').first().click();
    await page.click('.manager-subtab[data-tab="holdings"]');
    await page.getByRole('button', { name: 'Add School', exact: true }).click();
    await page.fill('#createInstName', 'Harbour School');
    await page.locator('[role="dialog"] button', { hasText: 'Create' }).click();
    await page.getByText('Harbour School').first().waitFor({ timeout: 5000 });
    const school = await page.evaluate(() => {
        const s = window.masterData.data.educationalInstitutions[0];
        return { ownerType: s.ownerType, owned: s.ownerId === window.masterData.data.households[0].id };
    });
    assert.deepEqual(school, { ownerType: 'household', owned: true });
    assert.deepEqual(errors, []);
});

test('a household shows the home it lives in and the school it owns', async (t) => {
    const { page, errors } = await householdPage(t);
    await page.evaluate(() => {
        const H = window.HouseholdCommands;
        const id = H.createHousehold({ name: 'Alpha', locationId: 'town' }).data.householdId;
        const home = window.ResidenceSystem.createResidence('Manor', 'town', 'house', { builtYear: 40 });
        if (!home || home.success !== true || !home.data || !home.data.residenceId) {
            throw new Error(home && home.reason || 'Could not create residence');
        }
        const residenceId = home.data.residenceId;
        const residence = (window.masterData.data.residences || []).find(item => item && item.id === residenceId);
        const unit = residence && residence.units && residence.units[0];
        if (!unit) throw new Error('Created residence has no assignable unit');
        const assigned = window.ResidenceSystem.assignHouseholdToUnit(
            residenceId, unit.unitNumber, id, 'Alpha', 50);
        if (!assigned || assigned.success !== true) {
            throw new Error(assigned && assigned.reason || 'Could not assign household to residence');
        }
        window.EducationCommands.createInstitution({
            name: 'Little School', typeId: 'hut_school', locationId: 'town',
            ownershipType: 'private', ownerType: 'household', ownerId: id, foundedYear: 50
        });
        window.saveMasterData();
        return home;
    });
    await page.reload();
    await page.getByText('Alpha').first().click();
    const pane = tab => page.locator(`[data-tab-content="${tab}"]`);
    await pane('details').getByText('Manor', { exact: true }).waitFor({ timeout: 5000 });
    await page.click('.manager-subtab[data-tab="holdings"]');
    await pane('holdings').getByText('Little School').waitFor({ timeout: 5000 });
    assert.deepEqual(errors, []);
});

test('the buttons inside Manage Wealth and Manage Resources do something', async (t) => {
    const { page, errors } = await householdPage(t);
    await page.evaluate(() => {
        window.HouseholdCommands.createHousehold({ name: 'Alpha', locationId: 'town' });
        window.saveMasterData();
    });
    await page.reload();
    await page.getByText('Alpha').first().click();
    await page.click('.manager-subtab[data-tab="economy"]');
    const dialog = page.locator('[role="dialog"]').last();
    await page.getByRole('button', { name: 'Manage Wealth' }).click();
    await dialog.locator('[data-field="wealthDelta"]').fill('75');
    await dialog.locator('[data-action="wealth-add"]').click();
    await page.getByRole('button', { name: 'Manage Resources' }).click();
    await dialog.locator('[data-action="resource-add"][data-type="food"]').click();
    const saved = await page.evaluate(() => {
        const h = window.masterData.data.households[0];
        return { wealth: h.wealth, food: h.resources.food };
    });
    assert.deepEqual(saved, { wealth: 75, food: 1 });
    assert.deepEqual(errors, []);
});

test('the department head picker only offers household members', async (t) => {
    const { page, errors } = await householdPage(t);
    await page.evaluate(() => {
        const H = window.HouseholdCommands;
        const id = H.createHousehold({ name: 'Alpha', locationId: 'town' }).data.householdId;
        const vic = window.masterData.data.characters.find(c => c.name === 'vic').id;
        H.addMember(id, vic, 'family');
        window.saveMasterData();
    });
    await page.reload();
    await page.getByText('Alpha').first().click();
    await page.click('.manager-subtab[data-tab="positions"]');
    await page.getByRole('button', { name: 'Create Department' }).click();
    const dialog = page.locator('[role="dialog"]').last();
    await dialog.getByRole('button', { name: 'Select', exact: true }).click();
    await dialog.getByText('vic Test').waitFor({ timeout: 5000 });
    assert.equal(await dialog.getByText('max Test').count(), 0);
    assert.deepEqual(errors, []);
});

test('household money catches up once for each year that passes', async (t) => {
    const { page, errors } = await householdPage(t);
    await page.evaluate(() => {
        window.HouseholdCommands.createHousehold({ name: 'Alpha', locationId: 'town' });
        window.saveMasterData();
    });
    await page.reload();
    const years = () => page.evaluate(() =>
        (window.masterData.data.households[0].economy.transactions || [])
            .filter(tx => tx.type === 'annual_economy').map(tx => tx.year));
    const setYear = async year => {
        await page.fill('#yearInput', String(year));
        await page.click('#setYearBtn');
    };
    assert.deepEqual(await years(), []);
    await setYear(53);
    assert.deepEqual(await years(), [51, 52, 53]);
    await setYear(50);
    await setYear(53);
    assert.deepEqual(await years(), [51, 52, 53], 'no year is charged twice');
    // Year changed on another page: caught up when this page opens.
    await page.evaluate(() => { window.masterData.data.currentYear = 54; window.saveMasterData(); });
    await page.reload();
    assert.deepEqual(await years(), [51, 52, 53, 54]);
    assert.deepEqual(errors, []);
});


test('backdated residence ownership and valuation preserve later current facts', async (t) => {
    const { page, errors } = await householdPage(t);
    const result = await page.evaluate(() => {
        const H = window.HouseholdCommands;
        const RS = window.ResidenceSystem;
        const first = H.createHousehold({ name: 'First household', locationId: 'town' }).data.householdId;
        const second = H.createHousehold({ name: 'Second household', locationId: 'town' }).data.householdId;
        const created = RS.createResidence('Dated home', 'town', 'house', {
            builtYear: 40, estimatedValue: 100
        });
        if (!created || !created.success) throw new Error(created && created.reason || 'Residence creation failed');
        const id = created.data.residenceId;
        if (!RS.setResidenceOwner(id, 'household', first, { ownerSince: 50 }).success) {
            throw new Error('Initial residence ownership failed');
        }
        if (!RS.updateResidence(id, { estimatedValue: 200, year: 60 }).success) {
            throw new Error('Dated residence valuation failed');
        }
        if (!RS.setResidenceOwner(id, 'household', second, { ownerSince: 60 }).success) {
            throw new Error('Middle residence ownership failed');
        }
        if (!RS.setResidenceOwner(id, 'household', first, { ownerSince: 70 }).success) {
            throw new Error('Latest residence ownership failed');
        }
        if (!RS.updateResidence(id, { estimatedValue: 150, year: 55 }).success) {
            throw new Error('Backdated residence valuation failed');
        }
        if (!RS.setResidenceOwner(id, 'household', second, { ownerSince: 55 }).success) {
            throw new Error('Backdated residence ownership failed');
        }
        const at55 = RS.getResidenceAtYear(id, 55);
        const at65 = RS.getResidenceAtYear(id, 65);
        const at75 = RS.getResidenceAtYear(id, 75);
        const current = RS.getResidence(id);
        return {
            value55: at55.estimatedValue,
            value65: at65.estimatedValue,
            owner65: at65.ownerId,
            owner75: at75.ownerId,
            currentOwner: current.ownerId,
            currentValue: current.estimatedValue,
            first: first,
            second: second
        };
    });
    assert.equal(result.value55, 150);
    assert.equal(result.value65, 200);
    assert.equal(result.owner65, result.second);
    assert.equal(result.owner75, result.first);
    assert.equal(result.currentOwner, result.first);
    assert.equal(result.currentValue, 200);
    assert.deepEqual(errors, []);
});
