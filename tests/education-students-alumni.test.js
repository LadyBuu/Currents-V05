'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');

test('education student roster filters enrolled students and alumni separately', () => {
    const window = {
        TabManager: {
            register: function() {},
            requestRender: function() {}
        },
        EducationQueries: {},
        EducationUIState: {}
    };
    const moduleRef = { exports: {} };
    const context = { window, module: moduleRef, console };
    const source = fs.readFileSync(
        path.join(__dirname, '..', 'js/tabs/education-students-tab.js'),
        'utf8'
    );
    vm.runInNewContext(source, context, {
        filename: 'education-students-tab.js'
    });

    const tab = moduleRef.exports;
    const roster = [
        { studentId: 'active-1', studentName: 'Ada', institutionId: 'school', isAlumni: false, readyForGraduation: true },
        { studentId: 'alumni-1', studentName: 'Grace', institutionId: 'school', isAlumni: true, readyForGraduation: false },
        { studentId: 'active-2', studentName: 'Linus', institutionId: 'academy', isAlumni: false, readyForGraduation: false },
        { studentId: 'withdrawn-1', studentName: 'Katherine', institutionId: 'school', isAlumni: false, isWithdrawn: true, readyForGraduation: false },
        { studentId: 'deceased-1', studentName: 'Alan', institutionId: 'school', isAlumni: false, isDeceased: true, readyForGraduation: false }
    ];

    assert.deepEqual(
        tab._applyFilters(roster, { institutionId: 'all', rosterType: 'enrolled', sortBy: 'name' })
            .map(student => student.studentId).join(','),
        'active-1,active-2'
    );
    assert.deepEqual(
        tab._applyFilters(roster, { institutionId: 'all', rosterType: 'alumni', sortBy: 'name' })
            .map(student => student.studentId).join(','),
        'alumni-1'
    );
    assert.deepEqual(
        tab._applyFilters(roster, { institutionId: 'school', rosterType: 'all', sortBy: 'name' })
            .map(student => student.studentId).join(','),
        'active-1,alumni-1,withdrawn-1,deceased-1'
    );
    assert.equal(
        tab._applyFilters(roster, { institutionId: 'all', rosterType: 'withdrawn', sortBy: 'name' })[0].studentId,
        'withdrawn-1'
    );
    assert.equal(
        tab._applyFilters(roster, { institutionId: 'all', rosterType: 'deceased', sortBy: 'name' })[0].studentId,
        'deceased-1'
    );
});
