'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');

function setup() {
    global.CustomEvent = class { constructor(type, options) { this.type = type; this.detail = options && options.detail; } };
    const characters = [
        { id: 'alice', name: 'Alice', wealth: 100 },
        { id: 'bob', name: 'Bob', wealth: 30 }
    ];
    const households = [
        { id: 'hh1', name: 'Household One', wealth: 500, debt: 100 },
        { id: 'hh2', name: 'Household Two', wealth: 50, debt: 0 }
    ];
    const enterprises = [{
        id: 'enterprise1', name: 'Example Company', estimatedValue: 2000,
        valuationCurrency: 'G', debt: 900,
        shareholders: [
            { holderType: 'household', holderId: 'hh1', shares: 40 },
            { holderType: 'character', holderId: 'alice', shares: 10 },
            { holderType: 'character', holderId: 'bob', shares: 50 }
        ]
    }];
    const residences = [
        { id: 'res1', name: 'Household Property', ownerType: 'household', ownerId: 'hh1', estimatedValue: 1000, status: 'active' },
        { id: 'res2', name: 'Alice Property', ownerType: 'character', ownerId: 'alice', estimatedValue: 300, status: 'active' },
        { id: 'res3', name: 'Demolished', ownerType: 'household', ownerId: 'hh1', estimatedValue: 900, status: 'demolished', isDemolished: true }
    ];
    global.window = {
        masterData: { data: {
            characters, households, enterprises, residences,
            characterBankAccounts: [{ id: 'bank1', characterId: 'alice', currency: 'G', balance: 50, status: 'open' }]
        } },
        CharacterState: { getCharacter(id) { return characters.find(c => c.id === id) || null; } },
        HouseholdQueries: {
            getHousehold(id) { return households.find(h => h.id === id) || null; },
            getHouseholdMembers(id) {
                if (id === 'hh1') return [{ characterId: 'alice' }, { characterId: 'bob' }];
                if (id === 'hh2') return [{ characterId: 'alice' }];
                return [];
            }
        },
        IndustryQueries: {
            getEnterprise(id) { return enterprises.find(e => e.id === id) || null; },
            getAllEnterprises() { return enterprises.slice(); }
        },
        ResidenceSystem: { getAllResidences() { return residences.slice(); } },
        getCurrentYear() { return 2019; },
        markDataDirty() {},
        dispatchEvent() {}
    };
    delete require.cache[require.resolve('../js/economy/wealth-system.js')];
    return require('../js/economy/wealth-system.js');
}

test('asset lifecycle records acquisition, valuation, transfer and disposal history', () => {
    const W = setup();
    const created = W.createAsset({
        name: 'Investment Portfolio', type: 'investment_portfolio',
        ownerType: 'character', ownerId: 'alice', estimatedValue: 1000,
        incomeAnnual: 25, currency: 'G', acquiredYear: 1980
    });
    assert.equal(created.success, true);
    assert.equal(created.asset.acquisitionHistory.length, 1);
    assert.equal(W.updateAsset(created.asset.id, { estimatedValue: 1200, year: 2019 }).success, true);
    assert.equal(W.getAsset(created.asset.id).valueHistory.length, 2);
    assert.equal(W.transferAsset(created.asset.id, 'household', 'hh1', { year: 2019 }).success, true);
    assert.equal(W.getAsset(created.asset.id).ownershipHistory.length, 2);
    assert.equal(W.disposeAsset(created.asset.id, { year: 2019, disposalValue: 1150 }).success, true);
    assert.equal(W.getAssets({ ownerType: 'household', ownerId: 'hh1' }).length, 0);
    assert.equal(W.getAssets({ ownerType: 'household', ownerId: 'hh1', includeDisposed: true }).length, 1);
    assert.equal(W.validateIntegrity().valid, true);
});

test('character and household net worth consolidate assets, property and equity without double counting debt', () => {
    const W = setup();
    assert.equal(W.createAsset({
        name: 'Household Portfolio', type: 'investment_portfolio', ownerType: 'household',
        ownerId: 'hh1', estimatedValue: 200, currency: 'G', acquiredYear: 1980
    }).success, true);
    assert.equal(W.createAsset({
        name: 'Alice Heirloom', type: 'valuable_possession', ownerType: 'character',
        ownerId: 'alice', estimatedValue: 25, currency: 'G', acquiredYear: 2000
    }).success, true);

    const household = W.getHouseholdNetWorth('hh1');
    assert.equal(household.success, true);
    assert.equal(household.summary.liquidWealth, 680);
    assert.equal(household.summary.propertyWealth, 1300);
    assert.equal(household.summary.investmentWealth, 200);
    assert.equal(household.summary.otherAssets, 25);
    assert.equal(household.summary.businessHoldings, 2000);
    assert.equal(household.summary.totalAssets, 4205);
    assert.equal(household.summary.totalLiabilities, 100);
    assert.equal(household.summary.netWorth, 4105);

    const alice = W.getCharacterNetWorth('alice');
    assert.equal(alice.success, true);
    assert.equal(alice.summary.liquidWealth, 150);
    assert.equal(alice.summary.propertyWealth, 300);
    assert.equal(alice.summary.otherAssets, 25);
    assert.equal(alice.summary.businessHoldings, 200);
    assert.equal(alice.summary.netWorth, 675);
});

test('family calculations require explicit households and count shared members once', () => {
    const W = setup();
    const family = W.getFamilyNetWorth(['hh1', 'hh2']);
    assert.equal(family.success, true);
    // Alice appears in both selected households but her cash and bank account are counted once.
    assert.equal(family.summary.liquidWealth, 730);
    assert.equal(family.summary.householdIds.length, 2);
    assert.equal(W.getFamilyNetWorth([]).success, false);
});

test('asset creation rejects non-G currencies', () => {
    const W = setup();
    assert.equal(W.createAsset({
        name: 'Foreign Bonds', type: 'bond', ownerType: 'character', ownerId: 'alice',
        estimatedValue: 500, currency: 'GBP', acquiredYear: 2019
    }).success, false);
    const result = W.getCharacterNetWorth('alice');
    assert.equal(result.summary.excludedOtherCurrencies.length, 0);
});

test('personal debt reduces character and consolidated household net worth', () => {
    const W = setup();
    window.masterData.data.characters[0].debt = 25;
    const character = W.getCharacterNetWorth('alice');
    assert.equal(character.summary.totalLiabilities, 25);
    assert.equal(character.summary.netWorth, 625);
    const household = W.getHouseholdNetWorth('hh1');
    assert.equal(household.summary.totalLiabilities, 125);
    assert.equal(household.summary.netWorth, 3855);
});

test('legacy enterprise equity with a non-G code is excluded rather than misreported', () => {
    const W = setup();
    window.IndustryQueries.getAllEnterprises()[0].valuationCurrency = 'GBP';
    const result = W.getHouseholdNetWorth('hh1');
    assert.equal(result.summary.businessHoldings, 0);
    assert.equal(result.summary.excludedOtherCurrencies.length, 1);
    assert.equal(result.summary.excludedOtherCurrencies[0].kind, 'enterprise_equity');
});

test('household aggregation excludes staff and deceased members', () => {
    const W = setup();
    window.HouseholdQueries.getHouseholdMembers = function () {
        return [
            { characterId: 'alice', type: 'family' },
            { characterId: 'bob', type: 'staff' },
            { characterId: 'bob', type: 'family', isDeceased: true }
        ];
    };
    const result = W.getHouseholdNetWorth('hh1');
    assert.equal(result.summary.liquidWealth, 650);
    assert.equal(result.summary.businessHoldings, 1000);
});

test('storage normalization preserves householdAssets', () => {
    global.window.TIME_CONSTANTS = { DEFAULT_YEAR: 2019, MIN_YEAR: -5000, MAX_YEAR: 5000 };
    delete require.cache[require.resolve('../js/core/storage-schema.js')];
    require('../js/core/storage-schema.js');
    const asset = { id: 'asset1', ownerType: 'household', ownerId: 'hh1', estimatedValue: 10 };
    const defaults = window.createDefaultMasterDataOverride().data;
    assert.deepEqual(defaults.householdAssets, []);
    const normalized = window.normalizeMasterData({
        schemaVersion: 5,
        data: { characters: [], households: [], householdAssets: [asset] }
    });
    assert.equal(normalized.data.householdAssets[0].id, asset.id);
    assert.equal(normalized.data.householdAssets[0].currency, 'G');
    assert.equal(normalized.schemaVersion, 5);
});


test('household net worth exposes separate household and personal ownership totals', () => {
    const W = setup();
    const result = W.getHouseholdNetWorth('hh1');
    assert.equal(result.success, true);
    assert.equal(result.summary.householdCash, 500);
    assert.equal(result.summary.memberCash, 130);
    assert.equal(result.summary.memberBankBalances, 50);
    assert.equal(result.summary.personalLiquidWealth, 180);
    assert.equal(result.summary.householdDebt, 100);
    assert.equal(result.summary.memberDebt, 0);
    assert.equal(result.summary.liquidWealth, 680);
});

test('dated household net worth excludes members before joining and after death', () => {
    const W = setup();
    const characters = window.masterData.data.characters;
    characters.push({ id: 'future', name: 'Future Member', wealth: 900, isDeceased: false });
    characters.push({ id: 'deceased', name: 'Deceased Member', wealth: 800, isDeceased: true, deathYear: 1990 });
    window.HouseholdQueries.getHouseholdMembers = function (id, options) {
        if (id !== 'hh1') return [];
        return [
            { characterId: 'alice', type: 'family', character: characters[0], joinedYear: 1970, isDeceased: false },
            { characterId: 'bob', type: 'family', character: characters[1], joinedYear: 1970, isDeceased: false },
            { characterId: 'future', type: 'family', character: characters[2], joinedYear: 2020, isDeceased: false },
            { characterId: 'deceased', type: 'family', character: characters[3], joinedYear: 1970, isDeceased: true }
        ].filter(m => m.joinedYear <= options.referenceYear);
    };
    const past = W.getHouseholdNetWorth('hh1', { year: 1980 });
    assert.equal(past.summary.memberCash, null);
    assert.equal(past.summary.memberBankBalances, null);
    assert.equal(past.summary.netWorth, null);
    assert.equal(past.summary.historicalComplete, false);
    assert.ok(past.summary.unknownSources.includes('Member cash: alice') && past.summary.unknownSources.includes('Personal debt: alice'));
    const later = W.getHouseholdNetWorth('hh1', { year: 2025 });
    assert.equal(later.summary.memberCash, null);
    assert.equal(later.summary.netWorth, null);
});

test('household queries exclude future-dated current membership records', () => {
    const path = require.resolve('../js/households/household-queries.js');
    const source = require('fs').readFileSync(path, 'utf8');
    assert.match(source, /Number\(member\.joinedYear\) > Number\(referenceYear\)/);
});


test('duplicate asset IDs are counted once in consolidated net worth', () => {
    const W = setup();
    const created = W.createAsset({
        id: 'asset-duplicate-check',
        name: 'Single asset',
        type: 'investment_portfolio',
        ownerType: 'household',
        ownerId: 'hh1',
        estimatedValue: 750,
        currency: 'G',
        acquiredYear: 2019
    });
    assert.equal(created.success, true);
    window.masterData.data.householdAssets.push(Object.assign({}, created.asset));
    const result = W.getHouseholdNetWorth('hh1');
    assert.equal(result.summary.investmentWealth, 750);
    assert.equal(result.summary.assets.filter(a => a.id === 'asset-duplicate-check').length, 1);
});


test('a one-person household includes personal bank accounts in consolidated net worth without changing household cash', () => {
    const W = setup();
    const data = window.masterData.data;
    data.households[0].wealth = 0;
    data.households[0].debt = 0;
    data.characters[0].wealth = 7500;
    data.characters[1].wealth = 0;
    data.characterBankAccounts[0].balance = 350000;
    data.characterBankAccounts.push(Object.assign({}, data.characterBankAccounts[0]));
    data.enterprises = [];
    data.residences = [];
    data.householdAssets = [];
    window.IndustryQueries.getAllEnterprises = function() { return []; };
    window.ResidenceSystem.getAllResidences = function() { return []; };
    window.HouseholdQueries.getHouseholdMembers = function(id) {
        return id === 'hh1' ? [{ characterId: 'alice', type: 'family', isDeceased: false }] : [];
    };
    const result = W.getHouseholdNetWorth('hh1');
    assert.equal(result.summary.householdCash, 0);
    assert.equal(result.summary.memberCash, 7500);
    assert.equal(result.summary.memberBankBalances, 350000);
    assert.equal(result.summary.netWorth, 357500);
});


test('asset ownership, valuation and disposal are projected at the requested year', () => {
    const W = setup();
    const created = W.createAsset({
        name: 'Family Portfolio', type: 'investment_portfolio',
        ownerType: 'character', ownerId: 'alice', estimatedValue: 100,
        currency: 'G', acquiredYear: 1980
    });
    const assetId = created.asset.id;
    assert.equal(W.updateAsset(assetId, { estimatedValue: 250, year: 1990 }).success, true);
    assert.equal(W.transferAsset(assetId, 'household', 'hh1', { year: 2000 }).success, true);
    assert.equal(W.updateAsset(assetId, { estimatedValue: 400, year: 2010 }).success, true);
    assert.equal(W.disposeAsset(assetId, { year: 2020, disposalValue: 350 }).success, true);

    assert.equal(W.getAssetAtYear(assetId, 1979), null);
    const acquired = W.getAssetAtYear(assetId, 1985);
    assert.equal(acquired.ownerType, 'character');
    assert.equal(acquired.ownerId, 'alice');
    assert.equal(acquired.estimatedValue, 100);
    const valued = W.getAssetAtYear(assetId, 1995);
    assert.equal(valued.estimatedValue, 250);
    assert.equal(valued.ownerId, 'alice');
    const transferred = W.getAssetAtYear(assetId, 2005);
    assert.equal(transferred.ownerType, 'household');
    assert.equal(transferred.ownerId, 'hh1');
    assert.equal(transferred.estimatedValue, 250);
    assert.equal(W.getAssetAtYear(assetId, 2025), null);
    assert.equal(W.getAssetAtYear(assetId, 2025, { includeDisposed: true }).status, 'disposed');
});

test('backdated asset corrections preserve the latest current valuation and owner', () => {
    const W = setup();
    const created = W.createAsset({
        name: 'Dated Asset', type: 'bond', ownerType: 'character', ownerId: 'alice',
        estimatedValue: 100, currency: 'G', acquiredYear: 1980
    });
    const assetId = created.asset.id;
    W.updateAsset(assetId, { estimatedValue: 500, year: 2010 });
    W.transferAsset(assetId, 'household', 'hh1', { year: 2010 });
    W.updateAsset(assetId, { estimatedValue: 200, year: 1990 });
    W.transferAsset(assetId, 'household', 'hh2', { year: 1990 });
    const current = W.getAsset(assetId);
    assert.equal(current.estimatedValue, 500);
    assert.equal(current.ownerId, 'hh1');
    assert.equal(W.getAssetAtYear(assetId, 1995).estimatedValue, 200);
    assert.equal(W.getAssetAtYear(assetId, 1995).ownerId, 'hh2');
    assert.equal(W.updateAsset(assetId, { estimatedValue: 1, year: 1979 }).success, false);
    assert.equal(W.transferAsset(assetId, 'household', 'hh2', { year: 1979 }).success, false);
    assert.equal(W.disposeAsset(assetId, { year: 1979 }).success, false);
});


test('historical asset queries omit records without dated ownership and valuation baselines', () => {
    const W = setup();
    window.masterData.data.householdAssets = [{
        id: 'legacy-asset', name: 'Undated legacy asset', ownerType: 'household',
        ownerId: 'hh1', estimatedValue: 999
    }];
    assert.equal(W.getAssetAtYear('legacy-asset', 1980), null);
    assert.deepEqual(W.getAssetsAtYear(1980), []);
});

test('historical asset query filters use projected rather than current ownership', () => {
    const W = setup();
    const created = W.createAsset({
        name: 'Transferred Asset', type: 'investment_portfolio', ownerType: 'character',
        ownerId: 'alice', estimatedValue: 100, currency: 'G', acquiredYear: 1980
    });
    W.transferAsset(created.asset.id, 'household', 'hh1', { year: 2000 });
    assert.equal(W.getAssetsAtYear(1990, { ownerType: 'character', ownerId: 'alice' }).length, 1);
    assert.equal(W.getAssetsAtYear(1990, { ownerType: 'household', ownerId: 'hh1' }).length, 0);
    assert.equal(W.getAssetsAtYear(2010, { ownerType: 'household', ownerId: 'hh1' }).length, 1);
});


test('historical household net worth uses dated cash and debt and excludes live property and enterprise values', () => {
    const W = setup();
    window.masterData.data.householdAssets = [{
        id: 'legacy-undated', name: 'Legacy asset', ownerType: 'household',
        ownerId: 'hh1', estimatedValue: 900
    }];
    window.HouseholdEconomy = {
        getHouseholdWealthAtYear(id, year) {
            return { known: true, wealth: year === 1980 ? 300 : 350, year };
        },
        getHouseholdDebtAtYear(id, year) {
            return { known: true, value: year === 1980 ? 40 : 30, year };
        }
    };
    const result = W.getHouseholdNetWorth('hh1', { year: 1980 });
    assert.equal(result.summary.householdCash, 300);
    assert.equal(result.summary.householdDebt, 40);
    assert.equal(result.summary.memberCash, null);
    assert.equal(result.summary.propertyWealth, 0);
    assert.equal(result.summary.businessHoldings, 0);
    assert.equal(result.summary.netWorth, null);
    assert.ok(result.summary.unknownSources.some(x => x.includes('Residence ownership')));
    assert.ok(result.summary.unknownSources.some(x => x.includes('Enterprise ownership')));
    assert.ok(result.summary.unknownSources.some(x => x.includes('legacy-undated')));
});


test('backdated asset changes can restore a current owner or value in an earlier year', () => {
    const W = setup();
    const created = W.createAsset({
        name: 'Current Owner Asset', type: 'bond', ownerType: 'character', ownerId: 'alice',
        estimatedValue: 100, currency: 'G', acquiredYear: 1980
    });
    const assetId = created.asset.id;
    W.updateAsset(assetId, { estimatedValue: 500, year: 2010 });
    W.transferAsset(assetId, 'household', 'hh1', { year: 2010 });
    const before = W.getAsset(assetId).valueHistory.length;
    W.updateAsset(assetId, { estimatedValue: 500, year: 1990 });
    W.transferAsset(assetId, 'household', 'hh1', { year: 1990 });
    assert.equal(W.getAsset(assetId).estimatedValue, 500);
    assert.equal(W.getAsset(assetId).ownerId, 'hh1');
    assert.equal(W.getAsset(assetId).valueHistory.length, before + 1);
    assert.equal(W.getAssetAtYear(assetId, 1995).estimatedValue, 500);
    assert.equal(W.getAssetAtYear(assetId, 1995).ownerId, 'hh1');
});


test('historical net worth includes enterprise equity from dated ownership, share and valuation projections', () => {
    const W = setup();
    const enterprise = window.masterData.data.enterprises[0];
    window.IndustryQueries = {
        getAllEnterprises() { return [enterprise]; },
        getEnterpriseOwnershipAtYear() {
            return { known: true, exists: true, ownerType: 'none', ownerId: null };
        },
        getEnterpriseShareholdersAtYear() {
            return {
                known: true, totalShares: 100,
                shareholders: [
                    { holderType: 'character', holderId: 'alice', shares: 25 },
                    { holderType: 'character', holderId: 'bob', shares: 75 }
                ]
            };
        },
        getEnterpriseValuationAtYear() {
            return { known: true, value: 400, currency: 'G' };
        }
    };
    window.CharacterEconomy = {
        getFinanceAtYear() {
            return { bankKnown: true, bankBalance: 0, cashKnown: true, cashOnHand: 0, debtKnown: true, debt: 0 };
        }
    };
    const result = W.getCharacterNetWorth('alice', { year: 2010 });
    assert.equal(result.summary.businessHoldings, 100);
    assert.equal(result.summary.memberEnterpriseEquity, 100);
    assert.equal(result.summary.businessInterests[0].ownershipPercent, 25);
    assert.ok(!result.summary.unknownSources.some(x => x.indexOf('Enterprise') !== -1));
});

test('historical net worth includes bank balances only when a dated account ledger is complete', () => {
    const W = setup();
    window.CharacterEconomy = {
        getFinanceAtYear(characterId, year) {
            assert.equal(characterId, 'alice');
            assert.equal(year, 2010);
            return { bankKnown: true, bankBalance: 75 };
        }
    };
    const result = W.getCharacterNetWorth('alice', { year: 2010 });
    assert.equal(result.summary.memberBankBalances, 75);
    assert.equal(result.summary.liquidWealth, 75);
    assert.ok(result.summary.unknownSources.includes('Member cash: alice'));
    assert.ok(result.summary.unknownSources.includes('Personal debt: alice'));
    assert.equal(result.summary.historicalComplete, false);
    assert.equal(result.summary.netWorth, null);
});


test('historical net worth consumes verified personal cash and debt snapshots', () => {
    const W = setup();
    window.CharacterEconomy = {
        getFinanceAtYear() {
            return {
                bankKnown: true, bankBalance: 20,
                cashKnown: true, cashOnHand: 100,
                debtKnown: true, debt: 30
            };
        }
    };
    const result = W.getCharacterNetWorth('alice', { year: 2010 });
    assert.equal(result.summary.memberCash, 100);
    assert.equal(result.summary.memberBankBalances, 20);
    assert.equal(result.summary.memberDebt, 30);
    assert.equal(result.summary.liquidWealth, 120);
    assert.ok(!result.summary.unknownSources.includes('Member cash: alice'));
    assert.ok(!result.summary.unknownSources.includes('Personal debt: alice'));
});
