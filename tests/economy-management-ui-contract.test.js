'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const EconomyManagementUI = require('../js/economy/economy-management-ui.js');

const root = path.resolve(__dirname, '..');
const read = file => fs.readFileSync(path.join(root, file), 'utf8');

test('Character Manager loads employment and economy management after their services', () => {
  const html = read('CharacterManager.html');
  const recurring = html.indexOf('js/economy/recurring-payments.js');
  const employment = html.indexOf('js/economy/employment-history.js');
  const ui = html.indexOf('js/economy/economy-management-ui.js');
  const tab = html.indexOf('js/tabs/character-economy-tab.js');
  assert.ok(recurring >= 0 && employment >= 0 && ui > recurring && ui > employment && tab > ui);
  assert.ok(html.includes('css/economy-management.css'));
});

test('Household Manager loads the shared recurring payment manager and its styles', () => {
  const html = read('HouseholdManager.html');
  assert.ok(html.indexOf('js/economy/recurring-payments.js') < html.indexOf('js/economy/economy-management-ui.js'));
  assert.ok(html.indexOf('js/economy/economy-management-ui.js') < html.indexOf('js/tabs/household-economy-tab.js'));
  assert.ok(html.includes('css/economy-management.css'));
});

test('Character economy exposes employment and recurring schedule management', () => {
  const tab = read('js/tabs/character-economy-tab.js');
  assert.match(tab, /data-action="manage-employment"/);
  assert.match(tab, /data-action="manage-recurring"/);
  assert.match(tab, /openEmploymentManager/);
  assert.match(tab, /openRecurringPaymentsManager/);
});

test('Household economy exposes recurring schedule management', () => {
  const tab = read('js/tabs/household-economy-tab.js');
  assert.match(tab, /data-action="manage-recurring"/);
  assert.match(tab, /openRecurringPaymentsManager/);
});

test('recurring manager exposes endpoint, account, schedule, status and transfer-history controls', () => {
  const ui = read('js/economy/economy-management-ui.js');
  for (const token of [
    'payerType', 'payerId', 'recipientType', 'recipientId',
    'sourceAccountId', 'destinationAccountId', 'amount', 'currency',
    'frequency', 'startDate', 'endDate', 'nextDueDate',
    'pauseRecurringPayment', 'resumeRecurringPayment',
    'completeRecurringPayment', 'getTransfersForParty',
    'createRecurringPayment', 'updateRecurringPayment'
  ]) assert.ok(ui.includes(token), 'missing recurring manager capability: ' + token);
  assert.match(ui, /Transfers move existing balances/);
  assert.match(ui, /not income, profit, or expenses/);
});

test('employment manager supports dated concurrent job records without inventing pay', () => {
  const ui = read('js/economy/economy-management-ui.js');
  for (const token of [
    'employerName', 'employerId', 'roleName', 'startDate', 'endDate',
    'employmentType', 'salary', 'currency', 'paymentFrequency',
    'hoursPerWeek', 'service.add', 'service.update', "generateId('employment')",
    'service.remove', 'service.getHistory'
  ]) assert.ok(ui.includes(token), 'missing employment manager capability: ' + token);
  assert.match(ui, /leave blank if unknown/);
  assert.match(ui, /Professions are separate and have not been migrated/);
  assert.match(ui, /if \(form\.dataset\.id\) \{\s*result = service\.update\(characterId, form\.dataset\.id, d\);\s*\} else \{\s*d\.id =/);
});

test('economy management styles collapse forms and action rows for mobile', () => {
  const css = read('css/economy-management.css');
  assert.match(css, /grid-template-columns:repeat\(2,minmax\(0,1fr\)\)/);
  assert.match(css, /@media \(max-width:640px\)/);
  assert.match(css, /grid-template-columns:minmax\(0,1fr\)/);
});

test('name documentation reflects the active culture-keyed model, not retired country keys', () => {
  const readme = read('docs/modules/names/README.md');
  const legacy = read('docs/modules/names/name-docs.txt');
  assert.match(readme, /masterData\.data\.nameLists/);
  assert.match(readme, /culture ID/);
  assert.match(readme, /openCharacterSelector/);
  assert.match(readme, /hierarchical location picker/);
  assert.match(legacy, /previous name-docs\.txt described the retired country-keyed implementation/i);
});

test('culture name editor remains culture-scoped and does not add irrelevant location or character pickers', () => {
  const tab = read('js/tabs/culture-names-tab.js');
  assert.match(tab, /NQ\.getNameList\(culture\.id\)/);
  assert.match(tab, /NC\.addNameToList\(culture\.id/);
  assert.match(tab, /NC\.setCultureSurnameRules\(culture\.id/);
  assert.doesNotMatch(tab, /openCharacterSelector|buildLocationDropdown/);
});


test('economy management UI module parses and exports both managers', () => {
  assert.equal(typeof EconomyManagementUI.openRecurringPaymentsManager, 'function');
  assert.equal(typeof EconomyManagementUI.openEmploymentManager, 'function');
});
