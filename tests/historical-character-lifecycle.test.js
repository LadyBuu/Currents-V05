'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const vm = require('node:vm');
const path = require('node:path');

function extractFunction(source, name) {
    let start = source.indexOf('    async function ' + name + '(');
    if (start === -1) start = source.indexOf('    function ' + name + '(');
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

function loadLifecycle(records) {
    const timeSource = fs.readFileSync(path.join(__dirname, '..', 'js', 'core', 'time.js'), 'utf8');
    const lifecycleSource = fs.readFileSync(path.join(__dirname, '..', 'js', 'character', 'character-lifecycle.js'), 'utf8');
    const window = {
        masterData: { data: { currentYear: 1921 } },
        CharacterState: {
            getCharacter: id => records.find(item => item.id === id) || null,
            getLiveCharacterForMutation: id => records.find(item => item.id === id) || null,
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

test('retryDeathCascade retries failed consequences without rewriting the death record', () => {
    const character = {
        id: 'c1',
        birthYear: 1900,
        isDeceased: true,
        deathYear: 1920,
        deathCause: 'natural',
        lifeEvents: [{ type: 'death', year: 1920, deathCause: 'natural' }]
    };
    const lifecycle = loadLifecycle([character]);
    let attempts = 0;
    const unregister = lifecycle.registerDeathHandler((characterId, options) => {
        attempts++;
        assert.equal(characterId, 'c1');
        assert.equal(options.deathYear, 1920);
        return attempts === 1
            ? { success: false, code: 'TEMPORARY_FAILURE', reason: 'Retry me.' }
            : { success: true };
    });

    const first = lifecycle.retryDeathCascade('c1');
    assert.equal(first.success, false);
    assert.equal(first.code, 'DEATH_CASCADE_PARTIAL_FAILURE');
    assert.equal(first.deathYear, 1920);

    const originalLifeEvents = JSON.stringify(character.lifeEvents);
    const second = lifecycle.retryDeathCascade('c1');
    assert.equal(second.success, true);
    assert.equal(second.code, 'DEATH_CASCADE_REPAIRED');
    assert.equal(second.deathYear, 1920);
    assert.equal(attempts, 2);
    assert.equal(character.isDeceased, true);
    assert.equal(character.deathYear, 1920);
    assert.equal(JSON.stringify(character.lifeEvents), originalLifeEvents);
    unregister();
});

test('retryDeathCascade refuses living characters and invalid death years', () => {
    const living = { id: 'living', birthYear: 1900, isDeceased: false };
    const invalid = { id: 'invalid', birthYear: 1900, isDeceased: true, deathYear: '1920' };
    const lifecycle = loadLifecycle([living, invalid]);

    assert.equal(lifecycle.retryDeathCascade('living').code, 'CHARACTER_NOT_DECEASED');
    assert.equal(lifecycle.retryDeathCascade('invalid').code, 'INVALID_DEATH_YEAR');
    assert.equal(lifecycle.retryDeathCascade('missing').code, 'CHARACTER_NOT_FOUND');
});


test('legacy lifecycle classifiers accept an explicit historical year without changing current-state defaults', () => {
    const character = { id: 'c1', birthYear: 1900, isDeceased: true, deathYear: 1920 };
    const lifecycle = loadLifecycle([character]);

    assert.equal(lifecycle.getLifeStage(character, 1919).name, 'Adult');
    assert.equal(lifecycle.getLifeStageName(character, 1919), 'Adult');
    assert.equal(lifecycle.getAgeGroup(character, 1919), '18-59');
    assert.equal(lifecycle.isElderly(character, 1919), false);

    const historicalGroups = lifecycle.groupCharactersByAgeGroup([character], true, 1919);
    assert.equal(historicalGroups['18-59'].length, 1);
    assert.equal(historicalGroups['18-59'][0].isDeceased, false);
    assert.equal(historicalGroups['18-59'][0].age, 19);

    const currentGroups = lifecycle.groupCharactersByAgeGroup([character], true);
    assert.equal(currentGroups['18-59'].length, 0);
    assert.equal(character.isDeceased, true);
});

test('explicit-year lifecycle classifiers reject invalid historical years', () => {
    const character = { id: 'c1', birthYear: 1900, isDeceased: false };
    const lifecycle = loadLifecycle([character]);

    assert.equal(lifecycle.getLifeStage(character, 1919.5), null);
    assert.equal(lifecycle.getLifeStageName(character, 1919.5), null);
    assert.equal(lifecycle.getAgeGroup(character, 1919.5), null);
    assert.equal(lifecycle.isElderly(character, 1919.5), null);
    assert.equal(Object.keys(lifecycle.groupCharactersByAgeGroup([character], true, 1919.5)).length, 0);
});


test('seeded mortality rolls are stable for each character and year regardless of iteration order', async () => {
    const source = fs.readFileSync(
        path.join(__dirname, '..', 'js', 'character', 'character-lifecycle.js'),
        'utf8'
    );
    const records = [
        { id: 'alpha', birthYear: 1880, isDeceased: false },
        { id: 'beta', birthYear: 1890, isDeceased: false }
    ];
    async function run(order, year) {
        const observed = [];
        const context = {
            _isPlainObject: value => value !== null && typeof value === 'object' && !Array.isArray(value),
            _isValidYear: value => Number.isInteger(value) && value > 0,
            _evaluateCharacterForYear: (character, evaluatedYear, options) => {
                observed.push({
                    id: character.id,
                    year: evaluatedYear,
                    mortalityRoll: options.random(),
                    causeRoll: options.random()
                });
                return { died: false };
            },
            _processSettlementsForYear: () => null,
            CS: {
                getLivingCharacters: () => order.map(id => records.find(record => record.id === id)),
                getLiveCharacterForMutation: id => records.find(record => record.id === id)
            },
            window: { getCurrentYear: () => 1900 },
            console
        };
        vm.runInNewContext(
            extractFunction(source, '_mortalityOperationSignature') +
            '\n' + extractFunction(source, '_mortalityOperationIdFor') +
            '\n' + extractFunction(source, '_createSeededMortalityRandom') +
            '\n' + extractFunction(source, 'advanceMortality') +
            '\nthis.advanceMortality = advanceMortality;',
            context
        );
        const result = await context.advanceMortality(1, {
            startYear: year,
            seed: 'annual-seed-01',
            skipSettlements: true
        });
        assert.equal(result.success, true);
        return observed.sort((a, b) => a.id.localeCompare(b.id));
    }

    const first = await run(['alpha', 'beta'], 1910);
    const replay = await run(['beta', 'alpha'], 1910);
    const nextYear = await run(['alpha', 'beta'], 1911);
    assert.deepEqual(first, replay);
    assert.notDeepEqual(first, nextYear);
});

test('seeded mortality rejects invalid seed values before evaluating characters', async () => {
    const source = fs.readFileSync(
        path.join(__dirname, '..', 'js', 'character', 'character-lifecycle.js'),
        'utf8'
    );
    const context = {
        _isPlainObject: value => value !== null && typeof value === 'object' && !Array.isArray(value),
        _isValidYear: value => Number.isInteger(value) && value > 0,
        window: { getCurrentYear: () => 1900 },
        CS: { getLivingCharacters: () => [] },
        console
    };
    vm.runInNewContext(
        extractFunction(source, 'advanceMortality') +
        '\nthis.advanceMortality = advanceMortality;',
        context
    );
    const result = await context.advanceMortality(1, { startYear: 1900, seed: { bad: true } });
    assert.equal(result.success, false);
    assert.match(result.reason, /seed must be a string or finite number/);
});


test('mortality preview is explicit-year, non-mutating and respects simulated deaths and births', () => {
    const source = fs.readFileSync(
        path.join(__dirname, '..', 'js', 'character', 'character-lifecycle.js'),
        'utf8'
    );
    const records = [
        { id: 'alpha', name: 'Alpha', birthYear: 1890 },
        { id: 'beta', name: 'Beta', birthYear: 1911 }
    ];
    const before = JSON.stringify(records);
    const evaluated = [];
    let committedDeaths = 0;
    let settlementRuns = 0;
    const context = {
        window: {
            getCharacters: () => records,
            getCharacterLifeStateAtYear: (character, year) => {
                if (year < character.birthYear) {
                    return { exists: false, alive: false };
                }
                if (typeof character.deathYear === 'number' && year >= character.deathYear) {
                    return { exists: true, alive: false, deceased: true };
                }
                return { exists: true, alive: true, deceased: false };
            },
            markDeceased: () => { committedDeaths++; },
            SettlementAnnualProcessor: {
                processAllSettlementsAnnual: () => { settlementRuns++; }
            }
        },
        _isValidYear: year => Number.isInteger(year) && year > 0,
        _isPlainObject: value => value !== null && typeof value === 'object' && !Array.isArray(value),
        _createSeededMortalityRandom: (seed, id, year) => () => 0.5,
        _evaluateCharacterForYear: (character, year) => {
            evaluated.push({ id: character.id, year });
            return (character.id === 'alpha' && year === 1911) ||
                (character.id === 'beta' && year === 1912)
                ? { died: true, cause: 'natural', causeDetail: 'Natural causes', ageAtDeath: year - character.birthYear }
                : { died: false };
        }
    };
    vm.runInNewContext(
        extractFunction(source, 'previewMortality') + '\nthis.previewMortality = previewMortality;',
        context
    );

    const result = context.previewMortality(2, { startYear: 1910, seed: 'preview-1' });
    assert.equal(result.success, true);
    assert.equal(result.previewOnly, true);
    assert.deepEqual(Array.from(result.evaluatedYears), [1911, 1912]);
    assert.deepEqual(Array.from(result.predictions, item => [item.characterId, item.deathYear]), [
        ['alpha', 1911],
        ['beta', 1912]
    ]);
    assert.equal(result.predictionCount, 2);
    assert.equal(committedDeaths, 0);
    assert.equal(settlementRuns, 0);
    assert.equal(JSON.stringify(records), before);
    assert.deepEqual(evaluated, [
        { id: 'alpha', year: 1911 },
        { id: 'beta', year: 1911 },
        { id: 'beta', year: 1912 }
    ]);
});

test('mortality preview requires an explicit year and reports a capped preview', () => {
    const source = fs.readFileSync(
        path.join(__dirname, '..', 'js', 'character', 'character-lifecycle.js'),
        'utf8'
    );
    const records = [{ id: 'alpha', birthYear: 1890 }];
    const context = {
        window: {
            getCharacters: () => records,
            getCharacterLifeStateAtYear: () => ({ exists: true, alive: true })
        },
        _isValidYear: year => Number.isInteger(year) && year > 0,
        _isPlainObject: value => value !== null && typeof value === 'object' && !Array.isArray(value),
        _createSeededMortalityRandom: () => () => 0.5,
        _evaluateCharacterForYear: (character, year) => ({
            died: true, cause: 'natural', causeDetail: '', ageAtDeath: year - character.birthYear
        })
    };
    vm.runInNewContext(
        extractFunction(source, 'previewMortality') + '\nthis.previewMortality = previewMortality;',
        context
    );

    const missingYear = context.previewMortality(1, {});
    assert.equal(missingYear.success, false);
    assert.match(missingYear.reason, /explicit valid world year/);

    const capped = context.previewMortality(5, { startYear: 1900, maxDeaths: 1, seed: 'cap' });
    assert.equal(capped.success, true);
    assert.equal(capped.predictionCount, 1);
    assert.equal(capped.truncated, true);
    assert.deepEqual(Array.from(capped.evaluatedYears), [1901]);
});


test('mortality never processes settlement finance and rejects the legacy opt-in', async () => {
    const source = fs.readFileSync(
        path.join(__dirname, '..', 'js', 'character', 'character-lifecycle.js'),
        'utf8'
    );
    let settlementRuns = 0;
    const context = {
        window: { getCurrentYear: () => 1900 },
        _isPlainObject: value => value !== null && typeof value === 'object' && !Array.isArray(value),
        _isValidYear: year => Number.isInteger(year) && year > 0,
        CS: { getLivingCharacters: () => [] },
        _processSettlementsForYear: year => {
            settlementRuns++;
            return { year, failures: [] };
        }
    };
    vm.runInNewContext(
        extractFunction(source, '_mortalityOperationSignature') +
        '\n' + extractFunction(source, '_mortalityOperationIdFor') +
        '\n' + extractFunction(source, 'advanceMortality') +
        '\nthis.advanceMortality = advanceMortality;',
        context
    );

    const mortalityOnly = await context.advanceMortality(2, { startYear: 1900 });
    assert.equal(mortalityOnly.success, true);
    assert.equal(mortalityOnly.settlementsSkipped, true);
    assert.equal(settlementRuns, 0);

    const legacyCombined = await context.advanceMortality(2, {
        startYear: 1900,
        processSettlements: true
    });
    assert.equal(legacyCombined.success, false);
    assert.equal(legacyCombined.code, 'MORTALITY_SETTLEMENT_OWNERSHIP');
    assert.equal(settlementRuns, 0);
});


test('mortality preview and forward commitment share a stable default seed for the same start year', async () => {
    const source = fs.readFileSync(
        path.join(__dirname, '..', 'js', 'character', 'character-lifecycle.js'),
        'utf8'
    );
    const characters = [
        { id: 'alpha', name: 'Alpha', birthYear: 1890, isDeceased: false },
        { id: 'beta', name: 'Beta', birthYear: 1895, isDeceased: false }
    ];
    const expectedSeed = 'currents-mortality-v1';
    const previewSeeds = [];
    const previewContext = {
        window: {
            getCharacters: () => characters,
            getCharacterLifeStateAtYear: () => ({ exists: true, alive: true })
        },
        _isValidYear: year => Number.isInteger(year) && year > 0,
        _isPlainObject: value => value !== null && typeof value === 'object' && !Array.isArray(value),
        _createSeededMortalityRandom: (seed, id, year) => {
            previewSeeds.push({ seed, id, year });
            return () => 0.9;
        },
        _evaluateCharacterForYear: (character, year, options) => ({
            died: options.random() < 0.5
        })
    };
    vm.runInNewContext(
        extractFunction(source, 'previewMortality') + '\nthis.previewMortality = previewMortality;',
        previewContext
    );

    const previewA = previewContext.previewMortality(2, { startYear: 1900 });
    const previewB = previewContext.previewMortality(2, { startYear: 1900 });
    assert.equal(previewA.seed, expectedSeed);
    assert.equal(previewA.deterministic, true);
    assert.deepEqual(
        Array.from(previewA.predictions, item => item.characterId),
        Array.from(previewB.predictions, item => item.characterId)
    );
    assert.ok(previewSeeds.every(item => item.seed === expectedSeed));

    const living = characters.slice();
    const commitmentSeeds = [];
    const commitmentContext = {
        window: { getCurrentYear: () => 1900 },
        _isValidYear: year => Number.isInteger(year) && year > 0,
        _isPlainObject: value => value !== null && typeof value === 'object' && !Array.isArray(value),
        CS: {
            getLivingCharacters: () => living.slice(),
            getLiveCharacterForMutation: id => living.find(character => character.id === id) || null
        },
        _createSeededMortalityRandom: (seed, id, year) => {
            commitmentSeeds.push({ seed, id, year });
            return () => 0.9;
        },
        _evaluateCharacterForYear: (character, year, options) => ({
            died: options.random() < 0.5
        }),
        _die: () => ({ ok: true })
    };
    vm.runInNewContext(
        extractFunction(source, '_mortalityOperationSignature') +
        '\n' + extractFunction(source, '_mortalityOperationIdFor') +
        '\n' + extractFunction(source, 'advanceMortality') +
        '\nthis.advanceMortality = advanceMortality;',
        commitmentContext
    );

    const committedA = await commitmentContext.advanceMortality(2, { startYear: 1900 });
    const committedB = await commitmentContext.advanceMortality(2, { startYear: 1900 });
    assert.equal(committedA.seed, expectedSeed);
    assert.equal(committedA.deterministic, true);
    assert.equal(committedA.deathCount, 0);
    assert.equal(committedB.deathCount, 0);
    assert.ok(commitmentSeeds.every(item => item.seed === expectedSeed));
});


test('default mortality rolls are stable for overlapping and segmented year ranges', async () => {
    const source = fs.readFileSync(
        path.join(__dirname, '..', 'js', 'character', 'character-lifecycle.js'),
        'utf8'
    );
    const records = [
        { id: 'alpha', birthYear: 1880, isDeceased: false },
        { id: 'beta', birthYear: 1890, isDeceased: false }
    ];

    async function seedsFor(startYear, yearsAdvanced) {
        const observed = [];
        const context = {
            _isPlainObject: value => value !== null && typeof value === 'object' && !Array.isArray(value),
            _isValidYear: value => Number.isInteger(value) && value > 0,
            _createSeededMortalityRandom: (seed, characterId, year) => {
                observed.push({ id: characterId, year, seed });
                return () => 0.5;
            },
            _evaluateCharacterForYear: () => ({ died: false }),
            CS: {
                getLivingCharacters: () => records,
                getLiveCharacterForMutation: id => records.find(record => record.id === id) || null
            },
            window: { getCurrentYear: () => 1900 },
            console
        };
        vm.runInNewContext(
            extractFunction(source, '_mortalityOperationSignature') +
            String.fromCharCode(10) + extractFunction(source, '_mortalityOperationIdFor') +
            String.fromCharCode(10) + extractFunction(source, 'advanceMortality') +
            String.fromCharCode(10) + 'this.advanceMortality = advanceMortality;',
            context
        );
        const result = await context.advanceMortality(yearsAdvanced, { startYear });
        assert.equal(result.success, true);
        return observed;
    }

    const longRun = (await seedsFor(1900, 2)).filter(item => item.year === 1902);
    const segmentedRun = (await seedsFor(1901, 1)).filter(item => item.year === 1902);
    assert.deepEqual(segmentedRun, longRun);
    assert.ok(longRun.every(item => item.seed === 'currents-mortality-v1'));
});


test('historical age uses the death event for the selected life cycle', () => {
    const character = {
        id: 'multi-life',
        birthYear: 1900,
        isDeceased: true,
        deathYear: 1930,
        lifeEvents: [
            { type: 'death', year: 1920, deathCause: 'illness' },
            { type: 'resurrection', year: 1925 },
            { type: 'death', year: 1930, deathCause: 'accident' }
        ]
    };
    const lifecycle = loadLifecycle([character]);

    assert.equal(lifecycle.getAgeAtYear('multi-life', 1919), 19);
    assert.equal(lifecycle.getAgeAtYear('multi-life', 1922), 20);
    assert.equal(lifecycle.getAgeAtYear('multi-life', 1927), 27);
    assert.equal(lifecycle.getAgeAtYear('multi-life', 1931), 30);
    assert.equal(character.deathYear, 1930);
});

test('same-year death and resurrection ordering follows life-event array order', () => {
    const deathThenResurrection = {
        id: 'alive-at-year-end',
        birthYear: 1900,
        isDeceased: true,
        deathYear: 1920,
        lifeEvents: [
            { type: 'death', year: 1920 },
            { type: 'resurrection', year: 1920 }
        ]
    };
    const resurrectionThenDeath = {
        id: 'deceased-at-year-end',
        birthYear: 1900,
        isDeceased: true,
        deathYear: 1920,
        lifeEvents: [
            { type: 'resurrection', year: 1920 },
            { type: 'death', year: 1920 }
        ]
    };
    const lifecycle = loadLifecycle([deathThenResurrection, resurrectionThenDeath]);
    const timeSource = fs.readFileSync(path.join(__dirname, '..', 'js', 'core', 'time.js'), 'utf8');
    const timeWindow = { masterData: { data: { currentYear: 1921 } } };
    vm.runInNewContext(timeSource, { window: timeWindow, console, Math, Date });

    assert.equal(
        timeWindow.getCharacterLifeStateAtYear(deathThenResurrection, 1920).deceased,
        false
    );
    assert.equal(
        timeWindow.getCharacterLifeStateAtYear(resurrectionThenDeath, 1920).deceased,
        true
    );
    assert.equal(lifecycle.getAgeAtYear('alive-at-year-end', 1920), 20);
    assert.equal(lifecycle.getAgeAtYear('deceased-at-year-end', 1920), 20);
    assert.equal(lifecycle.getLifeStageAtYear('alive-at-year-end', 1920).name, 'Adult');
    assert.equal(lifecycle.getLifeStageAtYear('deceased-at-year-end', 1920).name, 'Adult');
    assert.equal(deathThenResurrection.isDeceased, true);
    assert.equal(resurrectionThenDeath.isDeceased, true);
});


test('persisted mortality operations are idempotent and reject parameter reuse', async () => {
    const source = fs.readFileSync(
        path.join(__dirname, '..', 'js', 'character', 'character-lifecycle.js'),
        'utf8'
    );
    let evaluations = 0;
    let saves = 0;
    let flushes = 0;
    const window = {
        masterData: { data: { mortalityOperations: [] } },
        getCurrentYear: () => 1900,
        markDataDirty() {},
        saveMasterData() { saves++; return true; },
        WorldStore: {
            active: () => true,
            async flush() { flushes++; await Promise.resolve(); return true; }
        }
    };
    const context = {
        window,
        _hasId: value => typeof value === 'string' && value.length > 0,
        _isPlainObject: value => value !== null && typeof value === 'object' && !Array.isArray(value),
        _isValidYear: value => Number.isInteger(value) && value >= 1,
        _createSeededMortalityRandom: () => () => 0.99,
        _evaluateCharacterForYear: () => { evaluations++; return { died: false }; },
        _mortalityOperationCollection: () => window.masterData.data.mortalityOperations,
        _mortalityOperationSignature: (start, count, seed, max) => JSON.stringify({
            startYear: start, yearsAdvanced: count, seed, maxDeaths: max === Infinity ? null : max
        }),
        _mortalityOperationIdFor: signature => 'mortality-' + signature.length,
        _persistMortalityOperation: () => { saves++; return true; },
        _mortalityOperationCharacters: () => [],
        _mortalityOperationDeathEvents: () => [],
        _hasIdInList: (list, id) => Array.isArray(list) && list.includes(id),
        _removeIdFromList: (list, id) => list.filter(item => item !== id),
        _mortalityOperationResult: operation => ({
            success: operation.status === 'completed',
            operationId: operation.id,
            status: operation.status,
            replayed: true,
            deathCount: operation.deaths.length
        }),
        _recoverMortalityOperationCascades: () => ({ success: true }),
        CS: { getLivingCharacters: () => [], getLiveCharacterForMutation: () => null },
        console,
        Date,
        Math
    };
    vm.runInNewContext(
        [
            '_mortalityOperationSignature', '_mortalityOperationIdFor',
            '_mortalityOperationCollection', '_persistMortalityOperation',
            '_mortalityOperationCharacters', '_mortalityOperationDeathEvents',
            '_mortalityLifeEventSignature', '_snapshotMortalitySubjects',
            '_validateMortalitySubject', '_hasIdInList', '_removeIdFromList',
            '_mortalityOperationResult',
            '_recoverMortalityOperationCascades', '_createSeededMortalityRandom',
            'advanceMortality'
        ].map(name => extractFunction(source, name)).join('\n') +
        '\nthis.advanceMortality = advanceMortality;',
        context
    );

    const first = await context.advanceMortality(1, { startYear: 1900, operationId: 'batch-1' });
    assert.equal(first.success, true);
    assert.equal(first.status, 'completed');
    assert.equal(first.operationId, 'batch-1');
    assert.ok(saves >= 2);
    assert.ok(flushes >= 2, 'every journal checkpoint must await the durable IndexedDB flush');

    const replay = await context.advanceMortality(1, { startYear: 1900, operationId: 'batch-1' });
    assert.equal(replay.success, true);
    assert.equal(replay.replayed, true);
    assert.equal(evaluations, 0);

    const conflict = await context.advanceMortality(2, { startYear: 1900, operationId: 'batch-1' });
    assert.equal(conflict.success, false);
    assert.equal(conflict.code, 'MORTALITY_OPERATION_ID_CONFLICT');
    assert.equal(evaluations, 0);
});

test('persisted mortality resumes a death whose cascade was interrupted after its dated death fact was saved', async () => {
    const source = fs.readFileSync(
        path.join(__dirname, '..', 'js', 'character', 'character-lifecycle.js'),
        'utf8'
    );
    const character = {
        id: 'already-died',
        name: 'Already Died',
        birthYear: 1850,
        isDeceased: true,
        deathYear: 1901,
        lifeEvents: [{
            type: 'death',
            year: 1901,
            deathCause: 'natural',
            mortalityOperationId: 'batch-recovery'
        }]
    };
    const signature = JSON.stringify({
        startYear: 1900,
        yearsAdvanced: 1,
        seed: 'currents-mortality-v1',
        maxDeaths: null,
        policyVersion: 'currents-mortality-policy-v1'
    });
    const operation = {
        id: 'batch-recovery',
        signature,
        startYear: 1900,
        yearsAdvanced: 1,
        seed: 'currents-mortality-v1',
        maxDeaths: null,
        policyVersion: 'currents-mortality-policy-v1',
        subjects: [{
            characterId: 'already-died',
            birthYear: 1850,
            gender: null,
            lifeEventSignature: '[]'
        }],
        status: 'running',
        completedThroughYear: 1900,
        deaths: [],
        skipped: [],
        cascadeFailures: [],
        pendingCascadeCharacterIds: ['already-died'],
        completedCascadeCharacterIds: [],
        createdAt: '2027-01-01T00:00:00.000Z',
        updatedAt: '2027-01-01T00:00:00.000Z'
    };
    let cascadeRetries = 0;
    let saves = 0;
    const window = {
        masterData: { data: { mortalityOperations: [operation] } },
        getCurrentYear: () => 1900,
        markDataDirty() {},
        saveMasterData() { saves++; return true; }
    };
    const context = {
        window,
        _hasId: value => typeof value === 'string' && value.length > 0,
        _isPlainObject: value => value !== null && typeof value === 'object' && !Array.isArray(value),
        _isValidYear: value => Number.isInteger(value) && value >= 1,
        _createSeededMortalityRandom: () => () => 0.99,
        _evaluateCharacterForYear: () => { throw new Error('Already completed death year must not be re-evaluated.'); },
        _mortalityOperationCollection: () => window.masterData.data.mortalityOperations,
        _mortalityOperationSignature: (start, count, seed, max) => JSON.stringify({
            startYear: start, yearsAdvanced: count, seed, maxDeaths: max === Infinity ? null : max
        }),
        _mortalityOperationIdFor: signature => 'mortality-' + signature.length,
        _persistMortalityOperation: () => { saves++; return true; },
        _mortalityOperationCharacters: () => [character],
        _mortalityOperationDeathEvents: operationId => {
            if (operationId !== 'batch-recovery') return [];
            return [{
                characterId: character.id, name: character.name, surname: '',
                deathYear: 1901, deathCause: 'natural', deathCauseDetail: '', ageAtDeath: 51
            }];
        },
        _hasIdInList: (list, id) => Array.isArray(list) && list.includes(id),
        _removeIdFromList: (list, id) => list.filter(item => item !== id),
        _mortalityOperationResult: operation => ({
            success: operation.status === 'completed',
            operationId: operation.id,
            status: operation.status,
            deathCount: operation.deaths.length,
            pendingCascadeCharacterIds: operation.pendingCascadeCharacterIds.slice()
        }),
        _recoverMortalityOperationCascades: null,
        retryDeathCascade: id => {
            assert.equal(id, 'already-died');
            cascadeRetries++;
            return { success: true };
        },
        CS: {
            getAllCharacters: () => [character],
            getLivingCharacters: () => [],
            getLiveCharacterForMutation: () => character
        },
        console,
        Date,
        Math
    };
    vm.runInNewContext(
        [
            '_mortalityOperationSignature', '_mortalityOperationIdFor',
            '_mortalityOperationCollection', '_persistMortalityOperation',
            '_mortalityOperationCharacters', '_mortalityOperationDeathEvents',
            '_mortalityLifeEventSignature', '_snapshotMortalitySubjects',
            '_validateMortalitySubject', '_hasIdInList', '_removeIdFromList',
            '_mortalityOperationResult',
            '_recoverMortalityOperationCascades', '_createSeededMortalityRandom',
            'advanceMortality'
        ].map(name => extractFunction(source, name)).join('\n') +
        '\nthis.advanceMortality = advanceMortality;',
        context
    );

    const result = await context.advanceMortality(1, { startYear: 1900, operationId: 'batch-recovery' });
    assert.equal(result.success, true);
    assert.equal(result.status, 'completed');
    assert.equal(cascadeRetries, 1);
    assert.equal(result.deathCount, 1);
    assert.deepEqual(Array.from(operation.pendingCascadeCharacterIds), []);
    assert.deepEqual(Array.from(operation.completedCascadeCharacterIds), ['already-died']);
});


test('mortality operation recovery can retry a dated death after a later resurrection', () => {
    const character = {
        id: 'resurrected-after-failure',
        birthYear: 1880,
        isDeceased: false,
        deathYear: null,
        lifeEvents: [
            { type: 'death', year: 1920, deathCause: 'natural', mortalityOperationId: 'mortality-op-1' },
            { type: 'resurrection', year: 1925 }
        ]
    };
    const lifecycle = loadLifecycle([character]);
    let attempts = 0;
    const unregister = lifecycle.registerDeathHandler((characterId, options) => {
        attempts++;
        assert.equal(characterId, character.id);
        assert.equal(options.deathYear, 1920);
        return { success: true };
    });

    const result = lifecycle.retryDeathCascade(character.id, {
        deathYear: 1920,
        operationId: 'mortality-op-1'
    });
    assert.equal(result.success, true);
    assert.equal(result.deathYear, 1920);
    assert.equal(result.operationId, 'mortality-op-1');
    assert.equal(attempts, 1);
    assert.equal(character.isDeceased, false);
    unregister();
});


test('persisted forward mortality rejects custom callbacks that cannot be replayed after reload', async () => {
    const source = fs.readFileSync(
        path.join(__dirname, '..', 'js', 'character', 'character-lifecycle.js'),
        'utf8'
    );
    const window = {
        masterData: { data: { mortalityOperations: [] } },
        getCurrentYear: () => 1900
    };
    const context = {
        window,
        _isPlainObject: value => value !== null && typeof value === 'object' && !Array.isArray(value),
        _isValidYear: value => Number.isInteger(value) && value > 0,
        _mortalityOperationSignature: (start, count, seed, max) => JSON.stringify([start, count, seed, max]),
        _mortalityOperationIdFor: signature => 'mortality-' + signature.length,
        CS: { getLivingCharacters: () => [] },
        console
    };
    vm.runInNewContext(
        extractFunction(source, '_mortalityOperationSignature') +
        '\n' + extractFunction(source, '_mortalityOperationIdFor') +
        '\n' + extractFunction(source, 'advanceMortality') +
        '\nthis.advanceMortality = advanceMortality;',
        context
    );

    for (const options of [
        { random: () => 0.1 },
        { getMortalityRate: () => 1 },
        { chooseDeathCause: () => ({ deathCause: 'natural' }) }
    ]) {
        const result = await context.advanceMortality(1, Object.assign({
            startYear: 1900
        }, options));
        assert.equal(result.success, false);
        assert.equal(result.code, 'NON_REPLAYABLE_MORTALITY_CALLBACK');
    }
    assert.deepEqual(Array.from(window.masterData.data.mortalityOperations), []);
});


test('persisted mortality refuses to mutate characters when the IndexedDB journal flush fails', async () => {
    const source = fs.readFileSync(
        path.join(__dirname, '..', 'js', 'character', 'character-lifecycle.js'),
        'utf8'
    );
    let evaluations = 0;
    let deathWrites = 0;
    const character = {
        id: 'should-not-be-evaluated',
        birthYear: 1880,
        gender: 'female',
        isDeceased: false,
        lifeEvents: []
    };
    const window = {
        masterData: { data: { mortalityOperations: [] } },
        getCurrentYear: () => 1900,
        markDataDirty() {},
        saveMasterData: () => true,
        WorldStore: {
            active: () => true,
            flush: async () => false
        }
    };
    const context = {
        window,
        _hasId: value => typeof value === 'string' && value.length > 0,
        _isPlainObject: value => value !== null && typeof value === 'object' && !Array.isArray(value),
        _isValidYear: value => Number.isInteger(value) && value > 0,
        _mortalityOperationSignature: (start, count, seed, max) => JSON.stringify([start, count, seed, max]),
        _mortalityOperationIdFor: signature => 'mortality-' + signature.length,
        CS: {
            getLivingCharacters: () => [character],
            getLiveCharacterForMutation: id => id === character.id ? character : null
        },
        _evaluateCharacterForYear: () => {
            evaluations++;
            return { died: false };
        },
        _markDeceasedWithReferenceYear: () => {
            deathWrites++;
            return { success: true };
        },
        console,
        Date,
        Math
    };
    vm.runInNewContext(
        extractFunction(source, '_mortalityOperationSignature') +
        '\n' + extractFunction(source, '_mortalityOperationIdFor') +
        '\n' + extractFunction(source, '_mortalityOperationCollection') +
        '\n' + extractFunction(source, '_mortalityLifeEventSignature') +
        '\n' + extractFunction(source, '_snapshotMortalitySubjects') +
        '\n' + extractFunction(source, '_validateMortalitySubject') +
        '\n' + extractFunction(source, '_persistMortalityOperation') +
        '\n' + extractFunction(source, 'advanceMortality') +
        '\nthis.advanceMortality = advanceMortality;',
        context
    );

    const result = await context.advanceMortality(1, {
        startYear: 1900,
        operationId: 'durability-failure'
    });
    assert.equal(result.success, false);
    assert.equal(result.code, 'MORTALITY_JOURNAL_SAVE_FAILED');
    assert.equal(evaluations, 0);
    assert.equal(deathWrites, 0);
});


test('forward mortality commits one death through the durable journal before completing the operation', async () => {
    const source = fs.readFileSync(
        path.join(__dirname, '..', 'js', 'character', 'character-lifecycle.js'),
        'utf8'
    );
    const character = {
        id: 'mortality-victim',
        name: 'Mortality Victim',
        surname: 'Example',
        birthYear: 1880,
        isDeceased: false,
        lifeEvents: []
    };
    let flushes = 0;
    let cascadeRuns = 0;
    let evaluations = 0;
    const window = {
        masterData: { data: { mortalityOperations: [] } },
        getCurrentYear: () => 1900,
        markDataDirty() {},
        saveMasterData: () => true,
        WorldStore: {
            active: () => true,
            async flush() { flushes++; return true; }
        }
    };
    const context = {
        window,
        MR: { DEATH_CAUSE: { MURDER: 'murder', EXECUTION: 'execution' } },
        _hasId: value => typeof value === 'string' && value.length > 0,
        _isPlainObject: value => value !== null && typeof value === 'object' && !Array.isArray(value),
        _isValidYear: value => Number.isInteger(value) && value >= 1,
        _createSeededMortalityRandom: () => () => 0.01,
        _evaluateCharacterForYear: (record, year) => {
            evaluations++;
            return { died: true, cause: 'natural', causeDetail: 'Natural causes', ageAtDeath: year - record.birthYear };
        },
        _markDeceasedWithReferenceYear: (id, deathData, year) => {
            assert.equal(id, character.id);
            assert.equal(deathData.mortalityOperationId, 'full-run-1');
            assert.equal(deathData.deathYear, year);
            character.isDeceased = true;
            character.deathYear = year;
            character.lifeEvents.push({
                type: 'death',
                year,
                deathCause: deathData.deathCause,
                mortalityOperationId: deathData.mortalityOperationId
            });
            return { success: true };
        },
        _dispatchDeathEffects: (record, year) => {
            cascadeRuns++;
            assert.equal(record.id, character.id);
            assert.equal(year, 1901);
            return { success: true };
        },
        CS: {
            getAllCharacters: () => [character],
            getLivingCharacters: () => character.isDeceased ? [] : [character],
            getLiveCharacterForMutation: id => id === character.id ? character : null
        },
        console,
        Date,
        Math
    };
    vm.runInNewContext(
        [
            '_mortalityOperationSignature', '_mortalityOperationIdFor',
            '_mortalityOperationCollection', '_persistMortalityOperation',
            '_mortalityOperationCharacters', '_mortalityOperationDeathEvents',
            '_hasIdInList', '_removeIdFromList', '_mortalityOperationResult',
            '_recoverMortalityOperationCascades', '_createSeededMortalityRandom',
            '_mortalityLifeEventSignature', '_snapshotMortalitySubjects',
            '_validateMortalitySubject', '_die', 'advanceMortality'
        ].map(name => extractFunction(source, name)).join('\n') +
        '\nthis.advanceMortality = advanceMortality;',
        context
    );

    const result = await context.advanceMortality(1, {
        startYear: 1900,
        operationId: 'full-run-1'
    });
    assert.equal(result.success, true);
    assert.equal(result.deathCount, 1);
    assert.equal(character.isDeceased, true);
    assert.equal(character.lifeEvents[0].mortalityOperationId, 'full-run-1');
    assert.equal(cascadeRuns, 1);
    assert.ok(flushes >= 5, 'intent, death fact, cascade completion, year progress and final status are durably flushed');
    const operation = window.masterData.data.mortalityOperations[0];
    assert.equal(operation.status, 'completed');
    assert.deepEqual(Array.from(operation.pendingCascadeCharacterIds), []);
    assert.deepEqual(Array.from(operation.completedCascadeCharacterIds), [character.id]);

    const replay = await context.advanceMortality(1, {
        startYear: 1900,
        operationId: 'full-run-1'
    });
    assert.equal(replay.replayed, true);
    assert.equal(evaluations, 1);
    assert.equal(cascadeRuns, 1);
});


test('resumed mortality uses its original cohort and ignores characters added after interruption', async () => {
    const source = fs.readFileSync(
        path.join(__dirname, '..', 'js', 'character', 'character-lifecycle.js'),
        'utf8'
    );
    const original = {
        id: 'original-subject',
        birthYear: 1880,
        gender: 'female',
        isDeceased: false,
        lifeEvents: []
    };
    const newcomer = {
        id: 'new-subject',
        birthYear: 1890,
        gender: 'male',
        isDeceased: false,
        lifeEvents: []
    };
    const signature = JSON.stringify({
        startYear: 1900,
        yearsAdvanced: 1,
        seed: 'currents-mortality-v1',
        maxDeaths: null,
        policyVersion: 'currents-mortality-policy-v1'
    });
    const operation = {
        id: 'cohort-run',
        signature,
        policyVersion: 'currents-mortality-policy-v1',
        startYear: 1900,
        yearsAdvanced: 1,
        seed: 'currents-mortality-v1',
        maxDeaths: null,
        subjects: [{
            characterId: original.id,
            birthYear: 1880,
            gender: 'female',
            lifeEventSignature: '[]'
        }],
        status: 'partial',
        completedThroughYear: 1900,
        deaths: [],
        skipped: [],
        cascadeFailures: [],
        pendingCascadeCharacterIds: [],
        completedCascadeCharacterIds: [],
        createdAt: '2027-01-01T00:00:00.000Z',
        updatedAt: '2027-01-01T00:00:00.000Z'
    };
    const evaluated = [];
    const window = {
        masterData: { data: { mortalityOperations: [operation] } },
        getCurrentYear: () => 1900,
        markDataDirty() {},
        saveMasterData: () => true
    };
    const characters = [original, newcomer];
    const context = {
        window,
        _hasId: value => typeof value === 'string' && value.length > 0,
        _isPlainObject: value => value !== null && typeof value === 'object' && !Array.isArray(value),
        _isValidYear: value => Number.isInteger(value) && value >= 1,
        _mortalityOperationSignature: (start, count, seed, max) => JSON.stringify([start, count, seed, max === Infinity ? null : max]),
        _mortalityOperationIdFor: signatureValue => 'mortality-' + signatureValue.length,
        _createSeededMortalityRandom: () => () => 0.99,
        _evaluateCharacterForYear: character => {
            evaluated.push(character.id);
            return { died: false };
        },
        CS: {
            getAllCharacters: () => characters,
            getLivingCharacters: () => characters,
            getLiveCharacterForMutation: id => characters.find(character => character.id === id) || null
        },
        console,
        Date,
        Math
    };
    vm.runInNewContext(
        [
            '_mortalityOperationSignature', '_mortalityOperationIdFor',
            '_mortalityOperationCollection', '_persistMortalityOperation',
            '_mortalityOperationCharacters', '_mortalityOperationDeathEvents',
            '_mortalityLifeEventSignature', '_snapshotMortalitySubjects',
            '_validateMortalitySubject', '_hasIdInList', '_removeIdFromList',
            '_mortalityOperationResult', '_recoverMortalityOperationCascades',
            '_createSeededMortalityRandom', 'advanceMortality'
        ].map(name => extractFunction(source, name)).join('\n') +
        '\nthis.advanceMortality = advanceMortality;',
        context
    );

    const result = await context.advanceMortality(1, {
        startYear: 1900,
        operationId: 'cohort-run'
    });
    assert.equal(result.success, true);
    assert.deepEqual(evaluated, ['original-subject']);
    assert.equal(result.subjectCount, 1);
});


test('resumed mortality refuses to continue when a snapshotted subject changed after interruption', async () => {
    const source = fs.readFileSync(
        path.join(__dirname, '..', 'js', 'character', 'character-lifecycle.js'),
        'utf8'
    );
    const character = {
        id: 'changed-subject',
        birthYear: 1881,
        gender: 'female',
        isDeceased: false,
        lifeEvents: []
    };
    const operation = {
        id: 'changed-run',
        signature: JSON.stringify({
            startYear: 1900,
            yearsAdvanced: 1,
            seed: 'currents-mortality-v1',
            maxDeaths: null,
            policyVersion: 'currents-mortality-policy-v1'
        }),
        policyVersion: 'currents-mortality-policy-v1',
        startYear: 1900,
        yearsAdvanced: 1,
        seed: 'currents-mortality-v1',
        maxDeaths: null,
        subjects: [{
            characterId: character.id,
            birthYear: 1880,
            gender: 'female',
            lifeEventSignature: '[]'
        }],
        status: 'partial',
        completedThroughYear: 1900,
        deaths: [],
        skipped: [],
        cascadeFailures: [],
        pendingCascadeCharacterIds: [],
        completedCascadeCharacterIds: [],
        createdAt: '2027-01-01T00:00:00.000Z',
        updatedAt: '2027-01-01T00:00:00.000Z'
    };
    let evaluations = 0;
    const window = {
        masterData: { data: { mortalityOperations: [operation] } },
        getCurrentYear: () => 1900,
        markDataDirty() {},
        saveMasterData: () => true
    };
    const context = {
        window,
        _hasId: value => typeof value === 'string' && value.length > 0,
        _isPlainObject: value => value !== null && typeof value === 'object' && !Array.isArray(value),
        _isValidYear: value => Number.isInteger(value) && value >= 1,
        _mortalityOperationSignature: (start, count, seed, max) => JSON.stringify([start, count, seed, max === Infinity ? null : max]),
        _mortalityOperationIdFor: signatureValue => 'mortality-' + signatureValue.length,
        _createSeededMortalityRandom: () => () => 0.99,
        _evaluateCharacterForYear: () => {
            evaluations++;
            return { died: false };
        },
        CS: {
            getAllCharacters: () => [character],
            getLivingCharacters: () => [character],
            getLiveCharacterForMutation: id => id === character.id ? character : null
        },
        console,
        Date,
        Math
    };
    vm.runInNewContext(
        [
            '_mortalityOperationSignature', '_mortalityOperationIdFor',
            '_mortalityOperationCollection', '_persistMortalityOperation',
            '_mortalityOperationCharacters', '_mortalityOperationDeathEvents',
            '_mortalityLifeEventSignature', '_snapshotMortalitySubjects',
            '_validateMortalitySubject', '_hasIdInList', '_removeIdFromList',
            '_mortalityOperationResult', '_recoverMortalityOperationCascades',
            '_createSeededMortalityRandom', 'advanceMortality'
        ].map(name => extractFunction(source, name)).join('\n') +
        '\nthis.advanceMortality = advanceMortality;',
        context
    );

    const result = await context.advanceMortality(1, {
        startYear: 1900,
        operationId: 'changed-run'
    });
    assert.equal(result.success, false);
    assert.equal(result.code, 'MORTALITY_SUBJECT_CHANGED');
    assert.match(result.reason, /inputs or life-state history changed/);
    assert.equal(evaluations, 0);
    assert.equal(operation.completedThroughYear, 1900);
});


test('forward mortality cannot create a death in a year before the current world year', async () => {
    const source = fs.readFileSync(
        path.join(__dirname, '..', 'js', 'character', 'character-lifecycle.js'),
        'utf8'
    );
    const window = {
        masterData: { data: { mortalityOperations: [] } },
        getCurrentYear: () => 1900
    };
    const context = {
        window,
        _isPlainObject: value => value !== null && typeof value === 'object' && !Array.isArray(value),
        _isValidYear: value => Number.isInteger(value) && value > 0
    };
    vm.runInNewContext(
        extractFunction(source, '_mortalityOperationSignature') +
        '\n' + extractFunction(source, '_mortalityOperationIdFor') +
        '\n' + extractFunction(source, '_mortalityOperationCollection') +
        '\n' + extractFunction(source, 'advanceMortality') +
        '\nthis.advanceMortality = advanceMortality;',
        context
    );

    const result = await context.advanceMortality(1, {
        startYear: 1899,
        operationId: 'backdated-forward-run'
    });
    assert.equal(result.success, false);
    assert.equal(result.code, 'MORTALITY_START_YEAR_IN_PAST');
    assert.deepEqual(Array.from(window.masterData.data.mortalityOperations), []);
});


test('death-cascade retry forwards the matched life-event source identity to registered handlers', () => {
    const character = {
        id: 'c1',
        birthYear: 1900,
        isDeceased: true,
        deathYear: 1920,
        lifeEvents: [
            { type: 'death', year: 1920, sourceEventId: 'death:c1:life-1', deathCause: 'natural' }
        ]
    };
    const lifecycle = loadLifecycle([character]);
    let received = null;
    const unregister = lifecycle.registerDeathHandler((characterId, options) => {
        received = { characterId, options };
        return { success: true };
    });

    const result = lifecycle.retryDeathCascade('c1', {
        deathYear: 1920,
        sourceEventId: 'death:c1:life-1'
    });

    assert.equal(result.success, true);
    assert.equal(received.characterId, 'c1');
    assert.equal(received.options.sourceEventId, 'death:c1:life-1');
    unregister();
});


test('death-cascade retry forwards the matched life-event source identity to registered handlers', () => {
    const character = {
        id: 'c1', birthYear: 1900, isDeceased: true, deathYear: 1920,
        lifeEvents: [{ type: 'death', year: 1920, sourceEventId: 'death:c1:life-1', deathCause: 'natural' }]
    };
    const lifecycle = loadLifecycle([character]);
    let received = null;
    const unregister = lifecycle.registerDeathHandler((characterId, options) => {
        received = { characterId, options };
        return { success: true };
    });
    const result = lifecycle.retryDeathCascade('c1', { deathYear: 1920, sourceEventId: 'death:c1:life-1' });
    assert.equal(result.success, true);
    assert.equal(received.characterId, 'c1');
    assert.equal(received.options.sourceEventId, 'death:c1:life-1');
    unregister();
});
