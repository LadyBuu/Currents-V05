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

function loadDispatcher(window) {
    const source = fs.readFileSync(
        path.join(__dirname, '..', 'js', 'character', 'character-lifecycle.js'),
        'utf8'
    );
    const context = {
        window,
        _hasId: value => typeof value === 'string' && value.length > 0
    };
    vm.runInNewContext(
        extractFunction(source, '_notifyCrossDomainDeath') +
        '\nthis.dispatch = _notifyCrossDomainDeath;',
        context
    );
    return context.dispatch;
}

test('death dispatch includes household succession and closure with the exact death year', () => {
    const calls = [];
    const window = {
        FamilyCommands: { handleCharacterDeath: (id, year) => {
            calls.push(['family', id, year]);
            return { success: true };
        } },
        RankIssues: { handleCharacterDeath: (id, options) => {
            calls.push(['ranks', id, options.deathYear]);
            return { success: true };
        } },
        EmploymentHistory: { handleCharacterDeath: (id, options) => {
            calls.push(['employment', id, options.deathYear]);
            return { success: true };
        } },
        HouseholdCommands: { handleCharacterDeath: (id, year) => {
            calls.push(['households', id, year]);
            return { success: true, closedHouseholds: ['household-a'] };
        } }
    };
    const dispatch = loadDispatcher(window);
    const result = dispatch('character-a', 1912);

    assert.equal(result.success, true);
    assert.deepEqual(calls, [
        ['family', 'character-a', 1912],
        ['ranks', 'character-a', 1912],
        ['employment', 'character-a', 1912],
        ['households', 'character-a', 1912]
    ]);
    assert.equal(result.outcomes[3].handler, 'households');
});

test('household death dispatch failure is surfaced rather than silently ignored', () => {
    const window = {
        HouseholdCommands: {
            handleCharacterDeath: () => ({
                success: false,
                code: 'HOUSEHOLD_HISTORY_FAILED',
                reason: 'Could not reconcile household history.'
            })
        }
    };
    const result = loadDispatcher(window)('character-a', 1912);
    assert.equal(result.success, false);
    assert.equal(result.failures.length, 1);
    assert.equal(result.failures[0].handler, 'households');
    assert.equal(result.failures[0].code, 'HOUSEHOLD_HISTORY_FAILED');
});

test('household death dispatch remains optional when household modules are not loaded', () => {
    const result = loadDispatcher({})('character-a', 1912);
    assert.equal(result.success, true);
    assert.deepEqual(Array.from(result.outcomes), []);
});


test('source-keyed household inheritance runs before household death cleanup', () => {
    const calls = [];
    const window = {
        HouseholdAssignment: {
            processHouseholdInheritanceOnDeath: (id, options) => {
                calls.push(['inheritance', id, options.deathYear, options.sourceEventId]);
                return { success: true };
            }
        },
        HouseholdCommands: {
            handleCharacterDeath: (id, year, sourceEventId) => {
                calls.push(['household', id, year, sourceEventId]);
                return { success: true };
            }
        }
    };
    const dispatch = loadDispatcher(window);
    const result = dispatch('character-a', 1912, 'death:character-a:life-2');
    assert.equal(result.success, true);
    assert.deepEqual(calls, [
        ['inheritance', 'character-a', 1912, 'death:character-a:life-2'],
        ['household', 'character-a', 1912, 'death:character-a:life-2']
    ]);
});


test('source-keyed household inheritance runs before household death cleanup', () => {
    const calls = [];
    const window = {
        HouseholdAssignment: {
            processHouseholdInheritanceOnDeath: (id, options) => {
                calls.push(['inheritance', id, options.deathYear, options.sourceEventId]);
                return { success: true };
            }
        },
        HouseholdCommands: {
            handleCharacterDeath: (id, year, sourceEventId) => {
                calls.push(['household', id, year, sourceEventId]);
                return { success: true };
            }
        }
    };
    const dispatch = loadDispatcher(window);
    const result = dispatch('character-a', 1912, 'death:character-a:life-2');
    assert.equal(result.success, true);
    assert.deepEqual(calls, [
        ['inheritance', 'character-a', 1912, 'death:character-a:life-2'],
        ['household', 'character-a', 1912, 'death:character-a:life-2']
    ]);
});
