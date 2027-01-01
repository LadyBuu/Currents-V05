'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');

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

function source() {
    return fs.readFileSync(
        path.join(__dirname, '..', 'js', 'households', 'household-queries.js'),
        'utf8'
    );
}

test('getHouseholdsHeadedBy can resolve headship at a selected historical year', () => {
    const households = [{ id: 'household-a' }, { id: 'household-b' }];
    const context = {
        _internal: { getAllHouseholdRecords: () => households },
        getHouseholdHeadAtYear: (id, year) => {
            assert.equal(year, 1910);
            return id === 'household-a' ? { characterId: 'deceased' } : { characterId: 'other' };
        },
        _snapshotHousehold: household => ({ id: household.id })
    };
    vm.runInNewContext(
        extractFunction(source(), 'getHouseholdsHeadedBy') +
        '\nthis.lookup = getHouseholdsHeadedBy;',
        context
    );
    const result = context.lookup('deceased', { referenceYear: 1910 });
    assert.deepEqual(Array.from(result, item => item.id), ['household-a']);
});

test('getHouseholdHeirs uses historical household membership and life state', () => {
    const projectedMembers = [
        {
            characterId: 'member-alive',
            character: { id: 'member-alive', name: 'Member', surname: 'Alive', birthYear: 1880, isDeceased: false },
            isHead: true,
            age: 30,
            type: 'family'
        },
        {
            characterId: 'member-died-later',
            character: { id: 'member-died-later', name: 'Later', surname: 'Death', birthYear: 1875, isDeceased: false },
            isHead: false,
            age: 35,
            type: 'family'
        }
    ];
    const historicalCharacters = {
        'child-alive': { id: 'child-alive', name: 'Child', surname: 'Alive', birthYear: 1890, isDeceased: false },
        'child-dead': { id: 'child-dead', name: 'Child', surname: 'Dead', birthYear: 1885, isDeceased: true }
    };
    const context = {
        _internal: { getHouseholdRecord: () => ({ id: 'household-a', members: [
            { characterId: 'joined-later' }
        ] }) },
        _resolveReferenceYear: options => options.referenceYear,
        getHouseholdMembersAtYear: (id, year) => {
            assert.equal(id, 'household-a');
            assert.equal(year, 1910);
            return projectedMembers;
        },
        _characterAtYear: id => historicalCharacters[id] || null,
        _ageAt: (character, year) => year - character.birthYear,
        _fq: {
            getBiologicalChildIds: id => id === 'deceased'
                ? ['child-alive', 'child-dead'] : [],
            getBiologicalParentIds: () => []
        },
        _rules: { filterEligibleHeirs: candidates => candidates }
    };
    vm.runInNewContext(
        extractFunction(source(), 'getHouseholdHeirs') +
        '\nthis.lookup = getHouseholdHeirs;',
        context
    );
    const heirs = context.lookup('household-a', 'deceased', {
        referenceYear: 1910,
        includeExternal: true,
        minAge: 16,
        maxAge: 60
    });
    const ids = Array.from(heirs, heir => heir.id);

    assert.deepEqual(ids, [
        'member-alive',
        'member-died-later',
        'child-alive'
    ]);
    assert.ok(!ids.includes('joined-later'));
    assert.ok(!ids.includes('child-dead'));
});

test('getHouseholdHeirs does not borrow current deceased flags for external relatives', () => {
    const context = {
        _internal: { getHouseholdRecord: () => ({ id: 'household-a', members: [] }) },
        _resolveReferenceYear: options => options.referenceYear,
        getHouseholdMembersAtYear: () => [],
        _characterAtYear: id => id === 'child'
            ? { id: 'child', name: 'Child', birthYear: 1880, isDeceased: false }
            : null,
        _ageAt: (character, year) => year - character.birthYear,
        _fq: { getBiologicalChildIds: () => ['child'], getBiologicalParentIds: () => [] },
        _rules: { filterEligibleHeirs: candidates => candidates }
    };
    vm.runInNewContext(
        extractFunction(source(), 'getHouseholdHeirs') +
        '\nthis.lookup = getHouseholdHeirs;',
        context
    );
    const heirs = context.lookup('household-a', 'deceased', {
        referenceYear: 1910,
        includeExternal: true
    });
    assert.equal(heirs.length, 1);
    assert.equal(heirs[0].id, 'child');
});


test('household inheritance requires a stable death source before querying household history', () => {
    const assignmentSource = fs.readFileSync(
        path.join(__dirname, '..', 'js', 'households', 'household-assignment.js'),
        'utf8'
    );
    let queryCalls = 0;
    const context = {
        window: { getCurrentYear: () => 1920 },
        _getCharacterById: id => ({ id, name: 'Deceased' }),
        _resolveYear: year => Number.isInteger(year) ? year : null,
        _queries: { getHouseholdsHeadedBy: () => { queryCalls++; return []; } },
        _ok: data => ({ success: true, data }),
        _fail: (code, reason) => ({ success: false, code, reason })
    };
    vm.runInNewContext(
        extractFunction(assignmentSource, 'processHouseholdInheritanceOnDeath') +
        '\nthis.process = processHouseholdInheritanceOnDeath;',
        context
    );
    const missingSource = context.process('deceased', { deathYear: 1920 });
    assert.equal(missingSource.success, false);
    assert.equal(missingSource.code, 'DEATH_SOURCE_REQUIRED');
    assert.equal(queryCalls, 0);
    const noHousehold = context.process('deceased', {
        deathYear: 1920, sourceEventId: 'death:deceased:life-1'
    });
    assert.equal(noHousehold.success, true);
    assert.equal(noHousehold.data.sourceEventId, 'death:deceased:life-1');
    assert.equal(queryCalls, 1);
});


test('current heir lookup still uses current character records when no reference year is supplied', () => {
    const context = {
        _internal: { getHouseholdRecord: () => ({ id: 'household-a', members: [] }) },
        _resolveReferenceYear: () => null,
        getHouseholdMembersAtYear: () => [],
        _lookupCharacter: id => id === 'child'
            ? { id: 'child', name: 'Child', birthYear: 1880, isDeceased: false }
            : null,
        _characterAtYear: () => {
            throw new Error('Historical character lookup must not receive a null year.');
        },
        _ageAt: () => 30,
        _fq: { getBiologicalChildIds: () => ['child'], getBiologicalParentIds: () => [] },
        _rules: { filterEligibleHeirs: candidates => candidates }
    };
    vm.runInNewContext(
        extractFunction(source(), 'getHouseholdHeirs') +
        '\nthis.lookup = getHouseholdHeirs;',
        context
    );
    const heirs = context.lookup('household-a', 'deceased', { includeExternal: true });
    assert.equal(heirs.length, 1);
    assert.equal(heirs[0].id, 'child');
});


test('external heir already in another household is refused before either household changes', () => {
    const assignmentSource = fs.readFileSync(
        path.join(__dirname, '..', 'js', 'households', 'household-assignment.js'),
        'utf8'
    );
    const calls = [];
    const context = {
        _queries: {
            getHousehold: id => ({ id, name: 'Deceased Household', status: 'active' }),
            getCharacterHousehold: id => ({ id: 'existing-household', name: 'Heir Household' }),
            getHouseholdMembers: () => {
                calls.push('members');
                return [];
            }
        },
        _getCharacterById: id => ({ id, name: 'External Heir' }),
        _resolveYear: year => Number.isInteger(year) ? year : null,
        _fail: (code, reason, data) => ({ success: false, code, reason, data }),
        _ok: data => ({ success: true, data }),
        _commands: {
            addMember: () => { calls.push('addMember'); return { success: true }; },
            setHead: () => { calls.push('setHead'); return { success: true }; },
            setStatus: () => { calls.push('setStatus'); return { success: true }; }
        },
        _transferEnterprises: () => {
            calls.push('transferEnterprises');
            return { success: true, data: {} };
        },
        O: { finish: () => { calls.push('finish'); return { success: true }; } }
    };
    const commentFreeAssignmentSource = assignmentSource.replace(/\/\*[\s\S]*?\*\/|\/\/[^\r\n]*/g, '');
    vm.runInNewContext(
        extractFunction(commentFreeAssignmentSource, 'transferHouseholdToHeir') +
        '\nthis.transfer = transferHouseholdToHeir;',
        context
    );

    const result = context.transfer('deceased-household', 'external-heir', {
        year: 1920, deceasedId: 'deceased', sourceEventId: 'death:deceased:life-1'
    });

    assert.equal(result.success, false);
    assert.equal(result.code, 'EXTERNAL_HEIR_HOUSEHOLD_DECISION_REQUIRED');
    assert.equal(result.data.existingHouseholdId, 'existing-household');
    assert.equal(result.data.noMutation, true);
    assert.deepEqual(calls, []);
});


test('household inheritance is source-keyed, retry-safe and corrects only its original event', () => {
    const assignmentSource = fs.readFileSync(
        path.join(__dirname, '..', 'js', 'households', 'household-assignment.js'),
        'utf8'
    );
    const household = { id: 'household-a', name: 'House A', status: 'vacant', members: [], inheritanceHistory: [] };
    const memberIds = [];
    const calls = [];
    const context = {
        window: {
            getCurrentYear: () => 1920,
            HouseholdState: {
                _internal: {
                    transactionSnapshotHousehold: () => ({ record: JSON.parse(JSON.stringify(household)) }),
                    transactionRestoreHousehold: snapshot => {
                        Object.keys(household).forEach(key => delete household[key]);
                        Object.assign(household, JSON.parse(JSON.stringify(snapshot.record)));
                        return true;
                    }
                }
            },
            CharacterState: {
                _transactionSnapshotCharacter: id => ({ characterId: id }),
                _transactionRestoreCharacter: () => true,
                _transactionFlushChanges: () => ({ success: true }),
                _transactionDiscardChanges: () => ({ success: true })
            },
            CrossDomainTransaction: {
                execute: options => {
                    const participant = options.participants[0];
                    const prepared = participant.prepare(options.context);
                    if (!prepared || prepared.success === false) return { success: false, code: 'PREPARE_FAILED', reason: prepared.reason };
                    const snapshot = participant.snapshot(options.context);
                    const applied = participant.apply(options.context);
                    if (!applied || applied.success === false) {
                        participant.rollback(snapshot, options.context);
                        return { success: false, code: 'APPLY_FAILED', reason: applied && applied.reason };
                    }
                    const persisted = options.persist(options.context);
                    if (!persisted || persisted.success !== true) {
                        participant.rollback(snapshot, options.context);
                        return { success: false, code: 'PERSIST_FAILED', reason: 'save failed', rolledBack: true };
                    }
                    participant.afterCommit(options.context);
                    return { success: true, notificationErrors: [] };
                }
            }
        },
        _queries: {
            getHousehold: () => household,
            getCharacterHousehold: () => null,
            getHouseholdMembers: () => memberIds.map(characterId => ({ characterId }))
        },
        _getCharacterById: id => ({ id, name: 'Heir' }),
        _resolveYear: year => Number.isInteger(year) ? year : null,
        _fail: (code, reason, data) => ({ success: false, code, reason, data }),
        _ok: data => ({ success: true, data }),
        _commands: {
            addMember: (householdId, characterId, type, options) => {
                calls.push(['addMember', options.sourceEventId, options.year]);
                memberIds.push(characterId);
                household.members.push({ characterId, isHead: true, joinedYear: options.year, sourceEventId: options.sourceEventId });
                return { success: true };
            },
            setHead: () => ({ success: true }),
            setStatus: (id, status) => { household.status = status; return { success: true }; },
            recordInheritance: (id, record) => {
                calls.push(['recordInheritance', record.sourceEventId, record.year]);
                const existing = household.inheritanceHistory.find(item => item.sourceEventId === record.sourceEventId);
                if (existing) {
                    existing.year = record.year;
                    household.members.forEach(member => {
                        if (member.sourceEventId === record.sourceEventId) member.joinedYear = record.year;
                    });
                    return { success: true, corrected: true };
                }
                household.inheritanceHistory.push({ ...record });
                return { success: true, recorded: true };
            },
            persist: () => { calls.push(['persist']); return { success: true }; },
            _transactionFlushSideEffects: () => ({ success: true }),
            _transactionDiscardSideEffects: () => ({ success: true })
        }
    };
    vm.runInNewContext(
        extractFunction(assignmentSource, 'transferHouseholdToHeir') +
        '\nthis.transfer = transferHouseholdToHeir;',
        context
    );

    const first = context.transfer('household-a', 'heir', {
        year: 1920, deceasedId: 'deceased', sourceEventId: 'death:deceased:life-1'
    });
    assert.equal(first.success, true);
    assert.equal(household.inheritanceHistory.length, 1);
    assert.equal(household.inheritanceHistory[0].year, 1920);
    assert.deepEqual(calls.map(call => call[0]), ['addMember', 'recordInheritance', 'persist']);

    const retry = context.transfer('household-a', 'heir', {
        year: 1920, deceasedId: 'deceased', sourceEventId: 'death:deceased:life-1'
    });
    assert.equal(retry.success, true);
    assert.equal(retry.data.alreadyApplied, true);
    assert.equal(calls.filter(call => call[0] === 'persist').length, 1);

    const corrected = context.transfer('household-a', 'heir', {
        year: 1918, deceasedId: 'deceased', sourceEventId: 'death:deceased:life-1'
    });
    assert.equal(corrected.success, true);
    assert.equal(corrected.data.corrected, true);
    assert.equal(household.inheritanceHistory[0].year, 1918);
    assert.equal(household.members[0].joinedYear, 1918);
    assert.equal(calls.filter(call => call[0] === 'addMember').length, 1);
    assert.equal(calls.filter(call => call[0] === 'persist').length, 2);
});


test('household inheritance history retries and corrects its source-keyed head and membership events', () => {
    const commandsSource = fs.readFileSync(
        path.join(__dirname, '..', 'js', 'households', 'household-commands.js'),
        'utf8'
    );
    const sourceEventId = 'death:deceased:life-1';
    const household = {
        id: 'household-a',
        headHistory: [{ characterId: 'heir', year: 1920, reason: 'Inheritance', sourceEventId }],
        members: [{ characterId: 'heir', isHead: true, joinedYear: 1920, headSince: 1920, sourceEventId }],
        eventLog: [{ type: 'status_changed', year: 1920, sourceEventId }]
    };
    const heir = {
        id: 'heir',
        householdHistory: [{
            householdId: 'household-a', joinedYear: 1920, leftYear: null, sourceEventId
        }]
    };
    const commits = [];
    const context = {
        _internal: { getHouseholdRecord: id => id === household.id ? household : null },
        _resolveYear: year => Number.isInteger(year) ? year : null,
        _fail: (code, reason) => ({ success: false, code, reason }),
        _ok: data => ({ success: true, data }),
        _commit: (event, payload) => commits.push({ event, payload }),
        _cc: {
            updateCharacterFields: (id, patch) => {
                if (id !== heir.id) return { success: false, reason: 'not found' };
                Object.assign(heir, patch);
                return { success: true };
            }
        },
        window: {
            CharacterState: { _getLiveCharacterForMutation: id => id === heir.id ? heir : null }
        }
    };
    vm.runInNewContext(
        extractFunction(commandsSource, 'recordInheritance') +
        '\nthis.record = recordInheritance;',
        context
    );

    household.inheritanceHistory = [{
        sourceEventId, deceasedId: 'deceased', heirId: 'heir', year: 1920
    }];
    const retry = context.record('household-a', {
        sourceEventId, deceasedId: 'deceased', heirId: 'heir', year: 1920
    });
    assert.equal(retry.success, true);
    assert.equal(retry.data.alreadyApplied, true);

    const corrected = context.record('household-a', {
        sourceEventId, deceasedId: 'deceased', heirId: 'heir', year: 1918
    });
    assert.equal(corrected.success, true);
    assert.equal(corrected.data.corrected, true);
    assert.equal(household.inheritanceHistory[0].year, 1918);
    assert.equal(household.headHistory[0].year, 1918);
    assert.equal(household.members[0].joinedYear, 1918);
    assert.equal(household.members[0].headSince, 1918);
    assert.equal(heir.householdHistory[0].joinedYear, 1918);
    assert.equal(household.eventLog[0].year, 1918);
    assert.equal(commits.length, 1);
});

test('household inheritance correction refuses intervening headship facts without mutation', () => {
    const commandsSource = fs.readFileSync(
        path.join(__dirname, '..', 'js', 'households', 'household-commands.js'),
        'utf8'
    );
    const sourceEventId = 'death:deceased:life-1';
    const household = {
        id: 'household-a',
        inheritanceHistory: [{ sourceEventId, deceasedId: 'deceased', heirId: 'heir', year: 1920 }],
        headHistory: [
            { characterId: 'heir', year: 1920, sourceEventId },
            { characterId: 'other', year: 1919, sourceEventId: 'manual-head-change' }
        ],
        members: [{ characterId: 'heir', isHead: true, joinedYear: 1920, sourceEventId }]
    };
    const before = JSON.stringify(household);
    const context = {
        _internal: { getHouseholdRecord: () => household },
        _resolveYear: year => Number.isInteger(year) ? year : null,
        _fail: (code, reason) => ({ success: false, code, reason }),
        _ok: data => ({ success: true, data }),
        _commit: () => { throw new Error('conflicting correction must not commit'); },
        _cc: { updateCharacterFields: () => ({ success: true }) },
        window: { CharacterState: { _getLiveCharacterForMutation: () => ({ id: 'heir', householdHistory: [] }) } }
    };
    vm.runInNewContext(
        extractFunction(commandsSource, 'recordInheritance') +
        '\nthis.record = recordInheritance;',
        context
    );
    const result = context.record('household-a', {
        sourceEventId, deceasedId: 'deceased', heirId: 'heir', year: 1918
    });
    assert.equal(result.success, false);
    assert.equal(result.code, 'INHERITANCE_CORRECTION_CONFLICT');
    assert.equal(JSON.stringify(household), before);
});


test('household inheritance rolls back membership and source history when persistence fails', () => {
    const assignmentSource = fs.readFileSync(
        path.join(__dirname, '..', 'js', 'households', 'household-assignment.js'),
        'utf8'
    );
    const household = { id: 'household-a', name: 'House A', status: 'vacant', members: [] };
    const calls = [];
    const clone = value => JSON.parse(JSON.stringify(value));
    const context = {
        window: {
            getCurrentYear: () => 1920,
            HouseholdState: {
                _internal: {
                    transactionSnapshotHousehold: () => ({ record: clone(household) }),
                    transactionRestoreHousehold: snapshot => {
                        Object.keys(household).forEach(key => delete household[key]);
                        Object.assign(household, clone(snapshot.record));
                        calls.push('restoreHousehold');
                        return true;
                    }
                }
            },
            CharacterState: {
                _transactionSnapshotCharacter: () => ({ characterId: 'heir' }),
                _transactionRestoreCharacter: () => { calls.push('restoreCharacter'); return true; },
                _transactionFlushChanges: () => ({ success: true }),
                _transactionDiscardChanges: () => { calls.push('discardCharacterChanges'); return { success: true }; }
            },
            CrossDomainTransaction: {
                execute: options => {
                    const participant = options.participants[0];
                    const prepared = participant.prepare(options.context);
                    const snapshot = participant.snapshot(options.context);
                    const applied = participant.apply(options.context);
                    if (!prepared.success || !applied.success) {
                        participant.rollback(snapshot, options.context);
                        return { success: false, code: 'APPLY_FAILED', rolledBack: true };
                    }
                    const persisted = options.persist(options.context);
                    if (!persisted.success) {
                        participant.rollback(snapshot, options.context);
                        return { success: false, code: 'PERSIST_FAILED', reason: 'simulated save failure', rolledBack: true };
                    }
                    participant.afterCommit(options.context);
                    return { success: true };
                }
            }
        },
        _queries: {
            getHousehold: () => household,
            getCharacterHousehold: () => null,
            getHouseholdMembers: () => household.members
        },
        _getCharacterById: id => ({ id, name: 'Heir' }),
        _resolveYear: year => Number.isInteger(year) ? year : null,
        _fail: (code, reason, data) => ({ success: false, code, reason, data }),
        _ok: data => ({ success: true, data }),
        _commands: {
            addMember: (id, characterId, type, options) => {
                household.members.push({
                    characterId, isHead: true, joinedYear: options.year,
                    sourceEventId: options.sourceEventId
                });
                calls.push('addMember');
                return { success: true };
            },
            setHead: () => ({ success: true }),
            setStatus: (id, status) => { household.status = status; return { success: true }; },
            recordInheritance: (id, record) => {
                if (!Array.isArray(household.inheritanceHistory)) household.inheritanceHistory = [];
                household.inheritanceHistory.push(clone(record));
                calls.push('recordInheritance');
                return { success: true };
            },
            persist: () => { calls.push('persist'); return { success: false, reason: 'simulated save failure' }; },
            _transactionFlushSideEffects: () => ({ success: true }),
            _transactionDiscardSideEffects: () => { calls.push('discardHouseholdEffects'); return { success: true }; }
        }
    };
    vm.runInNewContext(
        extractFunction(assignmentSource, 'transferHouseholdToHeir') +
        '\nthis.transfer = transferHouseholdToHeir;',
        context
    );
    const result = context.transfer('household-a', 'heir', {
        year: 1920, deceasedId: 'deceased', sourceEventId: 'death:deceased:life-1'
    });
    assert.equal(result.success, false);
    assert.equal(result.code, 'PERSIST_FAILED');
    assert.equal(result.data.rolledBack, true);
    assert.deepEqual(household.members, []);
    assert.equal(household.inheritanceHistory, undefined);
    assert.equal(household.status, 'vacant');
    assert.ok(calls.includes('restoreHousehold'));
    assert.ok(calls.includes('restoreCharacter'));
    assert.ok(calls.includes('discardHouseholdEffects'));
    assert.ok(calls.includes('discardCharacterChanges'));
});


test('retrying an earlier death after a later household succession preserves the original heir', () => {
    const assignmentSource = fs.readFileSync(
        path.join(__dirname, '..', 'js', 'households', 'household-assignment.js'),
        'utf8'
    );
    const household = {
        id: 'household-a',
        inheritanceHistory: [
            { sourceEventId: 'death:first:life-1', deceasedId: 'first', heirId: 'second', year: 1910 },
            { sourceEventId: 'death:second:life-1', deceasedId: 'second', heirId: 'third', year: 1920 }
        ]
    };
    const transferCalls = [];
    const candidatesByDeathAndYear = {
        first: {
            1909: [{ id: 'second' }, { id: 'third' }],
            1910: [{ id: 'second' }, { id: 'third' }]
        },
        second: {
            1920: [{ id: 'third' }]
        }
    };
    const context = {
        window: { getCurrentYear: () => 1920 },
        _getCharacterById: id => ({ id, name: id }),
        _resolveYear: year => Number.isInteger(year) ? year : null,
        _queries: {
            getHouseholdsHeadedBy: () => [household],
            getHouseholdHeirs: (householdId, deceasedId, options) =>
                candidatesByDeathAndYear[deceasedId][options.referenceYear] || [],
            getCharacterHousehold: () => null
        },
        transferHouseholdToHeir: (householdId, heirId, options) => {
            transferCalls.push({ householdId, heirId, options });
            return { success: true, corrected: true };
        },
        _ok: data => ({ success: true, data }),
        _fail: (code, reason, data) => ({ success: false, code, reason, data })
    };
    vm.runInNewContext(
        extractFunction(assignmentSource, 'processHouseholdInheritanceOnDeath') +
        '\nthis.process = processHouseholdInheritanceOnDeath;',
        context
    );

    const firstDeath = context.process('first', {
        deathYear: 1910, sourceEventId: 'death:first:life-1'
    });
    const secondDeath = context.process('second', {
        deathYear: 1920, sourceEventId: 'death:second:life-1'
    });
    const correctedFirstDeath = context.process('first', {
        deathYear: 1909, sourceEventId: 'death:first:life-1'
    });

    assert.equal(firstDeath.success, true);
    assert.equal(secondDeath.success, true);
    assert.equal(correctedFirstDeath.success, true);
    assert.deepEqual(transferCalls.map(call => [call.heirId, call.options.sourceEventId, call.options.year]), [
        ['second', 'death:first:life-1', 1910],
        ['third', 'death:second:life-1', 1920],
        ['second', 'death:first:life-1', 1909]
    ]);
});


test('external household heir receives household enterprises without a household merge', () => {
    const assignmentSource = fs.readFileSync(
        path.join(__dirname, '..', 'js', 'households', 'household-assignment.js'),
        'utf8'
    );
    const sourceHousehold = { id: 'source', name: 'Source household' };
    const heirHousehold = { id: 'heir-household', name: 'Heir household' };
    const enterpriseCalls = [];
    const context = {
        window: {
            getCurrentYear: () => 1920,
            IndustryCommands: {
                transferHouseholdEnterprisesToHeir: (sourceId, targetId, options) => {
                    enterpriseCalls.push({ sourceId, targetId, options });
                    return { success: true, movedIds: ['mill', 'farm'] };
                }
            }
        },
        _getCharacterById: id => ({ id, name: id }),
        _resolveYear: year => Number.isInteger(year) ? year : null,
        _queries: {
            getHouseholdsHeadedBy: () => [sourceHousehold],
            getHouseholdHeirs: () => [{ id: 'heir', displayName: 'Heir' }],
            getCharacterHousehold: id => id === 'heir' ? heirHousehold : null
        },
        transferHouseholdToHeir: () => {
            throw new Error('external heir household must not be merged or moved');
        },
        _ok: data => ({ success: true, data }),
        _fail: (code, reason, data) => ({ success: false, code, reason, data })
    };
    vm.runInNewContext(
        extractFunction(assignmentSource, 'processHouseholdInheritanceOnDeath') +
        '\nthis.process = processHouseholdInheritanceOnDeath;',
        context
    );

    const result = context.process('deceased', {
        deathYear: 1920,
        sourceEventId: 'death:deceased:life-1'
    });

    assert.equal(result.success, true);
    assert.equal(JSON.stringify(enterpriseCalls), JSON.stringify([{
        sourceId: 'source',
        targetId: 'heir-household',
        options: { year: 1920, sourceEventId: 'death:deceased:life-1', heirId: 'heir' }
    }]));
    assert.deepEqual(Array.from(result.data.processed[0].enterpriseIds), ['mill', 'farm']);
});

test('external household enterprise inheritance failure is reported by the death cascade', () => {
    const assignmentSource = fs.readFileSync(
        path.join(__dirname, '..', 'js', 'households', 'household-assignment.js'),
        'utf8'
    );
    const context = {
        window: {
            getCurrentYear: () => 1920,
            IndustryCommands: {
                transferHouseholdEnterprisesToHeir: () => ({
                    success: false,
                    code: 'ENTERPRISE_INDEX_CONFLICT',
                    reason: 'Household enterprise index is inconsistent.'
                })
            }
        },
        _getCharacterById: id => ({ id, name: id }),
        _resolveYear: year => Number.isInteger(year) ? year : null,
        _queries: {
            getHouseholdsHeadedBy: () => [{ id: 'source', name: 'Source household' }],
            getHouseholdHeirs: () => [{ id: 'heir', displayName: 'Heir' }],
            getCharacterHousehold: () => ({ id: 'heir-household', name: 'Heir household' })
        },
        transferHouseholdToHeir: () => {
            throw new Error('failed enterprise inheritance must not mutate household membership');
        },
        _ok: data => ({ success: true, data }),
        _fail: (code, reason, data) => ({ success: false, code, reason, data })
    };
    vm.runInNewContext(
        extractFunction(assignmentSource, 'processHouseholdInheritanceOnDeath') +
        '\nthis.process = processHouseholdInheritanceOnDeath;',
        context
    );

    const result = context.process('deceased', {
        deathYear: 1920,
        sourceEventId: 'death:deceased:life-1'
    });

    assert.equal(result.success, false);
    assert.equal(result.code, 'PARTIAL_INHERITANCE');
    assert.equal(result.data.failures[0].code, 'ENTERPRISE_INDEX_CONFLICT');
    assert.equal(result.data.processed[0].success, false);
});


test('corrected external-heir death retry finds the original household through enterprise source history', () => {
    const assignmentSource = fs.readFileSync(
        path.join(__dirname, '..', 'js', 'households', 'household-assignment.js'),
        'utf8'
    );
    const sourceHousehold = {
        id: 'source',
        inheritanceHistory: [],
        headHistory: [{ characterId: 'replacement-head', year: 1920, sourceEventId: 'death:deceased:life-1' }]
    };
    const enterprise = {
        id: 'mill',
        ownerType: 'household',
        ownerId: 'heir-household',
        history: [{
            type: 'owner_changed',
            source: 'household_death',
            sourceEventId: 'death:deceased:life-1',
            previousOwnerId: 'source',
            newOwnerId: 'heir-household',
            heirId: 'original-heir',
            year: 1920
        }]
    };
    const transferCalls = [];
    const context = {
        window: {
            getCurrentYear: () => 1925,
            HouseholdState: { _internal: { getAllHouseholdRecords: () => [sourceHousehold] } },
            IndustryQueries: { getAllEnterprises: () => [enterprise] },
            IndustryCommands: {
                transferHouseholdEnterprisesToHeir: (sourceId, targetId, options) => {
                    transferCalls.push({ sourceId, targetId, options });
                    return { success: true, enterpriseIds: ['mill'], corrected: true };
                }
            }
        },
        _getCharacterById: id => ({ id, name: id }),
        _resolveYear: year => Number.isInteger(year) ? year : null,
        _queries: {
            getHouseholdsHeadedBy: () => [],
            getHouseholdHeirs: () => [{ id: 'original-heir' }, { id: 'different-heir' }],
            getCharacterHousehold: id => id === 'original-heir' ? { id: 'heir-household' } : null
        },
        _ok: data => ({ success: true, data }),
        _fail: (code, reason, data) => ({ success: false, code, reason, data })
    };
    vm.runInNewContext(
        extractFunction(assignmentSource, 'processHouseholdInheritanceOnDeath') +
        '\nthis.process = processHouseholdInheritanceOnDeath;',
        context
    );

    const result = context.process('deceased', {
        deathYear: 1922,
        sourceEventId: 'death:deceased:life-1'
    });

    assert.equal(result.success, true);
    assert.deepEqual(JSON.parse(JSON.stringify(transferCalls)), [{
        sourceId: 'source',
        targetId: 'heir-household',
        options: {
            year: 1922,
            sourceEventId: 'death:deceased:life-1',
            heirId: 'original-heir'
        }
    }]);
});


test('legacy external enterprise succession without stored heir identity fails closed on retry', () => {
    const assignmentSource = fs.readFileSync(
        path.join(__dirname, '..', 'js', 'households', 'household-assignment.js'),
        'utf8'
    );
    let transferCalls = 0;
    const context = {
        window: {
            getCurrentYear: () => 1925,
            HouseholdState: { _internal: { getAllHouseholdRecords: () => [{ id: 'source' }] } },
            IndustryQueries: {
                getAllEnterprises: () => [{
                    id: 'mill',
                    history: [{
                        type: 'owner_changed',
                        source: 'household_death',
                        sourceEventId: 'death:deceased:life-1',
                        previousOwnerId: 'source',
                        newOwnerId: 'heir-household',
                        year: 1920
                    }]
                }]
            },
            IndustryCommands: {
                transferHouseholdEnterprisesToHeir: () => {
                    transferCalls++;
                    return { success: true };
                }
            }
        },
        _getCharacterById: id => ({ id, name: id }),
        _resolveYear: year => Number.isInteger(year) ? year : null,
        _queries: {
            getHouseholdsHeadedBy: () => [],
            getHouseholdHeirs: () => [{ id: 'different-heir' }],
            getCharacterHousehold: () => ({ id: 'heir-household' })
        },
        _ok: data => ({ success: true, data }),
        _fail: (code, reason, data) => ({ success: false, code, reason, data })
    };
    vm.runInNewContext(
        extractFunction(assignmentSource, 'processHouseholdInheritanceOnDeath') +
        '\nthis.process = processHouseholdInheritanceOnDeath;',
        context
    );

    const result = context.process('deceased', {
        deathYear: 1922,
        sourceEventId: 'death:deceased:life-1'
    });

    assert.equal(result.success, false);
    assert.equal(result.data.failures[0].code, 'INHERITANCE_HEIR_NOT_ELIGIBLE');
    assert.equal(transferCalls, 0);
});
