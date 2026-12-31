'use strict';

const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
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
