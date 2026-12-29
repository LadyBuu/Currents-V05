'use strict';

const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const test = require('node:test');

const root = path.join(__dirname, '..');
const read = file => fs.readFileSync(path.join(root, file), 'utf8');

test('Settlement Economy exposes saved budget allocations separately from actual spending', () => {
  const tab = read('js/tabs/settlement-economy-tab.js');
  const modal = read('js/settlement/modals-settlement-economy.js');
  assert.match(tab, /_buildBudgetAllocationSection\(context\)/);
  assert.match(tab, /SettlementQueries\.getBudgetAllocation/);
  assert.match(tab, /data-action="budget-allocation"/);
  assert.match(tab, /openBudgetAllocationModal/);
  assert.match(tab, /not actual spending/i);
  assert.match(modal, /current annual processor does not automatically disburse/i);
});

test('Budget allocation form covers all four stored fields and saves through the command', () => {
  const modal = read('js/settlement/modals-settlement-economy.js');
  for (const field of [
    'educationBudget', 'governmentSalaryBudget',
    'infrastructureBudget', 'militaryBudget'
  ]) {
    assert.match(modal, new RegExp(field));
    assert.match(modal, new RegExp("key: '" + field + "'"));
  }
  assert.match(modal, /setBudgetAllocation\(locationId, update\)/);
  assert.match(modal, /value < 0/);
  assert.match(modal, /isFinite\(value\)/);
  assert.match(modal, /Leave a field blank to keep its current value/);
  assert.match(modal, /data-allocation-total/);
  assert.match(modal, /budgetAllocationYear/);
});

test('Budget allocation rules accept partial non-negative amounts and reject invalid values', () => {
  const window = {
    SettlementFiscalDefinitions: {
      TAX_RATE: { min: 0, max: 50, label: 'Tax Rate' },
      TRADE_TARIFF: { min: 0, max: 30, label: 'Trade Tariff' },
      INDUSTRY_TAX_RATE: { min: 0, max: 30, label: 'Industry Tax Rate' }
    }
  };
  const context = { window };
  vm.runInNewContext(read('js/settlement/settlement-fiscal-rules.js'), context);

  const valid = window.SettlementFiscalRules.validateBudgetAllocation({
    educationBudget: 0,
    militaryBudget: 125.5
  });
  assert.equal(valid.valid, true);
  assert.deepEqual(JSON.parse(JSON.stringify(valid.normalized)), {
    educationBudget: 0,
    militaryBudget: 125.5
  });

  const invalid = window.SettlementFiscalRules.validateBudgetAllocation({
    educationBudget: -1,
    infrastructureBudget: '20',
    militaryBudget: null
  });
  assert.equal(invalid.valid, false);
  assert.equal(invalid.reasons.length, 3);
});

test('Budget allocation command stamps the current year and commits only changed fields', () => {
  let stored = {
    educationBudget: 10,
    governmentSalaryBudget: 20,
    infrastructureBudget: 30,
    militaryBudget: 40
  };
  const commits = [];
  const window = {
    SettlementQueries: { getSettlementData: () => JSON.parse(JSON.stringify(stored)) },
    SettlementFiscalRules: {
      validateBudgetAllocation(input) {
        const normalized = {};
        const reasons = [];
        for (const key of ['educationBudget', 'governmentSalaryBudget', 'infrastructureBudget', 'militaryBudget']) {
          if (input[key] === undefined) continue;
          if (typeof input[key] !== 'number' || !Number.isFinite(input[key]) || input[key] < 0) {
            reasons.push({ code: 'INVALID', field: key });
          } else normalized[key] = input[key];
        }
        return { valid: reasons.length === 0, reasons, normalized };
      }
    },
    SettlementCommandCommit: {
      commit(locationId, candidate, event) {
        stored = candidate;
        commits.push({ locationId, event });
        return event;
      }
    },
    getCurrentYear: () => 73
  };
  vm.runInNewContext(read('js/settlement/settlement-fiscal-commands.js'), { window });

  const result = window.SettlementFiscalCommands.setBudgetAllocation('town-a', {
    educationBudget: 50
  });
  assert.equal(result.success, true);
  assert.equal(result.budgetAllocationYear, 73);
  assert.equal(stored.educationBudget, 50);
  assert.equal(stored.infrastructureBudget, 30);
  assert.equal(commits.length, 1);
  assert.equal(commits[0].event.type, 'budgetAllocationChanged');

  const noop = window.SettlementFiscalCommands.setBudgetAllocation('town-a', {
    educationBudget: 50
  });
  assert.equal(noop.success, true);
  assert.equal(noop.noop, true);
  assert.equal(commits.length, 1);
});

test('Budget allocation form has responsive styling', () => {
  const css = read('css/settlement-manager.css');
  assert.match(css, /\.budget-allocation-form__summary/);
  assert.match(css, /@media \(max-width: 600px\)[\s\S]*?\.budget-allocation-form__summary/);
});
