'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');

function setup(histories, members) {
  global.window = {
    CharacterCommands: { getEmploymentHistory(id) { return (histories[id] || []).map(x => ({ ...x })); } },
    HouseholdQueries: { getHouseholdMembers(id, options) { return (members || []).filter(m => !m.joinedYear || m.joinedYear <= options.referenceYear); } },
    CharacterState: {
      getAllCharacters() { return Object.keys(histories).map(id => ({ id })); },
      getLiveCharacterForMutation(id) { return { id, employmentHistory: histories[id] || [] }; }
    }
  };
  delete require.cache[require.resolve('../js/economy/employment-history.js')];
  return require('../js/economy/employment-history.js');
}

const job = (id, salary, paymentFrequency, startDate, endDate, extra = {}) => ({
  id, employerName: 'Employer ' + id, roleId: id, startDate, endDate: endDate || null,
  salary, currency: 'G', paymentFrequency, employmentType: 'full_time',
  hoursPerWeek: paymentFrequency === 'hourly' ? 20 : null, ...extra
});

test('annual salary is calculated from monthly, weekly, annual and hourly pay frequencies', () => {
  const E = setup({
    celeste: [job('monthly', 1000, 'monthly', '2019-01-01'), job('annual', 12000, 'annual', '2019-01-01')],
    daniel: [job('weekly', 500, 'weekly', '2019-01-01'), job('hourly', 20, 'hourly', '2019-01-01')]
  });
  assert.equal(E.calculateAnnualIncome('celeste', 2019).amount, 24000);
  assert.equal(E.calculateAnnualIncome('daniel', 2019).amount, 46800);
});


test('new employment salary values are annual G amounts without a frequency field', () => {
  const E = setup({ celeste: [job('annual-direct', 36000, null, '2019-01-01', null, { status: 'active' })] });
  const result = E.calculateAnnualIncome('celeste', 2019);
  assert.equal(result.success, true);
  assert.equal(result.amount, 36000);
  assert.equal(E.validateIntegrity().valid, true);
});

test('employment dates limit annual income to the active part of the year', () => {
  const E = setup({ celeste: [job('ended', 1200, 'monthly', '2019-01-01', '2019-06-30')] });
  const result = E.calculateAnnualIncome('celeste', 2019);
  assert.equal(result.success, true);
  assert.ok(result.amount > 7100 && result.amount < 7200);
  assert.equal(E.calculateAnnualIncome('celeste', 2020).amount, 0);
});

test('multiple concurrent jobs are added and foreign currency income is disclosed, not converted', () => {
  const E = setup({ celeste: [
    job('one', 1000, 'monthly', '2019-01-01'),
    job('two', 500, 'monthly', '2019-07-01'),
    job('foreign', 900, 'monthly', '2019-01-01', null, { currency: 'GBP' })
  ] });
  const result = E.calculateAnnualIncome('celeste', 2019, { currency: 'G' });
  assert.ok(result.amount > 14900 && result.amount < 15100);
  assert.equal(result.included.length, 2);
  assert.equal(result.excludedOtherCurrencies.length, 1);
});

test('household employment income uses only members present in the requested year', () => {
  const histories = {
    celeste: [job('celeste-job', 1000, 'monthly', '2019-01-01')],
    daniel: [job('daniel-job', 2000, 'monthly', '2019-01-01')],
    former: [job('former-job', 5000, 'monthly', '2019-01-01')]
  };
  const members = [
    { characterId: 'celeste', type: 'family', joinedYear: 2010, isDeceased: false },
    { characterId: 'daniel', type: 'family', joinedYear: 2019, isDeceased: false }
  ];
  const E = setup(histories, members);
  const result = E.calculateHouseholdAnnualIncome('hh1', 2019);
  assert.equal(result.amount, 36000);
  assert.equal(result.byCharacter.length, 2);
});

test('employment history commands own the embedded field and profession salary is no longer the household income source', () => {
  const fs = require('node:fs');
  const commands = fs.readFileSync(require.resolve('../js/character/character-commands.js'), 'utf8');
  const economy = fs.readFileSync(require.resolve('../js/households/household-economy.js'), 'utf8');
  assert.match(commands, /employmentHistory: true/);
  assert.match(commands, /function addEmploymentRecord/);
  assert.match(commands, /employmentType === 'self_employed'/);
  assert.match(commands, /Self-employed employment requires a workLocationId/);
  assert.match(commands, /function endEmploymentRecord/);
  assert.match(economy, /employmentHistory\.calculateHouseholdAnnualIncome/);
  assert.doesNotMatch(economy, /if \(_isFiniteNumber\(p\.baseSalary\)\) income \+= p\.baseSalary/);
});


test('self-employed income can be recorded without an employer and retains its work location', () => {
  const selfEmployment = job('self-employed', 24000, 'annual', '2019-01-01', null, {
    employerName: null,
    employerId: null,
    employmentType: 'self_employed',
    workLocationId: 'village-market',
    status: 'active'
  });
  const E = setup({ celeste: [selfEmployment] });
  const result = E.calculateAnnualIncome('celeste', 2019);
  assert.equal(result.success, true);
  assert.equal(result.amount, 24000);
  assert.equal(result.included[0].employmentType, 'self_employed');
  assert.equal(result.included[0].workLocationId, 'village-market');
  assert.equal(result.included[0].employerName, null);
  assert.equal(E.validateIntegrity().valid, true);
});

test('self-employed records without a work location fail integrity validation', () => {
  const selfEmployment = job('self-employed', 24000, 'annual', '2019-01-01', null, {
    employerName: null,
    employerId: null,
    employmentType: 'self_employed'
  });
  const E = setup({ celeste: [selfEmployment] });
  const result = E.validateIntegrity();
  assert.equal(result.valid, false);
  assert.ok(result.errors.some(error => error.includes('needs a workLocationId')));
});

test('self-employed records cannot also declare an employer', () => {
  const selfEmployment = job('self-employed', 24000, 'annual', '2019-01-01', null, {
    employmentType: 'self_employed',
    workLocationId: 'village-market',
    status: 'active'
  });
  const E = setup({ celeste: [selfEmployment] });
  const result = E.validateIntegrity();
  assert.equal(result.valid, false);
  assert.ok(result.errors.some(error => error.includes('must not specify an employer')));
});


test('Character Skills tab exposes dated employment and employer-free self-employment controls', () => {
  const fs = require('node:fs');
  const skills = fs.readFileSync(require.resolve('../js/tabs/character-skills-tab.js'), 'utf8');
  assert.match(skills, /data-action="add-employment"/);
  assert.match(skills, /data-action="end-employment"/);
  assert.match(skills, /data-action="remove-employment"/);
  assert.match(skills, /self_employed.*Self-employed/);
  assert.match(skills, /work location is required/i);
  assert.match(skills, /Annual salary \/ income \(optional, G per year\)/);
  assert.match(skills, /currency: 'G'/);
  assert.doesNotMatch(skills, /skills-employment-frequency/);
  assert.doesNotMatch(skills, /skills-employment-hours/);
  assert.match(skills, /getRootPlaces/);
  assert.match(skills, /getPlacesByParent/);
  assert.match(skills, /CC\.addEmploymentRecord/);
});


test('employment history exposes a defensive year projection with inclusive overlap boundaries', () => {
  const histories = {
    celeste: [
      job('full-year', 24000, 'annual', '2019-01-01', null),
      job('mid-year', 12000, 'annual', '2019-07-01', '2020-06-30'),
      job('future', 18000, 'annual', '2021-01-01', null),
      job('past', 6000, 'annual', '2017-01-01', '2018-12-31')
    ]
  };
  const E = setup(histories);
  const projection = E.getAtYear('celeste', 2019);
  assert.equal(projection.success, true);
  assert.equal(projection.records.length, 2);
  const byId = Object.fromEntries(projection.records.map(item => [item.employment.id, item]));
  assert.equal(byId['full-year'].activeDays, 365);
  assert.equal(byId['full-year'].overlapStart, '2019-01-01');
  assert.equal(byId['full-year'].overlapEnd, '2019-12-31');
  assert.equal(byId['mid-year'].activeDays, 184);
  assert.equal(byId['mid-year'].overlapStart, '2019-07-01');
  assert.equal(byId['mid-year'].overlapEnd, '2019-12-31');
  assert.equal(projection.year, 2019);
  assert.equal(E.getAtYear('celeste', 2021).records.length, 2);
  assert.equal(histories.celeste[0].endDate, null, 'query must not mutate source records');
});

test('employment income uses the shared year projection and rejects invalid date records', () => {
  const E = setup({
    celeste: [
      job('valid', 12000, 'annual', '2019-01-01', '2019-12-31'),
      job('invalid', 50000, 'annual', '2019-02-30', null)
    ]
  });
  const result = E.calculateAnnualIncome('celeste', 2019);
  assert.equal(result.success, true);
  assert.equal(result.amount, 12000);
  assert.equal(result.employmentCount, 1);
});


test('employment death source identity survives canonical normalization and update allowlisting', () => {
  const fs = require('node:fs');
  const commands = fs.readFileSync(require.resolve('../js/character/character-commands.js'), 'utf8');
  assert.match(commands, /endReasonSourceEventId: typeof input\.endReasonSourceEventId === 'string'/);
  assert.match(commands, /input\.endReasonSourceEventId != null && \(typeof input\.endReasonSourceEventId !== 'string'/);
  assert.match(commands, /'hoursPerWeek', 'notes', 'endReasonSourceEventId'/);
  assert.match(commands, /updates\.endReasonSourceEventId = sourceEventId/);
});
