'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');

function setup() {
  const characters = [{ id: 'alice', wealth: 100 }, { id: 'bob', wealth: 50 }];
  const data = { characterBankAccounts: [], characterFinancialTransactions: [], financialTransfers: [] };
  let delegated = null;
  global.window = {
    masterData: { data },
    CharacterState: { getCharacter(id) { return characters.find(c => c.id === id) || null; } },
    CharacterCommands: { updateCharacterFields() { return { success: true }; } },
    RecurringPayments: { transfer(input) { delegated = input; return { success: true, transfer: { id: 'transfer-one' } }; } },
    getCurrentYear() { return 2019; },
    markDataDirty() {}, dispatchEvent() {}
  };
  delete require.cache[require.resolve('../js/character/character-economy.js')];
  return { E: require('../js/character/character-economy.js'), data, getDelegated: () => delegated };
}

test('CharacterEconomy delegates character-to-character payments to the unified transfer service', () => {
  const { E, getDelegated } = setup();
  const result = E.recordPayment({ fromCharacterId: 'alice', toCharacterId: 'bob', amount: 25, currency: 'EUR', year: 2019, category: 'gift' });
  assert.equal(result.success, true);
  assert.equal(getDelegated().payerType, 'character');
  assert.equal(getDelegated().payerId, 'alice');
  assert.equal(getDelegated().recipientId, 'bob');
  assert.equal(getDelegated().amount, 25);
  assert.equal(getDelegated().datePaid, '2019-01-01');
});

test('personal transaction history includes transfers from and to households', () => {
  const { E, data } = setup();
  data.financialTransfers.push(
    { id: 'incoming', payerType: 'household', payerId: 'parents', recipientType: 'character', recipientId: 'alice', amount: 400, currency: 'EUR', datePaid: '2019-02-01', year: 2019, status: 'paid' },
    { id: 'outgoing', payerType: 'character', payerId: 'alice', recipientType: 'household', recipientId: 'grandparents', amount: 50, currency: 'EUR', datePaid: '2019-03-01', year: 2019, status: 'paid' }
  );
  const history = E.getTransactions('alice');
  assert.equal(history.length, 2);
  assert.equal(history.find(t => t.id === 'incoming').direction, 'incoming');
  assert.equal(history.find(t => t.id === 'outgoing').direction, 'outgoing');
  assert.ok(history.every(t => t.type === 'transfer'));
});


test('legacy character transfer reversals pass their original ID to the unified ledger', () => {
  const { E, data, getDelegated } = setup();
  data.characterFinancialTransactions.push({
    id: 'legacy-transfer', type: 'transfer', fromCharacterId: 'alice',
    toCharacterId: 'bob', amount: 25, currency: 'EUR', year: 2019
  });
  const result = E.reverseTransaction('legacy-transfer', 'Correcting a prior transfer');
  assert.equal(result.success, true);
  assert.equal(getDelegated().reversalOf, 'legacy-transfer');
  assert.equal(getDelegated().legacyTransactionId, 'legacy-transfer');
});
