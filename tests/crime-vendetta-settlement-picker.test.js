'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const root = path.resolve(__dirname, '..');
function read(relative) {
    return fs.readFileSync(path.join(root, relative), 'utf8');
}

test('household selector supports an explicit allow-list, including an empty settlement', () => {
    const source = read('js/selectors/modals-household-selector.js');
    assert.match(source, /Array\.isArray\(options\.householdIds\)/);
    assert.match(source, /households = households\.filter\(function\(h\)/);
    assert.match(source, /householdIds\.indexOf\(h\.id\) !== -1/);
});

test('settlement-scoped vendetta creation only displays households in the selected settlement', () => {
    const modal = read('js/crime/modals-crime.js');
    const tab = read('js/tabs/events-crime-tab.js');
    assert.match(modal, /householdIds: settlementHouseholdIds/);
    assert.match(modal, /var settlementScoped = settlementHouseholdIds !== null/);
    assert.match(modal, /if \(Array\.isArray\(options\.settlementHouseholdIds\)\)/);
    assert.match(tab, /settlementHouseholdIds: ids/);
    assert.match(tab, /getHouseholds\(loc\)\.map\(function\(h\)\{return h\.id;\}\)/);
});
