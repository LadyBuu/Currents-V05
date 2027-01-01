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
    const context = {
        window: {
            isValidYear: year => Number.isInteger(year) && year >= -10000 && year <= 9999,
            masterData: { data: { religions } }
        },
        _getCurrentYear: () => 1930,
        _deny: reason => ({ success: false, reason }),
        endReligionLeaderTerm: (religionId, characterId, year, reason) => {
            calls.push({ religionId, characterId, year, reason });
            return { success: true };
        },
        Number,
        Array,
        Object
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
        reason: 'Leader died or was removed'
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
