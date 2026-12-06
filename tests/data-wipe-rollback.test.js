'use strict';

const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const test = require('node:test');

function makeElement(id) {
    const listeners = Object.create(null);
    return {
        id,
        value: '',
        textContent: '',
        innerHTML: '',
        disabled: false,
        dataset: {},
        listeners,
        classList: {
            values: new Set(),
            add(value) { this.values.add(value); },
            remove(value) { this.values.delete(value); },
            contains(value) { return this.values.has(value); }
        },
        addEventListener(name, callback) {
            (listeners[name] || (listeners[name] = [])).push(callback);
        },
        dispatch(name, event = {}) {
            (listeners[name] || []).forEach(callback => callback(event));
        },
        focus() {},
        closest(selector) {
            if (selector === '[data-wipe]' && this.dataset.wipe) return this;
            return null;
        }
    };
}

function loadWipe({ data, saveResults, relationshipState, familyState }) {
    const ids = [
        'wipeGrid', 'wipeModal', 'wipeConfirmInput', 'wipeConfirm',
        'diagnosticsStatus', 'wipeModalTitle', 'wipeModalDescription',
        'wipeModalScope', 'wipePhrase', 'wipeCancel', 'refreshBtn',
        'exportBtn', 'importBtn', 'setYearBtn', 'yearInput'
    ];
    const elements = Object.fromEntries(ids.map(id => [id, makeElement(id)]));
    const document = {
        getElementById(id) {
            if (!elements[id]) throw new Error('Unexpected element: ' + id);
            return elements[id];
        },
        addEventListener() {},
        createElement() { return makeElement('anchor'); },
        body: { appendChild() {} }
    };
    let saves = 0;
    let dirty = 0;
    let invalidations = 0;
    const window = {
        masterData: { data },
        initializeStorage() { return { ok: true }; },
        markDataDirty() { dirty++; },
        saveMasterData() {
            const result = saveResults[Math.min(saves, saveResults.length - 1)];
            saves++;
            return result;
        },
        invalidateAccessorCaches() { invalidations++; },
        dispatchEvent() {},
        RelationshipState: relationshipState,
        FamilyState: familyState,
        TIME_CONSTANTS: { MIN_YEAR: 1, MAX_YEAR: 9999 },
        getLastSaveError() { return new Error('simulated storage failure'); },
        getCurrentYear() { return data.currentYear; },
        reloadMasterData() { return { ok: true }; },
        importData() {}
    };
    class CustomEvent {
        constructor(type, options) { this.type = type; this.detail = options && options.detail; }
    }
    const source = fs.readFileSync(
        path.join(__dirname, '../js/diagnostics/data-wipe.js'),
        'utf8'
    );
    vm.runInNewContext(source, {
        window, document, CustomEvent, console,
        Set, Map, Date, JSON, Object, Array, Number, String, Math,
        Blob: function () {},
        URL: { createObjectURL() {}, revokeObjectURL() {} }
    }, { filename: 'data-wipe.js' });

    function confirmWipe(id) {
        const button = makeElement('wipe-button');
        button.dataset.wipe = id;
        elements.wipeGrid.dispatch('click', { target: { closest() { return button; } } });
        elements.wipeConfirmInput.value = 'DELETE ' + id.toUpperCase();
        elements.wipeConfirmInput.dispatch('input');
        elements.wipeConfirm.dispatch('click');
    }
    return {
        elements, confirmWipe,
        get saves() { return saves; },
        get dirty() { return dirty; },
        get invalidations() { return invalidations; },
        data
    };
}

function world() {
    return {
        currentYear: 42,
        places: [{ id: 'place-1', name: 'Old Town' }],
        characters: [
            { id: 'char-1', currentLocationId: 'place-1', notes: 'keep me' }
        ],
        events: [
            { id: 'event-1', locationId: 'place-1', description: 'Old Town festival' }
        ],
        settlementData: {
            'place-1': { locationId: 'place-1', name: 'Old Town', nested: { placeId: 'place-1' } }
        },
        unrelatedCollection: [{ id: 'untouched', value: { marker: true } }]
    };
}

test('failed wipe restores every cross-domain collection before compensating save', () => {
    const data = world();
    const before = JSON.parse(JSON.stringify(data));
    const root = data;
    const app = loadWipe({ data, saveResults: [false, true] });

    app.confirmWipe('locations');

    assert.deepEqual(data, before);
    assert.equal(data, root, 'masterData.data root identity is preserved');
    assert.equal(app.saves, 2, 'one failed write and one successful compensation');
    assert.equal(app.dirty, 2);
    assert.equal(app.elements.diagnosticsStatus.textContent.includes('save was confirmed'), true);
});

test('failed compensation reports uncertain durability while preserving full in-memory state', () => {
    const data = world();
    const before = JSON.parse(JSON.stringify(data));
    const app = loadWipe({ data, saveResults: [false, false] });

    app.confirmWipe('locations');

    assert.deepEqual(data, before);
    assert.equal(app.saves, 2);
    assert.equal(app.elements.diagnosticsStatus.textContent.includes('durable restoration could not be confirmed'), true);
});

test('character wipe restores canonical data and relationship/family closure state on save failure', () => {
    const data = {
        currentYear: 42,
        characters: [{ id: 'char-1', name: 'A' }, { id: 'char-2', name: 'B' }],
        relationships: [{ id: 'rel-1', participantA: 'char-1', participantB: 'char-2' }],
        parentChildEdges: [{ id: 'edge-1', parentId: 'char-1', childId: 'char-2' }],
        pregnancyRecords: [],
        surrogacyArrangements: [],
        adoptionRecords: [],
        subjectProgress: {},
        educationalInstitutions: []
    };
    const before = JSON.parse(JSON.stringify(data));
    let relationships = [{ id: 'rel-1', participantA: 'char-1', participantB: 'char-2' }];
    let family = [{ id: 'edge-1', parentId: 'char-1', childId: 'char-2' }];
    const relationshipState = {
        snapshot() { return JSON.parse(JSON.stringify(relationships)); },
        replaceAll(records) { relationships = JSON.parse(JSON.stringify(records)); }
    };
    const familyState = {
        snapshot() { return JSON.parse(JSON.stringify(family)); },
        replaceAll(records) { family = JSON.parse(JSON.stringify(records)); return true; }
    };
    const app = loadWipe({
        data, saveResults: [false, true], relationshipState, familyState
    });

    app.confirmWipe('characters');

    assert.deepEqual(data, before);
    assert.deepEqual(relationships, before.relationships);
    assert.deepEqual(family, before.parentChildEdges);
    assert.equal(app.saves, 2);
});

test('does not attempt a compensating save when a closure-state rollback fails', () => {
    const data = {
        currentYear: 42,
        characters: [{ id: 'char-1' }, { id: 'char-2' }],
        relationships: [{ id: 'rel-1', participantA: 'char-1', participantB: 'char-2' }],
        parentChildEdges: [],
        pregnancyRecords: [],
        surrogacyArrangements: [],
        adoptionRecords: [],
        subjectProgress: {},
        educationalInstitutions: []
    };
    let relationships = [{ id: 'rel-1', participantA: 'char-1', participantB: 'char-2' }];
    const relationshipState = {
        snapshot() { return relationships.slice(); },
        replaceAll(records) {
            if (records.length) throw new Error('simulated state restoration failure');
            relationships = [];
        }
    };
    const app = loadWipe({ data, saveResults: [false], relationshipState });

    app.confirmWipe('characters');

    assert.equal(app.saves, 1, 'partial rollback must never be written back');
    assert.equal(app.elements.diagnosticsStatus.textContent.includes('No compensating save was attempted'), true);
});


test('failed current-year change confirms the restored year with a compensating save', () => {
    const data = world();
    const app = loadWipe({ data, saveResults: [false, true] });
    app.elements.yearInput.value = '77';

    app.elements.setYearBtn.dispatch('click');

    assert.equal(data.currentYear, 42);
    assert.equal(app.saves, 2);
    assert.equal(app.elements.diagnosticsStatus.textContent.includes('previous year was restored in memory and its save was confirmed'), true);
});


test('successful location wipe clears live references but preserves historical snapshot IDs', () => {
    const data = world();
    data.events = [{ id: 'event-1', locationId: 'place-1', description: 'Old Town festival' }];
    data.crimes = [{ id: 'crime-1', locationId: 'place-1', victimId: 'char-1' }];
    const app = loadWipe({ data, saveResults: [true] });

    app.confirmWipe('locations');

    assert.equal(data.places.length, 0);
    assert.equal(data.characters[0].currentLocationId, null);
    assert.equal(data.settlementData['place-1'], undefined, 'live settlement records are keyed by and removed with their owning location');
    assert.equal(data.events[0].locationId, 'place-1');
    assert.equal(data.crimes[0].locationId, 'place-1');
    assert.equal(app.saves, 1);
});

test('failed wipe with nested scalar and array references restores the whole canonical world', () => {
    const data = world();
    data.deeplyNested = {
        metadata: { locationId: 'place-1', note: 'must survive' },
        list: [{ locationIds: ['place-1', 'other-place'] }]
    };
    const before = JSON.parse(JSON.stringify(data));
    const app = loadWipe({ data, saveResults: [false, true] });

    app.confirmWipe('locations');

    assert.deepEqual(data, before);
    assert.equal(app.saves, 2);
});


test('every configured wipe scope clears its declared scalar and array reference patterns', () => {
    const cases = [
        ['households', 'householdId', 'households'],
        ['characters', 'characterId', 'characterIds'],
        ['locations', 'locationId', 'locationIds'],
        ['settlements', 'settlementId', 'settlementIds'],
        ['governments', 'departmentId', 'departmentIds'],
        ['residences', 'unitId', 'unitIds'],
        ['roles', 'roleId', 'roleIds'],
        ['cultures', 'cultureId', 'cultureIds'],
        ['religions', 'worshipId', 'worshipIds'],
        ['ranks', 'rankId', 'rankIds'],
        ['schools', 'institutionId', 'institutionIds'],
        ['industries', 'enterpriseId', 'enterpriseIds']
    ];
    const empty = {
        currentYear: 42,
        places: [], settlementData: {},
        governmentDepartments: [], governments: [], governmentHistory: [],
        households: [], householdPositions: [], householdAssignments: [],
        residences: [], roles: [],
        characters: [], relationships: [], parentChildEdges: [],
        pregnancyRecords: [], surrogacyArrangements: [], adoptionRecords: [],
        subjectProgress: {}, cultures: [], cultureLocationAssociations: [],
        religions: [], placesOfWorship: [], ranks: [], rankInheritanceRules: {},
        educationalInstitutions: [], enterprises: []
    };
    const targetField = {
        households: 'households',
        characters: 'characters',
        locations: 'places',
        settlements: 'settlementData',
        governments: 'governments',
        residences: 'residences',
        roles: 'roles',
        cultures: 'cultures',
        religions: 'religions',
        ranks: 'ranks',
        schools: 'educationalInstitutions',
        industries: 'enterprises'
    };

    for (const [scope, scalarKey, arrayKey] of cases) {
        const data = JSON.parse(JSON.stringify(empty));
        const field = targetField[scope];
        if (field === 'settlementData') data[field] = { 'target-1': { name: 'Target' } };
        else data[field] = [{ id: 'target-1', name: 'Target' }];
        data.liveProbe = { [scalarKey]: 'target-1', [arrayKey]: ['target-1', 'keep-me'] };
        const app = loadWipe({ data, saveResults: [true] });

        app.confirmWipe(scope);

        assert.equal(data.liveProbe[scalarKey], null, scope + ' scalar reference');
        assert.deepEqual(data.liveProbe[arrayKey], scope === 'characters' ? [] : ['keep-me'], scope + ' array reference');
        assert.equal(app.saves, 1, scope + ' persistence');
    }
});


test('school wipe preserves reusable educational subject definitions and progress links', () => {
    const data = {
        currentYear: 42,
        educationalInstitutions: [{ id: 'school-1', name: 'Academy' }],
        characters: [{
            id: 'char-1',
            education: {
                'school-1': { institutionName: 'Academy', level: 2 },
                'school-2': { institutionName: 'Other School', level: 1 }
            }
        }],
        educationalSubjects: { 'subject-1': { id: 'subject-1', name: 'History' } },
        subjectProgress: {
            'char-1': { subjectId: 'subject-1', level: 3 }
        }
    };
    const app = loadWipe({ data, saveResults: [true] });

    app.confirmWipe('schools');

    assert.equal(data.educationalInstitutions.length, 0);
    assert.equal(data.educationalSubjects['subject-1'].name, 'History');
    assert.equal(data.characters[0].education['school-1'], undefined);
    assert.equal(data.characters[0].education['school-2'].level, 1);
    assert.equal(data.subjectProgress['char-1'].subjectId, 'subject-1');
    assert.equal(app.saves, 1);
});


test('character and rank wipes clear known nested domain arrays', () => {
    const characterData = {
        currentYear: 42,
        characters: [{ id: 'char-1' }],
        households: [
            { id: 'house-1', members: ['char-1', 'char-2'] },
            { id: 'house-2', members: [{ characterId: 'char-1' }] }
        ],
        relationships: [], parentChildEdges: [], pregnancyRecords: [],
        surrogacyArrangements: [], adoptionRecords: [], subjectProgress: {},
        educationalInstitutions: []
    };
    const characterApp = loadWipe({ data: characterData, saveResults: [true] });
    characterApp.confirmWipe('characters');
    assert.equal(characterData.households[0].members.length, 0);
    assert.equal(characterData.households[1].members.length, 0);

    const rankData = {
        currentYear: 42,
        ranks: [{ id: 'rank-1' }],
        rankInheritanceRules: {},
        governmentTypes: [{ id: 'type-1', allowedRankIds: ['rank-1', 'rank-2'] }]
    };
    const rankApp = loadWipe({ data: rankData, saveResults: [true] });
    rankApp.confirmWipe('ranks');
    assert.deepEqual(rankData.governmentTypes[0].allowedRankIds, ['rank-2']);
});

test('location wipe preserves disaster provenance IDs', () => {
    const data = {
        currentYear: 42,
        places: [{ id: 'place-1' }],
        disasters: [{ id: 'disaster-1', locationId: 'place-1' }]
    };
    const app = loadWipe({ data, saveResults: [true] });
    app.confirmWipe('locations');
    assert.equal(data.disasters[0].locationId, 'place-1');
});


test('character wipe is blocked before mutation when a closure state snapshot is invalid', () => {
    const data = {
        currentYear: 42,
        characters: [{ id: 'char-1' }],
        relationships: [], parentChildEdges: [], pregnancyRecords: [],
        surrogacyArrangements: [], adoptionRecords: [], subjectProgress: {},
        educationalInstitutions: []
    };
    const before = JSON.parse(JSON.stringify(data));
    const relationshipState = {
        snapshot() { return null; },
        replaceAll() {}
    };
    const app = loadWipe({ data, saveResults: [true], relationshipState });

    app.confirmWipe('characters');

    assert.deepEqual(data, before);
    assert.equal(app.saves, 0);
    assert.equal(app.elements.diagnosticsStatus.textContent.includes('invalid snapshot'), true);
});


test('schema-backed bare association arrays and structured professions are cleaned', () => {
    const locationData = {
        currentYear: 42,
        places: [{ id: 'place-1' }],
        cultures: [{ id: 'culture-1', locations: ['place-1', 'place-2'] }]
    };
    const locationApp = loadWipe({ data: locationData, saveResults: [true] });
    locationApp.confirmWipe('locations');
    assert.deepEqual(locationData.cultures[0].locations, ['place-2']);

    const religionData = {
        currentYear: 42,
        religions: [{ id: 'religion-1' }],
        placesOfWorship: [],
        cultures: [{ id: 'culture-1', religions: ['religion-1', 'religion-2'] }]
    };
    const religionApp = loadWipe({ data: religionData, saveResults: [true] });
    religionApp.confirmWipe('religions');
    assert.deepEqual(religionData.cultures[0].religions, ['religion-2']);

    const industryData = {
        currentYear: 42,
        enterprises: [{ id: 'enterprise-1' }],
        households: [{ id: 'household-1', enterprises: ['enterprise-1', 'enterprise-2'] }]
    };
    const industryApp = loadWipe({ data: industryData, saveResults: [true] });
    industryApp.confirmWipe('industries');
    assert.deepEqual(industryData.households[0].enterprises, ['enterprise-2']);

    const roleData = {
        currentYear: 42,
        roles: [{ id: 'role-1' }],
        educationalInstitutions: [{
            id: 'school-1',
            taughtRoles: ['role-1', 'role-2']
        }],
        characters: [{
            id: 'char-1',
            masterProfessionId: 'role-1',
            professions: [
                { id: 'role-1', name: 'Smith', specs: ['Ironwork'] },
                { id: 'role-2', name: 'Scholar', specs: [] }
            ]
        }]
    };
    const roleApp = loadWipe({ data: roleData, saveResults: [true] });
    roleApp.confirmWipe('roles');
    assert.equal(roleData.characters[0].masterProfessionId, null);
    assert.deepEqual(roleData.educationalInstitutions[0].taughtRoles, ['role-2']);
    assert.deepEqual(roleData.characters[0].professions, [
        { id: 'role-2', name: 'Scholar', specs: [] }
    ]);
});


test('culture wipe removes culture-keyed name lists but preserves unrelated lists', () => {
    const data = {
        currentYear: 42,
        cultures: [{ id: 'culture-1' }],
        cultureLocationAssociations: [],
        nameLists: {
            'culture-1': { givenNames: ['A'] },
            'culture-2': { givenNames: ['B'] }
        }
    };
    const app = loadWipe({ data, saveResults: [true] });
    app.confirmWipe('cultures');
    assert.equal(data.nameLists['culture-1'], undefined);
    assert.deepEqual(data.nameLists['culture-2'], { givenNames: ['B'] });
});


test('character wipe clears industry ownership, worker IDs, and wage-map keys', () => {
    const data = {
        currentYear: 42,
        characters: [{ id: 'char-1' }],
        relationships: [],
        parentChildEdges: [],
        pregnancyRecords: [],
        surrogacyArrangements: [],
        adoptionRecords: [],
        subjectProgress: {},
        educationalInstitutions: [],
        enterprises: [{
            id: 'enterprise-1',
            ownerType: 'character',
            ownerId: 'char-1',
            workerList: ['char-1', 'char-2'],
            workerWages: { 'char-1': 120, 'char-2': 80 }
        }]
    };
    const app = loadWipe({ data, saveResults: [true] });
    app.confirmWipe('characters');

    assert.equal(data.enterprises[0].ownerType, 'none');
    assert.equal(data.enterprises[0].ownerId, null);
    assert.equal(data.enterprises[0].history[0].previousOwnerId, 'char-1');
    assert.equal(data.enterprises[0].history[0].newOwnerType, 'none');
    assert.equal(data.enterprises[0].history[0].year, 42);
    assert.equal(data.enterprises[0].workerList.length, 0);
    assert.equal(data.enterprises[0].workerWages['char-1'], undefined);
    assert.equal(data.enterprises[0].workerWages['char-2'], undefined);
});


test('character wipe removes active school rosters but preserves graduate history', () => {
    const data = {
        currentYear: 42,
        characters: [{ id: 'char-1' }],
        relationships: [],
        parentChildEdges: [],
        pregnancyRecords: [],
        surrogacyArrangements: [],
        adoptionRecords: [],
        subjectProgress: {},
        educationalInstitutions: [{
            id: 'school-1',
            students: [
                { studentId: 'char-1', studentName: 'A', graduated: false },
                { studentId: 'char-2', studentName: 'B', graduated: false }
            ],
            graduates: [{ studentId: 'char-1', studentName: 'A', graduationYear: 40 }],
            teachers: [
                { teacherId: 'char-1', teacherName: 'A' },
                { teacherId: 'char-2', teacherName: 'B' }
            ],
            headmaster: { characterId: 'char-1', name: 'A' },
            headmasterHistory: [{ characterId: 'char-1', name: 'A', endYear: 41 }]
        }]
    };
    const app = loadWipe({ data, saveResults: [true] });
    app.confirmWipe('characters');

    assert.equal(data.educationalInstitutions[0].students.length, 0);
    assert.equal(data.educationalInstitutions[0].teachers.length, 0);
    assert.equal(data.educationalInstitutions[0].headmaster, null);
    assert.deepEqual(data.educationalInstitutions[0].graduates, [
        { studentId: 'char-1', studentName: 'A', graduationYear: 40 }
    ]);
    assert.deepEqual(data.educationalInstitutions[0].headmasterHistory, [
        { characterId: 'char-1', name: 'A', endYear: 41 }
    ]);
});

test('character wipe blocks when a deleted character owns a private school', () => {
    const data = {
        currentYear: 42,
        characters: [{ id: 'char-1' }],
        relationships: [],
        parentChildEdges: [],
        pregnancyRecords: [],
        surrogacyArrangements: [],
        adoptionRecords: [],
        subjectProgress: {},
        educationalInstitutions: [{
            id: 'school-1',
            name: 'Private Academy',
            ownershipType: 'private',
            ownerType: 'character',
            ownerId: 'char-1'
        }]
    };
    const before = JSON.parse(JSON.stringify(data));
    const app = loadWipe({ data, saveResults: [true] });
    app.confirmWipe('characters');

    assert.deepEqual(data, before);
    assert.equal(app.saves, 0);
    assert.match(app.elements.diagnosticsStatus.textContent, /Character wipe blocked/);
});


test('character wipe does not mistake location hierarchy parentId for a character link', () => {
    const data = {
        currentYear: 42,
        characters: [{ id: 'shared-id' }],
        places: [{ id: 'place-child', parentId: 'shared-id' }],
        relationships: [],
        parentChildEdges: [],
        pregnancyRecords: [],
        surrogacyArrangements: [],
        adoptionRecords: [],
        subjectProgress: {},
        educationalInstitutions: []
    };
    const app = loadWipe({ data, saveResults: [true] });
    app.confirmWipe('characters');

    assert.equal(data.places[0].parentId, 'shared-id');
});


test('empty character collection wipe still clears stale live character links', () => {
    const data = {
        currentYear: 42,
        characters: [],
        relationships: [],
        parentChildEdges: [],
        pregnancyRecords: [],
        surrogacyArrangements: [],
        adoptionRecords: [],
        subjectProgress: {},
        households: [{ id: 'house-1', members: ['stale-character'] }],
        educationalInstitutions: [{
            id: 'school-1',
            students: [{ studentId: 'stale-character' }],
            teachers: [{ teacherId: 'stale-character' }],
            headmaster: { characterId: 'stale-character' }
        }],
        enterprises: [{
            id: 'enterprise-1',
            ownerType: 'none',
            ownerId: null,
            workerList: ['stale-character'],
            workerWages: { 'stale-character': 10 }
        }]
    };
    const app = loadWipe({ data, saveResults: [true] });
    app.confirmWipe('characters');

    assert.equal(data.households[0].members.length, 0);
    assert.equal(data.educationalInstitutions[0].students.length, 0);
    assert.equal(data.educationalInstitutions[0].teachers.length, 0);
    assert.equal(data.educationalInstitutions[0].headmaster, null);
    assert.equal(data.enterprises[0].workerList.length, 0);
    assert.deepEqual(Object.keys(data.enterprises[0].workerWages), []);
});


test('household wipe is blocked before mutation when an unresolved vendetta depends on a household', () => {
    const data = {
        currentYear: 42,
        households: [{ id: 'house-a' }, { id: 'house-b' }],
        characters: [],
        residences: [],
        enterprises: [],
        educationalInstitutions: [],
        vendettas: [{
            id: 'vendetta-1',
            householdAId: 'house-a',
            householdBId: 'house-b',
            status: 'active'
        }]
    };
    const before = JSON.parse(JSON.stringify(data));
    const app = loadWipe({ data, saveResults: [true] });
    app.confirmWipe('households');
    assert.deepEqual(data, before, 'blocked wipe must leave all canonical data unchanged');
    assert.equal(app.saves, 0, 'preflight must block before persistence');
    assert.equal(app.dirty, 0, 'preflight must block before marking data dirty');
    assert.match(app.elements.diagnosticsStatus.textContent, /unresolved vendetta/i);
});


test('resolved vendetta household IDs remain as historical provenance after household wipe', () => {
    const data = {
        currentYear: 42,
        households: [{ id: 'house-a' }, { id: 'house-b' }],
        householdPositions: [],
        householdAssignments: [],
        characters: [],
        residences: [],
        enterprises: [],
        educationalInstitutions: [],
        vendettas: [{
            id: 'vendetta-resolved',
            householdAId: 'house-a',
            householdBId: 'house-b',
            characterAId: 'deleted-character',
            status: 'resolved',
            resolvedAt: 30
        }]
    };
    const app = loadWipe({ data, saveResults: [true] });
    app.confirmWipe('households');
    assert.equal(data.households.length, 0);
    assert.equal(data.vendettas[0].householdAId, 'house-a');
    assert.equal(data.vendettas[0].householdBId, 'house-b');
    assert.equal(data.vendettas[0].characterAId, 'deleted-character');
    assert.equal(app.saves, 1);
});
