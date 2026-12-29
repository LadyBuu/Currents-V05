const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const root = path.join(__dirname, '..');
const html = fs.readFileSync(path.join(root, 'EducationManager.html'), 'utf8');
const css = fs.readFileSync(path.join(root, 'css/education-manager.css'), 'utf8');
const shellCss = fs.readFileSync(path.join(root, 'css/manager-shell.css'), 'utf8');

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
  for (const tab of ['overview', 'institutions', 'students', 'finances', 'analytics', 'apprenticeships', 'history']) {
    assert.match(html, new RegExp('data-tab="' + tab + '"'));
  }
  assert.match(shellCss, /\.manager-subtabs\s*\{[^}]*overflow-x:\s*auto/s);
  assert.match(shellCss, /\.manager-subtab\s*\{[^}]*flex:\s*0 0/s);
});

test('Education Manager mobile layout covers sidebar, controls and touch targets', () => {
  assert.match(html, /id="sidebarOverlay"/);
  assert.match(html, /id="menuToggle"/);
  assert.match(shellCss, /\.app-layout\s*>\s*\.sidebar\s*\{[^}]*height:\s*100dvh/s);
  assert.match(shellCss, /\.app-layout\s*>\s*\.sidebar\.visible/);
  assert.match(css, /env\(safe-area-inset-bottom\)/);
  assert.match(css, /\.edu-manager-row-actions > button[^}]*min-height:\s*2\.4rem/s);
  assert.match(css, /@media \(max-width:\s*420px\)/);
  assert.match(shellCss, /prefers-reduced-motion:\s*reduce/);
});
