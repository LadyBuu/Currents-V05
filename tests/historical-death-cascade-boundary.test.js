'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');

function loadIntegrations(fixtures) {
    const source = fs.readFileSync(
        path.join(__dirname, '../js/relationships/relationship-integrations.js'),
        'utf8'
    );
    const calls = [];
    const records = new Map((fixtures.romance || []).map(item => [item.relationshipId, item.record]));
    const window = {
        RelationshipCommands: {
            setWidowed(id, year) { calls.push(['widowed', id, year]); return { success: true }; },
            end(id, year, reason) { calls.push(['end', id, year, reason]); return { success: true }; },
            update(id, patch) { calls.push(['update', id, patch.endYear]); const record = records.get(id); if (record) Object.assign(record, patch); return { success: true }; },
            remove() { return { success: true }; }
        },
        RomanceCommands: { endAllRomanticForCharacter() { throw new Error('Batch romance cleanup must not be used.'); } },
        RomanceQueries: { getActiveRomanticRelationships: () => fixtures.romance || [], getRomanticRelationships: () => fixtures.romance || [] },
        FriendshipCommands: {
            removeFriendship(a, b, options) { calls.push(['friendship', a, b, options.endYear]); return { success: true }; }
        },
        FriendshipQueries: { getFriendshipsForCharacter: () => fixtures.friendships || [] },
        RivalryCommands: {
            endRivalry(a, b, options) { calls.push(['rivalry', a, b, options.endYear]); return { success: true }; },
            endEnmity(a, b, options) { calls.push(['enmity', a, b, options.endYear]); return { success: true }; }
        },
        RivalryQueries: {
            getRivalries: () => fixtures.rivalries || [],
            getEnmities: () => fixtures.enmities || []
        },
        ProfessionalCommands: {
            endEmployment(a, b, options) { calls.push(['employment', a, b, options.endYear]); return { success: true }; },
            endMastership(a, b, options) { calls.push(['mastership', a, b, options.endYear]); return { success: true }; },
            removeGuildMembership(a, b, options) { calls.push(['guild', a, b, options.endYear]); return { success: true }; }
        },
        ProfessionalQueries: { getProfessionalRelationships: () => fixtures.professional || [] },
        AffairQueries: {},
        AffairCommands: {},
        RELATIONSHIP_ARCHETYPES: {
            CASUAL_DATING: 'casual_dating',
            ONE_NIGHT_STAND: 'one_night_stand',
            COMMITTED: 'committed',
            APPRENTICESHIP: 'apprenticeship',
            MASTERSHIP: 'mastership',
            EMPLOYMENT: 'employment',
            GUILD_MEMBERSHIP: 'guild_membership'
        },
        RELATIONSHIP_STATUS: { ONGOING: 'ongoing' },
        RelationshipQueries: { getById: id => records.get(id) || null },
        getCharacterById: id => ({ id, name: 'Test Character' }),
        getCharacters: () => [],
        logEvent() {},
        registerDeathHandler() {},
        registerDeleteHandler() {}
    };
    const context = { window, module: { exports: {} }, console, Object, Array, Date, Math };
    vm.runInNewContext(source, context, { filename: 'relationship-integrations.js' });
    return { integrations: window.RelationshipIntegrations, calls };
}

test('historical death cascade does not end relationships that start after death year', () => {
    const harness = loadIntegrations({
        romance: [
            { relationshipId: 'before-death', startYear: 1910, record: { id: 'before-death', type: 'committed' } },
            { relationshipId: 'after-death', startYear: 1921, record: { id: 'after-death', type: 'committed' } }
        ],
        friendships: [{ relationshipId: 'future-friendship', friendId: 'friend', startYear: 1921 }],
        rivalries: [{ relationshipId: 'future-rivalry', otherId: 'rival', startYear: 1922 }],
        enmities: [{ relationshipId: 'future-enmity', otherId: 'enemy', startYear: 1923 }],
        professional: [{ relationshipId: 'future-employment', participantA: 'c1', participantB: 'employer', otherId: 'employer', type: 'employment', startYear: 1924 }]
    });

    const result = harness.integrations.handleCharacterDeath('c1', { deathYear: 1920 });

    assert.equal(result.success, true);
    assert.deepEqual(harness.calls, [['widowed', 'before-death', 1920]]);
});


test('historical death cascade accepts numeric-string dates but preserves later relationships', () => {
    const harness = loadIntegrations({
        romance: [
            { relationshipId: 'legacy-before', startYear: '1910', record: { id: 'legacy-before', type: 'committed' } },
            { relationshipId: 'future-string', startYear: '1921', record: { id: 'future-string', type: 'committed' } },
            { relationshipId: 'malformed-start', startYear: 'unknown', record: { id: 'malformed-start', type: 'committed' } }
        ]
    });

    const result = harness.integrations.handleCharacterDeath('c1', { deathYear: 1920 });

    assert.equal(result.success, true);
    assert.deepEqual(harness.calls, [['widowed', 'legacy-before', 1920]]);
});

test('historical death cascade rejects invalid death years before mutating relationships', () => {
    const harness = loadIntegrations({
        romance: [{ relationshipId: 'relationship', startYear: 1910, record: { id: 'relationship', type: 'committed' } }],
        friendships: [{ relationshipId: 'friendship', friendId: 'friend', startYear: 1910 }]
    });

    for (const deathYear of [0, -1, 1920.5, '1920', NaN, Infinity]) {
        const result = harness.integrations.handleCharacterDeath('c1', { deathYear });
        assert.equal(result.success, false);
        assert.equal(result.code, 'INVALID_DEATH_YEAR');
    }
    assert.deepEqual(harness.calls, []);
});


test('corrected earlier death backdates only relationships previously ended by the death cascade', () => {
    const makeRecord = (id, type, endReason) => ({
        id, type, status: type === 'committed' ? 'widowed' : 'ended',
        startYear: 1910, endYear: 1930,
        metadata: { endReason }
    });
    const romanceRecord = makeRecord('romance-death-ended', 'committed', 'death_of_participant');
    const breakupRecord = makeRecord('romance-user-ended', 'committed', 'breakup');
    const friendshipRecord = makeRecord('friendship-death-ended', 'friendship', 'death_of_participant');
    const rivalryRecord = makeRecord('rivalry-death-ended', 'rivalry', 'death_of_participant');
    const enmityRecord = makeRecord('enmity-death-ended', 'enmity', 'death_of_participant');
    const records = [
        romanceRecord, breakupRecord, friendshipRecord, rivalryRecord, enmityRecord
    ];
    const harness = loadIntegrations({
        romance: [
            { relationshipId: romanceRecord.id, type: 'committed', status: 'widowed', startYear: 1910, endYear: 1930, record: romanceRecord },
            { relationshipId: breakupRecord.id, type: 'committed', status: 'ended', startYear: 1910, endYear: 1930, record: breakupRecord }
        ],
        friendships: [{
            relationshipId: friendshipRecord.id, friendId: 'friend', status: 'ended',
            startYear: 1910, endYear: 1930, record: friendshipRecord
        }],
        rivalries: [{
            relationshipId: rivalryRecord.id, otherId: 'rival', status: 'ended',
            startYear: 1910, endYear: 1930, record: rivalryRecord
        }],
        enmities: [{
            relationshipId: enmityRecord.id, otherId: 'enemy', status: 'ended',
            startYear: 1910, endYear: 1930, record: enmityRecord
        }]
    });
    // The test harness's relationship map is populated from romance fixtures;
    // add the other domain records to the same lookup used by the integration.
    records.slice(2).forEach(record => harness.calls.push(['fixture', record.id]));
    const originalGetById = harness.integrations;
    assert.ok(originalGetById);

    // Rebuild with all records available through RelationshipQueries.
    const source = fs.readFileSync(
        path.join(__dirname, '../js/relationships/relationship-integrations.js'), 'utf8'
    );
    const calls = [];
    const byId = new Map(records.map(record => [record.id, record]));
    const w = {
        RelationshipCommands: {
            setWidowed() { return { success: true }; },
            end() { return { success: true }; },
            update(id, patch) { calls.push([id, patch.endYear]); Object.assign(byId.get(id), patch); return { success: true }; }
        },
        RomanceQueries: { getActiveRomanticRelationships: () => [], getRomanticRelationships: () => [
            { relationshipId: romanceRecord.id, status: 'widowed', startYear: 1910, endYear: 1930 },
            { relationshipId: breakupRecord.id, status: 'ended', startYear: 1910, endYear: 1930 }
        ] },
        FriendshipQueries: { getFriendshipsForCharacter: () => [
            { relationshipId: friendshipRecord.id, friendId: 'friend', status: 'ended', startYear: 1910, endYear: 1930 }
        ] },
        FriendshipCommands: { removeFriendship() { return { success: true }; } },
        RivalryQueries: {
            getRivalries: () => [{ relationshipId: rivalryRecord.id, otherId: 'rival', status: 'ended', startYear: 1910, endYear: 1930 }],
            getEnmities: () => [{ relationshipId: enmityRecord.id, otherId: 'enemy', status: 'ended', startYear: 1910, endYear: 1930 }]
        },
        RivalryCommands: { endRivalry() { return { success: true }; }, endEnmity() { return { success: true }; } },
        ProfessionalQueries: { getProfessionalRelationships: () => [] },
        ProfessionalCommands: {},
        RelationshipQueries: { getById: id => byId.get(id) || null },
        RELATIONSHIP_ARCHETYPES: { COMMITTED: 'committed' },
        RELATIONSHIP_STATUS: { ONGOING: 'ongoing' },
        getCharacterById: id => ({ id }), getCharacters: () => [],
        logEvent() {}, registerDeathHandler() {}, registerDeleteHandler() {}
    };
    const context = { window: w, module: { exports: {} }, console, Object, Array, Date, Math };
    vm.runInNewContext(source, context);
    const result = w.RelationshipIntegrations.handleCharacterDeath('c1', { deathYear: 1920 });
    assert.equal(result.success, true);
    assert.deepEqual(calls, [
        ['romance-death-ended', 1920],
        ['friendship-death-ended', 1920],
        ['rivalry-death-ended', 1920],
        ['enmity-death-ended', 1920]
    ]);
    assert.equal(breakupRecord.endYear, 1930);
    assert.equal(breakupRecord.metadata.endReason, 'breakup');
});
