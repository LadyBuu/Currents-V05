'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const root = path.resolve(__dirname, '..');
const read = file => fs.readFileSync(path.join(root, file), 'utf8');
const members = read('js/tabs/household-members-tab.js');
const css = read('css/household-manager.css');
const typographyCss = css.slice(css.indexOf('/* Members and holdings typography'));

test('members are always sorted oldest to youngest', () => {
    assert.match(members, /return ba - aa;/);
    assert.doesNotMatch(members, /_state\.sortBy|data-role="sort"|Sort: Joined Year/);
});

test('former members remain in a separate section after current members', () => {
    const current = members.indexOf('hh-members-section-current');
    const former = members.indexOf('hh-members-section-former');
    assert.ok(current >= 0 && former > current);
    assert.match(members, /getFormerHouseholdMembers/);
});

test('member search is rendered inside the current members section', () => {
    const bodyStart = members.indexOf('function _renderBody');
    const bodyEnd = members.indexOf('function _renderHeader', bodyStart);
    const body = members.slice(bodyStart, bodyEnd);
    assert.ok(body.indexOf('hh-members-section-current') >= 0);
    assert.ok(body.indexOf('_renderFilterBar()') > body.indexOf('hh-members-section-current'));
    assert.ok(body.indexOf('_renderFilterBar()') < body.indexOf('hh-members-section-former'));
    assert.match(members, /data-role="search"/);
    assert.doesNotMatch(members, /data-role="sort"/);
});

test('empty member lists can recover when the search is cleared', () => {
    assert.match(members, /data-role="current-empty"/);
    assert.match(members, /data-role="former-empty"/);
    assert.match(members, /\[data-role="current-list"], \[data-role="current-empty"]/);
    assert.match(members, /\[data-role="former-list"], \[data-role="former-empty"]/);
});

test('statistics are compact across household tabs, including Economy', () => {
    assert.match(css, /\.hh-tab \.hh-econ-grid\s*\{[^}]*gap:\s*0\.35rem/s);
    assert.match(css, /\.hh-tab \.hh-cell-stat\s*\{[^}]*min-height:\s*0/s);
    assert.match(css, /\.hh-economy-tab \.hh-cell-stat\s*\{[^}]*min-height:\s*0/s);
});

test('Holdings uses the shared readable type scale', () => {
    assert.match(css, /\.hh-tab \.hh-holding-title\s*\{[^}]*font-family:\s*var\(--f-body\)/s);
    assert.match(css, /\.hh-tab \.hh-holding-meta\s*\{[^}]*font-size:\s*0\.(?:7|73)\d*rem/s);
    assert.match(css, /\.hh-tab \.hh-holding-card input,[\s\S]*?font-family:\s*var\(--f-body\)/);
});

test('Members typography uses readable body-font sizing', () => {
    assert.match(typographyCss, /\.hh-member-name\s*\{[^}]*font-family:\s*var\(--f-body\)/s);
    assert.match(typographyCss, /\.hh-member-badge\s*\{[^}]*font-family:\s*var\(--f-body\)/s);
    assert.match(typographyCss, /\.hh-members-search\s*\{[^}]*display:\s*flex/s);
    assert.match(typographyCss, /\.hh-member-row\s*\{[^}]*align-items:\s*flex-start/s);
});

test('Holdings wider family net worth has structured responsive results', () => {
    const holdings = read('js/tabs/household-holdings-tab.js');
    assert.match(holdings, /hh-net-worth-section/);
    assert.match(holdings, /hh-family-result-grid/);
    assert.match(typographyCss, /\.hh-net-worth-breakdown\s*\{[^}]*display:\s*grid/s);
    assert.match(typographyCss, /\.hh-family-result-grid\s*\{[^}]*display:\s*grid/s);rid;'));
});
