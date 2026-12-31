'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');

test('Government department salary requirements use the selected year and each appointment experience', () => {
  let requestedYear = null;
  const assignments = [
    { id: 'a1', positionId: 'position', characterId: 'c1', characterName: 'Ada', startYear: 1910, endYear: 1920 },
    { id: 'a2', positionId: 'position-2', characterId: 'c2', characterName: 'Bea', startYear: 1915, endYear: null }
  ];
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
      getPositionPriorityAtYear() { return 1; },
      getDepartment() { return { id: 'dept', name: 'Town Council', locationId: 'town' }; },
      getAssignmentsForDepartment(departmentId, options) {
        requestedYear = options && options.year;
        return assignments;
      },
      getPositionsForDepartment() { return [{ id: 'position' }, { id: 'position-2' }]; }
    },
    SettlementProsperityQueries: {
      getProsperityValue() { return 50; }
    },
    getCurrentYearSafe() { return 2025; }
  };

  delete require.cache[require.resolve('../js/government/government-economy.js')];
  const economy = require('../js/government/government-economy.js');
  const requirements = economy.calculateDepartmentSalaryRequirements('dept', 1919);

  assert.equal(requestedYear, 1919);
  assert.equal(requirements.snapshotYear, 1919);
  assert.equal(requirements.filledPositions, 2);
  assert.equal(requirements.details[0].salary, 118);
  assert.equal(requirements.details[1].salary, 108);
  assert.equal(requirements.totalSalaryRequirement, 226);
});

test('historical Government salary does not use current Settlement prosperity', () => {
  let prosperityCalls = 0;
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
      getPositionPriorityAtYear() { return 1; },
      getDepartment() { return { locationId: 'town' }; },
      getAssignmentsForPosition() { return []; }
    },
    SettlementProsperityQueries: {
      getProsperityValue() { prosperityCalls++; return 100; }
    },
    getCurrentYearSafe() { return 2025; }
  };

  delete require.cache[require.resolve('../js/government/government-economy.js')];
  const economy = require('../js/government/government-economy.js');
  const salary = economy.calculatePositionSalary('dept', 'position', {
    startYear: 2020,
    endYear: null
  }, 2020);

  assert.equal(salary, 100);
  assert.equal(prosperityCalls, 0);
});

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

test('historical Government salary fails closed when position priority history is unknown', () => {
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
      getDepartment() { return { id: 'dept', name: 'Town Council', locationId: 'town' }; },
      getAssignmentsForPosition() { return []; }
    },
    SettlementProsperityQueries: {
      getProsperityValue() { return 100; }
    },
    getCurrentYearSafe() { return 2025; }
  };

  delete require.cache[require.resolve('../js/government/government-economy.js')];
  const economy = require('../js/government/government-economy.js');
  assert.equal(economy.calculatePositionSalary('dept', 'position', null, 1919), null);
  assert.equal(economy.calculatePositionSalary('dept', 'position', null, 1919.5), null);
  assert.equal(economy.calculateDepartmentSalaryRequirements('dept', 1919.5), null);

  global.window.GovernmentQueries.getAssignmentsForDepartment = () => [{
    id: 'a1', positionId: 'position', characterId: 'c1',
    characterName: 'Ada', startYear: 1910, endYear: null
  }];
  global.window.GovernmentQueries.getPositionsForDepartment = () => [{ id: 'position' }];
  const requirements = economy.calculateDepartmentSalaryRequirements('dept', 1919);
  assert.equal(requirements.totalSalaryRequirement, null);
  assert.equal(requirements.salaryCalculationComplete, false);
  assert.equal(requirements.totalPositions, null);
  assert.equal(requirements.vacantPositions, null);
});

test('historical location Government salary refuses current department jurisdiction', () => {
  global.window = {
    GovernmentConstants: {
      SALARY_PROSPERITY_BASE_MODIFIER: 0.8,
      SALARY_PROSPERITY_DIVISOR: 250,
      SALARY_EXPERIENCE_CAP_YEARS: 20,
      SALARY_EXPERIENCE_DIVISOR: 50,
      SALARY_EXPERIENCE_BASE_MODIFIER: 1.0
    },
    GovernmentRules: { getSalaryTier() { return { base: 100, multiplier: 1 }; } },
    GovernmentQueries: { getDepartmentsByLocation() { throw new Error('must not use current jurisdiction'); } },
    SettlementProsperityQueries: { getProsperityValue() { return 50; } },
    getCurrentYearSafe() { return 2025; }
  };
  delete require.cache[require.resolve('../js/government/government-economy.js')];
  const economy = require('../js/government/government-economy.js');
  assert.equal(economy.calculateLocationSalaryRequirements('town', 1919.5), null);
  const result = economy.calculateLocationSalaryRequirements('town', 1919);
  assert.equal(result.totalSalaryRequirement, null);
  assert.equal(result.salaryCalculationComplete, false);
  assert.equal(result.reason.includes('jurisdiction'), true);
});

test('historical Government salary ignores undated legacy overrides but uses dated overrides', () => {
  global.window = {
    GovernmentConstants: {
      SALARY_PROSPERITY_BASE_MODIFIER: 0.8,
      SALARY_PROSPERITY_DIVISOR: 250,
      SALARY_EXPERIENCE_CAP_YEARS: 20,
      SALARY_EXPERIENCE_DIVISOR: 50,
      SALARY_EXPERIENCE_BASE_MODIFIER: 1.0
    },
    GovernmentRules: { getSalaryTier() { return { base: 100, multiplier: 1 }; } },
    GovernmentQueries: {
      getPosition() {
        return { priority: 1, salaryOverrides: [
          { salary: 999 },
          { year: 1910, salary: 77 }
        ] };
      },
      getDepartment() { return { id: 'dept', locationId: 'town' }; },
      getAssignmentsForPosition() { return []; }
    },
    SettlementProsperityQueries: { getProsperityValue() { return 100; } },
    getCurrentYearSafe() { return 2025; }
  };
  delete require.cache[require.resolve('../js/government/government-economy.js')];
  const economy = require('../js/government/government-economy.js');
  assert.equal(economy.calculatePositionSalary('dept', 'position', null, 1919), 77);
});
