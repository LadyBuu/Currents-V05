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


test('profession end year is inclusive and excludes the profession from later snapshots', () => {
    const query = loadHistoricalProfessionQuery({
        id: 'smith', startYear: 1900, endYear: 1920, skillLevel: 70,
        skillHistory: [{ year: 1900, skillLevel: 10, sequence: 0 }]
    }, 1925);
    assert.equal(query('c1', 'smith', 1920).skillLevel, 10);
    assert.equal(query('c1', 'smith', 1921), null);
});

test('removing a profession records an effective end year instead of deleting its history', () => {
    const source = fs.readFileSync(
        path.join(__dirname, '..', 'js', 'character', 'character-commands.js'),
        'utf8'
    );
    const character = {
        id: 'c1',
        isDeleted: false,
        professions: [{
            id: 'smith', name: 'Smith', skillLevel: 40,
            startYear: 1900, endYear: null, skillHistory: []
        }]
    };
    const context = {
        _hasId: value => typeof value === 'string' && value.length > 0,
        _isMissing: value => value === undefined || value === null,
        _isValidYearOrMissing: value => value === undefined || value === null ||
            (typeof value === 'number' && Number.isInteger(value) && value >= 1),
        _professionCurrentYear: () => 1920,
        _normaliseNewProfession: value => Object.assign({}, value),
        _findProfessionIndex: (items, id) => items.findIndex(item => item && item.id === id),
        _fail: reason => ({ success: false, reason }),
        _ok: data => Object.assign({ success: true }, data || {}),
        CS: {
            getLiveCharacterForMutation: () => character,
            applyDomainFieldPatch: (id, updates) => {
                character.professions = updates.professions;
                return { success: true };
            }
        }
    };
    const functions = [
        extractFunction(source, '_normaliseNewProfession'),
        extractFunction(source, '_findProfessionIndex'),
        extractFunction(source, '_writeProfessions'),
        extractFunction(source, 'removeProfession'),
        extractFunction(source, 'getProfessions')
    ].join('\n');
    vm.runInNewContext(functions + '\nthis.removeProfession = removeProfession; this.getProfessions = getProfessions;', context);

    const result = context.removeProfession('c1', 'smith');
    assert.equal(result.success, true);
    assert.equal(result.endYear, 1920);
    assert.equal(character.professions.length, 1);
    assert.equal(character.professions[0].endYear, 1920);
    assert.equal(context.getProfessions('c1', 1919).length, 1);
    assert.equal(context.getProfessions('c1', 1920).length, 1, 'explicit historical snapshot includes the inclusive ending year');
    assert.equal(context.getProfessions('c1', 1921).length, 0);
    assert.equal(context.getProfessions('c1').length, 0, 'current active list hides an ended profession immediately');
});

test('profession removal rejects an end year before the profession start year', () => {
    const source = fs.readFileSync(
        path.join(__dirname, '..', 'js', 'character', 'character-commands.js'),
        'utf8'
    );
    const character = {
        id: 'c1', isDeleted: false,
        professions: [{ id: 'smith', startYear: 1900, endYear: null }]
    };
    const context = {
        _hasId: value => typeof value === 'string' && value.length > 0,
        _isMissing: value => value === undefined || value === null,
        _isValidYearOrMissing: value => value === undefined || value === null ||
            (typeof value === 'number' && Number.isInteger(value) && value >= 1),
        _professionCurrentYear: () => 1899,
        _normaliseNewProfession: value => Object.assign({}, value),
        _findProfessionIndex: (items, id) => items.findIndex(item => item && item.id === id),
        _fail: reason => ({ success: false, reason }),
        _ok: data => Object.assign({ success: true }, data || {}),
        CS: { getLiveCharacterForMutation: () => character }
    };
    const functions = [
        extractFunction(source, '_normaliseNewProfession'),
        extractFunction(source, '_findProfessionIndex'),
        extractFunction(source, 'removeProfession')
    ].join('\n');
    vm.runInNewContext(functions + '\nthis.removeProfession = removeProfession;', context);
    const result = context.removeProfession('c1', 'smith');
    assert.equal(result.success, false);
    assert.match(result.reason, /before its startYear/);
    assert.equal(character.professions[0].endYear, null);
});


test('profession date edits preserve valid start/end chronology', () => {
    const source = fs.readFileSync(
        path.join(__dirname, '..', 'js', 'character', 'character-commands.js'),
        'utf8'
    );
    assert.match(source, /startYear cannot be later than the existing endYear/);
    assert.match(source, /endYear cannot be earlier than startYear/);
});


test('future-dated profession endings remain active before their ending year', () => {
    const source = fs.readFileSync(
        path.join(__dirname, '..', 'js', 'character', 'character-commands.js'),
        'utf8'
    );
    const character = {
        id: 'c1',
        professions: [{
            id: 'future-end', name: 'Smith', skillLevel: 40,
            startYear: 1900, endYear: 1925, skillHistory: []
        }]
    };
    const context = {
        _hasId: value => typeof value === 'string' && value.length > 0,
        _isMissing: value => value === undefined || value === null,
        _professionCurrentYear: () => 1920,
        _normaliseNewProfession: value => Object.assign({}, value),
        CS: { getLiveCharacterForMutation: () => character }
    };
    vm.runInNewContext(
        extractFunction(source, '_normaliseNewProfession') +
        '\n' + extractFunction(source, 'getProfessions') +
        '\nthis.getProfessions = getProfessions;',
        context
    );
    assert.equal(context.getProfessions('c1').length, 1);
    assert.equal(context.getProfessions('c1', 1920).length, 1);
    assert.equal(context.getProfessions('c1', 1926).length, 0);
});
