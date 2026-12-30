'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const vm = require('node:vm');
const path = require('node:path');

const source = fs.readFileSync(
    path.join(__dirname, '..', 'js', 'core', 'time.js'),
    'utf8'
);
const context = { window: {} };
vm.runInNewContext(source, context, { filename: 'js/core/time.js' });

const resolve = context.window.getCharacterLifeStateAtYear;

test('historical character life state follows birth and death years without mutation', () => {
    const character = {
        birthYear: 1900,
        isDeceased: true,
        deathYear: 1920
    };
    const before = JSON.stringify(character);

    assert.deepEqual(
        JSON.parse(JSON.stringify(resolve(character, 1919))),
        { exists: true, alive: true, deceased: false, status: 'alive' }
    );
    assert.deepEqual(
        JSON.parse(JSON.stringify(resolve(character, 1920))),
        { exists: true, alive: false, deceased: true, status: 'deceased' }
    );
    assert.deepEqual(
        JSON.parse(JSON.stringify(resolve(character, 1921))),
        { exists: true, alive: false, deceased: true, status: 'deceased' }
    );
    assert.deepEqual(
        JSON.parse(JSON.stringify(resolve(character, 1919))),
        { exists: true, alive: true, deceased: false, status: 'alive' }
    );
    assert.deepEqual(
        JSON.parse(JSON.stringify(resolve(character, 1921))),
        { exists: true, alive: false, deceased: true, status: 'deceased' }
    );
    assert.equal(JSON.stringify(character), before);
});

test('character is not born before birth year', () => {
    assert.deepEqual(
        JSON.parse(JSON.stringify(resolve({ birthYear: 1900 }, 1899))),
        { exists: false, alive: false, deceased: false, status: 'not_born' }
    );
});

test('undated legacy deceased records remain deceased without an invented date', () => {
    assert.deepEqual(
        JSON.parse(JSON.stringify(resolve({ birthYear: 1900, isDeceased: true }, 1910))),
        { exists: true, alive: false, deceased: true, status: 'deceased_undated' }
    );
});

test('invalid chronology and invalid inputs return null', () => {
    assert.equal(resolve({ birthYear: 1900, deathYear: 1899 }, 1910), null);
    assert.equal(resolve({ birthYear: 1900 }, 1900.5), null);
    assert.equal(resolve(null, 1900), null);
    assert.equal(resolve({ birthYear: null }, 1900), null);
});


test('selected-year reconciliation restores dated character life state without clearing death records', () => {
    const commands = fs.readFileSync(path.join(__dirname, '..', 'js', 'character', 'character-commands.js'), 'utf8');
    const start = commands.indexOf('function reconcileLifeStateAtYear(');
    const end = commands.indexOf('function _isISOEmploymentDate(', start);
    const implementation = commands.slice(start, end);
    assert.match(implementation, /character\.deathYear <= year/);
    assert.match(implementation, /updates: \{ isDeceased: shouldBeDeceased \}/);
    assert.match(implementation, /CS\.updateCharacters\(changes/);
    assert.match(implementation, /var saved = persist\(\)/);
    assert.match(implementation, /year-reconciliation-rollback/);
    assert.match(implementation, /In-memory life state was restored/);
    assert.doesNotMatch(implementation, /deathYear: null/);
    assert.match(commands, /'character-life-state'/);
    assert.match(commands, /reconcileLifeStateAtYear: reconcileLifeStateAtYear/);
});
