'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');

function setup() {
  global.CustomEvent = class { constructor(type, options) { this.type = type; this.detail = options && options.detail; } };
  const characters = [
    { id: 'celeste', name: 'Celeste', wealth: 500, isDeceased: false },
    { id: 'daniel', name: 'Daniel', wealth: 100, isDeceased: false }
  ];
  const households = [
    { id: 'parents', name: 'Parents', wealth: 2000, debt: 0 },
    { id: 'grandparents', name: 'Grandparents', wealth: 1200, debt: 0 }
  ];
  const data = {
    characters,
    households,
    characterBankAccounts: [
      { id: 'celeste-bank', characterId: 'celeste', currency: 'G', balance: 1000, status: 'open' },
      { id: 'daniel-bank', characterId: 'daniel', currency: 'G', balance: 0, status: 'open' }
    ],
    recurringPayments: [],
    financialTransfers: [],
    characterFinancialTransactions: []
  };
  global.window = {
    masterData: { data },
    CharacterState: {
      getLiveCharacterForMutation(id) { return characters.find(c => c.id === id) || null; },
      notifyTransactionUpdate() { return window.CrossDomainTransaction.isActive() ? { success: true } : { success: false }; },
      _transactionFlushChanges() { return { success: true }; },
      _transactionDiscardChanges() { return { success: true }; }
    },
    HouseholdState: { _internal: { getHouseholdRecord(id) { return households.find(h => h.id === id) || null; } } },
    HouseholdEconomy: {
      recordExternalWealthChange(record, year, delta, metadata, balanceBefore) {
        const economy = record.economy || (record.economy = {});
        if (!Array.isArray(economy.wealthLedger)) economy.wealthLedger = [];
        if (typeof economy.wealthLedgerStartYear !== 'number') {
          economy.wealthLedgerStartYear = year;
          economy.wealthLedgerOpeningBalance = balanceBefore;
        }
        const included = year < economy.wealthLedgerStartYear;
        if (included) economy.wealthLedgerOpeningBalance += delta;
        economy.wealthLedger.push({
          year, amount: delta, includedInOpeningBalance: included,
          metadata: metadata || {}
        });
        return { success: true };
      }
    },
    HouseholdCommands: { commitTransactionUpdate() { return window.CrossDomainTransaction.isAfterCommit() ? { success: true } : { success: false, reason: 'not after commit' }; } },
    saveMasterData() { return true; },
    getCurrentYear() { return 2019; },
    dispatchEvent() {}
  };
  delete require.cache[require.resolve('../js/core/cross-domain-transaction.js')];
  window.CrossDomainTransaction = require('../js/core/cross-domain-transaction.js');
  delete require.cache[require.resolve('../js/economy/recurring-payments.js')];
  return { R: require('../js/economy/recurring-payments.js'), data, characters, households };
}

test('one-off household-to-character transfer moves balances without creating income', () => {
  const { R, characters, households, data } = setup();
  const before = households[0].wealth + characters[0].wealth;
  const result = R.transfer({ payerType: 'household', payerId: 'parents', recipientType: 'character', recipientId: 'celeste', amount: 400, currency: 'G', datePaid: '2019-02-01', category: 'allowance' });
  assert.equal(result.success, true);
  assert.equal(households[0].wealth, 1600);
  assert.equal(characters[0].wealth, 900);
  assert.equal(households[0].wealth + characters[0].wealth, before);
  assert.equal(data.financialTransfers.length, 1);
  assert.equal(data.financialTransfers[0].type, 'transfer');
  assert.equal(data.financialTransfers[0].status, 'paid');
  assert.equal(households[0].economy.wealthLedger[0].amount, -400);
  assert.equal(households[0].economy.wealthLedger[0].year, 2019);
  assert.equal(households[0].economy.wealthLedger[0].metadata.direction, 'outgoing');
});

test('one-off transfers support personal bank accounts', () => {
  const { R, data } = setup();
  const result = R.transfer({ payerType: 'character', payerId: 'celeste', recipientType: 'character', recipientId: 'daniel', amount: 250, currency: 'G', datePaid: '2019-02-01', sourceAccountId: 'celeste-bank', destinationAccountId: 'daniel-bank' });
  assert.equal(result.success, true);
  assert.equal(data.characterBankAccounts[0].balance, 750);
  assert.equal(data.characterBankAccounts[1].balance, 250);
});

test('insufficient one-off funds create a failed ledger entry without moving balances', () => {
  const { R, households, characters, data } = setup();
  const result = R.transfer({ payerType: 'household', payerId: 'parents', recipientType: 'character', recipientId: 'celeste', amount: 2500, currency: 'G', datePaid: '2019-02-01' });
  assert.equal(result.success, false);
  assert.equal(result.code, 'INSUFFICIENT_FUNDS');
  assert.equal(households[0].wealth, 2000);
  assert.equal(characters[0].wealth, 500);
  assert.equal(data.financialTransfers.length, 1);
  assert.equal(data.financialTransfers[0].status, 'failed');
  assert.equal(result.transfer.id, data.financialTransfers[0].id);
});

test('monthly recurring allowances process once per due date', () => {
  const { R, households, characters, data } = setup();
  const created = R.createRecurringPayment({ id: 'allowance_celeste_parents', payerType: 'household', payerId: 'parents', recipientType: 'character', recipientId: 'celeste', amount: 400, currency: 'G', frequency: 'monthly', startDate: '2019-01-01', nextDueDate: '2019-02-01', category: 'allowance' });
  assert.equal(created.success, true);
  const first = R.processDuePayments('2019-03-01');
  assert.equal(first.success, true);
  assert.equal(first.processed.length, 2);
  assert.equal(households[0].wealth, 1200);
  assert.equal(characters[0].wealth, 1300);
  assert.equal(data.financialTransfers.length, 2);
  const second = R.processDuePayments('2019-03-01');
  assert.equal(second.processed.length, 0);
  assert.equal(data.financialTransfers.length, 2);
});

test('recurring occurrence keys prevent a duplicate after a stale schedule pointer', () => {
  const { R, data } = setup();
  R.createRecurringPayment({ id: 'allowance', payerType: 'household', payerId: 'parents', recipientType: 'character', recipientId: 'celeste', amount: 50, currency: 'G', frequency: 'monthly', startDate: '2019-01-01', nextDueDate: '2019-02-01' });
  R.processDuePayments('2019-02-01');
  data.recurringPayments[0].nextDueDate = '2019-02-01';
  const recovered = R.processDuePayments('2019-02-01');
  assert.equal(recovered.processed.length, 0);
  assert.equal(data.financialTransfers.length, 1);
  assert.equal(data.recurringPayments[0].nextDueDate, '2019-03-01');
});

test('insufficient recurring payments are recorded as failed and pause the schedule', () => {
  const { R, households, characters, data } = setup();
  R.createRecurringPayment({ id: 'too-large', payerType: 'household', payerId: 'parents', recipientType: 'character', recipientId: 'celeste', amount: 2500, currency: 'G', frequency: 'monthly', startDate: '2019-01-01', nextDueDate: '2019-02-01' });
  const result = R.processDuePayments('2019-02-01');
  assert.equal(result.failed.length, 1);
  assert.equal(data.financialTransfers[0].status, 'failed');
  assert.equal(data.recurringPayments[0].status, 'failed');
  assert.equal(households[0].wealth, 2000);
  assert.equal(characters[0].wealth, 500);
});


test('a paid transfer can be reversed once with a linked counter-transfer', () => {
  const { R, households, characters, data } = setup();
  const original = R.transfer({ payerType: 'household', payerId: 'parents', recipientType: 'character', recipientId: 'celeste', amount: 300, currency: 'G', datePaid: '2019-02-01' });
  assert.equal(original.success, true);
  const reversed = R.reverseTransfer(original.transfer.id, 'Correcting a mistaken allowance');
  assert.equal(reversed.success, true);
  assert.equal(households[0].wealth, 2000);
  assert.equal(characters[0].wealth, 500);
  assert.equal(data.financialTransfers.length, 2);
  assert.equal(data.financialTransfers[0].reversedBy, data.financialTransfers[1].id);
  assert.equal(data.financialTransfers[1].reversalOf, data.financialTransfers[0].id);
  assert.equal(households[0].economy.wealthLedger.length, 2);
  assert.equal(households[0].economy.wealthLedger[0].amount, -300);
  assert.equal(households[0].economy.wealthLedger[1].amount, 300);
  assert.equal(R.reverseTransfer(original.transfer.id).success, false);
});


test('a failed persistence rolls back both balances and the transfer ledger', () => {
  const { R, households, characters, data } = setup();
  window.saveMasterData = () => false;
  const result = R.transfer({ payerType: 'household', payerId: 'parents', recipientType: 'character', recipientId: 'celeste', amount: 125, currency: 'G', datePaid: '2019-02-01' });
  assert.equal(result.success, false);
  assert.equal(households[0].wealth, 2000);
  assert.equal(characters[0].wealth, 500);
  assert.equal(data.financialTransfers.length, 0);
});


test('household annual processing invokes recurring transfers at a year-end checkpoint', () => {
  const fs = require('node:fs');
  const source = fs.readFileSync(require.resolve('../js/households/household-economy.js'), 'utf8');
  assert.match(source, /_processRecurringPaymentsThroughYear\(year\)/);
  assert.match(source, /String\(year\)\.padStart\(4, '0'\) \+ '-12-31'/);
  const start = source.indexOf('function processAnnualEconomy');
  const end = source.indexOf('function catchUpHouseholdEconomies', start);
  const annual = source.slice(start, end);
  assert.ok(annual.indexOf('var transferProcessing = _processRecurringPaymentsThroughYear(year)') < annual.indexOf('var oldWealth ='));
  assert.doesNotMatch(source, /financialTransfers[^\n]*income/);
});


test('a failed schedule can resume on the next occurrence after funds are restored', () => {
  const { R, households, characters, data } = setup();
  R.createRecurringPayment({ id: 'recoverable', payerType: 'household', payerId: 'parents', recipientType: 'character', recipientId: 'celeste', amount: 2500, currency: 'G', frequency: 'monthly', startDate: '2019-01-01', nextDueDate: '2019-02-01' });
  R.processDuePayments('2019-02-01');
  assert.equal(data.recurringPayments[0].status, 'failed');
  households[0].wealth = 3000;
  const resumed = R.resumeRecurringPayment('recoverable');
  assert.equal(resumed.success, true);
  assert.equal(data.recurringPayments[0].nextDueDate, '2019-03-01');
  const next = R.processDuePayments('2019-03-01');
  assert.equal(next.processed.length, 1);
  assert.equal(households[0].wealth, 500);
  assert.equal(characters[0].wealth, 3000);
});


test('completed schedules retain valid terminal state and transfer references', () => {
  const { R, data } = setup();
  R.createRecurringPayment({ id: 'one-month', payerType: 'household', payerId: 'parents', recipientType: 'character', recipientId: 'celeste', amount: 50, currency: 'G', frequency: 'monthly', startDate: '2019-01-01', nextDueDate: '2019-02-01', endDate: '2019-02-01' });
  R.processDuePayments('2019-02-01');
  assert.equal(data.recurringPayments[0].status, 'completed');
  assert.equal(data.recurringPayments[0].nextDueDate, null);
  assert.equal(R.validateIntegrity().valid, true);
});

test('storage schema preserves recurring schedules and financial transfer ledgers', () => {
  const fs = require('node:fs');
  const source = fs.readFileSync(require.resolve('../js/core/storage-schema.js'), 'utf8');
  assert.match(source, /recurringPayments: \[\]/);
  assert.match(source, /financialTransfers: \[\]/);
});


test('legacy character transfers can be reversed once through the unified ledger', () => {
  const { R, data } = setup();
  const original = {
    id: 'legacy-transfer', type: 'transfer',
    fromCharacterId: 'daniel', toCharacterId: 'celeste',
    fromAccountId: 'daniel-bank', toAccountId: 'celeste-bank',
    amount: 100, currency: 'G', year: 2019, category: 'transfer'
  };
  data.characterFinancialTransactions.push(original);
  const result = R.transfer({
    payerType: 'character', payerId: 'celeste',
    recipientType: 'character', recipientId: 'daniel',
    sourceAccountId: 'celeste-bank', destinationAccountId: 'daniel-bank',
    amount: 100, currency: 'G', datePaid: '2019-03-01',
    category: 'reversal', reversalOf: original.id, legacyTransactionId: original.id
  });
  assert.equal(result.success, true);
  assert.equal(original.reversedBy, result.transfer.id);
  assert.equal(result.transfer.reversalOf, original.id);
  assert.equal(data.characterBankAccounts[0].balance, 900);
  assert.equal(data.characterBankAccounts[1].balance, 100);
  const duplicate = R.transfer({
    payerType: 'character', payerId: 'celeste',
    recipientType: 'character', recipientId: 'daniel',
    sourceAccountId: 'celeste-bank', destinationAccountId: 'daniel-bank',
    amount: 100, currency: 'G', datePaid: '2019-03-01',
    category: 'reversal', reversalOf: original.id, legacyTransactionId: original.id
  });
  assert.equal(duplicate.success, false);
});


test('household-to-household transfers record both dated balance sides', () => {
  const { R, households } = setup();
  const result = R.transfer({
    payerType: 'household', payerId: 'parents',
    recipientType: 'household', recipientId: 'grandparents',
    amount: 125, currency: 'G', datePaid: '1910-06-01'
  });
  assert.equal(result.success, true);
  assert.equal(households[0].wealth, 1875);
  assert.equal(households[1].wealth, 1325);
  assert.equal(households[0].economy.wealthLedger[0].amount, -125);
  assert.equal(households[1].economy.wealthLedger[0].amount, 125);
  assert.equal(households[0].economy.wealthLedger[0].year, 1910);
  assert.equal(households[1].economy.wealthLedger[0].year, 1910);
});

test('failed transfer persistence rolls back the household wealth ledger as well as balances', () => {
  const { R, households } = setup();
  window.saveMasterData = () => false;
  const result = R.transfer({
    payerType: 'household', payerId: 'parents',
    recipientType: 'household', recipientId: 'grandparents',
    amount: 125, currency: 'G', datePaid: '1910-06-01'
  });
  assert.equal(result.success, false);
  assert.equal(households[0].wealth, 2000);
  assert.equal(households[1].wealth, 1200);
  assert.equal(Object.prototype.hasOwnProperty.call(households[0], 'economy'), false);
  assert.equal(Object.prototype.hasOwnProperty.call(households[1], 'economy'), false);
});
