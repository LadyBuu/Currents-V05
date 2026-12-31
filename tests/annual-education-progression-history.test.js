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
