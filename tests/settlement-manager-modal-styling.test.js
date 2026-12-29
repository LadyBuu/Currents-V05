'use strict';

const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const test = require('node:test');

const root = path.join(__dirname, '..');
const read = file => fs.readFileSync(path.join(root, file), 'utf8');

test('Settlement Manager loads its modal styling before the shared shell', () => {
  const html = read('SettlementManager.html');
  const pageCss = html.indexOf('css/settlement-manager.css');
  const shellCss = html.indexOf('css/manager-shell.css');
  assert.ok(pageCss >= 0 && shellCss > pageCss);
  assert.doesNotMatch(html, /id="refreshBtn"/);
  const bootstrap = read('js/tabs/settlement-manager-bootstrap.js');
  assert.doesNotMatch(bootstrap, /getElementById\(['"]refreshBtn['"]\)/);
});

test('Settlement economy modal actions and forms have page-local styling', () => {
  const css = read('css/settlement-manager.css');
  const economy = read('js/settlement/modals-settlement-economy.js');
  const core = read('js/settlement/modals-settlement-core.js');
  const tab = read('js/tabs/settlement-economy-tab.js');

  const tabButtons = Array.from(tab.matchAll(/<button\\b[^>]*>/g), match => match[0]);
  assert.ok(tabButtons.length > 0, 'expected Economy tab buttons');
  for (const button of tabButtons) {
    assert.match(button, /class=["'][^"']*st-btn/, 'unstyled Economy tab button: ' + button);
  }

  assert.match(css, /\\.modal-body button\\[data-action\\]/);
  assert.match(css, /\.modal-body \.fiscal-form__row/);
  assert.match(css, /\.modal-body \.justice-form__group/);
  assert.match(css, /\.modal-body \.debt-view__field/);
  assert.match(css, /\.modal-body \.financial-report__section/);
  assert.match(css, /\.modal-body \.efficiency-view__score/);
  assert.match(css, /\.modal-body \.feature-manager__item/);
  assert.match(css, /\.modal-body \.specialization-view__item/);

  for (const source of [economy, core]) {
    const buttons = Array.from(source.matchAll(/<button\b[^>]*data-action=/g));
    assert.ok(buttons.length > 0, 'expected modal action buttons');
    assert.match(source, /data-action=/);
  }
});

test('Settlement religion details render with the Religion Manager detail layout', () => {
  const css = read('css/settlement-manager.css');
  const tab = read('js/tabs/settlement-religion-tab.js');
  const modal = read('js/religion/modals-religion.js');

  assert.match(tab, /openReligionDetailsModal/);
  assert.match(modal, /class="religion-inline-20"/);
  for (const selector of [
    'religion-inline-14', 'religion-inline-20', 'religion-inline-25',
    'religion-inline-27', 'religion-inline-28', 'religion-inline-30',
    'religion-inline-34'
  ]) assert.ok(css.includes('.modal-body .' + selector), 'missing detail style: ' + selector);
});

test('Settlement modal controls remain responsive on narrow screens', () => {
  const css = read('css/settlement-manager.css');
  assert.match(css, /@media \(max-width: 600px\)[\s\S]*?\.modal-body \.fiscal-form__row/);
  assert.match(css, /\.modal-body \.religion-inline-20\s*\{[^}]*repeat\(2, minmax\(0, 1fr\)\)/);
});
