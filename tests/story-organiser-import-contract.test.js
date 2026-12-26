'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const html = fs.readFileSync('CharacterManager.html', 'utf8');

test('Story import has a separate merge-only control and file input', () => {
  assert.match(html, /id="storyImportBtn"/);
  assert.match(html, /id="storyImportInput"/);
  assert.match(html, /Merge-only Story Organiser/);
});

test('Story import never routes a partial transfer through the destructive full-world importer', () => {
  const start = html.indexOf('// Merge-only Story Organiser');
  const end = html.indexOf("var exportBtn =", start);
  assert.ok(start >= 0 && end > start, 'merge importer block must exist');
  const block = html.slice(start, end);
  assert.doesNotMatch(block, /importMasterDataText\s*\(/);
  assert.match(block, /CharacterCreationCommands/);
  assert.match(block, /FamilyCommands/);
  assert.match(block, /createCharacter/);
  assert.match(block, /setParent/);
});

test('Story parent types are mapped explicitly and unknown types are not guessed', () => {
  const start = html.indexOf('// Merge-only Story Organiser');
  const end = html.indexOf("var exportBtn =", start);
  const block = html.slice(start, end);
  assert.match(block, /sourceType === 'biological' \? 'biological'/);
  assert.match(block, /sourceType === 'legal' \|\| sourceType === 'adoptive'/);
  assert.match(block, /sourceType === 'social' \|\| sourceType === 'step' \|\| sourceType === 'foster'/);
  assert.match(block, /if \(!parentType\)/);
});

test('unknown years are not coerced to year zero', () => {
  const start = html.indexOf('// Merge-only Story Organiser');
  const end = html.indexOf("var exportBtn =", start);
  const block = html.slice(start, end);
  assert.match(block, /source\.birthYear === null \|\| source\.birthYear === undefined/);
  assert.match(block, /edge\.startYear === null \|\| edge\.startYear === undefined/);
  assert.match(block, /recordedEndYear = edge\.endYear === null \|\| edge\.endYear === undefined/);
  assert.match(block, /edge\.status === 'ended' && !Number\.isInteger\(recordedEndYear\)/);
});
