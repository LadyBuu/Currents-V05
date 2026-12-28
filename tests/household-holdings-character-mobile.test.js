'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const root = path.resolve(__dirname, '..');
const holdings = fs.readFileSync(path.join(root, 'js/tabs/household-holdings-tab.js'), 'utf8');
const characterHtml = fs.readFileSync(path.join(root, 'CharacterManager.html'), 'utf8');
const householdHtml = fs.readFileSync(path.join(root, 'HouseholdManager.html'), 'utf8');

test('Household holdings obtains assets and net worth from WealthSystem', () => {
    assert.match(holdings, /var assets = \[\];/);
    assert.match(holdings, /var netWorth = null;/);
    assert.match(holdings, /WS\.getAssets\(\{/);
    assert.match(holdings, /WS\.getHouseholdNetWorth\(householdId\)/);
    assert.match(holdings, /familyHouseholds = T\.queries\(\)\.getAllHouseholds\(\)/);
    assert.doesNotMatch(holdings, /assets: assets,[\s\S]{0,80}assets = assets/);
});

test('Household Manager loads WealthSystem before the holdings tab', () => {
    assert.ok(householdHtml.indexOf('js/economy/wealth-system.js') < householdHtml.indexOf('js/tabs/household-holdings-tab.js'));
});

test('Character Manager tab order places Economy after Skills and Overview last', () => {
    const strip = characterHtml.match(/<div class="manager-subtabs" id="characterTabStrip"[\s\S]*?<\/div>/);
    assert.ok(strip, 'character tab strip exists');
    const order = Array.from(strip[0].matchAll(/data-tab="([^"]+)"/g), m => m[1]);
    assert.deepEqual(order, ['identity', 'location', 'family', 'romance', 'friendship', 'skills', 'economy', 'overview']);
});

test('Character Manager mobile tab strip is icon-only and does not wrap', () => {
    assert.match(characterHtml, /#characterTabStrip\s*\{[^}]*flex-wrap:\s*nowrap/s);
    assert.match(characterHtml, /#characterTabStrip \.manager-subtab > span:not\(\.manager-subtab-icon\)\s*\{\s*display:\s*none;/);
    for (const label of ['Identity', 'Location', 'Family', 'Romance', 'Friendship', 'Skills', 'Economy', 'Overview']) {
        assert.match(characterHtml, new RegExp('aria-label="' + label + '"'));
    }
});
