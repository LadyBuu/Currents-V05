'use strict';

const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const test = require('node:test');

const root = path.join(__dirname, '..');
const read = file => fs.readFileSync(path.join(root, file), 'utf8');

test('Government salary requirements explicitly use annual G units', () => {
    const economy = read('js/government/government-economy.js');
    assert.match(economy, /Position salary calculations and overrides are annual G amounts/);
    assert.match(economy, /currency:\s*'G',[\s\S]*?salaryPeriod:\s*'annual'/);
    assert.match(economy, /salaryPeriod:\s*'annual',[\s\S]*?totalSalaryRequirement:/);
    assert.match(economy, /totalSalaryRequirement:\s*calculationIncomplete\s*\?\s*null\s*:\s*Math\.round\(total\)/);
});

test('Government salary credit is an explicit one-time annual transfer, not recurring payroll', () => {
    const commands = read('js/government/government-commands.js');
    const start = commands.indexOf('function paySalaryForAssignment(');
    const end = commands.indexOf('// ---- Government type commands', start);
    assert.ok(start >= 0 && end > start, 'salary payment helper must remain identifiable');
    const payment = commands.slice(start, end);
    assert.match(commands, /one full annual salary amount as a one-time transfer/);
    assert.match(commands, /Assignment does not invoke it/);
    assert.match(payment, /paymentType:\s*'one-time'/);
    assert.match(payment, /salaryPeriod:\s*'annual'/);
    assert.equal(payment.includes('RecurringPayment'), false,
        'the helper must not silently become a recurring payment scheduler');

    const assignStart = commands.indexOf('function assignCharacterToPosition(');
    const assignEnd = commands.indexOf('function endAssignment(', assignStart);
    assert.ok(assignStart >= 0 && assignEnd > assignStart,
        'assignment command must remain identifiable');
    assert.equal(commands.slice(assignStart, assignEnd).includes('paySalaryForAssignment'), false,
        'creating an appointment must not silently disburse a full annual salary');
});

test('Government salary budget UI distinguishes annual requirements from disbursements', () => {
    const modal = read('js/government/modals-government-economy.js');
    assert.ok(modal.includes("vm.summary.totalSalaryRequirement + ' G/year"));
    assert.ok(modal.includes("r.totalSalaryRequirement + ' G/year"));
    assert.ok(modal.includes("? vm.totalSalaryRequirement : 0) + ' G/year"));
    assert.match(modal, /not proof that salaries have been disbursed/);
});

test('Government salary overrides do not take effect before their recorded year', () => {
    const economy = read('js/government/government-economy.js');
    const start = economy.indexOf('function _pickLatestOverride(');
    const end = economy.indexOf('function calculatePositionSalary(', start);
    assert.ok(start >= 0 && end > start, 'salary override selector must remain identifiable');
    const selector = economy.slice(start, end);
    assert.match(selector, /o\.year != null && currentYear != null && o\.year > currentYear\) continue/);
    assert.match(selector, /o\.year >= best\.year/);
});

test('Government position priority and salary override inputs retain effective years', () => {
    const commands = read('js/government/government-commands.js');
    const queries = read('js/government/government-queries.js');
    const economy = read('js/government/government-economy.js');
    assert.match(commands, /priorityHistory:\s*\[\{\s*year:\s*_now\(\),\s*priority:/);
    assert.match(commands, /updates\.year/);
    assert.match(commands, /Position priority must be a finite number/);
    assert.match(commands, /latestCurrentPriorityYear/);
    assert.match(commands, /Salary override year must be a valid world year/);
    assert.match(queries, /function getPositionPriorityAtYear/);
    assert.match(queries, /getPositionPriorityAtYear:\s*getPositionPriorityAtYear/);
    assert.match(economy, /requireDatedOverrides:\s*currentYear !== _now\(\)/);
    assert.match(economy, /Historical department jurisdiction and position definitions are not fully dated/);
});

test('Government historical salary calculations reject invalid explicit years', () => {
    const economy = read('js/government/government-economy.js');
    assert.match(economy, /function calculatePositionSalary[\s\S]*?year !== undefined && year !== null && !_isValidYear\(year\)\) return null/);
    assert.match(economy, /function calculateDepartmentSalaryRequirements[\s\S]*?year !== undefined && year !== null && !_isValidYear\(year\)\) return null/);
    assert.match(economy, /function calculateLocationSalaryRequirements[\s\S]*?year !== undefined && year !== null && !_isValidYear\(year\)\) return null/);
});
