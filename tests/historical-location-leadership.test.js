'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const vm = require('node:vm');
const path = require('node:path');

function loadQueries(place) {
    const window = {
        LocationState: {
            getPlaceById: id => id === place.id ? place : null,
            getAllPlaceIds: () => [place.id],
            getPlacesByParentId: () => []
        },
        CharacterQueries: {
            getAllCharacters: () => [],
            getCharacterById: () => null,
            getCurrentLocationId: () => null,
            getMoveHistory: () => []
        }
    };
    const context = { window, module: { exports: {} }, console };
    vm.runInNewContext(
        fs.readFileSync(path.join(__dirname, '..', 'js', 'location', 'location-queries.js'), 'utf8'),
        context,
        { filename: 'location-queries.js' }
    );
    return window.LocationQueries;
}

test('location leadership is projected from dated assignments for the selected year', () => {
    const place = {
        id: 'town',
        leaderAssignments: [
            { id: 'leader-1', characterId: 'old', startYear: 1900, endYear: 1910, isActive: false },
            { id: 'leader-2', characterId: 'current-in-1919', startYear: 1911, endYear: 1920, isActive: false },
            { id: 'leader-3', characterId: 'future', startYear: 1921, endYear: null, isActive: true },
            { id: 'leader-4', characterId: 'malformed', startYear: 1915, endYear: 1910, isActive: false }
        ]
    };
    const queries = loadQueries(place);
    const current = queries.getLeaderAtYear('town', 1919);
    assert.equal(current.characterId, 'current-in-1919');
    assert.equal(current.isActive, true);
    assert.equal(current.endYear, null, 'future end date is hidden in the snapshot');
    assert.equal(current.snapshotYear, 1919);
    const history = queries.getLeaderHistoryAtYear('town', 1919);
    assert.deepEqual(Array.from(history, item => item.characterId), ['current-in-1919', 'old']);
    assert.equal(history.some(item => item.characterId === 'malformed'), false);
    assert.equal(history[1].isActive, false);
    assert.equal(queries.getLeaderAtYear('town', 1921).characterId, 'future');
    assert.equal(queries.getLeaderAtYear('town', 1900.5), null);
    assert.equal(place.leaderAssignments[1].endYear, 1920);
});

test('historical location leadership omits undated legacy assignments', () => {
    const place = {
        id: 'town',
        leaderAssignments: [
            { id: 'legacy', characterId: 'unknown-start', endYear: null, isActive: true },
            { id: 'dated', characterId: 'dated-start', startYear: 1910, endYear: null, isActive: true }
        ]
    };
    const queries = loadQueries(place);
    assert.equal(queries.getLeaderAtYear('town', 1919).characterId, 'dated-start');
    assert.deepEqual(
        Array.from(queries.getLeaderHistoryAtYear('town', 1919), item => item.characterId),
        ['dated-start']
    );
    assert.equal(place.leaderAssignments[0].startYear, undefined);
});
