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
      { id: 'celeste-bank', characterId: 'celeste', currency: 'EUR', balance: 1000, status: 'open' },
      { id: 'daniel-bank', characterId: 'daniel', currency: 'EUR', balance: 0, status: 'open' }
    ],
    recurringPayments: [],
    financialTransfers: []
  };
  let afterCommit = false;
  global.window = {
    masterData: { data },
    CharacterState: { getLiveCharacterForMutation(id) { return characters.find(c => c.id === id) || null; } },
    HouseholdState: { _internal: { getHouseholdRecord(id) { return households.find(h => h.id === id) || null; } } },
    HouseholdCommands: { commitTransactionUpdate() { return afterCommit ? { success: true } : { success: false, reason: 'not after commit' }; } },
    CrossDomainTransaction: {
      execute(options) {
        const snapshots = [];
        for (const p of options.participants) {
          if (p.prepare) { const result = p.prepare(options.context || {}); if (result === false || (result && result.success === false)) return { success: false, code: 'PREPARATION_FAILED', reason: result.reason }; }
        }
        for (const p of options.participants) snapshots.push(p.snapshot(options.context || {}));
        for (let i = 0; i < options.participants.length; i++) {
          const result = options.participants[i].apply(options.context || {});
          if (result === false || (result && result.success === false)) { options.participants[i].rollback(snapshots[i]); return { success: false, code: 'APPLY_FAILED', reason: result.reason }; }
        }
        if (options.persist && options.persist() !== true) {
          for (let i = options.participants.length - 1; i >= 0; i--) options.participants[i].rollback(snapshots[i]);
          return { success: false, code: 'SAVE_FAILED', reason: 'save failed' };
        }
        afterCommit = true;
        try { options.participants.forEach(p => p.afterCommit && p.afterCommit(options.context || {})); }
        finally { afterCommit = false; }
        return { success: true, code: 'COMMITTED' };
      }
    },
    saveMasterData() { return true; },
    getCurrentYear() { return 2019; },
    dispatchEvent() {}
  };
  delete require.cache[require.resolve('../js/economy/recurring-payments.js')];
  return { R: require('../js/economy/recurring-payments.js'), data, characters, households };
}

test('one-off household-to-character transfer moves balances without creating income', () => {
  const { R, characters, households, data } = setup();
  const before = households[0].wealth + characters[0].wealth;
  const result = R.transfer({ payerType: 'household', payerId: 'parents', recipientType: 'character', recipientId: 'celeste', amount: 400, currency: 'EUR', datePaid: '2019-02-01', category: 'allowance' });
  assert.equal(result.success, true);
  assert.equal(households[0].wealth, 1600);
  assert.equal(characters[0].wealth, 900);
  assert.equal(households[0].wealth + characters[0].wealth, before);
  assert.equal(data.financialTransfers.length, 1);
  assert.equal(data.financialTransfers[0].type, 'transfer');
  assert.equal(data.financialTransfers[0].status, 'paid');
});

test('one-off transfers support personal bank accounts', () => {
  const { R, data } = setup();
  const result = R.transfer({ payerType: 'character', payerId: 'celeste', recipientType: 'character', recipientId: 'daniel', amount: 250, currency: 'EUR', datePaid: '2019-02-01', sourceAccountId: 'celeste-bank', destinationAccountId: 'daniel-bank' });
  assert.equal(result.success, true);
  assert.equal(data.characterBankAccounts[0].balance, 750);
  assert.equal(data.characterBankAccounts[1].balance, 250);
});

test('insufficient funds do not mutate balances or create a transfer', () => {
  const { R, households, characters, data } = setup();
  const result = R.transfer({ payerType: 'household', payerId: 'parents', recipientType: 'character', recipientId: 'celeste', amount: 2500, currency: 'EUR', datePaid: '2019-02-01' });
  assert.equal(result.success, false);
  assert.equal(result.code, 'INSUFFICIENT_FUNDS');
  assert.equal(households[0].wealth, 2000);
  assert.equal(characters[0].wealth, 500);
  assert.equal(data.financialTransfers.length, 0);
});

test('monthly recurring allowances process once per due date', () => {
  const { R, households, characters, data } = setup();
  const created = R.createRecurringPayment({ id: 'allowance_celeste_parents', payerType: 'household', payerId: 'parents', recipientType: 'character', recipientId: 'celeste', amount: 400, currency: 'EUR', frequency: 'monthly', startDate: '2019-01-01', nextDueDate: '2019-02-01', category: 'allowance' });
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
  R.createRecurringPayment({ id: 'allowance', payerType: 'household', payerId: 'parents', recipientType: 'character', recipientId: 'celeste', amount: 50, currency: 'EUR', frequency: 'monthly', startDate: '2019-01-01', nextDueDate: '2019-02-01' });
  R.processDuePayments('2019-02-01');
  data.recurringPayments[0].nextDueDate = '2019-02-01';
  const recovered = R.processDuePayments('2019-02-01');
  assert.equal(recovered.processed.length, 0);
  assert.equal(data.financialTransfers.length, 1);
  assert.equal(data.recurringPayments[0].nextDueDate, '2019-03-01');
});

test('insufficient recurring payments are recorded as failed and pause the schedule', () => {
  const { R, households, characters, data } = setup();
  R.createRecurringPayment({ id: 'too-large', payerType: 'household', payerId: 'parents', recipientType: 'character', recipientId: 'celeste', amount: 2500, currency: 'EUR', frequency: 'monthly', startDate: '2019-01-01', nextDueDate: '2019-02-01' });
  const result = R.processDuePayments('2019-02-01');
  assert.equal(result.failed.length, 1);
  assert.equal(data.financialTransfers[0].status, 'failed');
  assert.equal(data.recurringPayments[0].status, 'failed');
  assert.equal(households[0].wealth, 2000);
  assert.equal(characters[0].wealth, 500);
});


test('a paid transfer can be reversed once with a linked counter-transfer', () => {
  const { R, households, characters, data } = setup();
  const original = R.transfer({ payerType: 'household', payerId: 'parents', recipientType: 'character', recipientId: 'celeste', amount: 300, currency: 'EUR', datePaid: '2019-02-01' });
  assert.equal(original.success, true);
  const reversed = R.reverseTransfer(original.transfer.id, 'Correcting a mistaken allowance');
  assert.equal(reversed.success, true);
  assert.equal(households[0].wealth, 2000);
  assert.equal(characters[0].wealth, 500);
  assert.equal(data.financialTransfers.length, 2);
  assert.equal(data.financialTransfers[0].reversedBy, data.financialTransfers[1].id);
  assert.equal(data.financialTransfers[1].reversalOf, data.financialTransfers[0].id);
  assert.equal(R.reverseTransfer(original.transfer.id).success, false);
});
