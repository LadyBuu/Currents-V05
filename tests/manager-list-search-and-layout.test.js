'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const root = path.join(__dirname, '..');
const read = (file) => fs.readFileSync(path.join(root, file), 'utf8');

test('manager sidebars expose text search for every primary entity list', () => {
    const expected = [
        ['CharacterManager.html', 'characterSearchInput'],
        ['CultureManager.html', 'cultureListSearch'],
        ['EducationManager.html', 'educationTreeSearch'],
        ['js/tabs/household-manager-bootstrap.js', 'household-search'],
        ['ReligionManager.html', 'religionSearchInput'],
        ['RoleManager.html', 'roleSearchInput'],
        ['FamilyTree.html', 'peopleSearch']
    ];
    for (const [file, id] of expected) {
        assert.ok(read(file).includes(id), file + ' is missing its list search field');
    }
});

test('Role Manager search filters role names, categories, notes and specializations', () => {
    const html = read('RoleManager.html');
    assert.match(html, /roleSearchInput\.addEventListener\('input'/);
    assert.match(html, /roleSearchTerm\.toLowerCase\(\)/);
    assert.match(html, /role\.name/);
    assert.match(html, /role\.notes/);
    assert.match(html, /role\.specializations/);
});

test('Religion Manager search filters the sidebar without replacing the search control', () => {
    const html = read('ReligionManager.html');
    assert.match(html, /religionSearchInput\.addEventListener\('input'/);
    assert.match(html, /religionSearchTerm\.toLowerCase\(\)/);
    assert.match(html, /religion\.description/);
    assert.match(html, /religion\.locations/);
    assert.match(html, /emptyMessage: religionSearchTerm/);
});

test('Character sidebar rows use a stacked, styled layout with visible metadata', () => {
    const css = read('css/character-manager.css');
    assert.match(css, /\.character-list\s*\{/);
    assert.match(css, /\.character-row\s*\{[\s\S]*?flex-direction:\s*column/);
    assert.match(css, /\.character-row__details\s*\{/);
    assert.match(css, /\.character-row__culture-badge\s*\{/);
    assert.match(css, /\.character-row__gender-icon\s*\{/);
});

test('Role details hero actions and record fields wrap instead of overlapping', () => {
    const source = read('js/tabs/role-details-tab.js');
    assert.match(source, /\.rtab__hero \\{[\\s\\S]*?flex-wrap: wrap/);
    assert.match(source, /\.rtab__hero-actions \\{[^']*flex: 1 1 100%/);
    assert.match(source, /grid-template-columns: minmax\\(7rem, 0\.8fr\\) minmax\\(0, 2fr\\)/);
    assert.match(source, /@media \(max-width: 640px\)/);
});
