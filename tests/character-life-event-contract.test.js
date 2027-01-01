'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');

function source(relative) {
    return fs.readFileSync(path.join(__dirname, '..', relative), 'utf8');
}

function loadFactory() {
    const window = {
        generateId: () => 'character-generated',
        CHARACTER_TRAIT_VALUES: [],
        isValidYear: year => Number.isInteger(year) && year >= -10000 && year <= 9999
    };
    const context = { window, module: { exports: {} }, Date, Set, Object, console };
    vm.runInNewContext(source('js/character/character-factory.js'), context, {
        filename: 'js/character/character-factory.js'
    });
    return context.module.exports;
}

function loadValidation() {
    const window = {};
    const context = { window, module: { exports: {} }, Date, Set, Object, console };
    vm.runInNewContext(source('js/core/time.js'), context, { filename: 'js/core/time.js' });
    vm.runInNewContext(source('js/core/validation.js'), context, { filename: 'js/core/validation.js' });
    return window;
}

test('new deceased characters receive a dated death fact during factory construction', () => {
    const factory = loadFactory();
    const built = factory.buildCharacter({
        name: 'Ada',
        birthYear: 1880,
        isDeceased: true,
        deathYear: 1920
    }, { currentYear: 1927 });

    assert.equal(built.success, true, built.reason);
    assert.deepEqual(
        Array.from(built.data.lifeEvents, event => ({ type: event.type, year: event.year })),
        [{ type: 'death', year: 1920 }]
    );
});

test('factory preserves supplied dated life history and rejects events before birth', () => {
    const factory = loadFactory();
    const lifeEvents = [
        { type: 'death', year: 1900, deathCause: 'natural' },
        { type: 'resurrection', year: 1905 },
        { type: 'custom_character_fact', year: 1910, detail: 'preserved' }
    ];
    const built = factory.buildCharacter({
        name: 'Ada',
        birthYear: 1880,
        lifeEvents
    }, { currentYear: 1927 });

    assert.equal(built.success, true, built.reason);
    assert.deepEqual(Array.from(built.data.lifeEvents), lifeEvents);
    assert.notStrictEqual(built.data.lifeEvents, lifeEvents);
    assert.notStrictEqual(built.data.lifeEvents[0], lifeEvents[0]);

    const invalid = factory.buildCharacter({
        name: 'Ada',
        birthYear: 1880,
        lifeEvents: [{ type: 'death', year: 1879 }]
    }, { currentYear: 1927 });
    assert.equal(invalid.success, false);
    assert.match(invalid.reason, /cannot be before birthYear/);
});

test('world import validation accepts resurrected history and historical selected-year state', () => {
    const validation = loadValidation();
    const livingAfterResurrection = {
        id: 'ada',
        name: 'Ada',
        birthYear: 1880,
        isDeceased: false,
        deathYear: 1920,
        lifeEvents: [
            { type: 'death', year: 1920, deathCause: 'natural' },
            { type: 'resurrection', year: 1925 }
        ]
    };
    const livingResult = validation.validateImportData({
        schemaVersion: 9,
        data: { currentYear: 1927, characters: [livingAfterResurrection], places: [] }
    });
    assert.equal(livingResult.isValid, true, livingResult.errors.join('; '));

    const envelopeLessResult = validation.validateImportData({
        characters: [livingAfterResurrection],
        places: []
    });
    assert.equal(envelopeLessResult.isValid, true, envelopeLessResult.errors.join('; '));

    const historicalResult = validation.validateImportData({
        schemaVersion: 9,
        data: {
            currentYear: 1922,
            characters: [Object.assign({}, livingAfterResurrection, { isDeceased: true })],
            places: []
        }
    });
    assert.equal(historicalResult.isValid, true, historicalResult.errors.join('; '));

    const inconsistent = validation.validateImportData({
        schemaVersion: 9,
        data: {
            currentYear: 1922,
            characters: [livingAfterResurrection],
            places: []
        }
    });
    assert.equal(inconsistent.isValid, false);
    assert.ok(inconsistent.errors.some(error => /does not match dated life history/.test(error)));
});

test('world import validation rejects malformed or pre-birth life events', () => {
    const validation = loadValidation();
    const malformed = validation.validateImportData({
        schemaVersion: 9,
        data: {
            currentYear: 1920,
            characters: [{
                id: 'ada',
                name: 'Ada',
                birthYear: 1880,
                isDeceased: false,
                lifeEvents: [{ type: 'death', year: 1879 }]
            }],
            places: []
        }
    });
    assert.equal(malformed.isValid, false);
    assert.ok(malformed.errors.some(error => /cannot be before birthYear/.test(error)));
});
