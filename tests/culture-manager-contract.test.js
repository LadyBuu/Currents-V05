'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const root = path.join(__dirname, '..');
const read = (file) => fs.readFileSync(path.join(root, file), 'utf8');

const html = read('CultureManager.html');
const bootstrap = read('js/culture/culture-manager-bootstrap.js');

test('Culture Manager has unique static IDs and matching tab buttons/panes', () => {
    const ids = Array.from(html.matchAll(/\\bid="([^"]+)"/g), match => match[1]);
    assert.equal(ids.length, new Set(ids).size, 'static HTML IDs must be unique');

    const buttonIds = Array.from(
        html.matchAll(/class="manager-subtab[^"]*"[^>]*data-tab="([^"]+)"/g),
        match => match[1]
    );
    const paneIds = Array.from(
        html.matchAll(/data-tab-content="([^"]+)"/g),
        match => match[1]
    );
    assert.deepEqual(buttonIds, ['details', 'appearance', 'mythology', 'characters', 'names']);
    assert.deepEqual(paneIds, buttonIds);
});

test('All five Culture editor tabs load after the editor registry and register once', () => {
    const scriptPaths = Array.from(
        html.matchAll(/<script\\b[^>]*src="([^"]+)"/g),
        match => match[1]
    );
    const editorIndex = scriptPaths.indexOf('js/tabs/culture-editor-tab.js');
    const tabs = [
        ['appearance', 'js/tabs/culture-appearance-tab.js'],
        ['mythology', 'js/tabs/culture-mythology-tab.js'],
        ['characters', 'js/tabs/culture-characters-tab.js'],
        ['names', 'js/tabs/culture-names-tab.js']
    ];

    assert.notEqual(editorIndex, -1);
    for (const [id, file] of tabs) {
        const index = scriptPaths.indexOf(file);
        assert.ok(index > editorIndex, file + ' must load after the editor registry');
        const source = read(file);
        assert.match(source, new RegExp("registerTab\\('" + id + "'"));
    }
});

test('Culture Manager controls are present and wired to their handlers', () => {
    for (const id of [
        'createCultureBtn', 'importBtn', 'exportBtn', 'fileInput',
        'cultureListSearch', 'themeBtn', 'themeMenu', 'yearInput', 'setYearBtn'
    ]) {
        assert.match(html, new RegExp('id="' + id + '"'));
    }

    for (const handler of [
        '_openCreateCulture', '_onExportClick', '_onImportClick',
        '_onImportFileChange', '_setYearFromInput'
    ]) {
        assert.ok(bootstrap.includes(handler), handler + ' must be wired');
    }
    assert.match(bootstrap, /_els\.cultureSearch, 'input'/);
});

test('Culture commands expose update and persistence, and sidebar search includes metadata', () => {
    const commands = read('js/culture/culture-commands.js');
    const queries = read('js/culture/culture-queries.js');
    const list = read('js/culture/culture-ui-list.js');

    assert.match(commands, /updateCulture:\\s*updateCulture/);
    assert.match(commands, /persist:\\s*persist/);
    assert.match(queries, /getPrimaryCultureForLocation:\\s*getPrimaryCultureForLocation/);
    assert.match(list, /options\.search/);
    assert.match(list, /row\.locations/);
    assert.match(list, /row\.religions/);
});

test('Culture subsystem bootstrap verifies dependencies and hydrates canonical data', () => {
    const source = read('js/culture/culture-bootstrap.js');
    assert.match(source, /_verifyGlobals\(\)/);
    assert.match(source, /_verifyModules\(\)/);
    assert.match(source, /_verifyCrossDomain\(\)/);
    assert.match(source, /CultureState\.hydrateFromMasterData\(\)/);
});
