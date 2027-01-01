'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');

function extractFunction(source, name) {
    const start = source.indexOf('    function ' + name + '(');
    assert.notEqual(start, -1, 'function ' + name + ' exists');
    const brace = source.indexOf('{', start);
    let depth = 0;
    let quote = null;
    let escaped = false;
    for (let i = brace; i < source.length; i++) {
        const ch = source[i];
        if (quote) {
            if (escaped) escaped = false;
            else if (ch === '\\\\') escaped = true;
            else if (ch === quote) quote = null;
            continue;
        }
        if (ch === "'" || ch === '"' || ch === '`') { quote = ch; continue; }
        if (ch === '{') depth++;
        if (ch === '}' && --depth === 0) return source.slice(start, i + 1);
    }
    throw new Error('Unclosed function: ' + name);
}

function loadLeadershipQuery(institution) {
    const source = fs.readFileSync(
        path.join(__dirname, '..', 'js', 'education', 'education-queries.js'),
        'utf8'
    );
    const context = {
        window: {
            isValidYear: year => Number.isInteger(year) && year >= -10000 && year <= 9999,
            HISTORY_EVENT_TYPES: {
                TEACHER_HIRED: 'teacher_hired',
                TEACHER_DEPARTED: 'teacher_departed',
                HEADMASTER_APPOINTED: 'headmaster_appointed',
                HEADMASTER_ENDED: 'headmaster_ended'
            }
        },
        _getEducationState: () => ({ getInstitution: id => id === institution.id ? institution : null }),
        _freeze: value => value,
        _getCurrentYear: () => 1930,
        Number,
        Array,
        Object,
        Math
    };
    vm.runInNewContext(
        extractFunction(source, 'getInstitutionLeadershipAtYear') +
        '\nthis.query = getInstitutionLeadershipAtYear;',
        context
    );
    return context.query;
}

test('institution leadership projection resolves headmaster and teachers at selected years', () => {
    const institution = {
        id: 'school',
        headmasterHistory: [{
            characterId: 'head-legacy',
            name: 'Legacy Head',
            title: 'Dean',
            startYear: 1880,
            endYear: 1890,
            reason: 'Retired'
        }],
        history: [
            { type: 'headmaster_appointed', year: 1900, entityId: 'head-old', entityName: 'Old Head', metadata: { title: 'Rector' }, timestamp: 1 },
            { type: 'teacher_hired', year: 1902, entityId: 'teacher-old', entityName: 'Old Teacher', metadata: { subjectId: 'history', subjectName: 'History', skill: 4 }, timestamp: 2 },
            { type: 'headmaster_ended', year: 1920, entityId: 'head-old', reason: 'Died', timestamp: 3 },
            { type: 'teacher_departed', year: 1920, entityId: 'teacher-old', reason: 'Died', timestamp: 4 },
            { type: 'headmaster_appointed', year: 1925, entityId: 'head-new', entityName: 'New Head', metadata: { title: 'Principal' }, timestamp: 5 },
            { type: 'teacher_hired', year: 1926, entityId: 'teacher-new', entityName: 'New Teacher', metadata: { subjectId: 'math', subjectName: 'Mathematics', skill: 5 }, timestamp: 6 }
        ]
    };
    const query = loadLeadershipQuery(institution);

    const legacyWindow = query('school', 1885);
    assert.equal(legacyWindow.headmasterKnown, true);
    assert.equal(legacyWindow.headmaster.characterId, 'head-legacy');

    const beforeDeath = query('school', 1910);
    assert.equal(beforeDeath.headmasterKnown, true);
    assert.equal(beforeDeath.headmaster.characterId, 'head-old');
    assert.equal(beforeDeath.headmaster.title, 'Rector');
    assert.equal(beforeDeath.teachersKnown, true);
    assert.equal(beforeDeath.teachers.length, 1);
    assert.equal(beforeDeath.teachers[0].teacherId, 'teacher-old');

    const afterDeath = query('school', 1922);
    assert.equal(afterDeath.headmasterKnown, true);
    assert.equal(afterDeath.headmaster, null);
    assert.equal(afterDeath.teachersKnown, true);
    assert.equal(afterDeath.teachers.length, 0);

    const afterResurrectionAppointments = query('school', 1930);
    assert.equal(afterResurrectionAppointments.headmaster.characterId, 'head-new');
    assert.equal(afterResurrectionAppointments.teachers.length, 1);
    assert.equal(afterResurrectionAppointments.teachers[0].teacherId, 'teacher-new');
});

test('institution leadership projection fails closed before known history begins', () => {
    const institution = {
        id: 'school',
        history: [
            { type: 'headmaster_appointed', year: 1900, entityId: 'head-old', entityName: 'Old Head', metadata: { title: 'Rector' }, timestamp: 1 },
            { type: 'teacher_hired', year: 1902, entityId: 'teacher-old', entityName: 'Old Teacher', metadata: { subjectId: 'history' }, timestamp: 2 }
        ]
    };
    const query = loadLeadershipQuery(institution);

    const result = query('school', 1800);

    assert.equal(result.headmasterKnown, false);
    assert.equal(result.headmaster, null);
    assert.equal(result.teachersKnown, false);
    assert.equal(result.teachers.length, 0);
});

test('current-year leadership fallback requires dated legacy starts', () => {
    const institution = {
        id: 'school',
        headmaster: { characterId: 'current-head', name: 'Current Head', startYear: 1920 },
        teachers: [
            { teacherId: 'current-teacher', teacherName: 'Current Teacher', subjectId: 'math', hiredYear: 1925 }
        ],
        history: [
            { type: 'headmaster_appointed', year: 1900, entityId: 'former-head', entityName: 'Former Head', metadata: { title: 'Rector' }, timestamp: 1 },
            { type: 'headmaster_ended', year: 1920, entityId: 'former-head', reason: 'Died', timestamp: 2 },
            { type: 'teacher_hired', year: 1900, entityId: 'former-teacher', entityName: 'Former Teacher', metadata: { subjectId: 'history' }, timestamp: 3 },
            { type: 'teacher_departed', year: 1920, entityId: 'former-teacher', reason: 'Died', timestamp: 4 }
        ]
    };
    const query = loadLeadershipQuery(institution);

    const result = query('school', 1930);

    assert.equal(result.headmasterKnown, true);
    assert.equal(result.headmaster.characterId, 'current-head');
    assert.equal(result.teachersKnown, true);
    assert.equal(result.teachers.length, 1);
    assert.equal(result.teachers[0].teacherId, 'current-teacher');
});


test('headmaster history is derived from dated appointment and end events', () => {
    const source = fs.readFileSync(
        path.join(__dirname, '..', 'js', 'education', 'education-queries.js'),
        'utf8'
    );
    const institution = {
        id: 'school',
        headmasterHistory: [{
            characterId: 'head-legacy',
            name: 'Legacy Head',
            title: 'Dean',
            startYear: 1880,
            endYear: 1890,
            reason: 'Retired'
        }],
        history: [
            { type: 'headmaster_appointed', year: 1900, entityId: 'head-old', entityName: 'Old Head', metadata: { title: 'Rector' }, timestamp: 1 },
            { type: 'headmaster_ended', year: 1920, entityId: 'head-old', reason: 'Died', timestamp: 2 },
            { type: 'headmaster_appointed', year: 1925, entityId: 'head-new', entityName: 'New Head', metadata: { title: 'Principal' }, timestamp: 3 }
        ]
    };
    const context = {
        window: {
            HISTORY_EVENT_TYPES: {
                HEADMASTER_APPOINTED: 'headmaster_appointed',
                HEADMASTER_ENDED: 'headmaster_ended'
            }
        },
        _getEducationState: () => ({ getInstitution: id => id === 'school' ? institution : null }),
        _freeze: value => value,
        Number,
        Array,
        Object
    };
    vm.runInNewContext(
        extractFunction(source, 'getHeadmasterHistory') +
        '\nthis.query = getHeadmasterHistory;',
        context
    );

    const history = context.query('school');

    assert.equal(history.length, 3);
    assert.equal(history[0].characterId, 'head-new');
    assert.equal(history[0].startYear, 1925);
    assert.equal(history[0].endYear, null);
    assert.equal(history[1].characterId, 'head-old');
    assert.equal(history[1].startYear, 1900);
    assert.equal(history[1].endYear, 1920);
    assert.equal(history[1].reason, 'Died');
    assert.equal(history[2].characterId, 'head-legacy');
    assert.equal(history[2].startYear, 1880);
    assert.equal(history[2].endYear, 1890);
});

test('headmaster history retains legacy projection when no appointment events exist', () => {
    const source = fs.readFileSync(
        path.join(__dirname, '..', 'js', 'education', 'education-queries.js'),
        'utf8'
    );
    const institution = {
        id: 'legacy-school',
        headmasterHistory: [{
            characterId: 'legacy-head',
            name: 'Legacy Head',
            title: 'Rector',
            startYear: 1880,
            endYear: 1900,
            reason: 'Retired'
        }],
        history: []
    };
    const context = {
        window: {
            HISTORY_EVENT_TYPES: {
                HEADMASTER_APPOINTED: 'headmaster_appointed',
                HEADMASTER_ENDED: 'headmaster_ended'
            }
        },
        _getEducationState: () => ({ getInstitution: () => institution }),
        _freeze: value => value,
        Number,
        Array,
        Object
    };
    vm.runInNewContext(
        extractFunction(source, 'getHeadmasterHistory') +
        '\nthis.query = getHeadmasterHistory;',
        context
    );

    const history = context.query('legacy-school');

    assert.equal(history.length, 1);
    assert.equal(history[0].characterId, 'legacy-head');
    assert.equal(history[0].endYear, 1900);
    assert.equal(history[0].reason, 'Retired');
});
