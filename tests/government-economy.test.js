'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');

test('Government position salary uses the supplied appointment experience in the selected year', () => {
  global.window = {
    GovernmentConstants: {
      SALARY_PROSPERITY_BASE_MODIFIER: 0.8,
      SALARY_PROSPERITY_DIVISOR: 250,
      SALARY_EXPERIENCE_CAP_YEARS: 20,
      SALARY_EXPERIENCE_DIVISOR: 50,
      SALARY_EXPERIENCE_BASE_MODIFIER: 1.0
    },
    GovernmentRules: {
      getSalaryTier() { return { base: 100, multiplier: 1 }; }
    },
    GovernmentQueries: {
      getPosition() { return { priority: 1, salaryOverrides: [] }; },
      getDepartment() { return { locationId: 'town' }; },
      // The current-state filter omits appointments with a future endYear.
      getAssignmentsForPosition() { return []; }
    },
    SettlementProsperityQueries: {
      getProsperityValue() { return 50; }
    },
    getCurrentYearSafe() { return 2025; }
  };

  delete require.cache[require.resolve('../js/government/government-economy.js')];
  const economy = require('../js/government/government-economy.js');
  const salary = economy.calculatePositionSalary('dept', 'position', {
    startYear: 2015,
    endYear: 2026
  });

  // Prosperity modifier is 1.0 and ten years of appointment experience
  // adds 0.2, so the annual salary is 120 G.
  assert.equal(salary, 120);
});
