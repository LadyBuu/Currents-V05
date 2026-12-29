'use strict';

const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const test = require('node:test');

const root = path.join(__dirname, '..');
const read = file => fs.readFileSync(path.join(root, file), 'utf8');

test('Settlement Overview exposes the settlement government type editor', () => {
  const overview = read('js/tabs/settlement-overview-tab.js');
  const html = read('SettlementManager.html');
  assert.match(overview, /_buildGovernmentSection\(context\)/);
  assert.match(overview, /data-government-type/);
  assert.match(overview, /data-action="government-type-save"/);
  assert.match(overview, /SettlementGovernmentCommands/);
  assert.match(overview, /setGovernmentType\(locationId, select\.value\)/);
  assert.match(overview, /_buildGovernmentSection\(context\) \+/);
  assert.match(html, /settlement-government-definitions\.js/);
  assert.match(html, /settlement-government-commands\.js/);
});

test('Settlement Overview explains and delegates theocracy validation', () => {
  const overview = read('js/tabs/settlement-overview-tab.js');
  const commands = read('js/settlement/settlement-government-commands.js');
  assert.match(overview, /theocracy requires an active official state religion/i);
  assert.match(commands, /STATE_RELIGION_REQUIRED/);
  assert.match(commands, /setGovernmentType/);
});

test('Settlement government editor has responsive page-local styling', () => {
  const css = read('css/settlement-manager.css');
  assert.match(css, /\.st-government-editor/);
  assert.match(css, /@media \(max-width: 768px\)[\s\S]*?\.st-government-editor/);
});
