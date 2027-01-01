'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const vm = require('node:vm');
const source = fs.readFileSync('js/data/world-patch-manager.js', 'utf8');

function loadManager() {
  const elements = {};
  function element(id) {
    if (!elements[id]) elements[id] = {
      id, value: '', textContent: '', disabled: false, files: [],
      classList: { toggle() {} }, listeners: {}, children: [],
      appendChild(child) { this.children.push(child); },
      addEventListener(type, fn) { this.listeners[type] = fn; },
      querySelector(selector) { return element(selector.replace(/^#/, '')); },
      click() {}, setAttribute() {}, className: ''
    };
    return elements[id];
  }
  const root = element('world-patch-manager');
  root.querySelector = selector => element(selector.replace(/^#/, ''));
  const document = { getElementById: id => id === 'world-patch-manager' ? root : element(id), createElement: tag => Object.assign(element('created-' + Math.random()), { tag }) };
  const window = {};
  vm.runInNewContext(source, { window, document, console, Blob: function () {}, URL: {}, setTimeout() {}, JSON, Object, Array, String, Error, RegExp, Math });
  const manager = window.WorldPatchManager;
  manager.__window = window;
  manager.__elements = elements;
  return manager;
}

test('patch parser accepts versioned Currents patches and rejects unsupported formats', () => {
  const manager = loadManager();
  assert.equal(manager.parsePatch({ format: 'currents-patch', version: 1, operations: [{ type: 'update', collection: 'characters', id: 'c1', changes: { name: 'New' } }] }).operations.length, 1);
  assert.throws(() => manager.parsePatch({ format: 'other', version: 1, operations: [] }), /Unsupported patch format/);
  assert.throws(() => manager.parsePatch({ format: 'currents-patch', version: 1, operations: [] }), /at least one operation/);
});

test('updates use stable IDs, preserve unrelated records, and enforce expected values', () => {
  const manager = loadManager();
  const original = { version: '2.0', data: { characters: [{ id: 'c1', name: 'Old', age: 20 }, { id: 'c2', name: 'Untouched' }] } };
  const patch = manager.parsePatch({ format: 'currents-patch', version: 1, operations: [{ type: 'update', collection: 'characters', id: 'c1', expected: { name: 'Old' }, changes: { name: 'New' } }] });
  const result = manager.applyPatch(original, patch);
  assert.equal(result.output.data.characters[0].name, 'New');
  assert.deepEqual(JSON.parse(JSON.stringify(result.output.data.characters[1])), { id: 'c2', name: 'Untouched' });
  assert.equal(original.data.characters[0].name, 'Old');
  assert.throws(() => manager.applyPatch(original, manager.parsePatch({ format: 'currents-patch', version: 1, operations: [{ type: 'update', collection: 'characters', id: 'c1', expected: { name: 'Wrong' }, changes: { name: 'New' } }] })), /conflict/);
});

test('insert and confirmed delete work while duplicate IDs fail', () => {
  const manager = loadManager();
  const original = { data: { characters: [{ id: 'c1', name: 'One' }] } };
  const inserted = manager.applyPatch(original, manager.parsePatch({ format: 'currents-patch', version: 1, operations: [{ type: 'insert', collection: 'characters', record: { id: 'c2', name: 'Two' } }] }));
  assert.equal(inserted.output.data.characters.length, 2);
  assert.throws(() => manager.applyPatch(original, manager.parsePatch({ format: 'currents-patch', version: 1, operations: [{ type: 'insert', collection: 'characters', record: { id: 'c1' } }] })), /already exists/);
  assert.throws(() => manager.parsePatch({ format: 'currents-patch', version: 1, operations: [{ type: 'delete', collection: 'characters', id: 'c1' }] }), /confirm/);
  const deleted = manager.applyPatch(original, manager.parsePatch({ format: 'currents-patch', version: 1, operations: [{ type: 'delete', collection: 'characters', id: 'c1', confirm: true }] }));
  assert.equal(deleted.output.data.characters.length, 0);
});

test('duplicate IDs in the original world are rejected before patching', () => {
  const manager = loadManager();
  const original = { data: { characters: [{ id: 'x' }, { id: 'x' }] } };
  const patch = manager.parsePatch({ format: 'currents-patch', version: 1, operations: [{ type: 'update', collection: 'characters', id: 'x', changes: { name: 'No' } }] });
  assert.throws(() => manager.applyPatch(original, patch), /Duplicate ID/);
});

test('keyed-object operations update, insert, and confirmed-delete records without touching sibling keys', () => {
  const manager = loadManager();
  const original = { data: { settlementData: {
    'vendas-novas': { population: 1200, treasury: 500, government: { type: 'council' } },
    'other-place': { population: 900 }
  } } };
  const patch = manager.parsePatch({ format: 'currents-patch', version: 1, operations: [
    { type: 'update-keyed', collection: 'settlementData', key: 'vendas-novas', expected: { treasury: 500 }, changes: { treasury: 750, infrastructure: { roads: 'maintained' } } },
    { type: 'insert-keyed', collection: 'settlementData', key: 'new-place', record: { population: 50 } }
  ] });
  const result = manager.applyPatch(original, patch);
  assert.equal(result.output.data.settlementData['vendas-novas'].treasury, 750);
  assert.equal(result.output.data.settlementData['vendas-novas'].infrastructure.roads, 'maintained');
  assert.equal(result.output.data.settlementData['other-place'].population, 900);
  assert.equal(result.output.data.settlementData['new-place'].population, 50);
  assert.equal(original.data.settlementData['vendas-novas'].treasury, 500);
  assert.equal(result.changes[0].operation, 'Update keyed record');
  assert.throws(() => manager.applyPatch(original, manager.parsePatch({ format: 'currents-patch', version: 1, operations: [
    { type: 'insert-keyed', collection: 'settlementData', key: 'vendas-novas', record: {} }
  ] })), /already exists/);
  const deleted = manager.applyPatch(result.output, manager.parsePatch({ format: 'currents-patch', version: 1, operations: [
    { type: 'delete-keyed', collection: 'settlementData', key: 'new-place', confirm: true }
  ] }));
  assert.equal(Object.prototype.hasOwnProperty.call(deleted.output.data.settlementData, 'new-place'), false);
});

test('keyed-object operations reject array targets, unsafe keys, missing keys, and expected-value conflicts', () => {
  const manager = loadManager();
  const patch = ops => manager.parsePatch({ format: 'currents-patch', version: 1, operations: ops });
  const original = { data: { settlementData: { 'vendas-novas': { treasury: 500 } }, characters: [] } };
  assert.throws(() => patch([{ type: 'update-keyed', collection: 'settlementData', key: '__proto__', changes: { treasury: 1 } }]), /safe/);
  assert.throws(() => manager.applyPatch(original, patch([{ type: 'update-keyed', collection: 'characters', key: 'x', changes: { name: 'Y' } }])), /keyed-object/);
  assert.throws(() => manager.applyPatch(original, patch([{ type: 'update-keyed', collection: 'settlementData', key: 'missing', changes: { treasury: 1 } }])), /not found/);
  assert.throws(() => manager.applyPatch(original, patch([{ type: 'update-keyed', collection: 'settlementData', key: 'vendas-novas', expected: { treasury: 1 }, changes: { treasury: 2 } }])), /conflict/);
  assert.throws(() => patch([{ type: 'insert-keyed', collection: 'settlementData', key: 'x', record: [] }]), /record object/);
});

test('Data Manager exposes pasted patch text and patch-file upload controls', () => {
  const html = fs.readFileSync('DataManager.html', 'utf8');
  assert.match(html, /data-tab="worldpatch"/);
  assert.match(html, /id="wpm-patch-text"/);
  assert.match(html, /id="wpm-patch-file"/);
  assert.match(html, /id="wpm-original-file"/);
  assert.match(html, /js\/data\/world-patch-manager\.js/);
});

test('patches cannot assign prototype-sensitive record fields', () => {
  const manager = loadManager();
  assert.throws(() => manager.parsePatch({ format: 'currents-patch', version: 1, operations: [{ type: 'update', collection: 'characters', id: 'c1', changes: { ['__proto__']: { polluted: true } } }] }), /__proto__/);
});

test('current browser world can be patched and saved through the validated import API', () => {
  const manager = loadManager();
  const window = manager.__window;
  const elements = manager.__elements;
  window.masterData = {
    schemaVersion: 1,
    savedAt: '2026-01-01T00:00:00.000Z',
    data: { characters: [{ id: 'c1', name: 'Before' }] }
  };
  let imported = null;
  window.importMasterDataText = text => {
    imported = JSON.parse(text);
    window.masterData = imported;
    return { ok: true, charCount: imported.data.characters.length };
  };

  elements['wpm-load-current'].listeners.click();
  const patch = {
    format: 'currents-patch',
    version: 1,
    operations: [{
      type: 'update',
      collection: 'characters',
      id: 'c1',
      expected: { name: 'Before' },
      changes: { name: 'After' }
    }]
  };
  const patchInput = elements['wpm-patch-text'];
  patchInput.value = JSON.stringify(patch);
  patchInput.listeners.input.call(patchInput);

  assert.equal(elements['wpm-apply-storage'].disabled, false);
  elements['wpm-apply-storage'].listeners.click();
  assert.ok(imported);
  assert.equal(imported.data.characters[0].name, 'After');
  assert.match(elements['wpm-export-status'].textContent, /Saved successfully/);
  assert.equal(elements['wpm-apply-storage'].disabled, true);
});

test('direct browser-storage patching is unavailable for an uploaded file source', () => {
  const html = fs.readFileSync('DataManager.html', 'utf8');
  const source = fs.readFileSync('js/data/world-patch-manager.js', 'utf8');
  assert.match(html, /id="wpm-load-current"/);
  assert.match(html, /id="wpm-apply-storage"/);
  assert.match(source, /state\.originalSource !== 'browser'/);
  assert.match(source, /window\.importMasterDataText\(JSON\.stringify\(state\.preview\)\)/);
});

test('retired themes are removed from the registry, CSS, and standalone manager menus', () => {
  const boot = fs.readFileSync('js/core/theme-boot.js', 'utf8');
  const css = fs.readFileSync('css/themes.css', 'utf8');
  const religion = fs.readFileSync('ReligionManager.html', 'utf8');
  const roles = fs.readFileSync('RoleManager.html', 'utf8');
  for (const retired of ['dating-sim', 'maximal', 'discowing']) {
    assert.doesNotMatch(boot, new RegExp(retired));
    assert.doesNotMatch(css, new RegExp(retired));
    assert.doesNotMatch(religion, new RegExp("id: '" + retired + "'"));
    assert.doesNotMatch(roles, new RegExp("id: '" + retired + "'"));
  }
});

test('patch tool retries storage initialization after an early dependency-order failure', () => {
  const manager = loadManager();
  const window = manager.__window;
  const elements = manager.__elements;
  let attempts = 0;
  window.initializeStorage = () => {
    attempts++;
    window.masterData = {
      schemaVersion: 1,
      savedAt: '2026-01-01T00:00:00.000Z',
      data: { characters: [{ id: 'c1', name: 'Loaded after retry' }] }
    };
    return { ok: true };
  };
  elements['wpm-load-current'].listeners.click();
  assert.equal(attempts, 1);
  assert.equal(elements['wpm-original-status'].textContent.includes('1 characters'), true);
  assert.equal(elements['wpm-apply-storage'].disabled, true);
});

test('review reports every conflict and keeps missing distinct from null', () => {
  const manager = loadManager();
  const original = { data: { households: [{ id: 'h1' }, { id: 'h2', residenceId: null }] } };
  const patch = { format: 'currents-patch', version: 1, operations: ['h1', 'h2', 'h3'].map(id => (
    { type: 'update', collection: 'households', id, expected: { residenceId: null }, changes: { residenceId: 'r' } })) };
  assert.throws(() => manager.applyPatch(original, patch), error => error.problems.length === 2 && /no such field/.test(error.problems[0]) && /h3/.test(error.problems[1]));
});

test('plain update on an object collection is applied by key', () => {
  const manager = loadManager();
  const original = { data: { nameLists: { north: { male: [] } } } };
  const result = manager.applyPatch(original, { format: 'currents-patch', version: 1, operations: [{ type: 'update', collection: 'nameLists', id: 'north', changes: { male: ['Ari'] } }] });
  assert.equal(result.output.data.nameLists.north.male[0], 'Ari');
});

test('service worker uses the current cache version and network-first code delivery', () => {
  const worker = fs.readFileSync('service-worker.js', 'utf8');
  assert.match(worker, /var CACHE_NAME = 'currents-v05-shell-v4';/);
  assert.match(worker, /Network-first: a deployment always wins over the cached copy/);
  assert.match(worker, /function cacheResponse\(request, response\)/);
  assert.match(worker, /cache\.put\(request, response\.clone\(\)\)\)\.then\(function \(\) \{ return response; \}\)/);
});
