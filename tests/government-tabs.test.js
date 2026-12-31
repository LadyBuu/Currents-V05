'use strict';

const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const test = require('node:test');

const root = path.join(__dirname, '..');
const bootstrap = fs.readFileSync(
    path.join(root, 'js/tabs/government-manager-bootstrap.js'), 'utf8'
);

test('Government Manager preserves the complete expected tab set', () => {
    const expected = ['details', 'departments', 'history', 'laws', 'economy'];
    const match = bootstrap.match(/var KNOWN_TAB_IDS = \[([\s\S]*?)\];/);
    assert.ok(match, 'Government bootstrap must declare KNOWN_TAB_IDS');
    const actual = Array.from(match[1].matchAll(/'([^']+)'/g), item => item[1]);
    assert.deepEqual(actual, expected, 'Government tab IDs changed or disappeared');

    const registrations = {
        details: 'government-details-tab.js',
        departments: 'government-departments-tab.js',
        history: 'government-history-tab.js',
        laws: 'government-civil-laws-tab.js',
        economy: 'government-economy-tab.js'
    };
    for (const [tabId, filename] of Object.entries(registrations)) {
        const source = fs.readFileSync(path.join(root, 'js/tabs', filename), 'utf8');
        assert.match(source, /var SCOPE\s*=\s*['"]government['"]/,
            `${filename} must register in the Government scope`);
        assert.match(source, new RegExp(`var TAB_ID\\s*=\\s*['"]${tabId}['"]`),
            `${filename} must declare the expected tab ID`);
        assert.match(source, /\b(?:TM|TabManager)\.register\(SCOPE,\s*TAB_ID,/,
            `${filename} must register its renderer with TabManager`);
    }
});


test('Government Manager captures one early storage result and reuses it instead of reloading', () => {
    const html = fs.readFileSync(path.join(root, 'GovernmentManager.html'), 'utf8');
    const storageScript = html.indexOf('<script src="js/core/storage.js"></script>');
    const initCapture = html.indexOf('window.__governmentManagerStorageInitResult = window.initializeStorage();');
    const firstDomainState = html.indexOf('<script src="js/government/government-state.js"');
    assert.ok(storageScript >= 0 && initCapture > storageScript,
        'the page must initialise storage immediately after loading storage.js');
    assert.ok(firstDomainState > initCapture,
        'storage must hydrate before GovernmentState and other domain state modules load');
    assert.match(bootstrap, /var storageResult = window\.__governmentManagerStorageInitResult;/,
        'the bootstrap must consume the captured early result');
    assert.match(bootstrap, /storageResult\.ok !== true/,
        'an unsuccessful early storage result must stop startup');
    const initStart = bootstrap.indexOf('function init() {');
    const initEnd = bootstrap.indexOf('// 11. EXPORTS', initStart);
    assert.ok(initStart >= 0 && initEnd > initStart,
        'Government bootstrap init() must remain an identifiable startup boundary');
    const initBody = bootstrap.slice(initStart, initEnd);
    assert.equal(initBody.includes('window.loadMasterData()'), false,
        'initial page startup must not hydrate the same world a second time');
});


test('Government Manager captures tab script exceptions before loading tab modules', () => {
    const html = fs.readFileSync(path.join(root, 'GovernmentManager.html'), 'utf8');
    const capture = html.indexOf('window.__governmentTabScriptErrors = [];');
    const firstTab = html.indexOf('<script src="js/tabs/government-details-tab.js"');
    assert.ok(capture >= 0 && firstTab > capture,
        'the error listener must be installed before the first Government tab script');
    assert.match(html, /addEventListener\('error',[\s\S]*?government-\(details\|departments\|history\|civil-laws\|economy\)-tab/);
    assert.match(bootstrap, /Captured script errors/);
    assert.match(bootstrap, /Registered tabs:/);
});

test('Government Manager has component styling beyond tiny migration utility classes', () => {
    const css = fs.readFileSync(path.join(root, 'css/government-manager.css'), 'utf8');
    assert.match(css, /#panelContent\s*\{[^}]*font-size:\s*\.88rem/s);
    assert.match(css, /\.gov-details-container/);
    assert.match(css, /\.gh-leader-card/);
    assert.match(css, /\.law-item/);
    assert.match(css, /\.gov-renderer-error/);
    assert.match(css, /@media \(max-width:\s*640px\)/);
});

test('Government History excludes undated legacy appointments from selected-year views', () => {
    const source = fs.readFileSync(
        path.join(root, 'js/tabs/government-history-tab.js'), 'utf8'
    );
    assert.match(source, /Historical views require evidence of an effective start year/);
    assert.match(source, /typeof assignment\.startYear !== 'number'/);
    assert.match(source, /Math\.floor\(assignment\.startYear\) !== assignment\.startYear/);
    assert.match(source, /assignment\.startYear <= year/);
    assert.match(source, /assignment\.endYear < assignment\.startYear/);
});
