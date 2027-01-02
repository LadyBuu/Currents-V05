const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');

function load(data, save = () => true) {
    const window = { masterData: { data }, saveMasterData: save, markDataDirty() {} };
    vm.runInNewContext(fs.readFileSync(
        path.join(__dirname, '..', 'js', 'core', 'history-recovery.js'), 'utf8'), { window });
    return window.HistoryRecovery;
}
const account = (extra) => ({ id: 'bank_account_1', characterId: 'a', name: 'Savings',
    openedYear: 1900, balance: 30, status: 'open', ...extra });
const payment = (year, amount, to = 'bank_account_1') => ({ year, amount, toAccountId: to, fromAccountId: null });

test('a bank ledger that adds up from opening gets a zero baseline', () => {
    const data = { characterBankAccounts: [account()],
        characterFinancialTransactions: [payment(1901, 50)],
        financialTransfers: [{ status: 'paid', year: 1902, amount: 20, sourceAccountId: 'bank_account_1' },
            { status: 'failed', year: 1903, amount: 99, sourceAccountId: 'bank_account_1' }] };
    const recovery = load(data);
    assert.equal(recovery.apply().recovered, 1);
    assert.equal(data.characterBankAccounts[0].historyCompleteFromYear, 1900);
    assert.equal(data.characterBankAccounts[0].openingBalance, 0);
    assert.equal(recovery.apply().recovered, 0);
});

test('accounts the ledger cannot prove stay unknown', () => {
    const cases = [
        [account(), []],                                  // balance with no payments
        [account(), [payment(1899, 30)]],                 // paid before it opened
        [account(), [payment(null, 30)]],                 // undated
        [account({ openedYear: 0 }), [payment(1901, 30)]],
        [account({ id: 'imported' }), [payment(1901, 30, 'imported')]]
    ];
    for (const [record, payments] of cases) {
        const data = { characterBankAccounts: [record], characterFinancialTransactions: payments };
        const recovery = load(data);
        assert.equal(recovery.apply().recovered, 0, JSON.stringify(record));
        assert.equal(record.historyCompleteFromYear, undefined);
        assert.equal(recovery.audit().unresolved[0].label, 'Bank accounts');
    }
});

test('current balances, values and owners are never given a past', () => {
    const data = {
        characters: [{ id: 'a', firstName: 'Ada', wealth: 10, debt: 5 }],
        residences: [{ id: 'r', name: 'House', builtYear: 1880, ownerType: 'character', ownerId: 'a',
            estimatedValue: 100 },
        { id: 's', name: 'Shed', builtYear: 1880, ownerType: 'character', ownerId: 'a', ownerSince: 1870 }],
        enterprises: [{ id: 'e', name: 'Mill', ownerId: 'a', ownerType: 'character', history: [] }]
    };
    const before = JSON.stringify(data);
    const recovery = load(data);
    assert.equal(recovery.apply().recovered, 0);
    assert.equal(JSON.stringify(data), before);
    assert.deepEqual(Array.from(recovery.audit().unresolved, (row) => row.label), ['Character cash',
        'Character debt', 'Business owners', 'Business shareholders', 'Residence owners', 'Residence values']);
});

test('dated owners and tenants are written to history, or nothing is if saving fails', () => {
    const make = () => ({ residences: [{ id: 'r', name: 'House', builtYear: 1880,
        ownerType: 'character', ownerId: 'a', ownerSince: 1890,
        renterType: 'character', renterId: 'b', rentAmount: 5, rentStartYear: 1895 }] });
    const failed = make();
    assert.equal(load(failed, () => false).apply().success, false);
    assert.deepEqual(failed, make());

    const data = make();
    assert.equal(load(data).apply().recovered, 2);
    assert.equal(data.residences[0].ownershipHistory[0].year, 1890);
    assert.equal(data.residences[0].rentalHistory[0].startYear, 1895);
});
