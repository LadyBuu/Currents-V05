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

function loadDeathHandler(religions) {
    const source = fs.readFileSync(
        path.join(__dirname, '..', 'js', 'religion', 'religion-commands.js'),
        'utf8'
    );
    const calls = [];
    const commits = [];
    const context = {
        window: {
            isValidYear: year => Number.isInteger(year) && year >= -10000 && year <= 9999,
            masterData: { data: { religions } }
        },
        _getCurrentYear: () => 1930,
        _deny: reason => ({ success: false, reason }),
        _state: () => ({
            _getReligionCanonical: id => religions.find(religion => religion.id === id) || null,
            _updateReligion: (id, candidate) => {
                const index = religions.findIndex(religion => religion.id === id);
                if (index >= 0) Object.assign(religions[index], candidate);
                return candidate;
            }
        }),
        _clone: value => JSON.parse(JSON.stringify(value)),
        _commit: (type, candidate) => commits.push({ type, candidate }),
        endReligionLeaderTerm: (religionId, characterId, year, reason) => {
            calls.push({ religionId, characterId, year, reason });
            return { success: true };
        },
        Number,
        Array,
        Object,
        Date
    };
    vm.runInNewContext(
        extractFunction(source, 'handleCharacterDeath') +
        '\nthis.handle = handleCharacterDeath;',
        context
    );
    return { handle: context.handle, calls };
}

test('religious leadership death cleanup accepts BCE years and preserves later appointments', () => {
    const harness = loadDeathHandler([
        { id: 'old-faith', leader: { characterId: 'c1', startYear: -150 } },
        { id: 'later-faith', leader: { characterId: 'c1', startYear: -50 } }
    ]);

    const result = harness.handle('c1', -100);

    assert.equal(result.success, true);
    assert.deepEqual(harness.calls, [{
        religionId: 'old-faith',
        characterId: 'c1',
        year: -100,
        reason: 'Leader died'
    }]);
});

test('religious leadership death cleanup rejects years outside the world calendar', () => {
    const harness = loadDeathHandler([
        { id: 'faith', leader: { characterId: 'c1', startYear: -150 } }
    ]);

    const result = harness.handle('c1', -10001);

    assert.equal(result.success, false);
    assert.equal(harness.calls.length, 0);
});


test('religious death correction backdates only explicit death-ended leadership history', () => {
    const religion = {
        id: 'old-faith',
        leader: null,
        leaderHistory: [
            { characterId: 'c1', startYear: 1900, endYear: 1930, notes: 'Leader died' },
            { characterId: 'c1', startYear: 1900, endYear: 1930, notes: 'Leader removed' },
            { characterId: 'c1', startYear: 1925, endYear: 1930, notes: 'Leader died' },
            { characterId: 'c2', startYear: 1900, endYear: 1930, notes: 'Leader died' }
        ]
    };
    const harness = loadDeathHandler([religion]);

    const result = harness.handle('c1', 1920);

    assert.equal(result.success, true);
    assert.equal(religion.leaderHistory[0].endYear, 1920);
    assert.equal(religion.leaderHistory[1].endYear, 1930);
    assert.equal(religion.leaderHistory[2].endYear, 1930);
    assert.equal(religion.leaderHistory[3].endYear, 1930);
    assert.equal(result.correctedHistory.length, 1);
    assert.equal(harness.calls.length, 0);
});

test('religious death correction does not rewrite legacy or unknown-start leader history', () => {
    const religion = {
        id: 'legacy-faith',
        leader: null,
        leaderHistory: [
            { characterId: 'c1', endYear: 1930, notes: 'Leader died' },
            { characterId: 'c1', startYear: 1900, endYear: 1930, notes: 'Leader died or was removed' }
        ]
    };
    const harness = loadDeathHandler([religion]);

    const result = harness.handle('c1', 1920);

    assert.equal(result.success, true);
    assert.equal(religion.leaderHistory[0].endYear, 1930);
    assert.equal(religion.leaderHistory[1].endYear, 1930);
    assert.equal(result.correctedHistory.length, 0);
});


test('historical religious death does not end an undated legacy leader term', () => {
    const harness = loadDeathHandler([
        { id: 'undated-faith', leader: { characterId: 'c1' } }
    ]);

    const result = harness.handle('c1', 1920);

    assert.equal(result.success, true);
    assert.equal(harness.calls.length, 0);
});
