const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const html = fs.readFileSync(path.join(__dirname, '..', 'HouseholdManager.html'), 'utf8');
const styleStart = html.indexOf('<style>');
const styleEnd = html.indexOf('</style>', styleStart);
const css = html.slice(styleStart + 7, styleEnd);

test('Household Manager responsive CSS is structurally balanced', () => {
  let depth = 0;
  let minDepth = 0;
  for (const char of css) {
    if (char === '{') depth++;
    if (char === '}') { depth--; minDepth = Math.min(depth, minDepth); }
  }
  assert.equal(depth, 0, 'CSS blocks must all be closed');
  assert.equal(minDepth, 0, 'CSS must not close a block before it opens');
});

test('Household Manager mobile navigation stays horizontally scrollable', () => {
  const tabsStart = css.indexOf('.manager-subtabs {');
  const tabsEnd = css.indexOf('}', tabsStart);
  const tabs = css.slice(tabsStart, tabsEnd);
  assert.ok(tabs.includes('overflow-x: auto'));
  assert.ok(css.includes('.manager-subtab {'));
  assert.ok(css.includes('.sidebar.visible { transform: translateX(0); }'));
});

test('Household Manager mobile layout covers every main tab family', () => {
  for (const selector of [
    '.hh-overview-grid', '.hh-member-row', '.hh-dept-card',
    '.hh-econ-grid', '.hh-holding-card', '.hh-activity-event',
    '.hh-filter-bar', '.modal-container'
  ]) assert.ok(css.includes(selector), 'missing mobile rule for ' + selector);
  assert.ok(css.includes('@media (max-width: 600px)'));
  assert.ok(css.includes('@media (max-width: 380px)'));
});
