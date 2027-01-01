'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const vm = require('node:vm');
const path = require('node:path');

const root = path.join(__dirname, '..');
const read = file => fs.readFileSync(path.join(root, file), 'utf8');
const source = read('js/settlement/settlement-financial-history.js');

function loadHistory() {
    const context = { window: {} };
    vm.runInNewContext(source, context);
    return context.window.SettlementFinancialHistory;
}

test('settlement financial ledger resolves dated wealth and debt snapshots', () => {
    const history = loadHistory();
    const settlement = {};
    assert.equal(history.record(settlement, 1920, -100, 50, { type: 'interest' }, {
        wealth: 1000, debt: 500
    }).success, true);
    assert.equal(history.record(settlement, 1922, 200, -100, { type: 'adjustment' }, {
        wealth: 900, debt: 550
    }).success, true);
    assert.equal(history.getAtYear(settlement, 1919).known, false);
    assert.deepEqual(
        JSON.parse(JSON.stringify(history.getAtYear(settlement, 1920))),
        { known: true, year: 1920, wealth: 900, debt: 550, baselineYear: 1920 }
    );
    assert.equal(history.getAtYear(settlement, 1921).wealth, 900);
    assert.equal(history.getAtYear(settlement, 1922).wealth, 1100);
    assert.equal(history.getAtYear(settlement, 1922).debt, 450);
});

test('backdated settlement events update the baseline without double counting', () => {
    const history = loadHistory();
    const settlement = {};
    history.record(settlement, 1920, 0, 0, { type: 'baseline' }, {
        wealth: 1000, debt: 500
    });
    history.record(settlement, 1918, -200, 75, { type: 'correction' }, {
        wealth: 1000, debt: 500
    });
    assert.equal(settlement.financialLedgerOpeningWealth, 800);
    assert.equal(settlement.financialLedgerOpeningDebt, 575);
    assert.equal(history.getAtYear(settlement, 1920).wealth, 800);
    assert.equal(history.getAtYear(settlement, 1920).debt, 575);
    assert.equal(settlement.financialLedger[1].includedInOpeningBalance, true);
});

test('settlement replay recalculates capped repayments and later interest after earlier debt corrections', () => {
    const history = loadHistory();
    const settlement = {};
    history.establishBaseline(settlement, 1920, { wealth: 1000, debt: 100 });
    history.record(settlement, 1921, 0, 50, {
        type: 'debt_adjustment', requestedDelta: 50
    });
    history.record(settlement, 1922, -100, -100, {
        type: 'debt_repayment', requestedAmount: 120
    });
    history.record(settlement, 1923, -10, 10, {
        type: 'debt_interest', interestRate: 0.1
    });

    const snapshot = history.getAtYear(settlement, 1923);
    assert.equal(snapshot.debt, 33);
    assert.equal(snapshot.wealth, 877);
    assert.equal(history.getAtYear(settlement, 1921).debt, 150);
    assert.equal(history.getAtYear(settlement, 1922).debt, 30);
});

test('settlement wealth and debt commands write dated ledger events', () => {
    const wealth = read('js/settlement/settlement-wealth-commands.js');
    const debt = read('js/settlement/settlement-debt-commands.js');
    const annual = read('js/settlement/settlement-annual-processor.js');
    assert.match(wealth, /history\.record\(candidate, year, effectiveDelta, 0/);
    assert.match(debt, /_recordFinancial\(/);
    assert.match(debt, /'borrow'/);
    assert.match(debt, /'debt_repayment'/);
    assert.match(debt, /'debt_adjustment'/);
    assert.match(debt, /'debt_interest'/);
    assert.match(annual, /financialHistory\.record\(/);
    assert.match(annual, /type: 'debt_interest'/);
});

test('settlement query exposes explicit-year financial snapshots and script loads the ledger first', () => {
    const queries = read('js/settlement/settlement-queries.js');
    const html = read('SettlementManager.html');
    assert.match(queries, /function getFinancialSnapshotAtYear\(locationId, year\)/);
    assert.match(queries, /getFinancialSnapshotAtYear: getFinancialSnapshotAtYear/);
    assert.ok(html.indexOf('settlement-financial-history.js') < html.indexOf('settlement-queries.js'));
});


test('settlement view model and debt ratio do not leak mutable current balances', () => {
    const viewModels = read('js/settlement/settlement-view-models.js');
    const economy = read('js/settlement/settlement-economy-queries.js');
    assert.match(viewModels, /getFinancialSnapshotAtYear\(locationId, snapshotYear\)/);
    assert.match(viewModels, /financialSnapshot && financialSnapshot\.known === true/);
    assert.match(economy, /getFinancialSnapshotAtYear\(locationId, year\)/);
    assert.match(economy, /if \(!snapshot \|\| snapshot\.known !== true\) return null/);
});


test('existing settlement can explicitly establish a dated opening balance', () => {
    const history = loadHistory();
    const settlement = { wealth: 900, totalDebt: 250 };
    assert.equal(history.establishBaseline(settlement, 1920, {
        wealth: settlement.wealth, debt: settlement.totalDebt
    }).success, true);
    assert.deepEqual(
        JSON.parse(JSON.stringify(history.getAtYear(settlement, 1920))),
        { known: true, year: 1920, wealth: 900, debt: 250, baselineYear: 1920 }
    );
    assert.equal(history.establishBaseline(settlement, 1920, {
        wealth: 900, debt: 250
    }).code, 'BASELINE_ALREADY_EXISTS');
});

test('settlement economy tab offers explicit baseline establishment for legacy records', () => {
    const tab = read('js/tabs/settlement-economy-tab.js');
    const commands = read('js/settlement/settlement-wealth-commands.js');
    assert.match(tab, /data-action="financial-baseline"/);
    assert.match(tab, /Treat the current settlement wealth and debt as opening balances/);
    assert.match(commands, /establishFinancialBaseline: establishFinancialBaseline/);
});


test('settlement financial ledger is cloned before command-side mutation', () => {
    const wealth = read('js/settlement/settlement-wealth-commands.js');
    const debt = read('js/settlement/settlement-debt-commands.js');
    const annual = read('js/settlement/settlement-annual-processor.js');
    for (const source of [wealth, debt, annual]) {
        assert.match(source, /key === 'financialLedger' && Array\.isArray\(source\[key\]\)/);
        assert.match(source, /source\[key\]\.map\(function \(entry\)/);
    }
});


test('source-keyed settlement financial events replace prior outcomes without double counting', () => {
    const history = loadHistory();
    const settlement = {};
    history.establishBaseline(settlement, 1920, { wealth: 1000, debt: 0 });

    history.record(settlement, 1919, -100, 0, {
        type: 'wealth_adjustment',
        sourceKey: 'annual-school-funding:school-a:1919',
        reconciledWealthDelta: -100
    });
    assert.equal(settlement.financialLedgerOpeningWealth, 900);

    history.record(settlement, 1919, 50, 0, {
        type: 'wealth_adjustment',
        sourceKey: 'annual-school-funding:school-a:1919',
        reconciledWealthDelta: -50
    });
    assert.equal(settlement.financialLedger.length, 1);
    assert.equal(settlement.financialLedgerOpeningWealth, 950);
    assert.equal(history.getAtYear(settlement, 1920).wealth, 950);

    history.record(settlement, 1921, -30, 0, {
        type: 'wealth_adjustment',
        sourceKey: 'annual-school-funding:school-b:1921',
        reconciledWealthDelta: -30
    });
    history.record(settlement, 1921, 10, 0, {
        type: 'wealth_adjustment',
        sourceKey: 'annual-school-funding:school-b:1921',
        reconciledWealthDelta: -20
    });
    assert.equal(settlement.financialLedger.length, 2);
    assert.equal(history.getAtYear(settlement, 1921).wealth, 930);
});

test('settlement wealth command applies only the correction for a stable source key', () => {
    const context = { window: { getCurrentYear: () => 1920 } };
    vm.runInNewContext(source, context);
    let settlement = { id: 'town-a', wealth: 1000, totalDebt: 0 };
    context.window.SettlementQueries = {
        getSettlementData: id => id === settlement.id ? settlement : null
    };
    context.window.SettlementCommandCommit = {
        commit(id, candidate, event) {
            settlement = candidate;
            return event;
        }
    };
    vm.runInNewContext(read('js/settlement/settlement-wealth-commands.js'), context);

    const first = context.window.SettlementWealthCommands.reconcileWealth(
        'town-a', 'annual-school-funding:school-a:1920', -100, { year: 1920 }
    );
    assert.equal(first.success, true);
    assert.equal(settlement.wealth, 900);

    const corrected = context.window.SettlementWealthCommands.reconcileWealth(
        'town-a', 'annual-school-funding:school-a:1920', -50, { year: 1920 }
    );
    assert.equal(corrected.success, true);
    assert.equal(corrected.delta, 50);
    assert.equal(settlement.wealth, 950);
    assert.equal(settlement.financialLedger.length, 1);
    assert.equal(settlement.financialLedger[0].wealthDelta, -50);
    assert.equal(settlement.financialLedger[0].reconciledWealthDelta, -50);
});


test('Education Manager loads settlement financial history before source-keyed treasury commands', () => {
    const html = read('EducationManager.html');
    assert.ok(html.indexOf('settlement-financial-history.js') >= 0);
    assert.ok(html.indexOf('settlement-financial-history.js') <
        html.indexOf('settlement-wealth-commands.js'));
    assert.ok(html.indexOf('settlement-wealth-commands.js') <
        html.indexOf('education-commands.js'));
    assert.match(html, /js\/core\/world-boot\.js/);
});


test('every page loading settlement wealth commands also loads their financial history dependency first', () => {
    const pages = [
        'AnnualProcessing.html', 'EducationManager.html', 'EventsManager.html',
        'GovernmentManager.html', 'LocationManager.html', 'SettlementManager.html'
    ];
    pages.forEach(page => {
        const html = read(page);
        const wealthIndex = html.indexOf('settlement-wealth-commands.js');
        assert.ok(wealthIndex >= 0, page + ' should load settlement wealth commands');
        const historyIndex = html.indexOf('settlement-financial-history.js');
        assert.ok(historyIndex >= 0 && historyIndex < wealthIndex,
            page + ' must load SettlementFinancialHistory before SettlementWealthCommands');
    });
});


test('source-keyed settlement financial corrections reconcile both wealth and debt', () => {
    const history = loadHistory();
    const settlement = {};
    history.establishBaseline(settlement, 1920, { wealth: 1000, debt: 500 });

    history.record(settlement, 1919, -100, 50, {
        type: 'debt_interest',
        sourceKey: 'annual-settlement-interest:town-a:1919',
        interestRate: 0.1,
        reconciledWealthDelta: -100,
        reconciledDebtDelta: 50
    });
    assert.equal(settlement.financialLedgerOpeningWealth, 900);
    assert.equal(settlement.financialLedgerOpeningDebt, 550);

    history.record(settlement, 1919, -60, 30, {
        type: 'debt_interest',
        sourceKey: 'annual-settlement-interest:town-a:1919',
        interestRate: 0.06,
        reconciledWealthDelta: -60,
        reconciledDebtDelta: 30
    });

    assert.equal(settlement.financialLedger.length, 1);
    assert.equal(settlement.financialLedgerOpeningWealth, 940);
    assert.equal(settlement.financialLedgerOpeningDebt, 530);
    assert.equal(history.getAtYear(settlement, 1920).wealth, 940);
    assert.equal(history.getAtYear(settlement, 1920).debt, 530);
});

test('annual settlement interest is recorded with stable source identity and replay inputs', () => {
    const annual = read('js/settlement/settlement-annual-processor.js');
    assert.match(annual, /annual-settlement-interest:' \+ locationId \+ ':' \+ year/);
    assert.match(annual, /type: 'debt_interest'/);
    assert.match(annual, /interestRate: interestRate/);
    assert.match(annual, /reconciledDebtDelta: interest/);
});


test('settlement annual interest replay applies the canonical whole-unit rounding after debt corrections', () => {
    const history = loadHistory();
    const settlement = {};
    history.establishBaseline(settlement, 1920, { wealth: 1000, debt: 119 });
    history.record(settlement, 1921, -5, 5, {
        type: 'debt_interest',
        sourceKey: 'annual-settlement-interest:town-a:1921',
        interestRate: 0.05,
        reconciledWealthDelta: -5,
        reconciledDebtDelta: 5
    });
    assert.equal(history.getAtYear(settlement, 1921).debt, 124);
    assert.equal(history.getAtYear(settlement, 1921).wealth, 995);

    history.record(settlement, 1920, 0, 1, {
        type: 'debt_adjustment',
        sourceKey: 'debt-correction:town-a:1920',
        requestedDelta: 1
    });
    assert.equal(history.getAtYear(settlement, 1921).debt, 126);
    assert.equal(history.getAtYear(settlement, 1921).wealth, 994);
});


function loadAnnualProcessor(settlement) {
    const context = {
        window: {
            isValidYear: year => Number.isInteger(year),
            getCurrentYear: () => 1921,
            SettlementQueries: {
                getSettlementData: id => id === 'town-a' ? settlement : null,
                getAllSettlements: () => [{ locationId: 'town-a' }]
            },
            SettlementFinanceDefinitions: {
                DEBT_INTEREST_RATE: { annualFraction: 0.05 },
                calculateAnnualInterest: debt => Math.floor(Math.max(0, debt) * 0.05)
            },
            SettlementCommandCommit: {
                commit(id, candidate, event) {
                    Object.keys(settlement).forEach(key => delete settlement[key]);
                    Object.assign(settlement, candidate);
                    return event;
                }
            }
        }
    };
    vm.runInNewContext(source, context);
    vm.runInNewContext(read('js/settlement/settlement-annual-processor.js'), context);
    return context.window.SettlementAnnualProcessor;
}

test('annual settlement retry fails closed when an earlier debt correction changes its starting balance', () => {
    const history = loadHistory();
    const settlement = { id: 'town-a', wealth: 1000, totalDebt: 119 };
    history.establishBaseline(settlement, 1920, { wealth: 1000, debt: 119 });
    const annual = loadAnnualProcessor(settlement);
    const first = annual.processSettlementAnnual('town-a', { year: 1921 });
    assert.equal(first.success, true);
    assert.equal(settlement.totalDebt, 124);
    assert.equal(settlement.wealth, 995);

    history.record(settlement, 1920, 0, 1, {
        type: 'debt_adjustment',
        sourceKey: 'debt-correction:town-a:1920',
        requestedDelta: 1
    });
    const beforeHistory = JSON.parse(JSON.stringify(settlement.annualHistory));
    assert.throws(
        () => annual.processSettlementAnnual('town-a', { year: 1921 }),
        /earlier financial event changed its starting balances/
    );
    assert.equal(JSON.stringify(settlement.annualHistory), JSON.stringify(beforeHistory));
    assert.equal(settlement.totalDebt, 124);
    assert.equal(settlement.wealth, 995);
});

test('annual settlement retry detects corrections incorporated into the opening balance', () => {
    const history = loadHistory();
    const settlement = { id: 'town-a', wealth: 1000, totalDebt: 119 };
    history.establishBaseline(settlement, 1920, { wealth: 1000, debt: 119 });
    const annual = loadAnnualProcessor(settlement);
    annual.processSettlementAnnual('town-a', { year: 1921 });

    history.record(settlement, 1919, -2, 2, {
        type: 'debt_adjustment',
        sourceKey: 'backdated-debt-correction:town-a:1919',
        requestedDelta: 2
    });
    assert.throws(
        () => annual.processSettlementAnnual('town-a', { year: 1921 }),
        /earlier financial event changed its starting balances/
    );
    assert.equal(settlement.totalDebt, 124);
    assert.equal(settlement.wealth, 995);
});
