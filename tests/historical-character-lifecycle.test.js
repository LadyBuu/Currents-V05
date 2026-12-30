'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const vm = require('node:vm');
const path = require('node:path');

function loadLifecycle(records) {
    const timeSource = fs.readFileSync(path.join(__dirname, '..', 'js', 'core', 'time.js'), 'utf8');
    const lifecycleSource = fs.readFileSync(path.join(__dirname, '..', 'js', 'character', 'character-lifecycle.js'), 'utf8');
    const window = {
        masterData: { data: { currentYear: 1921 } },
        CharacterState: {
            getCharacter: id => records.find(item => item.id === id) || null,
            getLiveCharacterForMutation: () => null,
            getLivingCharacters: () => []
        },
        CharacterCommands: { markDeceased: () => ({ success: true }) },
        MortalityRules: {},
        random: () => 0.99,
        LIFE_STAGES: {
            CHILD: { min: 0, max: 17, name: 'Child', group: 'young' },
            ADULT: { min: 18, max: 59, name: 'Adult', group: 'adult' },
            ELDER: { min: 60, max: null, name: 'Elder', group: 'elder' }
        },
        AGE_GROUPS: ['0-17', '18-59', '60+']
    };
    const context = { window, module: { exports: {} }, console, Math, Date };
    vm.runInNewContext(timeSource, context, { filename: 'js/core/time.js' });
    vm.runInNewContext(lifecycleSource, context, { filename: 'js/character/character-lifecycle.js' });
    return context.module.exports;
}

test('lifecycle explicit-year age and classifications use historical mortality', () => {
    const character = { id: 'c1', birthYear: 1900, isDeceased: true, deathYear: 1920 };
    const lifecycle = loadLifecycle([character]);

    assert.equal(lifecycle.getAgeAtYear('c1', 1919), 19);
    assert.equal(lifecycle.getAgeAtYear('c1', 1921), 20);
    assert.equal(lifecycle.getLifeStageAtYear('c1', 1919).name, 'Adult');
    assert.equal(lifecycle.getAgeGroupAtYear('c1', 1919), '18-59');
    assert.equal(lifecycle.isElderlyAtYear('c1', 1919), false);
    assert.equal(character.isDeceased, true);
});

test('historical age groups can include people alive in the selected year despite current death flags', () => {
    const character = { id: 'c1', birthYear: 1900, isDeceased: true, deathYear: 1920 };
    const lifecycle = loadLifecycle([character]);
    const grouped = lifecycle.groupCharactersByAgeGroupAtYear([character], 1919, false);

    assert.equal(grouped['18-59'].length, 1);
    assert.equal(grouped['18-59'][0].isDeceased, false);
    assert.equal(grouped['18-59'][0].snapshotYear, 1919);
    assert.equal(character.isDeceased, true);
});

test('historical lifecycle methods reject years before birth and invalid years', () => {
    const lifecycle = loadLifecycle([{ id: 'c1', birthYear: 1900, isDeceased: false }]);
    assert.equal(lifecycle.getAgeAtYear('c1', 1899), null);
    assert.equal(lifecycle.getAgeAtYear('c1', 1919.5), null);
    assert.equal(Object.keys(lifecycle.groupCharactersByAgeGroupAtYear([], 1919.5)).length, 0);
});
