'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const vm = require('node:vm');
const path = require('node:path');

function loadQueries(records) {
    const window = {
        RelationshipQueries: {
            getForCharacter: (id, options) => records.filter(record =>
                (record.participantA === id || record.participantB === id) && record.type === options.type
            ),
            getBetweenOfType: (a, b, type) => records.filter(record =>
                record.type === type && [record.participantA, record.participantB].includes(a) &&
                [record.participantA, record.participantB].includes(b)
            )
        },
        ProfessionalRules: { skillTier: () => null },
        CharacterCommands: { getProfession: () => null },
        RELATIONSHIP_ARCHETYPES: {
            APPRENTICESHIP: 'apprenticeship', MASTERSHIP: 'mastership',
            EMPLOYMENT: 'employment', GUILD_MEMBERSHIP: 'guild_membership'
        },
        RELATIONSHIP_STATUS: { ONGOING: 'ongoing', ENDED: 'ended' }
    };
    const context = { window, module: { exports: {} }, console };
    vm.runInNewContext(
        fs.readFileSync(path.join(__dirname, '..', 'js', 'relationships', 'professional-queries.js'), 'utf8'),
        context,
        { filename: 'professional-queries.js' }
    );
    return window.ProfessionalQueries;
}

test('professional relationships resolve against historical intervals, not current status', () => {
    const records = [
        { id: 'old-job', type: 'employment', participantA: 'employer', participantB: 'worker', startYear: 1910, endYear: 1920, status: 'ended' },
        { id: 'future-job', type: 'employment', participantA: 'employer', participantB: 'future-worker', startYear: 1922, endYear: null, status: 'ongoing' },
        { id: 'open-apprenticeship', type: 'apprenticeship', participantA: 'master', participantB: 'worker', startYear: null, endYear: null, status: 'ongoing' }
    ];
    const queries = loadQueries(records);
    const historical = queries.getProfessionalRelationshipsAtYear('worker', 1919);
    assert.deepEqual(Array.from(historical, item => item.relationshipId), ['open-apprenticeship', 'old-job']);
    assert.ok(historical.every(item => item.status === 'ongoing'));
    assert.deepEqual(Array.from(queries.getProfessionalRelationshipsAtYear('worker', 1921), item => item.relationshipId), ['open-apprenticeship']);
    assert.deepEqual(Array.from(queries.getProfessionalRelationshipsBetweenAtYear('employer', 'worker', 1919), item => item.relationshipId), ['old-job']);
    assert.equal(queries.getProfessionalRelationshipsAtYear('worker', 1919.5).length, 0);
    assert.equal(records[0].status, 'ended');
});
