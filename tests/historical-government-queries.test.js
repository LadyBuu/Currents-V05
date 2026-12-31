'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const vm = require('node:vm');
const path = require('node:path');

function loadQueries(pairs, stateOverrides, locationOverrides) {
    const state = Object.assign({
            getAssignmentsByCharacterId: () => pairs,
            getPositionById: () => null,
            getDepartmentById: () => null,
            getAllDepartments: () => [],
            getAssignmentsByDepartmentId: () => [],
            getAssignmentsByPositionId: () => []
        }, stateOverrides || {});
    const window = {
        GovernmentConstants: { GENDER_EITHER: 'either' },
        GovernmentState: state,
        GovernmentRules: {},
        CharacterQueries: { getCharacterFacts: () => null },
        LocationQueries: Object.assign({}, locationOverrides || {}),
        RankQueries: { getRankSummary: () => null },
        SettlementQueries: {},
        SettlementProsperityQueries: {}
    };
    const context = { window, module: { exports: {} }, console };
    vm.runInNewContext(
        fs.readFileSync(path.join(__dirname, '..', 'js', 'government', 'government-queries.js'), 'utf8'),
        context,
        { filename: 'government-queries.js' }
    );
    return window.GovernmentQueries;
}

test('government appointments resolve historically after a later death ended the current assignment', () => {
    const assignment = { id: 'office-1', positionId: 'p1', characterId: 'c1', characterName: 'Ada', startYear: 1910, endYear: 1920, endReason: 'death' };
    const queries = loadQueries([{ departmentId: 'dept-1', assignment }], {
        getPositionById: () => ({ id: 'p1', name: 'Modern Office Name' })
    });
    const historical = queries.getAssignmentsForCharacterAtYear('c1', 1919);
    assert.equal(historical.length, 1);
    assert.equal(historical[0].isActive, true);
    assert.equal(historical[0].snapshotYear, 1919);
    assert.equal(historical[0].positionName, null);
    assert.equal(historical[0].currentPositionName, 'Modern Office Name');
    assert.equal(historical[0].definitionHistoryUnknown, true);
    assert.equal(queries.getAssignmentsForCharacterAtYear('c1', 1921).length, 0);
    assert.equal(queries.getAssignmentsForCharacterAtYear('c1', 1910.5).length, 0);
    assert.equal(assignment.endYear, 1920);
});


test('Government department and position statistics resolve assignment intervals at the selected year', () => {
    const assignments = [
        { id: 'a1', positionId: 'p1', characterId: 'c1', characterName: 'Ada', startYear: 1910, endYear: 1920 },
        { id: 'a2', positionId: 'p1', characterId: 'c2', characterName: 'Bea', startYear: 1921, endYear: null },
        { id: 'a3', positionId: 'p2', characterId: 'c3', characterName: 'Cal', startYear: 1925, endYear: null },
        { id: 'bad', positionId: 'p3', characterId: 'c4', characterName: 'Dee', startYear: 1915, endYear: 1910 }
    ];
    const department = { id: 'dept-1', name: 'Council', positions: [{ id: 'p1' }, { id: 'p2' }], assignments };
    const queries = loadQueries([], {
        getDepartmentById: () => department,
        getAllDepartments: () => [department],
        getAssignmentsByDepartmentId: () => assignments,
        getAssignmentsByPositionId: (_departmentId, positionId) =>
            assignments.filter(a => a.positionId === positionId),
        getPositionById: (_departmentId, positionId) =>
            department.positions.find(p => p.id === positionId) || null
    });

    const at1919 = queries.getDepartmentStatisticsAtYear('dept-1', 1919);
    assert.equal(at1919.assignmentCount, 1);
    assert.equal(at1919.activeAssignmentCount, 1);
    assert.equal(at1919.endedAssignmentCount, 0);
    assert.equal(at1919.occupiedPositionCount, 1);
    assert.equal(at1919.positionCount, null);
    assert.equal(at1919.positionDefinitionsHistoricalUnknown, true);

    const at1921 = queries.getDepartmentStatisticsAtYear('dept-1', 1921);
    assert.equal(at1921.assignmentCount, 2);
    assert.equal(at1921.activeAssignmentCount, 1);
    assert.equal(at1921.endedAssignmentCount, 1);

    const position = queries.getPositionStatisticsAtYear('dept-1', 'p1', 1921);
    assert.equal(position.totalAssignments, 2);
    assert.equal(position.activeAssignments, 1);
    assert.equal(position.endedAssignments, 1);

    const aggregate = queries.getStatisticsAtYear(1921);
    assert.equal(aggregate.assignmentCount, 2);
    assert.equal(aggregate.activeAssignmentCount, 1);
    assert.equal(aggregate.occupiedPositionCount, 1);
    assert.equal(aggregate.positionCount, null);
    assert.equal(queries.getStatistics({ year: 1921 }).assignmentCount, 2);
    assert.equal(queries.getPositionStatistics('dept-1', 'p1', { year: 1921 }).activeAssignments, 1);
});

test('Government assignment history analysis clips open appointments to the selected year', () => {
    const assignments = [
        { id: 'a1', positionId: 'p1', characterId: 'c1', characterName: 'Ada', startYear: 1910, endYear: 1920 },
        { id: 'a2', positionId: 'p1', characterId: 'c2', characterName: 'Bea', startYear: 1921, endYear: null },
        { id: 'a3', positionId: 'p2', characterId: 'c3', characterName: 'Cal', startYear: 1925, endYear: null },
        { id: 'legacy', positionId: 'p3', characterId: 'c5', characterName: 'Eve', endYear: null },
        { id: 'bad', positionId: 'p4', characterId: 'c4', characterName: 'Dee', startYear: 1915, endYear: 1910 }
    ];
    const department = { id: 'dept-1', name: 'Council', assignments };
    const queries = loadQueries([], {
        getDepartmentById: () => department,
        getAssignmentsByDepartmentId: () => assignments
    });

    const at1919 = queries.analyzeAssignmentHistory('dept-1', { year: 1919 });
    assert.equal(at1919.totalAssignments, 1);
    assert.equal(at1919.activeAssignments, 1);
    assert.equal(at1919.endedAssignments, 0);
    assert.equal(at1919.referenceYear, 1919);

    const at1921 = queries.analyzeAssignmentHistory('dept-1', { year: 1921 });
    assert.equal(at1921.totalAssignments, 2);
    assert.equal(at1921.activeAssignments, 1);
    assert.equal(at1921.endedAssignments, 1);
    assert.equal(at1921.averageTenure, 10);

    assert.equal(queries.analyzeAssignmentHistory('dept-1', { year: 1921.5 }), null);
    assert.equal(queries.getAssignmentStatistics('dept-1', { year: 1921 }).activeAssignments, 1);
    assert.equal(assignments[0].endYear, 1920);
});

test('historical Government succession resolves the holder but does not rank candidates from current qualifications', () => {
    const assignments = [
        { id: 'a1', positionId: 'p1', characterId: 'c1', characterName: 'Ada', startYear: 1910, endYear: 1920 },
        { id: 'a2', positionId: 'p1', characterId: 'c2', characterName: 'Bea', startYear: 1921, endYear: null }
    ];
    const position = { id: 'p1', name: 'Mayor', priority: 1 };
    const department = { id: 'dept-1', name: 'Council', positions: [position], assignments };
    const queries = loadQueries([], {
        getDepartmentById: () => department,
        getPositionById: () => position,
        getAssignmentsByDepartmentId: () => assignments,
        getAssignmentsByPositionId: () => assignments
    });
    const plan = queries.getSuccessionPlan('dept-1', 'p1', { year: 1919 });
    assert.equal(plan.referenceYear, 1919);
    assert.equal(plan.currentHolder.characterId, 'c1');
    assert.equal(plan.candidateAssessmentAvailable, false);
    assert.equal(plan.candidates.length, 0);
    assert.equal(plan.hasSuccessor, false);
});

test('Government leader queries expose selected-year Location leader projections', () => {
    const leader = { id: 'leader-1', characterId: 'c1', startYear: 1910, endYear: 1920, isActive: true, snapshotYear: 1919 };
    const history = [leader];
    const queries = loadQueries([], {}, {
        getLeaderAtYear: (_placeId, year) => year === 1919 ? leader : null,
        getLeaderHistoryAtYear: (_placeId, year) => year === 1919 ? history : []
    });

    assert.equal(queries.getLeaderAtYear('place-1', 1919).characterId, 'c1');
    assert.equal(queries.getLeaderHistoryAtYear('place-1', 1919).length, 1);
    assert.equal(queries.getLeaderCountAtYear('place-1', 1919), 1);
    assert.equal(queries.getLeaderAtYear('place-1', 1919.5), null);
    assert.equal(queries.getLeaderHistoryAtYear('place-1', 1919.5).length, 0);
});

test('Government position priority projection uses dated history and rejects unknown legacy baselines', () => {
    const positions = {
        dated: {
            id: 'dated', priority: 2, createdYear: 1900,
            priorityHistory: [
                { year: 1900, priority: 1 },
                { year: 1920, priority: 2 },
                { year: 2030, priority: 4 }
            ]
        },
        legacy: { id: 'legacy', priority: 3 }
    };
    const queries = loadQueries([], {
        getPositionById: (_departmentId, positionId) => positions[positionId] || null
    });

    assert.equal(queries.getPositionPriorityAtYear('dept-1', 'dated', 1919), 1);
    assert.equal(queries.getPositionPriorityAtYear('dept-1', 'dated', 1920), 2);
    assert.equal(queries.getPositionPriorityAtYear('dept-1', 'dated', 2025), 2);
    assert.equal(queries.getPositionPriorityAtYear('dept-1', 'dated', 2030), 4);
    assert.equal(queries.getPositionPriorityAtYear('dept-1', 'dated', 1899), null);
    assert.equal(queries.getPositionPriorityAtYear('dept-1', 'legacy', 1919), null);
});
