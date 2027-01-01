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
    assert.match(implementation, /getCharacterLifeStateAtYear\(character, year\)/);
    assert.match(implementation, /updates: \{ isDeceased: shouldBeDeceased \}/);
    assert.match(implementation, /CS\.updateCharacters\(changes/);
    assert.match(implementation, /var saved = persist\(\)/);
    assert.match(implementation, /year-reconciliation-rollback/);
    assert.match(implementation, /In-memory life state was restored/);
    assert.doesNotMatch(implementation, /deathYear: null/);
    assert.match(commands, /'character-life-state'/);
    assert.match(commands, /reconcileLifeStateAtYear: reconcileLifeStateAtYear/);
});


test('selected historical world year remains editable in family and romance views', () => {
    const viewModels = fs.readFileSync(
        path.join(__dirname, '..', 'js', 'character', 'character-view-models.js'),
        'utf8'
    );
    const familyStart = viewModels.indexOf('function buildFamilyModel(');
    const familyEnd = viewModels.indexOf('function buildSkillsModel(', familyStart);
    const family = viewModels.slice(familyStart, familyEnd);
    assert.match(family, /var readOnlySnapshot = historicalYear && selectedWorldYear !== null && snapshotYear !== selectedWorldYear/);
    assert.match(family, /historicalSnapshot: readOnlySnapshot/);
    assert.doesNotMatch(family, /historicalSnapshot: historicalYear/);

    const romanceStart = viewModels.indexOf('function buildRomanceModel(');
    const romanceEnd = viewModels.indexOf('\n    function ', romanceStart + 20);
    const romance = viewModels.slice(romanceStart, romanceEnd);
    assert.match(romance, /var snapshotYear = currentYear/);
    assert.match(romance, /var readOnlySnapshot = false/);
    assert.match(romance, /historicalSnapshot: readOnlySnapshot/);
});

test('Skills tab passes the canonical selected world year instead of calling an undefined helper', () => {
    const skillsTab = fs.readFileSync(
        path.join(__dirname, '..', 'js', 'tabs', 'character-skills-tab.js'),
        'utf8'
    );
    assert.match(skillsTab, /var snapshotYear = typeof window\.getCurrentYear === 'function'/);
    assert.match(skillsTab, /VM\.buildSkillsModel\(context\.characterId, snapshotYear\)/);
    assert.doesNotMatch(skillsTab, /VM\.buildSkillsModel\(context\.characterId, _currentYear\(\)\)/);
});

test('dated life events preserve death and resurrection across repeated historical year changes', () => {
    const character = {
        birthYear: 1900,
        isDeceased: false,
        deathYear: 1920,
        lifeEvents: [
            { type: 'death', year: 1920, deathCause: 'illness' },
            { type: 'resurrection', year: 1925 },
            { type: 'death', year: 1930, deathCause: 'accident' }
        ]
    };
    const expected = [
        [1919, 'alive'],
        [1920, 'deceased'],
        [1924, 'deceased'],
        [1925, 'alive'],
        [1929, 'alive'],
        [1930, 'deceased'],
        [1922, 'deceased'],
        [1927, 'alive']
    ];
    for (const [year, status] of expected) {
        assert.equal(resolve(character, year).status, status, 'year ' + year);
    }
});

test('same-year life events use recorded order to resolve the final state', () => {
    const character = {
        birthYear: 1900,
        lifeEvents: [
            { type: 'death', year: 1920 },
            { type: 'resurrection', year: 1920 }
        ]
    };
    assert.equal(resolve(character, 1920).status, 'alive');
});

test('character commands preserve death facts and append a dated resurrection event', () => {
    const commands = fs.readFileSync(
        path.join(__dirname, '..', 'js', 'character', 'character-commands.js'),
        'utf8'
    );
    const restoreStart = commands.indexOf('function restoreLiving(characterId)');
    const reconcileStart = commands.indexOf('function reconcileLifeStateAtYear(', restoreStart);
    const restore = commands.slice(restoreStart, reconcileStart);
    assert.match(restore, /lifeEvents\.push\(\{ type: 'resurrection', year: resurrectionYear \}\)/);
    assert.match(restore, /lifeEvents: lifeEvents/);
    assert.doesNotMatch(restore, /deathYear: null/);
    assert.match(commands, /type: 'death',[\s\S]{0,180}year: deathData\.deathYear/);

    const state = fs.readFileSync(
        path.join(__dirname, '..', 'js', 'character', 'character-state.js'),
        'utf8'
    );
    assert.match(state, /lifeEvents: true/);
    assert.match(state, /lifeEvents: Array\.isArray\(c\.lifeEvents\)/);
});

test('life-state projection exposes the effective death year for the selected historical interval', () => {
    const character = {
        birthYear: 1900,
        lifeEvents: [
            { type: 'death', year: 1920 },
            { type: 'resurrection', year: 1925 },
            { type: 'death', year: 1930 }
        ]
    };
    assert.equal(resolve(character, 1922).deathYear, 1920);
    assert.equal(resolve(character, 1932).deathYear, 1930);
    assert.equal(resolve(character, 1927).deathYear, null);
});


test('editing the current death record also corrects its dated life event', () => {
    const commands = fs.readFileSync(
        path.join(__dirname, '..', 'js', 'character', 'character-commands.js'),
        'utf8'
    );
    const start = commands.indexOf('function updateDeathRecord(');
    const end = commands.indexOf('function restoreLiving(', start);
    const implementation = commands.slice(start, end);

    assert.match(implementation, /var lifeEvents = Array\.isArray\(character\.lifeEvents\)/);
    assert.match(implementation, /lifeEvent\.type !== 'death'/);
    assert.match(implementation, /lifeEvent\.year > latestLifeEvent\.year/);
    assert.match(implementation, /latestLifeEvent\.type === 'death'/);
    assert.doesNotMatch(implementation, /latestDeathIndex > latestResurrectionIndex/);
    assert.match(implementation, /correctedDeathEvent\.year = next\.deathYear/);
    assert.match(implementation, /correctedDeathEvent\.deathCause = next\.deathCause/);
    assert.match(implementation, /update\.lifeEvents = lifeEvents/);
    assert.match(implementation, /lifeEvents\.push\(correctedDeathEvent\)/);
});


test('partial legacy lifeEvents retain the missing top-level death interval without mutation', () => {
    const character = {
        birthYear: 1880,
        isDeceased: false,
        deathYear: 1920,
        lifeEvents: [{ type: 'resurrection', year: 1925 }]
    };
    const before = JSON.stringify(character);
    assert.equal(resolve(character, 1919).status, 'alive');
    assert.equal(resolve(character, 1920).status, 'deceased');
    assert.equal(resolve(character, 1924).status, 'deceased');
    assert.equal(resolve(character, 1925).status, 'alive');
    assert.equal(JSON.stringify(character), before);
});

test('legacy death summary uses snapshot state to order an otherwise missing same-year death', () => {
    const living = {
        birthYear: 1880,
        isDeceased: false,
        deathYear: 1920,
        lifeEvents: [{ type: 'resurrection', year: 1920 }]
    };
    const deceased = Object.assign({}, living, { isDeceased: true });
    assert.equal(resolve(living, 1920).status, 'alive');
    assert.equal(resolve(deceased, 1920).status, 'deceased');
});
