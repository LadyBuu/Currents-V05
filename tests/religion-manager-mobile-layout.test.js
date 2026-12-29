const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const html = fs.readFileSync(path.join(__dirname, '..', 'ReligionManager.html'), 'utf8');
const css = fs.readFileSync(path.join(__dirname, '..', 'css/religion-manager.css'), 'utf8');
const shellCss = fs.readFileSync(path.join(__dirname, '..', 'css/manager-shell.css'), 'utf8');

test('Religion Manager inline CSS has balanced blocks', () => {
  let depth = 0;
  let minDepth = 0;
  for (const char of css) {
    if (char === '{') depth++;
    if (char === '}') { depth--; minDepth = Math.min(depth, minDepth); }
  }
  assert.equal(depth, 0, 'CSS blocks must all be closed');
  assert.equal(minDepth, 0, 'CSS must not close a block before it opens');
});

test('Religion Manager mobile navigation is a working drawer with scrollable tabs', () => {
  assert.match(shellCss, /burger-menu/);
  assert.match(shellCss, /\.app-layout\s*>\s*\.sidebar\.visible,[\s\S]*?transform:\s*translateX\(0\)/s);
  assert.match(shellCss, /\.app-layout\s*>\s*\.sidebar,[\s\S]*?position:\s*fixed/s);
  assert.ok(shellCss.includes('overflow-x: auto'));
  assert.ok(shellCss.includes('.manager-subtabs'));
  assert.match(html, /id="sidebarOverlay"/);
  assert.match(html, /id="menuToggle"/);
});

test('Religion Manager mobile content and modals fit narrow screens', () => {
  assert.match(css, /\.rt-form__grid-2,[\s\S]*?grid-template-columns:\s*minmax\(0, 1fr\)/);
  assert.match(css, /\.modal-container\s*\{[^}]*max-height:\s*min\(92dvh/s);
  assert.match(css, /@media \(max-width:\s*420px\)/);
  assert.match(shellCss, /prefers-reduced-motion:\s*reduce/);
  assert.match(css, /\.rt-history-row__reason\s*\{[^}]*grid-column:\s*1 \/ -1/s);
});
