'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const read = (file) => fs.readFileSync(path.join(__dirname, '..', file), 'utf8');

test('Education Manager nests schools in the location hierarchy', () => {
    const html = read('EducationManager.html');
    const bootstrap = read('js/tabs/education-manager-bootstrap.js');
    const institutions = read('js/tabs/education-institutions-tab.js');
    const readme = read('docs/modules/education/README.md');

    assert.match(html, /id="educationTreeSearch"/);
    assert.doesNotMatch(html, /educationTreeShowAll/);
    assert.match(bootstrap, /LocationViewModels/);
    assert.match(bootstrap, /buildLocationTree\(\{\}\)/);
    assert.match(bootstrap, /data-education-school/);
    assert.match(bootstrap, /openInstitutionDetailsModal/);
    assert.match(bootstrap, /_treeNodeMatches/);
    assert.match(bootstrap, /data-education-school/);
    assert.doesNotMatch(bootstrap, /_educationTreeShowAll/);
    assert.match(institutions, /getInstitutionsInRegion/);
    assert.match(institutions, /true\)/);
    assert.match(readme, /Schools remain stored as normal educational institution records/);
    for (const file of [
        'js/tabs/education-students-tab.js',
        'js/tabs/education-finances-tab.js',
        'js/tabs/education-history-tab.js'
    ]) {
        assert.match(read(file), /getInstitutionsInRegion/);
    }
});

test('Education Manager refreshes the tree after selecting a place', () => {
    const bootstrap = read('js/tabs/education-manager-bootstrap.js');
    assert.match(bootstrap, /ui\.setSelectedLocationId\(locationId\);\s*_renderEducationSidebar\(\);\s*window\.TabManager\.renderActive\(SCOPE\);/);
});

test('Education Manager refresh reports storage and hydration failures instead of claiming success', () => {
    const bootstrap = read('js/tabs/education-manager-bootstrap.js');
    assert.match(bootstrap, /loadResult = window\.loadMasterData\(\);/);
    assert.match(bootstrap, /!loadResult \|\| loadResult\.ok !== true/);
    assert.match(bootstrap, /if \(!_hydrateEducationState\(\)\)/);
    assert.match(bootstrap, /_toast\('Refreshed', 'success'\)/);
});
