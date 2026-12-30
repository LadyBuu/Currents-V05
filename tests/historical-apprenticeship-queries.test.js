'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const vm = require('node:vm');
const path = require('node:path');

function loadQueries(records) {
    const window = {
        RELATIONSHIP_ARCHETYPES: { APPRENTICESHIP: 'apprenticeship' },
        RELATIONSHIP_STATUS: { ONGOING: 'ongoing', ENDED: 'ended' },
        RelationshipQueries: {
            getByType: type => records.filter(record => record.type === type),
            getForCharacter: (id, options) => records.filter(record =>
                record.type === options.type &&
                (record.participantA === id || record.participantB === id)
            ),
            getBetweenOfType: () => [],
            getById: id => records.find(record => record.id === id) || null
        },
        CharacterCommands: { getProfession: () => ({ skillLevel: 42, specs: [] }), getProfessions: () => [] },
        RoleState: { getRole: id => ({ id, name: 'Carpenter' }) },
        ApprenticeshipRules: { getStageForSkill: () => ({ id: 'learner', name: 'Learner', minLevel: 0, maxLevel: 50 }) },
        getCharacterById: id => ({ id, name: id, surname: 'Person' }),
        getCurrentYear: () => 2025
    };
    const context = { window, module: { exports: {} }, console };
    vm.runInNewContext(
        fs.readFileSync(path.join(__dirname, '..', 'js', 'apprenticeship', 'apprenticeship-queries.js'), 'utf8'),
        context,
        { filename: 'apprenticeship-queries.js' }
    );
    return window.ApprenticeshipQueries;
}

test('apprenticeships resolve against selected year without changing canonical records', () => {
    const records = [
        { id: 'ended-later', type: 'apprenticeship', participantA: 'master', participantB: 'apprentice', startYear: 1910, endYear: 1920, status: 'ended', metadata: { roleId: 'carpentry' } },
        { id: 'future', type: 'apprenticeship', participantA: 'master', participantB: 'future', startYear: 1922, endYear: null, status: 'ongoing', metadata: { roleId: 'carpentry' } },
        { id: 'already-ended', type: 'apprenticeship', participantA: 'master', participantB: 'former', startYear: 1900, endYear: 1918, status: 'ended', metadata: { roleId: 'carpentry' } }
    ];
    const queries = loadQueries(records);
    const before = queries.getAllApprenticeshipsAtYear(1919);
    assert.deepEqual(Array.from(before, item => item.id), ['ended-later', 'already-ended']);
    assert.equal(before[0].status, 'ongoing');
    assert.equal(before[0].endYear, null);
    assert.equal(before[0].durationYears, 9);

    const atEndYear = queries.getAllApprenticeshipsAtYear(1920);
    assert.equal(atEndYear[0].status, 'ongoing');
    assert.equal(atEndYear[0].endYear, 1920);

    const after = queries.getAllApprenticeshipsAtYear(1921);
    assert.equal(after[0].status, 'ended');
    assert.equal(after[0].endYear, 1920);
    assert.equal(queries.getAllApprenticeshipsAtYear(1921.5).length, 0);
    assert.equal(records[0].status, 'ended');
    assert.equal(records[0].endYear, 1920);
});
