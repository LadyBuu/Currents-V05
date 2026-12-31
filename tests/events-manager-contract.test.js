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


test('manager pages use the shared two-row shell and external shell stylesheet', () => {
    for (const filename of ['CharacterManager.html', 'CultureManager.html', 'DataManager.html', 'EducationManager.html', 'EventsManager.html', 'FamilyTree.html', 'GovernmentManager.html', 'HouseholdManager.html', 'LocationManager.html', 'Matchmaker.html', 'ReligionManager.html', 'RoleManager.html', 'SettlementManager.html']) {
        const source = fs.readFileSync(path.join(root, filename), 'utf8');
        assert.match(source, /topbar--two-row/, filename + ' needs the two-row header');
        assert.match(source, /topbar-row--common/, filename + ' needs the common header row');
        assert.match(source, /topbar-row--tools/, filename + ' needs the tools row');
        assert.match(source, /css\/manager-shell\.css/, filename + ' needs shared shell CSS');
        for (const id of ['dashboardBtn', 'yearInput', 'importBtn', 'exportBtn', 'themeBtn']) {
            assert.match(source, new RegExp('id="' + id + '"'), filename + ' is missing ' + id);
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

test('Data Manager import control has a real file input', () => {
    const html = fs.readFileSync(path.join(root, 'DataManager.html'), 'utf8');
    assert.match(html, /id="fileInput"[^>]*type="file"|type="file"[^>]*id="fileInput"/);
});

test('Adoption workspace includes committed couples only, filters by child count, and preserves scroll after a match', () => {
    assert.match(adoptionTab, /RQ\.getRomanticRelationships\(c\.id\)/);
    assert.match(adoptionTab, /if \(rel\.isCommitted !== true\) return/);
    assert.match(adoptionTab, /childrenFilter/);
    assert.match(adoptionTab, /data-input="couple-children"/);
    assert.match(adoptionTab, /childFilter === 'none' && pair\.childrenCount !== 0/);
    assert.match(adoptionTab, /childFilter === 'three-plus' && pair\.childrenCount < 3/);
    assert.match(adoptionTab, /data-input="parent-type"/);
    assert.match(adoptionTab, /value="different-sex"/);
    assert.match(adoptionTab, /value="same-sex"/);
    assert.match(adoptionTab, /value="singles"/);
    assert.doesNotMatch(adoptionTab, /data-input="type"/);
    assert.doesNotMatch(adoptionTab, /data-input="status"/);
    assert.match(adoptionTab, /var done = function\(\) \{\s*_captureWorkspaceScroll\(container\)/);
    assert.match(adoptionTab, /action: 'select-adopters'/);
    assert.match(adoptionTab, /requestAnimationFrame\(restore\)/);
    assert.match(adoptionTab, /window\.scrollTo\(0, saved\.windowY\)/);
});


test('Events Manager loads the shared character modal layouts and chronology styling', () => {
    assert.match(html, /css\/character-modals\.css/);
    const modalCss = fs.readFileSync(path.join(root, 'css/character-modals.css'), 'utf8');
    assert.match(modalCss, /\.character-modal__timeline-note/);
    const death = fs.readFileSync(path.join(root, 'js/character/modals-death.js'), 'utf8');
    assert.match(death, /family\.getBiologicalChildIds/);
    assert.match(death, /Latest biological child born:/);
    assert.match(death, /minimumDeathYear/);
    assert.match(death, /deathYear < minimumDeathYear/);
    assert.match(death, /id="murder-year"/); // Murder's year field remains a separate validated input.
    assert.match(death, /id="execution-year"/); // Execution's year field remains a separate validated input.
});

test('Events Hub modal and all-tab styling includes responsive forms and educational/crime facets', () => {
    const css = fs.readFileSync(path.join(root, 'css/events.css'), 'utf8');
    assert.match(css, /\.modal-container/);
    assert.match(css, /\.modal-body input/);
    assert.match(css, /@media \(max-width: 560px\)/);
    assert.match(css, /\.events-educational__row/);
    assert.match(css, /\.events-crime__filters/);
    assert.match(css, /\.events-adoption-age-warning/);
    assert.match(css, /\.events-surrogacy-aids/);
});


test('Events Hub redesign keeps every tab named and gives its introduction the active tab purpose', () => {
    const intros = [
        'deaths', 'stork', 'adoption', 'surrogacy',
        'disasters', 'crime', 'social', 'educational'
    ];
    assert.match(bootstrap, /var TAB_INTROS = Object\.freeze\(\{/);
    assert.match(bootstrap, /function _syncIntro\(tabId\)/);
    assert.match(bootstrap, /title\.textContent = intro\[0\]/);
    assert.match(bootstrap, /text\.textContent = intro\[1\]/);
    assert.match(bootstrap, /btn\.setAttribute\('aria-label', TAB_INTROS\[tabId\]\[0\]\)/);
    assert.match(bootstrap, /btn\.setAttribute\('title', TAB_INTROS\[tabId\]\[0\]\)/);
    for (const id of intros) {
        assert.match(bootstrap, new RegExp(id + ': \\['));
    }
    assert.match(html, /id="eventsIntroTitle"/);
    assert.match(html, /id="eventsIntroText"/);
});

test('Events Hub uses plain-language death and birth labels with correct child plurals', () => {
    const list = fs.readFileSync(path.join(root, 'js/events/events-ui-list.js'), 'utf8');
    assert.match(list, /aria-label="Record death of /);
    assert.match(list, /Record death/);
    assert.match(list, /var childWord = vm\.childCount === 1 \? 'child' : 'children'/);
    assert.ok(list.includes("_esc(String(vm.fertilityPercent)) + '% fertility</span>'"));
    assert.match(list, /Surprise birth/);
});

test('Events filters default closed on narrow screens but preserve explicit user preference', () => {
    const deaths = fs.readFileSync(path.join(root, 'js/tabs/events-deaths-tab.js'), 'utf8');
    assert.match(deaths, /var narrow = window\.matchMedia\('\(max-width: 768px\)'\)\.matches/);
    assert.match(deaths, /U\.getData\(panelId, 'filtersToggled', false\) \? U\.getCollapsed\(panelId\) === true : narrow/);
    assert.match(deaths, /U\.setData\(panelId, 'filtersToggled', true\)/);
    const constants = fs.readFileSync(path.join(root, 'js/events/events-constants.js'), 'utf8');
    assert.match(constants, /On phones the filters start closed/);
});
