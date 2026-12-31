const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const root = path.join(__dirname, '..');
function read(file) {
  return fs.readFileSync(path.join(root, file), 'utf8');
}

test('character overview no longer renders personal finances', () => {
  const source = read('js/tabs/character-overview-tab.js');
  assert.doesNotMatch(source, /Personal finances|Personal wealth/);
});

test('overview relatives are ordered oldest first within each family group', () => {
  const source = read('js/character/character-view-models.js');
  assert.match(source, /familySections\.forEach\(function \(section\) \{[\s\S]*?var aa = typeof a\.age === 'number' \? a\.age : -Infinity;[\s\S]*?var ba = typeof b\.age === 'number' \? b\.age : -Infinity;[\s\S]*?return ba - aa/);
});

test('adopted siblings are derived from shared active legal adoption records', () => {
  const source = read('js/character/character-view-models.js');
  assert.match(source, /getActiveAdoptionsForChild\(childId\)/);
  assert.match(source, /getActiveAdoptionsForAdopter\(adoption\.adopterId\)/);
  assert.match(source, /sibling\.sharedLegalParents\.push\(parentId\)/);
  assert.match(source, /FQ\.getLegalParentIds\(childId\)/);
  assert.match(source, /CharacterState\.getAllCharacters\(\)/);
  assert.match(source, /primaryType: 'adoptive'/);
});


test('overview treats adoptive parents as parents and derives their extended kin', () => {
  const source = read('js/character/character-view-models.js');
  assert.match(source, /addFamilyRows\(adoptiveParents, 'parents', 'Adoptive parent'\)/);
  assert.match(source, /getGrandparentIdsAtYear\(adoptiveParentId, snapshotYear, 1\)/);
  assert.match(source, /getAuntAndUncleIdsAtYear\(adoptiveParentId, snapshotYear\)/);
  assert.match(source, /getCousinsAtYear\(adoptiveParentId, snapshotYear\)/);
});
