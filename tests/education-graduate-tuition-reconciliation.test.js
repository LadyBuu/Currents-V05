'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');

const source = fs.readFileSync(
    path.join(__dirname, '..', 'js/education/education-annual.js'),
    'utf8'
);

function loadGraduateTuitionReconciler(institution, charge) {
    const helper = source.match(/function _reconcileArchivedGraduateTuition\(institutionRefs, results, shouldPersist\) \{[\s\S]*?\n    \}/);
    assert.ok(helper, 'graduate tuition reconciler exists');
    const context = {
        _state: () => ({
            _getInstitutionCanonical: id => id === institution.id ? institution : null
        }),
        _commands: () => ({ chargeAnnualTuition: charge }),
        _isValidAnnualWorldYear: year => Number.isInteger(year) && year >= -10000 && year <= 9999,
        Array,
        Number,
        Object
    };
    vm.runInNewContext(helper[0] + '\nthis.run = _reconcileArchivedGraduateTuition;', context);
    return context.run;
}

test('annual graduate tuition reconciliation reverses only paid years after graduation', () => {
    const institution = {
        id: 'school-a',
        graduates: [{
            studentId: 'student-a',
            graduationYear: 10,
            tuitionPayments: [
                { year: 9, status: 'paid', amount: 80 },
                { year: 11, status: 'paid', amount: 100 },
                { year: 10, status: 'reversed', amount: 0, reversalReason: 'Student graduated before the selected tuition year' },
                { year: 12, status: 'reversed', amount: 0, reversalReason: 'Student died before the selected tuition year' }
            ]
        }]
    };
    const calls = [];
    const run = loadGraduateTuitionReconciler(institution, function (institutionId, studentId, year, options) {
        calls.push({ institutionId, studentId, year, options });
        return year === 11
            ? { success: true, reversed: true, refundedAmount: 100, householdId: 'house-a' }
            : { success: true, amount: 80, householdId: 'house-a' };
    });
    const results = { errors: [], tuitionPayments: [], persistenceBlocked: false };

    run([institution], results, true);

    assert.equal(calls.length, 2);
    assert.equal(calls[0].institutionId, 'school-a');
    assert.equal(calls[0].studentId, 'student-a');
    assert.equal(calls[0].year, 11);
    assert.equal(calls[0].options.graduationYear, 10);
    assert.equal(calls[0].options.persist, true);
    assert.equal(calls[1].year, 10);
    assert.equal(results.tuitionReversals.length, 1);
    assert.equal(results.tuitionReversals[0].amount, 100);
    assert.equal(results.tuitionPayments.length, 1);
    assert.equal(results.tuitionPayments[0].reactivated, true);
    assert.equal(results.tuitionPayments[0].amount, 80);
    assert.equal(results.errors.length, 0);
});

test('annual graduate tuition reconciliation fails closed when paid records have no graduation year', () => {
    const institution = {
        id: 'school-a',
        graduates: [{
            studentId: 'student-a',
            graduationYear: null,
            tuitionPayments: [{ year: 11, status: 'paid', amount: 100 }]
        }]
    };
    let calls = 0;
    const run = loadGraduateTuitionReconciler(institution, () => {
        calls++;
        return { success: true };
    });
    const results = { errors: [], tuitionPayments: [], persistenceBlocked: false };

    run([institution], results, true);

    assert.equal(calls, 0);
    assert.equal(results.errors.length, 1);
    assert.equal(results.errors[0].scope, 'graduate_tuition_reversal');
    assert.match(results.errors[0].error, /no valid graduation year/);
});

test('both annual Education entry points reconcile archived graduate tuition', () => {
    assert.match(source, /_reconcileArchivedGraduateTuition\(\[refreshedForTuition\], results, shouldPersist\)/);
    assert.match(source, /_reconcileArchivedGraduateTuition\(annualInstitutions, results, shouldPersist\)/);
});
