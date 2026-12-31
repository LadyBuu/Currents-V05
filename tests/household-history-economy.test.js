const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');

const root = path.join(__dirname, '..');
const read = file => fs.readFileSync(path.join(root, file), 'utf8');

test('last household death resolves historical membership and closure wealth without erasing later balances', () => {
  const source = read('js/households/household-commands.js');
  const start = source.indexOf('function handleCharacterDeath');
  const end = source.indexOf('function removeCharacterReferences', start);
  const handler = source.slice(start, end);
  assert.ok(handler.includes('if (!historicalMembers && idx === -1) return;'), 'historical members must still be processed when no longer on the current roster');
  assert.ok(handler.includes('livingCount === 0'));
  assert.ok(handler.includes('getHouseholdMembersAtYear'));
  assert.ok(handler.includes('getHouseholdWealthAtYear'));
  assert.ok(handler.includes('historicalMember.isDeceased !== true'));
  assert.ok(!handler.includes('historicalMember.character.isDeceased'));
  assert.ok(handler.includes('wealthKnown: wealthKnown'));
  assert.ok(handler.includes('currentWealthPreserved: preserveCurrentWealth'));
  assert.ok(handler.includes('createdTerminalSnapshot && preserveCurrentWealth !== true'));
  assert.ok(handler.includes('hasLaterHeadHistory'));
  assert.ok(handler.includes('hasLaterMembershipEvents'));
  assert.ok(handler.includes('membershipEntry.leftYear > y'));
  assert.ok(handler.includes('headChangeAlreadyRecorded'));
  assert.ok(handler.includes('var assignmentEndYear = Number(a.endYear)'));
  assert.ok(handler.includes('assignmentEndYear <= y'));
  assert.ok(handler.includes('var assignmentStartYear = Number(a.startYear)'));
  assert.ok(handler.includes('assignmentStartYear > y'));
  assert.ok(handler.indexOf('terminalWealthSnapshot') < handler.indexOf('household.wealth = 0'));
  assert.ok(handler.includes("reason: 'Last household member died'"));
});

test('household closure history is projected only through the selected year', () => {
  const queries = read('js/households/household-queries.js');
  const start = queries.indexOf('function _snapshotTerminalWealth');
  const end = queries.indexOf('function _snapshotHousehold', start);
  const helper = queries.slice(start, end);
  assert.ok(helper.includes('terminalWealthHistory'));
  assert.ok(helper.includes('candidate.year > referenceYear'));
  assert.ok(helper.includes('legacySnapshot.year <= referenceYear'));
  assert.ok(queries.includes('_snapshotTerminalWealth(household, year)'));
});

test('household closure history selects the latest snapshot not later than the requested year', () => {
  const queries = read('js/households/household-queries.js');
  const start = queries.indexOf('function _snapshotTerminalWealth');
  const end = queries.indexOf('function _snapshotHousehold', start);
  const helperSource = queries.slice(start, end).trim().replace(/;$/, '');
  const snapshotAtYear = vm.runInNewContext('(' + helperSource + ')');
  const household = {
    economy: {
      terminalWealthHistory: [
        { year: 1920, wealth: 100, resources: { food: 10 } },
        { year: 1930, wealth: 25, resources: { food: 2 } }
      ],
      terminalWealthSnapshot: { year: 1930, wealth: 25, resources: { food: 2 } }
    }
  };

  assert.equal(snapshotAtYear(household, 1925).year, 1920);
  assert.equal(snapshotAtYear(household, 1925).wealth, 100);
  assert.equal(snapshotAtYear(household, 1935).year, 1930);
  assert.equal(snapshotAtYear(household, 1910), null);
  assert.equal(household.economy.terminalWealthHistory.length, 2);
});

test('former members are projected from completed character household history', () => {
  const queries = read('js/households/household-queries.js');
  const start = queries.indexOf('function getFormerHouseholdMembers');
  const end = queries.indexOf('function getHouseholdHead', start);
  const query = queries.slice(start, end);
  assert.ok(query.includes('_getCharacters()'));
  assert.ok(query.includes('character.householdHistory'));
  assert.ok(query.includes('entry.leftYear === null'));
  assert.ok(query.includes('activeIds[character.id]'));
  assert.ok(queries.includes('getFormerHouseholdMembers: getFormerHouseholdMembers'));
});

test('members tab separates departed people from current members', () => {
  const source = read('js/tabs/household-members-tab.js');
  assert.ok(source.includes('queryApi.getFormerHouseholdMembersAtYear(householdId, year)'));
  assert.ok(source.includes('(d.formerMembers || []).concat(deceased)'));
  assert.ok(source.includes("? 'Left'"));
  assert.ok(source.includes('member.leftReason'));
});

test('economy tab displays frozen closure wealth and distinguishes unknown or preserved balances', () => {
  const source = read('js/tabs/household-economy-tab.js');
  assert.ok(source.includes('_renderTerminalWealthSnapshot(d)'));
  assert.ok(source.includes('terminalWealthSnapshot'));
  assert.ok(source.includes('Wealth at household closure'));
  assert.ok(source.includes('snapshot.wealthKnown === false'));
  assert.ok(source.includes('snapshot.currentWealthPreserved === true'));
  assert.match(source, /getHouseholdSnapshotAtYear\(\s*householdId,\s*year\s*\)/);
  const queries = read('js/households/household-queries.js');
  assert.ok(queries.includes('wealthAtClosure'));
});

test('mobile household tabs show icon-only controls with accessible names', () => {
  const html = read('HouseholdManager.html');
  const shellCss = read('css/manager-shell.css');
  assert.ok(shellCss.includes('.manager-subtab-label') || shellCss.includes('.shell-label'));
  assert.ok(shellCss.includes('manager-subtab-icon') || shellCss.includes('data-shell-icon'));
  for (const label of ['Overview', 'Members', 'Departments', 'Economy', 'Holdings', 'Activity']) {
    assert.ok(html.includes('aria-label="' + label + '"'));
  }
});

test('economy typography uses one consistent body-font system', () => {
  const css = read('css/household-manager.css');
  assert.match(css, /body\s*\{[^}]*font-family:\s*var\(--f-body\)/s);
  assert.ok(css.includes('.hh-economy-tab .hh-econ-enterprise-row'));
});


test('household overview distinguishes consolidated net worth from shared cash', () => {
  const overview = read('js/tabs/household-overview-tab.js');
  assert.ok(overview.includes('getHouseholdNetWorth(householdId, { year: year })'));
  assert.ok(overview.includes("'Consolidated Net Worth'"));
  assert.ok(overview.includes("'Household Cash'"));
});

test('household economy delegates net worth to WealthSystem and keeps cash APIs separate', () => {
  const source = read('js/households/household-economy.js');
  assert.ok(source.includes('wealth.getHouseholdNetWorth(householdId, options || {})'));
  assert.ok(source.includes('function getHouseholdDisposableCash(householdId)'));
  assert.ok(source.includes('return getHouseholdWealth(householdId)'));
  assert.ok(source.includes('getHouseholdEconomicTier: getHouseholdEconomicTier'));
});

test('character employment records are separate from profession salary fields', () => {
  const factory = read('js/character/character-factory.js');
  const commands = read('js/character/character-commands.js');
  assert.ok(factory.includes('employmentHistory: []'));
  assert.ok(commands.includes('function addEmploymentRecord'));
  assert.ok(commands.includes('function endEmploymentRecord'));
  assert.ok(commands.includes('employmentHistory: true'));
});


test('member employment income is reported separately and is not household cash by default', () => {
  const economy = read('js/households/household-economy.js');
  const start = economy.indexOf('function calculateAnnualIncome');
  const end = economy.indexOf('function calculateAnnualExpenses', start);
  const annualIncome = economy.slice(start, end);
  assert.ok(annualIncome.includes('options.includeMemberEmployment === true'));
  const annualProcessStart = economy.indexOf('function processAnnualEconomy');
  const annualProcessEnd = economy.indexOf('function catchUpHouseholdEconomies', annualProcessStart);
  const annualProcess = economy.slice(annualProcessStart, annualProcessEnd);
  assert.ok(annualProcess.includes('calculateAnnualIncome(householdId, { year: year })'));
  const tab = read('js/tabs/household-economy-tab.js');
  assert.ok(tab.includes("'Member Employment (Personal)'"));
  assert.ok(tab.includes('not added to household cash unless transferred'));
});


test('household annual staff expenses use active annual service wages, not a flat per-member assumption', () => {
  const economy = read('js/households/household-economy.js');
  const helperStart = economy.indexOf('function calculateAnnualStaffWages');
  const helperEnd = economy.indexOf('function calculateAnnualExpenses', helperStart);
  const helper = economy.slice(helperStart, helperEnd);
  assert.ok(helper.includes("relationships.getByType('service'"));
  assert.ok(helper.includes('householdQueries.getCharacterHouseholdAtYear'));
  assert.ok(helper.includes("relationships.getByType('service')"));
  assert.ok(!helper.includes("{ activeOnly: true }"));
  assert.ok(!helper.includes("relationship.status !== 'ongoing'"));
  assert.ok(helper.includes('relationship.startYear > year'));
  assert.ok(helper.includes('relationship.endYear < year'));
  assert.ok(helper.includes('_getServiceWageAtYear(relationship, year)'));
  assert.ok(economy.includes('metadata.wageHistory'));
  const expenseStart = economy.indexOf('function calculateAnnualExpenses');
  const expenseEnd = economy.indexOf('function computeNetAnnualChange', expenseStart);
  const expenses = economy.slice(expenseStart, expenseEnd);
  assert.ok(expenses.includes('calculateAnnualStaffWages(householdId, year)'));
  assert.ok(!expenses.includes('expenses += 8'));
  assert.ok(economy.includes('calculateAnnualStaffWages: calculateAnnualStaffWages'));
});


test('historical employer household lookup reconstructs membership at the wage year', () => {
  const queries = read('js/households/household-queries.js');
  assert.match(queries, /function getCharacterHouseholdAtYear\(characterId, referenceYear\)/);
  assert.match(queries, /getHouseholdMembersAtYear\(household\.id, referenceYear\)/);
  assert.match(queries, /getCharacterHouseholdAtYear: getCharacterHouseholdAtYear/);
});
