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

test('a disaster destroys property but never a household', async (t) => {
    const context = await browser.newContext();
    t.after(() => context.close());
    await context.route(/fonts\.(googleapis|gstatic)\.com/, route => route.abort());
    const page = await context.newPage();
    const errors = [];
    page.on('pageerror', error => errors.push(error.message));
    await page.goto(base + 'HouseholdManager.html');
    await page.evaluate(() => {
        const data = window.masterData.data;
        data.currentYear = 50;
        data.locationTypes = [{ id: 'type-town', name: 'Town', displayName: 'Town', priority: 2 }];
        data.places = [{ id: 'town', name: 'Harbour', displayName: 'Harbour', typeId: 'type-town', status: 'active' }];
        window.saveMasterData();
    });
    await page.reload();
    await page.evaluate(() => {
        const data = window.masterData.data;
        const H = window.HouseholdCommands;
        const id = H.createHousehold({ name: 'Alpha', locationId: 'town' }).data.householdId;
        window.ResidenceSystem.createResidence('Manor', 'town', 'house', { builtYear: 40 });
        window.ResidenceSystem.assignHouseholdToVacantResidence(
            window.masterData.data.residences[0].id, id, 'Alpha', 45);
        window.EducationCommands.createInstitution({
            name: 'Little School', typeId: 'hut_school', locationId: 'town', foundedYear: 40
        });
        window.IndustryCommands.createEnterprise({
            name: 'Forge', locationId: 'town', foundedYear: 40,
            typeId: Object.values(window.IndustryState.getAllEnterpriseTypes())[0].id
        });
        // These entities did not exist in the disaster year and must not be
        // selected merely because they are present in the current world.
        window.ResidenceSystem.createResidence('Future House', 'town', 'house', { builtYear: 60 });
        window.EducationCommands.createInstitution({
            name: 'Future School', typeId: 'hut_school', locationId: 'town', foundedYear: 60
        });
        window.IndustryCommands.createEnterprise({
            name: 'Future Forge', locationId: 'town', foundedYear: 60,
            typeId: Object.values(window.IndustryState.getAllEnterpriseTypes())[0].id
        });
        window.saveMasterData();
    });
    await page.goto(base + 'EventsManager.html');
    await page.evaluate(() => {
        // Settlement services are loaded by EventsManager, not HouseholdManager.
        // Create the settlement in the page that owns the factory, then add a
        // feature whose build date is after the disaster year.
        const ensured = window.SettlementFactory.ensureSettlement('town');
        if (!ensured || ensured.success !== true) {
            throw new Error('Could not initialise settlement data: ' + (ensured && ensured.code));
        }
        const settlement = window.masterData.data.settlementData &&
            window.masterData.data.settlementData.town;
        if (!settlement) throw new Error('Expected SettlementFactory to initialise settlement data');
        settlement.featureIds = (settlement.featureIds || []).concat(['bridge']);
        settlement.featureHistory = (settlement.featureHistory || []).concat([
            { featureId: 'bridge', action: 'built', year: 60 }
        ]);
        window.SettlementState.rebuildIndexes();
        window.saveMasterData();
    });
    const result = await page.evaluate(() => {
        Math.random = () => 0;
        const occupied = window.masterData.data.residences[0].units.some(u => u.householdId);
        const report = window.DisasterDamage.applyStructuralDamage('town',
            { disasterId: 'fire', disasterType: 'Fire', year: 50, severity: 10 });
        const data = window.masterData.data;
        return {
            occupied,
            homes: report.data ? report.data.residencesDemolished.length : report.residencesDemolished.length,
            report: JSON.stringify(report).slice(0, 600),
            households: data.households.length,
            stillHoused: !!data.households[0].residenceId,
            schools: (report.data || report).schoolsDestroyed.length,
            enterprises: (report.data || report).enterprisesDestroyed.length,
            futureFeatureDemolished: (report.data || report).featuresDestroyed.some(item => item.id === 'bridge'),
            futureHomeDemolished: data.residences[1].isDemolished === true,
            futureSchoolDemolished: data.educationalInstitutions.some(s => s.name === 'Future School' && s.status === 'demolished'),
            futureEnterpriseDemolished: data.enterprises.some(e => e.name === 'Future Forge' && e.status === 'demolished'),
            demolished: data.residences[0].isDemolished === true
        };
    });
    assert.equal(result.occupied, true, 'the seeded home should be lived in');
    assert.equal(result.homes, 1, result.report);
    assert.equal(result.demolished, true);
    assert.equal(result.households, 1);
    assert.equal(result.stillHoused, false);
    assert.equal(result.schools, 1, result.report);
    assert.equal(result.enterprises, 1, result.report);
    assert.equal(result.futureFeatureDemolished, false, 'a settlement feature built after the disaster must be excluded');
    assert.equal(result.futureHomeDemolished, false, 'a residence built after the disaster must be excluded');
    assert.equal(result.futureSchoolDemolished, false, 'a school founded after the disaster must be excluded');
    assert.equal(result.futureEnterpriseDemolished, false, 'an enterprise founded after the disaster must be excluded');

    // What the player sees after saving and reopening the page.
    await page.evaluate(() => window.DisasterCommands.persist());
    await page.reload();
    const saved = await page.evaluate(() => {
        const data = window.masterData.data;
        return [data.households.length, data.households[0].residenceId || null,
            data.residences[0].isDemolished === true];
    });
    assert.deepEqual(saved, [1, null, true]);
    assert.deepEqual(errors, []);
});

test('backdated disaster previews exclude people with later employment or relationships', async (t) => {
    const context = await browser.newContext();
    t.after(() => context.close());
    await context.route(/fonts\\.(googleapis|gstatic)\\.com/, route => route.abort());
    const page = await context.newPage();
    await page.goto(base + 'EventsManager.html');
    await page.evaluate(() => {
        const data = window.masterData.data;
        data.currentYear = 80;
        data.locationTypes = [{ id: 'type-town', name: 'Town', displayName: 'Town', priority: 1 }];
        data.places = [{ id: 'town', name: 'Harbour', displayName: 'Harbour', typeId: 'type-town', status: 'active' }];
        data.characters = [
            { id: 'job-survivor', name: 'Job Survivor', birthYear: 0, birthplaceId: 'town', moves: [],
                isDeceased: false, employmentHistory: [{ id: 'job-1', startDate: '0060-01-01', endDate: null }] },
            { id: 'relationship-survivor', name: 'Relationship Survivor', birthYear: 0, birthplaceId: 'town', moves: [], isDeceased: false },
            { id: 'relationship-partner', name: 'Relationship Partner', birthYear: 0, birthplaceId: 'town', moves: [], isDeceased: false }
        ];
        window.saveMasterData();
    });
    await page.reload();
    const result = await page.evaluate(() => {
        const relationship = window.RelationshipCommands.create({
            type: 'committed',
            status: 'ongoing',
            participantA: 'relationship-survivor',
            participantB: 'relationship-partner',
            startYear: 60
        });
        if (!relationship.success) throw new Error(relationship.reason || 'Could not seed later relationship');
        const preview = window.DisasterCommands.previewDisaster('town', 'fire', 50);
        if (!preview.success) throw new Error(preview.reason || 'Could not preview disaster');
        return { laterHistoryExcluded: preview.data.laterHistoryExcluded, residentCount: preview.data.residentCount };
    });
    assert.equal(result.residentCount, 3);
    assert.equal(result.laterHistoryExcluded, 3,
        'a later job and a later relationship must prove survival in the disaster year');
});
