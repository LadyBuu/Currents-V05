'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const vm = require('node:vm');
const path = require('node:path');
const TimelineData = require('../js/timeline/timeline-data.js');

// The page hands in the real life-state rule from time.js, so the tests do too.
const sandbox = { window: {}, console, Date };
vm.runInNewContext(fs.readFileSync(path.join(__dirname, '..', 'js', 'core', 'time.js'), 'utf8'), sandbox);
const lifeState = sandbox.window.getCharacterLifeStateAtYear;
const isValidYear = sandbox.window.isValidYear;

const make = data => TimelineData.create(data, { lifeState, isValidYear });

function world() {
    return {
        currentYear: 40,
        places: [{ id: 'land', name: 'Aland' }, { id: 'town', name: 'Harbour', parentId: 'land' },
            { id: 'far', name: 'Faraway' }],
        characters: [
            { id: 'a', name: 'Ada', birthYear: 1, birthplaceId: 'town',
                moves: [{ year: 20, locationId: 'far' }],
                professions: [{ id: 'p', name: 'Smith', startYear: 18,
                    skillHistory: [{ year: 18, skillLevel: 10 }, { year: 30, skillLevel: 60 }] }] },
            { id: 'b', name: 'Bo', birthYear: 2, birthplaceId: 'town' },
            { id: 'c', name: 'Cy', birthYear: 22, birthplaceId: 'far' },
            { id: 'm', name: 'Mum', birthYear: -20, deathYear: 10, isDeceased: true }
        ],
        parentChildEdges: [
            { parentId: 'a', childId: 'c', parentType: 'biological', status: 'ongoing' },
            { parentId: 'm', childId: 'a', parentType: 'biological' },
            { parentId: 'm', childId: 'b', parentType: 'biological' }
        ],
        relationships: [
            { id: 'r1', type: 'committed', status: 'ended', participantA: 'a', participantB: 'b',
                startYear: 20, endYear: 25, attributes: ['married'] },
            { id: 'r2', type: 'friendship', status: 'active', participantA: 'a', participantB: 'b', startYear: 10 },
            { id: 'r3', type: 'apprenticeship', status: 'active', participantA: 'b', participantB: 'a', startYear: 15 },
            { id: 'r4', type: 'rivalry', status: 'declined', participantA: 'a', participantB: 'b', startYear: 15 }
        ]
    };
}

test('relationship events name both people', () => {
    const titles = make(world()).events().map(e => e.title);
    assert.ok(titles.includes('Ada and Bo married'));
    assert.ok(titles.includes('Ada and Bo split up'));
    assert.ok(titles.includes('Ada was apprenticed to Bo'));
    assert.ok(!titles.some(t => /rivals|unknown/i.test(t)));
});

test('filters by category, years, person, place and text', () => {
    const t = make(world());
    assert.ok(t.filter({ hidden: ['romance'] }).every(e => e.category !== 'romance'));
    assert.ok(t.filter({ from: 20, to: 22 }).every(e => e.year >= 20 && e.year <= 22));
    assert.ok(t.filter({ characterId: 'c' }).every(e => e.characterIds.includes('c')));
    assert.deepEqual(t.filter({ placeId: 'land', search: 'born' }).map(e => e.characterIds[0]), ['a', 'b']);
});

test('a snapshot shows only what was true that year', () => {
    const t = make(world());
    const then = t.snapshot('a', 22);
    assert.equal(then.person.age, 21);
    assert.deepEqual(then.location, ['Faraway']);
    assert.deepEqual(then.partners.map(p => [p.id, p.note]), [['b', 'married since 20']]);
    assert.deepEqual(then.children.map(p => p.id), ['c']);
    assert.deepEqual(then.siblings.map(p => p.id), ['b']);
    assert.equal(then.parents[0].status, 'deceased');
    // Mum only has the old-style death summary; the year must still come through.
    assert.deepEqual([then.parents[0].deathYear, then.parents[0].age], [10, 30]);
    assert.equal(then.skills[0].level, 10);
    assert.deepEqual(then.ties.map(p => p.note), ['master since 15']);

    const later = t.snapshot('a', 35);
    assert.deepEqual(later.partners, []);
    assert.equal(later.skills[0].level, 60);
});

test('world-year bounds reject out-of-range event and snapshot dates', () => {
    const t = make({ currentYear: 40, characters: [
        { id: 'a', name: 'Ada', birthYear: -9999 },
        { id: 'b', name: 'Bo', birthYear: 10000 }
    ], disasters: [
        { id: 'too-early', year: -10001, disasterType: 'Storm' },
        { id: 'too-late', year: 10000, disasterType: 'Flood' },
        { id: 'year-zero', year: 0, disasterType: 'Eclipse' }
    ] });
    assert.deepEqual(t.events().map(e => e.year), [-9999, 0]);
    assert.equal(t.snapshot('a', -10001), null);
    assert.equal(t.snapshot('b', 10000), null);
    assert.equal(t.snapshot('a', -10000).person.status, 'not_born');
});

test('undated current religion, culture and household headship are not backfilled', () => {
    const t = make({ currentYear: 40,
        religions: [{ id: 'faith', name: 'Current Faith' }],
        cultures: [{ id: 'culture', name: 'Current Culture' }],
        households: [{ id: 'home', name: 'Current Home', members: [{ characterId: 'a', isHead: true }] }],
        characters: [{ id: 'a', name: 'Ada', birthYear: 1, religionId: 'faith', cultureId: 'culture' }]
    });
    const past = t.snapshot('a', 20);
    assert.equal(past.religion, null);
    assert.equal(past.culture, null);
    assert.equal(past.household, null);
    const now = t.snapshot('a', 40);
    assert.equal(now.religion, 'Current Faith');
    assert.equal(now.culture, 'Current Culture');
    assert.equal(now.household.head, true);
});

test('undated current relationships, residences, professions, ranks and legal links stay current-only', () => {
    const t = make({
        currentYear: 40,
        households: [{ id: 'home', name: 'Current Home' }],
        residences: [{ id: 'res', name: 'Current Residence', occupancies: [
            { occupantType: 'person', occupantId: 'a' }
        ] }],
        ranks: [{ id: 'rank', name: 'Current Rank' }],
        characters: [
            { id: 'a', name: 'Ada', birthYear: 1,
                householdHistory: [{ householdId: 'home' }],
                professions: [{ id: 'p', name: 'Smith' }],
                rankAssignments: [{ rankId: 'rank' }] },
            { id: 'b', name: 'Bo', birthYear: 2 }
        ],
        relationships: [{ id: 'r', type: 'committed', status: 'active', participantA: 'a', participantB: 'b' }],
        parentChildEdges: [{ parentId: 'a', childId: 'b', parentType: 'legal', status: 'ongoing' }]
    });
    const past = t.snapshot('a', 20);
    assert.equal(past.household, null);
    assert.deepEqual(past.homes, []);
    assert.deepEqual(past.partners, []);
    assert.deepEqual(past.children, []);
    assert.deepEqual(past.skills, []);
    assert.deepEqual(past.ranks, []);

    const now = t.snapshot('a', 40);
    assert.equal(now.household.name, 'Current Home');
    assert.deepEqual(now.homes, ['Current Residence']);
    assert.deepEqual(now.partners.map(p => p.id), ['b']);
    assert.deepEqual(now.children.map(p => p.id), ['b']);
    assert.deepEqual(now.skills.map(p => p.name), ['Smith']);
    assert.deepEqual(now.ranks, ['Current Rank']);
});

test('current location is not copied into undated historical years', () => {
    const t = make({
        currentYear: 40,
        places: [{ id: 'birth', name: 'Birthplace' }, { id: 'now', name: 'Current Place' }],
        characters: [{ id: 'a', name: 'Ada', birthYear: 1,
            birthplaceId: 'birth', currentLocationId: 'now' }]
    });
    assert.deepEqual(t.snapshot('a', 1).location, ['Birthplace']);
    // With nothing later recorded, they are still where they were born.
    assert.deepEqual(t.snapshot('a', 20).location, ['Birthplace']);
    assert.deepEqual(t.snapshot('a', 40).location, ['Current Place']);
});

test('someone not yet born has nothing to report', () => {
    const t = make(world());
    const snap = t.snapshot('c', 5);
    assert.equal(snap.person.status, 'not_born');
    assert.deepEqual(snap.location, []);
    assert.deepEqual(t.snapshot('a', 12).children, []);
});

// Dated deaths are history: a later resurrection must not erase them.
function lives(character) {
    return make({ characters: [Object.assign({ id: 'c1', name: 'Ada' }, character)] }).events()
        .filter(e => e.type === 'death' || e.type === 'resurrection');
}

test('dated deaths survive resurrection, without duplicating the summary', () => {
    const events = lives({ isDeceased: true, deathYear: 1930, lifeEvents: [
        { type: 'death', year: 1920, deathCause: 'illness' },
        { type: 'resurrection', year: 1925 },
        { type: 'death', year: 1930, deathCause: 'accident' }
    ] });
    assert.deepEqual(events.map(e => [e.type, e.year]),
        [['death', 1920], ['resurrection', 1925], ['death', 1930]]);
    assert.equal(events[0].description, 'Cause: illness');
    assert.deepEqual(events[0].characterIds, ['c1']);
});

test('a death recorded only as a summary still appears', () => {
    const events = lives({ isDeceased: true, deathYear: 1910, deathCause: 'natural' });
    assert.deepEqual(events.map(e => [e.id, e.year, e.description]), [['death_c1', 1910, 'Cause: natural']]);
});

test('whereabouts follow homes, households and parents, not only recorded moves', () => {
    const t = make({
        currentYear: 30,
        places: [{ id: 'old', name: 'Old' }, { id: 'new', name: 'New' }, { id: 'hh', name: 'Hearth' }],
        characters: [
            { id: 'mum', name: 'Mum', gender: 'female', birthYear: -10, birthplaceId: 'old',
                moves: [{ year: 5, locationId: 'new' }] },
            { id: 'kid', name: 'Kid', birthYear: 1, birthplaceId: 'old' },
            { id: 'grown', name: 'Grown', birthYear: -15, birthplaceId: 'old' },
            { id: 'wed', name: 'Wed', birthYear: 2, birthplaceId: 'old',
                householdHistory: [{ householdId: 'h', joinedYear: 20 }] }
        ],
        parentChildEdges: [{ parentId: 'mum', childId: 'kid' }, { parentId: 'mum', childId: 'grown' }],
        households: [{ id: 'h', name: 'Smith', locationId: 'hh', members: [] }]
    });
    assert.equal(t.whereAt('kid', 4).id, 'old');
    assert.equal(t.whereAt('kid', 8).id, 'new');
    assert.match(t.whereAt('kid', 8).how, /with Mum/);
    // Already grown when Mum left, so no reason to think they went.
    assert.equal(t.whereAt('grown', 8).id, 'old');
    assert.equal(t.whereAt('wed', 19).id, 'old');
    // The household's address is today's, so it says nothing about year 20.
    assert.equal(t.whereAt('wed', 20).id, 'old');
    assert.equal(t.whereAt('wed', 30).id, 'hh');
    assert.deepEqual(t.residents('new', 8).map(s => s.person.id), ['mum', 'kid']);
});

test('a parent link only explains a childhood move while it applied', () => {
    const t = make({
        currentYear: 40,
        places: [{ id: 'old', name: 'Old' }, { id: 'new', name: 'New' }],
        characters: [
            { id: 'foster', name: 'Fay', birthYear: -10, birthplaceId: 'old', moves: [{ year: 5, locationId: 'new' }] },
            { id: 'later', name: 'Lee', birthYear: 1, birthplaceId: 'old' },
            { id: 'before', name: 'Bea', birthYear: 1, birthplaceId: 'old' },
            { id: 'during', name: 'Dee', birthYear: 1, birthplaceId: 'old' }
        ],
        parentChildEdges: [
            { parentId: 'foster', childId: 'later', parentType: 'legal', startYear: 10, status: 'ongoing' },
            { parentId: 'foster', childId: 'before', parentType: 'social', startYear: 1, endYear: 3, status: 'ended' },
            { parentId: 'foster', childId: 'during', parentType: 'social', startYear: 2, endYear: 8, status: 'ended' }
        ]
    });
    assert.equal(t.whereAt('later', 20).id, 'old');
    assert.equal(t.whereAt('before', 20).id, 'old');
    assert.equal(t.whereAt('during', 20).id, 'new');
});

test('events are only placed by recorded evidence, never by assumption', () => {
    const t = make({
        currentYear: 40,
        places: [{ id: 'town', name: 'Town' }],
        characters: [{ id: 'a', name: 'Ada', birthYear: 1, birthplaceId: 'town',
            professions: [{ id: 'p', name: 'Smith', startYear: 20 }] }]
    });
    assert.equal(t.whereAt('a', 20).id, 'town');
    assert.equal(t.events().find(e => e.type === 'profession').locationId, null);
    assert.deepEqual(t.filter({ placeId: 'town' }).map(e => e.type), ['birth']);
});

test('places nested by either parent field count as inside', () => {
    const t = make({
        currentYear: 40,
        places: [{ id: 'land', name: 'Land' }, { id: 'town', name: 'Town', parentPlaceId: 'land' }],
        characters: [{ id: 'a', name: 'Ada', birthYear: 1, birthplaceId: 'town' }]
    });
    assert.deepEqual(t.residents('land', 20).map(s => s.person.id), ['a']);
    assert.deepEqual(t.placePath('town'), ['Town', 'Land']);
    assert.equal(t.filter({ placeId: 'land' }).length, 1);
});


test('historical Timeline ranks do not borrow mutable current rank definitions', () => {
    const t = make({
        currentYear: 40,
        ranks: [{ id: 'rank', name: 'Current Rank' }],
        characters: [{ id: 'a', name: 'Ada', birthYear: 1, rankAssignments: [
            { rankId: 'rank', assignedYear: 10 },
            { rankId: 'rank-custom', assignedYear: 12, customTitle: 'Keeper of the Gate' }
        ] }]
    });
    const past = t.snapshot('a', 20);
    assert.deepEqual(past.ranks, ['Rank definition unavailable', 'Keeper of the Gate']);
    const now = t.snapshot('a', 40);
    assert.deepEqual(now.ranks, ['Current Rank', 'Keeper of the Gate']);
});


test('historical Timeline uses dated rank definition snapshots', () => {
    const t = make({
        currentYear: 40,
        ranks: [{ id: 'rank', name: 'Current Rank', definitionHistory: [
            { effectiveYear: 10, snapshot: { name: 'Old Rank' } },
            { effectiveYear: 25, snapshot: { name: 'Revised Rank' } }
        ] }],
        characters: [{ id: 'a', name: 'Ada', birthYear: 1, rankAssignments: [
            { rankId: 'rank', assignedYear: 12 }
        ] }]
    });
    assert.deepEqual(t.snapshot('a', 20).ranks, ['Old Rank']);
    assert.deepEqual(t.snapshot('a', 30).ranks, ['Revised Rank']);
    assert.deepEqual(t.snapshot('a', 40).ranks, ['Current Rank']);
});

test('settlement facility posts appear as jobs and events, named for the world era', () => {
    const definitions = { window: {} };
    vm.runInNewContext(fs.readFileSync(path.join(__dirname, '..', 'js', 'settlement',
        'settlement-feature-definitions.js'), 'utf8'), definitions);
    const data = world();
    data.settlementEra = 'modern';
    data.settlementData = { town: { facilityStaff: [{ id: 's', featureId: 'infirmary', characterId: 'a',
        title: 'Nurse', annualWage: 10, startYear: 30, endYear: 33 }] } };
    const history = TimelineData.create(data, { lifeState, isValidYear,
        facilityJobs: definitions.window.SettlementFeatureDefinitions.getFacilityJobs });

    assert.deepEqual(history.snapshot('a', 33).jobs, ['Nurse at the Hospital, Harbour']);
    assert.deepEqual(history.snapshot('a', 34).jobs, []);
    assert.ok(history.snapshot('a', 30).happened.some(e => e.title === 'Ada started as Nurse at the Hospital'));
});
