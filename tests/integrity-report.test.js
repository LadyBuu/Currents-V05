'use strict';

const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const test = require('node:test');

function makeWorld(overrides = {}) {
    return {
        characters: [{ id: 'char-1', name: 'Ada', currentLocationId: 'place-1', professions: [], rankAssignments: [], apprentices: [] }],
        places: [{ id: 'place-1', name: 'Town', parentId: null }],
        households: [{ id: 'house-1', name: 'House', members: [{ characterId: 'char-1' }], departments: [] }],
        roles: [{ id: 'role-1', name: 'Farmer' }],
        ranks: [{ id: 'rank-1', name: 'Captain' }],
        cultures: [{ id: 'culture-1' }],
        religions: [{ id: 'religion-1' }],
        educationalInstitutions: [{ id: 'school-1' }],
        enterprises: [{ id: 'enterprise-1' }],
        governmentDepartments: [{ id: 'department-1' }],
        residences: [{ id: 'residence-1' }],
        relationships: [{ id: 'relationship-1', participantA: 'char-1', participantB: 'char-1' }],
        parentChildEdges: [],
        ...overrides
    };
}

function loadIntegrity(data) {
    const byId = (collection, id) => collection.find(record => record && record.id === id) || null;
    const window = {
        masterData: { data },
        getCharacters: () => data.characters || [],
        getPlaces: () => data.places || [],
        getRanks: () => data.ranks || [],
        getRoles: () => data.roles || [],
        getHouseholds: () => data.households || [],
        getCharacterById: id => byId(data.characters || [], id),
        getPlaceById: id => byId(data.places || [], id)
    };
    const source = fs.readFileSync(path.join(__dirname, '../js/core/integrity.js'), 'utf8');
    vm.runInNewContext(source, {
        window, console, Map, Set, Array, Object, String, Number, Date, JSON
    }, { filename: 'integrity.js' });
    return window.DataIntegrity;
}

test('integrity module exposes a read-only unified report API', () => {
    const data = makeWorld();
    const integrity = loadIntegrity(data);
    assert.equal(typeof integrity.audit, 'function');
    assert.equal(integrity.version, 1);
    const report = integrity.audit();
    assert.deepEqual(JSON.parse(JSON.stringify(report.summary)), {
        total: 0, critical: 0, errors: 0, warnings: 0, validatorsFailed: 0
    });
});

test('unified report detects duplicate and missing canonical IDs', () => {
    const data = makeWorld({
        characters: [
            { id: 'char-1', name: 'Ada', currentLocationId: 'place-1', professions: [], rankAssignments: [], apprentices: [] },
            { id: 'char-1', name: 'Duplicate Ada' },
            { name: 'No ID' }
        ]
    });
    const report = loadIntegrity(data).audit();
    assert.equal(report.issues.some(issue => issue.code === 'duplicate-id' && issue.recordType === 'characters'), true);
    assert.equal(report.issues.some(issue => issue.code === 'missing-id' && issue.recordType === 'characters'), true);
    assert.equal(report.summary.critical, 1);
});

test('unified report covers dangling cross-domain references and hierarchy cycles', () => {
    const data = makeWorld({
        characters: [
            {
                id: 'char-1', name: 'Ada', currentLocationId: 'missing-place',
                professions: [{ id: 'missing-role' }],
                rankAssignments: [{ rankId: 'missing-rank' }],
                activeRankId: 'missing-active-rank',
                masterId: 'missing-master',
                apprentices: ['missing-apprentice']
            }
        ],
        places: [
            { id: 'place-1', name: 'Town', parentId: 'place-2' },
            { id: 'place-2', name: 'Village', parentId: 'place-1' }
        ],
        relationships: [{ id: 'relationship-1', participantA: 'missing-character', participantB: 'char-1' }],
        households: [{ id: 'house-1', members: [{ characterId: 'missing-member' }], departments: [{ headId: 'missing-head' }] }],
        parentChildEdges: [{ id: 'edge-1', parentId: 'char-1', childId: 'missing-child' }]
    });
    const report = loadIntegrity(data);
    const issues = report.audit().issues;
    const codes = new Set(issues.map(issue => issue.code));
    for (const code of [
        'character-location', 'place-parent', 'relationship-participant',
        'household-member', 'rank-assignment', 'role-assignment',
        'apprenticeship', 'family-edge'
    ]) assert.equal(codes.has(code), true, 'expected ' + code);
    assert.equal(issues.some(issue => issue.severity === 'warning' && issue.code === 'apprenticeship'), false);
});

test('contradictory apprenticeship links are warnings, not silent repair suggestions', () => {
    const data = makeWorld({
        characters: [
            { id: 'master-1', apprentices: ['apprentice-1'] },
            { id: 'apprentice-1', masterId: null }
        ]
    });
    const report = loadIntegrity(data).audit();
    assert.equal(report.issues.some(issue =>
        issue.code === 'apprenticeship' &&
        issue.severity === 'warning' &&
        issue.repair === 'manual-review'
    ), true);
});

test('audit is pure and does not mutate canonical records', () => {
    const data = makeWorld({
        characters: [{ id: 'char-1', currentLocationId: 'missing-place', professions: [{ id: 'missing-role' }] }],
        households: [{ id: 'house-1', members: [{ characterId: 'missing-member' }] }]
    });
    const before = JSON.stringify(data);
    loadIntegrity(data).audit();
    assert.equal(JSON.stringify(data), before);
});

test('historical event and crime references are not treated as live locations', () => {
    const data = makeWorld({
        eventLog: [{ id: 'event-1', locationId: 'deleted-place' }],
        crimes: [{ id: 'crime-1', locationId: 'deleted-place' }]
    });
    const report = loadIntegrity(data).audit();
    assert.equal(report.issues.some(issue =>
        issue.targetId === 'deleted-place' && issue.domain === 'locations'
    ), false);
});
