const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');

// Real commands and queries over one in-memory settlement.
function load() {
    let year = 1900;
    let settlement = { featureIds: ['infirmary'],
        featureHistory: [{ featureId: 'infirmary', action: 'built', year: 1900 }],
        wealth: 100, totalDebt: 0 };
    const window = {
        masterData: { data: {} },
        getCurrentYear: () => year,
        getCharacterById: (id) => ({ id }),
        SettlementQueries: {
            getSettlementData: () => settlement,
            getFeatureIds: () => settlement.featureIds
        },
        SettlementCommandCommit: { commit: (id, candidate) => { settlement = candidate; return {}; } }
    };
    const run = (part) => vm.runInNewContext(fs.readFileSync(
        path.join(__dirname, '..', 'js', 'settlement', `settlement-feature-${part}.js`), 'utf8'), { window });
    run('definitions');
    run('queries');
    window.SettlementFeatureRules = { evaluateRemoval: ({ featureId }) => ({
        allowed: true, feature: window.SettlementFeatureQueries.getFeatureById(featureId) }) };
    run('commands');
    return {
        window,
        setYear: (value) => { year = value; },
        settlement: () => settlement,
        replace: (value) => { settlement = value; },
        staffIn: (y) => Array.from(window.SettlementFeatureQueries.getActiveStaff('town', y),
            (record) => record.characterId)
    };
}

for (const action of ['removeFeature', 'demolishFeature']) {
    test(`staff stay visible in earlier years after ${action}`, () => {
        const world = load();
        assert.equal(world.window.SettlementFeatureCommands.assignStaff('town', 'infirmary',
            { characterId: 'ada', title: 'Nurse', annualWage: 10 }).success, true);
        world.setYear(1905);
        assert.equal(world.window.SettlementFeatureCommands[action]('town', 'infirmary').success, true);

        assert.deepEqual(world.staffIn(1899), []);
        assert.deepEqual(world.staffIn(1900), ['ada']);
        assert.deepEqual(world.staffIn(1904), ['ada']);
        assert.deepEqual(world.staffIn(1905), []);
        assert.equal(world.window.SettlementFeatureQueries.getFacilityPayroll('town', 1902), 10);
    });
}

test('a facility that did not stand in the year has no staff, with or without history', () => {
    const world = load();
    const staff = [{ featureId: 'infirmary', characterId: 'ada', startYear: 1890, endYear: null }];

    world.replace({ ...world.settlement(), facilityStaff: staff });
    assert.deepEqual(world.staffIn(1895), []);

    // Removed with no recorded build: it stood until the removal.
    world.replace({ featureIds: [], facilityStaff: staff,
        featureHistory: [{ featureId: 'infirmary', action: 'removed', year: 1900 }] });
    assert.deepEqual(world.staffIn(1895), ['ada']);
    assert.deepEqual(world.staffIn(1900), []);

    // No history at all: only closed records survive the facility.
    world.replace({ featureIds: [], facilityStaff: staff });
    assert.deepEqual(world.staffIn(1895), []);
    world.replace({ featureIds: [], facilityStaff: [{ ...staff[0], endYear: 1896 }] });
    assert.deepEqual(world.staffIn(1895), ['ada']);
});

test('staff queries respect separate build and removal cycles', () => {
    const world = load();
    world.replace({
        featureIds: ['infirmary'],
        featureHistory: [
            { featureId: 'infirmary', action: 'built', year: 1900 },
            { featureId: 'infirmary', action: 'removed', year: 1905 },
            { featureId: 'infirmary', action: 'built', year: 1910 }
        ],
        facilityStaff: [
            { featureId: 'infirmary', characterId: 'ada', title: 'Nurse',
                startYear: 1900, endYear: 1904, annualWage: 10 },
            { featureId: 'infirmary', characterId: 'bea', title: 'Nurse',
                startYear: 1910, endYear: null, annualWage: 12 }
        ]
    });

    assert.deepEqual(world.staffIn(1899), []);
    assert.deepEqual(world.staffIn(1900), ['ada']);
    assert.deepEqual(world.staffIn(1904), ['ada']);
    assert.deepEqual(world.staffIn(1905), []);
    assert.deepEqual(world.staffIn(1909), []);
    assert.deepEqual(world.staffIn(1910), ['bea']);
    assert.deepEqual(world.staffIn(1912), ['bea']);
});