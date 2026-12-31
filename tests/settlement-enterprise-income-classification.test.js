'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');

test('Settlement taxes private enterprise profit and classifies public/state profit once', () => {
    const enterprises = [
        { id: 'state-public', ownerType: 'state', ownershipType: 'public', annualProfit: 100 },
        { id: 'state-private', ownerType: 'state', ownershipType: 'private', annualProfit: 50 },
        { id: 'settlement-public', ownerType: 'settlement', ownershipType: 'public', annualProfit: 200 },
        { id: 'public-ownership', ownerType: 'character', ownershipType: 'public', annualProfit: 400 },
        { id: 'private', ownerType: 'character', ownershipType: 'private', annualProfit: 300 }
    ];

    global.window = {
        SettlementQueries: {
            getSettlementData() {
                return { industryTaxRate: 10 };
            }
        },
        LocationQueries: {
            getAllSubLocationIds(locationId) {
                return [locationId];
            }
        },
        IndustryQueries: {
            getLocationEnterprisesSummary() {
                return enterprises.map(enterprise => ({ ...enterprise }));
            }
        }
    };

    delete require.cache[require.resolve('../js/settlement/settlement-economy-queries.js')];
    require('../js/settlement/settlement-economy-queries.js');
    const queries = global.window.SettlementEconomyQueries;

    assert.equal(
        queries.calculateIndustryIncome('town'),
        30,
        'only private enterprise profit should be subject to private industry tax'
    );
    assert.equal(
        queries.calculateStateEnterpriseIncome('town'),
        150,
        'state ownership takes precedence even when ownershipType is public'
    );
    assert.equal(
        queries.calculatePublicEnterpriseIncome('town'),
        600,
        'public ownership and settlement-owned enterprises are counted once'
    );
});
