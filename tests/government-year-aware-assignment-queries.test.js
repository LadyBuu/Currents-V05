'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const vm = require('node:vm');
const path = require('node:path');

function loadQueries(records, currentYear) {
    const pairs = records.map(record => ({
        departmentId: record.departmentId,
        assignment: record.assignment
    }));
    const window = {
        GovernmentConstants: { GENDER_EITHER: 'either' },
        GovernmentState: {
            getAssignmentsByDepartmentId(departmentId) {
                return records.filter(record => record.departmentId === departmentId)
                    .map(record => record.assignment);
            },
            getAssignmentsByPositionId(departmentId, positionId) {
                return records.filter(record =>
                    record.departmentId === departmentId &&
                    record.assignment.positionId === positionId
                ).map(record => record.assignment);
            },
            getAssignmentsByCharacterId(characterId) {
                return pairs.filter(pair => pair.assignment.characterId === characterId);
            },
            getPositionById() {
                return { name: 'Test Position' };
            }
        },
        GovernmentRules: {},
        CharacterQueries: { getCharacterFacts: () => null },
        LocationQueries: {},
        RankQueries: { getRankSummary: () => null },
        SettlementQueries: {},
        SettlementProsperityQueries: {},
        getCurrentYearSafe: () => currentYear
    };
    const context = { window, module: { exports: {} }, console };
    vm.runInNewContext(
        fs.readFileSync(path.join(__dirname, '..', 'js', 'government', 'government-queries.js'), 'utf8'),
        context,
        { filename: 'government-queries.js' }
    );
    return window.GovernmentQueries;
}

test('Government active assignment queries use selected-year start and end intervals', () => {
    const records = [
        { departmentId: 'dept', assignment: {
            id: 'future-end', positionId: 'position', characterId: 'c1',
            startYear: 1910, endYear: 1920
        } },
        { departmentId: 'dept', assignment: {
            id: 'future-start', positionId: 'position', characterId: 'c2',
            startYear: 1920, endYear: null
        } },
        { departmentId: 'dept', assignment: {
            id: 'already-ended', positionId: 'position', characterId: 'c3',
            startYear: 1900, endYear: 1918
        } },
        { departmentId: 'dept', assignment: {
            id: 'ongoing', positionId: 'position', characterId: 'c4',
            startYear: 1915, endYear: null
        } },
        { departmentId: 'dept', assignment: {
            id: 'legacy-undated', positionId: 'position', characterId: 'c5',
            endYear: null
        } },
        { departmentId: 'dept', assignment: {
            id: 'malformed-interval', positionId: 'position', characterId: 'c6',
            startYear: 1915, endYear: 1910
        } }
    ];
    const queries = loadQueries(records, 1919);

    const current = queries.getAssignmentsForDepartment('dept', { activeOnly: true });
    assert.deepEqual(Array.from(current, item => item.id).sort(), ['future-end', 'ongoing']);
    assert.equal(current.find(item => item.id === 'future-end').isActive, true);
    assert.equal(current.find(item => item.id === 'future-end').endYear, null);
    assert.equal(current.find(item => item.id === 'future-end').snapshotYear, 1919);

    const byPosition = queries.getAssignmentsForPosition('dept', 'position', { year: 1919 });
    assert.deepEqual(Array.from(byPosition, item => item.id).sort(), ['future-end', 'ongoing']);

    const byCharacter = queries.getAssignmentsForCharacter('c1', { year: 1919 });
    assert.equal(byCharacter.length, 1);
    assert.equal(byCharacter[0].snapshotYear, 1919);
    assert.equal(queries.getAssignmentsForCharacterAtYear('c1', 1919).length, 1);
    assert.equal(queries.getAssignmentsForDepartment('dept', { year: 1919.5 }).length, 0);
    assert.equal(current.some(item => item.id === 'legacy-undated'), false);
    assert.equal(current.some(item => item.id === 'malformed-interval'), false);
    assert.equal(byPosition.some(item => item.id === 'legacy-undated'), false);
    assert.equal(byPosition.some(item => item.id === 'malformed-interval'), false);
});

test('unfiltered Government assignment history marks future appointments inactive in the current snapshot', () => {
    const records = [
        { departmentId: 'dept', assignment: {
            id: 'future', positionId: 'position', characterId: 'c1',
            startYear: 1920, endYear: null
        } },
        { departmentId: 'dept', assignment: {
            id: 'current', positionId: 'position', characterId: 'c2',
            startYear: 1910, endYear: null
        } }
    ];
    const queries = loadQueries(records, 1919);
    const all = queries.getAssignmentsForDepartment('dept', {});
    assert.equal(all.find(item => item.id === 'future').isActive, false);
    assert.equal(all.find(item => item.id === 'current').isActive, true);
});
