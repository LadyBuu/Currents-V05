'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const source = fs.readFileSync(
    path.join(__dirname, '..', 'js/tabs/matchmaker-romance.js'),
    'utf8'
);

test('Matchmaker Romance uses shared character identity markers', () => {
    assert.match(source, /window\.CharacterPickerKit\s*\?\s*window\.CharacterPickerKit\.badges\(c\.id,\s*null\)/);
    assert.match(source, /: genderSign\(c\)/);
    assert.doesNotMatch(source, /fullName\(c\).*c\.isDeceased\s*\?/);
});
