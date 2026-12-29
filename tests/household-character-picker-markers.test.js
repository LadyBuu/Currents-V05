'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const source = fs.readFileSync(
    path.join(__dirname, '..', 'js/households/modals-helper.js'),
    'utf8'
);
const ownerSource = fs.readFileSync(
    path.join(__dirname, '..', 'js/households/modals-residence-owner.js'),
    'utf8'
);

test('household and residence staff candidate rows use shared character markers', () => {
    assert.match(source, /window\.CharacterPickerKit\s*\?\s*window\.CharacterPickerKit\.badges\(c\.characterId,\s*null\)/);
    assert.match(source, /identityMarkers\s*\+/);
});

test('residence character owner selection uses the shared character selector', () => {
    assert.match(ownerSource, /_openCharacterSelector\(\{[\s\S]*?title:\s*'Select New Owner Character'/);
});
