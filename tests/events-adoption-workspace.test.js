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

test('adoption child list supports minimum and maximum age filters', () => {
  const source = read('js/tabs/events-adoption-tab.js');
  assert.match(source, /data-input="child-age-min"/);
  assert.match(source, /data-input="child-age-max"/);
  assert.match(source, /data-input="child-age-min" min="0" max="150" step="1"/);
  assert.match(source, /data-input="child-age-max" min="0" max="150" step="1"/);
  assert.match(source, /c\.age < minChildAge/);
  assert.match(source, /c\.age > maxChildAge/);
  assert.match(source, /key === 'child-age-min' \|\| key === 'child-age-max'/);
});

test('Events Hub retains biological parent matching without creating placement records', () => {
  const tab = read('js/tabs/events-adoption-tab.js');
  const rules = read('js/character/children-rules.js');
  const state = read('js/character/children-state.js');
  assert.match(tab, /option value="bio">Biological parent match/);
  assert.match(tab, /if \(type === 'bio'\)/);
  assert.match(tab, /openSetBirthParentsModal\(childId, fatherId, motherId, done\)/);
  assert.match(tab, /Biological parent matching updates the family tree only/);
  assert.doesNotMatch(tab, /recordAdoptionMetadata\(childId,.*?type:\s*['"]bio['"]/s);
  assert.match(rules, /function isValidAdoptionType\(type\)[\s\S]*?ADOPTION_TYPE\.FOSTER;/);
  assert.match(state, /var _ADOPTION_TYPES = \['legal', 'guardianship', 'foster'\]/);
});

test('adoption name resolution falls back to canonical character records by id', () => {
  const source = read('js/events/events-view-models.js');
  assert.match(source, /getCharacterById\(id\)/);
  assert.match(source, /getAllCharacters\(\)/);
  assert.match(source, /if \(all\[i\] && all\[i\]\.id === id\) return all\[i\]/);
});
