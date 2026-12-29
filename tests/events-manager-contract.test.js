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

// Adoption placement regressions: couple ordering, focus retention, per-parent roles and names.
const adoptionTab = fs.readFileSync(path.join(root, 'js/tabs/events-adoption-tab.js'), 'utf8');
const adoptionModal = fs.readFileSync(path.join(root, 'js/character/modals-children-adoption.js'), 'utf8');
const adoptionVm = fs.readFileSync(path.join(root, 'js/events/events-view-models.js'), 'utf8');
const eventsCss = fs.readFileSync(path.join(root, 'css/events.css'), 'utf8');
assert.match(adoptionTab, /pair\.childrenCount = Object\.keys\(childIds\)\.length/);
assert.match(adoptionTab, /if \(a\.childrenCount !== b\.childrenCount\) return a\.childrenCount - b\.childrenCount/);
assert.match(adoptionTab, /_pendingWorkspaceFocus = \{ action: 'select-adopters'/);
assert.match(adoptionTab, /candidate\.focus\(\{ preventScroll: true \}\)/);
assert.match(adoptionModal, /adoption-role-'\+index/);
assert.match(adoptionModal, /var parentRole=roles\[i\]/);
assert.match(adoptionVm, /_resolveAdoptionCharacter\(record\.adopterId\)/);
assert.match(eventsCss, /events-adoption-candidate__title \{ display:flex/);
assert.match(eventsCss, /font-size:\.9rem/);
assert.match(eventsCss, /events-adoption-candidate:focus-visible/);
assert.match(adoptionModal, /Placement saved, but refresh failed/);
assert.match(adoptionModal, /return true;\s*\}\}\);/);
