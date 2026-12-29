'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');

function setup(options = {}) {
  const enterprises = options.enterprises || [];
  const characters = options.characters || [];
  const histories = options.histories || {};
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
