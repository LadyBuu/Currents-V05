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


test('adoption modal previews every participant age at the selected adoption year', () => {
  const source = read('js/character/modals-children-adoption.js');
  assert.match(source, /id="adoption-age-preview"/);
  assert.match(source, /id="adoption-child-age"/);
  assert.match(source, /id="adoption-parent-age-'\+index\+'"/);
  assert.match(source, /yearInput\.addEventListener\('input',refreshAges\)/);
  assert.match(source, /_ageAtYearLabel\(person, year\)/);
  assert.match(source, /Not yet born/);
});

test('legal adoption roles are non-exclusive, allowing two fathers or two mothers', () => {
  const source = read('js/character/family-rules.js');
  const context = { window: {}, module: { exports: {} }, Array, Map, Set, Math };
  require('node:vm').runInNewContext(source, context);
  const rules = context.window.FamilyRules;
  const facts = {
    childId: 'child',
    adopterIds: ['parent-b'],
    childHasLivingBiologicalParents: false,
    biologicalParentsConsent: true,
    conflictWithExistingLegalParentAtRole: true
  };
  assert.equal(rules.canCreateAdoption(facts).valid, true);
});

test('adoption command checks same-adopter idempotency without treating a shared role as a conflict', () => {
  const source = read('js/character/family-commands.js');
  assert.match(source, /Legal parent roles are descriptive labels, not exclusive slots/);
  assert.match(source, /parentType: FR\.PARENT_TYPE\.LEGAL\s*\n\s*\}\)/);
  assert.doesNotMatch(source, /conflictWithExistingLegalParentAtRole:\s*conflict/);
});
