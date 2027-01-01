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

function loadReligionLeaderQuery(religion) {
    const source = fs.readFileSync(
        path.join(__dirname, '..', 'js', 'religion', 'religion-queries.js'),
        'utf8'
    );
    const context = {
        window: {
            isValidYear: year => Number.isInteger(year) && year >= -10000 && year <= 9999
        },
        getReligion: id => id === religion.id ? religion : null,
        _clone: value => JSON.parse(JSON.stringify(value)),
        Number,
        Array,
        Object
    };
    vm.runInNewContext(
        extractFunction(source, 'getReligionLeaderAtYear') +
        '\\nthis.query = getReligionLeaderAtYear;',
        context
    );
    return context.query;
}

test('religious leader projection resolves dated terms before and after death', () => {
    const religion = {
        id: 'faith',
        leaderHistory: [{
            characterId: 'old-leader',
            characterName: 'Old Leader',
            title: 'Patriarch',
            startYear: 1900,
            endYear: 1920,
            isActive: false,
            notes: 'Leader died'
        }],
        leader: {
            characterId: 'new-leader',
            characterName: 'New Leader',
            title: 'Archpriest',
            startYear: 1925,
            endYear: null,
            isActive: true
        }
    };
    const query = loadReligionLeaderQuery(religion);

    const beforeDeath = query('faith', 1910);
    assert.equal(beforeDeath.known, true);
    assert.equal(beforeDeath.leader.characterId, 'old-leader');
    assert.equal(beforeDeath.leader.title, 'Patriarch');

    const afterDeath = query('faith', 1922);
    assert.equal(afterDeath.known, true);
    assert.equal(afterDeath.leader, null);

    const afterNewAppointment = query('faith', 1930);
    assert.equal(afterNewAppointment.known, true);
    assert.equal(afterNewAppointment.leader.characterId, 'new-leader');
    assert.equal(afterNewAppointment.leader.isCurrent, true);
});

test('religious leader projection supports BCE boundaries and unknown earlier history', () => {
    const religion = {
        id: 'ancient-faith',
        leaderHistory: [{
            characterId: 'ancient-leader',
            characterName: 'Ancient Leader',
            title: 'High Priest',
            startYear: -150,
            endYear: -100,
            isActive: false,
            notes: 'Leader died'
        }],
        leader: null
    };
    const query = loadReligionLeaderQuery(religion);

    const duringTerm = query('ancient-faith', -120);
    assert.equal(duringTerm.known, true);
    assert.equal(duringTerm.leader.characterId, 'ancient-leader');

    const afterTerm = query('ancient-faith', -100);
    assert.equal(afterTerm.known, true);
    assert.equal(afterTerm.leader, null);

    const beforeKnownHistory = query('ancient-faith', -200);
    assert.equal(beforeKnownHistory.known, false);
    assert.equal(beforeKnownHistory.leader, null);
});

test('religious leader projection does not guess an undated current appointment', () => {
    const religion = {
        id: 'undated-faith',
        leaderHistory: [],
        leader: {
            characterId: 'undated-leader',
            characterName: 'Undated Leader',
            title: 'Leader',
            isActive: true
        }
    };
    const query = loadReligionLeaderQuery(religion);

    const result = query('undated-faith', 1930);

    assert.equal(result.known, false);
    assert.equal(result.leader, null);
});
