'use strict';

const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const test = require('node:test');

const root = path.join(__dirname, '..');
const read = file => fs.readFileSync(path.join(root, file), 'utf8');

test('Shared location dropdown nests children beneath parents and retains every place', () => {
    const places = [
        { id: 'city-b', name: 'Beta City', parentId: 'region-a' },
        { id: 'country-a', name: 'Alpha Country' },
        { id: 'region-a', name: 'Alpha Region', parentId: 'country-a' },
        { id: 'city-a', name: 'Alpha City', parentId: 'region-a' },
        { id: 'orphan', name: 'Orphan Place', parentId: 'missing-parent' }
    ];
    const sandbox = {
        window: {
            getPlaces: () => places,
            getPlaceById: id => places.find(place => place.id === id) || null,
            getLocationTypeById: () => null
        },
        module: { exports: {} },
        Set
    };
    vm.runInNewContext(read('js/selectors/locationDropdown.js'), sandbox);
    const html = sandbox.window.buildLocationDropdown('city-a', null, true);
    const country = html.indexOf('Alpha Country');
    const region = html.indexOf('Alpha Region');
    const city = html.indexOf('Alpha City');
    assert.ok(country >= 0 && region > country && city > region, 'hierarchy must render parent-first');
    assert.match(html, /value="city-a" selected/);
    assert.match(html, /value="orphan"/, 'orphaned legacy places must remain selectable');
    assert.match(html, /value="city-b"/, 'all sibling places must remain selectable');
});

test('Adoption location selector is wired to the query scope', () => {
    const tab = read('js/tabs/events-adoption-tab.js');
    const queries = read('js/events/events-queries.js');
    assert.match(tab, /buildLocationDropdown\(filters\.locationId \|\| '', null, true\)/);
    assert.match(tab, /data-input="locationId"/);
    assert.match(tab, /if \(key === 'locationId'\)[\s\S]*?commit\(\{ locationId: selectedLocationId, showAllLocations: !selectedLocationId \}\)/);
    assert.match(queries, /var childLoc = child \? _residenceIdOf\(child\) : null/);
    assert.doesNotMatch(queries, /var childLoc = child && _hasId\(child\.locationId\)/);
});

test('Other Event Hub location pickers use the same parent-first dropdown', () => {
    const deaths = read('js/tabs/events-deaths-tab.js');
    const stork = read('js/tabs/events-stork-tab.js');
    const social = read('js/tabs/events-social-tab.js');
    const crime = read('js/tabs/events-crime-tab.js');

    assert.match(deaths, /buildLocationDropdown\(filters\.locationId \|\| '', null, true\)/);
    assert.match(deaths, /data-input="locationId"/);
    assert.match(stork, /buildLocationDropdown\(selectedLocationId, null, true\)/);
    assert.match(social, /buildLocationDropdown\(root\.__socialLocation\|\|''\s*,\s*null\s*,\s*true\)/);
    assert.match(social, /buildLocationDropdown\(defaultId\|\|'','Select destination',false\)/);
    assert.match(crime, /buildLocationDropdown\(selected,null,true\)/);
});
