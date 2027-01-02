'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const vm = require('node:vm');
const path = require('node:path');

const source = fs.readFileSync(
    path.join(__dirname, '..', 'js', 'households', 'household-economy.js'),
    'utf8'
);

function extractFunction(name) {
    const start = source.indexOf('    function ' + name + '(');
    assert.notEqual(start, -1, 'function ' + name + ' exists');
    const brace = source.indexOf('{', start);
    let depth = 0;
    let quote = null;
    let escaped = false;
    for (let i = brace; i < source.length; i++) {
        const ch = source[i];
        if (quote) {
            if (escaped) escaped = false;
            else if (ch === '\\\\') escaped = true;
            else if (ch === quote) quote = null;
            continue;
        }
        if (ch === "'" || ch === '"' || ch === '`') { quote = ch; continue; }
        if (ch === '{') depth++;
        if (ch === '}' && --depth === 0) return source.slice(start, i + 1);
    }
    throw new Error('Unclosed function: ' + name);
}

function loadLedger() {
    const context = {
        Date,
        _isFiniteNumber: value => typeof value === 'number' && Number.isFinite(value),
        window: {
            HouseholdState: {
                _internal: {
                    getHouseholdRecord: id => id === 'h1' ? context.record : null
                }
            }
        },
        record: { economy: {} }
    };
    vm.runInNewContext([
        extractFunction('_copyEconomy'),
        extractFunction('_recordWealthLedger'),
        extractFunction('_calculateWealthAtYear'),
        extractFunction('_recordDatedBalanceLedger'),
        extractFunction('_calculateDatedBalanceAtYear'),
        extractFunction('_reconcileDatedBalancePatch'),
        extractFunction('getHouseholdWealthAtYear'),
        'this.copyEconomy = _copyEconomy;',
        'this.recordWealth = _recordWealthLedger;',
        'this.calculate = _calculateWealthAtYear;',
        'this.query = getHouseholdWealthAtYear;',
        'this.recordBalance = _recordDatedBalanceLedger;',
        'this.calculateBalance = _calculateDatedBalanceAtYear;',
        'this.reconcile = _reconcileDatedBalancePatch;'
    ].join('\n'), context);
    return context;
}

test('dated wealth ledger resolves opening balance and same-year events', () => {
    const ctx = loadLedger();
    const economy = {};
    ctx.recordWealth(economy, 1920, 100, 'salary', {}, 500);
    ctx.recordWealth(economy, 1920, -30, 'expense', {}, 600);
    ctx.recordWealth(economy, 1922, 50, 'income', {}, 570);
    assert.equal(ctx.calculate(economy, 1919).known, false);
    assert.equal(ctx.calculate(economy, 1920).wealth, 570);
    assert.equal(ctx.calculate(economy, 1921).wealth, 570);
    assert.equal(ctx.calculate(economy, 1922).wealth, 620);
});

test('backdated events adjust the baseline once without being counted twice', () => {
    const ctx = loadLedger();
    const economy = {};
    ctx.recordWealth(economy, 1920, 100, 'salary', {}, 500);
    ctx.recordWealth(economy, 1918, -40, 'correction', {}, 600);
    assert.equal(economy.wealthLedgerOpeningBalance, 460);
    assert.equal(ctx.calculate(economy, 1919).known, false);
    assert.equal(ctx.calculate(economy, 1920).wealth, 560);
    assert.equal(ctx.calculate(economy, 1921).wealth, 560);
    assert.equal(economy.wealthLedger.filter(event => event.includedInOpeningBalance).length, 1);
});

test('wealth mutation no longer references tuition-only variables', () => {
    const start = source.indexOf('function updateHouseholdWealth');
    const end = source.indexOf('function modifyHouseholdDebt', start);
    const mutation = source.slice(start, end);
    assert.doesNotMatch(mutation, /institutionId|studentId|tuitionExpensesHistory|alreadyPaid/);
    assert.match(mutation, /_recordWealthLedger\(economy, year, delta, 'wealth_change'/);
});

test('wealth ledger is exposed through the household economy API', () => {
    assert.match(source, /getHouseholdWealthAtYear: getHouseholdWealthAtYear/);
    assert.match(source, /_recordWealthLedger\(economy, y, salary, 'salary_received'/);
    assert.match(source, /_recordWealthLedger\(\s*economy, y, sourceKey && historyEntry \? -delta : -tuition/);
    assert.match(source, /_recordWealthLedger\(economy, year, -oldWealth, 'bankruptcy'/);
});


test('debt and resource ledgers independently resolve dated balances', () => {
    const ctx = loadLedger();
    const economy = {};
    ctx.recordBalance(economy, 'debt', 1920, 200, 'loan', {}, 100);
    ctx.recordBalance(economy, 'debt', 1922, -50, 'repayment', {}, 300);
    ctx.recordBalance(economy, 'food', 1920, -10, 'consumption', {}, 40);
    ctx.recordBalance(economy, 'food', 1921, 25, 'purchase', {}, 30);
    assert.equal(ctx.calculateBalance(economy, 'debt', 1919).known, false);
    assert.equal(ctx.calculateBalance(economy, 'debt', 1920).value, 300);
    assert.equal(ctx.calculateBalance(economy, 'debt', 1922).value, 250);
    assert.equal(ctx.calculateBalance(economy, 'food', 1920).value, 30);
    assert.equal(ctx.calculateBalance(economy, 'food', 1921).value, 55);
});

test('household debt and resource replay reapplies zero-floor operations after backdated corrections', () => {
    const ctx = loadLedger();
    const economy = {};
    ctx.recordBalance(economy, 'debt', 1920, 0, 'baseline', {}, 50);
    ctx.recordBalance(economy, 'debt', 1922, -50, 'debt_change', {
        requestedDelta: -80,
        replayPolicy: 'clamp-at-zero'
    }, 50);
    ctx.recordBalance(economy, 'debt', 1921, 40, 'debt_change', {
        requestedDelta: 40,
        replayPolicy: 'clamp-at-zero'
    }, 50);

    ctx.recordBalance(economy, 'food', 1920, 0, 'baseline', {}, 10);
    ctx.recordBalance(economy, 'food', 1922, -10, 'resource_change', {
        requestedDelta: -20,
        replayPolicy: 'clamp-at-zero'
    }, 10);
    ctx.recordBalance(economy, 'food', 1921, 15, 'resource_change', {
        requestedDelta: 15,
        replayPolicy: 'clamp-at-zero'
    }, 10);

    assert.equal(ctx.calculateBalance(economy, 'debt', 1921).value, 90);
    assert.equal(ctx.calculateBalance(economy, 'debt', 1922).value, 10);
    assert.equal(ctx.calculateBalance(economy, 'food', 1921).value, 25);
    assert.equal(ctx.calculateBalance(economy, 'food', 1922).value, 5);
});

test('public debt and resource snapshot APIs use dated ledgers', () => {
    assert.match(source, /getHouseholdDebtAtYear: getHouseholdDebtAtYear/);
    assert.match(source, /getHouseholdResourceAtYear: getHouseholdResourceAtYear/);
    assert.match(source, /_recordDatedBalanceLedger\(\s*economy, 'debt'/);
    assert.match(source, /_recordDatedBalanceLedger\(\s*economy, resourceType/);
});


test('household economy tab renders dated balances and labels unknown history', () => {
    const tab = fs.readFileSync(
        path.join(__dirname, '..', 'js', 'tabs', 'household-economy-tab.js'),
        'utf8'
    );
    assert.match(tab, /getHouseholdWealthAtYear\(householdId, year\)/);
    assert.match(tab, /getHouseholdDebtAtYear\(householdId, year\)/);
    assert.match(tab, /getHouseholdResourceAtYear\(householdId, resource, year\)/);
    assert.match(tab, /Cash after Debt/);
    assert.match(tab, /Current balances are deliberately not copied into earlier years/);
    assert.match(tab, /WealthSystem currently reads mutable cash, debt, assets/);
});


test('external household transfer writer is available for atomic payment settlement', () => {
    assert.match(source, /function recordExternalWealthChange/);
    assert.match(source, /recordExternalWealthChange: recordExternalWealthChange/);
});


test('historical economy view hides current enterprise values and future closure snapshots', () => {
    const tab = fs.readFileSync(
        path.join(__dirname, '..', 'js', 'tabs', 'household-economy-tab.js'),
        'utf8'
    );
    assert.match(tab, /snapshot\.year > d\.year/);
    assert.match(tab, /Enterprise ownership and valuations are not yet historically resolved/);
});


test('ledger sequence IDs continue after importing an existing ledger without a counter', () => {
    const ctx = loadLedger();
    const economy = {
        wealthLedgerStartYear: 1920,
        wealthLedgerOpeningBalance: 500,
        wealthLedger: [{ id: 'wealth-4', sequence: 4, year: 1920, amount: 10 }]
    };
    ctx.recordWealth(economy, 1921, 20, 'income', {}, 510);
    assert.equal(economy.wealthLedger[1].id, 'wealth-5');
    assert.equal(economy.wealthLedgerNextSequence, 6);
});


test('copying household economy isolates dated ledger arrays before a transaction commits', () => {
    const ctx = loadLedger();
    const original = {
        wealth: 500,
        economy: {
            wealthLedger: [{ id: 'wealth-0', year: 1920, amount: 10 }],
            debtLedger: [{ id: 'debt-0', year: 1920, amount: 5 }]
        }
    };
    const copy = ctx.copyEconomy(original);
    copy.wealthLedger.push({ id: 'wealth-1', year: 1921, amount: 20 });
    copy.debtLedger[0].amount = 99;
    assert.equal(original.economy.wealthLedger.length, 1);
    assert.equal(original.economy.debtLedger[0].amount, 5);
});


test('public wealth snapshot query reads the canonical dated ledger without mutation', () => {
    const ctx = loadLedger();
    ctx.record.economy = {
        wealthLedgerStartYear: 1920,
        wealthLedgerOpeningBalance: 700,
        wealthLedger: [
            { year: 1920, sequence: 0, amount: 25, includedInOpeningBalance: false },
            { year: 1922, sequence: 1, amount: -10, includedInOpeningBalance: false }
        ]
    };
    const before = JSON.stringify(ctx.record.economy);
    assert.deepEqual(
        JSON.parse(JSON.stringify(ctx.query('h1', 1921))),
        { known: true, wealth: 725, year: 1921, baselineYear: 1920, openingBalance: 700 }
    );
    assert.equal(JSON.stringify(ctx.record.economy), before);
    assert.equal(ctx.query('h1', 1919).known, false);
    assert.equal(ctx.query('h1', 1920.5).known, false);
});


test('household economy view does not present year-agnostic annual estimates as historical totals', () => {
    const tab = fs.readFileSync(
        path.join(__dirname, '..', 'js', 'tabs', 'household-economy-tab.js'),
        'utf8'
    );
    assert.match(tab, /Historical annual income and expenses are not yet fully resolved/);
    assert.match(tab, /annualEstimateNet/);
    assert.match(tab, /income = null;\s*expenses = null;/);
});


test('income and expense modals suppress incomplete historical totals', () => {
    const tab = fs.readFileSync(
        path.join(__dirname, '..', 'js', 'tabs', 'household-economy-tab.js'),
        'utf8'
    );
    assert.match(tab, /A complete annual income total is unavailable/);
    assert.match(tab, /A complete annual expense total is unavailable/);
    assert.match(tab, /calculateRentIncome\(householdId, d\.year\)/);
    assert.match(tab, /calculateRentExpenses\(householdId, d\.year\)/);
    assert.match(tab, /Estimated Income/);
    assert.match(tab, /legacy annual estimate/);
});


test('household economy tab offers explicit opening-balance establishment', () => {
    const tab = fs.readFileSync(
        path.join(__dirname, '..', 'js', 'tabs', 'household-economy-tab.js'),
        'utf8'
    );
    assert.match(source, /function establishHouseholdFinancialBaseline/);
    assert.match(source, /establishHouseholdFinancialBaseline: establishHouseholdFinancialBaseline/);
    assert.match(tab, /data-action="establish-financial-baseline"/);
    assert.match(tab, /Treat the current household wealth, debt and resources as opening balances/);
});


test('canonical household debt and resources reconcile from dated ledgers after backdated edits', () => {
    const ctx = loadLedger();
    const economy = {};
    ctx.recordBalance(economy, 'debt', 1920, 0, 'baseline', {}, 50);
    ctx.recordBalance(economy, 'debt', 1922, -50, 'debt_change', {
        requestedDelta: -80, replayPolicy: 'clamp-at-zero'
    }, 50);
    ctx.recordBalance(economy, 'debt', 1921, 40, 'debt_change', {
        requestedDelta: 40, replayPolicy: 'clamp-at-zero'
    }, 50);
    ctx.recordBalance(economy, 'food', 1920, 0, 'baseline', {}, 10);
    ctx.recordBalance(economy, 'food', 1922, -10, 'resource_change', {
        requestedDelta: -20, replayPolicy: 'clamp-at-zero'
    }, 10);
    ctx.recordBalance(economy, 'food', 1921, 15, 'resource_change', {
        requestedDelta: 15, replayPolicy: 'clamp-at-zero'
    }, 10);

    const patch = ctx.reconcile(economy, 1922);
    assert.equal(patch.debt, 10);
    assert.equal(patch.resources.food, 5);
    assert.equal(patch.resources.livestock, undefined);
    assert.equal(patch.resources.goods, undefined);
});

test('dated debt and resource mutations reconcile canonical balances only when their ledger is known', () => {
    const debtStart = source.indexOf('function modifyHouseholdDebt');
    const resourceStart = source.indexOf('function updateHouseholdResources');
    const salaryStart = source.indexOf('function receiveSalary');
    const debtMutation = source.slice(debtStart, resourceStart);
    const resourceMutation = source.slice(resourceStart, salaryStart);
    assert.match(debtMutation, /_reconcileDatedBalancePatch\(economy, reconciliationYear\)/);
    assert.match(resourceMutation, /_reconcileDatedBalancePatch\(economy, reconciliationYear\)/);
    assert.match(debtMutation, /year <= reconciliationYear/);
    assert.match(resourceMutation, /year <= reconciliationYear/);
});


test('paired household trade ledger entries share an operation id and conserve each transfer', () => {
    const ctx = loadLedger();
    const source = {};
    const target = {};
    const tradeId = 'trade-1924-test';
    // A trade is replayed as its recorded signed transfer, not as two
    // independent zero-floor operations. Backdated changes can alter each
    // opening balance without changing the amount transferred between them.
    ctx.recordBalance(source, 'food', 1920, 0, 'baseline', {}, 100);
    ctx.recordBalance(target, 'food', 1920, 0, 'baseline', {}, 20);
    ctx.recordBalance(source, 'food', 1924, -30, 'trade', {
        tradeId, partnerId: 'target', counterpartyRole: 'export'
    }, 100);
    ctx.recordBalance(target, 'food', 1924, 30, 'trade', {
        tradeId, partnerId: 'source', counterpartyRole: 'import'
    }, 20);
    ctx.recordBalance(source, 'food', 1922, 15, 'resource_change', {
        requestedDelta: 15, replayPolicy: 'clamp-at-zero'
    }, 100);
    const sourceAtTrade = ctx.calculateBalance(source, 'food', 1924).value;
    const targetAtTrade = ctx.calculateBalance(target, 'food', 1924).value;
    assert.equal(sourceAtTrade, 85);
    assert.equal(targetAtTrade, 50);
    const sourceEvent = source.foodLedger.find(event => event.tradeId === tradeId);
    const targetEvent = target.foodLedger.find(event => event.tradeId === tradeId);
    assert.ok(sourceEvent && targetEvent);
    assert.equal(sourceEvent.amount + targetEvent.amount, 0);
});

test('executeTrade assigns one shared id to both household sides and ledger entries', () => {
    const start = source.indexOf('function executeTrade(');
    const end = source.indexOf('function getTradePartners(', start);
    const trade = source.slice(start, end);
    assert.match(trade, /var tradeId = 'trade-' \+ year \+ '-' \+ Date\.now\(\)/);
    assert.match(trade, /type: 'export',[\s\S]*?tradeId: tradeId/);
    assert.match(trade, /type: 'import',[\s\S]*?tradeId: tradeId/);
    assert.match(trade, /tradeId: tradeEntry\.tradeId/);
});


test('annual household economy replaces a prior result for the same year', () => {
    const start = source.indexOf('function processAnnualEconomy(');
    const end = source.indexOf('var MAX_CATCH_UP_YEARS', start);
    const annual = source.slice(start, end);
    assert.match(source, /function _replaceAnnualWealthEvent\(/);
    assert.match(source, /event\.type !== 'annual_economy' \|\| event\.year !== year/);
    assert.match(annual, /_replaceAnnualWealthEvent\(economy, year, netChange/);
    assert.match(annual, /annualSnapshot = _calculateWealthAtYear\(economy, year\)/);
    assert.match(annual, /entry\.type !== 'annual_economy' \|\| entry\.year !== year/);
    assert.doesNotMatch(annual, /YEAR_ALREADY_PROCESSED/);
    assert.match(annual, /nowBankrupt = R\.evaluateBankruptcy\(computedWealth\)/);
});

test('annual household event-log projections are replaced instead of duplicated', () => {
    const start = source.indexOf('function processAnnualEconomy(');
    const end = source.indexOf('var MAX_CATCH_UP_YEARS', start);
    const annual = source.slice(start, end);
    assert.match(annual, /entry\.year !== year/);
    assert.match(annual, /enterprise_profit', 'enterprise_loss', 'rent_income', 'rent_expense/);
});


test('annual household budgets do not project undated present-day sources into earlier years', () => {
    assert.match(source, /function _sourceAppliesToYear\(source, year\)/);
    assert.match(source, /return year === _getCurrentYearSafe\(\)/);
    assert.match(source, /_sourceAppliesToYear\(source, year\) && _isFiniteNumber\(source\.amount\)/);
    assert.match(source, /_sourceAppliesToYear\(expense, year\) && _isFiniteNumber\(expense\.amount\)/);
    assert.match(source, /calculateEnterpriseNet\(householdId, year\)/);
    assert.match(source, /if \(year === undefined \|\| year === null\) year = _getCurrentYearSafe\(\)/);
    assert.match(source, /getHouseholdEnterpriseSummariesAtYear/);
    assert.match(source, /hasDebtBaseline = _isFiniteNumber\(\(record\.economy \|\| \{\}\)\.debtLedgerStartYear\)/);
    assert.match(source, /year === _getCurrentYearSafe\(\) && !hasDebtBaseline \? record\.debt : null/);
});

test('historical staff payroll does not fall back to current household membership', () => {
    const start = source.indexOf('function calculateAnnualStaffWages(');
    const end = source.indexOf('function calculateAnnualExpenses(', start);
    const payroll = source.slice(start, end);
    assert.match(payroll, /getCharacterHouseholdAtYear\(relationship\.participantA, year\)/);
    assert.match(payroll, /year === _getCurrentYearSafe\(\)/);
    assert.match(payroll, /: null/);
});


test('enterprise annual history captures single-year income and expense inputs for household snapshots', () => {
    const economics = fs.readFileSync(path.join(__dirname, '..', 'js', 'industry', 'industry-economics.js'), 'utf8');
    const queries = fs.readFileSync(path.join(__dirname, '..', 'js', 'industry', 'industry-queries.js'), 'utf8');
    assert.match(economics, /annualIncome: annualIncome/);
    assert.match(economics, /annualExpenses: annualExpenses/);
    assert.match(economics, /yearsProcessed: yearsProcessed/);
    assert.match(queries, /function getHouseholdEnterpriseSummariesAtYear\(householdId, year\)/);
    assert.match(queries, /entry\.yearsProcessed !== 1/);
    assert.match(queries, /summary\.annualProfit = annual\.annualIncome - annual\.annualExpenses/);
    assert.match(queries, /getHouseholdEnterpriseSummariesAtYear: getHouseholdEnterpriseSummariesAtYear/);
});


test('historical service payroll uses dated wage history instead of current wage', () => {
    assert.match(source, /function _getServiceWageAtYear\(relationship, year\)/);
    assert.match(source, /metadata\.wageHistory/);
    assert.match(source, /entry\.year > year/);
    assert.match(source, /year === _getCurrentYearSafe\(\) && _isFiniteNumber\(metadata\.wage\)/);
    assert.match(source, /_getServiceWageAtYear\(relationship, year\)/);
});


test('service wage corrections are stored as replaceable effective-year history', () => {
    const commands = fs.readFileSync(path.join(__dirname, '..', 'js', 'relationships', 'relationship-commands.js'), 'utf8');
    assert.match(commands, /function setServiceWage\(id, wage, effectiveYear\)/);
    assert.match(commands, /entry\.year !== effectiveYear/);
    assert.match(commands, /metadata\.wageHistory = history/);
    assert.match(commands, /if \(latestCurrent\) metadata\.wage = latestCurrent\.wage/);
    assert.match(commands, /setServiceWage: setServiceWage/);
});


test('service creation and wage adjustment preserve effective-year wage history', () => {
    const servants = fs.readFileSync(path.join(__dirname, '..', 'js', 'households', 'household-servant.js'), 'utf8');
    assert.match(servants, /wageHistory: \[\{ year: startYear, wage: wage/);
    assert.match(servants, /wageHistory = wageHistory\.filter\(function \(entry\)/);
    assert.match(servants, /entry\.year !== year/);
    assert.match(servants, /latestCurrentWage = entry/);
    assert.match(servants, /Legacy current-year baseline/);
    assert.match(servants, /Wage cannot take effect before service starts/);
    assert.match(servants, /oldWageKnown && year === currentYear && delta !== 0/);
    assert.match(servants, /var hadPromotionWageHistory = Array\.isArray\(metadata\.wageHistory\)/);
    assert.match(servants, /var promotionWageHistory = hadPromotionWageHistory\s*\? metadata\.wageHistory\.map/);
    assert.match(servants, /latestPromotionWage = entry/);
    assert.match(servants, /promotionCurrentYear,\s*wage: metadata\.wage/);
    assert.match(servants, /serviceTypeHistory = serviceTypeHistory\.filter/);
    assert.match(servants, /currentServiceType = entry/);
    assert.match(servants, /promotionYear === promotionCurrentYear && options\.updateHouseholdRole/);
    assert.match(servants, /promotionYear === promotionCurrentYear && _trustPresent/);
    assert.match(servants, /Promotion cannot take effect before service starts/);
    assert.match(servants, /entry\.year < promotionYear/);
});


test('historical net worth refuses to reuse current personal cash, bank balances or debt', () => {
    const wealth = fs.readFileSync(
        path.join(__dirname, '..', 'js', 'economy', 'wealth-system.js'),
        'utf8'
    );
    const branchStart = wealth.indexOf("if (historical) {\n            seenChars.forEach");
    const fallbackStart = wealth.indexOf("\n        } else {\n            seenChars.forEach", branchStart);
    const historicalPersonalBranch = wealth.slice(branchStart, fallbackStart);
    assert.match(historicalPersonalBranch, /CharacterEconomy\.getFinanceAtYear/);
    assert.match(wealth, /Member cash: ' \+ cid/);
    assert.match(wealth, /Personal debt: ' \+ cid/);
    assert.equal(/Number\(c\.wealth\)|_bankTotal\(cid, cur\)|Number\(c\.debt\)/.test(historicalPersonalBranch), false);
    assert.match(wealth, /result\.netWorth = historical && !result\.historicalComplete\s*\? null/);
    assert.match(wealth, /function _bankTotal\(cid, cur\)/);
});

test('historical household wealth remains incomplete when a member has no dated personal balances', () => {
    const wealth = fs.readFileSync(
        path.join(__dirname, '..', 'js', 'economy', 'wealth-system.js'),
        'utf8'
    );
    assert.match(wealth, /result\.unknownSources\.push\('Member cash: ' \+ cid\)/);
    assert.match(wealth, /result\.unknownSources\.push\('Personal debt: ' \+ cid\)/);
    assert.match(wealth, /finance\.bankKnown === true/);
    assert.match(wealth, /result\.historicalComplete = result\.unknownSources\.length === 0/);
    const branchStart = wealth.indexOf("if (historical) {\n            seenChars.forEach");
    const fallbackStart = wealth.indexOf("\n        } else {\n            seenChars.forEach", branchStart);
    const historicalPersonalBranch = wealth.slice(branchStart, fallbackStart);
    assert.ok(historicalPersonalBranch.includes('result.unknownSources.push'));
    assert.equal(/Number\(c\.wealth\)|_bankTotal\(cid, cur\)|Number\(c\.debt\)/.test(historicalPersonalBranch), false);
});
