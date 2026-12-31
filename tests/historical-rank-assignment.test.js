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

test('rank assignment historical projection respects assigned and dated deprecation years', () => {
    const source = fs.readFileSync(
        path.join(__dirname, '..', 'js', 'ranks', 'rank-queries.js'),
        'utf8'
    );
    const character = {
        id: 'c1',
        rankAssignments: [
            { rankId: 'old-rank', assignedYear: 1900, isDeprecated: true, deprecatedYear: 1920, order: 1 },
            { rankId: 'future-rank', assignedYear: 1930, isDeprecated: false, order: 2 },
            { rankId: 'legacy-rank', assignedYear: 1880, isDeprecated: true, deprecatedYear: null, order: 3 }
        ]
    };
    const context = {
        _hasId: value => typeof value === 'string' && value.length > 0,
        _readCharacter: id => id === character.id ? character : null
    };
    vm.runInNewContext(
        extractFunction(source, 'getRankAssignmentsForCharacterAtYear') +
        '\nthis.query = getRankAssignmentsForCharacterAtYear;',
        context
    );

    const before = context.query('c1', 1919);
    assert.equal(before.length, 1);
    assert.equal(before[0].rankId, 'old-rank');
    assert.equal(before[0].isDeprecated, false);
    assert.equal(before[0].snapshotYear, 1919);

    const effectiveEndYear = context.query('c1', 1920);
    assert.equal(effectiveEndYear.length, 1);
    assert.equal(effectiveEndYear[0].rankId, 'old-rank');

    assert.equal(context.query('c1', 1921).length, 0);
    const withUnknownLegacy = context.query('c1', 1921, true);
    assert.equal(withUnknownLegacy.length, 1);
    assert.equal(withUnknownLegacy[0].rankId, 'legacy-rank');
    assert.equal(withUnknownLegacy[0].historicalStatusUnknown, true);
});

test('rank deprecation records its effective year and death cascades pass the death year', () => {
    const commands = fs.readFileSync(
        path.join(__dirname, '..', 'js', 'character', 'character-commands.js'),
        'utf8'
    );
    const ranks = fs.readFileSync(
        path.join(__dirname, '..', 'js', 'ranks', 'rank-commands.js'),
        'utf8'
    );
    const state = fs.readFileSync(
        path.join(__dirname, '..', 'js', 'character', 'character-state.js'),
        'utf8'
    );

    assert.match(commands, /current\.deprecatedYear = effectiveYear/);
    assert.match(ranks, /deprecateRankAssignment\(characterId, a\.rankId, \{\s*effectiveYear: deathYear/);
    assert.match(state, /deprecatedYear: _isMissing\(a\.deprecatedYear\) \? null : a\.deprecatedYear/);
});


test('death-triggered rank deprecation skips assignments created after the death year', () => {
    const source = fs.readFileSync(
        path.join(__dirname, '..', 'js', 'ranks', 'rank-commands.js'),
        'utf8'
    );
    const assignments = [
        { rankId: 'old', assignedYear: 1900, isDeprecated: false },
        { rankId: 'later', assignedYear: 1925, isDeprecated: false }
    ];
    const deprecated = [];
    const context = {
        _hasId: value => typeof value === 'string' && value.length > 0,
        _getCharacterProjection: () => ({ rankAssignments: assignments }),
        RS: { getRank: () => ({ deprecateOnDeath: true, numbered: false }) },
        deprecateRankAssignment: (characterId, rankId, options) => {
            deprecated.push({ rankId, year: options.effectiveYear });
            return { success: true };
        },
        _ok: data => Object.assign({ success: true }, data || {}),
        _fail: reason => ({ success: false, reason }),
        _isValidYearOrMissing: value => value === undefined || value === null ||
            (typeof value === 'number' && Number.isInteger(value) && value >= 1),
        _resolveYear: value => value,
        window: { getCurrentYear: () => 1930 },
        renumberRankHolders: () => ({ success: true, fixedCount: 0 })
    };
    vm.runInNewContext(
        extractFunction(source, 'deprecateRanksOnDeath') +
        '\nthis.run = deprecateRanksOnDeath;',
        context
    );

    const result = context.run('c1', { deathYear: 1920 });
    assert.equal(result.success, true);
    assert.equal(deprecated.length, 1);
    assert.equal(deprecated[0].rankId, 'old');
    assert.equal(deprecated[0].year, 1920);
});

test('rank assignment cannot be deprecated before its assigned year', () => {
    const commands = fs.readFileSync(
        path.join(__dirname, '..', 'js', 'character', 'character-commands.js'),
        'utf8'
    );
    assert.match(commands, /current\.assignedYear > effectiveYear/);
    assert.match(commands, /cannot be deprecated before its assignedYear/);
});
