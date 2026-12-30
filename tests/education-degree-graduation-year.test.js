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

    let result = rules.isDegreeGraduationEligible({
        degreeYear: 2, durationYears: 5, earnedCredits: 300, requiredCredits: 300
    });
    assert.equal(result.eligible, false);
    assert.equal(result.reason, 'not_final_degree_year');

    result = rules.isDegreeGraduationEligible({
        degreeYear: 5, durationYears: 5, earnedCredits: 299, requiredCredits: 300
    });
    assert.equal(result.eligible, false);
    assert.equal(result.reason, 'insufficient_credits');

    result = rules.isDegreeGraduationEligible({
        degreeYear: 5, durationYears: 5, earnedCredits: 300, requiredCredits: 300
    });
    assert.equal(result.eligible, true);
    assert.equal(result.reason, null);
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

test('qualification award stages require stage year and cumulative required credits and are awarded once', () => {
    const rules = loadEducationRules();
    const degree = {
        years: [
            { year: 1, disciplines: [{ id: 'a', classType: 'common', credits: 60 }] },
            { year: 2, disciplines: [{ id: 'b', classType: 'common', credits: 60 }] },
            { year: 3, disciplines: [{ id: 'c', classType: 'common', credits: 60 }] }
        ],
        awards: [
            { year: 1, qualificationLevel: 'certificate', qualificationTitle: 'Certificate' },
            { year: 2, qualificationLevel: 'bachelors', qualificationTitle: 'Bachelor' },
            { year: 3, qualificationLevel: 'masters', qualificationTitle: 'Master' }
        ]
    };
    assert.deepEqual(Array.from(rules.getEligibleQualificationAwards(degree, 1, 1, 59, []), a => a.year), []);
    assert.deepEqual(Array.from(rules.getEligibleQualificationAwards(degree, 1, 1, 60, []), a => a.year), [1]);
    assert.deepEqual(Array.from(rules.getEligibleQualificationAwards(degree, 1, 2, 119, [degree.awards[0]]), a => a.year), []);
    assert.deepEqual(Array.from(rules.getEligibleQualificationAwards(degree, 1, 2, 120, [degree.awards[0]]), a => a.year), [2]);
    assert.deepEqual(Array.from(rules.getEligibleQualificationAwards(degree, 3, 3, 60, []), a => a.year), [3]);
    assert.deepEqual(Array.from(rules.getEligibleQualificationAwards(degree, 1, 3, 180, degree.awards), a => a.year), []);
});
