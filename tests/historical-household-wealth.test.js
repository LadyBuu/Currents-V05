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
        extractFunction('_recordWealthLedger'),
        extractFunction('_calculateWealthAtYear'),
        extractFunction('getHouseholdWealthAtYear'),
        'this.recordWealth = _recordWealthLedger;',
        'this.calculate = _calculateWealthAtYear;',
        'this.query = getHouseholdWealthAtYear;'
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
    assert.match(source, /_recordWealthLedger\(economy, y, -tuition, 'tuition_paid'/);
    assert.match(source, /_recordWealthLedger\(economy, year, -oldWealth, 'bankruptcy'/);
});
