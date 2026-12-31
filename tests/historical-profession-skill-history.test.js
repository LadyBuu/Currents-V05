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
        _isMissing: value => value === undefined || value === null,
        module: { exports: {} }
    };
    const functions = [
        extractFunction(source, '_normaliseSkillHistory'),
        extractFunction(source, '_normaliseProfessionCompensationHistory'),
        extractFunction(source, '_normaliseNewProfession'),
        extractFunction(source, '_normaliseProfessionFieldHistory'),
        extractFunction(source, '_resolveProfessionFieldHistory'),
        extractFunction(source, '_normaliseProfessionCompensationHistory'),
        extractFunction(source, '_resolveProfessionCompensationHistory'),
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
        _normaliseNewProfession: value => Object.assign({ specs: [], primaryHistory: [], specHistory: [] }, value),
        getProfessionAtYear: (characterId, professionId, year) => {
            const profession = character.professions.find(item => item.id === professionId);
            if (!profession ||
                (typeof profession.startYear === 'number' && profession.startYear > year) ||
                (typeof profession.endYear === 'number' && year > profession.endYear)) return null;
            return { profession: Object.assign({}, profession) };
        },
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
        extractFunction(source, '_normaliseProfessionCompensationHistory'),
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
        extractFunction(source, '_normaliseProfessionCompensationHistory'),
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


test('profession primary and specialization history resolve independently by year', () => {
    const query = loadHistoricalProfessionQuery({
        id: 'smith', startYear: 1900, skillLevel: 50,
        skillHistory: [{ year: 1900, skillLevel: 50, sequence: 0 }],
        primary: false,
        primaryHistory: [
            { year: 1900, value: true, sequence: 0 },
            { year: 1910, value: false, sequence: 1 },
            { year: 1920, value: true, sequence: 2 }
        ],
        specs: ['Current'],
        specHistory: [
            { year: 1900, value: ['General'], sequence: 0 },
            { year: 1915, value: ['Metallurgy'], sequence: 1 },
            { year: 1920, value: ['Metallurgy', 'Casting'], sequence: 2 }
        ]
    }, 1920);
    const before = query('c1', 'smith', 1905);
    assert.equal(before.profession.primary, true);
    assert.deepEqual(Array.from(before.profession.specs), ['General']);
    const middle = query('c1', 'smith', 1917);
    assert.equal(middle.profession.primary, false);
    assert.deepEqual(Array.from(middle.profession.specs), ['Metallurgy']);
    const current = query('c1', 'smith', 1920);
    assert.equal(current.profession.primary, true);
    assert.deepEqual(Array.from(current.profession.specs), ['Metallurgy', 'Casting']);
});

test('legacy profession primary and specialization state is not backfilled into unknown years', () => {
    const query = loadHistoricalProfessionQuery({
        id: 'legacy', startYear: 1880, skillLevel: 40,
        skillHistory: [{ year: 1880, skillLevel: 10, sequence: 0 }],
        primary: true, specs: ['Current']
    }, 1925);
    const historical = query('c1', 'legacy', 1920);
    assert.equal(historical.profession.primary, false);
    assert.deepEqual(Array.from(historical.profession.specs), []);
    assert.equal(historical.historicalPrimaryUnknown, true);
    assert.equal(historical.historicalSpecializationsUnknown, true);
    assert.equal(historical.profession.historicalPrimaryUnknown, true);
    assert.equal(historical.profession.historicalSpecializationsUnknown, true);
    const current = query('c1', 'legacy', 1925);
    assert.equal(current.profession.primary, true);
    assert.deepEqual(Array.from(current.profession.specs), ['Current']);
});

test('changing primary profession writes a dated event without rewriting earlier snapshots', () => {
    const source = fs.readFileSync(path.join(__dirname, '..', 'js', 'character', 'character-commands.js'), 'utf8');
    const character = {
        id: 'c1', isDeleted: false,
        professions: [
            { id: 'smith', startYear: 1900, skillLevel: 50, primary: true, specs: ['General'], skillHistory: [{ year: 1900, skillLevel: 50, sequence: 0 }] },
            { id: 'teacher', startYear: 1905, skillLevel: 40, primary: false, specs: [], skillHistory: [{ year: 1905, skillLevel: 40, sequence: 0 }] }
        ]
    };
    const context = {
        _hasId: value => typeof value === 'string' && value.length > 0,
        _isMissing: value => value === undefined || value === null,
        _professionCurrentYear: () => 1920,
        getProfessionAtYear: (characterId, professionId) => ({
            profession: { primary: character.professions.find(item => item.id === professionId).primary },
            historicalPrimaryUnknown: true
        }),
        _fail: reason => ({ success: false, reason }),
        _ok: data => Object.assign({ success: true }, data || {}),
        CS: {
            getLiveCharacterForMutation: () => character,
            applyDomainFieldPatch: (id, updates) => { character.professions = updates.professions; return { success: true }; }
        }
    };
    const functions = [
        extractFunction(source, '_normaliseProfessionCompensationHistory'),
        extractFunction(source, '_normaliseNewProfession'),
        extractFunction(source, '_normaliseProfessionFieldHistory'),
        extractFunction(source, '_appendProfessionFieldHistory'),
        extractFunction(source, '_findProfessionIndex'),
        extractFunction(source, '_writeProfessions'),
        extractFunction(source, 'setPrimaryProfession')
    ].join('\n');
    vm.runInNewContext(functions + '\nthis.setPrimaryProfession = setPrimaryProfession;', context);
    const result = context.setPrimaryProfession('c1', 'teacher', { effectiveYear: 1910 });
    assert.equal(result.success, true);
    assert.equal(character.professions[0].primary, false);
    assert.equal(character.professions[1].primary, true);
    assert.deepEqual(Array.from(character.professions[0].primaryHistory, x => [x.year, x.value]), [[1910, true], [1910, false]]);
    assert.deepEqual(Array.from(character.professions[1].primaryHistory, x => [x.year, x.value]), [[1910, false], [1910, true]]);
});

test('profession specialization updates record the supplied effective year', () => {
    const source = fs.readFileSync(path.join(__dirname, '..', 'js', 'character', 'character-commands.js'), 'utf8');
    const character = {
        id: 'c1', isDeleted: false,
        professions: [{ id: 'smith', startYear: 1900, skillLevel: 50, primary: false, specs: ['General'], skillHistory: [{ year: 1900, skillLevel: 50, sequence: 0 }] }]
    };
    const context = {
        _hasId: value => typeof value === 'string' && value.length > 0,
        _isMissing: value => value === undefined || value === null,
        _isPlainObject: value => value !== null && typeof value === 'object' && !Array.isArray(value),
        _isValidSkillLevel: value => typeof value === 'number' && value >= 0 && value <= 100,
        _professionCurrentYear: () => 1920,
        getProfessionAtYear: () => ({
            profession: { specs: ['General'] },
            historicalSpecializationsUnknown: false
        }),
        _fail: reason => ({ success: false, reason }),
        _ok: data => Object.assign({ success: true }, data || {}),
        CS: {
            getLiveCharacterForMutation: () => character,
            applyDomainFieldPatch: (id, updates) => { character.professions = updates.professions; return { success: true }; }
        }
    };
    const functions = [
        extractFunction(source, '_normaliseProfessionCompensationHistory'),
        extractFunction(source, '_normaliseNewProfession'),
        extractFunction(source, '_normaliseSkillHistory'),
        extractFunction(source, '_normaliseProfessionFieldHistory'),
        extractFunction(source, '_appendProfessionFieldHistory'),
        extractFunction(source, '_findProfessionIndex'),
        extractFunction(source, '_writeProfessions'),
        extractFunction(source, 'updateProfession')
    ].join('\n');
    vm.runInNewContext(functions + '\nthis.updateProfession = updateProfession;', context);
    const result = context.updateProfession('c1', 'smith', { specs: ['General', 'Metallurgy'] }, { effectiveYear: 1915 });
    assert.equal(result.success, true);
    assert.deepEqual(Array.from(character.professions[0].specHistory, x => [x.year, x.value]), [
        [1915, ['General']], [1915, ['General', 'Metallurgy']]
    ]);
});

test('getProfessions returns historical primary and specialization projections for a selected year', () => {
    const source = fs.readFileSync(path.join(__dirname, '..', 'js', 'character', 'character-commands.js'), 'utf8');
    const character = { id: 'c1', professions: [{ id: 'smith' }, { id: 'teacher' }] };
    const context = {
        _hasId: value => typeof value === 'string' && value.length > 0,
        _professionCurrentYear: () => 1920,
        CS: { getLiveCharacterForMutation: () => character },
        getProfessionAtYear: (characterId, professionId, year) => ({
            profession: { id: professionId, primary: professionId === 'teacher' && year >= 1910, specs: professionId === 'smith' && year < 1915 ? ['General'] : [] }
        })
    };
    vm.runInNewContext(extractFunction(source, 'getProfessions') + '\nthis.getProfessions = getProfessions;', context);
    const professions = context.getProfessions('c1', 1912);
    assert.equal(professions.length, 2);
    assert.equal(professions[0].primary, false);
    assert.deepEqual(Array.from(professions[0].specs), ['General']);
    assert.equal(professions[1].primary, true);
});

test('primary profession cannot be assigned before the profession starts', () => {
    const source = fs.readFileSync(path.join(__dirname, '..', 'js', 'character', 'character-commands.js'), 'utf8');
    const character = { id: 'c1', isDeleted: false, professions: [{ id: 'future', startYear: 1920, endYear: null, primary: false, specs: [] }] };
    const context = {
        _hasId: value => typeof value === 'string' && value.length > 0,
        _isMissing: value => value === undefined || value === null,
        _professionCurrentYear: () => 1925,
        _fail: reason => ({ success: false, reason }),
        _ok: data => Object.assign({ success: true }, data || {}),
        CS: { getLiveCharacterForMutation: () => character }
    };
    const functions = [
        extractFunction(source, '_normaliseProfessionCompensationHistory'),
        extractFunction(source, '_normaliseNewProfession'),
        extractFunction(source, '_normaliseProfessionFieldHistory'),
        extractFunction(source, '_appendProfessionFieldHistory'),
        extractFunction(source, '_findProfessionIndex'),
        extractFunction(source, 'setPrimaryProfession')
    ].join('\n');
    vm.runInNewContext(functions + '\nthis.setPrimaryProfession = setPrimaryProfession;', context);
    const result = context.setPrimaryProfession('c1', 'future', { effectiveYear: 1919 });
    assert.equal(result.success, false);
    assert.match(result.reason, /must be active/);
    assert.equal(character.professions[0].primary, false);
});

test('specialization history rejects changes outside the profession interval', () => {
    const source = fs.readFileSync(path.join(__dirname, '..', 'js', 'character', 'character-commands.js'), 'utf8');
    const character = { id: 'c1', isDeleted: false, professions: [{ id: 'smith', startYear: 1900, endYear: 1910, skillLevel: 50, primary: false, specs: ['General'] }] };
    const context = {
        _hasId: value => typeof value === 'string' && value.length > 0,
        _isMissing: value => value === undefined || value === null,
        _isPlainObject: value => value !== null && typeof value === 'object' && !Array.isArray(value),
        _isValidSkillLevel: value => typeof value === 'number' && value >= 0 && value <= 100,
        _professionCurrentYear: () => 1920,
        _fail: reason => ({ success: false, reason }),
        _ok: data => Object.assign({ success: true }, data || {}),
        CS: { getLiveCharacterForMutation: () => character }
    };
    const functions = [
        extractFunction(source, '_normaliseProfessionCompensationHistory'),
        extractFunction(source, '_normaliseNewProfession'),
        extractFunction(source, '_normaliseSkillHistory'),
        extractFunction(source, '_normaliseProfessionFieldHistory'),
        extractFunction(source, '_appendProfessionFieldHistory'),
        extractFunction(source, '_findProfessionIndex'),
        extractFunction(source, 'updateProfession')
    ].join('\n');
    vm.runInNewContext(functions + '\nthis.updateProfession = updateProfession;', context);
    const result = context.updateProfession('c1', 'smith', { specs: ['General', 'Metallurgy'] }, { effectiveYear: 1911 });
    assert.equal(result.success, false);
    assert.match(result.reason, /only change while the profession is active/);
    assert.deepEqual(Array.from(character.professions[0].specs), ['General']);
});


test('historical profession projections resolve dated paysSalary eligibility', () => {
    const query = loadHistoricalProfessionQuery({
        id: 'smith', startYear: 1900, skillLevel: 50,
        skillHistory: [{ year: 1900, skillLevel: 50, sequence: 0 }],
        paysSalary: true,
        paysSalaryHistory: [
            { year: 1900, value: true, sequence: 0 },
            { year: 1910, value: false, sequence: 1 },
            { year: 1920, value: true, sequence: 2 }
        ]
    }, 1920);
    const notPaid = query('c1', 'smith', 1915);
    assert.equal(notPaid.profession.paysSalary, false);
    assert.equal(notPaid.historicalPaysSalaryUnknown, false);
    const paidAgain = query('c1', 'smith', 1920);
    assert.equal(paidAgain.profession.paysSalary, true);
});

test('legacy profession salary eligibility remains unknown before the current year', () => {
    const query = loadHistoricalProfessionQuery({
        id: 'legacy', startYear: 1880, skillLevel: 40,
        skillHistory: [{ year: 1880, skillLevel: 40, sequence: 0 }],
        paysSalary: true
    }, 1925);
    const historical = query('c1', 'legacy', 1920);
    assert.equal(historical.profession.paysSalary, false);
    assert.equal(historical.historicalPaysSalaryUnknown, true);
    assert.equal(historical.profession.historicalPaysSalaryUnknown, true);
});

test('profession paysSalary changes record a dated eligibility event', () => {
    const source = fs.readFileSync(
        path.join(__dirname, '..', 'js', 'character', 'character-commands.js'),
        'utf8'
    );
    const character = {
        id: 'c1', isDeleted: false,
        professions: [{
            id: 'smith', startYear: 1900, skillLevel: 50,
            primary: false, specs: [], paysSalary: true
        }]
    };
    const context = {
        _hasId: value => typeof value === 'string' && value.length > 0,
        _isMissing: value => value === undefined || value === null,
        _isPlainObject: value => value !== null && typeof value === 'object' && !Array.isArray(value),
        _isValidSkillLevel: value => typeof value === 'number' && value >= 0 && value <= 100,
        _professionCurrentYear: () => 1920,
        getProfessionAtYear: () => ({
            profession: { paysSalary: true },
            historicalPaysSalaryUnknown: true
        }),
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
        extractFunction(source, '_normaliseProfessionCompensationHistory'),
        extractFunction(source, '_normaliseNewProfession'),
        extractFunction(source, '_normaliseProfessionFieldHistory'),
        extractFunction(source, '_appendProfessionFieldHistory'),
        extractFunction(source, '_findProfessionIndex'),
        extractFunction(source, '_writeProfessions'),
        extractFunction(source, 'updateProfession')
    ].join('\n');
    vm.runInNewContext(functions + '\nthis.updateProfession = updateProfession;', context);
    const result = context.updateProfession(
        'c1', 'smith', { paysSalary: false }, { effectiveYear: 1915 }
    );
    assert.equal(result.success, true);
    assert.equal(character.professions[0].paysSalary, false);
    assert.deepEqual(Array.from(character.professions[0].paysSalaryHistory, item => [
        item.year, item.value, item.sequence
    ]), [[1915, true, 0], [1915, false, 1]]);
});


test('profession compensation history resolves base salary and custom overrides by year', () => {
    const query = loadHistoricalProfessionQuery({
        id: 'smith', startYear: 1900, skillLevel: 50,
        baseSalary: 3000, customSalary: 4500,
        compensationHistory: [
            { year: 1900, baseSalary: 1000, customSalary: null, sequence: 0 },
            { year: 1910, baseSalary: 1500, customSalary: 1200, sequence: 1 },
            { year: 1920, baseSalary: 2000, customSalary: null, sequence: 2 }
        ]
    }, 1925);
    const before = query('c1', 'smith', 1909);
    assert.equal(before.profession.baseSalary, 1000);
    assert.equal(before.profession.customSalary, null);
    const override = query('c1', 'smith', 1915);
    assert.equal(override.profession.baseSalary, 1500);
    assert.equal(override.profession.customSalary, 1200);
    const after = query('c1', 'smith', 1920);
    assert.equal(after.profession.baseSalary, 2000);
    assert.equal(after.profession.customSalary, null);
    assert.equal(after.profession.historicalSalaryTermsUnknown, false);
});

test('legacy profession compensation without dated history is unknown before the current year', () => {
    const query = loadHistoricalProfessionQuery({
        id: 'legacy', startYear: 1880, skillLevel: 85,
        baseSalary: 5000, customSalary: 7000, compensationHistory: []
    }, 1925);
    const historical = query('c1', 'legacy', 1920);
    assert.equal(historical.profession.historicalSalaryTermsUnknown, true);
    assert.equal(historical.profession.baseSalary, 0);
    assert.equal(historical.profession.customSalary, null);
    const current = query('c1', 'legacy', 1925);
    assert.equal(current.profession.historicalSalaryTermsUnknown, false);
    assert.equal(current.profession.baseSalary, 5000);
    assert.equal(current.profession.customSalary, 7000);
});

test('profession compensation updates append one dated combined terms event', () => {
    const source = fs.readFileSync(
        path.join(__dirname, '..', 'js', 'character', 'character-commands.js'),
        'utf8'
    );
    const character = {
        id: 'c1', isDeleted: false,
        professions: [{
            id: 'smith', name: 'Smith', skillLevel: 50, startYear: 1900, endYear: 1930,
            baseSalary: 1000, customSalary: null, paysSalary: true,
            primary: false, specs: [], skillHistory: [],
            primaryHistory: [], specHistory: [], paysSalaryHistory: [],
            compensationHistory: []
        }]
    };
    const context = {
        _hasId: value => typeof value === 'string' && value.length > 0,
        _isPlainObject: value => !!value && Object.getPrototypeOf(value) === Object.prototype,
        _isMissing: value => value === undefined || value === null,
        _isValidSalaryOrMissing: value => value === undefined || value === null ||
            (typeof value === 'number' && Number.isFinite(value) && value >= 0),
        _professionCurrentYear: () => 1925,
        _fail: reason => ({ success: false, reason }),
        _ok: data => Object.assign({ success: true }, data || {}),
        CS: {
            getLiveCharacterForMutation: () => character,
            applyDomainFieldPatch: (id, patch) => {
                character.professions = patch.professions;
                return { success: true };
            }
        }
    };
    const names = [
        '_normaliseNewProfession', '_normaliseProfessionFieldHistory',
        '_resolveProfessionFieldHistory', '_normaliseSkillHistory',
        '_normaliseProfessionCompensationHistory', '_resolveProfessionCompensationHistory',
        '_appendProfessionCompensationHistory', 'getProfession', '_findProfessionIndex',
        'getProfessionAtYear', '_writeProfessions', 'updateProfession'
    ];
    const functions = names.map(name => extractFunction(source, name)).join('\n');
    vm.runInNewContext(functions +
        '\nthis.updateProfession = updateProfession; this.getProfessionAtYear = getProfessionAtYear;', context);

    const result = context.updateProfession('c1', 'smith', {
        baseSalary: 1500, customSalary: 1200
    }, { effectiveYear: 1920 });
    assert.equal(result.success, true);
    assert.deepEqual(JSON.parse(JSON.stringify(character.professions[0].compensationHistory)), [
        { year: 1920, baseSalary: 1000, customSalary: null, sequence: 0, source: 'legacy-baseline' },
        { year: 1920, baseSalary: 1500, customSalary: 1200, sequence: 1, source: 'profession-compensation-updated' }
    ]);
    const before = context.getProfessionAtYear('c1', 'smith', 1919);
    const after = context.getProfessionAtYear('c1', 'smith', 1920);
    assert.equal(before.profession.historicalSalaryTermsUnknown, true,
        'the legacy pre-change salary cannot be projected into an earlier year without a dated baseline');
    assert.equal(after.profession.baseSalary, 1500);
    assert.equal(after.profession.customSalary, 1200);
});

test('profession compensation cannot be changed outside its active interval', () => {
    const source = fs.readFileSync(
        path.join(__dirname, '..', 'js', 'character', 'character-commands.js'),
        'utf8'
    );
    const character = {
        id: 'c1', isDeleted: false,
        professions: [{
            id: 'smith', name: 'Smith', skillLevel: 50, startYear: 1900, endYear: 1910,
            baseSalary: 1000, customSalary: null, paysSalary: true,
            primary: false, specs: [], skillHistory: [],
            primaryHistory: [], specHistory: [], paysSalaryHistory: [],
            compensationHistory: []
        }]
    };
    const context = {
        _hasId: value => typeof value === 'string' && value.length > 0,
        _isPlainObject: value => !!value && Object.getPrototypeOf(value) === Object.prototype,
        _isMissing: value => value === undefined || value === null,
        _isValidSalaryOrMissing: value => value === undefined || value === null ||
            (typeof value === 'number' && Number.isFinite(value) && value >= 0),
        _professionCurrentYear: () => 1925,
        _fail: reason => ({ success: false, reason }),
        _ok: data => Object.assign({ success: true }, data || {}),
        CS: {
            getLiveCharacterForMutation: () => character,
            applyDomainFieldPatch: (id, patch) => {
                character.professions = patch.professions;
                return { success: true };
            }
        }
    };
    const names = [
        '_normaliseNewProfession', '_normaliseProfessionFieldHistory',
        '_resolveProfessionFieldHistory', '_normaliseSkillHistory',
        '_normaliseProfessionCompensationHistory', '_resolveProfessionCompensationHistory',
        '_appendProfessionCompensationHistory', 'getProfession', '_findProfessionIndex',
        'getProfessionAtYear', '_writeProfessions', 'updateProfession'
    ];
    const functions = names.map(name => extractFunction(source, name)).join('\n');
    vm.runInNewContext(functions + '\nthis.updateProfession = updateProfession;', context);
    const result = context.updateProfession('c1', 'smith', { baseSalary: 1500 }, { effectiveYear: 1911 });
    assert.equal(result.success, false);
    assert.match(result.reason, /only change while the profession is active/);
    assert.equal(character.professions[0].baseSalary, 1000);
    assert.deepEqual(character.professions[0].compensationHistory, []);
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
        getProfessionAtYear: (characterId, professionId, year) => {
            const profession = character.professions.find(item => item.id === professionId);
            if (!profession || year > profession.endYear || year < profession.startYear) return null;
            return { profession: Object.assign({}, profession) };
        },
        CS: { getLiveCharacterForMutation: () => character }
    };
    vm.runInNewContext(
        extractFunction(source, 'getProfessions') +
        '\nthis.getProfessions = getProfessions;',
        context
    );
    assert.equal(context.getProfessions('c1').length, 1);
    assert.equal(context.getProfessions('c1', 1920).length, 1);
    assert.equal(context.getProfessions('c1', 1925).length, 1);
    assert.equal(context.getProfessions('c1', 1926).length, 0);
});


test('profession skill history preserves stable operation identity through normalization', () => {
    const query = loadHistoricalProfessionQuery({
        id: 'smith', startYear: 1900, skillLevel: 40,
        skillHistory: [
            { year: 1900, skillLevel: 10, sequence: 0, source: 'profession-created' },
            { year: 1910, skillLevel: 40, sequence: 1, source: 'apprenticeship-annual-advance',
                operationId: 'apprenticeship:edge-1:annual_advance:1910' }
        ]
    }, 1910);
    const projected = query('c1', 'smith', 1910);
    assert.equal(projected.skillLevel, 40);
    assert.equal(projected.historicalSkillUnknown, false);
});
