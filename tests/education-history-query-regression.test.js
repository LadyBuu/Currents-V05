'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');

test('Education history queries collect student, teacher and headmaster events without death-correction state', () => {
    const institution = {
        id: 'school-1',
        name: 'North School',
        history: [
            { id: 'e1', type: 'student_enrolled', year: 1900, entityId: 'c1', timestamp: 1 },
            { id: 'e2', type: 'student_graduated', year: 1904, entityId: 'c1', timestamp: 2 },
            { id: 'e3', type: 'teacher_hired', year: 1905, entityId: 'c1', timestamp: 3 },
            { id: 'e4', type: 'teacher_departed', year: 1910, entityId: 'c1', timestamp: 4 },
            { id: 'e5', type: 'headmaster_appointed', year: 1911, entityId: 'c1', timestamp: 5 }
        ]
    };
    const window = {
        HISTORY_EVENT_TYPES: {
            STUDENT_ENROLLED: 'student_enrolled',
            STUDENT_GRADUATED: 'student_graduated',
            STUDENT_WITHDREW: 'student_withdrew',
            TEACHER_HIRED: 'teacher_hired',
            TEACHER_DEPARTED: 'teacher_departed',
            HEADMASTER_APPOINTED: 'headmaster_appointed',
            HEADMASTER_ENDED: 'headmaster_ended'
        },
        EducationState: {
            getInstitution: id => id === institution.id ? institution : null,
            _getInstitutionCanonical: id => id === institution.id ? institution : null,
            getAllInstitutions: () => [institution]
        },
        getCharacterById: () => null,
        getCurrentYear: () => 1920,
        generateId: () => 'eduevt-test'
    };
    const moduleRef = { exports: {} };
    vm.runInNewContext(
        fs.readFileSync(path.join(__dirname, '..', 'js/education/education-history.js'), 'utf8'),
        { window, module: moduleRef, Object, Array, Number, Date, String },
        { filename: 'education-history.js' }
    );
    const history = moduleRef.exports;

    assert.deepEqual(
        Array.from(history.getStudentEducationHistory('c1'), event => event.id),
        ['e2', 'e1']
    );
    assert.deepEqual(
        Array.from(history.getTeacherEmploymentHistory('c1'), event => event.id),
        ['e4', 'e3']
    );
    assert.deepEqual(
        Array.from(history.getCharacterHeadmasterHistory('c1'), event => event.id),
        ['e5']
    );
    const combined = history.getCharacterEducationHistory('c1');
    assert.equal(combined.totalEvents, 5);
    assert.equal(combined.asStudent.length, 2);
    assert.equal(combined.asTeacher.length, 2);
    assert.equal(combined.asHeadmaster.length, 1);
});
