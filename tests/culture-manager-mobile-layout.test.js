const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const root = path.join(__dirname, '..');
const html = fs.readFileSync(path.join(root, 'CultureManager.html'), 'utf8');
const css = fs.readFileSync(path.join(root, 'css/culture-manager.css'), 'utf8');
const shellCss = fs.readFileSync(path.join(root, 'css/manager-shell.css'), 'utf8');

function assertBalancedCss(source, label) {
  let depth = 0;
  let minDepth = 0;
  for (const char of source) {
    if (char === '{') depth++;
    if (char === '}') {
      depth--;
      minDepth = Math.min(depth, minDepth);
    }
  }
  assert.equal(depth, 0, label + ': CSS blocks must all be closed');
  assert.equal(minDepth, 0, label + ': CSS must not close a block before it opens');
}

test('Culture Manager loads its page and shared shell stylesheets', () => {
  assert.match(html, /href="css\/culture-manager\.css"/);
  assert.match(html, /href="css\/manager-shell\.css"/);
  assert.ok(html.indexOf('css/culture-manager.css') < html.indexOf('css/manager-shell.css'),
    'page CSS must load before shared shell CSS');
});

test('Culture Manager page and shared shell CSS are structurally balanced', () => {
  assertBalancedCss(css, 'culture-manager.css');
  assertBalancedCss(shellCss, 'manager-shell.css');
});

test('Culture Manager mobile tabs remain horizontally scrollable and icon-only', () => {
  assert.match(shellCss, /html body \.shell-tabs, html body \.manager-subtabs\s*\{[^}]*overflow-x:\s*auto/s);
  assert.match(shellCss, /html body \.manager-subtabs > \.manager-subtab\s*\{[^}]*flex:\s*0 0 2\.75rem/s);
  assert.match(shellCss, /\.manager-subtab-label\s*\{\s*display:\s*none\s*!important/s);
  assert.match(html, /id="panelSubtabs"[^>]*role="tablist"/);
});

test('Culture Manager mobile sidebar and content layouts have responsive rules', () => {
  assert.match(html, /id="sidebarOverlay"/);
  assert.match(html, /id="menuToggle"/);
  assert.match(css, /@media \(max-width:\s*768px\)/);
  assert.match(shellCss, /\.app-layout\s*>\s*\.sidebar\.visible,[\s\S]*?transform:\s*translateX\(0\)/s);
  assert.match(shellCss, /\.app-layout\s*>\s*\.sidebar,[\s\S]*?position:\s*fixed/s);
  assert.match(css, /\.ct-appearance__grid\s*\{\s*grid-template-columns:\s*1fr/s);
  assert.match(css, /\.ct-mythology__list-grid\s*\{\s*grid-template-columns:\s*1fr/s);
});

test('Culture Manager form controls and modal content have readable sizing rules', () => {
  assert.match(css, /\.ct-form__input,[\s\S]*?font-size:\s*0\.75rem/);
  assert.match(css, /\.modal-body\s*\{[^}]*font-size:/s);
  assert.match(css, /\.modal-footer button/);
});
