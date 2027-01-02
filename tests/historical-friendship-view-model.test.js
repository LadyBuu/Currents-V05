'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const vm = require('node:vm');
const path = require('node:path');

function loadFriendshipViewModels(currentYear, projectionUnavailableFor, projectionApiAvailable) {
    const subject = { id: 'subject', name: 'Subject', isDeceased: false };
    const friend = { id: 'friend', name: 'Friend', isDeceased: false };
    const records = [{
        relationshipId: 'friendship-1',
        friendId: 'friend',
        status: 'ended',
        startYear: 1910,
        endYear: 1920,
        strength: 80,
        tier: 'close_friend',
        notes: ''
    }];
    const window = {
        CharacterState: {},
        CharacterQueries: {
            getCharacterSummary: id => id === 'subject' ? subject : (id === 'friend' ? friend : null),
            getCharacterAtYear: projectionApiAvailable === false ? undefined : (id => id === projectionUnavailableFor ? null : (id === 'subject' ? subject : (id === 'friend' ? friend : null)))
        },
        CharacterCommands: {},
        FamilyQueries: {},
        ChildrenQueries: {},
        MortalityQueries: {},
        RomanceQueries: {},
        FriendshipQueries: {
            getFriendshipsForCharacter: (id, options) => records
                .filter(record => record.startYear <= options.year)
                .map(record => Object.assign({}, record, {
                    status: record.endYear >= options.year ? 'ongoing' : record.status,
                    endYear: record.endYear > options.year ? null : record.endYear
                })),
            getMutualFriends: (aId, bId, options) =>
                options && options.year === 1919 ? ['mutual-friend'] : [],
            // This deliberately represents the later/current state.
            getFriendshipStats: () => ({
                totalFriends: 0, averageStrength: null, earliestStartYear: null,
                strongestFriendId: null, strongestStrength: null,
                tierBreakdown: { acquaintance: 0, friend: 0, close_friend: 0, best_friend: 0, unknown: 0 }
            })
        },
        AffairQueries: {},
        RelationshipUI: {
            archetypeName: value => value,
            archetypeIcon: () => null,
            archetypeColor: () => null
        },
        escapeHtml: value => String(value),
        Icons: {},
        getCurrentYear: () => currentYear
    };
    const context = { window, module: { exports: {} }, console };
    vm.runInNewContext(
        fs.readFileSync(path.join(__dirname, '..', 'js', 'character', 'character-view-models.js'), 'utf8'),
        context
    );
    return window.CharacterViewModels;
}

test('friendship statistics reflect the selected year instead of current relationship flags', () => {
    const model = loadFriendshipViewModels(1919).buildFriendshipModel('subject');
    assert.equal(model.active.length, 1);
    assert.equal(model.former.length, 0);
    assert.equal(model.stats.totalFriends, 1);
    assert.equal(model.stats.averageStrength, 80);
    assert.equal(model.stats.earliestStartYear, 1910);
    assert.equal(model.stats.strongestFriendId, 'friend');
    assert.equal(model.stats.strongestStrength, 80);
    assert.equal(model.stats.tierBreakdown.close_friend, 1);
    assert.equal(model.active[0].mutualFriendCount, 1, 'mutual friends use the selected year');
});

test('friendship statistics stop counting a friendship after its effective end year', () => {
    const model = loadFriendshipViewModels(1921).buildFriendshipModel('subject');
    assert.equal(model.active.length, 0);
    assert.equal(model.former.length, 1);
    assert.equal(model.stats.totalFriends, 0);
    assert.equal(model.stats.averageStrength, null);
    assert.equal(model.stats.strongestFriendId, null);
    assert.equal(model.stats.strongestStrength, null);
    assert.equal(model.former[0].mutualFriendCount, 0, 'later/current mutual links do not leak into the past snapshot');
});

test('friendship model fails closed when the selected-year subject projection is unavailable', () => {
    const models = loadFriendshipViewModels(1919, 'subject');
    assert.equal(models.buildFriendshipModel('subject'), null);
});

test('friendship enrichment does not fall back to a current friend summary', () => {
    const model = loadFriendshipViewModels(1919, 'friend').buildFriendshipModel('subject');
    assert.equal(model.active.length, 0);
    assert.equal(model.former.length, 0);
});

test('friendship model does not fall back when selected-year projection API is missing', () => {
    const models = loadFriendshipViewModels(1919, null, false);
    assert.equal(models.buildFriendshipModel('subject'), null);
});

test('character-friendship-tab.js explains when selected-year character data is unavailable', () => {
    const source = fs.readFileSync(
        path.join(__dirname, '..', 'js', 'tabs', 'character-friendship-tab.js'),
        'utf8'
    );

    assert.match(source,
        /Character or its selected-year projection could not be loaded\. Current character data was not substituted\./,
        'the UI must not imply that missing historical data is an ordinary missing character');
});
