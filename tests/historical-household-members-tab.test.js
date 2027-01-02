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
    assert.match(source, /getHouseholdDepartmentsAtYear\(householdId, year\)/);
    const collect = source.slice(source.indexOf('function _collect('), source.indexOf('function _computeAge('));
    assert.doesNotMatch(collect, /T\.getHouseholdDepartments\(householdId\)/);
    assert.match(source, /getFormerHouseholdMembersAtYear\(householdId, year\)/);
    assert.match(source, /getFormerHouseholdMembersAtYear\(householdId, year\)/);
});

test('Household Overview resolves its displayed household name from the selected-year snapshot', () => {
    assert.match(overview, /getHouseholdSnapshot\(householdId, year\)/);
    assert.match(overview, /name: householdSnapshot\.householdName/);
});


test('household head changes are written as effective-year history events', () => {
    assert.match(commands, /function _recordHouseholdHeadChange/);
    assert.match(commands, /_recordHouseholdHeadChange\(household, characterId, year, reason, previousHead(?:, options\.sourceEventId)?\)/);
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
    assert.match(overview, /getHouseholdResidencesAtYear\(householdId, year\)/);
    assert.doesNotMatch(overview, /summary\.residenceId/);
    assert.doesNotMatch(overview, /: T\.getHouseholdStatus\(householdId\)/);
    assert.match(overview, /getHouseholdDepartmentsAtYear\(householdId, year\)/);
    assert.doesNotMatch(overview, /T\.getHouseholdDepartments\(householdId\)/);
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
    assert.match(source, /selected-year membership, headship, status and department projections are required/);
});


test('department and position definitions retain effective-year history', () => {
    assert.match(commands, /createdYear: createdYear/);
    assert.match(commands, /action: 'created', name: dept\.name/);
    assert.match(commands, /departments\[idx\]\.removedYear = removalYear/);
    assert.match(commands, /action: 'removed', name: departments\[idx\]\.name/);
    assert.match(commands, /dept\.history\.push\(\{ year: effectiveYear/);
    assert.match(commands, /createdYear: _resolveYear\(data\.year\)/);
    assert.match(commands, /position\.history\.push\(\{ year: effectiveYear/);
    assert.match(commands, /position\.deletedYear = deletionYear/);
    assert.match(commands, /action: 'deleted', name: position\.name/);
});

test('Household Holdings labels live ownership and valuations as current-state management data', () => {
    const holdings = fs.readFileSync(
        path.join(__dirname, '..', 'js', 'tabs', 'household-holdings-tab.js'),
        'utf8'
    );
    assert.match(holdings, /Current ownership and live asset values/);
    assert.match(holdings, /not a historical snapshot/);
});

test('single-position lookup hides deleted positions from current-state consumers', () => {
    const queries = fs.readFileSync(
        path.join(__dirname, '..', 'js', 'households', 'household-queries.js'),
        'utf8'
    );
    assert.match(queries, /function getHouseholdPosition\(positionId\)[\s\S]*?if \(!position \|\| \(position\.deletedYear !== undefined && position\.deletedYear !== null\)\)/);
});

test('dated department and position query projections exclude unknown legacy definitions', () => {
    const queries = fs.readFileSync(
        path.join(__dirname, '..', 'js', 'households', 'household-queries.js'),
        'utf8'
    );
    assert.match(queries, /function getHouseholdDepartmentsAtYear/);
    assert.match(queries, /typeof department\.createdYear !== 'number'/);
    assert.match(queries, /latest\.action === 'removed'/);
    assert.match(queries, /function getHouseholdPositionsAtYear/);
    assert.match(queries, /typeof position\.createdYear !== 'number'/);
    assert.match(queries, /latest\.action === 'deleted'/);
    assert.match(queries, /getHouseholdDepartmentsAtYear: getHouseholdDepartmentsAtYear/);
    assert.match(queries, /getHouseholdPositionsAtYear: getHouseholdPositionsAtYear/);
});

test('Household Departments uses dated definition projections, not current definitions', () => {
    const tab = fs.readFileSync(
        path.join(__dirname, '..', 'js', 'tabs', 'household-departments-tab.js'),
        'utf8'
    );
    assert.match(tab, /getHouseholdDepartmentsAtYear\(householdId, year\)/);
    assert.match(tab, /getHouseholdPositionsAtYear\(\{ householdId: householdId \}, year\)/);
    const collect = tab.slice(tab.indexOf('function _collect('), tab.indexOf('function _activeCount('));
    assert.doesNotMatch(collect, /T\.getHouseholdDepartments\(/);
    assert.doesNotMatch(collect, /T\.getHouseholdPositions\(/);
});


test('historical household residence association is derived from dated unit occupancy', () => {
    const residence = fs.readFileSync(
        path.join(__dirname, '..', 'js', 'households', 'residence-system.js'),
        'utf8'
    );
    assert.match(residence, /function getHouseholdResidencesAtYear/);
    assert.match(residence, /occupancy\.occupantType !== 'household'/);
    assert.match(residence, /occupancy\.occupantId !== householdId/);
    assert.match(residence, /startYear: u\.assignedYear/);
    assert.match(residence, /typeof u\.assignedYear === 'number'/);
    assert.match(overview, /getHouseholdResidencesAtYear\(householdId, year\)/);
});


test('historical household snapshots never reuse the mutable current wealth field', () => {
    const queries = fs.readFileSync(
        path.join(__dirname, '..', 'js', 'households', 'household-queries.js'),
        'utf8'
    );
    const snapshot = queries.slice(
        queries.indexOf('function getHouseholdSnapshot('),
        queries.indexOf('function getCharacterHouseholdSnapshot(')
    );
    assert.match(snapshot, /Number\(year\) === Number\(_getCurrentYear\(\)\)/);
    assert.match(snapshot, /getHouseholdWealthAtYear\(householdId, year\)/);
    assert.match(snapshot, /wealthAtSnapshot = null/);
    assert.match(snapshot, /terminalWealthSnapshot\.wealthKnown !== false/);
});


test('Household Overview never substitutes current residence details for selected-year occupancy', () => {
    assert.match(overview, /typeof RS\.getResidenceAtYear === 'function'/,
        'physical occupancy requires the selected-year residence projection');
    assert.doesNotMatch(overview, /RS\.getResidence\(o\.residenceId\)/,
        'physical occupancy must not fall back to the mutable current residence');
    assert.match(overview, /typeof o\.startYear !== 'number'[\s\S]*?incompleteOccupancy = true/,
        'undated occupancy records must make the historical projection unavailable');
    assert.match(overview, /physicalResidencesAvailable: physicalResidencesAvailable/,
        'the view model must preserve projection availability separately from an empty list');
    assert.match(overview, /Physical residence history is unavailable for the selected year/,
        'the tab must explain unavailable history instead of claiming no occupancy exists');
});


test('Household Overview filters future name changes and labels undated history as incomplete', () => {
    assert.ok(overview.includes('if (entry.year <= year) nameHistory.push(entry);'),
        'future name changes must not appear in the selected-year history');
    assert.ok(overview.includes('nameHistoryIncomplete = true;'),
        'undated or unreadable name history must be distinguished from an empty history');
    assert.ok(overview.includes('if (!nameHistoryIncomplete) {'),
        'the name-since claim must not be derived from incomplete chronology');
    assert.ok(overview.includes('since: last.year,'),
        'year zero must remain a valid name-change year');
    assert.ok(overview.includes('Math.floor(summary.foundedYear) === summary.foundedYear'),
        'founded-year fallback must use a valid integer year');
    assert.ok(overview.includes('Some name-change records have unknown dates and are not shown in this selected-year view.'),
        'the tab must explain omitted undated name changes');
});
