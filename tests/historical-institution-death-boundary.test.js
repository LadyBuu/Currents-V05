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

test('location death cleanup preserves a leader term that starts after death', () => {
    const source = fs.readFileSync(
        path.join(__dirname, '..', 'js', 'location', 'location-commands.js'), 'utf8'
    );
    const places = [
        { id: 'old-term', leaderAssignments: [
            { characterId: 'c1', startYear: 1910, endYear: null, isActive: true }
        ] },
        { id: 'later-term', leaderAssignments: [
            { characterId: 'c1', startYear: '1925', endYear: null, isActive: true }
        ] }
    ];
    let dirty = 0;
    const context = {
        window: {
            isValidYear: year => Number.isInteger(year) && year > 0,
            getCurrentYear: () => 1930,
            markDataDirty: () => { dirty++; }
        },
        LS: {
            getAllPlaceIds: () => places.map(place => place.id),
            _getPlaceCanonical: id => places.find(place => place.id === id)
        },
        _validId: id => typeof id === 'string' && !!id,
        _fail: reason => ({ success: false, reason }),
        _ok: data => Object.assign({ success: true }, data),
        _commit() {},
        Date
    };
    vm.runInNewContext(
        extractFunction(source, 'handleCharacterDeath') + '\nthis.handle = handleCharacterDeath;',
        context
    );

    const result = context.handle('c1', 1920);

    assert.equal(result.success, true);
    assert.deepEqual(Array.from(result.affectedPlaceIds), ['old-term']);
    assert.equal(places[0].leaderAssignments[0].endYear, 1920);
    assert.equal(places[1].leaderAssignments[0].isActive, true);
    assert.equal(places[1].leaderAssignments[0].endYear, null);
    assert.equal(dirty, 1);
});

test('religion death cleanup preserves a leader term appointed after death', () => {
    const source = fs.readFileSync(
        path.join(__dirname, '..', 'js', 'religion', 'religion-commands.js'), 'utf8'
    );
    const religions = [
        { id: 'old-term', leader: { characterId: 'c1', startYear: 1910 } },
        { id: 'later-term', leader: { characterId: 'c1', startYear: '1925' } }
    ];
    const calls = [];
    const context = {
        window: { masterData: { data: { religions } } },
        _getCurrentYear: () => 1930,
        _deny: reason => ({ success: false, reason }),
        _state: () => ({
            _getReligionCanonical: id => religions.find(religion => religion.id === id) || null,
            _updateReligion: (id, candidate) => {
                const religion = religions.find(item => item.id === id);
                if (religion) Object.assign(religion, candidate);
                return candidate;
            }
        }),
        _clone: value => JSON.parse(JSON.stringify(value)),
        _commit() {},
        endReligionLeaderTerm: (id, characterId, year) => {
            calls.push([id, characterId, year]);
            return { success: true };
        },
        Number,
        Array,
        Object,
        Date
    };
    vm.runInNewContext(
        extractFunction(source, 'handleCharacterDeath') + '\nthis.handle = handleCharacterDeath;',
        context
    );

    const result = context.handle('c1', 1920);

    assert.equal(result.success, true);
    assert.deepEqual(calls, [['old-term', 'c1', 1920]]);
});
