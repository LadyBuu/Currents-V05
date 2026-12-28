const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const root = path.join(__dirname, '..');
function read(file) {
  return fs.readFileSync(path.join(root, file), 'utf8');
}

test('residence details actions share one responsive action bar', () => {
  const source = read('js/households/modals-residence.js');
  const start = source.indexOf('function _buildActionButtons(residence, isVacant, isDemolished)');
  const end = source.indexOf('function _wireDetailsActions', start);
  const builder = source.slice(start, end);
  assert.ok(builder.includes('residence-details-actions'));
  assert.ok(builder.includes('flex-wrap:nowrap;overflow-x:auto'));
  assert.equal((builder.match(/class="residence-inline-actions"/g) || []).length, 0);
  for (const action of ['manage-occupancy', 'edit', 'rename', 'history', 'vacate', 'assign', 'find-heirs', 'rehabilitate', 'demolish', 'delete']) {
    assert.ok(builder.includes('data-action="' + action + '"'), 'missing action ' + action);
  }
});

test('relationship details use compact grouped metadata without dropping affair context', () => {
  const source = read('js/tabs/character-romance-tab.js');
  const start = source.indexOf('function _onViewRomance(btn, model)');
  const end = source.indexOf('function _detailRow', start);
  const view = source.slice(start, end);
  assert.ok(view.includes('character-romance-detail-compact'));
  assert.ok(view.includes('detail-flags'));
  assert.ok(view.includes('Discovery'));
  assert.ok(view.includes('discoveryCircumstances'));
  assert.ok(view.includes('rel.notes'));
  assert.ok(view.includes('grid-template-columns'));
});

test('relationship edit modal groups fields in a responsive compact grid', () => {
  const source = read('js/tabs/character-romance-tab.js');
  const start = source.indexOf('function _openEditModalForRelationship(relationshipId)');
  const end = source.indexOf('window.openModal({', start);
  const edit = source.slice(start, end);
  assert.ok(edit.includes('rom-edit-compact'));
  assert.ok(edit.includes('rom-edit-field--year'));
  assert.ok(edit.includes('rom-edit-field--notes'));
  assert.ok(edit.includes('rom-edit-field--type'));
  assert.ok(edit.includes('rom-edit-field--attributes'));
  assert.ok(edit.includes("html += '</div>'"));
});

test('overview family groups are ordered and include extended relatives', () => {
  const model = read('js/character/character-view-models.js');
  const render = read('js/tabs/character-overview-tab.js');
  const keys = ['parents', 'children', 'siblings', 'grandchildren', 'grandparents', 'auntsUncles', 'cousins', 'everyoneElse'];
  const start = model.indexOf('var familySections = [');
  const end = model.indexOf('];', start);
  const declaration = model.slice(start, end);
  let previous = -1;
  for (const key of keys) {
    const index = declaration.indexOf("key: '" + key + "'");
    assert.ok(index > previous, key + ' is missing or out of order');
    previous = index;
  }
  assert.ok(model.includes('getGrandparentIds'));
  assert.ok(model.includes('getAuntAndUncleIds'));
  assert.ok(model.includes('getCousins'));
  assert.ok(model.includes('getNieceAndNephewIds'));
  assert.ok(render.includes('character-overview-family-group'));
  assert.ok(render.includes('None recorded'));
  assert.ok(render.includes('border-top:1px solid'));
});
