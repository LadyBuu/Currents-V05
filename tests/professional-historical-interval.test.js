'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');

global.window = global;
global.RELATIONSHIP_ARCHETYPES = {
    APPRENTICESHIP: 'apprenticeship',
    MASTERSHIP: 'mastership',
    EMPLOYMENT: 'employment',
    GUILD_MEMBERSHIP: 'guild_membership'
};
global.RELATIONSHIP_STATUS = { ONGOING: 'ongoing', ENDED: 'ended' };

const records = [
    { id: 'dated', type: 'employment', participantA: 'employer', participantB: 'employee',
        startYear: 1910, endYear: 1920, status: 'ended', metadata: {} },
    { id: 'future', type: 'employment', participantA: 'employer', participantB: 'employee-2',
        startYear: 1921, status: 'ongoing', metadata: {} },
    { id: 'legacy', type: 'employment', participantA: 'employer', participantB: 'employee-3',
        status: 'ongoing', metadata: {} },
    { id: 'malformed', type: 'employment', participantA: 'employer', participantB: 'employee-4',
        startYear: 1900, endYear: 'unknown', status: 'ended', metadata: {} },
    { id: 'open', type: 'employment', participantA: 'employer', participantB: 'employee-5',
        startYear: 1915, status: 'ongoing', metadata: {} }
];

global.RelationshipQueries = {
    getForCharacter: (id, options) => records.filter(record =>
        record.type === options.type &&
        (record.participantA === id || record.participantB === id)),
    getBetweenOfType: (a, b, type) => records.filter(record =>
        record.type === type &&
        ((record.participantA === a && record.participantB === b) ||
         (record.participantA === b && record.participantB === a)))
};
global.ProfessionalRules = {};
global.CharacterCommands = { getProfession: () => null };

const queries = require('../js/relationships/professional-queries.js');

test('historical professional projection requires a valid dated interval start', () => {
    const result = queries.getProfessionalRelationshipsAtYear('employer', 1918);
    assert.deepEqual(result.map(record => record.relationshipId), ['dated', 'open']);
    assert.ok(result.every(record => record.status === 'ongoing'));
});

test('historical professional projection excludes future and malformed intervals', () => {
    const result = queries.getProfessionalRelationshipsAtYear('employer', 1922);
    assert.deepEqual(result.map(record => record.relationshipId), ['future', 'open']);
});

test('historical interval reads do not mutate source relationship records', () => {
    const before = records.map(record => record.status);
    queries.getProfessionalRelationshipsAtYear('employer', 1918);
    assert.deepEqual(records.map(record => record.status), before);
});

test('between-participant historical projection applies the same interval validation', () => {
    const result = queries.getProfessionalRelationshipsBetweenAtYear(
        'employer', 'employee-3', 1918
    );
    assert.deepEqual(result, []);
});
