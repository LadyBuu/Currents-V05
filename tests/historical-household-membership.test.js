'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const vm = require('node:vm');
const path = require('node:path');

function loadQueries(household, characters, assignments) {
    assignments = assignments || [];
    const internal = {
        getHouseholdRecord: id => id === household.id ? household : null,
        getAllHouseholdRecords: () => [household],
        getPositionRecord: () => null,
        getAllPositionRecords: () => [],
        getAssignmentRecord: id => assignments.find(item => item.id === id) || null,
        getAllAssignmentRecords: () => assignments
    };
    const window = {
        HouseholdState: { _internal: internal },
        HouseholdRules: {
            calculateHouseholdStatus: () => ({}),
            calculateDemographics: members => ({ count: members.length }),
            filterEligibleHeirs: () => []
        },
        FamilyQueries: {
            getChildIds: () => [],
            getBiologicalChildIds: () => [],
            getParents: () => [],
            getParentsByRole: () => [],
            getBiologicalParentIds: () => []
        },
        CharacterQueries: {
            getCharacterAtYear: (id, year) => {
                const character = characters.find(c => c.id === id);
                if (!character || character.birthYear > year) return null;
                return Object.assign({}, character, {
                    isDeceased: typeof character.deathYear === 'number' && character.deathYear <= year
                });
            }
        },
        getCharacterById: id => characters.find(c => c.id === id) || null,
        getCharacters: () => characters,
        getCurrentYear: () => 1930,
        calculateAge: (birth, deceased, death, year) => (deceased && typeof death === 'number' ? death : year) - birth
    };
    const source = fs.readFileSync(path.join(__dirname, '..', 'js', 'households', 'household-queries.js'), 'utf8');
    vm.runInNewContext(source, { window, console, module: { exports: {} }, Object, Array, Math, Map, Set, isFinite });
    return window.HouseholdQueries;
}

test('household membership is reconstructed from dated character history in historical years', () => {
    const household = {
        id: 'h1',
        members: [
            { characterId: 'current', joinedYear: 1915, role: 'member', isHead: true },
            { characterId: 'future', joinedYear: 1925, role: 'member', isHead: false },
            { characterId: 'legacy', joinedYear: 1905, role: 'member', isHead: false }
        ]
    };
    const characters = [
        { id: 'former', name: 'Former', birthYear: 1880, householdHistory: [
            { householdId: 'h1', joinedYear: 1900, leftYear: 1920, role: 'member', isHead: false }
        ] },
        { id: 'current', name: 'Current', birthYear: 1890, householdHistory: [
            { householdId: 'h1', joinedYear: 1915, leftYear: null, role: 'head', isHead: true }
        ] },
        { id: 'future', name: 'Future', birthYear: 1900, householdHistory: [
            { householdId: 'h1', joinedYear: 1925, leftYear: null, role: 'member', isHead: false }
        ] },
        { id: 'legacy', name: 'Legacy', birthYear: 1885, householdHistory: [] }
    ];
    const queries = loadQueries(household, characters);
    assert.deepEqual(Array.from(queries.getHouseholdMembersAtYear('h1', 1919).map(m => m.characterId)), ['former', 'current', 'legacy']);
    assert.deepEqual(Array.from(queries.getHouseholdMembersAtYear('h1', 1920).map(m => m.characterId)), ['current', 'legacy']);
    assert.deepEqual(Array.from(queries.getHouseholdMembersAtYear('h1', 1921).map(m => m.characterId)), ['current', 'legacy']);
    assert.deepEqual(Array.from(queries.getHouseholdMembers('h1', { referenceYear: 1926 }).map(m => m.characterId)), ['current', 'future', 'legacy']);
});

test('historical household membership excludes characters not yet born and does not mutate history', () => {
    const household = { id: 'h1', members: [] };
    const history = [{ householdId: 'h1', joinedYear: 1900, leftYear: null, role: 'member', isHead: false }];
    const characters = [{ id: 'late', name: 'Late', birthYear: 1920, householdHistory: history }];
    const queries = loadQueries(household, characters);
    assert.deepEqual(Array.from(queries.getHouseholdMembersAtYear('h1', 1919)), []);
    const member = queries.getHouseholdMembersAtYear('h1', 1920)[0];
    assert.equal(member.age, 0);
    assert.equal(member.snapshotYear, 1920);
    assert.equal(history[0].leftYear, null);
});


test('household headship is resolved from dated headHistory events', () => {
    const household = {
        id: 'h1',
        members: [
            { characterId: 'a', joinedYear: 1900, role: 'head', isHead: false },
            { characterId: 'b', joinedYear: 1905, role: 'member', isHead: true }
        ],
        headHistory: [
            { characterId: 'a', year: 1910, sequence: 0 },
            { characterId: 'b', year: 1920, sequence: 0 },
            { characterId: null, year: 1930, sequence: 0 }
        ]
    };
    const characters = [
        { id: 'a', name: 'A', birthYear: 1880, householdHistory: [
            { householdId: 'h1', joinedYear: 1900, leftYear: null, role: 'head', isHead: true }
        ] },
        { id: 'b', name: 'B', birthYear: 1885, householdHistory: [
            { householdId: 'h1', joinedYear: 1905, leftYear: null, role: 'member', isHead: false }
        ] }
    ];
    const queries = loadQueries(household, characters);
    const headAt = year => queries.getHouseholdHeadAtYear('h1', year);
    assert.equal(headAt(1919).characterId, 'a');
    assert.equal(headAt(1920).characterId, 'b');
    assert.equal(headAt(1929).characterId, 'b');
    assert.equal(headAt(1930), null);
    assert.equal(household.members[0].isHead, false);
    assert.equal(household.members[1].isHead, true);
});


test('former member projection respects rejoining after the selected year', () => {
    const household = { id: 'h1', members: [
        { characterId: 'returning', joinedYear: 1925, role: 'member', isHead: false }
    ] };
    const characters = [{
        id: 'returning',
        name: 'Returning',
        birthYear: 1890,
        householdHistory: [
            { householdId: 'h1', joinedYear: 1910, leftYear: 1920, leftReason: 'Moved' },
            { householdId: 'h1', joinedYear: 1925, leftYear: null, role: 'member' }
        ]
    }];
    const queries = loadQueries(household, characters);
    assert.equal(queries.getFormerHouseholdMembersAtYear('h1', 1919).length, 0);
    const former = queries.getFormerHouseholdMembersAtYear('h1', 1921);
    assert.equal(former.length, 1);
    assert.equal(former[0].characterId, 'returning');
    assert.equal(former[0].leftYear, 1920);
    assert.equal(queries.getFormerHouseholdMembersAtYear('h1', 1925).length, 0);
});


test('household member role, type and department projections use dated history', () => {
    const household = { id: 'h1', members: [
        { characterId: 'staffer', joinedYear: 1910, role: 'Manager', type: 'staff', departmentId: 'dept-b' }
    ] };
    const characters = [{
        id: 'staffer',
        name: 'Staffer',
        birthYear: 1880,
        householdHistory: [{
            householdId: 'h1',
            joinedYear: 1910,
            leftYear: null,
            role: 'Manager',
            type: 'staff',
            departmentId: 'dept-b',
            roleHistory: [
                { year: 1910, sequence: 0, role: 'Servant' },
                { year: 1920, sequence: 0, role: 'Manager' }
            ],
            typeHistory: [
                { year: 1910, sequence: 0, type: 'family' },
                { year: 1915, sequence: 0, type: 'staff' }
            ],
            departmentHistory: [
                { year: 1915, sequence: 0, departmentId: 'dept-a' },
                { year: 1920, sequence: 0, departmentId: 'dept-b' }
            ]
        }]
    }];
    const queries = loadQueries(household, characters);
    const before = queries.getHouseholdMembersAtYear('h1', 1914)[0];
    assert.equal(before.role, 'Servant');
    assert.equal(before.type, 'family');
    assert.equal(before.departmentId, null);
    const after = queries.getHouseholdMembersAtYear('h1', 1916)[0];
    assert.equal(after.role, 'Servant');
    assert.equal(after.type, 'staff');
    assert.equal(after.departmentId, 'dept-a');
    const later = queries.getHouseholdMembersAtYear('h1', 1920)[0];
    assert.equal(later.role, 'Manager');
    assert.equal(later.departmentId, 'dept-b');
});


test('legacy member detail histories remain unknown before their first dated event', () => {
    const household = { id: 'h1', members: [
        { characterId: 'legacy', joinedYear: 1900, role: 'Director', type: 'staff', departmentId: 'dept-now' }
    ] };
    const characters = [{
        id: 'legacy',
        name: 'Legacy',
        birthYear: 1880,
        householdHistory: [{
            householdId: 'h1',
            joinedYear: 1900,
            leftYear: null,
            role: 'Director',
            type: 'staff',
            departmentId: 'dept-now',
            roleHistory: [],
            typeHistory: [],
            departmentHistory: []
        }]
    }];
    const queries = loadQueries(household, characters);
    const projection = queries.getHouseholdMembersAtYear('h1', 1910)[0];
    assert.equal(projection.role, null);
    assert.equal(projection.type, null);
    assert.equal(projection.departmentId, null);
});


test('household assignment projections respect inclusive historical year intervals', () => {
    const household = { id: 'h1', members: [] };
    const assignments = [
        { id: 'ended-later', householdId: 'h1', positionId: 'p1', characterId: 'c1',
            startYear: 1910, endYear: 1920, title: 'Steward' },
        { id: 'future', householdId: 'h1', positionId: 'p1', characterId: 'c2',
            startYear: 1920, endYear: null, title: 'Clerk' },
        { id: 'ended-before', householdId: 'h1', positionId: 'p2', characterId: 'c3',
            startYear: 1900, endYear: 1918, title: 'Cook' },
        { id: 'legacy-undated-start', householdId: 'h1', positionId: 'p2', characterId: 'c4',
            endYear: null, title: 'Legacy role' }
    ];
    const queries = loadQueries(household, [], assignments);

    const at1919 = queries.getAssignmentsForHouseholdAtYear('h1', 1919);
    assert.deepEqual(Array.from(at1919, item => item.id).sort(),
        ['ended-later', 'legacy-undated-start']);
    assert.equal(at1919.find(item => item.id === 'ended-later').isActive, true);
    assert.equal(at1919.find(item => item.id === 'ended-later').endYear, null);
    assert.equal(at1919.find(item => item.id === 'ended-later').snapshotYear, 1919);

    assert.deepEqual(
        Array.from(queries.getAssignmentsForHouseholdAtYear('h1', 1920), item => item.id).sort(),
        ['ended-later', 'future', 'legacy-undated-start']
    );
    assert.deepEqual(
        Array.from(queries.getAssignmentsForHouseholdAtYear('h1', 1921), item => item.id).sort(),
        ['future', 'legacy-undated-start']
    );
    assert.equal(queries.getAssignmentsForCharacterAtYear('c1', 1921).length, 0);
    assert.equal(queries.getAssignmentsForPositionAtYear('p1', 1919).length, 1);
    assert.equal(queries.getAssignmentsForHouseholdAtYear('h1', 1919.5).length, 0);
});

test('historical household staff uses selected-year membership and assignments', () => {
    const household = {
        id: 'h1',
        members: [
            { characterId: 'staffer', joinedYear: 1910, type: 'staff', departmentId: 'dept-a' },
            { characterId: 'future', joinedYear: 1920, type: 'staff', departmentId: 'dept-a' }
        ]
    };
    const characters = [
        { id: 'staffer', name: 'Staffer', birthYear: 1880, householdHistory: [
            { householdId: 'h1', joinedYear: 1910, leftYear: null, type: 'staff',
                typeHistory: [{ year: 1910, sequence: 0, type: 'staff' }] }
        ] },
        { id: 'future', name: 'Future', birthYear: 1890, householdHistory: [
            { householdId: 'h1', joinedYear: 1920, leftYear: null, type: 'staff',
                typeHistory: [{ year: 1920, sequence: 0, type: 'staff' }] }
        ] }
    ];
    const assignments = [
        { id: 'current-at-snapshot', householdId: 'h1', positionId: 'p1',
            characterId: 'staffer', startYear: 1912, endYear: 1925, title: 'Steward' },
        { id: 'future-assignment', householdId: 'h1', positionId: 'p2',
            characterId: 'staffer', startYear: 1920, endYear: null, title: 'Clerk' },
        { id: 'future-staffer-assignment', householdId: 'h1', positionId: 'p3',
            characterId: 'future', startYear: 1920, endYear: null, title: 'Cook' }
    ];
    const queries = loadQueries(household, characters, assignments);
    const staff = queries.getHouseholdStaff('h1', { referenceYear: 1919 });
    assert.equal(staff.length, 1);
    assert.equal(staff[0].characterId, 'staffer');
    assert.deepEqual(Array.from(staff[0].assignments, item => item.id), ['current-at-snapshot']);
    assert.equal(staff[0].assignments[0].snapshotYear, 1919);
});


test('unassigned household staff respects the selected historical year', () => {
    const household = {
        id: 'h1',
        members: [{ characterId: 'staffer', joinedYear: 1910, type: 'staff', departmentId: 'dept-a' }]
    };
    const characters = [{
        id: 'staffer',
        name: 'Staffer',
        birthYear: 1880,
        householdHistory: [{
            householdId: 'h1',
            joinedYear: 1910,
            leftYear: null,
            type: 'staff',
            departmentId: 'dept-a',
            typeHistory: [{ year: 1910, sequence: 0, type: 'staff' }],
            departmentHistory: [{ year: 1910, sequence: 0, departmentId: 'dept-a' }]
        }]
    }];
    const assignments = [{
        id: 'future-assignment',
        householdId: 'h1',
        characterId: 'staffer',
        positionId: 'p1',
        startYear: 1920,
        endYear: null,
        title: 'Steward'
    }];
    const queries = loadQueries(household, characters, assignments);

    const beforeAppointment = queries.getUnassignedHouseholdStaff('h1', {
        referenceYear: 1919,
        departmentId: 'dept-a'
    });
    assert.equal(beforeAppointment.length, 1);
    assert.equal(beforeAppointment[0].characterId, 'staffer');
    assert.equal(beforeAppointment[0].assignments.length, 0);

    const afterAppointment = queries.getUnassignedHouseholdStaff('h1', {
        referenceYear: 1920,
        departmentId: 'dept-a'
    });
    assert.equal(afterAppointment.length, 0);
});


test('overlapping active membership stints use the most recently joined episode', () => {
    const household = { id: 'h1', members: [
        { characterId: 'returning', joinedYear: 1920, role: 'Current role', type: 'staff', departmentId: 'dept-new' }
    ] };
    const characters = [{
        id: 'returning',
        name: 'Returning',
        birthYear: 1880,
        householdHistory: [
            { householdId: 'h1', joinedYear: 1900, leftYear: null, role: 'Old role', type: 'family', departmentId: 'dept-old' },
            { householdId: 'h1', joinedYear: 1920, leftYear: null, role: 'Current role', type: 'staff', departmentId: 'dept-new' }
        ]
    }];
    const queries = loadQueries(household, characters);
    const projection = queries.getHouseholdMembersAtYear('h1', 1925)[0];
    assert.equal(projection.role, 'Current role');
    assert.equal(projection.type, 'staff');
    assert.equal(projection.departmentId, 'dept-new');
    assert.equal(projection.joinedYear, 1920);
});
