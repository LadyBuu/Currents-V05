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

function loadDeathHandler(places) {
    const source = fs.readFileSync(
        path.join(__dirname, '..', 'js', 'location', 'location-commands.js'),
        'utf8'
    );
    let commits = 0;
    let dirtyMarks = 0;
    const context = {
        window: {
            isValidYear: year => Number.isInteger(year) && year >= -10000 && year <= 9999,
            getCurrentYear: () => 1930,
            markDataDirty() { dirtyMarks++; }
        },
        LS: {
            getAllPlaceIds: () => places.map(place => place.id),
            _getPlaceCanonical: id => places.find(place => place.id === id) || null
        },
        _validId: value => typeof value === 'string' && value.length > 0,
        _fail: reason => ({ success: false, reason }),
        _ok: data => Object.assign({ success: true }, data),
        _commit() { commits++; },
        Date,
        Number,
        Array,
        Object
    };
    vm.runInNewContext(
        extractFunction(source, 'handleCharacterDeath') +
        '\nthis.handle = handleCharacterDeath;',
        context
    );
    return {
        handle: context.handle,
        get commits() { return commits; },
        get dirtyMarks() { return dirtyMarks; }
    };
}

test('corrected earlier death backdates only death-ended leader terms and preserves later active term', () => {
    const place = {
        id: 'town',
        leaderId: 'c1',
        leaderAssignments: [
            { id: 'death-ended', characterId: 'c1', isActive: false, startYear: 1900, endYear: 1930, endReason: 'death' },
            { id: 'user-ended', characterId: 'c1', isActive: false, startYear: 1900, endYear: 1930, endReason: 'resigned' },
            { id: 'unknown-start', characterId: 'c1', isActive: false, endYear: 1930, endReason: 'death' },
            { id: 'post-resurrection', characterId: 'c1', isActive: true, startYear: 1925, endYear: null }
        ]
    };
    const harness = loadDeathHandler([place]);

    const result = harness.handle('c1', 1920);

    assert.equal(result.success, true);
    assert.equal(place.leaderAssignments[0].endYear, 1920);
    assert.equal(place.leaderAssignments[0].endReason, 'death');
    assert.equal(place.leaderAssignments[1].endYear, 1930);
    assert.equal(place.leaderAssignments[2].endYear, 1930);
    assert.equal(place.leaderAssignments[3].endYear, null);
    assert.equal(place.leaderAssignments[3].isActive, true);
    assert.equal(place.leaderId, 'c1');
    assert.equal(harness.commits, 1);
    assert.equal(harness.dirtyMarks, 1);
});

test('BCE death ends only leader terms that began by the death year', () => {
    const place = {
        id: 'ancient-town',
        leaderId: 'c1',
        leaderAssignments: [
            { id: 'active-before', characterId: 'c1', isActive: true, startYear: -150, endYear: null },
            { id: 'after-death', characterId: 'c1', isActive: true, startYear: -50, endYear: null }
        ]
    };
    const harness = loadDeathHandler([place]);

    const result = harness.handle('c1', -100);

    assert.equal(result.success, true);
    assert.equal(place.leaderAssignments[0].isActive, false);
    assert.equal(place.leaderAssignments[0].endYear, -100);
    assert.equal(place.leaderAssignments[0].endReason, 'death');
    assert.equal(place.leaderAssignments[1].isActive, true);
    assert.equal(place.leaderAssignments[1].endYear, null);
    assert.equal(place.leaderId, 'c1');
    assert.equal(harness.commits, 1);
});


test('historical location death leaves an undated active leader term untouched', () => {
    const place = {
        id: 'undated-place',
        leaderId: 'c1',
        leaderAssignments: [{ id: 'undated', characterId: 'c1', isActive: true, endYear: null }]
    };
    const harness = loadDeathHandler([place]);

    const result = harness.handle('c1', 1920);

    assert.equal(result.success, true);
    assert.equal(place.leaderAssignments[0].isActive, true);
    assert.equal(place.leaderAssignments[0].endYear, null);
    assert.equal(place.leaderId, 'c1');
    assert.equal(harness.commits, 0);
});

test('current-year location death may close an undated active leader term', () => {
    const place = {
        id: 'current-place',
        leaderId: 'c1',
        leaderAssignments: [{ id: 'undated', characterId: 'c1', isActive: true, endYear: null }]
    };
    const harness = loadDeathHandler([place]);

    const result = harness.handle('c1', 1930);

    assert.equal(result.success, true);
    assert.equal(place.leaderAssignments[0].isActive, false);
    assert.equal(place.leaderAssignments[0].endYear, 1930);
    assert.equal(place.leaderId, null);
    assert.equal(harness.commits, 1);
});


test('source-keyed location death correction only backdates the matching leader-term death effect', () => {
    const place = {
        id: 'town',
        leaderId: null,
        leaderAssignments: [
            { id: 'matching-life', characterId: 'c1', isActive: false, startYear: 1900, endYear: 1930, endReason: 'death', endSourceEventId: 'death:c1:life-1' },
            { id: 'other-life', characterId: 'c1', isActive: false, startYear: 1900, endYear: 1930, endReason: 'death', endSourceEventId: 'death:c1:life-2' },
            { id: 'legacy', characterId: 'c1', isActive: false, startYear: 1900, endYear: 1930, endReason: 'death' }
        ]
    };
    const harness = loadDeathHandler([place]);
    const result = harness.handle('c1', 1920, 'death:c1:life-1');

    assert.equal(result.success, true);
    assert.equal(place.leaderAssignments[0].endYear, 1920);
    assert.equal(place.leaderAssignments[1].endYear, 1930);
    assert.equal(place.leaderAssignments[2].endYear, 1930);
    assert.equal(harness.commits, 1);
});

test('new location death endings retain their source event identity', () => {
    const place = {
        id: 'town',
        leaderId: 'c1',
        leaderAssignments: [
            { id: 'active', characterId: 'c1', isActive: true, startYear: 1900, endYear: null }
        ]
    };
    const harness = loadDeathHandler([place]);
    const result = harness.handle('c1', 1920, 'death:c1:life-1');

    assert.equal(result.success, true);
    assert.equal(place.leaderAssignments[0].endSourceEventId, 'death:c1:life-1');
    assert.equal(place.leaderAssignments[0].endYear, 1920);
});


test('source-keyed location death correction only backdates the matching leader-term death effect', () => {
    const place = { id: 'town', leaderId: null, leaderAssignments: [
        { id: 'matching-life', characterId: 'c1', isActive: false, startYear: 1900, endYear: 1930, endReason: 'death', endSourceEventId: 'death:c1:life-1' },
        { id: 'other-life', characterId: 'c1', isActive: false, startYear: 1900, endYear: 1930, endReason: 'death', endSourceEventId: 'death:c1:life-2' },
        { id: 'legacy', characterId: 'c1', isActive: false, startYear: 1900, endYear: 1930, endReason: 'death' }
    ]};
    const harness = loadDeathHandler([place]);
    const result = harness.handle('c1', 1920, 'death:c1:life-1');
    assert.equal(result.success, true);
    assert.equal(place.leaderAssignments[0].endYear, 1920);
    assert.equal(place.leaderAssignments[1].endYear, 1930);
    assert.equal(place.leaderAssignments[2].endYear, 1930);
    assert.equal(harness.commits, 1);
});

test('new location death endings retain their source event identity', () => {
    const place = { id: 'town', leaderId: 'c1', leaderAssignments: [
        { id: 'active', characterId: 'c1', isActive: true, startYear: 1900, endYear: null }
    ]};
    const harness = loadDeathHandler([place]);
    const result = harness.handle('c1', 1920, 'death:c1:life-1');
    assert.equal(result.success, true);
    assert.equal(place.leaderAssignments[0].endSourceEventId, 'death:c1:life-1');
    assert.equal(place.leaderAssignments[0].endYear, 1920);
});


test('legacy location death retries cannot backdate a leader term ended by a keyed death', () => {
    const place = {
        id: 'town', leaderId: null,
        leaderAssignments: [
            { id: 'keyed', characterId: 'c1', isActive: false, startYear: 1900, endYear: 1930, endReason: 'death', endSourceEventId: 'death:c1:life-1' },
            { id: 'legacy', characterId: 'c1', isActive: false, startYear: 1900, endYear: 1930, endReason: 'death' }
        ]
    };
    const harness = loadDeathHandler([place]);
    const result = harness.handle('c1', 1920, null);
    assert.equal(result.success, true);
    assert.equal(place.leaderAssignments[0].endYear, 1930);
    assert.equal(place.leaderAssignments[1].endYear, 1920);
    assert.equal(harness.commits, 1);
});
