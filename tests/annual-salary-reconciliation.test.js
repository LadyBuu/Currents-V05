'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const root = path.resolve(__dirname, '..');
const read = relative => fs.readFileSync(path.join(root, relative), 'utf8');

test('annual character salary processing prefers source-keyed household reconciliation', () => {
  const source = read('js/events/annualProcessing.js');
  const start = source.indexOf('function _receiveSalary');
  const end = source.indexOf('// =========================================================================', start);
  const wrapper = source.slice(start, end);
  assert.match(wrapper, /HouseholdEconomy\.reconcileAnnualSalary/);
  assert.ok(wrapper.indexOf('reconcileAnnualSalary') < wrapper.indexOf('window.receiveSalary'));
});

test('annual household salary uses a stable character-and-year source identity', () => {
  const source = read('js/households/household-economy.js');
  const start = source.indexOf('function reconcileAnnualSalary');
  const end = source.indexOf('function getSalaryIncome', start);
  const reconcile = source.slice(start, end);
  assert.match(reconcile, /annual-character-salary:' \+ year \+ ':' \+ characterId/);
  assert.match(reconcile, /options\.sourceKey/);
  assert.match(reconcile, /var delta = salary - previousAmount/);
  assert.match(reconcile, /economy\.salaryIncome = [\s\S]*?\+ delta/);
  assert.match(reconcile, /ledgerEntry\.amount = salary/);
  assert.match(reconcile, /historyEntry\.amount = salary/);
  assert.match(reconcile, /includedInOpeningBalance === true/);
});

test('annual salary reconciliation refuses ambiguous legacy entries and recipient changes', () => {
  const source = read('js/households/household-economy.js');
  const start = source.indexOf('function reconcileAnnualSalary');
  const end = source.indexOf('function getSalaryIncome', start);
  const reconcile = source.slice(start, end);
  assert.match(reconcile, /AMBIGUOUS_LEGACY_SALARY/);
  assert.match(reconcile, /SALARY_HISTORY_MISMATCH/);
  assert.match(reconcile, /SALARY_RECIPIENT_CHANGED/);
});

test('salary history is copied before annual reconciliation mutates its rows', () => {
  const source = read('js/households/household-economy.js');
  const start = source.indexOf('function _copyEconomy');
  const end = source.indexOf('function _recordWealthLedger', start);
  const copy = source.slice(start, end);
  assert.match(copy, /economy\.salaryIncomeHistory = Array\.isArray/);
  assert.match(copy, /Object\.assign\(\{\}, entry\)/);
});
