'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const vm = require('node:vm');
const path = require('node:path');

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

function loadDeathHandler(records, failIds) {
    const calls = [];
    const source = fs.readFileSync(
        path.join(__dirname, '..', 'js', 'economy', 'employment-history.js'),
        'utf8'
    );
    const context = {
        validDate: value => typeof value === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(value),
        isoYearEnd: year => String(year).padStart(4, '0') + '-12-31',
        getHistory: () => records.map(record => Object.assign({}, record)),
        end: (characterId, employmentId, endDate, notes) => {
            calls.push({ characterId, employmentId, endDate, notes });
            return failIds && failIds.includes(employmentId)
                ? { success: false, reason: 'Injected employment write failure.' }
                : { success: true };
        },
        fail: (code, reason) => ({ success: false, code, reason })
    };
    vm.runInNewContext(
        extractFunction(source, 'handleCharacterDeath') +
        '\nthis.handle = handleCharacterDeath;',
        context
    );
    return { handle: context.handle, calls };
}

test('death cascade ends only employment active in the death year', () => {
    const harness = loadDeathHandler([
        { id: 'active', startDate: '1910-01-01', endDate: null },
        { id: 'future', startDate: '1925-01-01', endDate: null },
        { id: 'already-ended', startDate: '1900-01-01', endDate: '1918-06-30' },
        { id: 'future-end', startDate: '1910-01-01', endDate: '1930-12-31' }
    ]);
    const result = harness.handle('c1', { deathYear: 1920 });

    assert.equal(result.success, true);
    assert.equal(result.ended.length, 2);
    assert.equal(result.skipped.length, 2);
    assert.equal(harness.calls.length, 2);
    assert.equal(harness.calls[0].employmentId, 'active');
    assert.equal(harness.calls[0].endDate, '1920-12-31');
    assert.equal(harness.calls[1].employmentId, 'future-end');
    assert.equal(harness.calls[1].endDate, '1920-12-31');
});

test('death cascade reports malformed employment dates and failed writes', () => {
    const harness = loadDeathHandler([
        { id: 'bad-date', startDate: 'not-a-date', endDate: null },
        { id: 'failed-write', startDate: '1910-01-01', endDate: null }
    ], ['failed-write']);
    const result = harness.handle('c1', { deathYear: 1920 });

    assert.equal(result.success, false);
    assert.equal(result.code, 'EMPLOYMENT_DEATH_CASCADE_PARTIAL_FAILURE');
    assert.equal(result.errors.length, 2);
});

test('death cascade rejects invalid years without writing employment', () => {
    const harness = loadDeathHandler([
        { id: 'active', startDate: '1910-01-01', endDate: null }
    ]);
    const result = harness.handle('c1', { deathYear: 1920.5 });
    assert.equal(result.success, false);
    assert.equal(result.code, 'INVALID_YEAR');
    assert.equal(harness.calls.length, 0);
});

test('character death dispatch includes dated employment consequences', () => {
    const lifecycle = fs.readFileSync(
        path.join(__dirname, '..', 'js', 'character', 'character-lifecycle.js'),
        'utf8'
    );
    assert.match(lifecycle, /\['employment', window\.EmploymentHistory, 'handleCharacterDeath', \[characterId, \{ deathYear: year \}\]\]/);
});


test('BCE death safely skips representable CE employment intervals', () => {
    const harness = loadDeathHandler([
        { id: 'future-ce-job', startDate: '0001-01-01', endDate: null }
    ]);
    const result = harness.handle('c1', { deathYear: -50 });

    assert.equal(result.success, true);
    assert.equal(result.calendarLimited, true);
    assert.equal(result.ended.length, 0);
    assert.equal(result.skipped.length, 1);
    assert.equal(result.skipped[0], 'future-ce-job');
    assert.equal(result.errors.length, 0);
    assert.equal(harness.calls.length, 0);
});
