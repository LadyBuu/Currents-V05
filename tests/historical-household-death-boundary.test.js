'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');

function extractFunction(source, name) {
    const start = source.indexOf('    function ' + name + '(');
    assert.notEqual(start, -1, 'function ' + name + ' exists');
    const brace = source.indexOf('{', start);
    let depth = 0;
    let quote = null;
    let escaped = false;
    for (let i = brace; i < source.length; i++) {
        const ch = source[i];
        if (quote) {
            if (escaped) escaped = false;
            else if (ch === '\\\\') escaped = true;
            else if (ch === quote) quote = null;
            continue;
        }
        if (ch === "'" || ch === '"' || ch === '`') { quote = ch; continue; }
        if (ch === '{') depth++;
        if (ch === '}' && --depth === 0) return source.slice(start, i + 1);
    }
    throw new Error('Unclosed function: ' + name);
}

function loadDeathHandler(household, historicalMembers, assignments) {
    const source = fs.readFileSync(
        path.join(__dirname, '..', 'js', 'households', 'household-commands.js'),
        'utf8'
    );
    let commits = 0;
    assignments = assignments || [];
    const window = {
        HouseholdQueries: {
            getHouseholdMembersAtYear: () => historicalMembers
        },
        HouseholdEconomy: {
            getHouseholdWealthAtYear: () => ({ known: true, wealth: 900 }),
            getHouseholdDebtAtYear: () => ({ known: true, value: 0 }),
            getHouseholdResourceAtYear: () => ({ known: true, value: 10 })
        },
        getCharacters: () => [],
        getCharacterById: id => historicalMembers.find(member => member.characterId === id)?.character || null
    };
    const context = {
        window,
        _hasId: value => typeof value === 'string' && value.length > 0,
        _resolveYear: value => Number.isInteger(value) ? value : 1920,
        _getCurrentYear: () => 1930,
        _findMember: (record, id) => record.members.findIndex(member => member.characterId === id),
        _internal: {
            getAllHouseholdRecords: () => [household],
            getAllAssignmentRecords: () => assignments,
            replaceHouseholdAssignments() {}
        },
        _rules: { pickSuccessor: () => null, applyHeadChange() {} },
        _commit() { commits++; },
        _ok: data => Object.assign({ success: true }, data),
        _fail: (code, reason) => ({ success: false, code, reason }),
        Date,
        Object,
        Array,
        Math,
        isFinite
    };
    vm.runInNewContext(
        extractFunction(source.replace(/\/\*[\s\S]*?\*\/|\/\/[^\r\n]*/g, ''), 'handleCharacterDeath') + '\nthis.handle = handleCharacterDeath;',
        context
    );
    return { handle: context.handle, get commits() { return commits; } };
}

test('household death uses selected-year life state, not a member current deceased flag', () => {
    const household = {
        id: 'h1',
        members: [
            { characterId: 'deceased-in-1920', joinedYear: 1900, isHead: false },
            { characterId: 'dies-later', joinedYear: 1900, isHead: false }
        ],
        wealth: 900,
        economy: {}
    };
    const historicalMembers = [
        {
            characterId: 'deceased-in-1920',
            isDeceased: true,
            character: { id: 'deceased-in-1920', isDeceased: true }
        },
        {
            characterId: 'dies-later',
            isDeceased: false,
            character: { id: 'dies-later', isDeceased: true, deathYear: 1930 }
        }
    ];
    const harness = loadDeathHandler(household, historicalMembers);

    const result = harness.handle('deceased-in-1920', 1920);

    assert.equal(result.success, true);
    assert.equal(result.changed, false);
    assert.deepEqual(Array.from(result.closedHouseholds), []);
    assert.equal(household.economy.terminalWealthHistory, undefined);
    assert.equal(household.wealth, 900);
    assert.equal(harness.commits, 0);
});


test('household death cleanup does not end assignments that start after death', () => {
    const household = {
        id: 'h1',
        members: [
            { characterId: 'deceased-in-1920', joinedYear: 1900, isHead: false },
            { characterId: 'dies-later', joinedYear: 1900, isHead: false }
        ],
        wealth: 900,
        economy: {}
    };
    const historicalMembers = [
        { characterId: 'deceased-in-1920', isDeceased: true,
            character: { id: 'deceased-in-1920', isDeceased: true } },
        { characterId: 'dies-later', isDeceased: false,
            character: { id: 'dies-later', isDeceased: true, deathYear: 1930 } }
    ];
    const assignments = [
        { id: 'future', characterId: 'deceased-in-1920', startYear: '1925', endYear: null },
        { id: 'active', characterId: 'deceased-in-1920', startYear: '1910', endYear: null },
        { id: 'already-ended', characterId: 'deceased-in-1920', startYear: 1900, endYear: 1918 }
    ];
    const harness = loadDeathHandler(household, historicalMembers, assignments);

    const result = harness.handle('deceased-in-1920', 1920);

    assert.equal(result.success, true);
    assert.equal(assignments[0].endYear, null);
    assert.equal(assignments[1].endYear, 1920);
    assert.equal(assignments[2].endYear, 1918);
    assert.equal(harness.commits, 1);
});


test('corrected earlier death backdates only assignments ended by death', () => {
    const household = {
        id: 'h1',
        members: [{ characterId: 'deceased', joinedYear: 1900, isHead: false }],
        wealth: 900,
        economy: {}
    };
    const historicalMembers = [{
        characterId: 'deceased',
        isDeceased: true,
        character: { id: 'deceased', isDeceased: true }
    }];
    const assignments = [
        { id: 'death-ended', characterId: 'deceased', startYear: 1900, endYear: 1920, endReason: 'Holder died' },
        { id: 'removed-by-user', characterId: 'deceased', startYear: 1900, endYear: 1920, endReason: 'Holder removed' },
        { id: 'legacy-ambiguous', characterId: 'deceased', startYear: 1900, endYear: 1920, endReason: 'Holder died or was removed' },
        { id: 'ended-before-death', characterId: 'deceased', startYear: 1900, endYear: 1910, endReason: 'Holder died' },
        { id: 'future', characterId: 'deceased', startYear: 1925, endYear: null },
        { id: 'unknown-start-death-ended', characterId: 'deceased', endYear: 1920, endReason: 'Holder died' },
        { id: 'unknown-start-active', characterId: 'deceased', endYear: null }
    ];
    const harness = loadDeathHandler(household, historicalMembers, assignments);

    const result = harness.handle('deceased', 1915);

    assert.equal(result.success, true);
    assert.equal(assignments[0].endYear, 1915);
    assert.equal(assignments[0].endReason, 'Holder died');
    assert.equal(assignments[1].endYear, 1920);
    assert.equal(assignments[2].endYear, 1920);
    assert.equal(assignments[3].endYear, 1910);
    assert.equal(assignments[4].endYear, null);
    assert.equal(assignments[5].endYear, 1920);
    assert.equal(assignments[6].endYear, null);
});


test('current-year death may close an undated legacy household duty', () => {
    const household = {
        id: 'h-current',
        members: [{ characterId: 'deceased', joinedYear: 1900, isHead: false }],
        wealth: 900,
        economy: {}
    };
    const historicalMembers = [{
        characterId: 'deceased',
        isDeceased: true,
        character: { id: 'deceased', isDeceased: true }
    }];
    const assignments = [
        { id: 'undated-current-duty', characterId: 'deceased', endYear: null }
    ];
    const harness = loadDeathHandler(household, historicalMembers, assignments);

    const result = harness.handle('deceased', 1930);

    assert.equal(result.success, true);
    assert.equal(assignments[0].endYear, 1930);
    assert.equal(assignments[0].endReason, 'Holder died');
});
