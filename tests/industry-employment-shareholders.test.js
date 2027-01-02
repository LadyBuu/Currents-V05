'use strict';

const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const test = require('node:test');

const root = path.join(__dirname, '..');

function loadSource(context, file) {
    vm.runInNewContext(
        fs.readFileSync(path.join(root, file), 'utf8'),
        context,
        { filename: file }
    );
}

function makeEnterprise(overrides = {}) {
    return Object.assign({
        id: 'enterprise-1',
        name: 'Test Works',
        typeId: 'type-1',
        ownershipType: 'private',
        ownerType: 'character',
        ownerId: 'worker',
        locationId: null,
        wealth: 100,
        debt: 0,
        income: 100,
        expenses: 10,
        wages: 5,
        maxWorkers: 10,
        workerList: [],
        workerWages: {},
        employmentHistory: [],
        shareholders: [],
        shareHistory: [],
        dividendHistory: [],
        leaderId: null,
        successorId: null,
        leadershipHistory: [],
        status: 'active',
        foundedYear: 1,
        lastProcessedYear: 1,
        history: [],
        notes: '',
        createdAt: 1,
        updatedAt: 1
    }, overrides);
}

function loadCommandHarness(options = {}) {
    const records = [makeEnterprise(options.enterprise || {})];
    const characters = {
        worker: { id: 'worker', name: 'Ada', surname: 'Smith', isDeceased: false, wealth: 20 },
        'shareholder-1': { id: 'shareholder-1', name: 'Grace', surname: 'Hopper', isDeceased: false, wealth: 10 }
    };
    const window = {
        IndustryState: {
            getEnterprise(id) {
                const record = records.find(item => item.id === id);
                return record ? JSON.parse(JSON.stringify(record)) : null;
            },
            _updateEnterprise(id, patch) {
                const record = records.find(item => item.id === id);
                if (!record) return null;
                Object.assign(record, JSON.parse(JSON.stringify(patch)));
                return JSON.parse(JSON.stringify(record));
            }
        },
        IndustryRules: {
            validateEnterprise: () => ({ valid: true, errors: [] }),
            validateUpdateInput: () => ({ valid: true, errors: [] }),
            canApplyOwnershipChange: () => ({ valid: true, reason: null })
        },
        generateId: () => 'generated-id',
        saveMasterData: () => true,
        getCurrentYear: () => 42,
        getCharacterById: id => characters[id] || null,
        getPlaceById: () => null,
        getHouseholdById: id => id === 'household-1' ? { id, name: 'Household One', wealth: 50 } : null,
        CustomEvent: function (type, init) { this.type = type; this.detail = init && init.detail; },
        dispatchEvent: () => true
    };
    const context = { window, module: { exports: {} }, console };
    loadSource(context, 'js/industry/industry-constants.js');
    loadSource(context, 'js/industry/industry-commands.js');
    return { commands: window.IndustryCommands, records, characters, context };
}

test('character personal wealth accepts finite balances and rejects invalid values', () => {
    const window = {
        generateId: () => 'character-1',
        CHARACTER_TRAIT_VALUES: []
    };
    const context = { window, module: { exports: {} }, console };
    loadSource(context, 'js/character/character-factory.js');
    const validate = expression => vm.runInNewContext(
        'window.validateCharacterFieldUpdates(' + expression + ')', context
    );
    assert.equal(validate('{ wealth: 125 }').success, true);
    assert.equal(validate('{ wealth: -5 }').success, true);
    assert.equal(validate("{ wealth: '125' }").success, false);
    assert.equal(validate('{ wealth: Infinity }').success, false);
    assert.equal(validate('{ debt: 500 }').success, true);
    assert.equal(validate('{ debt: -1 }').success, false);
    assert.equal(validate("{ debt: '500' }").success, false);
});

test('enterprise defaults include durable employment and ownership ledgers', () => {
    const window = {};
    const context = { window, module: { exports: {} }, console };
    loadSource(context, 'js/industry/industry-constants.js');
    loadSource(context, 'js/industry/industry-rules.js');
    const shaped = window.IndustryRules.applyEnterpriseDefaults(makeEnterprise());
    assert.deepEqual(Array.from(shaped.employmentHistory), []);
    assert.deepEqual(Array.from(shaped.shareholders), []);
    assert.deepEqual(Array.from(shaped.shareHistory), []);
    assert.deepEqual(Array.from(shaped.dividendHistory), []);
});

test('shareholder commands record acquisitions, changes, and removals', () => {
    const { commands, records } = loadCommandHarness();
    assert.equal(commands.setShareholder('enterprise-1', 'character', 'shareholder-1', 60).success, true);
    assert.equal(records[0].shareholders[0].shares, 60);
    assert.equal(records[0].shareHistory[0].action, 'shares_acquired');
    assert.equal(commands.setShareholder('enterprise-1', 'character', 'shareholder-1', 75).success, true);
    assert.equal(records[0].shareholders[0].shares, 75);
    assert.equal(records[0].shareHistory[1].action, 'shares_changed');
    assert.equal(commands.removeShareholder('enterprise-1', 'character', 'shareholder-1').success, true);
    assert.equal(records[0].shareholders.length, 0);
    assert.equal(records[0].shareHistory[2].action, 'shares_removed');
});

test('share transfers preserve both holdings and an auditable transfer history', () => {
    const { commands, records } = loadCommandHarness();
    assert.equal(commands.setShareholder('enterprise-1', 'character', 'shareholder-1', 75).success, true);
    const transfer = commands.transferShares(
        'enterprise-1', 'character', 'shareholder-1',
        'household', 'household-1', 25,
        { reason: 'Inheritance settlement' }
    );
    assert.equal(transfer.success, true);
    assert.equal(records[0].shareholders.find(item => item.holderId === 'shareholder-1').shares, 50);
    assert.equal(records[0].shareholders.find(item => item.holderId === 'household-1').shares, 25);
    assert.equal(records[0].shareHistory[1].action, 'shares_transferred_out');
    assert.equal(records[0].shareHistory[2].action, 'shares_transferred_in');
    assert.equal(records[0].shareHistory[1].transferId, records[0].shareHistory[2].transferId);
});

test('employment commands retain former workers and close periods on departure', () => {
    const { commands, records } = loadCommandHarness();
    assert.equal(commands.addWorkerToEnterprise('enterprise-1', 'worker', 12).success, true);
    assert.deepEqual(Array.from(records[0].workerList), ['worker']);
    assert.equal(records[0].employmentHistory.length, 1);
    assert.equal(records[0].employmentHistory[0].status, 'active');
    assert.equal(commands.removeWorkerFromEnterprise('enterprise-1', 'worker', {
        status: 'left',
        reason: 'Resigned'
    }).success, true);
    assert.deepEqual(Array.from(records[0].workerList), []);
    assert.equal(records[0].employmentHistory[0].status, 'left');
    assert.equal(records[0].employmentHistory[0].endYear, 42);
    assert.equal(records[0].employmentHistory[0].reason, 'Resigned');
});

test('deceased workers are archived instead of being erased', () => {
    const { commands, records, characters } = loadCommandHarness({
        enterprise: { workerList: ['worker'], workerWages: { worker: 12 } }
    });
    characters.worker.isDeceased = true;
    characters.worker.deathYear = 40;
    records[0].employmentHistory = [{
        characterId: 'worker', characterName: 'Ada Smith',
        startYear: 20, endYear: null, status: 'active', wage: 12
    }];
    const result = commands.syncDeceasedWorkers('enterprise-1');
    assert.equal(result.success, true);
    assert.deepEqual(Array.from(records[0].workerList), []);
    assert.equal(records[0].employmentHistory[0].status, 'deceased');
    assert.equal(records[0].employmentHistory[0].endYear, 40);
});


test('deceased-worker sync preserves employment in years before the recorded death', () => {
    const { commands, records, characters } = loadCommandHarness({
        enterprise: { workerList: ['worker'], workerWages: { worker: 12 } }
    });
    characters.worker.isDeceased = true;
    characters.worker.deathYear = 1920;
    records[0].employmentHistory = [{
        characterId: 'worker', characterName: 'Ada Smith',
        startYear: 1910, endYear: null, status: 'active', wage: 12
    }];

    const beforeDeath = commands.syncDeceasedWorkers('enterprise-1', { year: 1919 });
    assert.equal(beforeDeath.success, true);
    assert.deepEqual(Array.from(records[0].workerList), ['worker']);
    assert.equal(records[0].employmentHistory[0].status, 'active');
    assert.equal(records[0].employmentHistory[0].endYear, null);

    const atDeath = commands.syncDeceasedWorkers('enterprise-1', { year: 1920 });
    assert.equal(atDeath.success, true);
    assert.deepEqual(Array.from(records[0].workerList), []);
    assert.equal(records[0].employmentHistory[0].status, 'deceased');
    assert.equal(records[0].employmentHistory[0].endYear, 1920);
});

test('annual profit is paid to character and household shareholders and deducted from company wealth', () => {
    const enterprise = makeEnterprise({
        shareholders: [
            { holderType: 'character', holderId: 'shareholder-1', shares: 60 },
            { holderType: 'household', holderId: 'household-1', shares: 40 }
        ]
    });
    let applied = null;
    const window = {
        IndustryQueries: { getEnterprise: () => JSON.parse(JSON.stringify(enterprise)) },
        IndustryCommands: {
            syncDeceasedWorkers: () => ({ success: true, deceasedWorkerIds: [] }),
            applyAnnualProcessing: (id, result) => { applied = result; const validation = window.IndustryRules.validateAnnualTransitionResult(result); return validation.valid ? { success: true, transactionId: 'tx-1' } : { success: false, reason: validation.errors.join('; ') }; }
        },
        IndustryEconomics: {
            calculateAnnualTransition: () => ({
                ok: true, currentYear: 42, yearsProcessed: 1,
                annualIncome: 100, annualExpenses: 0, totalWages: 0,
                netProfit: 100, totalProfit: 100, interest: 0,
                newWealth: 200, newDebt: 0, nextStatus: 'active',
                historyEntries: [{ year: 42, type: 'annual_processing', newWealth: 200 }]
            })
        },
        getCurrentYear: () => 42
    };
    const context = { window, module: { exports: {} }, console };
    loadSource(context, 'js/industry/industry-constants.js');
    loadSource(context, 'js/industry/industry-rules.js');
    loadSource(context, 'js/industry/industry-processor.js');
    const result = window.IndustryProcessor.processAnnualEnterprise('enterprise-1');
    assert.equal(result.success, true);
    assert.equal(result.dividendsPaid, 100);
    assert.equal(applied.newWealth, 100);
    assert.equal(applied.dividendPayments.length, 2);
    assert.equal(applied.dividendPayments[0].amount, 60);
    assert.equal(applied.dividendPayments[1].amount, 40);
    assert.equal(applied.householdId, null);
});


test('multi-year processing pays each year using the ownership recorded for that year', () => {
    const enterprise = makeEnterprise({
        shareholders: [
            { holderType: 'character', holderId: 'shareholder-1', shares: 50 },
            { holderType: 'household', holderId: 'household-1', shares: 50 }
        ],
        shareHistory: [
            { year: 41, action: 'shares_acquired', holderType: 'character', holderId: 'shareholder-1', previousShares: 0, shares: 50 },
            { year: 42, action: 'shares_acquired', holderType: 'household', holderId: 'household-1', previousShares: 0, shares: 50 }
        ]
    });
    let applied = null;
    const window = {
        IndustryQueries: { getEnterprise: () => JSON.parse(JSON.stringify(enterprise)) },
        IndustryCommands: {
            syncDeceasedWorkers: () => ({ success: true, deceasedWorkerIds: [] }),
            applyAnnualProcessing: (id, result) => { applied = result; const validation = window.IndustryRules.validateAnnualTransitionResult(result); return validation.valid ? { success: true, transactionId: 'tx-2' } : { success: false, reason: validation.errors.join('; ') }; }
        },
        IndustryEconomics: {
            calculateAnnualTransition: () => ({
                ok: true, currentYear: 42, yearsProcessed: 2,
                annualIncome: 100, annualExpenses: 0, totalWages: 0,
                netProfit: 100, totalProfit: 200, interest: 0,
                newWealth: 300, newDebt: 0, nextStatus: 'active',
                historyEntries: [{ year: 42, type: 'annual_processing', newWealth: 300 }]
            })
        },
        getCurrentYear: () => 42
    };
    const context = { window, module: { exports: {} }, console };
    loadSource(context, 'js/industry/industry-constants.js');
    loadSource(context, 'js/industry/industry-rules.js');
    loadSource(context, 'js/industry/industry-processor.js');
    const result = window.IndustryProcessor.processAnnualEnterprise('enterprise-1');
    assert.equal(result.success, true);
    assert.equal(result.dividendsPaid, 200);
    assert.equal(applied.newWealth, 100);
    assert.deepEqual(Array.from(applied.dividendPayments, item => [item.year, item.holderId, item.amount]), [
        [41, 'shareholder-1', 100],
        [42, 'shareholder-1', 50],
        [42, 'household-1', 50]
    ]);
});

test('enterprise annual processing forwards its explicit year to deceased-worker sync', () => {
    const enterprise = makeEnterprise({ lastProcessedYear: 1919 });
    let syncOptions = null;
    const window = {
        IndustryQueries: { getEnterprise: () => JSON.parse(JSON.stringify(enterprise)) },
        IndustryCommands: {
            syncDeceasedWorkers: (id, options) => {
                syncOptions = options;
                return { success: true, deceasedWorkerIds: [] };
            }
        },
        IndustryEconomics: {
            calculateAnnualTransition: () => ({
                ok: true, currentYear: 1919, yearsProcessed: 0,
                annualIncome: 100, annualExpenses: 10, totalWages: 0,
                netProfit: 90, totalProfit: 0, interest: 0,
                newWealth: 100, newDebt: 0, nextStatus: 'active',
                historyEntries: []
            })
        },
        getCurrentYear: () => 1921
    };
    const context = { window, module: { exports: {} }, console };
    loadSource(context, 'js/industry/industry-constants.js');
    loadSource(context, 'js/industry/industry-rules.js');
    loadSource(context, 'js/industry/industry-processor.js');

    const result = window.IndustryProcessor.processAnnualEnterprise('enterprise-1', { year: 1919 });
    assert.equal(result.success, true);
    assert.deepEqual(JSON.parse(JSON.stringify(syncOptions)), { year: 1919 });
});

test('enterprise valuation stores equity value and an auditable valuation history', () => {
    const { commands, records } = loadCommandHarness();
    const first = commands.setEnterpriseValuation('enterprise-1', 7000000, {
        year: 42, method: 'independent appraisal', currency: 'G', notes: 'Equity value after debt'
    });
    assert.equal(first.success, true);
    assert.equal(records[0].estimatedValue, 7000000);
    assert.equal(records[0].valuationCurrency, 'G');
    assert.equal(records[0].valuationMethod, 'independent appraisal');
    assert.equal(records[0].valuationHistory[0].basis, 'equity');
    assert.equal(records[0].valuationHistory[0].previousValue, null);

    const second = commands.setEnterpriseValuation('enterprise-1', 6500000, {
        year: 43, method: 'updated appraisal', currency: 'G'
    });
    assert.equal(second.success, true);
    assert.equal(records[0].valuationHistory.length, 2);
    assert.equal(records[0].valuationHistory[1].previousValue, 7000000);
    assert.equal(records[0].valuationHistory[1].estimatedValue, 6500000);

    assert.equal(commands.setEnterpriseValuation('enterprise-1', -1, { year: 43 }).success, false);
    assert.equal(commands.setEnterpriseValuation('enterprise-1', 100, { year: 43, currency: 'EURO' }).success, false);
});


test('direct enterprise owner changes are recorded even without a display name', () => {
    const { records, context } = loadCommandHarness({
        enterprise: { ownerType: 'character', ownerId: 'shareholder-1' }
    });
    const result = vm.runInNewContext(
        "window.IndustryCommands.updateEnterprise('enterprise-1', { ownerType: 'character', ownerId: 'worker' })",
        context
    );
    assert.equal(result.success, true, result.reason);
    const history = records[0].history.filter(entry => entry.type === 'owner_changed');
    assert.equal(history.length, 1);
    assert.equal(history[0].previousOwnerType, 'character');
    assert.equal(history[0].previousOwnerId, 'shareholder-1');
    assert.equal(history[0].newOwnerType, 'character');
    assert.equal(history[0].newOwnerId, 'worker');
});


test('backdated enterprise valuation entries do not replace the current latest valuation', () => {
    const { commands, records } = loadCommandHarness({
        enterprise: {
            estimatedValue: 200,
            valuationYear: 20,
            valuationCurrency: 'G',
            valuationHistory: [{ year: 20, estimatedValue: 200, currency: 'G', method: 'manual', timestamp: 20 }]
        }
    });
    const result = commands.setEnterpriseValuation('enterprise-1', 100, { year: 10 });
    assert.equal(result.success, true);
    assert.equal(records[0].estimatedValue, 200);
    assert.equal(records[0].valuationYear, 20);
    assert.equal(records[0].valuationHistory.length, 2);
    assert.equal(records[0].valuationHistory[1].estimatedValue, 100);
});


test('enterprise public/private ownership changes are recorded with their effective year', () => {
    const { records, context } = loadCommandHarness();
    const result = vm.runInNewContext(
        "window.IndustryCommands.updateEnterprise('enterprise-1', { ownershipType: 'public' })",
        context
    );
    assert.equal(result.success, true, result.reason);
    const history = records[0].history.filter(entry => entry.type === 'ownership_type_changed');
    assert.equal(history.length, 1);
    assert.equal(history[0].year, 42);
    assert.equal(history[0].previousOwnershipType, 'private');
    assert.equal(history[0].newOwnershipType, 'public');
});
