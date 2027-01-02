'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');

function extractFunction(source, name) {
    const start = source.indexOf('    function ' + name + '(');
    assert.notEqual(start, -1, name + ' exists');
    const brace = source.indexOf('{', start);
    let depth = 0, quote = null, escaped = false;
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

test('dated rank definition projection selects the latest effective snapshot', () => {
    const source = fs.readFileSync(path.join(__dirname, '..', 'js/ranks/rank-queries.js'), 'utf8');
    const ranks = new Map([['r1', {
        id: 'r1',
        name: 'Current name',
        definitionHistory: [
            { effectiveYear: 1900, snapshot: { name: 'Old name', symbol: 'O' } },
            { effectiveYear: 1920, snapshot: { name: 'Revised name', symbol: 'R' } }
        ]
    }]]);
    const context = {
        RS: { getRank: id => ranks.get(id) || null },
        _hasId: value => typeof value === 'string' && value.length > 0
    };
    vm.runInNewContext(extractFunction(source, 'getRankAtYear') + '\nthis.run = getRankAtYear;', context);
    assert.equal(context.run('r1', 1899), null);
    assert.equal(context.run('r1', 1900).name, 'Old name');
    assert.equal(context.run('r1', 1919).symbol, 'O');
    assert.equal(context.run('r1', 1920).name, 'Revised name');
    assert.equal(context.run('r1', 1930).name, 'Revised name');
});

test('legacy rank without dated definition history remains historically unknown', () => {
    const source = fs.readFileSync(path.join(__dirname, '..', 'js/ranks/rank-queries.js'), 'utf8');
    const context = {
        RS: { getRank: id => id === 'legacy' ? { id, name: 'Present name' } : null },
        _hasId: value => typeof value === 'string' && value.length > 0
    };
    vm.runInNewContext(extractFunction(source, 'getRankAtYear') + '\nthis.run = getRankAtYear;', context);
    assert.equal(context.run('legacy', 1910), null);
});

test('rank commands persist definition snapshots on create and update', () => {
    const source = fs.readFileSync(path.join(__dirname, '..', 'js/ranks/rank-commands.js'), 'utf8');
    assert.match(source, /candidate\.definitionHistory = \[\{ effectiveYear: createdYear, snapshot: _rankDefinitionSnapshot\(candidate\) \}\]/);
    assert.match(source, /_appendRankDefinitionHistory\(\s*current\.definitionHistory, effectiveYear, definitionPatch/);
    assert.match(source, /delete patch\.effectiveYear/);
    assert.match(source, /A backdated rank definition requires a complete snapshot/);
    assert.match(source, /missingHistoricalFields/);
});
