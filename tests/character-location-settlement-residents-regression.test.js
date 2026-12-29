'use strict';

const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const test = require('node:test');

const root = path.join(__dirname, '..');
const read = file => fs.readFileSync(path.join(root, file), 'utf8');

test('Character move editor reads the canonical chronological move history', () => {
    const modal = read('js/location/modals-moves.js');
    const start = modal.indexOf('function openEditMoveModal(');
    const end = modal.indexOf('// 5. MOVE HISTORY', start);
    assert.ok(start >= 0 && end > start);
    const editor = modal.slice(start, end);
    assert.match(editor, /CharacterQueries\.getMoveHistory\(characterId\)/);
    assert.match(editor, /moveIndex >= moves\.length/);
    assert.match(editor, /LC\.updateMove\(characterId, moveIndex, patch\)/);
});

test('Character Manager filter controls have dedicated themed styling', () => {
    const css = read('css/character-manager.css');
    for (const selector of [
        '.character-filters__toggle',
        '.character-filters__toggle-icon',
        '.character-filters',
        '.character-filters select',
        '.character-filters label',
        '.character-filters input[type="checkbox"]'
    ]) assert.ok(css.includes(selector), 'missing filter styling: ' + selector);
});

test('Settlement Manager exposes a registered Residents tab and pane', () => {
    const html = read('SettlementManager.html');
    const tab = read('js/tabs/settlement-residents-tab.js');
    assert.match(html, /data-tab="residents"/);
    assert.match(html, /data-tab-content="residents"/);
    assert.match(html, /js\/tabs\/settlement-residents-tab\.js/);
    assert.match(tab, /window\.TabManager\.register\(SCOPE, TAB_ID, renderSettlementResidents\)/);
    assert.match(tab, /getAllSubLocationIds\(locationId\)/);
    assert.match(tab, /getCurrentLocationId\(character\.id\)/);
    assert.match(tab, /character\.isDeceased === true/);
    assert.match(tab, /container\.__stResidentsData \|\| \[\]/);
    assert.match(tab, /data-residents-search/);
    assert.match(tab, /data-residents-location/);
});
