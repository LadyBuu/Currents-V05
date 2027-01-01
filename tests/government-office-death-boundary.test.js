'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const vm = require('node:vm');
const path = require('node:path');

function loadOfficeRelease(departments) {
    const source = fs.readFileSync(
        path.join(__dirname, '..', 'js', 'government', 'government-office-release.js'),
        'utf8'
    );
    let rehydrations = 0;
    const handlers = [];
    const window = {
        masterData: { data: { governmentDepartments: departments } },
        GovernmentState: { hydrateFromMasterData: () => { rehydrations++; } },
        registerDeathHandler: handler => handlers.push(handler),
        getCurrentYear: () => 1440,
        isValidYear: year => Number.isInteger(year) && year >= -10000 && year <= 9999
    };
    vm.runInNewContext(source, { window, console, Math, Date });
    return { api: window.GovernmentOfficeRelease, handlers, getRehydrations: () => rehydrations };
}

test('Government death cleanup ends appointments effective by death year only', () => {
    const departments = [{
        id: 'dept-a',
        assignments: [
            { characterId: 'c1', startYear: 1900, endYear: null },
            { characterId: 'c1', startYear: 1925, endYear: null },
            { characterId: 'c1', startYear: 1900, endYear: 1930, endReason: 'death' },
            { characterId: 'c1', startYear: 1900, endYear: 1918 }
        ]
    }];
    const harness = loadOfficeRelease(departments);
    const result = harness.api.handleCharacterDeath('c1', 1920);

    assert.equal(result.success, true);
    assert.equal(result.ended, 2);
    assert.equal(departments[0].assignments[0].endYear, 1920);
    assert.equal(departments[0].assignments[0].endReason, 'death');
    assert.equal(departments[0].assignments[1].endYear, null);
    assert.equal(departments[0].assignments[2].endYear, 1920);
    assert.equal(departments[0].assignments[3].endYear, 1918);
    assert.equal(harness.getRehydrations(), 1);
});

test('Government death cleanup registration forwards the recorded death year', () => {
    const harness = loadOfficeRelease([{ id: 'dept-a', assignments: [
        { characterId: 'c1', startYear: 1900, endYear: null }
    ] }]);
    assert.equal(harness.handlers.length, 1);
    const result = harness.handlers[0]('c1', { deathYear: 1920 });
    assert.equal(result.success, true);
    assert.equal(result.ended, 1);
});



test('Government death cleanup handles numeric-string dates without ending later appointments', () => {
    const departments = [{
        id: 'dept-a',
        assignments: [
            { characterId: 'c1', startYear: '1925', endYear: null },
            { characterId: 'c1', startYear: '1900', endYear: '1918' },
            { characterId: 'c1', startYear: '1900', endYear: '1930', endReason: 'death' }
        ]
    }];
    const harness = loadOfficeRelease(departments);
    const result = harness.api.handleCharacterDeath('c1', 1920);

    assert.equal(result.success, true);
    assert.equal(result.ended, 1);
    assert.equal(departments[0].assignments[0].endYear, null);
    assert.equal(departments[0].assignments[1].endYear, '1918');
    assert.equal(departments[0].assignments[2].endYear, 1920);
});

test('Government death cleanup rejects an invalid year without mutation', () => {
    const departments = [{ id: 'dept-a', assignments: [
        { characterId: 'c1', startYear: 1900, endYear: null }
    ] }];
    const harness = loadOfficeRelease(departments);
    const result = harness.api.handleCharacterDeath('c1', 1920.5);

    assert.equal(result.success, false);
    assert.equal(departments[0].assignments[0].endYear, null);
    assert.equal(harness.getRehydrations(), 0);
});


test('Government death correction does not rewrite a later non-death appointment ending', () => {
    const departments = [{
        id: 'dept-a',
        assignments: [
            { characterId: 'c1', startYear: 1900, endYear: 1930, endReason: 'death' },
            { characterId: 'c1', startYear: 1900, endYear: 1930, endReason: 'resigned' },
            { characterId: 'c1', startYear: 1900, endYear: 1930, endReason: 'dismissed' },
            { characterId: 'c1', startYear: 1925, endYear: null }
        ]
    }];
    const harness = loadOfficeRelease(departments);
    const result = harness.api.handleCharacterDeath('c1', 1920);

    assert.equal(result.success, true);
    assert.equal(result.ended, 1);
    assert.equal(departments[0].assignments[0].endYear, 1920);
    assert.equal(departments[0].assignments[1].endYear, 1930);
    assert.equal(departments[0].assignments[2].endYear, 1930);
    assert.equal(departments[0].assignments[3].endYear, null);
});


test('Government death cleanup accepts BCE world years', () => {
    const departments = [{
        id: 'bce-department',
        assignments: [
            { characterId: 'c1', startYear: -150, endYear: null },
            { characterId: 'c1', startYear: -50, endYear: null }
        ]
    }];
    const harness = loadOfficeRelease(departments);
    const result = harness.api.handleCharacterDeath('c1', -100);

    assert.equal(result.success, true);
    assert.equal(result.ended, 1);
    assert.equal(departments[0].assignments[0].endYear, -100);
    assert.equal(departments[0].assignments[1].endYear, null);
});


test('Government death correction leaves death-ended appointments with unknown starts untouched', () => {
    const departments = [{
        id: 'dept-unknown',
        assignments: [
            { characterId: 'c1', endYear: 1930, endReason: 'death' }
        ]
    }];
    const harness = loadOfficeRelease(departments);
    const result = harness.api.handleCharacterDeath('c1', 1920);

    assert.equal(result.success, true);
    assert.equal(result.ended, 0);
    assert.equal(departments[0].assignments[0].endYear, 1930);
    assert.equal(harness.getRehydrations(), 0);
});


test('Government historical death leaves an undated active appointment untouched', () => {
    const departments = [{
        id: 'dept-undated',
        assignments: [{ characterId: 'c1', endYear: null }]
    }];
    const harness = loadOfficeRelease(departments);
    const result = harness.api.handleCharacterDeath('c1', 1920);

    assert.equal(result.success, true);
    assert.equal(result.ended, 0);
    assert.equal(departments[0].assignments[0].endYear, null);
    assert.equal(harness.getRehydrations(), 0);
});

test('Government current-year death may close an undated active appointment', () => {
    const departments = [{
        id: 'dept-current',
        assignments: [{ characterId: 'c1', endYear: null }]
    }];
    const harness = loadOfficeRelease(departments);
    const result = harness.api.handleCharacterDeath('c1', 1440);

    assert.equal(result.success, true);
    assert.equal(result.ended, 1);
    assert.equal(departments[0].assignments[0].endYear, 1440);
});
