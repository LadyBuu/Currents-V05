'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const root = path.resolve(__dirname, '..');
const page = fs.readFileSync(path.join(root, 'CharacterManager.html'), 'utf8');
const romanceTab = fs.readFileSync(path.join(root, 'js/tabs/character-romance-tab.js'), 'utf8');
const friendshipTab = fs.readFileSync(path.join(root, 'js/tabs/character-friendship-tab.js'), 'utf8');
const relationshipModal = fs.readFileSync(path.join(root, 'js/relationships/modals-relationship.js'), 'utf8');
const jealousyCommands = fs.readFileSync(path.join(root, 'js/relationships/jealousy-commands.js'), 'utf8');
const affairCommands = fs.readFileSync(path.join(root, 'js/relationships/affair-commands.js'), 'utf8');
const readme = fs.readFileSync(path.join(root, 'docs/modules/relationships/README.md'), 'utf8');
const legacyDocs = fs.readFileSync(path.join(root, 'docs/modules/relationships/relationship-docs.txt'), 'utf8');

test('Romance and Friendship participant selection use the shared character selector', () => {
    assert.match(romanceTab, /window\.openCharacterSelector\(\{/);
    assert.match(romanceTab, /excludeIds:\s*\[characterId\]/);
    assert.match(friendshipTab, /window\.openCharacterSelector\(\{/);
    assert.match(friendshipTab, /excludeIds:\s*\[characterId\]/);
    assert.doesNotMatch(romanceTab, /relationshipCharacterSelect|romanceCharacterPicker/);
    assert.doesNotMatch(friendshipTab, /friendshipCharacterSelect|friendCharacterPicker/);
});

test('Character Manager loads shared selectors and relationship modals before their tabs', () => {
    const selector = page.indexOf('js/selectors/modals-char-selector.js');
    const locationDropdown = page.indexOf('js/selectors/locationDropdown.js');
    const relationshipModalIndex = page.indexOf('js/relationships/modals-relationship.js');
    const friendshipModalIndex = page.indexOf('js/relationships/modals-friendship.js');
    const friendshipTabIndex = page.indexOf('js/tabs/character-friendship-tab.js');
    const romanceTabIndex = page.indexOf('js/tabs/character-romance-tab.js');
    for (const index of [selector, locationDropdown, relationshipModalIndex, friendshipModalIndex, friendshipTabIndex, romanceTabIndex]) {
        assert.notEqual(index, -1, 'required script tag exists');
    }
    assert.ok(selector < friendshipTabIndex && selector < romanceTabIndex);
    assert.ok(locationDropdown < friendshipTabIndex && locationDropdown < romanceTabIndex);
    assert.ok(relationshipModalIndex < romanceTabIndex);
    assert.ok(friendshipModalIndex < friendshipTabIndex);
});

test('Relationship creation displays resolved location names, not internal IDs', () => {
    assert.match(relationshipModal, /var loc1Name = _getLocationDisplayName\(loc1\)/);
    assert.match(relationshipModal, /var loc2Name = _getLocationDisplayName\(loc2\)/);
    assert.match(relationshipModal, /_esc\(loc1Name\)/);
    assert.match(relationshipModal, /_esc\(loc2Name\)/);
    assert.doesNotMatch(relationshipModal, /_esc\(String\(loc[12]\)\)/);
});

test('Relationship UI delegates movement to LocationCommands and does not own arbitrary location selection', () => {
    assert.match(relationshipModal, /window\.LocationCommands\.recordMove\(/);
    assert.match(readme, /There is therefore no relationship-specific hierarchical location dropdown to replace/);
    assert.match(readme, /shared cascading parent-to-child location dropdown/);
});

test('Relationship documentation records the current selector and location contracts', () => {
    assert.match(readme, /openCharacterSelector/);
    assert.match(readme, /LocationCommands\.recordMove/);
    assert.match(legacyDocs, /CURRENT CONTRACT NOTICE/);
    assert.match(legacyDocs, /js\/relationships\//);
});


test('Annual relationship commands use the canonical current-year accessor required by bootstrap', () => {
    assert.match(jealousyCommands, /window\.getCurrentYear\(\)/);
    assert.match(affairCommands, /window\.getCurrentYear\(\)/);
    assert.doesNotMatch(jealousyCommands, /getCurrentYearSafe/);
    assert.doesNotMatch(affairCommands, /getCurrentYearSafe/);
});

test('Move choices show destination populations across relationship, education and location modals', () => {
    const educationModal = fs.readFileSync(path.join(root, 'js/education/modals-education.js'), 'utf8');
    const locationMoves = fs.readFileSync(path.join(root, 'js/location/modals-moves.js'), 'utf8');
    assert.match(relationshipModal, /_getLocationPopulationCountLabel\(loc2\)/);
    assert.match(relationshipModal, /_getLocationPopulationCountLabel\(loc1\)/);
    assert.match(relationshipModal, /getPopulationCount\(locationId\)/);
    assert.match(educationModal, /getPopulationCount\(s\.locationId\)/);
    assert.match(educationModal, /schoolPopulationLabel/);
    assert.match(locationMoves, /populationLabel\(place\.id\)/);
    assert.match(locationMoves, /people currently there/);
});
