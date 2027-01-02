'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const vm = require('node:vm');
const path = require('node:path');

function loadFriendshipQueries(records) {
    const byId = new Map(records.map(record => [record.id, record]));
    const window = {
        RelationshipState: {
            idsForCharacter: id => records.filter(record =>
                record.participantA === id || record.participantB === id).map(record => record.id),
            getRecordCopy: id => byId.has(id) ? JSON.parse(JSON.stringify(byId.get(id))) : null,
            hasId: id => byId.has(id),
            idsForPair: (a, b) => records.filter(record =>
                [record.participantA, record.participantB].includes(a)
                && [record.participantA, record.participantB].includes(b)).map(record => record.id),
            idsForType: type => records.filter(record => record.type === type).map(record => record.id),
            all: () => JSON.parse(JSON.stringify(records)),
            allIds: () => records.map(record => record.id)
        },
        RELATIONSHIP_STATUS: { ONGOING: 'ongoing', ENDED: 'ended', WIDOWED: 'widowed' },
        RELATIONSHIP_TYPES: {},
        RELATIONSHIP_ARCHETYPES: { FRIENDSHIP: 'friendship' },
        FriendshipRules: {
            TIER_UNKNOWN: 'unknown',
            strengthTier: () => 'friend'
        }
    };
    const context = { window, console, module: { exports: {} } };
    const run = file => vm.runInNewContext(
        fs.readFileSync(path.join(__dirname, '..', 'js', 'relationships', file), 'utf8'),
        context,
        { filename: file }
    );
    run('relationship-queries.js');
    run('friendship-queries.js');
    return window.FriendshipQueries;
}

test('mutual friends are resolved against the requested historical year', () => {
    const queries = loadFriendshipQueries([
        { id: 'subject-friend', type: 'friendship', participantA: 'subject', participantB: 'friend',
            startYear: 1900, endYear: null, status: 'ongoing', metadata: { strength: 70 } },
        { id: 'subject-mutual', type: 'friendship', participantA: 'subject', participantB: 'mutual',
            startYear: 1900, endYear: 1915, status: 'ended', metadata: { strength: 60 } },
        { id: 'friend-mutual', type: 'friendship', participantA: 'friend', participantB: 'mutual',
            startYear: 1900, endYear: null, status: 'ongoing', metadata: { strength: 60 } }
    ]);

    assert.deepEqual(Array.from(queries.getMutualFriends('subject', 'friend', { year: 1912 })), ['mutual']);
    assert.deepEqual(Array.from(queries.getMutualFriends('subject', 'friend', { year: 1916 })), []);
});

test('mutual friend queries retain current-state behaviour when no year is supplied', () => {
    const queries = loadFriendshipQueries([
        { id: 'subject-friend', type: 'friendship', participantA: 'subject', participantB: 'friend',
            startYear: 1900, endYear: null, status: 'ongoing', metadata: { strength: 70 } },
        { id: 'subject-mutual', type: 'friendship', participantA: 'subject', participantB: 'mutual',
            startYear: 1900, endYear: 1915, status: 'ended', metadata: { strength: 60 } },
        { id: 'friend-mutual', type: 'friendship', participantA: 'friend', participantB: 'mutual',
            startYear: 1900, endYear: null, status: 'ongoing', metadata: { strength: 60 } }
    ]);

    assert.deepEqual(Array.from(queries.getMutualFriends('subject', 'friend')), []);
});
