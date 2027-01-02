'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const vm = require('node:vm');
const path = require('node:path');

function loadViewModels(currentYear, rankQueries) {
    const current = { id: 'subject', name: 'Subject', rankId: 'rank-current' };
    const pastSubject = { id: 'subject', name: 'Subject', rankId: 'rank-old' };
    const pastRelative = { id: 'relative', name: 'Relative', birthYear: 1870, rankId: 'rank-old' };
    const window = {
        CharacterState: {},
        CharacterQueries: {
            getCharacterSummary: id => id === 'subject' ? current : null,
            getCharacterAtYear: (id, year) => id === 'subject' ? pastSubject : (id === 'relative' ? (year === currentYear ? { id: 'relative', name: 'Relative', birthYear: 1870, rankId: 'rank-current' } : pastRelative) : null)
        },
        CharacterCommands: {},
        RankQueries: rankQueries || {},
        FamilyQueries: {},
        ChildrenQueries: {},
        MortalityQueries: {},
        RomanceQueries: {},
        FriendshipQueries: {},
        AffairQueries: {},
        RelationshipUI: {},
        escapeHtml: value => String(value),
        Icons: {},
        getCurrentYear: () => currentYear,
        getRankById: id => ({
            id,
            name: id === 'rank-current' ? 'Current Rank Name' : 'Historical Rank Name',
            symbol: id === 'rank-current' ? 'CR' : 'HR',
            priority: 1
        }),
        RelationshipQueries: {
            getForCharacterAtYear: () => [{
                participantA: 'subject',
                participantB: 'relative',
                type: 'friendship',
                status: 'ongoing'
            }]
        }
    };
    const context = { window, module: { exports: {} }, console };
    const source = fs.readFileSync(
        path.join(__dirname, '..', 'js', 'character', 'character-view-models.js'),
        'utf8'
    );
    vm.runInNewContext(source, context);
    return window.CharacterViewModels;
}

test('historical family overview does not resolve mutable current rank labels', () => {
    const models = loadViewModels(2000);
    const model = models.buildOverviewModel('subject', 1919);
    const relative = model.groups.social.find(row => row.id === 'relative');
    assert.ok(relative);
    assert.equal(relative.rank, null);
    assert.equal(relative.rankDefinitionHistoricalUnknown, true);
});

test('current-year family overview retains current rank display', () => {
    const models = loadViewModels(2000);
    const model = models.buildOverviewModel('subject', 2000);
    const relative = model.groups.social.find(row => row.id === 'relative');
    assert.ok(relative);
    assert.equal(relative.rank.name, 'Current Rank Name');
    assert.equal(relative.rankDefinitionHistoricalUnknown, false);
});


test('historical family overview uses a dated rank definition when one exists', () => {
    const models = loadViewModels(2000, {
        getRankAtYear: (id, year) => year >= 1900
            ? { id, name: 'Historical Rank Name', symbol: 'HR', priority: 1 }
            : null
    });
    const model = models.buildOverviewModel('subject', 1919);
    const relative = model.groups.social.find(row => row.id === 'relative');
    assert.ok(relative);
    assert.equal(relative.rank.name, 'Historical Rank Name');
    assert.equal(relative.rank.symbol, 'HR');
    assert.equal(relative.rankDefinitionHistoricalUnknown, false);
});


function loadFamilyViewModels(currentYear) {
    const subject = { id: 'subject', name: 'Subject', birthYear: 1880 };
    const child = { id: 'surrogacy-child', name: 'Surrogacy Child', birthYear: 1910 };
    const empty = () => [];
    const window = {
        CharacterState: {},
        CharacterQueries: {
            getCharacterSummary: id => id === 'subject' ? subject : (id === child.id ? child : null),
            getCharacterAtYear: id => id === 'subject' ? subject : (id === child.id ? child : null)
        },
        CharacterCommands: {},
        RankQueries: {},
        FamilyQueries: {
            getParentsAtYear: empty,
            getBiologicalChildIdsAtYear: empty,
            getLegalChildIdsAtYear: empty,
            getBiologicalParentIdsAtYear: empty,
            getLegalParentIdsAtYear: empty,
            getSiblingsAtYear: () => ({ all: [] }),
            getGrandchildIdsAtYear: empty,
            isOrphanAtYear: () => false
        },
        ChildrenQueries: {
            getActiveAdoptionsForAdopterAtYear: empty,
            getActiveAdoptionsForChildAtYear: empty,
            getSurrogacyChildrenForIntendedParent: () => [child.id]
        },
        MortalityQueries: {},
        RomanceQueries: { getRomanticRelationships: empty },
        FriendshipQueries: {},
        AffairQueries: {},
        RelationshipUI: {},
        escapeHtml: value => String(value),
        Icons: {},
        getCurrentYear: () => currentYear
    };
    const context = { window, module: { exports: {} }, console };
    const source = fs.readFileSync(
        path.join(__dirname, '..', 'js', 'character', 'character-view-models.js'),
        'utf8'
    );
    vm.runInNewContext(source, context);
    return window.CharacterViewModels;
}

test('historical family model marks surrogacy children unknown instead of projecting current records into the past', () => {
    const models = loadFamilyViewModels(2000);
    const model = models.buildFamilyModel('subject', 1919);
    assert.equal(model.surrogacyChildren, null);
    assert.match(model.errors.surrogacyChildren, /do not have effective-year history/);
});

test('current-year family model continues to show current surrogacy children', () => {
    const models = loadFamilyViewModels(2000);
    const model = models.buildFamilyModel('subject', 2000);
    assert.deepEqual(Array.from(model.surrogacyChildren, row => row.id), ['surrogacy-child']);
    assert.equal(model.errors.surrogacyChildren, undefined);
});
