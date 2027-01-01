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
            else if (ch === '\\') escaped = true;
            else if (ch === quote) quote = null;
            continue;
        }
        if (ch === "'" || ch === '"' || ch === '\`') { quote = ch; continue; }
        if (ch === '{') depth++;
        if (ch === '}' && --depth === 0) return source.slice(start, i + 1);
    }
    throw new Error('Unclosed function: ' + name);
}

function loadLiteracyCommands(character) {
    const source = fs.readFileSync(
        path.join(__dirname, '..', 'js', 'character', 'character-commands.js'),
        'utf8'
    );
    const context = {
        window: { isValidYear: year => Number.isInteger(year) && year >= -10000 && year <= 9999 },
        _isValidYearOrMissing: value => value === undefined || value === null ||
            (Number.isInteger(value) && value >= -10000 && value <= 9999),
        _hasId: value => typeof value === 'string' && value.length > 0,
        _professionCurrentYear: () => 1920,
        _fail: reason => ({ success: false, reason }),
        _ok: data => Object.assign({ success: true }, data || {}),
        CS: {
            getLiveCharacterForMutation: () => character,
            applyDomainFieldPatch: (id, updates) => {
                Object.assign(character, updates);
                return { success: true };
            }
        }
    };
    const functions = [
        extractFunction(source, '_normaliseLiteracyHistory'),
        extractFunction(source, 'getLiteracyAtYear'),
        extractFunction(source, 'setLiterate')
    ].join('\n');
    vm.runInNewContext(
        functions + '\nthis.getLiteracyAtYear = getLiteracyAtYear; this.setLiterate = setLiterate;',
        context
    );
    return context;
}

test('literacy changes retain dated history and same-year sequence ordering', () => {
    const character = { id: 'c1', isDeleted: false, isLiterate: false };
    const commands = loadLiteracyCommands(character);

    const first = commands.setLiterate('c1', true, { effectiveYear: 1910 });
    assert.equal(first.success, true);
    assert.equal(commands.getLiteracyAtYear('c1', 1910).isLiterate, true);
    assert.equal(commands.getLiteracyAtYear('c1', 1909).historicalUnknown, true);
    assert.equal(commands.getLiteracyAtYear('c1', 1920).isLiterate, true);

    const correction = commands.setLiterate('c1', false, { effectiveYear: 1910 });
    assert.equal(correction.success, true);
    assert.equal(commands.getLiteracyAtYear('c1', 1910).isLiterate, false);
    assert.deepEqual(Array.from(character.literacyHistory, entry => [entry.year, entry.value, entry.sequence]), [
        [1910, false, 0],
        [1910, true, 1],
        [1910, false, 2]
    ]);
});

test('literacy history rejects invalid effective years without mutating the character', () => {
    const character = { id: 'c1', isDeleted: false, isLiterate: false };
    const commands = loadLiteracyCommands(character);
    const result = commands.setLiterate('c1', true, { effectiveYear: 1910.5 });
    assert.equal(result.success, false);
    assert.match(result.reason, /valid effectiveYear/);
    assert.equal(character.isLiterate, false);
    assert.equal(character.literacyHistory, undefined);
});

test('legacy literacy is known only in the current year until a dated change is recorded', () => {
    const character = { id: 'c1', isDeleted: false, isLiterate: true };
    const commands = loadLiteracyCommands(character);
    assert.equal(commands.getLiteracyAtYear('c1', 1920).isLiterate, true);
    const historical = commands.getLiteracyAtYear('c1', 1919);
    assert.equal(historical.isLiterate, null);
    assert.equal(historical.historicalUnknown, true);
});
