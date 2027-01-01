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
    assert.match(commands, /deprecatedReason: typeof input\.deprecatedReason === 'string'/);
    assert.match(ranks, /deprecateRankAssignment\(characterId, a\.rankId, \{\s*effectiveYear: deathYear/);
    assert.match(state, /deprecatedYear: _isMissing\(a\.deprecatedYear\) \? null : a\.deprecatedYear/);
    assert.match(state, /deprecatedReason: typeof a\.deprecatedReason === 'string'/);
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


test('death correction backdates only rank deprecations explicitly caused by death', () => {
    const source = fs.readFileSync(
        path.join(__dirname, '..', 'js', 'ranks', 'rank-commands.js'),
        'utf8'
    );
    const assignments = [
        { rankId: 'death-rank', assignedYear: 1900, isDeprecated: true, deprecatedYear: 1930, deprecatedReason: 'death' },
        { rankId: 'manual-rank', assignedYear: 1900, isDeprecated: true, deprecatedYear: 1930, deprecatedReason: null },
        { rankId: 'future-rank', assignedYear: 1925, isDeprecated: false }
    ];
    const calls = [];
    const context = {
        _hasId: value => typeof value === 'string' && value.length > 0,
        _getCharacterProjection: () => ({ rankAssignments: assignments }),
        RS: { getRank: () => ({ deprecateOnDeath: true, numbered: false }) },
        deprecateRankAssignment: (characterId, rankId, options) => {
            calls.push({ rankId, year: options.effectiveYear, reason: options.reason });
            return { success: true, corrected: true };
        },
        _ok: data => Object.assign({ success: true }, data || {}),
        _fail: reason => ({ success: false, reason }),
        _isValidYearOrMissing: value => value === undefined || value === null ||
            (typeof value === 'number' && Number.isInteger(value) && value >= 1),
        _resolveYear: value => value,
        window: { getCurrentYear: () => 1940 },
        renumberRankHolders: () => ({ success: true, fixedCount: 0 })
    };
    vm.runInNewContext(
        extractFunction(source, 'deprecateRanksOnDeath') +
        '\nthis.run = deprecateRanksOnDeath;',
        context
    );

    const result = context.run('c1', { deathYear: 1920 });

    assert.equal(result.success, true);
    assert.deepEqual(calls, [{ rankId: 'death-rank', year: 1920, reason: 'death' }]);
    assert.deepEqual(Array.from(result.corrected), ['death-rank']);
    assert.equal(result.errors.length, 0);
});

test('rank death cascade reports assignment and renumber failures instead of hiding them', () => {
    const source = fs.readFileSync(
        path.join(__dirname, '..', 'js', 'ranks', 'rank-commands.js'),
        'utf8'
    );
    const assignments = [
        { rankId: 'missing-rank', assignedYear: 1900, isDeprecated: false }
    ];
    const context = {
        _hasId: value => typeof value === 'string' && value.length > 0,
        _getCharacterProjection: () => ({ rankAssignments: assignments }),
        RS: { getRank: () => null },
        deprecateRankAssignment: () => ({ success: true }),
        _ok: data => Object.assign({ success: true }, data || {}),
        _fail: reason => ({ success: false, reason }),
        _isValidYearOrMissing: value => value === undefined || value === null ||
            (typeof value === 'number' && Number.isInteger(value) && value >= 1),
        _resolveYear: value => value,
        window: { getCurrentYear: () => 1940 },
        renumberRankHolders: () => ({ success: true, fixedCount: 0 })
    };
    vm.runInNewContext(
        extractFunction(source, 'deprecateRanksOnDeath') +
        '\nthis.run = deprecateRanksOnDeath;',
        context
    );

    const result = context.run('c1', { deathYear: 1920 });

    assert.equal(result.success, false);
    assert.equal(result.code, 'RANK_DEATH_CASCADE_PARTIAL_FAILURE');
    assert.equal(result.errors.length, 1);
    assert.equal(result.errors[0].rankId, 'missing-rank');
});

test('character rank commands persist death reason and allow only an earlier death correction', () => {
    const source = fs.readFileSync(
        path.join(__dirname, '..', 'js', 'character', 'character-commands.js'),
        'utf8'
    );
    const character = {
        id: 'c1',
        activeRankId: null,
        rankAssignments: [{
            rankId: 'rank-a',
            assignedYear: 1900,
            isActive: false,
            isDeprecated: true,
            deprecatedYear: 1930,
            deprecatedReason: 'death'
        }]
    };
    const context = {
        _hasId: value => typeof value === 'string' && value.length > 0,
        _isMissing: value => value === undefined || value === null,
        _normaliseNumberInfo: value => value || null,
        _isValidYearOrMissing: value => Number.isInteger(value) && value >= -10000 && value <= 9999,
        CS: { getLiveCharacterForMutation: () => character },
        _findRankAssignmentIndex: (items, rankId) => items.findIndex(item => item && item.rankId === rankId),
        _writeRankAssignments: (id, items, preferred) => {
            character.rankAssignments = items;
            character.activeRankId = preferred;
            return { success: true, activeRankId: preferred, activeRankNumber: null };
        },
        _ok: data => Object.assign({ success: true }, data || {}),
        _fail: reason => ({ success: false, reason })
    };
    vm.runInNewContext(
        extractFunction(source, '_normaliseRankAssignment') +
        '\n' + extractFunction(source, 'deprecateRankAssignment') +
        '\nthis.run = deprecateRankAssignment;',
        context
    );

    const result = context.run('c1', 'rank-a', { effectiveYear: 1920, reason: 'death' });

    assert.equal(result.success, true);
    assert.equal(result.corrected, true);
    assert.equal(character.rankAssignments[0].deprecatedYear, 1920);
    assert.equal(character.rankAssignments[0].deprecatedReason, 'death');
});


test('manual or undated legacy rank deprecations are not backdated by a death', () => {
    const source = fs.readFileSync(
        path.join(__dirname, '..', 'js', 'character', 'character-commands.js'),
        'utf8'
    );
    const character = {
        id: 'c1',
        activeRankId: null,
        rankAssignments: [{
            rankId: 'manual-rank',
            assignedYear: 1900,
            isActive: false,
            isDeprecated: true,
            deprecatedYear: 1930,
            deprecatedReason: null
        }]
    };
    const context = {
        _hasId: value => typeof value === 'string' && value.length > 0,
        _isMissing: value => value === undefined || value === null,
        _normaliseNumberInfo: value => value || null,
        _isValidYearOrMissing: value => Number.isInteger(value) && value >= -10000 && value <= 9999,
        CS: { getLiveCharacterForMutation: () => character },
        _findRankAssignmentIndex: (items, rankId) => items.findIndex(item => item && item.rankId === rankId),
        _writeRankAssignments: () => { throw new Error('manual deprecation must not be rewritten'); },
        _ok: data => Object.assign({ success: true }, data || {}),
        _fail: reason => ({ success: false, reason })
    };
    vm.runInNewContext(
        extractFunction(source, '_normaliseRankAssignment') +
        '\n' + extractFunction(source, 'deprecateRankAssignment') +
        '\nthis.run = deprecateRankAssignment;',
        context
    );

    const result = context.run('c1', 'manual-rank', { effectiveYear: 1920, reason: 'death' });

    assert.equal(result.success, true);
    assert.equal(result.unchanged, true);
    assert.equal(character.rankAssignments[0].deprecatedYear, 1930);
});


test('rank death cleanup accepts numeric-string assignment years and fails closed on malformed years', () => {
    const source = fs.readFileSync(
        path.join(__dirname, '..', 'js', 'ranks', 'rank-commands.js'),
        'utf8'
    );
    const assignments = [
        { rankId: 'future-string', assignedYear: '1925', isDeprecated: false },
        { rankId: 'unknown-start', assignedYear: 'not-a-year', isDeprecated: false }
    ];
    const calls = [];
    const context = {
        _hasId: value => typeof value === 'string' && value.length > 0,
        _getCharacterProjection: () => ({ rankAssignments: assignments }),
        RS: { getRank: () => ({ deprecateOnDeath: true, numbered: false }) },
        deprecateRankAssignment: (characterId, rankId) => {
            calls.push(rankId);
            return { success: true };
        },
        _ok: data => Object.assign({ success: true }, data || {}),
        _fail: reason => ({ success: false, reason }),
        _isValidYearOrMissing: value => value === undefined || value === null ||
            (typeof value === 'number' && Number.isInteger(value) && value >= 1),
        _resolveYear: value => value,
        window: { getCurrentYear: () => 1940 },
        renumberRankHolders: () => ({ success: true, fixedCount: 0 })
    };
    vm.runInNewContext(
        extractFunction(source, 'deprecateRanksOnDeath') +
        '\nthis.run = deprecateRanksOnDeath;',
        context
    );

    const result = context.run('c1', { deathYear: 1920 });

    assert.equal(result.success, false);
    assert.deepEqual(calls, []);
    assert.equal(result.errors.length, 1);
    assert.equal(result.errors[0].rankId, 'unknown-start');
});


test('historical death does not deprecate a rank assignment with unknown start year', () => {
    const source = fs.readFileSync(
        path.join(__dirname, '..', 'js', 'ranks', 'rank-commands.js'),
        'utf8'
    );
    const assignments = [{ rankId: 'legacy-rank', isDeprecated: false }];
    const calls = [];
    const context = {
        _hasId: value => typeof value === 'string' && value.length > 0,
        _getCharacterProjection: () => ({ rankAssignments: assignments }),
        RS: { getRank: () => ({ deprecateOnDeath: true, numbered: false }) },
        deprecateRankAssignment: (characterId, rankId) => {
            calls.push(rankId);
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

    assert.equal(result.success, false);
    assert.deepEqual(calls, []);
    assert.equal(result.errors.length, 1);
    assert.match(result.errors[0].reason, /Assigned year is unknown/);
});

test('current-year death may deprecate a legacy rank assignment with unknown start year', () => {
    const source = fs.readFileSync(
        path.join(__dirname, '..', 'js', 'ranks', 'rank-commands.js'),
        'utf8'
    );
    const assignments = [{ rankId: 'legacy-rank', isDeprecated: false }];
    const calls = [];
    const context = {
        _hasId: value => typeof value === 'string' && value.length > 0,
        _getCharacterProjection: () => ({ rankAssignments: assignments }),
        RS: { getRank: () => ({ deprecateOnDeath: true, numbered: false }) },
        deprecateRankAssignment: (characterId, rankId, options) => {
            calls.push({ rankId, year: options.effectiveYear });
            return { success: true, unchanged: false };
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

    const result = context.run('c1', { deathYear: 1930 });

    assert.equal(result.success, true);
    assert.deepEqual(calls, [{ rankId: 'legacy-rank', year: 1930 }]);
});


test('source-keyed rank death correction only backdates the matching life-event deprecation', () => {
    const source = fs.readFileSync(
        path.join(__dirname, '..', 'js', 'character', 'character-commands.js'),
        'utf8'
    );
    const character = {
        id: 'c1', activeRankId: null,
        rankAssignments: [{
            rankId: 'rank-a', assignedYear: 1900, isActive: false, isDeprecated: true,
            deprecatedYear: 1930, deprecatedReason: 'death',
            deprecatedSourceEventId: 'death:c1:life-2'
        }]
    };
    const context = {
        _hasId: value => typeof value === 'string' && value.length > 0,
        _isMissing: value => value === undefined || value === null,
        _normaliseNumberInfo: value => value || null,
        _isValidYearOrMissing: value => Number.isInteger(value) && value >= -10000 && value <= 9999,
        CS: { getLiveCharacterForMutation: () => character },
        _findRankAssignmentIndex: (items, rankId) => items.findIndex(item => item && item.rankId === rankId),
        _writeRankAssignments: (id, items, preferred) => {
            character.rankAssignments = items;
            character.activeRankId = preferred;
            return { success: true, activeRankId: preferred, activeRankNumber: null };
        },
        _ok: data => Object.assign({ success: true }, data || {}),
        _fail: reason => ({ success: false, reason })
    };
    vm.runInNewContext(
        extractFunction(source, '_normaliseRankAssignment') +
        '\n' + extractFunction(source, 'deprecateRankAssignment') +
        '\nthis.run = deprecateRankAssignment;',
        context
    );

    const otherLife = context.run('c1', 'rank-a', {
        effectiveYear: 1920, reason: 'death', sourceEventId: 'death:c1:life-1'
    });
    assert.equal(otherLife.success, true);
    assert.equal(otherLife.unchanged, true);
    assert.equal(character.rankAssignments[0].deprecatedYear, 1930);

    const legacyRetry = context.run('c1', 'rank-a', {
        effectiveYear: 1920, reason: 'death'
    });
    assert.equal(legacyRetry.success, true);
    assert.equal(legacyRetry.unchanged, true);
    assert.equal(character.rankAssignments[0].deprecatedYear, 1930);

    const matchingLife = context.run('c1', 'rank-a', {
        effectiveYear: 1920, reason: 'death', sourceEventId: 'death:c1:life-2'
    });
    assert.equal(matchingLife.success, true);
    assert.equal(matchingLife.corrected, true);
    assert.equal(character.rankAssignments[0].deprecatedYear, 1920);
    assert.equal(character.rankAssignments[0].deprecatedSourceEventId, 'death:c1:life-2');
});


test('rank death source identity is carried through lifecycle dispatch and canonical persistence', () => {
    const commands = fs.readFileSync(path.join(__dirname, '..', 'js', 'character', 'character-commands.js'), 'utf8');
    const state = fs.readFileSync(path.join(__dirname, '..', 'js', 'character', 'character-state.js'), 'utf8');
    const ranks = fs.readFileSync(path.join(__dirname, '..', 'js', 'ranks', 'rank-commands.js'), 'utf8');
    const issues = fs.readFileSync(path.join(__dirname, '..', 'js', 'ranks', 'rank-issues.js'), 'utf8');
    const lifecycle = fs.readFileSync(path.join(__dirname, '..', 'js', 'character', 'character-lifecycle.js'), 'utf8');
    assert.match(commands, /deprecatedSourceEventId: typeof input\.deprecatedSourceEventId === 'string'/);
    assert.match(state, /deprecatedSourceEventId: typeof a\.deprecatedSourceEventId === 'string'/);
    assert.match(ranks, /a\.deprecatedSourceEventId === sourceEventId/);
    assert.match(issues, /sourceEventId: options\.sourceEventId == null \? null : options\.sourceEventId/);
    assert.match(lifecycle, /\['ranks',[\s\S]*?sourceEventId: sourceEventId/);
});
