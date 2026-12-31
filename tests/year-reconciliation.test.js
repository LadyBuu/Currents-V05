'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const vm = require('node:vm');
const path = require('node:path');

function createCoordinator() {
    const window = {
        isValidYear: year => Number.isInteger(year) && year >= -10000 && year <= 9999
    };
    const context = { window, module: { exports: {} } };
    vm.runInNewContext(
        fs.readFileSync(path.join(__dirname, '..', 'js', 'core', 'year-reconciliation.js'), 'utf8'),
        context,
        { filename: 'js/core/year-reconciliation.js' }
    );
    return context.module.exports;
}

test('reconciliation runs registered stages in priority order for the selected year', () => {
    const coordinator = createCoordinator();
    const calls = [];
    coordinator.registerStage('finance', (year, context) => {
        calls.push(['finance', year, context.reason]);
        return { success: true, closingBalance: 120 };
    }, { priority: 20 });
    coordinator.registerStage('characters', year => {
        calls.push(['characters', year]);
        return { success: true, resolved: 8 };
    }, { priority: 10 });

    const result = coordinator.reconcile(1920, { reason: 'year-selection', previousYear: 1919 });

    assert.equal(result.success, true);
    assert.deepEqual(calls, [
        ['characters', 1920],
        ['finance', 1920, 'year-selection']
    ]);
    assert.equal(result.stages.length, 2);
});

test('the same year can be reconciled repeatedly without a global year lock', () => {
    const coordinator = createCoordinator();
    let calls = 0;
    coordinator.registerStage('example', () => {
        calls += 1;
        return { success: true };
    });

    assert.equal(coordinator.reconcile(1920).success, true);
    assert.equal(coordinator.reconcile(1920).success, true);
    assert.equal(calls, 2);
});

test('a failed stage is reported and does not prevent later stages from running', () => {
    const coordinator = createCoordinator();
    const calls = [];
    coordinator.registerStage('broken', () => ({ success: false, reason: 'Could not reconcile.' }), { priority: 1 });
    coordinator.registerStage('later', () => {
        calls.push('later');
        return { success: true };
    }, { priority: 2 });

    const result = coordinator.reconcile(1920);

    assert.equal(result.success, false);
    assert.equal(result.errors[0].stage, 'broken');
    assert.deepEqual(calls, ['later']);
});

test('invalid years are rejected and no stages run', () => {
    const coordinator = createCoordinator();
    let called = false;
    coordinator.registerStage('example', () => { called = true; });

    const result = coordinator.reconcile(1920.5);

    assert.equal(result.success, false);
    assert.equal(called, false);
});

test('duplicate stage keys and invalid handlers are rejected', () => {
    const coordinator = createCoordinator();
    assert.equal(coordinator.registerStage('example', () => {}).success, true);
    assert.equal(coordinator.registerStage('example', () => {}).success, false);
    assert.equal(coordinator.registerStage('invalid', null).success, false);
});

test('a stage can be removed and the registry can be inspected', () => {
    const coordinator = createCoordinator();
    coordinator.registerStage('example', () => {}, { priority: 5 });
    assert.deepEqual(JSON.parse(JSON.stringify(coordinator.getRegisteredStages())), [{ key: 'example', priority: 5 }]);
    assert.equal(coordinator.unregisterStage('example'), true);
    assert.equal(coordinator.unregisterStage('example'), false);
});

test('stage registry changes during reconciliation take effect on the next run', () => {
    const coordinator = createCoordinator();
    const calls = [];
    coordinator.registerStage('first', () => {
        calls.push('first');
        coordinator.unregisterStage('second');
        coordinator.registerStage('third', () => calls.push('third'));
        return { success: true };
    }, { priority: 1 });
    coordinator.registerStage('second', () => {
        calls.push('second');
        return { success: true };
    }, { priority: 2 });

    const firstRun = coordinator.reconcile(1920);
    assert.equal(firstRun.success, true);
    assert.deepEqual(calls, ['first', 'second']);

    calls.length = 0;
    const secondRun = coordinator.reconcile(1920);
    assert.equal(secondRun.success, true);
    assert.deepEqual(calls, ['first', 'third']);
});


test('an empty stage registry is reported as unreconciled rather than successful', () => {
    const coordinator = createCoordinator();
    const result = coordinator.reconcile(1920, { reason: 'year-selection' });

    assert.equal(result.success, false);
    assert.equal(result.noStagesRegistered, true);
    assert.equal(result.stages.length, 0);
    assert.equal(result.errors.length, 1);
    assert.equal(result.errors[0].stage, 'coordinator');
    assert.match(result.errors[0].error, /no selected-year reconciliation stages are registered/i);
});
