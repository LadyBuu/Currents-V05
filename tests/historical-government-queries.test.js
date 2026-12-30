'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const vm = require('node:vm');
const path = require('node:path');

function loadQueries(pairs) {
    const window = {
        GovernmentConstants: { GENDER_EITHER: 'either' },
        GovernmentState: {
            getAssignmentsByCharacterId: () => pairs,
            getPositionById: () => null
        },
        GovernmentRules: {},
        CharacterQueries: { getCharacterFacts: () => null },
        LocationQueries: {},
        RankQueries: { getRankSummary: () => null },
        SettlementQueries: {},
        SettlementProsperityQueries: {}
    };
    const context = { window, module: { exports: {} }, console };
    vm.runInNewContext(
        fs.readFileSync(path.join(__dirname, '..', 'js', 'government', 'government-queries.js'), 'utf8'),
        context,
        { filename: 'government-queries.js' }
    );
    return window.GovernmentQueries;
}

test('government appointments resolve historically after a later death ended the current assignment', () => {
    const assignment = { id: 'office-1', characterId: 'c1', characterName: 'Ada', startYear: 1910, endYear: 1920, endReason: 'death' };
    const queries = loadQueries([{ departmentId: 'dept-1', assignment }]);
    const historical = queries.getAssignmentsForCharacterAtYear('c1', 1919);
    assert.equal(historical.length, 1);
    assert.equal(historical[0].isActive, true);
    assert.equal(historical[0].snapshotYear, 1919);
    assert.equal(queries.getAssignmentsForCharacterAtYear('c1', 1921).length, 0);
    assert.equal(queries.getAssignmentsForCharacterAtYear('c1', 1910.5).length, 0);
    assert.equal(assignment.endYear, 1920);
});
