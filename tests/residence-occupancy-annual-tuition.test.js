'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const read = file => fs.readFileSync(path.join(__dirname, '..', file), 'utf8');

test('residence occupancy is stored independently from household membership', () => {
    const source = read('js/households/residence-system.js');
    for (const api of ['addOccupancy', 'endOccupancy', 'getOccupantsAtResidence',
        'createRentalAgreement', 'endRentalAgreement', 'getAnnualRentTotals']) {
        assert.match(source, new RegExp(api + ': ' + api));
    }
    assert.match(source, /residenceOccupancies/);
    assert.match(source, /residenceOccupancyMigrationVersion/);
    assert.match(source, /occupantType:input\.occupantType/);
    assert.match(source, /legacy_unit_migration/);
    assert.match(source, /occupantId: u\.householdId/);
});

test('legacy occupancy migration uses the recorded effective vacancy year', () => {
    const source = read('js/households/residence-system.js');
    const start = source.indexOf('function _migrateLegacyOccupancy()');
    const end = source.indexOf('function addOccupancy(', start);
    assert.ok(start >= 0 && end > start);
    const migration = source.slice(start, end);
    assert.match(migration, /associationHistory = Array\.isArray\(u\.associationHistory\)/);
    assert.match(migration, /association\.householdId !== active\.occupantId/);
    assert.match(migration, /associationEnd >= active\.startYear/);
    assert.match(migration, /historicalEndYear !== null[\s\S]*?historicalEndYear : _getCurrentYear\(\)/);
    assert.match(migration, /u\.vacantYear >= active\.startYear/);
});

test('ownerless rental agreements are valid and preserve tenant rent expenses', () => {
    const source = read('js/households/residence-system.js');
    const start = source.indexOf('function createRentalAgreement(');
    const end = source.indexOf('function endRentalAgreement(', start);
    assert.ok(start >= 0 && end > start);
    const implementation = source.slice(start, end);
    assert.match(implementation, /landlordType:input\.landlordType\|\|null/);
    assert.match(implementation, /landlordId:input\.landlordId\|\|null/);
    assert.doesNotMatch(implementation, /landlord.*required/i);
    assert.match(source, /if\(a\.landlordId&&_financialHousehold/);
    assert.match(source, /if\(_financialHousehold\(t\.type,t\.id,y\)===householdId\) expenses/);
    assert.doesNotMatch(source, /Residence must have an owner before it can be rented/);
});

test('rent is calculated against the simulated year and tenant/landlord households', () => {
    const residence = read('js/households/residence-system.js');
    const economy = read('js/households/household-economy.js');
    assert.match(residence, /function getAnnualRentTotals\(householdId,year\)/);
    assert.match(economy, /getAnnualRentTotals\(householdId, year\)/);
    assert.match(economy, /calculateRentExpenses\(householdId, year\)/);
});

test('annual tuition charges continuing students before graduation and is idempotent', () => {
    const commands = read('js/education/education-commands.js');
    const annual = read('js/education/education-annual.js');
    const economy = read('js/households/household-economy.js');
    assert.match(commands, /function chargeAnnualTuition\(institutionId, studentId, year, options\)/);
    assert.match(commands, /priorPayments\.filter/);
    assert.match(commands, /tuition-household/);
    assert.match(commands, /tuition-institution/);
    assert.match(commands, /skipPersist: true/);
    assert.match(commands, /chargeAnnualTuition: chargeAnnualTuition/);
    assert.match(annual, /Continuing tuition is charged after withdrawals but before graduation/);
    assert.match(annual, /_commands\(\)\.chargeAnnualTuition/);
    assert.match(commands, /alreadyPaid: true/);
    assert.doesNotMatch(economy, /Annual household economy has already been processed/);
    assert.match(economy, /_replaceAnnualWealthEvent\(economy, year, netChange/);
    assert.match(economy, /Recurring-payment occurrence keys protect actual transfers/);
});

test('tuition history is treated as an audit ledger rather than a second expense', () => {
    const economy = read('js/households/household-economy.js');
    assert.match(economy, /Tuition is debited immediately by trackTuitionExpense/);
    assert.doesNotMatch(economy, /expenses \+= economy\.tuitionExpensesHistory\[k\]\.amount/);
});


test('Household and Settlement Managers expose occupancy and multi-tenant rental controls', () => {
    const householdHtml = read('HouseholdManager.html');
    const settlementHtml = read('SettlementManager.html');
    const residenceModal = read('js/households/modals-residence.js');
    const occupancyModal = read('js/households/modals-residence-occupancy.js');
    const overview = read('js/tabs/household-overview-tab.js');
    assert.match(householdHtml, /modals-residence-occupancy\.js/);
    assert.match(settlementHtml, /modals-residence-occupancy\.js/);
    assert.match(residenceModal, /data-action="manage-occupancy"/);
    assert.match(residenceModal, /openManageResidenceOccupancyModal/);
    assert.match(occupancyModal, /openCharacterSelector/);
    assert.match(occupancyModal, /openHouseholdSelector/);
    assert.match(occupancyModal, /Create Rental Agreement/);
    assert.match(occupancyModal, /tenantParties|tenants/);
    assert.match(occupancyModal, /Landlord \(optional\)/);
    assert.match(overview, /Physical residences in selected year/);
    assert.match(overview, /getOccupancyHistory/);
    assert.match(overview, /manage-occupancy/);
});

test('legacy renter modal no longer requires a residence owner', () => {
    const rentalModal = read('js/households/modals-residence-rental.js');
    assert.doesNotMatch(rentalModal, /Residence must have an owner before it can be rented/);
});

test('historical residence projections resolve build, demolition, ownership, rental and occupancy years', () => {
    const source = read('js/households/residence-system.js');
    assert.match(source, /function getResidenceAtYear\(residenceId, referenceYear\)/);
    assert.match(source, /record\.builtYear > referenceYear/);
    assert.match(source, /record\.demolishedYear <= referenceYear/);
    assert.match(source, /entry\.year > referenceYear/);
    assert.match(source, /entry\.endYear < referenceYear/);
    assert.match(source, /getOccupantsAtResidence\(residenceId, referenceYear\)/);
    assert.match(source, /getResidenceAtYear: getResidenceAtYear/);
    assert.match(source, /getAllResidencesAtYear: getAllResidencesAtYear/);
    assert.match(source, /historicalOwnerUnknown/);
    assert.match(source, /historicalRentalUnknown/);
    assert.match(source, /historicalDemolitionUnknown/);
});


test('historical rent totals resolve dated tenants, landlords and rent adjustments', () => {
    const source = read('js/households/residence-system.js');
    assert.match(source, /function _financialHousehold\(type,id,year\)/);
    assert.match(source, /getCharacterHouseholdAtYear\(id, year\)/);
    assert.match(source, /getResidenceAtYear\(r\.id, y\)/);
    assert.match(source, /historicalRentalUnknown/);
    assert.match(source, /entry\.action !== 'rent_adjusted'/);
    assert.match(source, /entry\.newRentAmount/);
    assert.match(source, /_financialHousehold\(t\.type,t\.id,y\)/);
});


test('legacy rent adjustments seed a dated rental baseline before changing rent', () => {
    const source = read('js/households/residence-system.js');
    const start = source.indexOf('function updateResidenceRent(');
    const end = source.indexOf('function recordRentPayment(', start);
    const implementation = source.slice(start, end);
    assert.match(implementation, /legacy_rent_baseline/);
    assert.match(implementation, /rentAmount: oldRent/);
    assert.match(implementation, /startYear: typeof r\.rentStartYear === 'number' \? r\.rentStartYear : y/);
    assert.match(implementation, /action: 'rent_adjusted'/);
});


test('residence valuations are dated and historical reads do not reuse later values', () => {
    const source = read('js/households/residence-system.js');
    assert.match(source, /valueHistory: \[\{ year: year, value: initialValue/);
    assert.match(source, /function getResidenceAtYear\(residenceId, referenceYear\)/);
    assert.match(source, /var valueHistory = Array\.isArray\(record\.valueHistory\)/);
    assert.match(source, /result\.historicalValueUnknown = true/);
    assert.match(source, /Valuation year cannot precede the residence build year/);
});

test('backdated residence ownership changes preserve the latest current owner', () => {
    const source = read('js/households/residence-system.js');
    const start = source.indexOf('function setResidenceOwner(');
    const end = source.indexOf('function getResidenceOwner(', start);
    const implementation = source.slice(start, end);
    assert.match(implementation, /previousOwner/);
    assert.match(implementation, /r\.ownershipHistory\.sort/);
    assert.match(implementation, /var latestOwner = r\.ownershipHistory/);
    assert.match(implementation, /r\.ownerId = latestOwner\.ownerId/);
});
