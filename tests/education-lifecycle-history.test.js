'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');

const root = path.join(__dirname, '..');

function loadQueries(character) {
    const window = {
        EducationRules: {},
        getCharacterById: id => id === character.id ? character : null
    };
    const moduleRef = { exports: {} };
    vm.runInNewContext(
        fs.readFileSync(path.join(root, 'js/education/education-queries.js'), 'utf8'),
        { window, module: moduleRef, Object, Array, Number, Math, isFinite },
        { filename: 'education-queries.js' }
    );
    return moduleRef.exports;
}

test('education lifecycle commands preserve dated enrolment, withdrawal and graduation events', () => {
    const source = fs.readFileSync(
        path.join(root, 'js/character/character-commands.js'), 'utf8'
    );
    assert.match(source, /statusHistory:\s*Array\.isArray\(incoming\.statusHistory\)/);
    assert.match(source, /status:\s*'enrolled'/);
    assert.match(source, /status:\s*'withdrawn'/);
    assert.match(source, /status:\s*'graduated'/);
    assert.match(source, /Withdrawal year must be a positive integer/i);
    assert.match(source, /Graduation year must be a positive integer/i);
});

test('explicit-year student institution projection follows dated lifecycle events', () => {
    const character = {
        id: 'student-1',
        education: {
            school: {
                institutionName: 'North School',
                enrolledYear: 1400,
                statusHistory: [
                    { year: 1400, status: 'enrolled' },
                    { year: 1403, status: 'withdrawn', reason: 'Moved' },
                    { year: 1406, status: 'enrolled' },
                    { year: 1410, status: 'graduated' }
                ]
            }
        }
    };
    const queries = loadQueries(character);

    assert.equal(queries.getStudentInstitutionsAtYear('student-1', 1399).length, 0);
    assert.equal(queries.getStudentInstitutionsAtYear('student-1', 1402)[0].status, 'enrolled');
    assert.equal(queries.getStudentInstitutionsAtYear('student-1', 1404)[0].status, 'withdrawn');
    assert.equal(queries.getStudentInstitutionsAtYear('student-1', 1408)[0].status, 'enrolled');
    assert.equal(queries.getStudentInstitutionsAtYear('student-1', 1410)[0].status, 'graduated');
    assert.equal(queries.getStudentInstitutionsAtYear('student-1', 1411)[0].graduationYear, 1410);
});

test('legacy education records are projected only from known lifecycle dates', () => {
    const character = {
        id: 'student-2',
        education: {
            known: {
                institutionName: 'Known School',
                enrolledYear: 1401,
                withdrawn: true,
                withdrawnYear: 1404,
                withdrawnReason: 'Moved'
            },
            unknown: {
                institutionName: 'Undated School',
                graduated: true
            }
        }
    };
    const queries = loadQueries(character);

    assert.equal(queries.getStudentInstitutionsAtYear('student-2', 1403)[0].status, 'enrolled');
    const atWithdrawal = queries.getStudentInstitutionsAtYear('student-2', 1404);
    assert.equal(atWithdrawal.length, 1);
    assert.equal(atWithdrawal[0].status, 'withdrawn');
    assert.equal(queries.getStudentInstitutionsAtYear('student-2', 1400).length, 0);
    assert.equal(queries.getStudentInstitutionsAtYear('student-2', 1405).length, 1);
});

test('invalid years and missing students return an empty historical education projection', () => {
    const queries = loadQueries({ id: 'student-3', education: {} });
    assert.deepEqual(Array.from(queries.getStudentInstitutionsAtYear('student-3', 0)), []);
    assert.deepEqual(Array.from(queries.getStudentInstitutionsAtYear('missing', 1400)), []);
});
