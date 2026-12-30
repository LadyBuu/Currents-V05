'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');

function setup() {
  global.CustomEvent = class { constructor(type, options) { this.type = type; this.detail = options && options.detail; } };
  const characters = [{ id: 'celeste', name: 'Celeste', wealth: 500, debt: 0, isDeceased: false }];
  const households = [
    { id: 'parents', name: 'Parents', wealth: 2000, debt: 0 },
    { id: 'grandparents', name: 'Grandparents', wealth: 1200, debt: 0 }
  ];
  global.window = {
    masterData: { data: { characters, households, characterBankAccounts: [], householdAssets: [], financialTransfers: [], recurringPayments: [], enterprises: [], residences: [] } },
    CharacterState: {
      getCharacter(id) { return characters.find(c => c.id === id) || null; },
      getLiveCharacterForMutation(id) { return characters.find(c => c.id === id) || null; },
      notifyTransactionUpdate() { return { success: window.CrossDomainTransaction.isActive() }; },
      _transactionFlushChanges() { return { success: true }; },
      _transactionDiscardChanges() { return { success: true }; }
    },
    HouseholdState: { _internal: { getHouseholdRecord(id) { return households.find(h => h.id === id) || null; } } },
    HouseholdQueries: { getHousehold(id) { return households.find(h => h.id === id) || null; }, getHouseholdMembers(id) { return id === 'parents' ? [{ characterId: 'celeste', type: 'family', isDeceased: false }] : []; } },
    HouseholdCommands: { commitTransactionUpdate() { return window.CrossDomainTransaction.isAfterCommit() ? { success: true } : { success: false }; } },
    HouseholdEconomy: {
      recordExternalWealthChange(record, year, delta, metadata, balanceBefore) {
        if (!record.economy) record.economy = {};
        const economy = record.economy;
        if (!Number.isFinite(economy.wealthLedgerStartYear)) {
          economy.wealthLedgerStartYear = year;
          economy.wealthLedgerOpeningBalance = balanceBefore;
          economy.wealthLedgerNextSequence = 0;
          economy.wealthLedger = [];
        }
        const sequence = economy.wealthLedgerNextSequence || 0;
        economy.wealthLedgerNextSequence = sequence + 1;
        economy.wealthLedger.push({ id: 'wealth-' + sequence, sequence, year, type: 'external_transfer', amount: delta, metadata: metadata || null });
        return { success: true };
      }
    },
    IndustryQueries: { getAllEnterprises() { return []; } },
    ResidenceSystem: { getAllResidences() { return []; } },
    saveMasterData() { return true; },
    getCurrentYear() { return 2019; },
    dispatchEvent() {}
  };
  delete require.cache[require.resolve('../js/core/cross-domain-transaction.js')];
  window.CrossDomainTransaction = require('../js/core/cross-domain-transaction.js');
  delete require.cache[require.resolve('../js/economy/wealth-system.js')];
  delete require.cache[require.resolve('../js/economy/recurring-payments.js')];
  return {
    W: require('../js/economy/wealth-system.js'),
    R: require('../js/economy/recurring-payments.js'),
    households,
    characters
  };
}

test('an internal household allowance changes ownership but not consolidated net worth', () => {
  const { W, R, households, characters } = setup();
  const before = W.getHouseholdNetWorth('parents').summary.netWorth;
  const result = R.transfer({ payerType: 'household', payerId: 'parents', recipientType: 'character', recipientId: 'celeste', amount: 400, currency: 'G', datePaid: '2019-02-01', category: 'allowance' });
  assert.equal(result.success, true);
  const after = W.getHouseholdNetWorth('parents').summary;
  assert.equal(households[0].wealth, 1600);
  assert.equal(characters[0].wealth, 900);
  assert.equal(after.householdCash, 1600);
  assert.equal(after.memberCash, 900);
  assert.equal(after.netWorth, before);
});

test('an external household allowance shifts net worth between households but is neutral across the family scope', () => {
  const { W, R, households, characters } = setup();
  const before = W.getFamilyNetWorth(['parents', 'grandparents']).summary.netWorth;
  const result = R.transfer({ payerType: 'household', payerId: 'grandparents', recipientType: 'character', recipientId: 'celeste', amount: 350, currency: 'G', datePaid: '2019-02-01', category: 'allowance' });
  assert.equal(result.success, true);
  assert.equal(households[1].wealth, 850);
  assert.equal(characters[0].wealth, 850);
  assert.equal(W.getHouseholdNetWorth('parents').summary.netWorth, 2850);
  assert.equal(W.getHouseholdNetWorth('grandparents').summary.netWorth, 850);
  assert.equal(W.getFamilyNetWorth(['parents', 'grandparents']).summary.netWorth, before);
});
