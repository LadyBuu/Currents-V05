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
