'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');

function setup(options = {}) {
  const enterprises = options.enterprises || [];
  const characters = options.characters || [];
  const histories = options.histories || {};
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
            return total + (override !== undefined && override !== null
              ? override
              : (e.wages || 0));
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
      getByType(type, filters) {
        return serviceRelationships.filter(record => record.type === type
          && (!filters || filters.activeOnly !== true || record.status === 'ongoing'));
      }
    },
    HouseholdQueries: {
      getCharacterHousehold(id) { return employerHouseholds[id] || null; }
    }
  };
  delete require.cache[require.resolve('../js/settlement/settlement-employment-queries.js')];
  require('../js/settlement/settlement-employment-queries.js');
  return global.window.SettlementEmploymentQueries;
}

function selfEmployment(id, workLocationId, startDate = '2020-01-01', endDate = null) {
  return {
    id,
    employmentType: 'self_employed',
    workLocationId,
    employerId: null,
    employerName: null,
    startDate,
    endDate,
    status: endDate ? 'ended' : 'active',
    salary: null,
    paymentFrequency: null
  };
}

test('active self-employed people count in the settlement where their work is located', () => {
  const Q = setup({
    characters: ['artisan'],
    histories: { artisan: [selfEmployment('craft-1', 'district')] }
  });
  const result = Q.getEmployment('town');
  assert.equal(result.totalEmployed, 1);
  assert.equal(result.privateEmployed, 1);
  assert.equal(result.selfEmployed, 1);
  assert.equal(result.wageEmploymentCount, 0);
  assert.equal(result.totalWages, 0);
  assert.equal(result.averageWage, 0);
});

test('future and ended self-employment records are not counted as current jobs', () => {
  const Q = setup({
    characters: ['future', 'former'],
    histories: {
      future: [selfEmployment('future-job', 'district', '2026-01-01')],
      former: [selfEmployment('old-job', 'district', '2020-01-01', '2024-12-31')]
    }
  });
  const result = Q.getEmployment('town');
  assert.equal(result.totalEmployed, 0);
  assert.equal(result.selfEmployed, 0);
});

test('self-employed people already counted as enterprise workers are not double-counted', () => {
  const Q = setup({
    characters: ['artisan'],
    enterprises: [{
      id: 'workshop',
      locationId: 'town',
      workerList: ['artisan'],
      wages: 100,
      ownerType: 'character',
      ownershipType: 'private'
    }],
    histories: { artisan: [selfEmployment('craft-1', 'town')] }
  });
  const result = Q.getEmployment('town');
  assert.equal(result.totalEmployed, 1);
  assert.equal(result.selfEmployed, 0);
  assert.equal(result.privateEmployed, 1);
  assert.equal(result.totalWages, 100);
  assert.equal(result.averageWage, 100);
});

test('self-employment outside the settlement hierarchy is excluded', () => {
  const Q = setup({
    characters: ['traveller'],
    histories: { traveller: [selfEmployment('remote-work', 'another-town')] }
  });
  const result = Q.getEmployment('town');
  assert.equal(result.totalEmployed, 0);
  assert.equal(result.selfEmployed, 0);
});


test('enterprise wage totals respect individual worker wage overrides', () => {
  const Q = setup({
    enterprises: [{
      id: 'guild',
      locationId: 'town',
      workerList: ['worker-a', 'worker-b', 'worker-c'],
      wages: 100,
      workerWages: { 'worker-b': 175, 'worker-c': 60 },
      ownerType: 'character',
      ownershipType: 'private'
    }]
  });
  const result = Q.getEmployment('town');
  assert.equal(result.totalEmployed, 3);
  assert.equal(result.totalWages, 335);
  assert.equal(result.averageWage, 112);
});


test('active household servants count as employed in their employer household settlement', () => {
  const Q = setup({
    serviceRelationships: [{
      id: 'service-1',
      type: 'service',
      status: 'ongoing',
      participantA: 'employer',
      participantB: 'servant',
      startYear: 2020,
      endYear: null,
      metadata: { wage: 25 }
    }],
    employerHouseholds: { employer: { id: 'household-1', locationId: 'district' } }
  });
  const result = Q.getEmployment('town');
  assert.equal(result.totalEmployed, 1);
  assert.equal(result.privateEmployed, 1);
  assert.equal(result.householdEmployees, 1);
  assert.equal(result.totalWages, 25);
  assert.equal(result.wageEmploymentCount, 1);
  assert.equal(result.averageWage, 25);
});

test('future, ended and out-of-settlement household service relationships are excluded', () => {
  const Q = setup({
    serviceRelationships: [
      { id: 'future', type: 'service', status: 'ongoing', participantA: 'e1', participantB: 's1', startYear: 2026, endYear: null },
      { id: 'ended', type: 'service', status: 'ended', participantA: 'e2', participantB: 's2', startYear: 2020, endYear: 2024 },
      { id: 'remote', type: 'service', status: 'ongoing', participantA: 'e3', participantB: 's3', startYear: 2020, endYear: null }
    ],
    employerHouseholds: {
      e1: { locationId: 'district' },
      e2: { locationId: 'district' },
      e3: { locationId: 'elsewhere' }
    }
  });
  const result = Q.getEmployment('town');
  assert.equal(result.householdEmployees, 0);
  assert.equal(result.totalEmployed, 0);
});

test('household servants already counted in enterprise employment are not double-counted', () => {
  const Q = setup({
    enterprises: [{
      id: 'estate-workshop',
      locationId: 'town',
      workerList: ['servant'],
      wages: 100
    }],
    serviceRelationships: [{
      id: 'service-duplicate',
      type: 'service',
      status: 'ongoing',
      participantA: 'employer',
      participantB: 'servant',
      startYear: 2020,
      endYear: null,
      metadata: { wage: 25 }
    }],
    employerHouseholds: { employer: { locationId: 'district' } }
  });
  const result = Q.getEmployment('town');
  assert.equal(result.totalEmployed, 1);
  assert.equal(result.householdEmployees, 0);
  // A concurrent household service job still contributes its own payroll,
  // while the servant remains one person in the employment denominator.
  assert.equal(result.totalWages, 125);
  assert.equal(result.wageEmploymentCount, 1);
  assert.equal(result.averageWage, 125);
});

test('unpaid household service counts as employment but not wage employment', () => {
  const Q = setup({
    serviceRelationships: [{
      id: 'unpaid-service',
      type: 'service',
      status: 'ongoing',
      participantA: 'employer',
      participantB: 'volunteer',
      startYear: 2020,
      endYear: null,
      metadata: { wage: 0 }
    }],
    employerHouseholds: { employer: { locationId: 'district' } }
  });
  const result = Q.getEmployment('town');
  assert.equal(result.householdEmployees, 1);
  assert.equal(result.totalEmployed, 1);
  assert.equal(result.totalWages, 0);
  assert.equal(result.wageEmploymentCount, 0);
});

test('multiple paid household service jobs retain job-level payroll but deduplicate the person', () => {
  const Q = setup({
    serviceRelationships: [
      {
        id: 'service-a',
        type: 'service',
        status: 'ongoing',
        participantA: 'employer-a',
        participantB: 'servant',
        startYear: 2020,
        endYear: null,
        metadata: { wage: 20 }
      },
      {
        id: 'service-b',
        type: 'service',
        status: 'ongoing',
        participantA: 'employer-b',
        participantB: 'servant',
        startYear: 2021,
        endYear: null,
        metadata: { wage: 30 }
      }
    ],
    employerHouseholds: {
      'employer-a': { locationId: 'district' },
      'employer-b': { locationId: 'district' }
    }
  });
  const result = Q.getEmployment('town');
  assert.equal(result.totalEmployed, 1);
  assert.equal(result.householdEmployees, 1);
  assert.equal(result.totalWages, 50);
  assert.equal(result.wageEmploymentCount, 1);
  assert.equal(result.averageWage, 50);
});


test('paid household service remains wage employment alongside self-employment', () => {
  const Q = setup({
    characters: ['worker'],
    histories: { worker: [selfEmployment('side-business', 'district')] },
    serviceRelationships: [{
      id: 'paid-service',
      type: 'service',
      status: 'ongoing',
      participantA: 'employer',
      participantB: 'worker',
      startYear: 2020,
      endYear: null,
      metadata: { wage: 40 }
    }],
    employerHouseholds: { employer: { locationId: 'district' } }
  });
  const result = Q.getEmployment('town');
  assert.equal(result.totalEmployed, 1);
  assert.equal(result.selfEmployed, 1);
  assert.equal(result.householdEmployees, 0);
  assert.equal(result.totalWages, 40);
  assert.equal(result.wageEmploymentCount, 1);
  assert.equal(result.averageWage, 40);
});
