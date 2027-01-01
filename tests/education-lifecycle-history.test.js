'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');

const root = path.join(__dirname, '..');

function loadQueries(character, institution) {
    const window = {
        EducationRules: {},
        EducationState: {
            getInstitution: id => institution && id === institution.id ? institution : null
        },
        getCharacters: () => [character],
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
    assert.match(source, /enrolledYear: enrollmentYear/);
    const educationCommands = fs.readFileSync(
        path.join(root, 'js/education/education-commands.js'), 'utf8'
    );
    assert.match(educationCommands, /var year = startYear !== undefined && startYear !== null/);
    assert.match(educationCommands, /Enrollment year must be a valid world year/);
    assert.match(source, /status:\s*'withdrawn'/);
    assert.match(source, /status:\s*'graduated'/);
    assert.match(source, /Withdrawal year must be a valid world year/i);
    assert.match(source, /Graduation year must be a valid world year/i);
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

test('explicit-year student institution projection supports BCE and year zero', () => {
    const character = {
        id: 'student-bce',
        education: {
            ancient: {
                institutionName: 'Ancient School',
                enrolledYear: -10,
                statusHistory: [
                    { year: null, status: 'enrolled' },
                    { year: -10001, status: 'enrolled' },
                    { year: -10, status: 'enrolled' },
                    { year: 0, status: 'withdrawn', reason: 'Moved' }
                ]
            }
        }
    };
    const queries = loadQueries(character);

    assert.equal(queries.getStudentInstitutionsAtYear('student-bce', -10000).length, 0);
    assert.equal(queries.getStudentInstitutionsAtYear('student-bce', -11).length, 0);
    assert.equal(queries.getStudentInstitutionsAtYear('student-bce', -5)[0].status, 'enrolled');
    assert.equal(queries.getStudentInstitutionsAtYear('student-bce', 0)[0].status, 'withdrawn');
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
    assert.deepEqual(Array.from(queries.getStudentInstitutionsAtYear('student-3', 10000)), []);
    assert.deepEqual(Array.from(queries.getStudentInstitutionsAtYear('missing', 1400)), []);
});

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
        if (ch === "'" || ch === '"') { quote = ch; continue; }
        if (ch === '{') depth++;
        if (ch === '}' && --depth === 0) return source.slice(start, i + 1);
    }
    throw new Error('Unclosed function: ' + name);
}

test('EducationCommands accepts canonical BCE and year-zero calendar years', () => {
    const source = fs.readFileSync(
        path.join(root, 'js/education/education-commands.js'), 'utf8'
    );
    const helperSource = extractFunction(source, '_isValidWorldYear')
        .replace('function _isValidWorldYear', 'function');
    const validate = vm.runInNewContext('(' + helperSource + ')', {
        window: {
            isValidYear: year => Number.isInteger(year) && year >= -10000 && year <= 9999
        },
        Number
    });

    assert.equal(validate(-10000), true);
    assert.equal(validate(-1), true);
    assert.equal(validate(0), true);
    assert.equal(validate(9999), true);
    assert.equal(validate(-10001), false);
    assert.equal(validate(10000), false);
    assert.match(source, /_isValidWorldYear\(year\)/);
    assert.match(source, /_isValidWorldYear\(effectiveYear\)/);
    assert.match(source, /_isValidWorldYear\(foundedYear\)/);
    assert.match(source, /_isValidWorldYear\(departureYear\)/);
    assert.match(source, /_isValidWorldYear\\(withdrawalYear\\)/);
    assert.match(source, /_isValidWorldYear\\(enrollmentYear\\)/);
    assert.match(source, /_isValidWorldYear\\(graduationYear\\)/);
    assert.match(source, /_isValidWorldYear\\(deathYear\\)/);
});

test('character education enrollment records accept year zero and BCE years', () => {
    const source = fs.readFileSync(
        path.join(root, 'js/character/character-commands.js'), 'utf8'
    );
    const character = { id: 'student-bce', isDeleted: false, education: {} };
    const context = {
        window: {
            isValidYear: year => Number.isInteger(year) && year >= -10000 && year <= 9999,
            getCurrentYear: () => 0
        },
        _hasId: value => typeof value === 'string' && value.length > 0,
        _isPlainObject: value => !!value && typeof value === 'object' && !Array.isArray(value),
        _isMissing: value => value === undefined || value === null,
        _isValidYearOrMissing: value => value === undefined || value === null ||
            (Number.isInteger(value) && value >= -10000 && value <= 9999),
        _normaliseEducationEntry: (current, patch) => Object.assign({}, current || {}, patch),
        _writeEducationEntry: (characterId, institutionId, entry) => {
            character.education[institutionId] = entry;
            return { success: true };
        },
        CS: { getLiveCharacterForMutation: id => id === character.id ? character : null },
        _fail: reason => ({ success: false, reason }),
        _ok: data => Object.assign({ success: true }, data),
        Object,
        Array,
        Number
    };
    vm.runInNewContext(
        extractFunction(source, 'recordEducationEnrollment') +
        '\nthis.enroll = recordEducationEnrollment;',
        context
    );

    const result = context.enroll('student-bce', 'ancient-school', {
        enrolledYear: -5,
        institutionName: 'Ancient School'
    });

    assert.equal(result.success, true);
    assert.equal(character.education['ancient-school'].enrolledYear, -5);
    assert.equal(character.education['ancient-school'].statusHistory[0].year, -5);
});

test('character education, trait and literacy histories accept BCE world years', () => {
    const source = fs.readFileSync(
        path.join(root, 'js/character/character-commands.js'), 'utf8'
    );
    const context = {
        window: {
            isValidYear: year => Number.isInteger(year) && year >= -10000 && year <= 9999
        },
        _isMissing: value => value === undefined || value === null,
        _hasId: value => typeof value === 'string' && value.length > 0,
        _professionCurrentYear: () => 0,
        CS: {
            getLiveCharacterForMutation: () => ({
                id: 'bce-character',
                isDeleted: false,
                traits: ['current'],
                traitHistory: [{ year: -10, traits: ['ancient-trait'], sequence: 1 }],
                literacyHistory: [{ year: -10, value: true, sequence: 1 }]
            })
        },
        _normaliseTraitHistory: history => history,
        _normaliseLiteracyHistory: history => history,
        Number,
        Array,
        Math,
        isFinite
    };
    vm.runInNewContext(
        extractFunction(source, '_isValidYearOrMissing') +
        extractFunction(source, 'getTraitsAtYear') +
        extractFunction(source, 'getLiteracyAtYear') +
        '\nthis.validYear = _isValidYearOrMissing; this.traitsAtYear = getTraitsAtYear; this.literacyAtYear = getLiteracyAtYear;',
        context
    );

    assert.equal(context.validYear(-10), true);
    assert.equal(context.validYear(0), true);
    assert.equal(context.validYear(10000), false);
    assert.deepEqual(
        JSON.parse(JSON.stringify(context.traitsAtYear('bce-character', -5).traits)),
        ['ancient-trait']
    );
    assert.equal(context.literacyAtYear('bce-character', -5).isLiterate, true);
});

test('annual student life-state resolution refuses historical/current conflicts', () => {
    const annualSource = fs.readFileSync(
        path.join(root, 'js/education/education-annual.js'), 'utf8'
    );
    const current = { id: 'student', isDeceased: true, deathYear: 1439 };
    const window = {
        CharacterQueries: {
            getCharacterAtYear: (id, year) => ({
                id, isDeceased: year >= 1439, deathYear: 1439
            })
        }
    };
    const context = {
        window,
        _getCharacterById: () => current,
        _getCurrentYear: () => 1440
    };
    vm.runInNewContext(
        extractFunction(annualSource, '_getStudentLifeAtYear') +
        '\nthis.resolveLife = _getStudentLifeAtYear;',
        context
    );

    assert.deepEqual(
        JSON.parse(JSON.stringify(context.resolveLife('student', 1440))),
        { success: true, isDeceased: true, deathYear: 1439 }
    );
    assert.equal(
        context.resolveLife('student', 1438).reason,
        'historical_progression_not_supported'
    );
});

test('annual student life-state resolution does not treat an absent historical projection as a missing character', () => {
    const annualSource = fs.readFileSync(
        path.join(root, 'js/education/education-annual.js'), 'utf8'
    );
    const context = {
        window: { CharacterQueries: { getCharacterAtYear: () => null } },
        _getCharacterById: () => ({ id: 'student', isDeceased: false }),
        _getCurrentYear: () => 1440
    };
    vm.runInNewContext(
        extractFunction(annualSource, '_getStudentLifeAtYear') +
        '\nthis.resolveLife = _getStudentLifeAtYear;',
        context
    );
    assert.equal(
        context.resolveLife('student', 1430).reason,
        'historical_student_unavailable'
    );
});


test('institution state preserves withdrawn-student finance archives through migration', () => {
    const stateSource = fs.readFileSync(path.join(root, 'js/education/education-state.js'), 'utf8');
    assert.match(stateSource, /'withdrawals'/);
    assert.match(stateSource, /if \(!Array\.isArray\(inst\.withdrawals\)\) inst\.withdrawals = \[\]/);
});

test('withdrawal archives the complete student record and restores the archive on rollback', () => {
    const commandSource = fs.readFileSync(path.join(root, 'js/education/education-commands.js'), 'utf8');
    const withdrawal = extractFunction(commandSource, 'withdrawStudent');
    assert.match(withdrawal, /var previousWithdrawals = Array\.isArray\(inst\.withdrawals\)/);
    assert.match(withdrawal, /var withdrawnStudent = Object\.assign\(\{\}, students\[idx\]/);
    assert.match(withdrawal, /withdrawalEpisodeId: _generateId\('edu-withdrawal'\)/);
    assert.match(withdrawal, /withdrawalYear: withdrawalYear/);
    assert.match(withdrawal, /withdrawals: withdrawals/);
    assert.equal((withdrawal.match(/withdrawals: previousWithdrawals/g) || []).length, 2);
});

test('annual tuition can locate archived withdrawn students for year-keyed reversal', () => {
    const commandSource = fs.readFileSync(path.join(root, 'js/education/education-commands.js'), 'utf8');
    const tuition = extractFunction(commandSource, 'chargeAnnualTuition');
    assert.match(tuition, /studentRosterKey = 'withdrawals'/);
    assert.match(tuition, /Array\.isArray\(inst\.withdrawals\)/);
    assert.match(tuition, /student\.withdrawn === true/);
    const annualSource = fs.readFileSync(path.join(root, 'js/education/education-annual.js'), 'utf8');
    assert.match(annualSource, /archivedWithdrawals/);
    assert.match(annualSource, /paidTuitionHistory/);
    assert.match(annualSource, /attemptedInstitutionTuitionYears/);
    assert.match(annualSource, /scope: 'tuition_reversal'/);
});


test('tuition reversal writes the archived withdrawal roster rather than recreating an active student', () => {
    const commandSource = fs.readFileSync(path.join(root, 'js/education/education-commands.js'), 'utf8');
    const reversal = extractFunction(commandSource, '_reverseAnnualTuitionPayment');
    assert.match(reversal, /var updatedWithdrawals = Array\.isArray\(institution\.withdrawals\)/);
    assert.match(reversal, /studentRosterKey === 'withdrawals'/);
    assert.match(reversal, /withdrawals: updatedWithdrawals/);
});


test('withdrawal query exposes the archived tuition ledger without losing lifecycle status', () => {
    const character = {
        id: 'student-finance',
        name: 'Student Finance',
        birthYear: 1380,
        isDeceased: false,
        education: {
            school: { withdrawn: true, withdrawnYear: 1405, enrolledYear: 1401 }
        }
    };
    const institution = {
        id: 'school',
        withdrawals: [
            {
                studentId: 'student-finance',
                withdrawalEpisodeId: 'episode-1',
                enrollmentYear: 1401,
                withdrawalYear: 1403,
                withdrawnReason: 'First departure',
                tuitionPayments: [
                    { year: 1402, amount: 25, status: 'paid', sourceKey: 'annual-tuition:school:student-finance:1402' }
                ]
            },
            {
                studentId: 'student-finance',
                withdrawalEpisodeId: 'episode-2',
                enrollmentYear: 1404,
                withdrawalYear: 1405,
                withdrawnReason: 'Second departure',
                tuitionPayments: [
                    { year: 1404, amount: 30, status: 'reversed', sourceKey: 'annual-tuition:school:student-finance:1404' }
                ]
            },
            {
                studentId: 'student-finance',
                withdrawalEpisodeId: 'episode-3',
                enrollmentYear: 1403,
                withdrawalYear: 1403,
                withdrawnReason: 'Same-year departure',
                tuitionPayments: []
            },
            {
                studentId: 'student-finance',
                withdrawalEpisodeId: 'episode-4',
                enrollmentYear: null,
                withdrawalYear: null,
                withdrawnReason: 'Undated legacy departure',
                tuitionPayments: []
            }
        ]
    };
    const queries = loadQueries(character, institution);
    const withdrawals = queries.getInstitutionWithdrawals('school');
    assert.equal(withdrawals.length, 4);
    assert.equal(withdrawals[0].institutionId, 'school');
    assert.equal(withdrawals[0].withdrawalEpisodeId, 'episode-1');
    assert.equal(withdrawals[0].institutionName, null);
    assert.equal(withdrawals[0].withdrawnYear, 1403);
    assert.equal(withdrawals[0].tuitionPayments[0].amount, 25);
    assert.equal(withdrawals[1].withdrawnYear, 1405);
    assert.equal(withdrawals[1].tuitionPayments[0].amount, 30);
    assert.equal(withdrawals[2].withdrawnYear, 1403);
    assert.equal(withdrawals[3].withdrawnYear, null);
    assert.equal(withdrawals[3].enrollmentYear, null);
});


test('backdated withdrawal reconciles every later paid tuition year against its archived record', () => {
    const commandSource = fs.readFileSync(path.join(root, 'js/education/education-commands.js'), 'utf8');
    const withdrawal = extractFunction(commandSource, 'withdrawStudent');
    assert.match(withdrawal, /archivedPayments/);
    assert.match(withdrawal, /archivedPayment\.status !== 'paid'/);
    assert.match(withdrawal, /paymentYear <= withdrawalYear/);
    assert.match(withdrawal, /chargeAnnualTuition\(institutionId, studentId, paymentYear/);
    assert.match(withdrawal, /withdrawalEpisodeId: withdrawnStudent\.withdrawalEpisodeId/);
    assert.match(withdrawal, /Tuition for ' \+ paymentYear/);
});


test('tuition policy history is initialized at founding and records dated policy changes', () => {
    const commandSource = fs.readFileSync(path.join(root, 'js/education/education-commands.js'), 'utf8');
    const stateSource = fs.readFileSync(path.join(root, 'js/education/education-state.js'), 'utf8');
    assert.match(commandSource, /tuitionPolicyHistory:\s*\[\{/);
    assert.match(commandSource, /Initial tuition policy requires finite reputation/);
    assert.match(commandSource, /function _recordTuitionPolicyHistory/);
    assert.match(commandSource, /function _getTuitionPolicyAtYear/);
    assert.match(commandSource, /tuitionPolicyHistory = _recordTuitionPolicyHistory/);
    assert.match(commandSource, /Historical tuition policy is unavailable/);
    assert.match(commandSource, /selected\.ownershipType\) === -1/);
    assert.match(commandSource, /typeof selected\.waiveTuition !== 'boolean'/);
    assert.match(stateSource, /'tuitionPolicyHistory'/);
    assert.match(stateSource, /if \(!Array\.isArray\(inst\.tuitionPolicyHistory\)\) inst\.tuitionPolicyHistory = \[\]/);
});

test('tuition correction paths date waiver, ownership and manual rate changes', () => {
    const commandSource = fs.readFileSync(path.join(root, 'js/education/education-commands.js'), 'utf8');
    const waiver = extractFunction(commandSource, 'updateTuitionWaiver');
    const ownership = extractFunction(commandSource, 'setSchoolOwnership');
    const manualTuition = extractFunction(commandSource, 'updateTuition');
    assert.match(waiver, /_recordTuitionPolicyHistory/);
    assert.match(ownership, /_recordTuitionPolicyHistory/);
    assert.match(manualTuition, /_recordTuitionPolicyHistory/);
});


test('historical tuition policy resolver selects the last complete policy at or before the year', () => {
    const commandSource = fs.readFileSync(path.join(root, 'js/education/education-commands.js'), 'utf8');
    const resolverSource = extractFunction(commandSource, '_getTuitionPolicyAtYear')
        .replace('function _getTuitionPolicyAtYear', 'function');
    const resolver = vm.runInNewContext('(' + resolverSource + ')', {
        _isValidWorldYear: year => Number.isInteger(year) && year >= -10000 && year <= 9999,
        Number,
        Array
    });
    const institution = {
        tuitionPolicyHistory: [
            { year: -10, ownershipType: 'public', waiveTuition: true, customTuition: null, type: 'town_school', reputation: 50, tuitionPerYear: 0 },
            { year: 0, ownershipType: 'private', waiveTuition: false, customTuition: null, type: 'town_school', reputation: 50, tuitionPerYear: 10 },
            { year: 1400, ownershipType: 'private', waiveTuition: false, customTuition: null, type: 'town_school', reputation: 50, tuitionPerYear: 10 },
            { year: 1405, ownershipType: 'public', waiveTuition: false, customTuition: null, type: 'town_school', reputation: 50, tuitionPerYear: 10 },
            { year: 1410, ownershipType: 'private', waiveTuition: true, customTuition: null, type: 'town_school', reputation: 50, tuitionPerYear: 10 }
        ]
    };
    assert.equal(resolver(institution, -5).ownershipType, 'public');
    assert.equal(resolver(institution, 0).ownershipType, 'private');
    assert.equal(resolver(institution, -11), null);
    assert.equal(resolver(institution, null), null);
    assert.equal(resolver(institution, 1404).ownershipType, 'private');
    assert.equal(resolver(institution, 1407).ownershipType, 'public');
    assert.equal(resolver(institution, 1410).waiveTuition, true);
    assert.equal(resolver(institution, 1399).year, 0);
    institution.tuitionPolicyHistory[4].waiveTuition = 'yes';
    assert.equal(resolver(institution, 1410), null, 'malformed policy must fail closed');
});


test('historical tuition requires explicit historical household and wealth projections', () => {
    const commandSource = fs.readFileSync(path.join(root, 'js/education/education-commands.js'), 'utf8');
    const tuition = extractFunction(commandSource, 'chargeAnnualTuition');
    assert.match(tuition, /var historicalTuitionYear = y < Number\(_getCurrentYear\(\)\)/);
    assert.match(tuition, /options\.requireHousehold === true \|\| historicalTuitionYear/);
    assert.match(tuition, /A historical household projection must be supplied/);
    assert.match(tuition, /options\.requireKnownWealth === true \|\| historicalTuitionYear/);
});


test('historical tuition waiver or zero-rate correction reverses an existing paid outcome', () => {
    const commandSource = fs.readFileSync(path.join(root, 'js/education/education-commands.js'), 'utf8');
    const tuition = extractFunction(commandSource, 'chargeAnnualTuition');
    assert.match(tuition, /var tuitionWaivedInSelectedYear/);
    assert.match(tuition, /Tuition was waived in the selected year/);
    assert.match(tuition, /_reverseAnnualTuitionPayment\([\s\S]*?zeroTuitionReason/);
    assert.match(tuition, /if \(tuition\.tuition === 0\)/);
});


test('tuition policy writes replace duplicate entries for the same effective year', () => {
    const commandSource = fs.readFileSync(path.join(root, 'js/education/education-commands.js'), 'utf8');
    const writerSource = extractFunction(commandSource, '_recordTuitionPolicyHistory')
        .replace('function _recordTuitionPolicyHistory', 'function');
    const writer = vm.runInNewContext('(' + writerSource + ')', {
        _isValidWorldYear: year => Number.isInteger(year) && year >= -10000 && year <= 9999,
        Number,
        Array
    });
    const institution = {
        ownershipType: 'private',
        waiveTuition: false,
        customTuition: null,
        type: 'town_school',
        reputation: 50,
        tuitionPerYear: 10,
        tuitionPolicyHistory: [
            { year: 1400, ownershipType: 'private', waiveTuition: false },
            { year: 1405, ownershipType: 'private', waiveTuition: false },
            { year: 1405, ownershipType: 'private', waiveTuition: false }
        ]
    };
    const bceHistory = writer(institution, { waiveTuition: true }, 0);
    assert.equal(bceHistory.filter(entry => entry.year === 0).length, 1);
    const history = writer(institution, { waiveTuition: true }, 1405);
    assert.equal(history.filter(entry => entry.year === 1405).length, 1);
    assert.equal(history.find(entry => entry.year === 1405).waiveTuition, true);
    assert.equal(history.find(entry => entry.year === 1400).waiveTuition, false);
});


test('tuition reconciliation selects the withdrawal episode that owns the selected-year payment', () => {
    const commandSource = fs.readFileSync(path.join(root, 'js/education/education-commands.js'), 'utf8');
    const tuition = extractFunction(commandSource, 'chargeAnnualTuition');
    assert.match(tuition, /archivedMatches/);
    assert.match(tuition, /options\.withdrawalEpisodeId/);
    assert.match(tuition, /ownsYearPayment/);
    assert.match(tuition, /Multiple withdrawn-student tuition records exist/);
    assert.match(tuition, /studentRosterKey = 'withdrawals'/);
});


test('withdrawal and tuition-policy histories cannot be overwritten through generic institution edits', () => {
    const commandSource = fs.readFileSync(path.join(root, 'js/education/education-commands.js'), 'utf8');
    const updateInstitution = extractFunction(commandSource, 'updateInstitution');
    assert.match(updateInstitution, /'withdrawals'/);
    assert.match(updateInstitution, /'tuitionPolicyHistory'/);
});


test('historical student progression remains queryable after graduation without current-state fallback', () => {
    const institution = {
        id: 'school-progression',
        graduates: [{
            studentId: 'student-progression',
            graduationYear: 1410,
            progressionHistory: [
                {
                    year: 1405,
                    status: 'completed',
                    skillGains: [{ subjectId: 'reading', gain: 4, newLevel: 24 }],
                    degreeId: 'degree-1',
                    degreeYear: 1,
                    creditsEarned: 20,
                    completedDisciplineIds: ['1:reading'],
                    qualificationAwardsEarned: [],
                    readyForGraduation: false
                },
                {
                    year: 1408,
                    status: 'completed',
                    skillGains: [{ subjectId: 'reading', gain: 5, newLevel: 29 }],
                    degreeId: 'degree-1',
                    degreeYear: 2,
                    creditsEarned: 30,
                    completedDisciplineIds: ['2:reading'],
                    qualificationAwardsEarned: [{ qualificationTitle: 'Certificate' }],
                    readyForGraduation: true
                }
            ]
        }],
        students: [{
            studentId: 'student-progression',
            progressionHistory: [{
                year: 1412,
                status: 'completed',
                skillGains: [{ subjectId: 'reading', gain: 3, newLevel: 32 }],
                completedDisciplineIds: [],
                qualificationAwardsEarned: [],
                readyForGraduation: false
            }]
        }],
        withdrawals: [{
            studentId: 'student-withdrawn',
            withdrawalYear: 1407,
            progressionHistory: [{
                year: 1406,
                status: 'completed',
                skillGains: [{ subjectId: 'writing', gain: 2, newLevel: 12 }],
                completedDisciplineIds: [],
                qualificationAwardsEarned: [],
                readyForGraduation: false
            }]
        }]
    };
    const queries = loadQueries({ id: 'student-progression', subjectProgress: {
        reading: { level: 99 }
    } }, institution);

    assert.equal(queries.getStudentProgressionAtYear('school-progression', 'student-progression', 1404), null);
    const at1406 = queries.getStudentProgressionAtYear('school-progression', 'student-progression', 1406);
    assert.equal(at1406.year, 1405);
    assert.equal(at1406.skillGains[0].newLevel, 24);
    assert.equal(at1406.readyForGraduation, false);

    const at1410 = queries.getStudentProgressionAtYear('school-progression', 'student-progression', 1410);
    assert.equal(at1410.year, 1408);
    assert.equal(at1410.creditsEarned, 30);
    assert.equal(at1410.readyForGraduation, true);
    assert.equal(at1410.qualificationAwardsEarned[0].qualificationTitle, 'Certificate');
    assert.equal(Object.isFrozen(at1410), true);
    assert.equal(Object.isFrozen(at1410.skillGains), true);
    assert.equal(queries.getStudentProgressionAtYear('school-progression', 'student-progression', 10000), null);
    const withdrawn = queries.getStudentProgressionAtYear('school-progression', 'student-withdrawn', 1407);
    assert.equal(withdrawn.year, 1406);
    assert.equal(withdrawn.skillGains[0].subjectId, 'writing');
    const reenrolled = queries.getStudentProgressionAtYear('school-progression', 'student-progression', 1413);
    assert.equal(reenrolled.year, 1412);
    assert.equal(reenrolled.skillGains[0].newLevel, 32);
});


test('Education lifecycle modals accept BCE and year-zero calendar dates but keep degree years ordinal', () => {
    const source = fs.readFileSync(
        path.join(root, 'js/education/modals-education.js'), 'utf8'
    );
    assert.match(source, /function _isValidWorldYear\(year\)/);
    assert.match(source, /_isValidWorldYear\(enrollYear\)/);
    assert.match(source, /_isValidWorldYear\(startYear\)/);
    assert.match(source, /_isValidWorldYear\(gradYear\)/);
    assert.match(source, /_isValidWorldYear\(withdrawalYear\)/);
    assert.match(source, /_isValidWorldYear\(enrolledYear\)/);
    assert.match(source, /_isValidWorldYear\(graduationYear\)/);
    assert.match(source, /id="enrollYear"[\s\S]*?min="-10000"/);
    assert.match(source, /id="headmasterStartYear"[\s\S]*?min="-10000"/);
    assert.match(source, /id="graduateYear"[\s\S]*?min="-10000"/);
    assert.match(source, /id="educationWithdrawalYear"[\s\S]*?min="-10000"/);
    assert.match(source, /id="enrollDegreeYear"[\s\S]*?min="1"/);
    assert.match(source, /id="editStudentDegreeYear" min="1"/);
});
