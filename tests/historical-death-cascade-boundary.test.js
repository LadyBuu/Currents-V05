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
    const records = new Map(
        ['romance', 'friendships', 'rivalries', 'enmities', 'professional']
            .flatMap(key => (fixtures[key] || []).filter(item => item.record).map(item => [item.relationshipId, item.record]))
    );
    const window = {
        RelationshipCommands: {
            setWidowed(id, year, sourceEventId) { calls.push(sourceEventId ? ['widowed', id, year, sourceEventId] : ['widowed', id, year]); return { success: true }; },
            end(id, year, reason, sourceEventId) { calls.push(sourceEventId ? ['end', id, year, reason, sourceEventId] : ['end', id, year, reason]); return { success: true }; },
            update(id, patch) { calls.push(['update', id, patch.endYear]); const record = records.get(id); if (record) Object.assign(record, patch); return { success: true }; },
            remove() { return { success: true }; }
        },
        RomanceCommands: { endAllRomanticForCharacter() { throw new Error('Batch romance cleanup must not be used.'); } },
        RomanceQueries: { getActiveRomanticRelationships: () => fixtures.romance || [], getRomanticRelationships: () => fixtures.romance || [] },
        FriendshipCommands: {
            removeFriendship(a, b, options) { calls.push(options.sourceEventId ? ['friendship', a, b, options.endYear, options.sourceEventId] : ['friendship', a, b, options.endYear]); return { success: true }; }
        },
        FriendshipQueries: { getFriendshipsForCharacter: () => fixtures.friendships || [] },
        RivalryCommands: {
            endRivalry(a, b, options) { calls.push(options.sourceEventId ? ['rivalry', a, b, options.endYear, options.sourceEventId] : ['rivalry', a, b, options.endYear]); return { success: true }; },
            endEnmity(a, b, options) { calls.push(options.sourceEventId ? ['enmity', a, b, options.endYear, options.sourceEventId] : ['enmity', a, b, options.endYear]); return { success: true }; }
        },
        RivalryQueries: {
            getRivalries: () => fixtures.rivalries || [],
            getEnmities: () => fixtures.enmities || []
        },
        ProfessionalCommands: {
            endEmployment(a, b, options) { calls.push(options.sourceEventId ? ['employment', a, b, options.endYear, options.sourceEventId] : ['employment', a, b, options.endYear]); return { success: true }; },
            endMastership(a, b, options) { calls.push(options.sourceEventId ? ['mastership', a, b, options.endYear, options.sourceEventId] : ['mastership', a, b, options.endYear]); return { success: true }; },
            removeGuildMembership(a, b, options) { calls.push(options.sourceEventId ? ['guild', a, b, options.endYear, options.sourceEventId] : ['guild', a, b, options.endYear]); return { success: true }; }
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
        RELATIONSHIP_STATUS: { ONGOING: 'ongoing', WIDOWED: 'widowed' },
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

    for (const deathYear of [1920.5, '1920', NaN, Infinity, -10001, 10000]) {
        const result = harness.integrations.handleCharacterDeath('c1', { deathYear });
        assert.equal(result.success, false);
        assert.equal(result.code, 'INVALID_DEATH_YEAR');
    }
    assert.deepEqual(harness.calls, []);
});


test('corrected earlier death backdates only relationships previously ended by the death cascade', () => {
    const makeRecord = (id, type, endReason) => ({
        id, type, status: type === 'committed' ? 'widowed' : 'ended',
        startYear: 1910, endYear: 1930, metadata: { endReason }
    });
    const romance = makeRecord('romance-death-ended', 'committed', 'death_of_partner');
    const breakup = makeRecord('romance-user-ended', 'committed', 'breakup');
    const friendship = makeRecord('friendship-death-ended', 'friendship', 'death_of_participant');
    const rivalry = makeRecord('rivalry-death-ended', 'rivalry', 'death_of_participant');
    const enmity = makeRecord('enmity-death-ended', 'enmity', 'death_of_participant');
    const harness = loadIntegrations({
        romance: [
            { relationshipId: romance.id, type: 'committed', status: 'widowed', startYear: 1910, endYear: 1930, record: romance },
            { relationshipId: breakup.id, type: 'committed', status: 'ended', startYear: 1910, endYear: 1930, record: breakup }
        ],
        friendships: [{
            relationshipId: friendship.id, friendId: 'friend', status: 'ended',
            startYear: 1910, endYear: 1930, record: friendship
        }],
        rivalries: [{
            relationshipId: rivalry.id, otherId: 'rival', status: 'ended',
            startYear: 1910, endYear: 1930, record: rivalry
        }],
        enmities: [{
            relationshipId: enmity.id, otherId: 'enemy', status: 'ended',
            startYear: 1910, endYear: 1930, record: enmity
        }]
    });

    const result = harness.integrations.handleCharacterDeath('c1', { deathYear: 1920 });

    assert.equal(result.success, true);
    assert.deepEqual(harness.calls, [
        ['update', romance.id, 1920],
        ['update', friendship.id, 1920],
        ['update', rivalry.id, 1920],
        ['update', enmity.id, 1920]
    ]);
    assert.equal(breakup.endYear, 1930);
    assert.equal(breakup.metadata.endReason, 'breakup');
});


test('source-keyed relationship death correction only backdates the matching life-event consequence', () => {
    const makeRecord = (id, type, endReason, endSourceEventId) => ({
        id, type, status: type === 'committed' ? 'widowed' : 'ended',
        startYear: 1910, endYear: 1930,
        metadata: Object.assign({ endReason }, endSourceEventId ? { endSourceEventId } : {})
    });
    const matching = makeRecord('matching', 'friendship', 'death_of_participant', 'death:c1:life-1');
    const otherLife = makeRecord('other-life', 'friendship', 'death_of_participant', 'death:c1:life-2');
    const legacy = makeRecord('legacy', 'friendship', 'death_of_participant', null);
    const harness = loadIntegrations({
        friendships: [
            { relationshipId: matching.id, friendId: 'friend-1', status: 'ended', startYear: 1910, endYear: 1930, record: matching },
            { relationshipId: otherLife.id, friendId: 'friend-2', status: 'ended', startYear: 1910, endYear: 1930, record: otherLife },
            { relationshipId: legacy.id, friendId: 'friend-3', status: 'ended', startYear: 1910, endYear: 1930, record: legacy }
        ]
    });
    const result = harness.integrations.handleCharacterDeath('c1', {
        deathYear: 1920, sourceEventId: 'death:c1:life-1'
    });
    assert.equal(result.success, true);
    assert.deepEqual(harness.calls, [['update', matching.id, 1920]]);
    assert.equal(matching.endYear, 1920);
    assert.equal(otherLife.endYear, 1930);
    assert.equal(legacy.endYear, 1930);
});

test('new relationship death endings receive and persist their source identity', () => {
    const active = { id: 'romance-active', type: 'committed', status: 'ongoing', startYear: 1910, metadata: { institution: 'marriage' } };
    const harness = loadIntegrations({
        romance: [{ relationshipId: active.id, type: 'committed', status: 'ongoing', startYear: 1910, record: active }]
    });
    const result = harness.integrations.handleCharacterDeath('c1', {
        deathYear: 1920, sourceEventId: 'death:c1:life-1'
    });
    assert.equal(result.success, true);
    assert.deepEqual(harness.calls, [['widowed', active.id, 1920, 'death:c1:life-1']]);
});


test('source-keyed death identity is forwarded to friendship, rivalry and professional endings', () => {
    const friendship = { id: 'friendship-active', type: 'friendship', status: 'ongoing', startYear: 1910 };
    const rivalry = { id: 'rivalry-active', type: 'rivalry', status: 'ongoing', startYear: 1910 };
    const enmity = { id: 'enmity-active', type: 'enmity', status: 'ongoing', startYear: 1910 };
    const employment = { id: 'employment-active', type: 'employment', status: 'ongoing', startYear: 1910 };
    const mastership = { id: 'mastership-active', type: 'mastership', status: 'ongoing', startYear: 1910 };
    const guild = { id: 'guild-active', type: 'guild_membership', status: 'ongoing', startYear: 1910 };
    const harness = loadIntegrations({
        friendships: [{ relationshipId: friendship.id, friendId: 'friend', status: 'ongoing', startYear: 1910, record: friendship }],
        rivalries: [{ relationshipId: rivalry.id, otherId: 'rival', status: 'ongoing', startYear: 1910, record: rivalry }],
        enmities: [{ relationshipId: enmity.id, otherId: 'enemy', status: 'ongoing', startYear: 1910, record: enmity }],
        professional: [
            { relationshipId: employment.id, participantA: 'c1', participantB: 'employer', otherId: 'employer', type: 'employment', status: 'ongoing', startYear: 1910, record: employment },
            { relationshipId: mastership.id, participantA: 'c1', participantB: 'master', otherId: 'master', type: 'mastership', status: 'ongoing', startYear: 1910, record: mastership },
            { relationshipId: guild.id, participantA: 'c1', participantB: 'guild', otherId: 'guild', type: 'guild_membership', status: 'ongoing', startYear: 1910, record: guild }
        ]
    });
    const result = harness.integrations.handleCharacterDeath('c1', {
        deathYear: 1920, sourceEventId: 'death:c1:life-1'
    });
    assert.equal(result.success, true);
    assert.deepEqual(harness.calls, [
        ['friendship', 'c1', 'friend', 1920, 'death:c1:life-1'],
        ['rivalry', 'c1', 'rival', 1920, 'death:c1:life-1'],
        ['enmity', 'c1', 'enemy', 1920, 'death:c1:life-1'],
        ['employment', 'c1', 'employer', 1920, 'death:c1:life-1'],
        ['mastership', 'c1', 'master', 1920, 'death:c1:life-1'],
        ['guild', 'c1', 'guild', 1920, 'death:c1:life-1']
    ]);
});


test('relationship commands persist death source identity without discarding existing metadata', () => {
    const source = fs.readFileSync(
        path.join(__dirname, '../js/relationships/relationship-commands.js'),
        'utf8'
    );
    assert.match(source, /Object\.assign\(\{\}, current\.metadata \|\| \{\}\)/);
    assert.match(source, /endMetadata\.endSourceEventId = sourceEventId/);
    assert.match(source, /widowMetadata\.endSourceEventId = sourceEventId/);
    assert.match(source, /function end\(id, endYear, reason, sourceEventId\)/);
    assert.match(source, /function setWidowed\(id, endYear, sourceEventId\)/);
});

test('relationship death correction rejects a malformed source identity before writes', () => {
    const harness = loadIntegrations({
        romance: [{ relationshipId: 'active', startYear: 1910, record: { id: 'active', type: 'committed' } }]
    });
    const result = harness.integrations.handleCharacterDeath('c1', {
        deathYear: 1920, sourceEventId: '   '
    });
    assert.equal(result.success, false);
    assert.equal(result.code, 'INVALID_SOURCE_EVENT_ID');
    assert.equal(harness.calls.length, 0);
});


test('legacy relationship death retries never rewrite consequences owned by a keyed death event', () => {
    const keyed = { id: 'keyed', type: 'friendship', status: 'ended', startYear: 1910, endYear: 1930, metadata: { endReason: 'death_of_participant', endSourceEventId: 'death:c1:life-1' } };
    const legacy = { id: 'legacy', type: 'friendship', status: 'ended', startYear: 1910, endYear: 1930, metadata: { endReason: 'death_of_participant' } };
    const harness = loadIntegrations({
        friendships: [
            { relationshipId: keyed.id, friendId: 'friend-1', status: 'ended', startYear: 1910, endYear: 1930, record: keyed },
            { relationshipId: legacy.id, friendId: 'friend-2', status: 'ended', startYear: 1910, endYear: 1930, record: legacy }
        ]
    });
    const result = harness.integrations.handleCharacterDeath('c1', { deathYear: 1920 });
    assert.equal(result.success, true);
    assert.deepEqual(harness.calls, [['update', legacy.id, 1920]]);
    assert.equal(keyed.endYear, 1930);
    assert.equal(legacy.endYear, 1920);
});
