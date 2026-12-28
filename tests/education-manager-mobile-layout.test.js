const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const html = fs.readFileSync(path.join(__dirname, '..', 'EducationManager.html'), 'utf8');
const styleStart = html.indexOf('<style>');
const styleEnd = html.indexOf('</style>', styleStart);
const css = html.slice(styleStart + 7, styleEnd);

test('Education Manager responsive CSS is structurally balanced', () => {
  let depth = 0;
  let minDepth = 0;
  for (const char of css) {
    if (char === '{') depth++;
    if (char === '}') { depth--; minDepth = Math.min(depth, minDepth); }
  }
  assert.equal(depth, 0, 'CSS blocks must all be closed');
  assert.equal(minDepth, 0, 'CSS must not close a block before it opens');
});

test('Education Manager keeps all seven tabs reachable on narrow screens', () => {
  assert.match(html, /data-tab="overview"/);
  assert.match(html, /data-tab="institutions"/);
  assert.match(html, /data-tab="students"/);
  assert.match(html, /data-tab="finances"/);
  assert.match(html, /data-tab="analytics"/);
  assert.match(html, /data-tab="apprenticeships"/);
  assert.match(html, /data-tab="history"/);
  assert.match(css, /\.manager-subtabs\s*\{[^}]*overflow-x:\s*auto/s);
  assert.match(css, /\.manager-subtab\s*\{[^}]*flex:\s*0 0 auto/s);
});

test('Education Manager mobile layout covers sidebar, controls and touch targets', () => {
  assert.match(html, /id="sidebarOverlay"/);
  assert.match(html, /id="menuToggle"/);
  assert.match(css, /height:\s*100dvh/);
  assert.match(css, /env\(safe-area-inset-bottom\)/);
  assert.match(css, /\.edu-manager-row-actions[^}]*min-height:\s*2\.4rem/s);
  assert.match(css, /@media \(max-width:\s*420px\)/);
  assert.match(css, /prefers-reduced-motion/);
});
