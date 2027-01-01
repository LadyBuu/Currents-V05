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

function loadTraitCommands(character) {
    const source = fs.readFileSync(
        path.join(__dirname, '..', 'js', 'character', 'character-commands.js'),
        'utf8'
    );
    const context = {
        window: {
            CHARACTER_TRAIT_VALUES: ['brave', 'curious', 'kind', 'wise'],
            isValidYear: year => Number.isInteger(year) && year >= -10000 && year <= 9999
        },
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
        extractFunction(source, '_vocabularyAvailable'),
        extractFunction(source, '_validateTraitId'),
        extractFunction(source, '_normaliseTraits'),
        extractFunction(source, '_normaliseTraitHistory'),
        extractFunction(source, 'getTraitsAtYear'),
        extractFunction(source, '_writeTraits'),
        extractFunction(source, '_saveTraitSnapshot'),
        extractFunction(source, '_traitEffectiveYear'),
        extractFunction(source, 'replaceTraits'),
        extractFunction(source, 'addTrait'),
        extractFunction(source, 'removeTrait')
    ].join('\n');
    vm.runInNewContext(
        functions + '\nthis.getTraitsAtYear = getTraitsAtYear; this.replaceTraits = replaceTraits; this.addTrait = addTrait; this.removeTrait = removeTrait;',
        context
    );
    return context;
}

test('trait changes retain dated snapshots and deterministic same-year corrections', () => {
    const character = { id: 'c1', isDeleted: false, traits: ['curious'] };
    const commands = loadTraitCommands(character);

    const replaced = commands.replaceTraits('c1', ['brave'], { effectiveYear: 1910 });
    assert.equal(replaced.success, true);
    assert.deepEqual(Array.from(commands.getTraitsAtYear('c1', 1910).traits), ['brave']);
    assert.equal(commands.getTraitsAtYear('c1', 1909).historicalUnknown, true);

    const added = commands.addTrait('c1', 'wise', { effectiveYear: 1910 });
    assert.equal(added.success, true);
    assert.deepEqual(Array.from(commands.getTraitsAtYear('c1', 1910).traits), ['brave', 'wise']);

    const removed = commands.removeTrait('c1', 'brave', { effectiveYear: 1910 });
    assert.equal(removed.success, true);
    assert.deepEqual(Array.from(commands.getTraitsAtYear('c1', 1910).traits), ['wise']);
    assert.deepEqual(Array.from(character.traitHistory, entry => [entry.year, Array.from(entry.traits), entry.sequence]), [
        [1910, ['curious'], 0],
        [1910, ['brave'], 1],
        [1910, ['brave', 'wise'], 2],
        [1910, ['wise'], 3]
    ]);
});

test('trait changes reject invalid effective years without writing', () => {
    const character = { id: 'c1', isDeleted: false, traits: ['curious'] };
    const commands = loadTraitCommands(character);
    const result = commands.addTrait('c1', 'brave', { effectiveYear: 1910.5 });
    assert.equal(result.success, false);
    assert.match(result.reason, /valid effectiveYear/);
    assert.equal(character.traits.length, 1);
    assert.equal(character.traitHistory, undefined);
});

test('legacy traits are known only in the current year until dated history exists', () => {
    const character = { id: 'c1', isDeleted: false, traits: ['brave'] };
    const commands = loadTraitCommands(character);
    assert.deepEqual(Array.from(commands.getTraitsAtYear('c1', 1920).traits), ['brave']);
    const historical = commands.getTraitsAtYear('c1', 1919);
    assert.equal(historical.traits, null);
    assert.equal(historical.historicalUnknown, true);
});
