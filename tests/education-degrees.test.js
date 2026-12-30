'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');

function loadEducationDegrees() {
    let nextId = 0;
    const institution = {
        id: 'uni-1',
        name: 'University',
        students: [],
        degrees: []
    };
    const window = {
        generateId(prefix) { nextId += 1; return prefix + '-' + nextId; },
        EducationState: {
            getInstitution(id) {
                return id === institution.id ? JSON.parse(JSON.stringify(institution)) : null;
            },
            _updateInstitution(id, updates) {
                if (id !== institution.id) return null;
                Object.assign(institution, JSON.parse(JSON.stringify(updates)));
                return JSON.parse(JSON.stringify(institution));
            }
        },
        EducationCommands: { persist() { return true; } }
    };
    const moduleRef = { exports: {} };
    const source = fs.readFileSync(
        path.join(__dirname, '..', 'js/education/education-degrees.js'),
        'utf8'
    );
    vm.runInNewContext(source, { window, module: moduleRef, console, Date, Number, Math, JSON });
    return { api: moduleRef.exports, institution };
}

test('creates an institution-owned degree with a qualification, duration and empty year plans', () => {
    const { api, institution } = loadEducationDegrees();
    const result = api.createDegree(institution.id, {
        name: 'Medicine',
        qualificationLevel: 'bachelors',
        qualificationTitle: 'Bachelor of Medicine',
        durationYears: 5
    });
    assert.equal(result.success, true);
    assert.equal(result.degree.durationYears, 5);
    assert.equal(result.degree.qualificationTitle, 'Bachelor of Medicine');
    assert.equal(result.degree.years.length, 5);
    assert.equal(result.degree.years.map(year => year.year).join(','), '1,2,3,4,5');
});

test('imports a Hollow Manager degree export with year, semester, class type, ECTS, weekly hours and timetable sessions', () => {
    const { api, institution } = loadEducationDegrees();
    const created = api.createDegree(institution.id, {
        name: 'Bachelor of Science',
        durationYears: 3
    });
    const payload = {
        app: 'discipline-timetable',
        version: 1,
        exportScope: 'degree',
        degreeName: 'Bachelor of Biology',
        disciplines: [{
            id: 'biology-101',
            name: 'Biology',
            year: 1,
            semester: 'semester-1',
            classType: 'common',
            credits: 6,
            weeklyHours: 4,
            color: 'mint'
        }, {
            id: 'chemistry-101',
            name: 'Chemistry',
            year: 1,
            semester: 'semester-2',
            classType: 'optional',
            credits: 5,
            weeklyHours: 3,
            color: 'blue'
        }],
        slots: [{
            id: 'biology-monday',
            disciplineId: 'biology-101',
            day: 1,
            start: '09:00',
            duration: 2
        }]
    };
    const imported = api.importTimetable(institution.id, created.degree.id, payload);
    assert.equal(imported.success, true);
    assert.equal(imported.importedDisciplines, 2);
    assert.equal(imported.importedSessions, 1);
    const degree = api.getDegrees(institution.id)[0];
    const yearOne = degree.years[0];
    assert.equal(yearOne.disciplines[0].type, 'subject');
    assert.equal(yearOne.disciplines.find(item => item.id === 'biology-101').weeklyHours, 4);
    assert.equal(yearOne.disciplines.find(item => item.id === 'chemistry-101').classType, 'optional');
    assert.equal(yearOne.disciplines.find(item => item.id === 'chemistry-101').credits, 5);
    assert.equal(yearOne.slots[0].start, '09:00');
    assert.equal(yearOne.slots[0].duration, 2);
});

test('imports one selected plan from a Hollow Manager all-data export', () => {
    const { api, institution } = loadEducationDegrees();
    const created = api.createDegree(institution.id, { name: 'Imported programme', durationYears: 2 });
    const payload = {
        app: 'discipline-timetable',
        version: 1,
        exportScope: 'all-data',
        degrees: [{
            id: 'plan-a',
            name: 'Bachelor of Arts',
            plan: {
                version: 1,
                degreeName: 'Bachelor of Arts',
                disciplines: [{
                    id: 'history',
                    name: 'History',
                    year: 2,
                    semester: 'full-year',
                    classType: 'common',
                    credits: 12,
                    weeklyHours: 5
                }],
                slots: []
            }
        }, {
            id: 'plan-b',
            name: 'Master of Law',
            plan: { version: 1, degreeName: 'Master of Law', disciplines: [], slots: [] }
        }]
    };
    const result = api.importTimetable(institution.id, created.degree.id, payload, 'plan-a');
    assert.equal(result.success, true);
    assert.equal(api.getDegrees(institution.id)[0].durationYears, 2);
    assert.equal(api.getDegrees(institution.id)[0].years[1].disciplines[0].name, 'History');
});

test('rejects overlapping imported timetable sessions without partially writing the degree', () => {
    const { api, institution } = loadEducationDegrees();
    const created = api.createDegree(institution.id, { name: 'Engineering', durationYears: 1 });
    const payload = {
        app: 'discipline-timetable',
        version: 1,
        exportScope: 'degree',
        disciplines: [
            { id: 'a', name: 'Mechanics', year: 1, semester: 'semester-1', weeklyHours: 2 },
            { id: 'b', name: 'Statics', year: 1, semester: 'semester-1', weeklyHours: 2 }
        ],
        slots: [
            { id: 'a1', disciplineId: 'a', day: 1, start: '09:00', duration: 2 },
            { id: 'b1', disciplineId: 'b', day: 1, start: '10:00', duration: 1 }
        ]
    };
    const result = api.importTimetable(institution.id, created.degree.id, payload);
    assert.equal(result.success, false);
    assert.match(result.reason, /overlapping sessions/);
    assert.equal(api.getDegrees(institution.id)[0].years[0].disciplines.length, 0);
});

test('supports an explicit yearly-hours value without inventing it from weekly hours', () => {
    const { api, institution } = loadEducationDegrees();
    const created = api.createDegree(institution.id, { name: 'Architecture', durationYears: 1 });
    const result = api.addDiscipline(institution.id, created.degree.id, {
        id: 'design-studio',
        name: 'Design Studio',
        year: 1,
        semester: 'full-year',
        classType: 'common',
        credits: 9,
        weeklyHours: 6,
        yearlyHours: 180
    });
    assert.equal(result.success, true);
    const item = api.getDegrees(institution.id)[0].years[0].disciplines[0];
    assert.equal(item.weeklyHours, 6);
    assert.equal(item.yearlyHours, 180);
    assert.equal(item.credits, 9);
});

test('prevents shortening a degree while later years still contain curriculum or timetable data', () => {
    const { api, institution } = loadEducationDegrees();
    const created = api.createDegree(institution.id, { name: 'Law', durationYears: 3 });
    api.addDiscipline(institution.id, created.degree.id, {
        id: 'jurisprudence',
        name: 'Jurisprudence',
        year: 3,
        credits: 6,
        weeklyHours: 2
    });
    const result = api.updateDegree(institution.id, created.degree.id, { durationYears: 2 });
    assert.equal(result.success, false);
    assert.match(result.reason, /later-year curriculum/);
});

test('does not delete a degree that still has active enrolled students', () => {
    const { api, institution } = loadEducationDegrees();
    const created = api.createDegree(institution.id, { name: 'Physics', durationYears: 3 });
    institution.students.push({ studentId: 'student-1', degreeId: created.degree.id, graduated: false });
    const result = api.deleteDegree(institution.id, created.degree.id);
    assert.equal(result.success, false);
    assert.match(result.reason, /enrolled students/);
});


test('uses the timetable export scope year for classes without an assigned year', () => {
    const { api, institution } = loadEducationDegrees();
    const created = api.createDegree(institution.id, { name: 'Design', durationYears: 2 });
    const result = api.importTimetable(institution.id, created.degree.id, {
        app: 'discipline-timetable',
        version: 1,
        exportScope: 'timetable',
        scopeYear: 2,
        scopeSemester: 'semester-2',
        disciplines: [{
            id: 'studio',
            name: 'Studio Practice',
            year: null,
            semester: 'semester-2',
            classType: 'common',
            credits: 8,
            weeklyHours: 5
        }],
        slots: []
    });
    assert.equal(result.success, true);
    assert.equal(api.getDegrees(institution.id)[0].years[1].disciplines[0].name, 'Studio Practice');
});

test('allows overlapping sessions in different non-overlapping semesters but rejects invalid grid times', () => {
    const { api, institution } = loadEducationDegrees();
    const created = api.createDegree(institution.id, { name: 'History', durationYears: 1 });
    api.addDiscipline(institution.id, created.degree.id, {
        id: 'ancient', name: 'Ancient History', year: 1, semester: 'semester-1',
        credits: 6, weeklyHours: 2
    });
    api.addDiscipline(institution.id, created.degree.id, {
        id: 'modern', name: 'Modern History', year: 1, semester: 'semester-2',
        credits: 6, weeklyHours: 2
    });
    const first = api.addSession(institution.id, created.degree.id, 1, {
        disciplineId: 'ancient', day: 1, start: '09:00', duration: 1
    });
    const second = api.addSession(institution.id, created.degree.id, 1, {
        disciplineId: 'modern', day: 1, start: '09:00', duration: 1
    });
    assert.equal(first.success, true);
    assert.equal(second.success, true);
    const invalid = api.addSession(institution.id, created.degree.id, 1, {
        disciplineId: 'modern', day: 1, start: '09:15', duration: 1
    });
    assert.equal(invalid.success, false);
});

test('normalises staged mandatory awards and preserves a final award for legacy single-award degrees', () => {
    const { api, institution } = loadEducationDegrees();
    const staged = api.createDegree(institution.id, {
        name: 'Integrated Science', durationYears: 5,
        qualificationLevel: 'masters', qualificationTitle: 'Master of Integrated Science',
        awards: [
            { year: 3, qualificationLevel: 'bachelors', qualificationTitle: 'Bachelor of Science' },
            { year: 5, qualificationLevel: 'masters', qualificationTitle: 'Master of Integrated Science' }
        ]
    });
    assert.equal(staged.success, true);
    assert.deepEqual(staged.degree.awards.map(a => [a.year, a.qualificationLevel, a.qualificationTitle]), [
        [3, 'bachelors', 'Bachelor of Science'], [5, 'masters', 'Master of Integrated Science']
    ]);
    const legacy = api.createDegree(institution.id, {
        name: 'Legacy Single Award', durationYears: 2,
        qualificationLevel: 'diploma', qualificationTitle: 'Diploma in Arts'
    });
    assert.equal(legacy.success, true);
    assert.deepEqual(legacy.degree.awards, [{ year: 2, qualificationLevel: 'diploma', qualificationTitle: 'Diploma in Arts' }]);
});

test('rejects duplicate qualification award years', () => {
    const { api, institution } = loadEducationDegrees();
    const duplicate = api.createDegree(institution.id, {
        name: 'Duplicate Award', durationYears: 4,
        awards: [
            { year: 2, qualificationLevel: 'certificate', qualificationTitle: 'Certificate' },
            { year: 2, qualificationLevel: 'diploma', qualificationTitle: 'Diploma' }
        ]
    });
    assert.equal(duplicate.success, false);
    assert.match(duplicate.reason, /one qualification award/i);
});
