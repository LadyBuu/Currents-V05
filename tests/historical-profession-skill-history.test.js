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

function loadHistoricalProfessionQuery(profession, currentYear) {
    const source = fs.readFileSync(
        path.join(__dirname, '..', 'js', 'character', 'character-commands.js'),
        'utf8'
    );
    const context = {
        _hasId: value => typeof value === 'string' && value.length > 0,
        getProfession: () => profession ? JSON.parse(JSON.stringify(profession)) : null,
        _professionCurrentYear: () => currentYear,
        module: { exports: {} }
    };
    const functions = [
        extractFunction(source, '_normaliseSkillHistory'),
        extractFunction(source, 'getProfessionAtYear')
    ].join('\n');
    vm.runInNewContext(functions + '\nthis.getProfessionAtYear = getProfessionAtYear;', context);
    return context.getProfessionAtYear;
}

test('profession skill history resolves the last event at or before the snapshot year', () => {
    const query = loadHistoricalProfessionQuery({
        id: 'smith', startYear: 1900, skillLevel: 70,
        skillHistory: [
            { year: 1900, skillLevel: 10, sequence: 0 },
            { year: 1910, skillLevel: 35, sequence: 1 },
            { year: 1910, skillLevel: 40, sequence: 2 },
            { year: 1920, skillLevel: 70, sequence: 3 }
        ]
    }, 1920);
    assert.equal(query('c1', 'smith', 1909).skillLevel, 10);
    assert.equal(query('c1', 'smith', 1910).skillLevel, 40);
    assert.equal(query('c1', 'smith', 1919).skillLevel, 40);
    assert.equal(query('c1', 'smith', 1920).skillLevel, 70);
});

test('legacy profession skill is unknown before the current year, not backfilled', () => {
    const query = loadHistoricalProfessionQuery({
        id: 'legacy', startYear: 1880, skillLevel: 85, skillHistory: []
    }, 1925);
    const historical = query('c1', 'legacy', 1920);
    assert.equal(historical.skillLevel, null);
    assert.equal(historical.historicalSkillUnknown, true);
    assert.equal(query('c1', 'legacy', 1925).skillLevel, 85);
});

test('future professions are excluded and invalid years are rejected', () => {
    const query = loadHistoricalProfessionQuery({
        id: 'future', startYear: 1930, skillLevel: 20, skillHistory: []
    }, 1930);
    assert.equal(query('c1', 'future', 1929), null);
    assert.equal(query('c1', 'future', 1929.5), null);
});
