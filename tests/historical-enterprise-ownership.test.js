'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');

const source = fs.readFileSync(path.join(__dirname, '..', 'js', 'industry', 'industry-queries.js'), 'utf8');

function read(file) {
    return fs.readFileSync(path.join(__dirname, '..', file), 'utf8');
}


function loadQueries(enterprise) {
    const record = JSON.parse(JSON.stringify(enterprise));
    const window = {
        IndustryState: {
            getEnterprise(id) { return id === record.id ? JSON.parse(JSON.stringify(record)) : null; },
            getAllEnterprises() { return [JSON.parse(JSON.stringify(record))]; },
            getEnterprisesByOwner() { return []; },
            getEnterprisesByLocation() { return []; },
            getEnterprisesByOwnershipType() { return []; },
            getEnterprisesByStatus() { return []; }
        },
        IndustryTypes: { getEnterpriseTypeById() { return null; } },
        getCharacterById() { return null; },
        getPlaceById() { return null; },
        getHouseholdById() { return null; }
    };
    const context = { window, module: { exports: {} }, console };
    vm.runInNewContext(source, context, { filename: 'js/industry/industry-queries.js' });
    return window.IndustryQueries;
}

function enterprise(overrides) {
    return Object.assign({
        id: 'enterprise-1',
        foundedYear: 10,
        ownerType: 'character',
        ownerId: 'alice',
        ownershipType: 'public',
        history: [
            { year: 10, type: 'owner_assigned', ownerType: 'household', ownerId: 'household-1', timestamp: 1 },
            { year: 20, type: 'owner_changed', previousOwnerType: 'household', previousOwnerId: 'household-1', newOwnerType: 'character', newOwnerId: 'alice', timestamp: 2 },
            { year: 10, type: 'ownership_type_baseline', ownershipType: 'private', timestamp: 1 },
            { year: 20, type: 'ownership_type_changed', previousOwnershipType: 'private', newOwnershipType: 'public', timestamp: 2 }
        ],
        shareHistoryStartYear: 10,
        shareholders: [
            { holderType: 'character', holderId: 'alice', shares: 40 },
            { holderType: 'household', holderId: 'household-1', shares: 50 }
        ],
        shareHistory: [
            { year: 12, action: 'shares_acquired', holderType: 'character', holderId: 'alice', previousShares: 0, shares: 50, timestamp: 1 },
            { year: 15, action: 'shares_acquired', holderType: 'household', holderId: 'household-1', previousShares: 0, shares: 50, timestamp: 2 },
            { year: 20, action: 'shares_changed', holderType: 'character', holderId: 'alice', previousShares: 50, shares: 40, timestamp: 3 }
        ],
        estimatedValue: 200,
        valuationCurrency: 'G',
        valuationHistory: [
            { year: 12, estimatedValue: 100, currency: 'G', timestamp: 1 },
            { year: 20, estimatedValue: 200, currency: 'G', timestamp: 2 }
        ]
    }, overrides || {});
}

test('enterprise ownership projects dated assignment and succession states', () => {
    const Q = loadQueries(enterprise());
    assert.deepEqual(
        JSON.parse(JSON.stringify(Q.getEnterpriseOwnershipAtYear('enterprise-1', 5))),
        { known: true, exists: false, year: 5, ownerType: 'none', ownerId: null }
    );
    const before = Q.getEnterpriseOwnershipAtYear('enterprise-1', 15);
    assert.equal(before.known, true);
    assert.equal(before.ownerType, 'household');
    assert.equal(before.ownerId, 'household-1');
    const after = Q.getEnterpriseOwnershipAtYear('enterprise-1', 25);
    assert.equal(after.known, true);
    assert.equal(after.ownerType, 'character');
    assert.equal(after.ownerId, 'alice');
});

test('enterprise ownership query fails closed when current owner bypasses dated history', () => {
    const Q = loadQueries(enterprise({ ownerType: 'none', ownerId: null }));
    const result = Q.getEnterpriseOwnershipAtYear('enterprise-1', 25);
    assert.equal(result.known, false);
    assert.match(result.reason, /does not reconcile/i);
});

test('enterprise share register projects acquisitions and later share changes', () => {
    const Q = loadQueries(enterprise());
    const before = Q.getEnterpriseShareholdersAtYear('enterprise-1', 11);
    assert.equal(before.known, true);
    assert.equal(before.totalShares, 0);
    const first = Q.getEnterpriseShareholdersAtYear('enterprise-1', 12);
    assert.equal(first.known, true);
    assert.equal(first.totalShares, 50);
    const middle = Q.getEnterpriseShareholdersAtYear('enterprise-1', 16);
    assert.equal(middle.known, true);
    assert.equal(middle.totalShares, 100);
    const later = Q.getEnterpriseShareholdersAtYear('enterprise-1', 20);
    assert.equal(later.known, true);
    assert.equal(later.totalShares, 90);
    assert.equal(later.shareholders.find(x => x.holderId === 'alice').shares, 40);
});

test('enterprise share register rejects incomplete legacy baselines and broken event chains', () => {
    const noBaseline = loadQueries(enterprise({ shareHistoryStartYear: undefined }));
    assert.equal(noBaseline.getEnterpriseShareholdersAtYear('enterprise-1', 25).known, false);
    const broken = enterprise();
    broken.shareHistory[2].previousShares = 45;
    const Q = loadQueries(broken);
    const result = Q.getEnterpriseShareholdersAtYear('enterprise-1', 25);
    assert.equal(result.known, false);
    assert.match(result.reason, /do not reconcile|history contains/i);
});

test('enterprise equity valuation projects only years supported by dated valuations', () => {
    const Q = loadQueries(enterprise());
    assert.equal(Q.getEnterpriseValuationAtYear('enterprise-1', 11).known, false);
    assert.equal(Q.getEnterpriseValuationAtYear('enterprise-1', 15).value, 100);
    assert.equal(Q.getEnterpriseValuationAtYear('enterprise-1', 25).value, 200);
});

test('enterprise valuation query rejects a current value that bypassed valuation history', () => {
    const Q = loadQueries(enterprise({ estimatedValue: 250 }));
    const result = Q.getEnterpriseValuationAtYear('enterprise-1', 25);
    assert.equal(result.known, false);
    assert.match(result.reason, /does not reconcile/i);
});


test('enterprise public/private classification is projected from dated ownership-type events', () => {
    const Q = loadQueries(enterprise());
    assert.equal(Q.getEnterpriseOwnershipTypeAtYear('enterprise-1', 15).ownershipType, 'private');
    assert.equal(Q.getEnterpriseOwnershipTypeAtYear('enterprise-1', 25).ownershipType, 'public');
    const changed = loadQueries(enterprise({ ownershipType: 'private' }));
    const result = changed.getEnterpriseOwnershipTypeAtYear('enterprise-1', 25);
    assert.equal(result.known, false);
    assert.match(result.reason, /does not reconcile/i);
});


test('pages using historical net worth load enterprise queries before WealthSystem', () => {
    ['CharacterManager.html', 'HouseholdManager.html', 'AnnualProcessing.html'].forEach(page => {
        const html = read(page);
        const queryIndex = html.indexOf('js/industry/industry-queries.js');
        const wealthIndex = html.indexOf('js/economy/wealth-system.js');
        assert.ok(queryIndex >= 0, page + ' loads IndustryQueries');
        assert.ok(wealthIndex >= 0, page + ' loads WealthSystem');
        assert.ok(queryIndex < wealthIndex, page + ' loads IndustryQueries first');
    });
});


test('enterprise share baseline is a canonical validated year field', () => {
    const constants = read('js/industry/industry-constants.js');
    const rules = read('js/industry/industry-rules.js');
    assert.match(constants, /'shareHistoryStartYear'/);
    assert.match(rules, /shareHistoryStartYear must be a valid year or null/);
    assert.match(rules, /shareHistoryStartYear cannot precede enterprise founding/);
});
