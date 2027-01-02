'use strict';

const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const test = require('node:test');

const source = fs.readFileSync(
    path.join(__dirname, '..', 'js/education/education-annual.js'),
    'utf8'
);

test('education progression stores a durable outcome for each processed year', () => {
    assert.match(source, /progressionHistory:\s*existingHistory/);
    assert.match(source, /year:\s*currentYear,\s*status:\s*'completed'/);
    assert.match(source, /skillGains:\s*result\.skillGains\.map/);
    assert.match(source, /creditsEarned:\s*degree \? creditsThisYear : 0/);
    assert.match(source, /completedDisciplineIds:\s*degree \? completedThisYear\.slice\(\) : \[\]/);
    assert.match(source, /qualificationAwardsEarned:\s*awardsEarnedThisYear\.slice\(\)/);
});

test('repeating a year with a recorded progression outcome is idempotently skipped', () => {
    assert.match(source, /progressionHistory\.some\(function \(entry\)/);
    assert.match(source, /Number\(entry\.year\) === Number\(currentYear\)/);
    assert.match(source, /entry\.status === 'completed'/);
    assert.match(source, /if \(recordedYear\) return result/);
});

test('legacy high-water markers still block unsafe historical replay', () => {
    assert.match(source, /lastAnnualProcessedYear >= currentYear/);
    assert.match(source, /historical_progression_not_supported/);
    assert.match(source, /lastAnnualProcessedYear: currentYear/);
});


test('annual Education rejects non-current years before hydration or financial mutations', () => {
    const entry = source.indexOf('function processAnnualEducation(');
    const institutionEntry = source.indexOf('function processAnnualInstitution(');
    assert.notEqual(entry, -1);
    assert.notEqual(institutionEntry, -1);

    const annualBody = source.slice(entry, institutionEntry);
    const institutionBody = source.slice(institutionEntry);
    assert.match(annualBody, /Number\(currentYear\) !== Number\(_getCurrentYear\(\)\)/);
    assert.match(annualBody, /scope: 'historical_replay'/);
    assert.ok(annualBody.indexOf('scope: \'historical_replay\'') < annualBody.indexOf('_ensureEducationStateHydrated()'));
    assert.match(institutionBody, /Number\(currentYear\) !== Number\(_getCurrentYear\(\)\)/);
    assert.match(institutionBody, /scope: 'historical_replay'/);
    assert.ok(institutionBody.indexOf('scope: \'historical_replay\'') < institutionBody.indexOf('_ensureEducationStateHydrated()'));
});


test('failed withdrawn-student tuition reversal makes annual Education unsuccessful', () => {
    assert.match(source, /e\.scope === 'withdrawal' \|\| e\.scope === 'tuition_reversal'/);
});


test('standalone institution annual processing retries archived withdrawn-student tuition reversals', () => {
    const start = source.indexOf('function processAnnualInstitution(');
    const end = source.indexOf('Backwards-compatible alias', start);
    const institution = source.slice(start, end);
    assert.match(institution, /archivedWithdrawalsForInstitution/);
    assert.match(institution, /scope: 'tuition_reversal'/);
    assert.match(institution, /e\.scope === 'tuition_reversal' \|\| e\.scope === 'persist'/);
});


test('school finance calculators reject historical years while their source inputs are mutable current state', () => {
    const commandSource = fs.readFileSync(
        path.join(__dirname, '..', 'js/education/education-commands.js'), 'utf8'
    );
    const publicStart = commandSource.indexOf('function calculatePublicSchoolFunding(');
    const privateStart = commandSource.indexOf('function calculatePrivateSchoolProfit(');
    assert.notEqual(publicStart, -1);
    assert.notEqual(privateStart, -1);
    const publicEnd = commandSource.indexOf('function applyGovernmentFunding(', publicStart);
    const privateEnd = commandSource.indexOf('function processPrivateSchoolProfit(', privateStart);
    const publicCalc = commandSource.slice(publicStart, publicEnd);
    const privateCalc = commandSource.slice(privateStart, privateEnd);
    assert.match(publicCalc, /Number\(y\) !== Number\(_getCurrentYear\(\)\)/);
    assert.ok(publicCalc.indexOf('Historical public-school funding is unavailable') <
        publicCalc.indexOf('var studentCount'));
    assert.match(privateCalc, /Number\(y\) !== Number\(_getCurrentYear\(\)\)/);
    assert.ok(privateCalc.indexOf('Historical private-school profit is unavailable') <
        privateCalc.indexOf('_calculateTuition'));
});


test('private school profit removes an orphaned household credit when the owner is cleared', () => {
    const commandSource = fs.readFileSync(
        path.join(__dirname, '..', 'js/education/education-commands.js'), 'utf8'
    );
    const start = commandSource.indexOf('function processPrivateSchoolProfit(');
    const end = commandSource.indexOf('function processAllSchoolFinances(', start);
    const process = commandSource.slice(start, end);
    assert.match(process, /transferHouseholdId = householdId \|\| \(prior && prior\.householdId\)/);
    assert.match(process, /var transferAmount = householdId \? calc\.profit : 0/);
    assert.match(process, /householdId: householdId,[\s\S]*?sourceKey: sourceKey/);
    assert.match(process, /transferHouseholdId, previousProfitAmount/);
});


test('school finance refuses cross-ownership double posting until the prior outcome is reversed', () => {
    const commandSource = fs.readFileSync(
        path.join(__dirname, '..', 'js/education/education-commands.js'), 'utf8'
    );
    const fundingStart = commandSource.indexOf('function applyGovernmentFunding(');
    const fundingEnd = commandSource.indexOf('function calculatePrivateSchoolProfit(', fundingStart);
    const profitStart = commandSource.indexOf('function processPrivateSchoolProfit(');
    const profitEnd = commandSource.indexOf('function processAllSchoolFinances(', profitStart);
    const funding = commandSource.slice(fundingStart, fundingEnd);
    const profit = commandSource.slice(profitStart, profitEnd);
    assert.match(funding, /priorPrivateProfit/);
    assert.match(funding, /coordinated reversal is required before public funding can be posted/);
    assert.match(profit, /priorPublicFunding/);
    assert.match(profit, /coordinated treasury reversal is required before private profit can be posted/);
});


test('archived Education withdrawal years preserve year zero and prefer explicit withdrawalYear', () => {
    const helper = source.match(/function _getArchivedWithdrawalYear\(record\) \{[\s\S]*?\n    \}/);
    assert.ok(helper, 'archived withdrawal year helper exists');
    const getYear = vm.runInNewContext('(' + helper[0] + ')', { Number });

    assert.equal(getYear({ withdrawalYear: 0, withdrawnYear: 4 }), 0);
    assert.equal(getYear({ withdrawalYear: -12 }), -12);
    assert.equal(getYear({ withdrawalYear: null, withdrawnYear: 7 }), 7);
    assert.equal(getYear({}), null);
    assert.equal(getYear({ withdrawalYear: null, withdrawnYear: null }), null);
    assert.equal(getYear(null), null);
});


test('education progression outcomes preserve deterministic source-input snapshots', () => {
    assert.match(source, /function _cloneJson\(value\)/);
    assert.match(source, /inputSnapshot:\s*_cloneJson\(inputSnapshot\)/);
    assert.match(source, /schemaVersion:\s*1/);
    assert.match(source, /yearsEnrolled:\s*yearsEnrolled/);
    assert.match(source, /studentRecord:\s*\{/);
    assert.match(source, /progressionHistory:\s*_cloneJson\(studentRecord\.progressionHistory \|\| \[\]\)/);
    assert.match(source, /institution:\s*\{/);
    assert.match(source, /selectedDegree:\s*_cloneJson\(degree\)/);
    assert.match(source, /proficienciesBefore:\s*_cloneJson\(inputProficiencies\)/);
    assert.match(source, /literacyBefore:\s*_cloneJson\(inputLiteracy\)/);
});
