'use strict';

const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const test = require('node:test');

const source = fs.readFileSync(
    path.join(__dirname, '..', 'js/government/government-commands.js'),
    'utf8'
);

function extractFunction(name, nextMarker) {
    const start = source.indexOf('function ' + name + '(');
    const end = source.indexOf(nextMarker, start);
    assert.ok(start >= 0 && end > start, name + ' must be present');
    return source.slice(start, end).trim().replace(/;$/, '');
}

function loadProcessor(overrides) {
    const calls = [];
    const departments = [{ id: 'dept-1', name: 'Public Works' }];
    const assignments = [
        {
            id: 'assignment-1',
            characterId: 'char-alive',
            positionId: 'position-1',
            positionName: 'Engineer',
            characterName: 'Ari',
            startYear: 1400,
            endYear: null
        },
        {
            id: 'assignment-2',
            characterId: 'char-dead',
            positionId: 'position-2',
            positionName: 'Guard',
            characterName: 'Bea',
            startYear: 1400,
            endYear: null
        }
    ];
    const context = {
        window: {\n            HouseholdState: {\n                getAllHouseholds: () => [],\n                _internal: { getHouseholdRecord: () => null }\n            }\n        },
        Queries: {
            getDepartments: options => {
                assert.equal(options.includeDeprecated, true,
                    'historical payroll must include departments deprecated after the selected year');
                return departments;
            },
            getAssignmentsForDepartment: (id, options) => {
                assert.equal(id, 'dept-1');
                assert.equal(options.year, 1450);
                return assignments;
            }
        },
        _CharacterQueries: {
            getCharacterAtYear: id => id === 'char-alive'
                ? { id, name: 'Ari', isDeceased: false, isDeleted: false }
                : { id, name: 'Bea', isDeceased: true, isDeleted: false }
        },
        _HouseholdQueries: {
            getCharacterHouseholdAtYear: id => ({
                id: id === 'char-alive' ? 'household-a' : 'household-b',
                name: id === 'char-alive' ? 'House A' : 'House B'
            })
        },
        _log: () => {}
    };
    context.window.GovernmentEconomy = {
        calculatePositionSalary: (departmentId, positionId, assignment, year) => {
            assert.equal(year, 1450);
            assert.equal(assignment.id, 'assignment-1');
            return 500;
        }
    };
    context.window.HouseholdEconomy = {
        receiveSalary: (householdId, characterId, roleId, amount, year) => {
            calls.push({ householdId, characterId, roleId, amount, year });
            return { success: true };
        }
    };
    if (overrides && overrides.householdEconomy) {
        context.window.HouseholdEconomy = overrides.householdEconomy;
    }
    if (overrides && overrides.householdState) {
        context.window.HouseholdState = overrides.householdState;
    }
    Object.assign(context, overrides || {});
    const process = vm.runInNewContext(
        '(' + extractFunction('processGovernmentSalaries', '// ---- Government type commands') + ')',
        context
    );
    return { process, calls };
}

test('annual government payroll uses historical assignments, character state and household membership', () => {
    const harness = loadProcessor();
    const result = harness.process(1450, { showToast: false });

    assert.equal(result.success, true);
    assert.equal(result.attempted, 2);
    assert.equal(result.paid, 1, 'a character deceased in the selected year must not receive salary');
    assert.equal(result.totalSalaryPaid, 500);
    assert.equal(harness.calls.length, 1);
    assert.deepEqual(harness.calls[0], {
        householdId: 'household-a',
        characterId: 'char-alive',
        roleId: 'government:dept-1:position-1',
        amount: 500,
        year: 1450
    });
});

test('annual government payroll dry-run calculates payments without changing household wealth', () => {
    const harness = loadProcessor();
    const result = harness.process(1450, { dryRun: true, showToast: false });

    assert.equal(result.success, true);
    assert.equal(result.paid, 1);
    assert.equal(result.totalSalaryPaid, 500);
    assert.equal(harness.calls.length, 0);
});

test('annual government payroll reports a missing historical household rather than losing the payment silently', () => {
    const harness = loadProcessor({
        _HouseholdQueries: {
            getCharacterHouseholdAtYear: () => null
        }
    });
    const result = harness.process(1450, { dryRun: true, showToast: false });

    assert.equal(result.success, false);
    assert.equal(result.paid, 0);
    assert.equal(result.errors.length, 1);
    assert.match(result.errors[0].reason, /No household membership/);
});

test('GovernmentCommands exports the annual processor used by annualProcessing.js', () => {
    assert.match(source, /processGovernmentSalaries:\s*processGovernmentSalaries/);
    const annual = fs.readFileSync(
        path.join(__dirname, '..', 'js/events/annualProcessing.js'),
        'utf8'
    );
    assert.match(annual, /GovernmentCommands\.processGovernmentSalaries\(processYear/);
});


test('annual government payroll uses assignment-keyed salary reconciliation when available', () => {
    const calls = [];
    const harness = loadProcessor({
        householdEconomy: {
            reconcileAnnualSalary: (householdId, characterId, roleId, amount, year, options) => {
                calls.push({ householdId, characterId, roleId, amount, year, sourceKey: options && options.sourceKey });
                return { success: true };
            }
        }
    });
    const result = harness.process(1450, { showToast: false });

    assert.equal(result.success, true);
    assert.equal(result.paid, 1);
    assert.deepEqual(calls, [{
        householdId: 'household-a',
        characterId: 'char-alive',
        roleId: 'government:dept-1:position-1',
        amount: 500,
        year: 1450,
        sourceKey: 'annual-government-salary:1450:assignment-1'
    }]);
});


test('annual Government payroll reverses stale source-keyed outcomes for ended assignments', () => {
    const calls = [];
    const staleRole = 'government:dept-1:old-position';
    const record = {
        economy: {
            salaryIncomeHistory: [{
                year: 1450,
                characterId: 'char-old',
                roleId: staleRole,
                amount: 300,
                sourceKey: 'annual-government-salary:1450:old-assignment'
            }],
            wealthLedger: [{
                type: 'salary_received',
                year: 1450,
                characterId: 'char-old',
                roleId: staleRole,
                amount: 300,
                sourceKey: 'annual-government-salary:1450:old-assignment'
            }]
        }
    };
    const harness = loadProcessor({
        householdEconomy: {
            reconcileAnnualSalary: (householdId, characterId, roleId, amount, year, options) => {
                calls.push({ householdId, characterId, roleId, amount, year, sourceKey: options.sourceKey });
                return { success: true };
            }
        },
        householdState: {
            getAllHouseholds: () => [{ id: 'household-old' }],
            _internal: { getHouseholdRecord: id => id === 'household-old' ? record : null }
        }
    });

    const result = harness.process(1450, { showToast: false });
    assert.equal(result.success, true);
    assert.equal(result.staleReversed, 1);
    assert.ok(calls.some(call =>
        call.sourceKey === 'annual-government-salary:1450:old-assignment' &&
        call.householdId === 'household-old' &&
        call.amount === 0
    ));
});

test('annual Government payroll preserves a salary source for a death in the selected year', () => {
    const calls = [];
    const sourceKey = 'annual-government-salary:1450:assignment-2';
    const record = {
        economy: {
            salaryIncomeHistory: [{
                year: 1450,
                characterId: 'char-dead',
                roleId: 'government:dept-1:position-2',
                amount: 250,
                sourceKey
            }],
            wealthLedger: [{
                type: 'salary_received',
                year: 1450,
                characterId: 'char-dead',
                roleId: 'government:dept-1:position-2',
                amount: 250,
                sourceKey
            }]
        }
    };
    const harness = loadProcessor({
        _CharacterQueries: {
            getCharacterAtYear: id => id === 'char-alive'
                ? { id, name: 'Ari', isDeceased: false, isDeleted: false }
                : { id, name: 'Bea', isDeceased: true, deathYear: 1450, isDeleted: false }
        },
        householdEconomy: {
            reconcileAnnualSalary: (householdId, characterId, roleId, amount, year, options) => {
                calls.push({ sourceKey: options.sourceKey, amount });
                return { success: true };
            }
        },
        householdState: {
            getAllHouseholds: () => [{ id: 'household-b' }],
            _internal: { getHouseholdRecord: () => record }
        }
    });

    const result = harness.process(1450, { showToast: false });
    assert.equal(result.success, true);
    assert.equal(result.staleReversed, 0);
    assert.equal(calls.some(call => call.sourceKey === sourceKey && call.amount === 0), false);
});

test('annual Government payroll reverses a source when the character died before the selected year', () => {
    const calls = [];
    const sourceKey = 'annual-government-salary:1450:assignment-2';
    const record = {
        economy: {
            salaryIncomeHistory: [{
                year: 1450,
                characterId: 'char-dead',
                roleId: 'government:dept-1:position-2',
                amount: 250,
                sourceKey
            }],
            wealthLedger: [{
                type: 'salary_received',
                year: 1450,
                characterId: 'char-dead',
                roleId: 'government:dept-1:position-2',
                amount: 250,
                sourceKey
            }]
        }
    };
    const harness = loadProcessor({
        _CharacterQueries: {
            getCharacterAtYear: id => id === 'char-alive'
                ? { id, name: 'Ari', isDeceased: false, isDeleted: false }
                : { id, name: 'Bea', isDeceased: true, deathYear: 1449, isDeleted: false }
        },
        householdEconomy: {
            reconcileAnnualSalary: (householdId, characterId, roleId, amount, year, options) => {
                calls.push({ sourceKey: options.sourceKey, amount });
                return { success: true };
            }
        },
        householdState: {
            getAllHouseholds: () => [{ id: 'household-b' }],
            _internal: { getHouseholdRecord: () => record }
        }
    });

    const result = harness.process(1450, { showToast: false });
    assert.equal(result.success, true);
    assert.equal(result.staleReversed, 1);
    assert.ok(calls.some(call => call.sourceKey === sourceKey && call.amount === 0));
});
