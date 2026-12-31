'use strict';

const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const test = require('node:test');

const root = path.join(__dirname, '..');
const read = file => fs.readFileSync(path.join(root, file), 'utf8');

test('Matchmaker loads and hydrates rank state before polygamy UI runs', () => {
    const page = read('Matchmaker.html');
    assert.ok(page.indexOf('js/ranks/rank-state.js') < page.indexOf('RankState.hydrateFromMasterData'));
    assert.ok(page.indexOf('RankState.hydrateFromMasterData') < page.indexOf('js/tabs/matchmaker-tabs.js'));
    assert.match(page, /window\.masterData\.data\.ranks/);
});

test('polygamy does not offer unknown-age candidates that committed relationship rules reject', () => {
    const tabs = read('js/tabs/matchmaker-tabs.js');
    assert.match(tabs, /function marriageable\(c\)[\s\S]*?typeof c\._age==='number'&&Number\.isFinite\(c\._age\)&&c\._age>=min/);
});

test('residence building summaries use the best available unit and each unit shows its own fit', () => {
    const residence = read('js/tabs/matchmaker-residence.js');
    assert.match(residence, /function bestFit\(list\)/);
    assert.match(residence, /bestFit\(byBuilding\[b\]\)\.score/);
    assert.match(residence, /var result = household \? fit\(household, v\) : null/);
});

test('Matchmaker scripts use deferred world loading and leave world-boot last', () => {
    const page = read('Matchmaker.html');
    const scriptTags = [...page.matchAll(/<script\b([^>]*)>/g)].map(match => match[0]);
    const worldBootIndex = scriptTags.findIndex(tag => /js\/core\/world-boot\.js/.test(tag));
    assert.ok(worldBootIndex >= 0);
    assert.equal(worldBootIndex, scriptTags.length - 1);
    // world-boot calls WorldStore straight away, so it and the core scripts
    // below it load normally; everything after storage.js waits for the world.
    const storageIndex = scriptTags.findIndex(tag => /js\/core\/storage\.js/.test(tag));
    assert.ok(storageIndex >= 0);
    assert.ok(scriptTags.slice(0, storageIndex + 1).every(tag => !/type="text\/world"/.test(tag)));
    assert.ok(scriptTags.slice(storageIndex + 1, -1).every(tag => /type="text\/world"/.test(tag)));
});

test('rank hydration failures are retained and shown in the Polygamy tab', () => {
    const page = read('Matchmaker.html');
    const tabs = read('js/tabs/matchmaker-tabs.js');
    assert.match(page, /window\.matchmakerRankLoadError = null/);
    assert.match(page, /window\.matchmakerRankLoadError = e && e\.message/);
    assert.match(tabs, /if \(window\.matchmakerRankLoadError\)[\s\S]*?Polygamy is unavailable because rank data could not be loaded/);
});
