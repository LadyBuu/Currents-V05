'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const root = path.resolve(__dirname, '..');
const source = fs.readFileSync(path.join(root, 'js/relationships/matchmaking-queries.js'), 'utf8');
const readme = fs.readFileSync(path.join(root, 'docs/modules/tabs/matchmaker-README.md'), 'utf8');
const legacyDocs = fs.readFileSync(path.join(root, 'docs/modules/tabs/matchmaker-docs.txt'), 'utf8');

test('Surprise Me selects the closest compatible location tier first', () => {
    assert.match(source, /function _locationDistance\(locationA, locationB\)/);
    assert.match(source, /LocationHierarchy\.getHierarchyDistance\(locationA, locationB\)/);
    assert.match(source, /var bestDistance = Infinity/);
    assert.match(source, /pair\.distance === bestDistance/);
    assert.match(source, /sameLocation: !!chosen\.a\.locationId && chosen\.a\.locationId === chosen\.b\.locationId/);
});

test('Surprise Me keeps compatibility rules active inside each location tier', () => {
    assert.match(source, /MR\.passesAgeGap\(\{ ageGap: ageGap, maxAgeGap: maxAgeGap \}\)/);
    assert.match(source, /MR\.passesGenderPreference\(/);
    assert.match(source, /MR\.acceptanceChance\(\{ ageGap: ageGap, maxAgeGap: maxAgeGap \}\)/);
    assert.match(source, /used\[chosen\.a\.id\] = true/);
    assert.match(source, /used\[chosen\.b\.id\] = true/);
});

test('Surprise Me location priority is documented', () => {
    assert.match(readme, /Surprise Me location priority/);
    assert.match(readme, /Unknown or disconnected locations are a\s+last-resort tier/);
    assert.match(legacyDocs, /Surprise Me location priority/);
});

test('Surprise Me requires exact same known location whenever either person is under 20', () => {
    const romance = fs.readFileSync(path.join(root, 'js/tabs/matchmaker-romance.js'), 'utf8');
    assert.match(romance, /function locationRulePasses\(a, b\)/);
    assert.match(romance, /age\(a\) >= 20 && age\(b\) >= 20\) \|\| sameKnownLocation\(a, b\)/);
    assert.match(romance, /!agesSuit\(a, b\) \|\| !locationRulePasses\(a, b\)/);
    assert.match(romance, /agesSuit\(m, w\) && locationRulePasses\(m, w\)/);
    assert.match(source, /a\.age < 20 \|\| b\.age < 20/);
    assert.match(source, /!a\.locationId \|\| !b\.locationId \|\| a\.locationId !== b\.locationId/);
});

