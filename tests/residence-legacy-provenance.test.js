const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');

function constants() {
    const window = {};
    vm.runInNewContext(fs.readFileSync(
        path.join(__dirname, '..', 'js', 'households', 'household-constants.js'), 'utf8'), { window });
    return window.HouseholdConstants;
}

function load(residence) {
    const window = {
        masterData: { data: { residences: [residence], characters: [] } },
        getCurrentYear: () => 1930,
        isValidYear: (year) => Number.isInteger(year) && year !== 0,
        getCharacterById: (id) => ({ id }),
        getPlaceById: () => null,
        generateId: (prefix) => prefix + '-1',
        saveMasterData: () => true,
        HouseholdConstants: constants(),
        markDataDirty() {},
        dispatchEvent() {},
        addEventListener() {},
        CustomEvent: function () {}
    };
    vm.runInNewContext(fs.readFileSync(
        path.join(__dirname, '..', 'js', 'households', 'residence-system.js'), 'utf8'),
    { window, console, Date, Math, setTimeout, CustomEvent: window.CustomEvent });
    return window.ResidenceSystem;
}
const house = (extra) => ({ id: 'r', name: 'House', builtYear: 1880, units: [], ...extra });

test('a dated legacy owner survives the first transfer', () => {
    const system = load(house({ ownerType: 'character', ownerId: 'ada', ownerSince: 1890 }));
    assert.equal(system.setResidenceOwner('r', 'character', 'bo', { ownerSince: 1920 }).success, true);
    assert.equal(system.getResidenceAtYear('r', 1900).ownerId, 'ada');
    assert.equal(system.getResidenceAtYear('r', 1925).ownerId, 'bo');
});

test('an undated legacy owner leaves earlier years unknown, not unowned', () => {
    const system = load(house({ ownerType: 'character', ownerId: 'ada' }));
    assert.equal(system.setResidenceOwner('r', 'character', 'bo', { ownerSince: 1920 }).success, true);
    const earlier = system.getResidenceAtYear('r', 1900);
    assert.equal(earlier.ownerId, null);
    assert.equal(earlier.historicalOwnerUnknown, true);
});

test('a house that had no owner is still unowned before its first one', () => {
    const system = load(house({}));
    system.setResidenceOwner('r', 'character', 'bo', { ownerSince: 1920 });
    assert.equal(system.getResidenceAtYear('r', 1900).historicalOwnerUnknown, false);
});

for (const change of ['replace', 'end']) {
    test(`a dated legacy tenancy survives a tenant ${change}`, () => {
        const system = load(house({ renterType: 'character', renterId: 'ada', rentAmount: 5,
            rentStartYear: 1895 }));
        const result = change === 'end' ? system.endResidenceRental('r', 1910)
            : system.setResidenceRenter('r', 'character', 'bo', 9, { rentStartYear: 1910 });
        assert.equal(result.success, true);
        const earlier = system.getResidenceAtYear('r', 1900);
        assert.equal(earlier.renterId, 'ada');
        assert.equal(earlier.rentAmount, 5);
    });
}
