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
            else if (ch === '\\') escaped = true;
            else if (ch === quote) quote = null;
            continue;
        }
        if (ch === "'" || ch === '"' || ch === '`') { quote = ch; continue; }
        if (ch === '{') depth++;
        if (ch === '}' && --depth === 0) return source.slice(start, i + 1);
    }
    throw new Error('Unclosed function: ' + name);
}

function loadOccupancy(initial) {
    const events = [];
    let nextId = 0;
    const window = { masterData: { data: { residenceOccupancies: initial.map(item => ({ ...item })) } } };
    const context = {
        window,
        _occupancyStore: () => window.masterData.data,
        _migrateLegacyOccupancy() {},
        _resolveYear: value => Number.isInteger(value) ? value : null,
        _ok: data => ({ success: true, data }),
        _fail: (code, reason) => ({ success: false, code, reason }),
        _commit: (type, payload) => events.push({ type, payload }),
        _generateId: prefix => prefix + '-' + (++nextId),
        Date
    };
    const source = fs.readFileSync(
        path.join(__dirname, '..', 'js', 'households', 'residence-system.js'),
        'utf8'
    );
    vm.runInNewContext(
        extractFunction(source, 'endOccupancy') + '\n' +
        extractFunction(source, 'reopenOccupancyAfterResurrection') +
        '\nthis.endOccupancy = endOccupancy;' +
        '\nthis.reopenOccupancyAfterResurrection = reopenOccupancyAfterResurrection;',
        context
    );
    return {
        endOccupancy: context.endOccupancy,
        reopen: context.reopenOccupancyAfterResurrection,
        records: window.masterData.data.residenceOccupancies,
        events
    };
}

function occupancy(overrides = {}) {
    return Object.assign({
        id: 'occupancy-a',
        residenceId: 'residence-a',
        unitId: 'unit-a',
        occupantType: 'household',
        occupantId: 'household-a',
        startYear: 1900,
        endYear: null
    }, overrides);
}

test('death-ended occupancy can be corrected only by the same source event', () => {
    const harness = loadOccupancy([occupancy()]);
    const first = harness.endOccupancy(
        'occupancy-a', 1920, 'Last household member died',
        { sourceEventId: 'death:character-a:life-1' }
    );
    const corrected = harness.endOccupancy(
        'occupancy-a', 1918, 'Last household member died',
        { sourceEventId: 'death:character-a:life-1' }
    );

    assert.equal(first.success, true);
    assert.equal(corrected.success, true);
    assert.equal(corrected.data.corrected, true);
    assert.equal(harness.records[0].endYear, 1918);
    assert.equal(harness.records[0].endSourceEventId, 'death:character-a:life-1');
});

test('manual occupancy endings cannot be rewritten as death consequences', () => {
    const harness = loadOccupancy([occupancy({
        endYear: 1915,
        endReason: 'Household moved',
        endSource: 'manual'
    })]);
    const result = harness.endOccupancy(
        'occupancy-a', 1910, 'Death',
        { sourceEventId: 'death:character-a:life-1' }
    );

    assert.equal(result.success, false);
    assert.equal(result.code, 'ALREADY_ENDED');
    assert.equal(harness.records[0].endYear, 1915);
    assert.equal(harness.records[0].endReason, 'Household moved');
});

test('resurrection creates a new occupancy episode and leaves the death interval intact', () => {
    const harness = loadOccupancy([occupancy({
        endYear: 1910,
        endReason: 'Last household member died',
        endSource: 'character_death',
        endSourceEventId: 'death:character-a:life-1'
    })]);
    const reopened = harness.reopen(
        'occupancy-a', 1920,
        'death:character-a:life-1',
        'resurrection:character-a:life-2'
    );
    const retry = harness.reopen(
        'occupancy-a', 1920,
        'death:character-a:life-1',
        'resurrection:character-a:life-2'
    );

    assert.equal(reopened.success, true);
    assert.equal(reopened.data.startYear, 1920);
    assert.equal(reopened.data.endYear, null);
    assert.equal(reopened.data.reopensOccupancyId, 'occupancy-a');
    assert.equal(retry.success, true);
    assert.equal(retry.data.alreadyApplied, true);
    assert.equal(harness.records.length, 2);
    assert.equal(harness.records[0].endYear, 1910);
});

test('resurrection cannot reopen an occupancy ended by a different death event', () => {
    const harness = loadOccupancy([occupancy({
        endYear: 1910,
        endSource: 'character_death',
        endSourceEventId: 'death:character-a:life-1'
    })]);
    const result = harness.reopen(
        'occupancy-a', 1920,
        'death:character-a:life-2',
        'resurrection:character-a:life-3'
    );

    assert.equal(result.success, false);
    assert.equal(result.code, 'DEATH_SOURCE_MISMATCH');
    assert.equal(harness.records.length, 1);
});

test('resurrection refuses to overlap another occupancy episode in the same unit', () => {
    const harness = loadOccupancy([
        occupancy({
            endYear: 1910,
            endSource: 'character_death',
            endSourceEventId: 'death:character-a:life-1'
        }),
        occupancy({
            id: 'occupancy-b',
            occupantId: 'household-b',
            startYear: 1915,
            endYear: null
        })
    ]);
    const result = harness.reopen(
        'occupancy-a', 1920,
        'death:character-a:life-1',
        'resurrection:character-a:life-2'
    );

    assert.equal(result.success, false);
    assert.equal(result.code, 'OCCUPANCY_EPISODE_CONFLICT');
    assert.equal(harness.records.length, 2);
});

test('death-year correction cannot move an occupancy end past its resurrection episode', () => {
    const harness = loadOccupancy([
        occupancy({
            endYear: 1910,
            endSource: 'character_death',
            endSourceEventId: 'death:character-a:life-1'
        }),
        occupancy({
            id: 'occupancy-resurrected',
            startYear: 1920,
            endYear: null,
            source: 'character_resurrection',
            sourceEventId: 'resurrection:character-a:life-2',
            reopensOccupancyId: 'occupancy-a'
        })
    ]);
    const result = harness.endOccupancy(
        'occupancy-a', 1925, 'Last household member died',
        { sourceEventId: 'death:character-a:life-1' }
    );

    assert.equal(result.success, false);
    assert.equal(result.code, 'OCCUPANCY_CORRECTION_CONFLICT');
    assert.equal(harness.records[0].endYear, 1910);
});


test('residence public API exposes the resurrection occupancy command', () => {
    const source = fs.readFileSync(
        path.join(__dirname, '..', 'js', 'households', 'residence-system.js'),
        'utf8'
    );
    assert.match(source, /reopenOccupancyAfterResurrection:\\s*reopenOccupancyAfterResurrection/);
});
