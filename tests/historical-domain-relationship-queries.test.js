'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const vm = require('node:vm');
const path = require('node:path');

function loadDomainQueries(records) {
    const inYear = (record, year) =>
        !(typeof record.startYear === 'number' && record.startYear > year) &&
        !(typeof record.endYear === 'number' && record.endYear < year);
    const RQ = {
        getForCharacter: (id, options) => records.filter(record =>
            (record.participantA === id || record.participantB === id) &&
            (!options || !options.type || record.type === options.type) &&
            (!options || options.year == null || inYear(record, options.year)) &&
            (!options || !options.activeOnly || record.status === 'ongoing')
        ),
        getBetween: (a, b, options) => records.filter(record =>
            [record.participantA, record.participantB].includes(a) &&
            [record.participantA, record.participantB].includes(b) &&
            (!options || options.year == null || inYear(record, options.year))
        ),
        getBetweenOfType: () => [], getActiveBetweenOfType: () => [],
        getActiveForCharacter: id => records.filter(r =>
            (r.participantA === id || r.participantB === id) && r.status === 'ongoing'),
        getActiveBetweenOfType: () => [], getActiveBetween: () => [],
        getBetweenOfType: () => [], getById: () => null
    };
    const window = {
        RelationshipQueries: RQ,
        FriendshipRules: { TIER_UNKNOWN: 'unknown', strengthTier: () => 'friend' },
        RomanceRules: {},
        RELATIONSHIP_ATTRIBUTES: {
            MARRIED: 'married', HANDFASTED: 'handfasted', CIVIL_UNION: 'civil_union',
            ENGAGED: 'engaged', COHABITING: 'cohabiting', SECRET: 'secret',
            POLYAMOROUS: 'polyamorous', SCANDALOUS: 'scandalous'
        },
        RELATIONSHIP_ARCHETYPES: {
            FRIENDSHIP: 'friendship', CASUAL_DATING: 'casual_dating',
            ONE_NIGHT_STAND: 'one_night_stand', COMMITTED: 'committed'
        },
        RELATIONSHIP_STATUS: { ONGOING: 'ongoing', ENDED: 'ended', WIDOWED: 'widowed' }
    };
    const context = { window, module: { exports: {} }, console };
    for (const file of ['friendship-queries.js', 'romance-queries.js']) {
        vm.runInNewContext(
            fs.readFileSync(path.join(__dirname, '..', 'js', 'relationships', file), 'utf8'),
            context,
            { filename: file }
        );
    }
    return { friendship: window.FriendshipQueries, romance: window.RomanceQueries };
}

test('friendship and romance projections use the selected historical year', () => {
    const records = [
        { id: 'friendship-1', type: 'friendship', participantA: 'a', participantB: 'b', startYear: 1910, endYear: 1920, status: 'ended', metadata: { strength: 80 } },
        { id: 'romance-1', type: 'committed', participantA: 'a', participantB: 'c', startYear: 1912, endYear: 1920, status: 'widowed', attributes: ['married'], metadata: {} }
    ];
    const queries = loadDomainQueries(records);
    const friends = queries.friendship.getFriendshipsForCharacter('a', { year: 1919 });
    assert.equal(friends.length, 1);
    assert.equal(friends[0].status, 'ongoing');
    const romances = queries.romance.getRomanticRelationships('a', { year: 1919 });
    assert.equal(romances.length, 1);
    assert.equal(romances[0].status, 'ongoing');
    assert.equal(queries.friendship.getFriendshipsForCharacter('a', { year: 1921 })[0].status, 'ended');
    assert.equal(queries.romance.getRomanticRelationships('a', { year: 1921 })[0].status, 'widowed');
    assert.equal(records[0].status, 'ended');
    assert.equal(records[1].status, 'widowed');
});
