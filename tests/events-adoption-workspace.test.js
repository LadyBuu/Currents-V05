'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const root = path.resolve(__dirname, '..');
function read(relative) {
  return fs.readFileSync(path.join(root, relative), 'utf8');
}

test('Events Hub adoption workspace filters couples and singles by parent type', () => {
  const source = read('js/tabs/events-adoption-tab.js');
  assert.match(source, /data-input="parent-type"/);
  assert.match(source, /value="different-sex"/);
  assert.match(source, /value="same-sex"/);
  assert.match(source, /value="singles"/);
  assert.match(source, /parentTypeFilter === 'different-sex'/);
  assert.match(source, /parentTypeFilter === 'same-sex'/);
  assert.match(source, /parentTypeFilter === 'singles'/);
});

test('adoption workspace restores nested scroll after layout without forcing scroll-jumping focus', () => {
  const source = read('js/tabs/events-adoption-tab.js');
  assert.match(source, /requestAnimationFrame\(restore\)/);
  assert.match(source, /focus\(\{ preventScroll: true \}\)/);
  assert.doesNotMatch(source, /catch \(e\) \{ candidate\.focus\(\); \}/);
});

test('placement records resolve character names through canonical character queries', () => {
  const source = read('js/events/events-view-models.js');
  assert.match(source, /getCharacterDisplayName\(characterId\)/);
  assert.match(source, /_adoptionDisplayName\(child, record\.childId\)/);
  assert.match(source, /_adoptionDisplayName\(adopter, record\.adopterId\)/);
});

test('biological parent matches are excluded from placement records, including legacy metadata', () => {
  const source = read('js/events/events-queries.js');
  assert.match(source, /Biological parent matches belong in the family tree, not in/);
  assert.match(source, /String\(r\.type \|\| ''\)\.toLowerCase\(\) === 'bio'/);
});
