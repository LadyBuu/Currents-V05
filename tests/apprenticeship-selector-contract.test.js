'use strict';

const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const test = require('node:test');

const root = path.join(__dirname, '..');
const roleTab = fs.readFileSync(
    path.join(root, 'js/tabs/role-apprenticeships-tab.js'),
    'utf8'
);
const rolePage = fs.readFileSync(
    path.join(root, 'RoleManager.html'),
    'utf8'
);
const educationTab = fs.readFileSync(
    path.join(root, 'js/tabs/education-apprenticeship-tab.js'),
    'utf8'
);
const readme = fs.readFileSync(
    path.join(root, 'docs/modules/apprenticeship/README.md'),
    'utf8'
);

test('Role Manager apprenticeship creation uses the shared selector for both parties', () => {
    assert.match(roleTab, /window\.openCharacterSelector\(\{/);
    assert.match(roleTab, /allowedIds:\s*masterIds/);
    assert.match(roleTab, /excludeIds:\s*excludeIds/);
    assert.match(roleTab, /title:\s*'Select master for '/);
    assert.match(roleTab, /title:\s*'Select apprentice for '/);
    assert.doesNotMatch(roleTab, /rap-master-select|rap-picker/);
});

test('Role Manager loads the shared character selector before the apprenticeship tab', () => {
    const selectorIndex = rolePage.indexOf('js/selectors/modals-char-selector.js');
    const apprenticeshipTabIndex = rolePage.indexOf('js/tabs/role-apprenticeships-tab.js');
    assert.notEqual(selectorIndex, -1);
    assert.notEqual(apprenticeshipTabIndex, -1);
    assert.ok(selectorIndex < apprenticeshipTabIndex);
});

test('Education apprenticeship roster remains scoped to the selected settlement context', () => {
    assert.match(educationTab, /context\.locationId/);
    assert.match(educationTab, /getCurrentPlace/);
    assert.match(readme, /There is no apprenticeship-owned location dropdown/);
    assert.match(readme, /cascading parent-to-child location picker convention/);
});
