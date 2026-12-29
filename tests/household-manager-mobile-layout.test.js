const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const css = fs.readFileSync(path.join(__dirname, '..', 'css/household-manager.css'), 'utf8');
const shellCss = fs.readFileSync(path.join(__dirname, '..', 'css/manager-shell.css'), 'utf8');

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
  assert.ok(shellCss.includes('overflow-x: auto'));
  assert.ok(shellCss.includes('.manager-subtabs'));
  assert.ok(shellCss.includes('.manager-subtab'));
  assert.match(shellCss, /\.app-layout\s*>\s*\.sidebar\.visible,[\s\S]*?transform:\s*translateX\(0\)/s);
  assert.match(shellCss, /\.app-layout\s*>\s*\.sidebar,[\s\S]*?position:\s*fixed/s);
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
