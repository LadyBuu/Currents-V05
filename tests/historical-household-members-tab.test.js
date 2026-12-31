'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const source = fs.readFileSync(
    path.join(__dirname, '..', 'js', 'tabs', 'household-members-tab.js'),
    'utf8'
);
const overview = fs.readFileSync(
    path.join(__dirname, '..', 'js', 'tabs', 'household-overview-tab.js'),
    'utf8'
);
const commands = fs.readFileSync(
    path.join(__dirname, '..', 'js', 'households', 'household-commands.js'),
    'utf8'
);
const departments = fs.readFileSync(
    path.join(__dirname, '..', 'js', 'tabs', 'household-departments-tab.js'),
    'utf8'
);

test('Household Members reads membership, headship and status for the selected year', () => {
    assert.match(source, /getHouseholdMembersAtYear\(householdId, year\)/);
    assert.match(source, /getHouseholdHeadAtYear\(householdId, year\)/);
    assert.match(source, /getHouseholdStatusAtYear\(householdId, year\)/);
    assert.match(source, /getFormerHouseholdMembersAtYear\(householdId, year\)/);
    assert.match(source, /getFormerHouseholdMembersAtYear\(householdId, year\)/);
});

test('Household Overview resolves its displayed household name from the selected-year snapshot', () => {
    assert.match(overview, /getHouseholdSnapshot\(householdId, year\)/);
    assert.match(overview, /name: householdSnapshot\.householdName/);
});


test('household head changes are written as effective-year history events', () => {
    assert.match(commands, /function _recordHouseholdHeadChange/);
    assert.match(commands, /_recordHouseholdHeadChange\(household, characterId, year, reason, previousHead\)/);
    assert.match(commands, /_recordHouseholdHeadChange\(household, null, year, reason, previousHead\)/);
    assert.match(commands, /'Succession after removal'/);
    assert.match(commands, /'Succession after transfer'/);
    assert.match(commands, /'Succession after death'/);
    assert.match(commands, /'Succession after character deletion'/);
    assert.match(commands, /'Repair: auto-succession'/);
});


test('household member role, type and department updates are recorded by effective year', () => {
    assert.match(commands, /function _updateCharacterMembershipDetails/);
    assert.match(commands, /appendValue\('roleHistory', 'role', updates\.role\)/);
    assert.match(commands, /appendValue\('typeHistory', 'type', updates\.type\)/);
    assert.match(commands, /appendValue\(\s*'departmentHistory',\s*'departmentId'/);
    assert.match(commands, /latest known event, not/);
});


test('Departments staff roster uses selected-year household membership', () => {
    assert.match(departments, /getHouseholdMembersAtYear\(householdId, year\)/);
});


test('Departments staff assignments are projected at the selected year', () => {
    assert.match(departments, /getAssignmentsForHouseholdAtYear\(householdId, year\)/);
    assert.doesNotMatch(departments, /assignments = T\.getAssignmentsForHousehold\(householdId, true\)/);
});


test('Department membership pickers use selected-year members', () => {
    assert.match(departments, /function _membersAtSelectedYear\(householdId\)/);
    assert.match(departments, /return _membersAtSelectedYear\(householdId\)/);
    assert.doesNotMatch(departments, /T\.getHouseholdMembers\(householdId\)/);
});

test('Household Overview does not fall back to present-day status or residence for historical years', () => {
    assert.match(overview, /getHouseholdStatusAtYear\(householdId, year\)/);
    assert.match(overview, /: null;/);
    assert.match(overview, /typeof summary\.associatedYear === 'number'/);
    assert.match(overview, /summary\.associatedYear <= year/);
    assert.match(overview, /getResidenceAtYear\(summary\.residenceId, year\)/);
    assert.doesNotMatch(overview, /: T\.getHouseholdStatus\(householdId\)/);
    assert.doesNotMatch(overview, /: RS\.getResidence\(summary\.residenceId\)/);
    assert.match(overview, /getHouseholdWealthAtYear\(householdId, year\)/);
    assert.match(overview, /householdWealth: householdWealth/);
    assert.match(overview, /d\.householdWealth === null/);
    assert.doesNotMatch(overview, /String\(h\.wealth \|\| 0\)/);
    assert.match(overview, /members\.filter\(function \(member\)/);
});

test('Household Members never falls back to present-day headship or status', () => {
    assert.match(source, /getHouseholdMembersAtYear\(householdId, year\)/);
    assert.match(source, /getFormerHouseholdMembersAtYear\(householdId, year\)/);
    assert.match(source, /getHouseholdHeadAtYear\(householdId, year\)/);
    assert.match(source, /getHouseholdStatusAtYear\(householdId, year\)/);
    assert.doesNotMatch(source, /T\.getHouseholdHead\(householdId\)/);
    assert.doesNotMatch(source, /T\.getHouseholdStatus\(householdId\)/);
    assert.match(source, /selected-year membership, headship and status projections are required/);
});
