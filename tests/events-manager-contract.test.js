'use strict';

const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const test = require('node:test');

const root = path.join(__dirname, '..');
const html = fs.readFileSync(path.join(root, 'EventsManager.html'), 'utf8');
const bootstrap = fs.readFileSync(
    path.join(root, 'js/tabs/events-manager-bootstrap.js'), 'utf8'
);

test('Events Manager loads the Disasters and Educational renderers', () => {
    assert.match(html, /js\/tabs\/events-disaster-tab\.js/);
    assert.match(html, /js\/tabs\/events-educational-tab\.js/);
    assert.doesNotMatch(html, /events-disasters-tab\.js does not exist|No plural disaster renderer/i);
    assert.doesNotMatch(html, /<!-- Future facet tabs land here as they are built:[\s\S]*?<!--/);
    assert.match(bootstrap, /'educational'/);
    assert.doesNotMatch(bootstrap, /Educational events are not available/);
});


test('Events, Role, and Government share the compact single-row manager shell', () => {
    for (const filename of ['CharacterManager.html', 'CultureManager.html', 'DataManager.html', 'EducationManager.html', 'EventsManager.html', 'FamilyTree.html', 'GovernmentManager.html', 'HouseholdManager.html', 'LocationManager.html', 'Matchmaker.html', 'ReligionManager.html', 'RoleManager.html', 'SettlementManager.html']) {
        const source = fs.readFileSync(path.join(root, filename), 'utf8');
        assert.match(source, /id="dashboardBtn"/, filename + ' needs a Dashboard link');
        assert.match(source, /id="yearInput"/, filename + ' needs a year control');
        assert.match(source, /id="importBtn"/, filename + ' needs full-data import');
        assert.match(source, /id="exportBtn"/, filename + ' needs full-data export');
        assert.match(source, /id="themeBtn"/, filename + ' needs a theme control');
        assert.doesNotMatch(source, /id="refreshBtn"/, filename + ' should use browser refresh');
        assert.match(source, /manager-shell-overrides/, filename + ' needs the shared responsive shell');
        if (filename !== 'Matchmaker.html') {
            if (filename !== 'Matchmaker.html') {
            assert.match(source, /flex-wrap:\s*nowrap\s*!important/, filename + ' tabs must remain on one row');
        }
        }
    }
});

test('Death rows explain child counts and no longer print the youngest child birth year beside the count', () => {
    const list = fs.readFileSync(path.join(root, 'js/events/events-ui-list.js'), 'utf8');
    assert.match(list, /events-row__family-label/);
    assert.doesNotMatch(list, /events-row__youngest-child-year/);
});
