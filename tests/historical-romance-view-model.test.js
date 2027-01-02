'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const vm = require('node:vm');
const path = require('node:path');

function loadRomanceViewModels(currentYear, projectionUnavailableFor, projectionApiAvailable) {
    const subject = { id: 'subject', name: 'Subject', isDeceased: false };
    const partner = { id: 'partner', name: 'Partner', isDeceased: false };
    const records = [{
        relationshipId: 'relationship-1',
        type: 'committed',
        status: 'ended',
        participantA: 'subject',
        participantB: 'partner',
        partnerId: 'partner',
        startYear: 1910,
        endYear: 1920,
        attributes: ['married', 'secret'],
        institution: 'married',
        isCommitted: true,
        isAffair: true,
        isSecret: true,
        isPolyamorous: false,
        isScandalous: false,
        notes: ''
    }];
    const window = {
        CharacterState: {},
        CharacterQueries: {
            getCharacterSummary: id => id === 'subject' ? subject : (id === 'partner' ? partner : null),
            getCharacterAtYear: projectionApiAvailable === false ? undefined : (id => id === projectionUnavailableFor ? null : (id === 'subject' ? subject : (id === 'partner' ? partner : null)))
        },
        CharacterCommands: {},
        FamilyQueries: {},
        ChildrenQueries: {},
        MortalityQueries: {},
        RomanceQueries: {
            getRomanticRelationships: (id, options) => records
                .filter(record => record.startYear <= options.year)
                .map(record => Object.assign({}, record, {
                    status: record.endYear >= options.year ? 'ongoing' : record.status,
                    endYear: record.endYear > options.year ? null : record.endYear
                })),
            // These deliberately represent the later/current state.
            getRomanceStats: () => ({
                totalRelationships: 1, activeRelationships: 0,
                activeCommitted: 0, activeCasual: 0, activeOneNight: 0,
                activeAffairs: 0, earliestStartYear: 1910
            }),
            getActiveCommittedPartners: () => []
        },
        FriendshipQueries: {},
        AffairQueries: { isHavingAffair: () => false },
        RelationshipUI: {
            archetypeName: value => value,
            archetypeIcon: () => null,
            archetypeColor: () => null,
            attributeName: value => value,
            attributeIcon: () => null,
            attributeColor: () => null,
            statusName: value => value,
            statusIcon: () => null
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

test('romance statistics reflect the selected year instead of current relationship flags', () => {
    const model = loadRomanceViewModels(1919).buildRomanceModel('subject');
    assert.equal(model.current.length, 1);
    assert.equal(model.former.length, 0);
    assert.equal(model.stats.totalRelationships, 1);
    assert.equal(model.stats.activeRelationships, 1);
    assert.equal(model.stats.activeCommitted, 1);
    assert.equal(model.stats.activeAffairs, 1);
    assert.equal(model.stats.hasActiveAffair, true);
    assert.deepEqual(Array.from(model.stats.institutions, item => item.id), ['married']);
});

test('romance statistics stop counting a relationship after its effective end year', () => {
    const model = loadRomanceViewModels(1921).buildRomanceModel('subject');
    assert.equal(model.current.length, 0);
    assert.equal(model.former.length, 1);
    assert.equal(model.stats.totalRelationships, 1);
    assert.equal(model.stats.activeRelationships, 0);
    assert.equal(model.stats.activeCommitted, 0);
    assert.equal(model.stats.activeAffairs, 0);
    assert.equal(model.stats.hasActiveAffair, false);
    assert.equal(model.stats.institutions.length, 0);
});

test('romance model fails closed when the selected-year subject projection is unavailable', () => {
    const models = loadRomanceViewModels(1919, 'subject');
    assert.equal(models.buildRomanceModel('subject'), null);
});

test('romance enrichment does not fall back to a current partner summary', () => {
    const model = loadRomanceViewModels(1919, 'partner').buildRomanceModel('subject');
    assert.equal(model.current.length, 0);
    assert.equal(model.former.length, 0);
});

test('romance model does not fall back when selected-year projection API is missing', () => {
    const models = loadRomanceViewModels(1919, null, false);
    assert.equal(models.buildRomanceModel('subject'), null);
});

test('character-romance-tab.js explains unavailable selected-year character data', () => {
    const source = fs.readFileSync(
        path.join(__dirname, '..', 'js', 'tabs', 'character-romance-tab.js'),
        'utf8'
    );
    assert.match(source,
        /Character or its selected-year projection could not be loaded\. Current character data was not substituted\./);
});

test('Romance resolves rank rules against the selected world year', () => {
    const source = fs.readFileSync(
        path.join(__dirname, '..', 'js', 'character', 'character-view-models.js'),
        'utf8'
    );
    assert.match(source,
        /var rank = resolveRankDisplay\(summary\.rankId, currentYear\);/,
        'multiple-spouse rank rules must use the selected-year rank definition');
});
