'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');

global.window = global;
global.RELATIONSHIP_ARCHETYPES = { APPRENTICESHIP: 'apprenticeship' };
global.RELATIONSHIP_STATUS = { ONGOING: 'ongoing', ENDED: 'ended' };

const relationship = {
    id: 'apprenticeship-1',
    type: 'apprenticeship',
    participantA: 'master-1',
    participantB: 'apprentice-1',
    startYear: 1910,
    endYear: 1925,
    status: 'ended',
    metadata: { roleId: 'role-1', roleName: 'Carpenter' }
};

global.RelationshipQueries = {
    getByType: () => [relationship],
    getBetweenOfType: () => [relationship],
    getById: () => relationship,
    getForCharacter: () => [relationship]
};
global.CharacterCommands = {
    getProfession: () => ({
        id: 'role-1', skillLevel: 90, specs: ['Modern technique']
    }),
    getProfessionAtYear: (_characterId, _roleId, year) => {
        if (year === 1919) {
            return {
                profession: { id: 'role-1', skillLevel: 90, specs: ['Modern technique'] },
                skillLevel: 15,
                historicalSkillUnknown: false
            };
        }
        return {
            profession: { id: 'role-1', skillLevel: 90, specs: ['Modern technique'] },
            skillLevel: null,
            historicalSkillUnknown: true
        };
    },
    getProfessions: () => []
};
global.RoleState = {
    getRole: () => ({ id: 'role-1', name: 'Carpenter' })
};
global.ApprenticeshipRules = {
    getStageForSkill: skill => ({
        id: skill < 25 ? 'novice' : 'expert',
        name: skill < 25 ? 'Novice' : 'Expert',
        minLevel: skill < 25 ? 0 : 75,
        maxLevel: skill < 25 ? 24 : 100
    })
};
global.getCharacterById = id => ({ id, name: id, surname: '' });
global.getCurrentYear = () => 1930;
global.TEACHING_CONSTANTS = { MIN_MASTER_SKILL: 70 };

const queries = require('../js/apprenticeship/apprenticeship-queries.js');

test('historical apprenticeship projection uses profession skill from the selected year', () => {
    const [projection] = queries.getAllApprenticeshipsAtYear(1919);
    assert.equal(projection.status, 'ongoing');
    assert.equal(projection.skillLevel, 15);
    assert.equal(projection.stage.id, 'novice');
    assert.equal(projection.historicalSkillUnknown, false);
});

test('unknown historical apprenticeship skill is not presented as zero or current skill', () => {
    const [projection] = queries.getAllApprenticeshipsAtYear(1909);
    assert.equal(projection.skillLevel, null);
    assert.equal(projection.stage, null);
    assert.equal(projection.historicalSkillUnknown, true);
});

test('ordinary apprenticeship reads retain the current profession projection', () => {
    const projection = queries.projectApprenticeship(relationship);
    assert.equal(projection.skillLevel, 90);
    assert.equal(projection.stage.id, 'expert');
    assert.equal(projection.historicalSkillUnknown, false);
});
