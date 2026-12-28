'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');

function loadEducationRules() {
    const window = {
        EDUCATION_LEVELS: {
            ILLITERATE: { literacy: 0 },
            BASIC: { literacy: 30 }
        }
    };
    const moduleRef = { exports: {} };
    const source = fs.readFileSync(
        path.join(__dirname, '..', 'js/education/education-rules.js'),
        'utf8'
    );
    vm.runInNewContext(source, { window, module: moduleRef, isFinite, Number, Math });
    return moduleRef.exports;
}

test('degree graduation readiness follows the declared degree year, not elapsed time', () => {
    const rules = loadEducationRules();

    assert.deepEqual(
        rules.isDegreeGraduationEligible({
            degreeYear: 2,
            durationYears: 5,
            earnedCredits: 300,
            requiredCredits: 300
        }),
        { eligible: false, reason: 'not_final_degree_year' }
    );

    assert.deepEqual(
        rules.isDegreeGraduationEligible({
            degreeYear: 5,
            durationYears: 5,
            earnedCredits: 299,
            requiredCredits: 300
        }),
        { eligible: false, reason: 'insufficient_credits' }
    );

    assert.deepEqual(
        rules.isDegreeGraduationEligible({
            degreeYear: 5,
            durationYears: 5,
            earnedCredits: 300,
            requiredCredits: 300
        }),
        { eligible: true, reason: null }
    );
});

test('degree graduation rejects invalid or out-of-range declared years', () => {
    const rules = loadEducationRules();

    for (const degreeYear of [0, -1, 6, 2.5, NaN]) {
        assert.equal(
            rules.isDegreeGraduationEligible({
                degreeYear,
                durationYears: 5,
                earnedCredits: 300,
                requiredCredits: 300
            }).eligible,
            false
        );
    }
});
