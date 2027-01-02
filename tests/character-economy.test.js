'use strict';
const test=require('node:test');
const assert=require('node:assert/strict');
function setup(){
global.CustomEvent=class{constructor(type,options){this.type=type;this.detail=options&&options.detail;}};
global.window={masterData:{data:{characters:[{id:'a',wealth:100},{id:'b',wealth:20}]}},CharacterState:{getCharacter(id){return window.masterData.data.characters.find(c=>c.id===id)||null;}},CharacterCommands:{updateCharacterFields(id,patch){const c=window.CharacterState.getCharacter(id);if(!c)return{success:false,reason:'missing'};Object.assign(c,patch);return{success:true};}},getCurrentYear(){return 2020;},markDataDirty(){},dispatchEvent(){}};
delete require.cache[require.resolve('../js/character/character-economy.js')];return require('../js/character/character-economy.js');
}
test('creates an empty account without creating money',()=>{const E=setup(),a=E.addBankAccount('a',{name:'Current',currency:'G'});assert.equal(a.success,true);assert.equal(a.account.balance,0);assert.equal(window.masterData.data.characters[0].wealth,100);});
test('records income, expenses, transfers, deposits and withdrawals',()=>{const E=setup(),a=E.addBankAccount('a',{name:'Savings',currency:'G'}).account;assert.equal(E.recordPayment({fromCharacterId:'a',toCharacterId:'a',toAccountId:a.id,amount:40,currency:'G'}).success,true);assert.equal(window.masterData.data.characters[0].wealth,60);assert.equal(E.getFinance('a').bankBalance,40);assert.equal(E.recordPayment({fromCharacterId:'a',toCharacterId:'b',amount:25,currency:'G'}).success,true);assert.equal(window.masterData.data.characters[0].wealth,35);assert.equal(window.masterData.data.characters[1].wealth,45);assert.equal(E.recordPayment({toCharacterId:'a',amount:10,currency:'G'}).success,true);assert.equal(window.masterData.data.characters[0].wealth,45);assert.equal(E.recordPayment({fromCharacterId:'a',toCharacterId:'a',fromAccountId:a.id,amount:15,currency:'G'}).success,true);assert.equal(window.masterData.data.characters[0].wealth,60);assert.equal(E.getFinance('a').bankBalance,25);});
test('rejects overspending and accounts owned by another character',()=>{const E=setup(),a=E.addBankAccount('b',{name:'Other',currency:'G'}).account;assert.equal(E.recordPayment({fromCharacterId:'a',amount:101,currency:'G'}).success,false);assert.equal(E.recordPayment({fromCharacterId:'a',fromAccountId:a.id,amount:1,currency:'G'}).success,false);assert.equal(window.masterData.data.characters[0].wealth,100);});
test('reverses a payment with a compensating linked entry',()=>{const E=setup(),p=E.recordPayment({fromCharacterId:'a',toCharacterId:'b',amount:30,currency:'G'}),r=E.reverseTransaction(p.transaction.id,'Correction');assert.equal(r.success,true);assert.equal(window.masterData.data.characters[0].wealth,100);assert.equal(window.masterData.data.characters[1].wealth,20);assert.equal(E.getTransactions('a',{includeReversed:true}).find(t=>t.id===p.transaction.id).reversedBy,r.transaction.id);});


test('storage normalization preserves personal bank accounts and payment history', () => {
    global.window.TIME_CONSTANTS = { DEFAULT_YEAR: 2019, MIN_YEAR: -5000, MAX_YEAR: 5000 };
    delete require.cache[require.resolve('../js/core/storage-schema.js')];
    require('../js/core/storage-schema.js');
    const account = { id: 'bank-1', characterId: 'a', name: 'Savings', currency: 'G', balance: 75, status: 'open' };
    const transaction = { id: 'payment-1', toCharacterId: 'a', amount: 75, currency: 'G', year: 2019 };
    const defaults = window.createDefaultMasterDataOverride().data;
    assert.deepEqual(defaults.characterBankAccounts, []);
    assert.deepEqual(defaults.characterFinancialTransactions, []);
    const normalized = window.normalizeMasterData({
        schemaVersion: 4,
        data: { characters: [], characterBankAccounts: [account], characterFinancialTransactions: [transaction] }
    });
    assert.deepEqual(normalized.data.characterBankAccounts, [account]);
    assert.deepEqual(normalized.data.characterFinancialTransactions, [transaction]);
});


test('new bank accounts expose dated balances from their zero opening baseline', () => {
    const E = setup();
    const account = E.addBankAccount('a', { name: 'Savings', currency: 'G', openedYear: 2018 }).account;
    assert.equal(account.historyCompleteFromYear, 2018);
    assert.equal(account.openingBalance, 0);
    assert.equal(E.recordPayment({
        fromCharacterId: 'a', toCharacterId: 'a', toAccountId: account.id,
        amount: 40, currency: 'G', year: 2019
    }).success, true);
    assert.equal(E.getFinanceAtYear('a', 2018).bankBalance, 0);
    assert.equal(E.getFinanceAtYear('a', 2019).bankBalance, 40);
    assert.equal(E.getFinanceAtYear('a', 2020).bankBalance, 40);
    assert.equal(E.getFinanceAtYear('a', 2020).bankKnown, true);
});

test('legacy bank accounts without a dated opening baseline remain unknown', () => {
    const E = setup();
    window.masterData.data.characterBankAccounts = [{
        id: 'legacy-account', characterId: 'a', openedYear: 2010,
        balance: 75, status: 'open', currency: 'G'
    }];
    const finance = E.getFinanceAtYear('a', 2020);
    assert.equal(finance.bankKnown, false);
    assert.equal(finance.bankBalance, null);
    assert.deepEqual(finance.unknownAccounts, ['legacy-account']);
});


test('personal cash history requires an explicit opening baseline and reconstructs dated payments', () => {
    const E = setup();
    assert.equal(E.getFinanceAtYear('a', 2020).cashKnown, false);
    assert.equal(E.establishCashBaseline('a', 2019, 100).success, true);
    assert.equal(E.recordPayment({
        fromCharacterId: 'a', amount: 20, currency: 'G', year: 2019,
        category: 'expense', description: 'Supplies'
    }).success, true);
    assert.equal(E.recordPayment({
        toCharacterId: 'a', amount: 10, currency: 'G', year: 2020,
        category: 'income', description: 'Wages'
    }).success, true);
    assert.equal(E.getFinanceAtYear('a', 2018).cashKnown, false);
    assert.equal(E.getFinanceAtYear('a', 2019).cashOnHand, 80);
    assert.equal(E.getFinanceAtYear('a', 2020).cashOnHand, 90);
    assert.equal(E.getFinanceAtYear('a', 2020).cashKnown, true);
    assert.equal(E.establishCashBaseline('a', 2019, 100).success, false);
});

test('personal cash history detects direct balance edits and refuses false historical certainty', () => {
    const E = setup();
    assert.equal(E.establishCashBaseline('a', 2019, 100).success, true);
    assert.equal(E.recordPayment({
        fromCharacterId: 'a', amount: 20, currency: 'G', year: 2020
    }).success, true);
    window.masterData.data.characters[0].wealth = 95;
    const result = E.getFinanceAtYear('a', 2020);
    assert.equal(result.cashKnown, false);
    assert.match(result.cashHistoryReason, /does not reconcile/i);
    assert.equal(result.cashOnHand, null);
});

test('personal cash history includes paid character transfers but ignores failed transfers', () => {
    const E = setup();
    assert.equal(E.establishCashBaseline('a', 2019, 100).success, true);
    window.masterData.data.financialTransfers = [
        { id: 'paid-out', payerType: 'character', payerId: 'a', recipientType: 'household', recipientId: 'h', amount: 25, year: 2020, status: 'paid' },
        { id: 'failed-out', payerType: 'character', payerId: 'a', recipientType: 'household', recipientId: 'h', amount: 50, year: 2020, status: 'failed' }
    ];
    window.masterData.data.characters[0].wealth = 75;
    assert.equal(E.getFinanceAtYear('a', 2020).cashOnHand, 75);
});


test('storage normalization preserves an explicitly established personal cash baseline', () => {
    global.window.TIME_CONSTANTS = { DEFAULT_YEAR: 2019, MIN_YEAR: -5000, MAX_YEAR: 5000 };
    delete require.cache[require.resolve('../js/core/storage-schema.js')];
    require('../js/core/storage-schema.js');
    const defaults = window.createDefaultMasterDataOverride().data;
    const normalized = window.normalizeMasterData({
        schemaVersion: 4,
        data: {
            characters: [{ id: 'a', wealth: 125, cashHistoryStartYear: 2018, cashHistoryOpeningBalance: 90, debt: 75, debtHistoryStartYear: 2017, debtHistoryOpeningBalance: 50, debtHistory: [{ year: 2018, sequence: 0, balanceAfter: 75 }] }]
        }
    });
    assert.equal(normalized.data.characters[0].cashHistoryStartYear, 2018);
    assert.equal(normalized.data.characters[0].cashHistoryOpeningBalance, 90);
    assert.equal(normalized.data.characters[0].debtHistoryStartYear, 2017);
    assert.equal(normalized.data.characters[0].debtHistoryOpeningBalance, 50);
    assert.equal(normalized.data.characters[0].debtHistory[0].balanceAfter, 75);
    assert.ok(Array.isArray(defaults.characters));
});


test('personal debt history requires a baseline and records dated balance snapshots', () => {
    const E = setup();
    assert.equal(E.getFinanceAtYear('a', 2020).debtKnown, false);
    window.masterData.data.characters[0].debt = 40;
    assert.equal(E.establishDebtBaseline('a', 2019, 40).success, true);
    assert.equal(E.getFinanceAtYear('a', 2019).debt, 40);
    assert.equal(E.recordDebtBalance('a', 2020, 75, 'Borrowing').success, true);
    assert.equal(E.getFinanceAtYear('a', 2019).debt, 40);
    assert.equal(E.getFinanceAtYear('a', 2020).debt, 75);
    assert.equal(window.masterData.data.characters[0].debt, 75);
    assert.equal(E.establishDebtBaseline('a', 2019, 40).success, false);
});

test('personal debt history detects untracked edits and rejects out-of-order balance changes', () => {
    const E = setup();
    assert.equal(E.establishDebtBaseline('a', 2019, 40).success, true);
    assert.equal(E.recordDebtBalance('a', 2021, 80).success, true);
    assert.equal(E.recordDebtBalance('a', 2020, 60).success, false);
    window.masterData.data.characters[0].debt = 95;
    const result = E.getFinanceAtYear('a', 2021);
    assert.equal(result.debtKnown, false);
    assert.match(result.debtHistoryReason, /does not reconcile/i);
    assert.equal(result.debt, null);
});


test('personal cash history refuses backdated event sequences that imply negative cash', () => {
    const E = setup();
    assert.equal(E.establishCashBaseline('a', 2019, 100).success, true);
    assert.equal(E.recordPayment({
        toCharacterId: 'a', amount: 100, currency: 'G', year: 2020
    }).success, true);
    assert.equal(E.recordPayment({
        fromCharacterId: 'a', amount: 120, currency: 'G', year: 2019
    }).success, true);
    const result = E.getFinanceAtYear('a', 2019);
    assert.equal(result.cashKnown, false);
    assert.match(result.cashHistoryReason, /negative year-end balance/i);
});


test('legacy bank accounts become historically queryable only after an explicit dated baseline', () => {
    const E = setup();
    const account = {
        id: 'legacy-bank', characterId: 'a', name: 'Legacy', currency: 'G',
        balance: 150, openedYear: 2010, status: 'open'
    };
    window.masterData.data.characterBankAccounts = [account];
    assert.equal(E.getFinanceAtYear('a', 2015).bankKnown, false);
    assert.equal(E.establishBankAccountBaseline('legacy-bank', 2015, 150).success, true);
    assert.equal(E.recordPayment({
        fromCharacterId: 'a', toCharacterId: 'a', fromAccountId: 'legacy-bank',
        amount: 50, currency: 'G', year: 2016, category: 'withdrawal'
    }).success, true);
    assert.equal(E.getFinanceAtYear('a', 2014).bankKnown, false);
    assert.equal(E.getFinanceAtYear('a', 2015).bankBalance, 150);
    assert.equal(E.getFinanceAtYear('a', 2016).bankBalance, 100);
    assert.equal(E.getFinanceAtYear('a', 2016).bankKnown, true);
});


test('legacy bank history rejects backdated events that imply a negative year-end balance', () => {
    const E = setup();
    const account = {
        id: 'legacy-bank-negative', characterId: 'a', name: 'Legacy', currency: 'G',
        balance: 100, openedYear: 2010, status: 'open'
    };
    window.masterData.data.characterBankAccounts = [account];
    assert.equal(E.establishBankAccountBaseline(account.id, 2019, 100).success, true);
    assert.equal(E.recordPayment({
        fromCharacterId: 'a', toCharacterId: 'a', toAccountId: account.id,
        amount: 100, currency: 'G', year: 2020
    }).success, true);
    assert.equal(E.recordPayment({
        fromCharacterId: 'a', toCharacterId: 'a', fromAccountId: account.id,
        amount: 150, currency: 'G', year: 2019
    }).success, true);
    assert.equal(E.getFinanceAtYear('a', 2019).bankKnown, false);
});
