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


test('historical household inheritance mutation fails closed before touching current rosters', () => {
    const assignmentSource = fs.readFileSync(
        path.join(__dirname, '..', 'js', 'households', 'household-assignment.js'),
        'utf8'
    );
    let queryCalls = 0;
    const context = {
        window: { getCurrentYear: () => 1920 },
        _getCharacterById: id => ({ id, name: 'Deceased' }),
        _resolveYear: year => Number.isInteger(year) ? year : null,
        _queries: {
            getHouseholdsHeadedBy: (id, options) => {
                queryCalls++;
                assert.equal(id, 'deceased');
                assert.equal(options.referenceYear, 1920);
                return [];
            }
        },
        _ok: data => ({ success: true, data }),
        _fail: (code, reason) => ({ success: false, code, reason })
    };
    vm.runInNewContext(
        extractFunction(assignmentSource, 'processHouseholdInheritanceOnDeath') +
        '\nthis.process = processHouseholdInheritanceOnDeath;',
        context
    );

    const historical = context.process('deceased', { deathYear: 1910 });
    assert.equal(historical.success, false);
    assert.equal(historical.code, 'HISTORICAL_INHERITANCE_UNSUPPORTED');
    assert.equal(queryCalls, 0);

    const current = context.process('deceased', { deathYear: 1920 });
    assert.equal(current.success, true);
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

    const result = context.transfer('deceased-household', 'external-heir', { year: 1920 });

    assert.equal(result.success, false);
    assert.equal(result.code, 'EXTERNAL_HEIR_HOUSEHOLD_DECISION_REQUIRED');
    assert.equal(result.data.existingHouseholdId, 'existing-household');
    assert.equal(result.data.noMutation, true);
    assert.deepEqual(calls, []);
});
