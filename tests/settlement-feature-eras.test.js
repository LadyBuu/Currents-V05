const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');

function load(featureIds) {
    const window = {
        masterData: { data: {} },
        SettlementQueries: { getFeatureIds: () => featureIds }
    };
    ['definitions', 'queries'].forEach((part) => vm.runInNewContext(fs.readFileSync(
        path.join(__dirname, '..', 'js', 'settlement', `settlement-feature-${part}.js`), 'utf8'), { window }));
    return window;
}

test('an era renames features and hides unsuitable ones without touching built ones', () => {
    const window = load(['moat', 'school']);
    const Q = window.SettlementFeatureQueries;
    assert.equal(Q.getFeatureById('school').name, 'School');

    window.masterData.data.settlementEra = 'modern';
    assert.equal(Q.getFeatureById('school').name, 'Public School');
    assert.equal(Q.getFeatureById('school').cost, 200);
    assert.deepEqual(Array.from(Q.getSettlementFeatures('x'), (f) => f.id), ['moat', 'school']);
    const offered = Array.from(Q.getAvailablePublicFeatures('x'), (f) => f.id);
    assert.ok(!offered.includes('walls'));
    assert.ok(offered.includes('paved_roads'));

    window.masterData.data.settlementEra = 'nonsense';
    assert.equal(Q.getFeatureById('school').name, 'School');
});

test('every era variant points at a real feature and era', () => {
    const D = load([]).SettlementFeatureDefinitions;
    const features = new Set(D.FEATURES.map((f) => f.id));
    const eras = new Set(D.ERAS.map((e) => e.id));
    Object.entries(D.ERA_VARIANTS).forEach(([id, variants]) => {
        assert.ok(features.has(id), id);
        Object.keys(variants).forEach((era) => assert.ok(eras.has(era), era));
    });
});
