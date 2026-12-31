'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');

function setup(options = {}) {
  const enterprises = options.enterprises || [];
  const characters = options.characters || [];
  const histories = options.histories || {};
  const departments = options.departments || [];
  const assignments = options.assignments || [];
  const salaries = options.salaries || {};
  const serviceRelationships = options.serviceRelationships || [];
  const employerHouseholds = options.employerHouseholds || {};

  global.window = {
    SettlementQueries: { getSettlementData() { return { id: 'town' }; } },
    getLocationPopulationCount() { return 100; },
    getCurrentYear() { return options.year || 2025; },
    LocationQueries: { getAllSubLocationIds() { return ['district']; } },
    IndustryQueries: {
      getLocationEnterprisesSummary(locationId) {
        return enterprises.filter(e => e.locationId === locationId).map(e => ({
          id: e.id,
          workerCount: (e.workerList || []).length,
          wages: e.wages || 0,
          totalWages: (e.workerList || []).reduce((total, workerId) => {
            const override = e.workerWages && e.workerWages[workerId];
            return total + (override !== undefined && override !== null ? override : (e.wages || 0));
          }, 0),
          ownerType: e.ownerType || 'character',
          ownershipType: e.ownershipType || 'private'
        }));
      },
      getEnterprisesByLocation(locationId) {
        return enterprises.filter(e => e.locationId === locationId);
      }
    },
    CharacterState: { getAllCharacters() { return characters.map(id => ({ id })); } },
    CharacterCommands: {
      getEmploymentHistory(id) { return (histories[id] || []).map(record => ({ ...record })); }
    },
    RelationshipQueries: {
      getByType(type) {
        return serviceRelationships.filter(record => record.type === type);
      }
    },
    HouseholdQueries: {
      getCharacterHousehold(id) { return employerHouseholds[id] || null; }
    },
    GovernmentQueries: {
      getDepartmentsByLocation(locationId) {
        return departments.filter(d => d.locationId === locationId);
      },
      getAssignmentsForDepartment(departmentId) {
        return assignments.filter(a => a.departmentId === departmentId).map(a => ({ ...a }));
      }
    },
    GovernmentEconomy: {
      calculatePositionSalary(departmentId, positionId) {
        const value = salaries[departmentId + ':' + positionId];
        return value === undefined ? 0 : value;
      }
    }
  };

  delete require.cache[require.resolve('../js/settlement/settlement-employment-queries.js')];
  require('../js/settlement/settlement-employment-queries.js');
  return global.window.SettlementEmploymentQueries;
}

function selfEmployment(id, workLocationId) {
  return {
    id,
    employmentType: 'self_employed',
    workLocationId,
    startDate: '2020-01-01',
    endDate: null,
    status: 'active'
  };
}

test('Government appointments contribute state employment and annual G payroll', () => {
  const Q = setup({
    departments: [{ id: 'dept', locationId: 'district' }],
    assignments: [
      { id: 'a1', departmentId: 'dept', characterId: 'official-a', positionId: 'mayor', startYear: 2020, endYear: null },
      // A future end year must remain active in the 2025 snapshot.
      { id: 'a2', departmentId: 'dept', characterId: 'official-b', positionId: 'clerk', startYear: 2022, endYear: 2026 }
    ],
    salaries: { 'dept:mayor': 1200, 'dept:clerk': 600 }
  });

  const result = Q.getEmployment('town');
  assert.equal(result.stateEmployed, 2);
  assert.equal(result.totalEmployed, 2);
  assert.equal(result.totalWages, 1800);
  assert.equal(result.wageEmploymentCount, 2);
  assert.equal(result.averageWage, 900);
});

test('future and ended Government appointments are excluded from selected-year employment', () => {
  const Q = setup({
    departments: [{ id: 'dept', locationId: 'district' }],
    assignments: [
      { id: 'future', departmentId: 'dept', characterId: 'future', positionId: 'p1', startYear: 2026, endYear: null },
      { id: 'ended', departmentId: 'dept', characterId: 'former', positionId: 'p2', startYear: 2020, endYear: 2024 }
    ],
    salaries: { 'dept:p1': 100, 'dept:p2': 200 }
  });

  const result = Q.getEmployment('town');
  assert.equal(result.stateEmployed, 0);
  assert.equal(result.totalEmployed, 0);
  assert.equal(result.totalWages, 0);
});

test('Government payroll is retained for concurrent jobs without double-counting people', () => {
  const Q = setup({
    enterprises: [{
      id: 'workshop',
      locationId: 'town',
      workerList: ['official'],
      wages: 400
    }],
    departments: [{ id: 'dept', locationId: 'district' }],
    assignments: [
      { id: 'gov-job', departmentId: 'dept', characterId: 'official', positionId: 'clerk', startYear: 2020, endYear: null }
    ],
    salaries: { 'dept:clerk': 600 }
  });

  const result = Q.getEmployment('town');
  assert.equal(result.totalEmployed, 1);
  assert.equal(result.stateEmployed, 0);
  assert.equal(result.privateEmployed, 1);
  assert.equal(result.totalWages, 1000);
  assert.equal(result.wageEmploymentCount, 1);
  assert.equal(result.averageWage, 1000);
});

test('paid Government appointment remains wage employment alongside self-employment', () => {
  const Q = setup({
    characters: ['official'],
    histories: { official: [selfEmployment('side-business', 'district')] },
    departments: [{ id: 'dept', locationId: 'district' }],
    assignments: [
      { id: 'gov-job', departmentId: 'dept', characterId: 'official', positionId: 'clerk', startYear: 2020, endYear: null }
    ],
    salaries: { 'dept:clerk': 600 }
  });

  const result = Q.getEmployment('town');
  assert.equal(result.totalEmployed, 1);
  assert.equal(result.selfEmployed, 1);
  assert.equal(result.stateEmployed, 0);
  assert.equal(result.totalWages, 600);
  assert.equal(result.wageEmploymentCount, 1);
  assert.equal(result.averageWage, 600);
});

test('Government and household service payroll share one wage-earner denominator', () => {
  const Q = setup({
    departments: [{ id: 'dept', locationId: 'district' }],
    assignments: [
      { id: 'gov-job', departmentId: 'dept', characterId: 'worker', positionId: 'clerk', startYear: 2020, endYear: null }
    ],
    salaries: { 'dept:clerk': 600 },
    serviceRelationships: [{
      id: 'service-job',
      type: 'service',
      status: 'ongoing',
      participantA: 'employer',
      participantB: 'worker',
      startYear: 2020,
      endYear: null,
      metadata: { wage: 100 }
    }],
    employerHouseholds: { employer: { id: 'household', locationId: 'district' } }
  });

  const result = Q.getEmployment('town');
  assert.equal(result.totalEmployed, 1);
  assert.equal(result.stateEmployed, 1);
  assert.equal(result.householdEmployees, 0);
  assert.equal(result.totalWages, 700);
  assert.equal(result.wageEmploymentCount, 1);
  assert.equal(result.averageWage, 700);
});

test('unpaid or unavailable Government salary still counts as employment, not payroll', () => {
  const Q = setup({
    departments: [{ id: 'dept', locationId: 'district' }],
    assignments: [
      { id: 'gov-job', departmentId: 'dept', characterId: 'official', positionId: 'volunteer', startYear: 2020, endYear: null }
    ],
    salaries: { 'dept:volunteer': 0 }
  });

  const result = Q.getEmployment('town');
  assert.equal(result.stateEmployed, 1);
  assert.equal(result.totalEmployed, 1);
  assert.equal(result.totalWages, 0);
  assert.equal(result.wageEmploymentCount, 0);
  assert.equal(result.averageWage, 0);
});
