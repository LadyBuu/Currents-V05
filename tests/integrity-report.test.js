'use strict';

const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const test = require('node:test');

function makeWorld(overrides = {}) {
    return {
        characters: [{ id: 'char-1', name: 'Ada', currentLocationId: 'place-1', household: 'house-1', professions: [], rankAssignments: [], apprentices: [] }],
        places: [{ id: 'place-1', name: 'Town', parentId: null }],
        households: [{ id: 'house-1', name: 'House', members: [{ characterId: 'char-1' }], departments: [] }],
        roles: [{ id: 'role-1', name: 'Farmer' }],
        ranks: [{ id: 'rank-1', name: 'Captain', priority: 5 }],
        cultures: [{ id: 'culture-1' }],
        religions: [{ id: 'religion-1' }],
        educationalInstitutions: [{ id: 'school-1' }],
        enterpriseTypes: [{ id: 'enterprise-type-1', name: 'Trade' }],
        enterprises: [{
            id: 'enterprise-1', typeId: 'enterprise-type-1',
            ownerType: 'none', ownershipType: 'public', workerList: []
        }],
        governmentDepartments: [{ id: 'department-1', locationId: 'place-1' }],
        residences: [{ id: 'residence-1' }],
        relationships: [{ id: 'relationship-1', participantA: 'char-1', participantB: 'char-1' }],
        parentChildEdges: [],
        ...overrides
    };
}

function loadIntegrity(data, options = {}) {
    const byId = (collection, id) => collection.find(record => record && record.id === id) || null;
    const window = {
        masterData: { data },
        getCharacters: () => data.characters || [],
        getPlaces: () => data.places || [],
        getRanks: () => data.ranks || [],
        getRoles: () => data.roles || [],
        getHouseholds: options.throwHouseholds
            ? () => { throw new Error('household fixture unavailable'); }
            : () => data.households || [],
        getCharacterById: id => byId(data.characters || [], id),
        getPlaceById: id => byId(data.places || [], id),

    };
    const context = {
        window, console, Map, Set, Array, Object, String, Number, Date, JSON
    };
    [
        '../js/settlement/settlement-government-definitions.js',
        '../js/settlement/settlement-government-rules.js',
        '../js/settlement/settlement-feature-definitions.js',
        '../js/settlement/settlement-law-definitions.js',
        '../js/settlement/settlement-fiscal-definitions.js',
        '../js/settlement/settlement-fiscal-rules.js',
        '../js/crime/crime-constants.js',
        '../js/core/integrity.js'
    ].forEach(relativePath => {
        const source = fs.readFileSync(path.join(__dirname, relativePath), 'utf8');
        vm.runInNewContext(source, context, { filename: relativePath });
    });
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
    }, JSON.stringify(report.issues));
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
    const duplicateIssue = report.issues.find(issue => issue.code === 'duplicate-id' && issue.recordType === 'characters');
    assert.ok(duplicateIssue);
    assert.equal(duplicateIssue.domainOwner, 'characters');
    assert.equal(duplicateIssue.repairStatus, 'manual-review');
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


test('extended report validates government, culture, religion, residence, education, industry and settlement links', () => {
    const data = makeWorld({
        characters: [{ id: 'char-1', name: 'Ada', currentLocationId: 'place-1', religionId: 'missing-religion', professions: [], rankAssignments: [], apprentices: [] }],
        places: [{ id: 'place-1', name: 'Town', parentId: null, governmentTypeId: 'missing-government-type', cultureId: 'missing-culture' }],
        governmentTypes: [{ id: 'gov-type-1', allowedRankIds: ['missing-rank'] }],
        governmentDepartments: [{
            id: 'department-1',
            locationId: 'missing-place',
            parentDepartmentId: 'missing-department',
            positions: [
                { id: 'position-1', requiredRankId: 'missing-rank', requiredRoleId: 'missing-role', parentPositionId: 'missing-position' },
                { id: 'position-1' }
            ],
            assignments: [
                { id: 'assignment-1', positionId: 'missing-position', characterId: 'missing-character' },
                { id: 'assignment-1' }
            ]
        }],
        cultures: [{ id: 'culture-1', locations: ['missing-place'], religions: ['missing-religion'] }],
        religions: [{
            id: 'religion-1',
            locations: ['missing-place'],
            leader: { characterId: 'missing-character', isActive: true },
            placesOfWorship: ['missing-worship']
        }],
        placesOfWorship: [{
            id: 'worship-1',
            religionId: 'missing-religion',
            locationId: 'missing-place',
            headClergyId: 'missing-character',
            clergy: ['missing-character']
        }],
        households: [{ id: 'house-1', residenceId: 'missing-residence', members: [], enterprises: ['missing-enterprise'] }],
        residences: [{ id: 'residence-1', units: [{ householdId: 'missing-household' }] }],
        educationalInstitutions: [{
            id: 'school-1',
            ownershipType: 'private',
            ownerType: 'religion',
            ownerId: 'missing-owner-religion',
            locationId: 'missing-place',
            religionId: 'missing-religion',
            students: [{ studentId: 'missing-student' }],
            teachers: [{ teacherId: 'missing-teacher' }],
            headmaster: { characterId: 'missing-headmaster' },
            taughtRoles: ['missing-role']
        }],
        enterpriseTypes: [],
        enterprises: [
            {
                id: 'enterprise-1',
                typeId: 'missing-enterprise-type',
                locationId: 'missing-place',
                ownerType: 'character',
                ownerId: 'missing-owner',
                workerList: ['missing-worker']
            },
            { id: 'enterprise-2', ownerType: 'unrecognised-owner', ownerId: 'owner-2', workerList: [] },
            {
                id: 'enterprise-3', typeId: 'missing-enterprise-type',
                ownerType: 'household', ownerId: 'house-1',
                ownershipType: 'public', workerList: []
            }
        ],
        settlementData: { 'missing-place': { rankId: 'missing-rank', specializationRoleId: 'missing-role' } }
    });
    const report = loadIntegrity(data).audit();
    const codes = new Set(report.issues.map(issue => issue.code));
    for (const code of [
        'government-location', 'government-parent', 'government-position-rank',
        'government-position-role', 'government-position-parent',
        'government-assignment-position', 'government-assignment-character',
        'government-position-duplicate', 'government-assignment-duplicate',
        'government-type-rank', 'location-government-type', 'location-culture',
        'culture-location', 'culture-religion', 'character-religion',
        'religion-location', 'religion-leader', 'religion-worship-place',
        'worship-religion', 'worship-location', 'worship-head-clergy',
        'worship-clergy', 'household-residence', 'residence-household',
        'household-enterprise', 'education-location', 'education-religion',
        'education-roster', 'education-headmaster', 'education-taught-role', 'education-owner',
        'enterprise-type', 'enterprise-location', 'enterprise-owner', 'enterprise-owner-type-invalid', 'enterprise-ownership-type-invalid', 'enterprise-type-missing',
        'enterprise-household-reverse', 'enterprise-worker', 'settlement-location', 'settlement-rank', 'settlement-specialization'
    ]) assert.equal(codes.has(code), true, 'expected ' + code);
});


test('government department and position hierarchy cycles are reported', () => {
    const data = makeWorld({
        governmentDepartments: [
            {
                id: 'department-a',
                parentDepartmentId: 'department-b',
                positions: [
                    { id: 'position-a', parentPositionId: 'position-b' },
                    { id: 'position-b', parentPositionId: 'position-a' }
                ],
                assignments: [{ id: 'assignment-bad-dates', startYear: 50, endYear: 40, roleIdAtAssignment: 'deleted-role', skillLevelAtAssignment: 'high', title: 12 }]
            },
            { id: 'department-b', parentDepartmentId: 'department-a', positions: [] }
        ]
    });
    const report = loadIntegrity(data).audit();
    const codes = new Set(report.issues.map(issue => issue.code));
    assert.equal(codes.has('government-department-cycle'), true);
    assert.equal(codes.has('government-position-cycle'), true);
    assert.equal(codes.has('government-assignment-date-range'), true);
    assert.equal(codes.has('government-assignment-position-missing'), true);
    assert.equal(codes.has('government-assignment-character-missing'), true);
    assert.equal(codes.has('government-assignment-role-snapshot'), true);
    assert.equal(codes.has('government-assignment-skill-snapshot'), true);
    assert.equal(codes.has('government-assignment-title'), true);
    assert.equal(codes.has('government-assignment-start-year'), false);
    assert.equal(codes.has('government-location-missing'), true);
});


test('active place leaders resolve to characters and satisfy government rank allowlists', () => {
    const data = makeWorld({
        characters: [{ id: 'char-1', activeRankId: 'rank-2', currentLocationId: 'place-1', professions: [], rankAssignments: [], apprentices: [] }],
        governmentTypes: [{ id: 'government-type-1', allowedRankIds: ['rank-1'] }],
        places: [{
            id: 'place-1',
            governmentTypeId: 'government-type-1',
            leaderId: 'char-1',
            leaderAssignments: [
                { id: 'leader-1', characterId: 'char-1', startYear: 10, isActive: true },
                { id: 'leader-2', characterId: 'missing-character', startYear: 12, isActive: true },
                { id: 'leader-old', characterId: 'deleted-character', isActive: false, endYear: 20 }
            ]
        }]
    });
    const report = loadIntegrity(data).audit();
    const codes = report.issues.map(issue => issue.code);
    assert.equal(codes.includes('government-leader-character'), true);
    assert.equal(codes.includes('government-leader-rank'), true);
    assert.equal(codes.includes('government-leader-active-duplicate'), true);
    assert.equal(codes.includes('government-leader-pointer'), true);
    assert.equal(codes.filter(code => code === 'government-leader-character').length, 1,
        'inactive historical leader assignments are not validated as live references');
});


test('settlement integrity validates government, justice, state religion and feature definitions', () => {
    const data = makeWorld({
        places: [
            { id: 'place-1', name: 'Town', parentId: null },
            { id: 'place-2', name: 'Village', parentId: null },
            { id: 'place-3', name: 'Old Town', parentId: null }
        ],
        religions: [{ id: 'religion-1', isDeprecated: true }],
        settlementData: {
            'place-1': {
                governmentType: 'unknown-government',
                justiceSeverity: 'unknown-severity',
                featureIds: ['missing-feature', 'walls', 'walls'],
                rankId: 'rank-1'
            },
            'place-2': {
                governmentType: 'theocracy',
                justiceSeverity: 'medium',
                stateReligionId: 'missing-religion',
                featureIds: []
            },
            'place-3': {
                governmentType: 'theocracy',
                justiceSeverity: 'medium',
                stateReligionId: 'religion-1',
                featureIds: []
            }
        }
    });
    const report = loadIntegrity(data).audit();
    const codes = report.issues.map(issue => issue.code);
    assert.equal(codes.includes('settlement-government-type'), true);
    assert.equal(codes.includes('settlement-justice-severity'), true);
    assert.equal(codes.includes('settlement-state-religion'), true);
    assert.equal(codes.includes('settlement-feature'), true);
    assert.equal(codes.includes('settlement-feature-duplicate'), true);
    assert.equal(report.summary.validatorsFailed, 0);
});


test('a failed domain validator is visible and counted instead of producing a false clean report', () => {
    const report = loadIntegrity(makeWorld(), { throwHouseholds: true }).audit();
    assert.equal(report.summary.validatorsFailed, 1);
    assert.equal(report.summary.total > 0, true);
    assert.equal(report.issues.some(issue =>
        issue.code === 'validator-failed:household-member' &&
        issue.repair === 'unavailable'
    ), true);
});


test('malformed active association containers are reported by their owning domains', () => {
    const data = makeWorld({
        places: [{ id: 'place-1', leaderAssignments: {} }],
        governmentTypes: [{ id: 'government-type-1', allowedRankIds: {} }],
        governmentDepartments: [{ id: 'department-1', locationId: 'place-1', positions: {}, assignments: [] }],
        households: [{ id: 'house-1', members: {}, enterprises: [] }],
        residences: [{ id: 'residence-1', units: {} }],
        cultures: [{ id: 'culture-1', locations: {}, religions: [] }],
        religions: [{ id: 'religion-1', locations: {}, placesOfWorship: [] }],
        educationalInstitutions: [
            { id: 'school-1', students: {}, teachers: [], taughtRoles: {} },
            { id: 'school-2', students: [{}], teachers: [{ teacherId: 'missing-teacher', subjectId: 'missing-subject' }], headmaster: {}, curriculum: [{ id: 'missing-role', type: 'role' }, { id: 'bad-item', type: 'unknown' }] }
        ],
        enterprises: [
            { id: 'enterprise-1', ownerType: 'none', workerList: {} },
            { id: 'enterprise-2', ownerType: 'none', workerList: [null] }
        ]
    });
    const report = loadIntegrity(data).audit();
    const codes = new Set(report.issues.map(issue => issue.code));
    for (const code of [
        'government-leader-assignments-shape', 'government-type-ranks-shape',
        'government-positions-shape', 'household-members-shape',
        'residence-units-shape', 'culture-locations-shape',
        'religion-locations-shape', 'education-students-shape',
        'education-taughtRoles-shape', 'education-roster-entry', 'education-roster', 'education-headmaster-entry', 'education-curriculum-role', 'education-curriculum-item', 'education-teacher-subject', 'enterprise-workers-shape', 'enterprise-worker-entry'
    ]) assert.equal(codes.has(code), true, 'expected ' + code);
});


test('character culture, household reciprocity and child-record references are validated', () => {
    const data = makeWorld({
        characters: [
            { id: 'char-1', name: 'Ada', cultureId: 'missing-culture', household: 'missing-household', professions: [], rankAssignments: [], apprentices: [] },
            { id: 'char-2', name: 'Bea', householdId: 'house-2', household: 'house-1', professions: [], rankAssignments: [], apprentices: [] },
            { id: 'char-3', name: 'Cal', professions: [], rankAssignments: [], apprentices: [] }
        ],
        households: [
            { id: 'house-1', members: [{ characterId: 'char-2' }, { characterId: 'char-2' }, { characterId: 'char-3' }] },
            { id: 'house-2', members: [] }
        ],
        pregnancyRecords: [
            {
                id: 'pregnancy-1',
                motherId: 'missing-mother',
                fatherId: 'char-1',
                childIds: ['missing-child']
            },
            { id: 'pregnancy-2', childIds: [] }
        ],
        surrogacyArrangements: [
            {
                id: 'surrogacy-1',
                intendedParentId: 'char-1',
                surrogateId: 'missing-surrogate',
                spermDonorId: null,
                eggDonorId: null,
                childIds: ['missing-surrogacy-child']
            },
            { id: 'surrogacy-2', childIds: [] }
        ],
        adoptionRecords: [
            { id: 'adoption-1', childId: 'missing-adoptee', adopterId: 'missing-adopter' },
            { id: 'adoption-2' }
        ]
    });
    const report = loadIntegrity(data).audit();
    const codes = new Set(report.issues.map(issue => issue.code));
    for (const code of [
        'character-culture', 'character-household', 'character-household-mismatch',
        'character-household-membership', 'character-household-pointer',
        'household-member-duplicate', 'pregnancy-character', 'pregnancy-child',
        'surrogacy-character', 'surrogacy-child', 'surrogacy-required-character', 'pregnancy-mother', 'adoption-character', 'adoption-required-character'
    ]) assert.equal(codes.has(code), true, 'expected ' + code);
});


test('household positions and assignments validate owners, departments, people and active duplicates', () => {
    const data = makeWorld({
        households: [
            { id: 'house-1', members: [], departments: [{ id: 'department-1' }] },
            { id: 'house-2', members: [], departments: [] }
        ],
        householdPositions: [
            { id: 'position-1', householdId: 'house-1', departmentId: 'missing-department', requiredRoleId: 'missing-role' },
            { id: 'position-2', householdId: 'missing-household', departmentId: null }
        ],
        householdAssignments: [
            { id: 'assignment-1', positionId: 'missing-position', characterId: 'missing-character', householdId: 'missing-household', startYear: 50, endYear: 40 },
            { id: 'assignment-2', positionId: 'position-1', characterId: 'char-1', householdId: 'house-2', startYear: 20, endYear: null },
            { id: 'assignment-3', positionId: 'position-1', characterId: 'char-1', householdId: 'house-1', startYear: 20, endYear: null }
        ]
    });
    const report = loadIntegrity(data).audit();
    const codes = new Set(report.issues.map(issue => issue.code));
    for (const code of [
        'household-position-household', 'household-position-department', 'household-position-role',
        'household-assignment-position', 'household-assignment-character',
        'household-assignment-household', 'household-assignment-household-mismatch',
        'household-assignment-date-range', 'household-assignment-duplicate-active'
    ]) assert.equal(codes.has(code), true, 'expected ' + code);
});


test('residence occupancy must agree in both directions and identify one exact unit', () => {
    const data = makeWorld({
        households: [
            { id: 'house-1', residenceId: 'residence-1', residenceUnitNumber: 1, members: [] },
            { id: 'house-2', members: [] },
            { id: 'house-3', residenceId: 'residence-1', members: [] }
        ],
        residences: [{
            id: 'residence-1',
            units: [
                { id: 'unit-1', unitNumber: 1, householdId: 'house-1' },
                { id: 'unit-2', unitNumber: 2, householdId: 'house-1' },
                { id: 'unit-3', unitNumber: 3, householdId: 'house-2' },
                { id: 'unit-4', unitNumber: 4, householdId: 'house-3' }
            ]
        }]
    });
    const report = loadIntegrity(data).audit();
    const codes = new Set(report.issues.map(issue => issue.code));
    assert.equal(codes.has('household-multiple-units'), true);
    assert.equal(codes.has('residence-reverse-only'), true);
    assert.equal(codes.has('household-residence-unit'), true);
});


test('rank parent/source hierarchies and inheritance rules resolve to existing ranks', () => {
    const data = makeWorld({
        ranks: [
            { id: 'rank-1', priority: 0, parentRankId: 'missing-parent', sourceRankId: 'rank-1' },
            { id: 'rank-2', priority: 5, parentRankId: 'rank-3' },
            { id: 'rank-3', priority: 5, parentRankId: 'rank-2' }
        ],
        rankInheritanceRules: {
            'missing-parent-rank': [{ childRankId: 'rank-1' }],
            'rank-1': [{ childRankId: 'missing-child-rank', childRankIdFemale: 'rank-2' }],
            'rank-2': 'not-an-array'
        }
    });
    const report = loadIntegrity(data).audit();
    const codes = new Set(report.issues.map(issue => issue.code));
    for (const code of [
        'rank-parent', 'rank-source-self', 'rank-priority', 'rank-parent-cycle',
        'rank-inheritance-parent', 'rank-inheritance-child', 'rank-inheritance-list'
    ]) assert.equal(codes.has(code), true, 'expected ' + code);
});


test('Education integrity validates active student and teacher record contracts', () => {
    const data = makeWorld({
        educationalInstitutions: [{
            id: 'school-1',
            requiredYears: -2,
            curriculum: [
                { id: 'role-1', type: 'role', name: 'Farmer' },
                { id: 'subject-1', type: 'subject', name: 'History' }
            ],
            students: [
                { studentId: 'char-1', enrollmentYear: 'not-a-year', progress: [], attendance: 120 },
                { studentId: 'char-1', enrollmentYear: 10, progress: {}, attendance: 90 },
                { studentId: 'missing-student', enrollmentYear: 10 }
            ],
            teachers: [
                { teacherId: 'char-1', subjectId: 'missing-subject', subjectType: 'role', hiredYear: 'unknown' },
                { teacherId: 'missing-teacher', subjectId: 'subject-1', subjectType: 'role' }
            ],
            taughtRoles: [{ name: 'Malformed' }, 'missing-role']
        }]
    });
    const report = loadIntegrity(data).audit();
    const codes = new Set(report.issues.map(issue => issue.code));
    [
        'education-requiredYears-invalid',
        'education-roster-duplicate',
        'education-enrollment-year-invalid',
        'education-student-progress-shape',
        'education-student-attendance',
        'education-roster',
        'education-teacher-subject',
        'education-teacher-hired-year',
        'education-teacher-subject-type',
        'education-taught-role-entry',
        'education-taught-role'
    ].forEach(code => assert.equal(codes.has(code), true, 'missing issue ' + code));
});


test('Government audit detects duplicate active appointments but preserves ended assignment history', () => {
    const data = makeWorld({
        governmentDepartments: [{
            id: 'department-1',
            locationId: 'place-1',
            positions: [{ id: 'position-1' }],
            assignments: [
                { id: 'assignment-1', positionId: 'position-1', characterId: 'char-1', startYear: 10, endYear: null },
                { id: 'assignment-2', positionId: 'position-1', characterId: 'char-1', startYear: 11, endYear: null },
                { id: 'assignment-old', positionId: 'position-1', characterId: 'deleted-character', startYear: 2, endYear: 5 }
            ]
        }]
    });
    const report = loadIntegrity(data).audit();
    const duplicateIssues = report.issues.filter(issue => issue.code === 'government-assignment-active-duplicate');
    assert.equal(duplicateIssues.length, 1);
    assert.equal(report.issues.some(issue => issue.code === 'government-assignment-character' &&
        issue.targetId === 'deleted-character'), false,
    'ended assignment history remains historical provenance');
});


test('Settlement integrity validates fiscal, watch, theocracy policy and civil law records', () => {
    const data = makeWorld({
        places: [
            { id: 'place-1', name: 'Town', parentId: null },
            { id: 'place-2', name: 'Old Town', parentId: null }
        ],
        religions: [
            { id: 'religion-1', isDeprecated: false },
            { id: 'religion-old', isDeprecated: true }
        ],
        settlementData: {
            'place-1': {
                locationId: 'place-1',
                rankId: 'rank-1',
                governmentType: 'theocracy',
                justiceSeverity: 'medium',
                stateReligionId: 'religion-1',
                useReligiousLawsAsCivil: false,
                hasWatch: true,
                watchSize: 0,
                taxRate: 80,
                tradeTariff: -1,
                educationBudget: -10,
                disasterImpacts: [{ disasterId: 'deleted-disaster', year: 'bad-year', prosperityLoss: -1, crimeIncrease: 0 }],
                crimeImpacts: [{ crimeId: 'deleted-crime', type: '', year: 'bad-year', victimId: 'deleted-victim', solved: 'yes', lawViolations: -1 }],
                demolitionHistory: [{ featureId: 'old-feature', demolishedYear: 'bad-year', recordedAt: 'bad-time' }],
                civilLaws: [
                    { name: '  ', type: 'unknown', domain: 'unknown', severity: 'unknown', lawCategory: 'other' },
                    { id: 'law-1', name: 'Tax rule', type: 'law', domain: 'marriage', severity: 'minor', lawCategory: 'civil', crimeMapping: { isEnforced: 'yes' } },
                    { id: 'law-1', name: 'Tax rule', type: 'law', domain: 'marriage', severity: 'minor', lawCategory: 'civil' },
                    null
                ]
            },
            'place-2': {
                locationId: 'place-1',
                rankId: 'rank-1',
                governmentType: 'monarchy',
                justiceSeverity: 'medium',
                stateReligionId: 'religion-old'
            }
        }
    });
    const report = loadIntegrity(data).audit();
    const codes = new Set(report.issues.map(issue => issue.code));
    [
        'settlement-theocracy-law-policy',
        'settlement-watch-configuration',
        'settlement-fiscal-rates',
        'settlement-budget-allocation',
        'settlement-civil-law-id',
        'settlement-civil-law-name',
        'settlement-civil-law-enum',
        'settlement-civil-law-category',
        'settlement-civil-law-duplicate-id',
        'settlement-civil-law-duplicate-name',
        'settlement-civil-law-crime-mapping',
        'settlement-civil-law-entry',
        'settlement-state-religion-deprecated',
        'settlement-location-key-mismatch',
        'settlement-disaster-impact-provenance',
        'settlement-disaster-impact-year',
        'settlement-disaster-impact-value',
        'settlement-crime-impact-provenance',
        'settlement-crime-impact-actor-provenance',
        'settlement-crime-impact-year',
        'settlement-crime-impact-type',
        'settlement-crime-impact-solved',
        'settlement-crime-impact-law-violations',
        'settlement-demolition-history-date'
    ].forEach(code => assert.equal(codes.has(code), true, 'missing issue ' + code));
});


test('character-side Education progress and enrollment records follow their canonical schema', () => {
    const data = makeWorld({
        characters: [{
            id: 'char-1',
            currentLocationId: 'place-1',
            professions: [],
            rankAssignments: [],
            apprentices: [],
            education: {
                'missing-school': { enrolledYear: 'not-a-year', graduated: false },
                'school-old': { enrolledYear: 1, graduated: true }
            },
            educationHistory: {},
            subjectProgress: {
                'role_wrong-key': { level: 101, type: 'role', roleId: 'role-1', source: 12, lastStudied: 'unknown' },
                'role_missing-role': { level: 20, type: 'role', roleId: 'missing-role' },
                'subject-bad': { level: 10, type: 'unknown' },
                'subject-malformed': null
            },
            isLiterate: 'yes'
        }]
    });
    const report = loadIntegrity(data).audit();
    const codes = new Set(report.issues.map(issue => issue.code));
    [
        'character-education-institution',
        'character-education-enrollment-year',
        'character-education-history-shape',
        'character-subject-progress-level',
        'character-subject-progress-role-key',
        'character-subject-progress-role',
        'character-subject-progress-type',
        'character-subject-progress-source',
        'character-subject-progress-last-studied',
        'character-subject-progress-entry',
        'character-literacy-shape'
    ].forEach(code => assert.equal(codes.has(code), true, 'missing issue ' + code));
});

test('Education active rosters reconcile with character-side enrollment while withdrawn history is retained', () => {
    const data = makeWorld({
        characters: [{
            id: 'char-1',
            currentLocationId: 'place-1',
            professions: [],
            rankAssignments: [],
            apprentices: [],
            education: { 'school-1': { enrolledYear: 10, graduated: false } }
        }],
        educationalInstitutions: [{
            id: 'school-1',
            students: [{ studentId: 'char-1', enrollmentYear: 11 }],
            teachers: [],
            curriculum: []
        }]
    });
    const report = loadIntegrity(data).audit();
    assert.equal(report.issues.some(issue => issue.code === 'education-enrollment-year-mismatch'), true);
    assert.equal(report.issues.some(issue => issue.code === 'education-roster-character-mismatch'), false);
});


test('Crime and Vendetta lifecycle checks preserve historical actor and location provenance', () => {
    const data = makeWorld({
        crimes: [
            {
                id: 'crime-1', type: 'theft', year: 10, solved: false, solvedAt: 5,
                perpetratorId: 'deleted-perpetrator', victimId: 'deleted-victim',
                locationId: 'deleted-place', witnesses: [], evidence: [], violatedLaws: [], metadata: {}
            },
            {
                id: 'crime-2', type: 'murder', year: 20, solved: true, solvedAt: 19,
                witnesses: {}, evidence: [], violatedLaws: [], metadata: {}
            }
        ],
        vendettas: [
            {
                id: 'vendetta-active', householdAId: 'house-1', householdBId: 'missing-house',
                characterAId: 'deleted-character', status: 'active', startedYear: 10, deaths: []
            },
            {
                id: 'vendetta-resolved', householdAId: 'old-house-a', householdBId: 'old-house-b',
                characterBId: 'deleted-character-b', status: 'resolved', startedYear: 1,
                resolvedAt: 20, deaths: [{ victimId: 'deleted-victim', year: 10 }]
            },
            {
                id: 'vendetta-escalated', householdAId: 'house-1', householdBId: 'house-2',
                status: 'escalated', startedYear: 2, escalatedAt: 10,
                deaths: [{ year: 3 }, { year: 4 }]
            }
        ]
    });
    const report = loadIntegrity(data).audit();
    const codes = new Set(report.issues.map(issue => issue.code));
    [
        'crime-solved-at-inconsistent',
        'crime-solved-before-recorded',
        'crime-witnesses-shape',
        'crime-actor-provenance',
        'crime-location-provenance',
        'vendetta-household',
        'vendetta-household-provenance',
        'vendetta-character-provenance',
        'vendetta-death-actor-provenance',
        'vendetta-escalation-threshold'
    ].forEach(code => assert.equal(codes.has(code), true, 'missing issue ' + code));
    assert.equal(report.issues.some(issue => issue.code === 'crime-actor-provenance' &&
        issue.severity === 'error'), false, 'historical crime actor IDs are warnings, not live dependencies');
    assert.equal(report.issues.some(issue => issue.code === 'vendetta-household-provenance' &&
        issue.severity === 'error'), false, 'resolved vendetta households remain historical provenance');
    assert.equal(report.issues.some(issue => issue.code === 'vendetta-character-provenance' &&
        issue.historical === true), true);
});


test('Disaster and EventLog records validate structure while preserving historical IDs', () => {
    const data = makeWorld({
        disasters: [{
            id: 'disaster-1',
            year: 10,
            locationId: 'deleted-place',
            metadata: {},
            structuralDamageStatus: 'complete',
            structuralDamageStartedAt: 1,
            structuralDamageCompletedAt: 2,
            structuralDamage: {
                destructionList: {
                    features: ['feature-old'],
                    schools: [],
                    enterprises: [],
                    residences: [],
                    households: {}
                },
                featuresDestroyed: 0,
                schoolsDestroyed: 0,
                enterprisesDestroyed: 0,
                residencesDemolished: 0,
                householdsDestroyed: 0,
                totalLoss: 'unknown'
            }
        }],
        eventLog: [{
            id: 'event-1',
            year: 'not-a-year',
            category: 12,
            type: 'test',
            message: 'A historical event',
            subjects: {},
            subjectNames: [],
            timestamp: 'invalid'
        }]
    });
    const report = loadIntegrity(data).audit();
    const codes = new Set(report.issues.map(issue => issue.code));
    [
        'disaster-location-provenance',
        'disaster-destruction-list-shape',
        'disaster-damage-count-mismatch',
        'disaster-damage-total-loss',
        'event-log-year-invalid',
        'event-log-category-shape',
        'event-log-subjects-shape',
        'event-log-timestamp-invalid'
    ].forEach(code => assert.equal(codes.has(code), true, 'missing issue ' + code));
    assert.equal(report.issues.some(issue => issue.code === 'disaster-location-provenance' &&
        issue.historical === true && issue.repair === 'preserve-provenance'), true);
});


test('legacy imported worlds with omitted optional collections remain auditable and unchanged', () => {
    const data = {
        currentYear: 42,
        characters: [{ id: 'legacy-char', name: 'Ada' }],
        places: [{ id: 'legacy-place', name: 'Old Town' }],
        households: [],
        roles: [],
        ranks: [],
        cultures: [],
        religions: [],
        educationalInstitutions: [],
        enterprises: [],
        enterpriseTypes: [],
        governmentDepartments: [],
        residences: [],
        relationships: [],
        parentChildEdges: []
    };
    const before = JSON.stringify(data);
    const report = loadIntegrity(data).audit();
    assert.equal(report.summary.validatorsFailed, 0);
    assert.equal(Array.isArray(report.issues), true);
    assert.equal(JSON.stringify(data), before, 'legacy audit must not seed or rewrite missing fields');
});

test('partially missing imported-world collections produce stable findings rather than crashing', () => {
    const data = makeWorld({
        characters: [
            { id: 'legacy-char', name: 'Ada', currentLocationId: 'deleted-place' },
            { id: 'broken-char', name: 'Bea', currentLocationId: 'place-1' }
        ],
        households: [{ id: 'legacy-house', members: [{ characterId: 'deleted-character' }] }],
        educationalInstitutions: [{
            id: 'legacy-school',
            students: [{ studentId: 'deleted-student' }],
            teachers: [],
            curriculum: []
        }],
        enterprises: [{
            id: 'legacy-enterprise',
            ownerType: 'none',
            ownershipType: 'public',
            workerList: ['deleted-worker']
        }],
        eventLog: [{
            id: 'legacy-event',
            year: 12,
            category: 'history',
            type: 'migration',
            message: 'Imported event',
            subjects: ['deleted-character'],
            subjectNames: ['Former resident'],
            timestamp: 123456
        }]
    });
    delete data.governmentTypes;
    delete data.placesOfWorship;
    delete data.householdPositions;
    delete data.householdAssignments;
    const before = JSON.stringify(data);
    const report = loadIntegrity(data).audit();
    const codes = new Set(report.issues.map(issue => issue.code));
    for (const code of ['household-member', 'education-roster', 'enterprise-worker']) {
        assert.equal(codes.has(code), true, 'expected stable finding: ' + code);
    }
    assert.equal(report.issues.some(issue =>
        issue.domain === 'locations' && issue.targetId === 'deleted-place'
    ), true);
    assert.equal(report.issues.some(issue =>
        issue.domain === 'characters' && issue.targetId === 'deleted-character' &&
        issue.recordType === 'event-log'
    ), false, 'historical EventLog subject IDs must remain provenance');
    assert.equal(report.summary.validatorsFailed, 0);
    assert.equal(JSON.stringify(data), before, 'audit must not mutate imported data');
});

test('malformed legacy collection and record shapes are reported without mutation', () => {
    const data = makeWorld({
        characters: [{ id: 'legacy-char', name: 'Ada', professions: 'Farmer', rankAssignments: null }],
        households: [{ id: 'legacy-house', members: [{ characterId: 'missing-member' }] }],
        educationalInstitutions: [{ id: 'legacy-school', students: {}, teachers: null, curriculum: 'History' }],
        enterprises: [{ id: 'legacy-enterprise', ownerType: 'none', ownershipType: 'public', workerList: {} }],
        eventLog: [{
            id: 'legacy-event',
            year: 'unknown',
            category: 4,
            type: 'migration',
            message: null,
            subjects: {},
            subjectNames: [],
            timestamp: 'invalid'
        }]
    });
    const before = JSON.stringify(data);
    const first = loadIntegrity(data).audit();
    const second = loadIntegrity(data).audit();
    const signature = report => report.issues.map(issue =>
        [issue.code, issue.domain, issue.recordType, issue.recordId, issue.field, issue.targetId]
    );
    assert.equal(JSON.stringify(signature(first)), JSON.stringify(signature(second)),
        'same imported payload must produce stable issue identities');
    assert.equal(first.issues.some(issue => issue.code === 'event-log-year-invalid'), true);
    assert.equal(first.issues.some(issue => issue.code === 'event-log-subjects-shape'), true);
    assert.equal(first.issues.some(issue => issue.code === 'education-students-shape'), true);
    assert.equal(first.issues.some(issue => issue.code === 'enterprise-workers-shape'), true);
    assert.equal(first.summary.validatorsFailed, 0);
    assert.equal(JSON.stringify(data), before, 'malformed records must not be normalised during audit');
});
