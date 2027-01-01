'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const vm = require('node:vm');
const path = require('node:path');

function extractFunction(source, name) {
    let start = source.indexOf('    function ' + name + '(');
    if (start === -1) start = source.indexOf('    async function ' + name + '(');
    assert.notEqual(start, -1, 'function ' + name + ' exists');
    const brace = source.indexOf('{', start);
    let depth = 0;
    let quote = null;
    let escaped = false;
    for (let i = brace; i < source.length; i++) {
        const ch = source[i];
        if (quote) {
            if (escaped) escaped = false;
            else if (ch === '\\') escaped = true;
            else if (ch === quote) quote = null;
            continue;
        }
        if (ch === "'" || ch === '"' || ch === '`') { quote = ch; continue; }
        if (ch === '{') depth++;
        if (ch === '}' && --depth === 0) return source.slice(start, i + 1);
    }
    throw new Error('Unclosed function: ' + name);
}


function loadRestoreLiving(character) {
    const source = fs.readFileSync(
        path.join(__dirname, '..', 'js', 'character', 'character-commands.js'),
        'utf8'
    );
    const context = {
        CS: {
            getLiveCharacterForMutation: id => id === character.id ? character : null,
            updateCharacter: (id, patch) => {
                Object.assign(character, patch);
                return { success: true };
            }
        },
        window: {
            getCurrentYear: () => 1925,
            isValidYear: year => Number.isInteger(year) && year > 0
        },
        _hasId: value => typeof value === 'string' && value.length > 0,
        _isMissing: value => value === undefined || value === null,
        _isValidYearOrMissing: value => value === undefined || value === null ||
            (Number.isInteger(value) && value > 0),
        _fail: reason => ({ success: false, reason }),
        _ok: value => Object.assign({ success: true }, value)
    };
    vm.runInNewContext(
        extractFunction(source, 'restoreLiving') + '\nthis.restoreLiving = restoreLiving;',
        context
    );
    return context.restoreLiving;
}


function loadUpdateDeathRecord(character, retryDeathCascade) {
    const source = fs.readFileSync(
        path.join(__dirname, '..', 'js', 'character', 'character-commands.js'),
        'utf8'
    );
    const context = {
        CS: {
            getLiveCharacterForMutation: id => id === character.id ? character : null,
            updateCharacter: (id, patch) => {
                Object.assign(character, patch);
                return { success: true };
            }
        },
        window: {
            MortalityRules: {
                validateDeathRecord: () => ({ valid: true, errors: [] }),
                validateDeathYear: () => ({ valid: true, errors: [] })
            },
            isValidYear: year => Number.isInteger(year) && year > 0,
            getCurrentYear: () => 1935,
            CharacterLifecycle: retryDeathCascade ? { retryDeathCascade } : null
        },
        _hasId: value => typeof value === 'string' && value.length > 0,
        _isPlainObject: value => value !== null && typeof value === 'object' && !Array.isArray(value),
        _isMissing: value => value === undefined || value === null,
        _isValidYearOrMissing: value => value === undefined || value === null ||
            (Number.isInteger(value) && value > 0),
        _fail: reason => ({ success: false, reason }),
        _ok: value => Object.assign({ success: true }, value),
        _requireMortalityRules: () => ({ ok: true })
    };
    vm.runInNewContext(
        extractFunction(source, 'updateDeathRecord') + '\nthis.updateDeathRecord = updateDeathRecord;',
        context
    );
    return context.updateDeathRecord;
}

function loadMarkDeceased(character, validation) {
    const source = fs.readFileSync(
        path.join(__dirname, '..', 'js', 'character', 'character-commands.js'),
        'utf8'
    );
    const writes = [];
    const context = {
        CS: {
            getLiveCharacterForMutation: id => id === character.id ? character : null,
            updateCharacter: (id, patch) => {
                writes.push({ id, patch });
                Object.assign(character, patch);
                return { success: true };
            }
        },
        window: {
            MortalityRules: {
                validateDeath: () => validation || { valid: true, errors: [] }
            },
            isValidYear: year => Number.isInteger(year) && year > 0,
            getCurrentYear: () => 1925
        },
        _hasId: value => typeof value === 'string' && value.length > 0,
        _isPlainObject: value => value !== null && typeof value === 'object' && !Array.isArray(value),
        _isMissing: value => value === undefined || value === null,
        _fail: reason => ({ success: false, reason }),
        _ok: value => Object.assign({ success: true }, value),
        _requireMortalityRules: () => ({ ok: true })
    };
    vm.runInNewContext(
        extractFunction(source, 'markDeceased') + '\nthis.markDeceased = markDeceased;',
        context
    );
    return { markDeceased: context.markDeceased, writes };
}

test('markDeceased appends a death event without discarding earlier life events', () => {
    const character = {
        id: 'c1',
        birthYear: 1890,
        isDeceased: false,
        lifeEvents: [
            { type: 'resurrection', year: 1910, source: 'legacy-record' },
            { type: 'custom', year: 1912, note: 'preserve me' }
        ]
    };
    const { markDeceased, writes } = loadMarkDeceased(character);
    const result = markDeceased('c1', { deathYear: 1920, deathCause: 'natural' });

    assert.equal(result.success, true);
    assert.equal(writes.length, 1);
    assert.deepEqual(
        JSON.parse(JSON.stringify(character.lifeEvents.slice(0, 2))),
        [
            { type: 'resurrection', year: 1910, source: 'legacy-record' },
            { type: 'custom', year: 1912, note: 'preserve me' }
        ]
    );
    assert.equal(character.lifeEvents[2].type, 'death');
    assert.equal(character.lifeEvents[2].year, 1920);
    assert.equal(character.deathYear, 1920);
});

test('markDeceased refuses a duplicate death without appending another event', () => {
    const character = {
        id: 'c1',
        birthYear: 1890,
        isDeceased: true,
        deathYear: 1920,
        lifeEvents: [{ type: 'death', year: 1920, deathCause: 'natural' }]
    };
    const before = JSON.stringify(character);
    const { markDeceased, writes } = loadMarkDeceased(character);
    const result = markDeceased('c1', { deathYear: 1920, deathCause: 'natural' });

    assert.equal(result.success, false);
    assert.match(result.reason, /already deceased/i);
    assert.equal(writes.length, 0);
    assert.equal(JSON.stringify(character), before);
});

test('markDeceased refuses invalid mortality dates before writing', () => {
    const character = { id: 'c1', birthYear: 1890, isDeceased: false, lifeEvents: [] };
    const { markDeceased, writes } = loadMarkDeceased(character, {
        valid: false,
        errors: ['deathYear must be a valid world year']
    });
    const result = markDeceased('c1', { deathYear: '1920', deathCause: 'natural' });

    assert.equal(result.success, false);
    assert.match(result.reason, /valid world year/i);
    assert.equal(writes.length, 0);
    assert.deepEqual(character.lifeEvents, []);
});


test('markDeceased copies complete murder metadata into the dated event', () => {
    const character = { id: 'murder-victim', birthYear: 1890, isDeceased: false };
    const { markDeceased } = loadMarkDeceased(character);
    const result = markDeceased('murder-victim', {
        deathYear: 1920,
        deathCause: 'murder',
        isMurder: true,
        killerId: 'killer-1',
        murderMotive: 'revenge',
        murderMethod: 'poisoning'
    });

    assert.equal(result.success, true);
    assert.deepEqual(
        JSON.parse(JSON.stringify(character.lifeEvents[0])),
        {
            type: 'death',
            sourceEventId: 'death:murder-victim:life-1',
            year: 1920,
            deathCause: 'murder',
            deathCauseDetail: '',
            deathNotes: '',
            isMurder: true,
            killerId: 'killer-1',
            murderMotive: 'revenge',
            murderMethod: 'poisoning',
            isExecution: false,
            executionReason: null,
            executionMethod: null,
            executionLocation: null
        }
    );
});

test('markDeceased copies complete execution metadata into the dated event', () => {
    const character = { id: 'executed-character', birthYear: 1890, isDeceased: false };
    const { markDeceased } = loadMarkDeceased(character);
    const result = markDeceased('executed-character', {
        deathYear: 1920,
        deathCause: 'execution',
        isExecution: true,
        executionReason: 'treason',
        executionMethod: 'hanging',
        executionLocation: 'Old Square'
    });

    assert.equal(result.success, true);
    assert.deepEqual(
        JSON.parse(JSON.stringify(character.lifeEvents[0])),
        {
            type: 'death',
            sourceEventId: 'death:executed-character:life-1',
            year: 1920,
            deathCause: 'execution',
            deathCauseDetail: '',
            deathNotes: '',
            isMurder: false,
            killerId: null,
            murderMotive: null,
            murderMethod: null,
            isExecution: true,
            executionReason: 'treason',
            executionMethod: 'hanging',
            executionLocation: 'Old Square'
        }
    );
});


test('restoreLiving seeds a missing legacy death event even when other life events exist', () => {
    const character = {
        id: 'legacy-multi-life',
        birthYear: 1880,
        isDeceased: true,
        deathYear: 1920,
        deathCause: 'execution',
        deathCauseDetail: 'Treason',
        deathNotes: 'Historical note',
        isMurder: false,
        killerId: null,
        murderMotive: null,
        murderMethod: null,
        isExecution: true,
        executionReason: 'treason',
        executionMethod: 'hanging',
        executionLocation: 'Old Square',
        lifeEvents: [
            { type: 'custom', year: 1905, note: 'unrelated legacy event' },
            { type: 'resurrection', year: 1915 }
        ]
    };
    const restoreLiving = loadRestoreLiving(character);
    const result = restoreLiving('legacy-multi-life');

    assert.equal(result.success, true);
    assert.deepEqual(
        JSON.parse(JSON.stringify(character.lifeEvents.map(event => event.type))),
        ['custom', 'resurrection', 'death', 'resurrection']
    );
    const death = character.lifeEvents[2];
    assert.equal(death.year, 1920);
    assert.equal(death.deathCause, 'execution');
    assert.equal(death.executionReason, 'treason');
    assert.equal(death.executionMethod, 'hanging');
    assert.equal(death.executionLocation, 'Old Square');
    assert.equal(character.lifeEvents[3].year, 1925);

    const timeSource = fs.readFileSync(path.join(__dirname, '..', 'js', 'core', 'time.js'), 'utf8');
    const timeWindow = { masterData: { data: { currentYear: 1925 } } };
    vm.runInNewContext(timeSource, { window: timeWindow, console, Math, Date });
    assert.equal(timeWindow.getCharacterLifeStateAtYear(character, 1910).deceased, false);
    assert.equal(timeWindow.getCharacterLifeStateAtYear(character, 1922).deceased, true);
    assert.equal(timeWindow.getCharacterLifeStateAtYear(character, 1926).deceased, false);
});


test('updateDeathRecord targets the chronologically latest death in unsorted lifeEvents', () => {
    const character = {
        id: 'unsorted-life-events',
        birthYear: 1880,
        isDeceased: true,
        deathYear: 1930,
        deathCause: 'accident',
        deathCauseDetail: '',
        deathNotes: '',
        isMurder: true,
        killerId: 'killer-1',
        murderMotive: 'revenge',
        murderMethod: 'poisoning',
        isExecution: false,
        executionReason: null,
        executionMethod: null,
        executionLocation: null,
        lifeEvents: [
            { type: 'death', year: 1930, deathCause: 'accident' },
            { type: 'death', year: 1920, deathCause: 'illness' },
            { type: 'resurrection', year: 1925 }
        ]
    };
    const updateDeathRecord = loadUpdateDeathRecord(character);
    const result = updateDeathRecord('unsorted-life-events', { deathNotes: 'Corrected note' });

    assert.equal(result.success, true);
    assert.equal(character.lifeEvents.length, 3);
    assert.equal(character.lifeEvents[0].year, 1930);
    assert.equal(character.lifeEvents[0].deathNotes, 'Corrected note');
    assert.equal(character.lifeEvents[0].murderMotive, 'revenge');
    assert.equal(character.lifeEvents[0].murderMethod, 'poisoning');
    assert.equal(character.lifeEvents[1].year, 1920);
    assert.equal(character.lifeEvents[1].deathCause, 'illness');
});

test('updateDeathRecord creates a full metadata death event for legacy records without lifeEvents', () => {
    const character = {
        id: 'legacy-no-events',
        birthYear: 1880,
        isDeceased: true,
        deathYear: 1930,
        deathCause: 'execution',
        deathCauseDetail: '',
        deathNotes: '',
        isMurder: false,
        killerId: null,
        murderMotive: null,
        murderMethod: null,
        isExecution: true,
        executionReason: 'treason',
        executionMethod: 'hanging',
        executionLocation: 'Old Square'
    };
    const updateDeathRecord = loadUpdateDeathRecord(character);
    const result = updateDeathRecord('legacy-no-events', { deathNotes: 'Reviewed record' });

    assert.equal(result.success, true);
    assert.equal(character.lifeEvents.length, 1);
    assert.equal(character.lifeEvents[0].year, 1930);
    assert.equal(character.lifeEvents[0].executionReason, 'treason');
    assert.equal(character.lifeEvents[0].executionMethod, 'hanging');
    assert.equal(character.lifeEvents[0].executionLocation, 'Old Square');
});


test('restoreLiving refuses to seed a death before a later recorded resurrection', () => {
    const character = {
        id: 'out-of-order-legacy-death',
        birthYear: 1880,
        isDeceased: true,
        deathYear: 1920,
        deathCause: 'illness',
        lifeEvents: [{ type: 'resurrection', year: 1925 }]
    };
    const restoreLiving = loadRestoreLiving(character);
    const before = JSON.stringify(character);
    const result = restoreLiving('out-of-order-legacy-death');

    assert.equal(result.success, false);
    assert.match(result.reason, /earlier than the latest resurrection/);
    assert.equal(JSON.stringify(character), before);
});

test('updateDeathRecord refuses to move the current death before a later resurrection', () => {
    const character = {
        id: 'death-correction-crosses-resurrection',
        birthYear: 1880,
        isDeceased: true,
        deathYear: 1930,
        deathCause: 'accident',
        deathCauseDetail: '',
        deathNotes: '',
        isMurder: false,
        killerId: null,
        isExecution: false,
        lifeEvents: [
            { type: 'death', year: 1930, deathCause: 'accident' },
            { type: 'resurrection', year: 1925 }
        ]
    };
    const updateDeathRecord = loadUpdateDeathRecord(character);
    const before = JSON.stringify(character);
    const result = updateDeathRecord('death-correction-crosses-resurrection', { deathYear: 1920 });

    assert.equal(result.success, false);
    assert.match(result.reason, /before a later resurrection/);
    assert.equal(JSON.stringify(character), before);
});


test('death-year correction retries the death cascade after persisting the dated fact', () => {
    const character = {
        id: 'cascade-correction',
        birthYear: 1880,
        isDeceased: true,
        deathYear: 1930,
        deathCause: 'illness',
        lifeEvents: [{ type: 'death', year: 1930, deathCause: 'illness' }]
    };
    const calls = [];
    const updateDeathRecord = loadUpdateDeathRecord(character, id => {
        calls.push({ id, deathYear: character.deathYear });
        return { success: false, code: 'DEATH_CASCADE_PARTIAL_FAILURE', failures: [{ handler: 'test' }] };
    });
    const result = updateDeathRecord('cascade-correction', { deathYear: 1920 });

    assert.equal(result.success, true);
    assert.deepEqual(calls, [{ id: 'cascade-correction', deathYear: 1920 }]);
    assert.equal(result.cascadeReconciliation.success, false);
    assert.equal(result.cascadeReconciliation.code, 'DEATH_CASCADE_PARTIAL_FAILURE');
    assert.equal(character.lifeEvents[0].year, 1920);
});

test('non-date death record edits do not replay the death cascade', () => {
    const character = {
        id: 'cause-only-edit',
        birthYear: 1880,
        isDeceased: true,
        deathYear: 1930,
        deathCause: 'illness',
        lifeEvents: [{ type: 'death', year: 1930, deathCause: 'illness' }]
    };
    let calls = 0;
    const updateDeathRecord = loadUpdateDeathRecord(character, () => {
        calls++;
        return { success: true };
    });
    const result = updateDeathRecord('cause-only-edit', { deathCause: 'accident' });

    assert.equal(result.success, true);
    assert.equal(calls, 0);
    assert.equal(result.cascadeReconciliation, null);
});

test('markDeceased records the mortality operation id on the dated death fact', () => {
    const character = { id: 'journalled-death', birthYear: 1880, isDeceased: false, lifeEvents: [] };
    const { markDeceased } = loadMarkDeceased(character);
    const result = markDeceased('journalled-death', {
        deathYear: 1920,
        deathCause: 'natural',
        mortalityOperationId: 'mortality-run-42'
    });

    assert.equal(result.success, true);
    assert.equal(character.lifeEvents[0].mortalityOperationId, 'mortality-run-42');
});


test('death, resurrection and second death dispatch separate dated consequence years', () => {
    const commandsSource = fs.readFileSync(
        path.join(__dirname, '..', 'js', 'character', 'character-commands.js'),
        'utf8'
    );
    const lifecycleSource = fs.readFileSync(
        path.join(__dirname, '..', 'js', 'character', 'character-lifecycle.js'),
        'utf8'
    );
    const character = {
        id: 'multi-life',
        birthYear: 1880,
        isDeceased: false,
        lifeEvents: []
    };
    let currentYear = 1920;
    const dispatchedYears = [];
    const validYear = year => Number.isInteger(year) && year >= -10000 && year <= 9999;
    const context = {
        window: {
            getCurrentYear: () => currentYear,
            isValidYear: validYear
        },
        _hasId: value => typeof value === 'string' && value.length > 0,
        _isMissing: value => value === undefined || value === null,
        _isPlainObject: value => value !== null && typeof value === 'object' && !Array.isArray(value),
        _isValidYearOrMissing: value => value === undefined || value === null || validYear(value),
        _fail: reason => ({ success: false, reason }),
        _ok: data => Object.assign({ success: true }, data || {}),
        CS: {
            getLiveCharacterForMutation: id => id === character.id ? character : null,
            updateCharacter: (id, patch) => {
                if (id !== character.id) return { success: false, reason: 'Character not found.' };
                Object.assign(character, patch);
                return { success: true };
            }
        },
        _markDeceasedWithReferenceYear: (id, deathData, year) => {
            if (character.isDeceased) return { success: false, reason: 'Already deceased.' };
            character.isDeceased = true;
            character.deathYear = year;
            character.deathCause = deathData.deathCause || 'natural';
            character.lifeEvents = (character.lifeEvents || []).concat([{
                type: 'death',
                year: year,
                deathCause: character.deathCause
            }]);
            return { success: true };
        },
        _dispatchDeathEffects: (subject, year) => {
            dispatchedYears.push(year);
            return { success: true, handlerResults: [] };
        },
        Number,
        Array,
        Object,
        Date
    };
    vm.runInNewContext(
        extractFunction(commandsSource, 'restoreLiving') +
        '\n' + extractFunction(lifecycleSource, 'killCharacter') +
        '\nthis.restore = restoreLiving; this.kill = killCharacter;',
        context
    );

    const firstDeath = context.kill('multi-life', { deathYear: 1910, deathCause: 'natural' });
    assert.equal(firstDeath.success, true);
    assert.deepEqual(Array.from(dispatchedYears), [1910]);

    currentYear = 1920;
    const resurrection = context.restore('multi-life');
    assert.equal(resurrection.success, true);
    assert.equal(character.isDeceased, false);
    assert.deepEqual(Array.from(dispatchedYears), [1910]);

    const secondDeath = context.kill('multi-life', { deathYear: 1930, deathCause: 'illness' });
    assert.equal(secondDeath.success, true);
    assert.equal(character.isDeceased, true);
    assert.deepEqual(Array.from(dispatchedYears), [1910, 1930]);
    assert.deepEqual(
        Array.from(character.lifeEvents, event => [event.type, event.year]),
        [['death', 1910], ['resurrection', 1920], ['death', 1930]]
    );
});


test('each death in a multi-life character receives a distinct stable source event ID', () => {
    const character = {
        id: 'multi-life-source',
        birthYear: 1880,
        isDeceased: false,
        lifeEvents: [{ type: 'custom', year: 1900 }]
    };
    const { markDeceased } = loadMarkDeceased(character);
    const first = markDeceased('multi-life-source', { deathYear: 1910, deathCause: 'natural' });
    assert.equal(first.success, true);
    assert.equal(first.sourceEventId, 'death:multi-life-source:life-1');
    character.isDeceased = false;
    character.lifeEvents.push({ type: 'resurrection', year: 1920 });
    const second = markDeceased('multi-life-source', { deathYear: 1930, deathCause: 'illness' });
    assert.equal(second.success, true);
    assert.equal(second.sourceEventId, 'death:multi-life-source:life-2');
    assert.equal(character.lifeEvents[1].sourceEventId, 'death:multi-life-source:life-1');
    assert.equal(character.lifeEvents[3].sourceEventId, 'death:multi-life-source:life-2');
});

test('annual mortality carries its death source ID through the real lifecycle dispatch to household inheritance', async () => {
    const lifecycleSource = fs.readFileSync(
        path.join(__dirname, '..', 'js', 'character', 'character-lifecycle.js'),
        'utf8'
    );
    const householdCalls = [];
    const context = {
        MR: { DEATH_CAUSE: { MURDER: 'murder', EXECUTION: 'execution' } },
        _hasId: value => typeof value === 'string' && value.length > 0,
        _logEvent: () => {},
        _markDeceasedWithReferenceYear: (id, data, year) => ({
            success: true,
            sourceEventId: 'death:' + id + ':life-4'
        }),
        _invokeDeathHandlers: () => [],
        window: {
            getCurrentYear: () => 1940,
            FamilyCommands: null,
            RankIssues: null,
            EmploymentHistory: null,
            HouseholdAssignment: {
                processHouseholdInheritanceOnDeath: (id, options) => {
                    householdCalls.push({ id, options });
                    return { success: true };
                }
            },
            HouseholdCommands: null
        }
    };
    vm.runInNewContext(
        extractFunction(lifecycleSource, '_notifyCrossDomainDeath') + ';' +
        extractFunction(lifecycleSource, '_dispatchDeathEffects') + ';' +
        extractFunction(lifecycleSource, '_die') +
        '; this.die = _die;',
        context
    );
    const character = { id: 'mortality-source-subject', name: 'Subject' };
    const result = await context.die(character, 1940, {
        cause: 'natural',
        causeDetail: 'Natural causes',
        ageAtDeath: 72
    }, 'mortality-operation-4', null);

    assert.equal(result.ok, true);
    assert.equal(result.cascade.success, true);
    assert.equal(householdCalls.length, 1);
    assert.equal(householdCalls[0].id, 'mortality-source-subject');
    assert.equal(householdCalls[0].options.deathYear, 1940);
    assert.equal(
        householdCalls[0].options.sourceEventId,
        'death:mortality-source-subject:life-4'
    );
});

test('retryDeathCascade targets an earlier manual death by sourceEventId after later life events', () => {
    const lifecycleSource = fs.readFileSync(
        path.join(__dirname, '..', 'js', 'character', 'character-lifecycle.js'),
        'utf8'
    );
    const character = {
        id: 'manual-multi-life',
        isDeceased: false,
        deathYear: 1930,
        lifeEvents: [
            { type: 'death', year: 1910, sourceEventId: 'death:manual-multi-life:life-1' },
            { type: 'resurrection', year: 1920 },
            { type: 'death', year: 1930, sourceEventId: 'death:manual-multi-life:life-2' }
        ]
    };
    const dispatches = [];
    const context = {
        _hasId: value => typeof value === 'string' && value.length > 0,
        _isValidYear: year => Number.isInteger(year) && year >= -10000 && year <= 9999,
        CS: { getLiveCharacterForMutation: id => id === character.id ? character : null },
        _notifyCrossDomainDeath: (id, year, sourceEventId) => {
            dispatches.push({ id, year, sourceEventId });
            return { success: true, outcomes: [], failures: [] };
        },
        _invokeDeathHandlers: () => [],
        Array,
        Number,
        Object
    };
    vm.runInNewContext(
        extractFunction(lifecycleSource, 'retryDeathCascade') +
        '; this.retry = retryDeathCascade;',
        context
    );

    const result = context.retry('manual-multi-life', {
        deathYear: 1910,
        sourceEventId: 'death:manual-multi-life:life-1'
    });

    assert.equal(result.success, true);
    assert.equal(result.code, 'DEATH_CASCADE_REPAIRED');
    assert.equal(result.deathYear, 1910);
    assert.equal(result.sourceEventId, 'death:manual-multi-life:life-1');
    assert.deepEqual(dispatches, [{
        id: 'manual-multi-life',
        year: 1910,
        sourceEventId: 'death:manual-multi-life:life-1'
    }]);
});

test('retryDeathCascade rejects an unknown sourceEventId without dispatching', () => {
    const lifecycleSource = fs.readFileSync(
        path.join(__dirname, '..', 'js', 'character', 'character-lifecycle.js'),
        'utf8'
    );
    const character = {
        id: 'manual-multi-life',
        isDeceased: false,
        lifeEvents: [
            { type: 'death', year: 1910, sourceEventId: 'death:manual-multi-life:life-1' },
            { type: 'resurrection', year: 1920 }
        ]
    };
    let dispatches = 0;
    const context = {
        _hasId: value => typeof value === 'string' && value.length > 0,
        _isValidYear: year => Number.isInteger(year) && year >= -10000 && year <= 9999,
        CS: { getLiveCharacterForMutation: id => id === character.id ? character : null },
        _notifyCrossDomainDeath: () => { dispatches++; return { success: true, outcomes: [], failures: [] }; },
        _invokeDeathHandlers: () => [],
        Array,
        Number,
        Object
    };
    vm.runInNewContext(
        extractFunction(lifecycleSource, 'retryDeathCascade') +
        '; this.retry = retryDeathCascade;',
        context
    );

    const result = context.retry('manual-multi-life', {
        sourceEventId: 'death:manual-multi-life:missing'
    });

    assert.equal(result.success, false);
    assert.equal(result.code, 'DEATH_SOURCE_EVENT_NOT_FOUND');
    assert.equal(dispatches, 0);
});

test('retryDeathCascade rejects malformed sourceEventId selectors', () => {
    const lifecycleSource = fs.readFileSync(
        path.join(__dirname, '..', 'js', 'character', 'character-lifecycle.js'),
        'utf8'
    );
    const context = {
        _hasId: value => typeof value === 'string' && value.length > 0,
        _isValidYear: year => Number.isInteger(year),
        CS: { getLiveCharacterForMutation: () => ({ id: 'manual-multi-life', isDeceased: true, deathYear: 1930 }) }
    };
    vm.runInNewContext(
        extractFunction(lifecycleSource, 'retryDeathCascade') +
        '; this.retry = retryDeathCascade;',
        context
    );
    const result = context.retry('manual-multi-life', { sourceEventId: 42 });
    assert.equal(result.success, false);
    assert.equal(result.code, 'INVALID_DEATH_SOURCE_EVENT_ID');
});


test('death-resurrection-second-death lifecycle runs household enterprise inheritance with distinct source events', () => {
    const commandsSource = fs.readFileSync(
        path.join(__dirname, '..', 'js', 'character', 'character-commands.js'),
        'utf8'
    );
    const lifecycleSource = fs.readFileSync(
        path.join(__dirname, '..', 'js', 'character', 'character-lifecycle.js'),
        'utf8'
    );
    const assignmentSource = fs.readFileSync(
        path.join(__dirname, '..', 'js', 'households', 'household-assignment.js'),
        'utf8'
    );
    const industrySource = fs.readFileSync(
        path.join(__dirname, '..', 'js', 'industry', 'industry-commands.js'),
        'utf8'
    );
    const character = {
        id: 'multi-life-household-head',
        name: 'Household Head',
        birthYear: 1880,
        isDeceased: false,
        lifeEvents: []
    };
    const households = {
        source: { id: 'source', name: 'Source household', enterprises: ['mill'] },
        heir: { id: 'heir-household', name: 'Heir household', enterprises: [] }
    };
    const enterprises = {
        mill: { id: 'mill', ownerType: 'household', ownerId: 'source', history: [] }
    };
    let currentYear = 1910;
    let deathCount = 0;
    let saves = 0;
    const enterpriseCalls = [];
    const clone = value => JSON.parse(JSON.stringify(value));
    const householdCommands = {
        removeEnterpriseFromHousehold: (householdId, enterpriseId) => {
            households[householdId].enterprises =
                households[householdId].enterprises.filter(id => id !== enterpriseId);
            return { success: true };
        },
        addEnterpriseToHousehold: (householdId, enterpriseId) => {
            households[householdId].enterprises.push(enterpriseId);
            return { success: true };
        },
        commitTransactionEnterpriseOwnership: () => ({ success: true })
    };
    const householdInternal = {
        transactionSnapshotHousehold: id => ({ householdId: id, record: clone(households[id]) }),
        transactionRestoreHousehold: snapshot => {
            households[snapshot.householdId] = clone(snapshot.record);
            return true;
        },
        getHouseholdRecord: id => households[id]
    };
    const industryState = {
        getEnterprisesByOwner: (ownerId, ownerType) => Object.values(enterprises)
            .filter(item => item.ownerId === ownerId && item.ownerType === ownerType)
            .map(item => ({ id: item.id })),
        getAllEnterprises: () => Object.values(enterprises),
        getEnterprise: id => enterprises[id],
        _transactionSnapshotEnterprise: id => ({ enterpriseId: id, record: clone(enterprises[id]) }),
        _transactionRestoreEnterprise: snapshot => {
            enterprises[snapshot.enterpriseId] = clone(snapshot.record);
            return true;
        },
        _updateEnterprise: (id, patch) => {
            Object.assign(enterprises[id], patch);
            return enterprises[id];
        },
        _notifyTransactionEnterpriseUpdated: () => true
    };
    const context = {
        window: {
            getCurrentYear: () => currentYear,
            isValidYear: year => Number.isInteger(year) && year >= -10000 && year <= 9999,
            getHouseholdById: id => households[id],
            HouseholdState: { _internal: householdInternal },
            CrossDomainTransaction: {
                execute: options => {
                    const prepared = options.participants.map(participant =>
                        participant.prepare ? participant.prepare(options.context) : { success: true });
                    if (prepared.some(result => !result || result.success !== true))
                        return { success: false, code: 'PREPARATION_FAILED' };
                    const snapshots = options.participants.map(participant =>
                        participant.snapshot(options.context));
                    const applied = [];
                    for (let i = 0; i < options.participants.length; i++) {
                        applied.push(i);
                        const result = options.participants[i].apply(options.context);
                        if (!result || result.success !== true) {
                            for (let j = applied.length - 1; j >= 0; j--)
                                options.participants[applied[j]].rollback(snapshots[applied[j]], options.context);
                            return { success: false, code: 'APPLY_FAILED', rolledBack: true };
                        }
                    }
                    const persisted = options.persist(options.context);
                    if (!persisted || persisted.success !== true) {
                        for (let j = applied.length - 1; j >= 0; j--)
                            options.participants[applied[j]].rollback(snapshots[applied[j]], options.context);
                        return { success: false, code: 'PERSIST_FAILED', rolledBack: true };
                    }
                    options.participants.forEach(participant =>
                        participant.afterCommit && participant.afterCommit(options.context));
                    return { success: true, notificationErrors: [] };
                }
            },
            IndustryCommands: null,
            HouseholdAssignment: null
        },
        C: {
            OWNER_TYPE: { HOUSEHOLD: 'household' },
            EVENT: { ENTERPRISE_UPDATED: 'enterprise_updated' }
        },
        IS: industryState,
        _hasId: value => typeof value === 'string' && value.length > 0,
        _isMissing: value => value === undefined || value === null,
        _isPlainObject: value => value !== null && typeof value === 'object' && !Array.isArray(value),
        _isValidYearOrMissing: value => value === undefined || value === null ||
            (Number.isInteger(value) && value >= -10000 && value <= 9999),
        _isValidYear: value => Number.isInteger(value) && value >= -10000 && value <= 9999,
        _fail: reason => ({ success: false, code: 'FAILED', reason }),
        _ok: data => Object.assign({ success: true }, data || {}),
        _requireHouseholdCommands: () => householdCommands,
        _commit: () => {},
        persist: () => { saves++; return { success: true }; },
        _getCharacterById: id => id === character.id ? character : id === 'heir' ? { id: 'heir' } : null,
        _resolveYear: year => Number.isInteger(year) ? year : null,
        _queries: {
            getHouseholdsHeadedBy: () => [households.source],
            getHouseholdHeirs: () => [{ id: 'heir', displayName: 'Heir' }],
            getCharacterHousehold: id => id === 'heir' ? households.heir : null
        },
        CS: {
            getLiveCharacterForMutation: id => id === character.id ? character : null,
            updateCharacter: (id, patch) => {
                if (id !== character.id) return { success: false, reason: 'Character not found.' };
                Object.assign(character, patch);
                return { success: true };
            }
        },
        _markDeceasedWithReferenceYear: (id, deathData, year) => {
            deathCount++;
            const sourceEventId = 'death:' + id + ':life-' + deathCount;
            character.isDeceased = true;
            character.deathYear = year;
            character.lifeEvents = (character.lifeEvents || []).concat([{
                type: 'death', year, sourceEventId, deathCause: deathData.deathCause || 'natural'
            }]);
            return { success: true, sourceEventId };
        },
        _invokeDeathHandlers: () => [],
        _logEvent: () => {},
        MR: { DEATH_CAUSE: { MURDER: 'murder', EXECUTION: 'execution' } },
        Number,
        Array,
        Object,
        Date
    };

    vm.runInNewContext(
        extractFunction(industrySource, 'transferHouseholdEnterprisesToHeir') +
        '\n' + extractFunction(assignmentSource, 'processHouseholdInheritanceOnDeath') +
        '\n' + extractFunction(lifecycleSource, '_notifyCrossDomainDeath') +
        '\n' + extractFunction(lifecycleSource, '_dispatchDeathEffects') +
        '\n' + extractFunction(lifecycleSource, 'killCharacter') +
        '\n' + extractFunction(commandsSource, 'restoreLiving') +
        '\nthis.transferEnterprises = transferHouseholdEnterprisesToHeir;' +
        '\nthis.processInheritance = processHouseholdInheritanceOnDeath;' +
        '\nthis.kill = killCharacter;' +
        '\nthis.restore = restoreLiving;',
        context
    );
    context.window.IndustryCommands = {
        transferHouseholdEnterprisesToHeir: (sourceId, targetId, options) => {
            enterpriseCalls.push({ sourceId, targetId, sourceEventId: options.sourceEventId, year: options.year });
            return context.transferEnterprises(sourceId, targetId, options);
        }
    };
    context.window.HouseholdAssignment = {
        processHouseholdInheritanceOnDeath: context.processInheritance
    };

    const firstDeath = context.kill(character.id, { deathYear: 1910, deathCause: 'natural' });
    assert.equal(firstDeath.success, true);
    if (!firstDeath.cascade.success) throw new Error('First death cascade failed: ' + JSON.stringify(firstDeath.cascade));
    assert.equal(character.lifeEvents[0].sourceEventId, 'death:multi-life-household-head:life-1');
    assert.equal(enterprises.mill.ownerId, 'heir-household');

    currentYear = 1920;
    const resurrection = context.restore(character.id);
    assert.equal(resurrection.success, true);
    assert.equal(character.isDeceased, false);
    assert.equal(enterpriseCalls.length, 1);

    const secondDeath = context.kill(character.id, { deathYear: 1930, deathCause: 'illness' });
    assert.equal(secondDeath.success, true);
    assert.equal(secondDeath.cascade.success, true);
    assert.equal(character.lifeEvents[2].sourceEventId, 'death:multi-life-household-head:life-2');
    assert.equal(enterpriseCalls.length, 2);
    assert.deepEqual(JSON.parse(JSON.stringify(enterpriseCalls)), [
        {
            sourceId: 'source',
            targetId: 'heir-household',
            sourceEventId: 'death:multi-life-household-head:life-1',
            year: 1910
        },
        {
            sourceId: 'source',
            targetId: 'heir-household',
            sourceEventId: 'death:multi-life-household-head:life-2',
            year: 1930
        }
    ]);
    assert.deepEqual(Array.from(character.lifeEvents, event => [event.type, event.year]), [
        ['death', 1910], ['resurrection', 1920], ['death', 1930]
    ]);
    assert.equal(enterprises.mill.history.length, 1);
    assert.equal(enterprises.mill.history[0].sourceEventId, 'death:multi-life-household-head:life-1');
    assert.deepEqual(Array.from(households.source.enterprises), []);
    assert.deepEqual(Array.from(households.heir.enterprises), ['mill']);
    assert.equal(saves, 1);
});
