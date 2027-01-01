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
    const ids = Array.from(html.matchAll(/\bid="([^"]+)"/g), match => match[1]);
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
        html.matchAll(/<script\b[^>]*src="([^"]+)"/g),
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

    assert.match(commands, /updateCulture:\s*updateCulture/);
    assert.match(commands, /persist:\s*persist/);
    assert.match(queries, /getPrimaryCultureForLocation:\s*getPrimaryCultureForLocation/);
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

test('Culture Manager import rehydrates shared domains before Culture and reports failures', () => {
    const source = read('js/culture/culture-manager-bootstrap.js');
    const importStart = source.indexOf('function _onImportFileChange');
    const importEnd = source.indexOf('function _onRefreshClick', importStart);
    const importHandler = source.slice(importStart, importEnd);

    assert.match(importHandler, /var bootstrapFailures = _runDomainBootstraps\(\)/);
    assert.match(importHandler, /Import saved, but some managers failed to reload/);
    assert.match(importHandler, /Import failed:/);

    const helperStart = source.indexOf('function _runDomainBootstraps');
    const helperEnd = source.indexOf('// 17. INIT', helperStart);
    const helper = source.slice(helperStart, helperEnd);
    assert.ok(helper.indexOf("['Rank', window.RankBootstrap]") <
        helper.indexOf("['Religion', window.ReligionBootstrap]"));
    assert.ok(helper.indexOf("['Religion', window.ReligionBootstrap]") <
        helper.indexOf("['Location', window.LocationBootstrap]"));
    assert.ok(helper.indexOf("['Location', window.LocationBootstrap]") <
        helper.indexOf("['Culture', window.CultureBootstrap]"));
});


test('Culture deletion reports Location blockers before unassigning Characters', () => {
    const modals = read('js/culture/modals-culture.js');
    const start = modals.indexOf('function confirmDeleteCulture');
    const end = modals.indexOf('function openCultureDetailsModal', start);
    const deletion = modals.slice(start, end);

    assert.match(deletion, /LocationQueries/);
    assert.match(deletion, /getAllPlaces\(\)/);
    assert.match(deletion, /blockingPlaces/);
    assert.match(deletion, /Location Manager/);
    assert.match(deletion, /No character assignments will be changed/);

    const blockerCheck = deletion.indexOf('if (current.blockingPlaces.length)');
    const unassign = deletion.indexOf('characterCommands.updateCharacter');
    assert.ok(blockerCheck !== -1 && unassign !== -1 && blockerCheck < unassign,
        'Location references must block deletion before Character records are changed');

    assert.match(deletion, /Rollback also failed for character\(s\)/);
    assert.match(deletion, /updateCharacter\(id, \{ cultureId: cultureId \}\)/);
});

test('Culture Details associations use domain commands and persist successful changes', () => {
    const bootstrap = read('js/culture/culture-manager-bootstrap.js');
    const start = bootstrap.indexOf('function _changeLink');
    const end = bootstrap.indexOf('// 9. CRUD DELEGATION', start);
    const changeLink = bootstrap.slice(start, end);

    assert.match(changeLink, /action \+ \(kind === 'location' \? 'Location' : 'Religion'\)/);
    assert.match(changeLink, /action === 'add' \? 'ToCulture' : 'FromCulture'/);
    assert.match(changeLink, /commands\[name\]\(cultureId, targetId\)/);
    const commands = read('js/culture/culture-commands.js');
    for (const name of ['addLocationToCulture', 'removeLocationFromCulture',
        'addReligionToCulture', 'removeReligionFromCulture']) {
        assert.match(commands, new RegExp(name + ':'));
    }
    assert.match(changeLink, /commands\.persist\(\)/);
});
