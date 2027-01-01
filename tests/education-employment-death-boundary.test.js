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

const source = fs.readFileSync(
    path.join(__dirname, '..', 'js', 'education', 'education-commands.js'),
    'utf8'
);

test('education death cleanup leaves post-resurrection appointments untouched', () => {
    const institutions = [
        {
            id: 'future-appointments',
            headmaster: { characterId: 'c1', startYear: 1925 },
            teachers: [{ teacherId: 'c1', hiredYear: 1926 }]
        },
        {
            id: 'death-year-appointments',
            headmaster: { characterId: 'c1', startYear: 1910 },
            teachers: [{ teacherId: 'c1', hiredYear: 1912 }]
        },
        {
            id: 'unknown-appointments',
            headmaster: { characterId: 'c1' },
            teachers: [{ teacherId: 'c1' }]
        }
    ];
    const calls = [];
    const context = {
        window: {
            isValidYear: year => Number.isInteger(year) && year >= -10000 && year <= 9999,
            masterData: { data: { educationalInstitutions: institutions } }
        },
        _getCurrentYear: () => 1930,
        _isValidWorldYear: year => Number.isInteger(year) && year >= -10000 && year <= 9999,
        _history: () => ({ backdateDeathEventsForCharacter: () => ({ success: true, corrected: [] }) }),
        endHeadmasterTerm: (id, year, reason) => {
            calls.push(['headmaster', id, year, reason]);
            return { success: true };
        },
        fireTeacher: (id, characterId, reason, year) => {
            calls.push(['teacher', id, characterId, year, reason]);
            return { success: true };
        },
        _fail: reason => ({ success: false, reason }),
        Object,
        Array,
        Number
    };
    vm.runInNewContext(
        extractFunction(source, 'handleCharacterDeath') + '\nthis.handle = handleCharacterDeath;',
        context
    );

    const result = context.handle('c1', 1920);

    assert.equal(result.success, true);
    assert.deepEqual(calls, [
        ['headmaster', 'death-year-appointments', 1920, 'Died'],
        ['teacher', 'death-year-appointments', 'c1', 1920, 'Died']
    ]);
});

test('teacher departure records the supplied historical death year', () => {
    const institution = {
        id: 'school-1',
        teachers: [{ teacherId: 'c1', hiredYear: 1910 }]
    };
    const departureEvents = [];
    const context = {
        _state: () => ({
            _getInstitutionCanonical: () => institution,
            _updateInstitution: (id, patch) => {
                Object.assign(institution, patch);
                return institution;
            }
        }),
        _history: () => ({
            recordTeacherDeparted: (id, characterId, year, reason) => {
                departureEvents.push({ id, characterId, year, reason });
                return { id: 'event-1' };
            }
        }),
        _getCurrentYear: () => 1930,
        _isValidWorldYear: year => Number.isInteger(year) && year >= -10000 && year <= 9999,
        _fail: reason => ({ success: false, reason }),
        _ok: data => Object.assign({ success: true }, data),
        Object,
        Array,
        Number
    };
    vm.runInNewContext(
        extractFunction(source, 'fireTeacher') + '\nthis.fire = fireTeacher;',
        context
    );

    const result = context.fire('school-1', 'c1', 'Died or was removed', 1920);

    assert.equal(result.success, true);
    assert.deepEqual(departureEvents, [{
        id: 'school-1',
        characterId: 'c1',
        year: 1920,
        reason: 'Died or was removed'
    }]);
    assert.deepEqual(institution.teachers, []);
});


test('education death cleanup accepts BCE world years', () => {
    const institutions = [{
        id: 'bce-school',
        headmaster: { characterId: 'c1', startYear: -120 },
        teachers: [{ teacherId: 'c1', hiredYear: -110 }]
    }];
    const calls = [];
    const context = {
        window: {
            isValidYear: year => Number.isInteger(year) && year >= -10000 && year <= 9999,
            masterData: { data: { educationalInstitutions: institutions } }
        },
        _getCurrentYear: () => 1930,
        _isValidWorldYear: year => Number.isInteger(year) && year >= -10000 && year <= 9999,
        _history: () => ({ backdateDeathEventsForCharacter: () => ({ success: true, corrected: [] }) }),
        endHeadmasterTerm: (id, year, reason) => {
            calls.push(['headmaster', id, year, reason]);
            return { success: true };
        },
        fireTeacher: (id, characterId, reason, year) => {
            calls.push(['teacher', id, characterId, year, reason]);
            return { success: true };
        },
        _fail: reason => ({ success: false, reason }),
        Object,
        Array,
        Number
    };
    vm.runInNewContext(
        extractFunction(source, 'handleCharacterDeath') + '\nthis.handle = handleCharacterDeath;',
        context
    );

    const result = context.handle('c1', -100);

    assert.equal(result.success, true);
    assert.deepEqual(calls, [
        ['headmaster', 'bce-school', -100, 'Died'],
        ['teacher', 'bce-school', 'c1', -100, 'Died']
    ]);
});
