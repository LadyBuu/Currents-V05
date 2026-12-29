'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const vm = require('node:vm');
const path = require('node:path');

const source = fs.readFileSync(
    path.resolve(__dirname, '../js/names/name-queries.js'),
    'utf8'
);

function loadQueries(nameLists, locations) {
    const window = {
        getNameLists: () => nameLists,
        getCharacterById: () => null,
        pickRandom: values => values[0],
        CultureQueries: {
            getCultureForCharacter: () => null,
            getCultureById: id => id === 'culture-a' ? { id } : null,
            getPrimaryCultureForLocation: id => locations[id] || null
        }
    };
    vm.runInNewContext(source, { window, Map, Object, Array, Error });
    return window.NameQueries;
}

test('legacy country-keyed name pools resolve through primary culture', () => {
    const queries = loadQueries({
        'country-a': {
            male: ['Aldric'],
            female: ['Alda'],
            surnames: ['Stone'],
            rules: null
        }
    }, {
        'country-a': { id: 'culture-a' }
    });

    assert.equal(queries.getRandomName('culture-a', 'male'), 'Aldric');
    assert.equal(queries.getRandomName('culture-a', 'female'), 'Alda');
    assert.equal(queries.getRandomSurname('culture-a'), 'Stone');
    assert.deepEqual(Array.from(queries.getCultureIdsWithNameLists()), ['culture-a']);
});

test('canonical culture-keyed lists take precedence over legacy location lists', () => {
    const queries = loadQueries({
        'culture-a': { male: ['Canonical'], female: [], surnames: [], rules: null },
        'country-a': { male: ['Legacy'], female: [], surnames: [], rules: null }
    }, {
        'country-a': { id: 'culture-a' }
    });

    assert.equal(queries.getRandomName('culture-a', 'male'), 'Canonical');
});

test('ambiguous legacy location lists fail loudly instead of choosing arbitrary names', () => {
    const queries = loadQueries({
        'country-a': { male: ['A'], female: [], surnames: [], rules: null },
        'country-b': { male: ['B'], female: [], surnames: [], rules: null }
    }, {
        'country-a': { id: 'culture-a' },
        'country-b': { id: 'culture-a' }
    });

    assert.throws(
        () => queries.getRandomName('culture-a', 'male'),
        /multiple legacy location name lists/
    );
});
