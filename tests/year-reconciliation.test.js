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


function loadProductionCharacterStage(options) {
    options = options || {};
    const characters = [
        { id: 'alive', isDeceased: false, isDeleted: false, deathYear: 1925 },
        { id: 'dead', isDeceased: true, isDeleted: false, deathYear: 1910 },
        { id: 'deleted', isDeceased: true, isDeleted: true, deathYear: 1900 }
    ];
    let saves = 0;
    const state = {
        getAllCharacters: () => characters,
        getLiveCharacterForMutation: id => characters.find(character => character.id === id) || null,
        updateCharacter: (id, patch) => {
            const character = characters.find(item => item.id === id);
            if (!character) return { success: false, reason: 'missing' };
            Object.assign(character, patch);
            return { success: true };
        },
        updateCharacters: changes => {
            changes.forEach(change => {
                const character = characters.find(item => item.id === change.id);
                if (character) Object.assign(character, change.updates);
            });
            return { success: true };
        },
        applyDomainFieldPatch: () => ({ success: true })
    };
    const window = {
        CharacterState: state,
        isValidYear: year => Number.isInteger(year) && year >= -10000 && year <= 9999,
        getCurrentYear: () => 1925,
        generateId: () => 'generated-id',
        getCharacterLifeStateAtYear: (character, year) => ({
            exists: true,
            deceased: character.deathYear != null && character.deathYear <= year
        }),
        saveMasterData: () => {
            saves += 1;
            return options.save !== false;
        }
    };
    const context = { window, module: { exports: {} }, console };
    vm.runInNewContext(
        fs.readFileSync(path.join(__dirname, '..', 'js', 'core', 'year-reconciliation.js'), 'utf8'),
        context,
        { filename: 'js/core/year-reconciliation.js' }
    );
    vm.runInNewContext(
        fs.readFileSync(path.join(__dirname, '..', 'js', 'character', 'character-commands.js'), 'utf8'),
        context,
        { filename: 'js/character/character-commands.js' }
    );
    return { coordinator: window.YearReconciliation, characters, getSaves: () => saves };
}

test('production reconciliation registers and runs the character life-state stage', () => {
    const harness = loadProductionCharacterStage();
    assert.deepEqual(
        JSON.parse(JSON.stringify(harness.coordinator.getRegisteredStages())),
        [{ key: 'character-life-state', priority: 10 }]
    );

    const result = harness.coordinator.reconcile(1915, { reason: 'year-selection', previousYear: 1925 });

    assert.equal(result.success, true);
    assert.equal(result.stages.length, 1);
    assert.equal(result.stages[0].key, 'character-life-state');
    assert.equal(harness.characters.find(character => character.id === 'alive').isDeceased, false);
    assert.equal(harness.characters.find(character => character.id === 'dead').isDeceased, false);
    assert.equal(harness.characters.find(character => character.id === 'deleted').isDeceased, true);
    assert.equal(harness.getSaves(), 1);
});

test('production life-state stage restores canonical flags when persistence fails', () => {
    const harness = loadProductionCharacterStage({ save: false });

    const result = harness.coordinator.reconcile(1915, { reason: 'year-selection' });

    assert.equal(result.success, false);
    assert.equal(result.errors[0].stage, 'character-life-state');
    assert.equal(harness.characters.find(character => character.id === 'alive').isDeceased, false);
    assert.equal(harness.characters.find(character => character.id === 'dead').isDeceased, true);
    assert.equal(harness.getSaves(), 1);
});

test('Data Manager loads the coordinator before CharacterCommands and invokes it on year selection', () => {
    const page = fs.readFileSync(path.join(__dirname, '..', 'DataManager.html'), 'utf8');
    const coordinatorScript = page.indexOf('src="js/core/year-reconciliation.js"');
    const characterCommandsScript = page.indexOf('src="js/character/character-commands.js"');
    assert.ok(coordinatorScript !== -1 && characterCommandsScript !== -1);
    assert.ok(coordinatorScript < characterCommandsScript);
    assert.match(page, /window\.YearReconciliation\.reconcile\(val/);
    assert.match(page, /reason:\s*'year-selection'/);
});
