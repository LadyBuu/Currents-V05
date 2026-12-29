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

test('Story import matches by durable source IDs before considering names', () => {
  const start = html.indexOf('// Merge-only Story Organiser');
  const end = html.indexOf('var exportBtn =', start);
  const block = html.slice(start, end);
  assert.match(block, /sourceRefs|var refs = source\.externalIds/);
  assert.match(block, /externalIds\.storyOrganiser === source\.id/);
  assert.match(block, /CharacterCommands\.updateCharacterFields/);
});

test('Story export is separate and contains only characters and family edges', () => {
  assert.match(html, /id="storyExportBtn"/);
  const start = html.indexOf('// Character-only export for Story Organiser');
  const end = html.indexOf('var exportBtn =', start);
  assert.ok(start >= 0 && end > start);
  const block = html.slice(start, end);
  assert.match(block, /type: 'master'/);
  assert.match(block, /parentChildEdges: edges/);
  assert.doesNotMatch(block, /places:|households:|settlements:|industries:/);
});

test('character factory persists external source identifiers', () => {
  const factory = fs.readFileSync('js/character/character-factory.js', 'utf8');
  assert.match(factory, /externalIds.*_validateDeepObject/);
  assert.match(factory, /externalIds: _isMissing\(validated\.externalIds\)/);
});
test('external character IDs survive CharacterState projections and are writable as character metadata', () => {
  const state = fs.readFileSync('js/character/character-state.js', 'utf8');
  const factory = fs.readFileSync('js/character/character-factory.js', 'utf8');
  assert.match(state, /externalIds: true/);
  assert.match(state, /externalIds: c\.externalIds/);
  assert.match(factory, /'externalIds': function \(v\)/);
});


test('character creation transactions persist before reporting success', () => {
  const commands = fs.readFileSync('js/character/character-creation-commands.js', 'utf8');
  const transactions = commands.match(/var result = transaction\.execute\(\{/g) || [];
  assert.equal(transactions.length, 2, 'single and bulk creation transactions must both be covered');
  assert.equal((commands.match(/persist: function \(\) \{/g) || []).length, 2);
  assert.match(commands, /window\.saveMasterData\(\) === true/);
});

test('Story import refreshes character indexes and flushes durable storage', () => {
  const start = html.indexOf('// Merge-only Story Organiser');
  const end = html.indexOf('var exportBtn =', start);
  const block = html.slice(start, end);
  assert.match(block, /CS\.refresh\(\)/);
  assert.match(block, /window\.markDataDirty\(\)/);
  assert.match(block, /window\.flushPendingSave\(\) !== true/);
  assert.match(block, /Story merge is visible but could not be saved/);
});


test('relationship modal suggests a random start year in the shared 15–30 age window', () => {
  const source = fs.readFileSync('js/relationships/modals-relationship.js', 'utf8');
  assert.match(source, /function _suggestRelationshipStartYear\\(char1, char2, currentYear\\)/);
  assert.match(source, /character\\.birthYear \\+ 15/);
  assert.match(source, /character\\.birthYear \\+ 30/);
  assert.match(source, /Math\\.floor\\(Math\\.random\\(\\) \\* \\(upper - lower \\+ 1\\)\\)/);
  assert.match(source, /suggestedStartYear/);
  assert.match(source, /upper = Math\\.min\\(upper, character\\.deathYear\\)/);
  assert.match(source, /knownBirthYears === 0 \\|\\| lower > upper\\) return currentYear/);
});
