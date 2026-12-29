const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const root = path.join(__dirname, '..');
const read = file => fs.readFileSync(path.join(root, file), 'utf8');

test('enterprise details separate text and history into readable rows', () => {
  const source = read('js/industry/modals-industry.js');
  const start = source.indexOf('function openEnterpriseDetailsModal');
  const end = source.indexOf('var modal = _openModal', start);
  const modal = source.slice(start, end);
  assert.ok(modal.includes('gap:14px'));
  assert.ok(modal.includes('padding:15px 16px'));
  assert.ok(modal.includes('line-height:1.5'));
  assert.ok(modal.includes('grid-template-columns:minmax(0,1fr) minmax(0,1.35fr)'));
  assert.ok(modal.includes('@media(max-width:600px)'));
  assert.ok(modal.includes('enterprise-detail-sub'));
  assert.ok(modal.includes('enterprise-history-row'));
});

test('household economy is organized into distinct financial panels', () => {
  const source = read('js/tabs/household-economy-tab.js');
  const start = source.indexOf('function _renderBody');
  const end = source.indexOf('function _renderHeader', start);
  const body = source.slice(start, end);
  for (const section of ['Financial position', 'Household resources', 'Annual cash flow', 'Economy actions']) {
    assert.ok(body.includes(section), 'missing panel ' + section);
  }
  assert.ok(body.includes('hh-econ-panel'));
  assert.ok(body.includes('hh-econ-action-panel'));
  assert.ok(body.includes('_renderEnterpriseSection(d)'));
  assert.ok(body.includes('_renderActions()'));
});

test('household economy layout has responsive spacing and usable mobile actions', () => {
  const css = read('css/household-manager.css');
  assert.ok(css.includes('.hh-economy-tab .hh-cell-stat'));
  assert.ok(css.includes('.hh-economy-tab .hh-econ-actions'));
  assert.ok(css.includes('grid-template-columns: repeat(2,minmax(0,1fr))'));
  assert.ok(css.includes('@media(max-width: 600px)') || css.includes('@media (max-width: 600px)'));
  assert.ok(css.includes('@media(max-width: 380px)') || css.includes('@media (max-width: 380px)'));
});
