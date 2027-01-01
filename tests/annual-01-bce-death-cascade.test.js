'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const vm = require('node:vm');
const path = require('node:path');

function loadRelationshipIntegrations(options = {}) {
    const updates = [];
    const record = options.record || {
        id: 'romance-bce',
        type: 'committed',
        status: 'widowed',
        startYear: -100,
        endYear: -40,
        metadata: { endReason: 'death_of_participant' }
    };
    const window = {
        isValidYear: year => Number.isInteger(year) && year >= -10000 && year <= 9999,
        getCurrentYear: () => 1250,
        getCharacterById: id => ({ id, name: 'Test Character' }),
        RELATIONSHIP_ARCHETYPES: {
            CASUAL_DATING: 'casual_dating',
            ONE_NIGHT_STAND: 'one_night_stand',
            COMMITTED: 'committed',
            APPRENTICESHIP: 'apprenticeship',
            MASTERSHIP: 'mastership',
            EMPLOYMENT: 'employment'
        },
        RELATIONSHIP_STATUS: {
            ONGOING: 'ongoing',
            WIDOWED: 'widowed'
        },
        RelationshipCommands: {
            update: (id, patch) => {
                updates.push({ id, patch });
                return { success: true };
            }
        },
        RomanceCommands: {},
        RomanceQueries: {
            getRomanticRelationships: () => options.romances || [{
                relationshipId: record.id,
                status: record.status,
                startYear: record.startYear,
                endYear: record.endYear
            }]
        },
        FriendshipCommands: {},
        FriendshipQueries: { getFriendshipsForCharacter: () => [] },
        RivalryCommands: {},
        RivalryQueries: {
            getRivalries: () => [],
            getEnmities: () => []
        },
        ProfessionalCommands: {},
        ProfessionalQueries: { getProfessionalRelationships: () => [] },
        AffairQueries: {},
        AffairCommands: {},
        RelationshipQueries: { getById: () => record }
    };

    const context = { window, module: { exports: {} } };
    vm.runInNewContext(
        fs.readFileSync(path.join(__dirname, '..', 'js', 'relationships', 'relationship-integrations.js'), 'utf8'),
        context,
        { filename: 'js/relationships/relationship-integrations.js' }
    );
    return { integrations: context.module.exports, updates };
}

test('relationship death cleanup accepts BCE world years and backdates death-ended relationships', () => {
    const { integrations, updates } = loadRelationshipIntegrations();

    const result = integrations.handleCharacterDeath('character-bce', { deathYear: -50 });

    assert.equal(result.success, true);
    assert.equal(result.deathYear, -50);
    assert.equal(result.romance.widowed[0], 'romance-bce');
    assert.equal(updates.length, 1);
    assert.equal(updates[0].patch.endYear, -50);
});

test('relationship death cleanup accepts year zero as a valid world year', () => {
    const { integrations } = loadRelationshipIntegrations({
        romances: [],
        record: null
    });

    const result = integrations.handleCharacterDeath('character-zero', { deathYear: 0 });

    assert.equal(result.success, true);
    assert.equal(result.deathYear, 0);
});

test('relationship death cleanup rejects years outside the canonical world-year range', () => {
    const { integrations, updates } = loadRelationshipIntegrations({
        romances: [],
        record: null
    });

    const result = integrations.handleCharacterDeath('character-invalid', { deathYear: -10001 });

    assert.equal(result.success, false);
    assert.equal(result.code, 'INVALID_DEATH_YEAR');
    assert.equal(updates.length, 0);
});


test('death-cascade retry forwards the matched life-event source identity to registered handlers', () => {
    const character = {
        id: 'c1', birthYear: 1900, isDeceased: true, deathYear: 1920,
        lifeEvents: [{ type: 'death', year: 1920, sourceEventId: 'death:c1:life-1', deathCause: 'natural' }]
    };
    const lifecycle = loadLifecycle([character]);
    let received = null;
    const unregister = lifecycle.registerDeathHandler((characterId, options) => {
        received = { characterId, options };
        return { success: true };
    });
    const result = lifecycle.retryDeathCascade('c1', { deathYear: 1920, sourceEventId: 'death:c1:life-1' });
    assert.equal(result.success, true);
    assert.equal(received.characterId, 'c1');
    assert.equal(received.options.sourceEventId, 'death:c1:life-1');
    unregister();
});
