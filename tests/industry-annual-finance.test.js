'use strict';

const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const test = require('node:test');

const root = path.join(__dirname, '..');

function loadQueries(enterprise) {
    const window = {
        IndustryState: {
            getEnterprise: id => id === enterprise.id ? enterprise : null,
            getAllEnterprises: () => [enterprise]
        },
        IndustryTypes: {
            getEnterpriseTypeById: () => ({ id: 'type-1', name: 'Workshop', category: 'craft' })
        },
        getCharacterById: id => ({ id, name: 'Worker' }),
        getPlaceById: () => null,
        getHouseholdById: () => null
    };
    const context = { window, module: { exports: {} }, console };
    vm.runInNewContext(
        fs.readFileSync(path.join(root, 'js/industry/industry-queries.js'), 'utf8'),
        context,
        { filename: 'industry-queries.js' }
    );
    return window.IndustryQueries;
}

test('enterprise summary includes named and unnamed annual payroll consistently', () => {
    const enterprise = {
        id: 'enterprise-1',
        typeId: 'type-1',
        ownershipType: 'private',
        ownerType: 'none',
        ownerId: null,
        locationId: null,
        workerList: ['worker-1', 'worker-2'],
        workerWages: { 'worker-1': 120, 'worker-2': 80 },
        wages: 100,
        otherPayroll: 300,
        income: 1000,
        expenses: 100,
        wealth: 0,
        debt: 0,
        maxWorkers: 10,
        status: 'active'
    };
    const summary = loadQueries(enterprise).getEnterpriseSummary('enterprise-1');
    assert.equal(summary.workerCount, 2);
    assert.equal(summary.totalWages, 500);
    assert.equal(summary.annualProfit, 400);
});

test('enterprise summary rejects invalid unnamed payroll instead of returning a misleading total', () => {
    const enterprise = {
        id: 'enterprise-1',
        typeId: 'type-1',
        ownershipType: 'private',
        ownerType: 'none',
        ownerId: null,
        locationId: null,
        workerList: [],
        workerWages: {},
        wages: 0,
        otherPayroll: -1,
        income: 100,
        expenses: 10,
        wealth: 0,
        debt: 0,
        maxWorkers: 10,
        status: 'active'
    };
    assert.throws(
        () => loadQueries(enterprise).getEnterpriseSummary('enterprise-1'),
        /otherPayroll must be a non-negative finite number/
    );
});
