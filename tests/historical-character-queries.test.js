'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const vm = require('node:vm');
const path = require('node:path');

function loadQueries(records) {
    const timeSource = fs.readFileSync(path.join(__dirname, '..', 'js', 'core', 'time.js'), 'utf8');
    const querySource = fs.readFileSync(path.join(__dirname, '..', 'js', 'character', 'character-queries.js'), 'utf8');
    const window = {
        masterData: { data: { currentYear: 1921 } },
        CharacterState: {
            getCharacter: id => {
                const record = records.find(item => item.id === id);
                return record ? JSON.parse(JSON.stringify(record)) : null;
            },
            getAllCharacters: () => JSON.parse(JSON.stringify(records))
        },
        CharacterCommands: {
            getLiteracyAtYear: (id, year) => {
                const record = records.find(item => item.id === id);
                if (!record) return null;
                const history = Array.isArray(record.literacyHistory)
                    ? record.literacyHistory.filter(entry => entry &&
                        Number.isInteger(entry.year) && typeof entry.value === 'boolean' &&
                        entry.year <= year).slice().sort((a, b) =>
                            a.year - b.year || (a.sequence || 0) - (b.sequence || 0))
                    : [];
                if (history.length) {
                    return { isLiterate: history[history.length - 1].value, historicalUnknown: false };
                }
                if (year === 1921 && (!Array.isArray(record.literacyHistory) || record.literacyHistory.length === 0)) {
                    return { isLiterate: record.isLiterate === true, historicalUnknown: false };
                }
                return { isLiterate: null, historicalUnknown: true };
            },
            getTraitsAtYear: (id, year) => {
                const record = records.find(item => item.id === id);
                if (!record) return null;
                const history = Array.isArray(record.traitHistory)
                    ? record.traitHistory.filter(entry => entry &&
                        Number.isInteger(entry.year) && Array.isArray(entry.traits) &&
                        entry.year <= year).slice().sort((a, b) =>
                            a.year - b.year || (a.sequence || 0) - (b.sequence || 0))
                    : [];
                if (history.length) {
                    return { traits: history[history.length - 1].traits.slice(), historicalUnknown: false };
                }
                if (year === 1921 && (!Array.isArray(record.traitHistory) || record.traitHistory.length === 0)) {
                    return { traits: Array.isArray(record.traits) ? record.traits.slice() : [], historicalUnknown: false };
                }
                return { traits: null, historicalUnknown: true };
            }
        }
    };
    const context = { window, module: { exports: {} }, console };
    vm.runInNewContext(timeSource, context, { filename: 'js/core/time.js' });
    vm.runInNewContext(querySource, context, { filename: 'js/character/character-queries.js' });
    return context.module.exports;
}

test('explicit-year character projections resurrect historical state without mutating canonical records', () => {
    const records = [{
        id: 'c1',
        name: 'Ada',
        birthYear: 1900,
        isDeceased: true,
        deathYear: 1920,
        isDeleted: false
    }];
    const before = JSON.stringify(records);
    const queries = loadQueries(records);

    const alive = queries.getCharacterAtYear('c1', 1919);
    const dead = queries.getCharacterAtYear('c1', 1920);
    const aliveAgain = queries.getCharacterAtYear('c1', 1919);

    assert.equal(alive.isDeceased, false);
    assert.equal(alive.lifeState, 'alive');
    assert.equal(alive.age, 19);
    assert.equal(dead.isDeceased, true);
    assert.equal(dead.lifeState, 'deceased');
    assert.equal(dead.age, 20);
    assert.equal(aliveAgain.isDeceased, false);
    assert.equal(JSON.stringify(records), before);
});

test('year collections exclude not-yet-born characters and can filter deceased characters', () => {
    const queries = loadQueries([
        { id: 'born', birthYear: 1900, isDeceased: true, deathYear: 1920 },
        { id: 'future', birthYear: 1925, isDeceased: false },
        { id: 'legacy', birthYear: 1890, isDeceased: true, isDeleted: false }
    ]);

    const all = queries.getAllCharactersAtYear(1919);
    assert.deepEqual(Array.from(all, item => item.id), ['born', 'legacy']);
    assert.equal(all[0].isDeceased, false);
    assert.equal(all[1].lifeState, 'deceased_undated');

    const living = queries.getAllCharactersAtYear(1919, { includeDeceased: false });
    assert.deepEqual(Array.from(living, item => item.id), ['born']);
});

test('invalid years and missing characters return empty results', () => {
    const queries = loadQueries([{ id: 'c1', birthYear: 1900, isDeceased: false }]);
    assert.equal(queries.getCharacterAtYear('c1', 1919.5), null);
    assert.equal(queries.getCharacterAtYear('missing', 1919), null);
    assert.equal(queries.getAllCharactersAtYear(null).length, 0);
});


test('historical character projections resolve dated literacy without backfilling legacy state', () => {
    const queries = loadQueries([
        {
            id: 'dated', birthYear: 1880, isDeceased: false, isLiterate: true,
            literacyHistory: [
                { year: 1900, value: false, sequence: 0 },
                { year: 1915, value: true, sequence: 1 }
            ]
        },
        { id: 'legacy', birthYear: 1880, isDeceased: false, isLiterate: true }
    ]);
    const before = queries.getCharacterAtYear('dated', 1910);
    const after = queries.getCharacterAtYear('dated', 1915);
    const legacy = queries.getCharacterAtYear('legacy', 1910);
    assert.equal(before.isLiterate, false);
    assert.equal(before.historicalLiteracyUnknown, false);
    assert.equal(after.isLiterate, true);
    assert.equal(after.historicalLiteracyUnknown, false);
    assert.equal(legacy.isLiterate, null);
    assert.equal(legacy.historicalLiteracyUnknown, true);
});


test('historical character projections resolve dated traits and mark legacy trait history unknown', () => {
    const queries = loadQueries([
        {
            id: 'dated', birthYear: 1880, isDeceased: false,
            traits: ['brave'],
            traitHistory: [
                { year: 1900, traits: ['curious'], sequence: 0 },
                { year: 1915, traits: ['brave', 'kind'], sequence: 1 }
            ]
        },
        { id: 'legacy', birthYear: 1880, isDeceased: false, traits: ['brave'] }
    ]);
    const before = queries.getCharacterAtYear('dated', 1910);
    const after = queries.getCharacterAtYear('dated', 1915);
    const legacy = queries.getCharacterAtYear('legacy', 1910);
    assert.deepEqual(Array.from(before.traits), ['curious']);
    assert.equal(before.historicalTraitsUnknown, false);
    assert.deepEqual(Array.from(after.traits), ['brave', 'kind']);
    assert.equal(after.historicalTraitsUnknown, false);
    assert.equal(legacy.traits, null);
    assert.equal(legacy.historicalTraitsUnknown, true);
});
