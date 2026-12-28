const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const html = fs.readFileSync(path.join(__dirname, '..', 'CultureManager.html'), 'utf8');
const styleStart = html.indexOf('<style>');
const styleEnd = html.indexOf('</style>', styleStart);
const css = html.slice(styleStart + 7, styleEnd);

test('Culture Manager responsive CSS is structurally balanced', () => {
  let depth = 0;
  let minDepth = 0;
  for (const char of css) {
    if (char === '{') depth++;
    if (char === '}') { depth--; minDepth = Math.min(depth, minDepth); }
  }
  assert.equal(depth, 0, 'CSS blocks must all be closed');
  assert.equal(minDepth, 0, 'CSS must not close a block before it opens');
});

test('Culture Manager mobile tabs remain horizontally scrollable', () => {
  assert.match(css, /\.manager-subtabs\s*\{[^}]*overflow-x:\s*auto/s);
  assert.match(css, /\.manager-subtab\s*\{[^}]*flex:\s*0 0 auto/s);
  assert.match(html, /id="sidebarOverlay"/);
  assert.match(html, /id="menuToggle"/);
});

test('Culture Manager mobile layout covers forms, content and modal surfaces', () => {
  assert.match(css, /\.ct-form__input[^}]*min-height/s);
  assert.match(css, /\.ct-card[^}]*overflow-wrap/s);
  assert.match(css, /\.modal-container[^}]*max-height/s);
  assert.match(css, /@media \(max-width:\s*768px\)/);
  assert.match(css, /@media \(max-width:\s*420px\)/);
  assert.match(css, /prefers-reduced-motion/);
});
