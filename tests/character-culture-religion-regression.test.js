'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const root = path.resolve(__dirname, '..');
function read(relativePath) {
    return fs.readFileSync(path.join(root, relativePath), 'utf8');
}

test('character culture picker uses display labels and deduplicates IDs', () => {
    const source = read('js/tabs/character-identity-tab.js');
    assert.match(source, /var seenIds = Object\.create\(null\)/);
    assert.match(source, /c\.displayName[\s\S]{0,180}\? c\.displayName\.trim\(\)/);
    assert.match(source, /seenIds\[c\.id\]/);
});

test('random religion selection excludes deprecated religions', () => {
    const source = read('js/character/character-generator.js');
    assert.match(source, /religion\.isDeprecated === true/);
});

test('generated religion assignment uses the current year and supported reason', () => {
    const source = read('js/character/character-creation-commands.js');
    assert.match(source, /year: window\.getCurrentYear\(\)/);
    assert.match(source, /reason: 'personal'/);
    assert.doesNotMatch(source, /reason: 'generation'/);
});

test('Culture Names recovers a single legacy name-list key before creating an empty list', () => {
    const source = read('js/tabs/culture-names-tab.js');
    assert.equal((source.match(/function _resolveLegacyNameListKey\(/g) || []).length, 1);
    assert.match(source, /_resolveLegacyNameListKey\(culture\);\s*_ensureNameList\(culture\.id\)/);
    assert.match(source, /lists\[culture\.id\] = legacyList/);
    assert.match(source, /delete lists\[legacyKey\]/);
    assert.match(source, /candidates\.length !== 1/);
});

test('assigning a character to their existing religion is idempotent', () => {
    const source = read('js/religion/religion-commands.js');
    assert.match(source, /if \(existing\.religionId === religionId\) \{[\s\S]{0,260}unchanged: true/);
    assert.match(source, /if \(existing\.religionId\) \{\s*return convertCharacter/);
});

test('Location Manager preserves the Add location inline SVG', () => {
    const html = read('LocationManager.html');
    const bootstrap = read('js/tabs/location-manager-bootstrap.js');
    assert.match(html, /id="addPlaceBtn"[^>]*>[\s\S]*?<svg[\s\S]*?<span>Add location<\/span>/);
    assert.match(bootstrap, /var addLabel = addBtn\.querySelector\('span'\);[\s\S]{0,100}addLabel\.textContent = 'Add location'/);
    assert.doesNotMatch(bootstrap, /addBtn\.innerHTML = _iconWithText\('PLUS'/);
});
