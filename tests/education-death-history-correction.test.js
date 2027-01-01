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

test('Education death correction backdates only explicit death-ended appointment events', () => {
    const source = fs.readFileSync(
        path.join(__dirname, '..', 'js', 'education', 'education-history.js'),
        'utf8'
    );
    const institution = {
        id: 'school',
        history: [
            { id: 'head-start', type: 'headmaster_appointed', year: 1900, entityId: 'c1', timestamp: 1 },
            { id: 'head-death', type: 'headmaster_ended', year: 1930, entityId: 'c1', reason: 'Died', timestamp: 2 },
            { id: 'teacher-start', type: 'teacher_hired', year: 1910, entityId: 'c1', timestamp: 3 },
            { id: 'teacher-death', type: 'teacher_departed', year: 1930, entityId: 'c1', reason: 'Died', timestamp: 4 },
            { id: 'manual-end', type: 'headmaster_ended', year: 1930, entityId: 'c1', reason: 'Replaced', timestamp: 5 },
            { id: 'later-start', type: 'headmaster_appointed', year: 1925, entityId: 'c1', timestamp: 6 },
            { id: 'later-death', type: 'headmaster_ended', year: 1930, entityId: 'c1', reason: 'Died', timestamp: 7 }
        ]
    };
    const context = {
        window: { isValidYear: year => Number.isInteger(year) && year >= -10000 && year <= 9999 },
        HISTORY: {
            TEACHER_HIRED: 'teacher_hired',
            TEACHER_DEPARTED: 'teacher_departed',
            HEADMASTER_APPOINTED: 'headmaster_appointed',
            HEADMASTER_ENDED: 'headmaster_ended'
        },
        _getAllInstitutions: () => [{ id: institution.id }],
        _getInstitutionCanonical: id => id === institution.id ? institution : null,
        Date,
        Number,
        Array,
        Object
    };
    vm.runInNewContext(
        extractFunction(source, 'backdateDeathEventsForCharacter') +
        '\nthis.run = backdateDeathEventsForCharacter;',
        context
    );

    const result = context.run('c1', 1920);

    assert.equal(result.success, true);
    assert.equal(institution.history[1].year, 1920);
    assert.equal(institution.history[3].year, 1920);
    assert.equal(institution.history[4].year, 1930);
    assert.equal(institution.history[6].year, 1930);
    assert.equal(result.corrected.length, 2);
    assert.equal(result.corrected[0].previousYear, 1930);
});

test('Education death correction rejects invalid years without mutating appointment history', () => {
    const source = fs.readFileSync(
        path.join(__dirname, '..', 'js', 'education', 'education-history.js'),
        'utf8'
    );
    const institution = {
        id: 'school',
        history: [{ id: 'death-end', type: 'headmaster_ended', year: 1930, entityId: 'c1', reason: 'Died' }]
    };
    const context = {
        window: { isValidYear: year => Number.isInteger(year) && year >= -10000 && year <= 9999 },
        HISTORY: {
            TEACHER_HIRED: 'teacher_hired',
            TEACHER_DEPARTED: 'teacher_departed',
            HEADMASTER_APPOINTED: 'headmaster_appointed',
            HEADMASTER_ENDED: 'headmaster_ended'
        },
        _getAllInstitutions: () => [{ id: institution.id }],
        _getInstitutionCanonical: () => institution,
        Date,
        Number,
        Array,
        Object
    };
    vm.runInNewContext(
        extractFunction(source, 'backdateDeathEventsForCharacter') +
        '\nthis.run = backdateDeathEventsForCharacter;',
        context
    );

    const result = context.run('c1', -10001);

    assert.equal(result.success, false);
    assert.equal(institution.history[0].year, 1930);
});


test('source-keyed Education death correction backdates only the matching life event', () => {
    const source = fs.readFileSync(
        path.join(__dirname, '..', 'js', 'education', 'education-history.js'),
        'utf8'
    );
    const institution = {
        id: 'school',
        history: [
            { id: 'head-start', type: 'headmaster_appointed', year: 1900, entityId: 'c1', timestamp: 1 },
            { id: 'death-life-1', type: 'headmaster_ended', year: 1930, entityId: 'c1', reason: 'Died', metadata: { sourceEventId: 'death:c1:life-1' }, timestamp: 2 },
            { id: 'death-life-2', type: 'headmaster_ended', year: 1930, entityId: 'c1', reason: 'Died', metadata: { sourceEventId: 'death:c1:life-2' }, timestamp: 3 },
            { id: 'legacy-death', type: 'headmaster_ended', year: 1930, entityId: 'c1', reason: 'Died', timestamp: 4 }
        ]
    };
    const context = {
        window: { isValidYear: year => Number.isInteger(year) && year >= -10000 && year <= 9999 },
        HISTORY: {
            TEACHER_HIRED: 'teacher_hired',
            TEACHER_DEPARTED: 'teacher_departed',
            HEADMASTER_APPOINTED: 'headmaster_appointed',
            HEADMASTER_ENDED: 'headmaster_ended'
        },
        _getAllInstitutions: () => [{ id: institution.id }],
        _getInstitutionCanonical: id => id === institution.id ? institution : null,
        Date,
        Number,
        Array,
        Object
    };
    vm.runInNewContext(
        extractFunction(source, 'backdateDeathEventsForCharacter') +
        '\nthis.run = backdateDeathEventsForCharacter;',
        context
    );

    const result = context.run('c1', 1920, 'death:c1:life-1');

    assert.equal(result.success, true);
    assert.equal(institution.history[1].year, 1920);
    assert.equal(institution.history[2].year, 1930);
    assert.equal(institution.history[3].year, 1930);
    assert.deepEqual(Array.from(result.corrected, item => item.eventId), ['death-life-1']);
});

test('source-keyed Education death correction rejects legacy unkeyed effects rather than guessing', () => {
    const source = fs.readFileSync(
        path.join(__dirname, '..', 'js', 'education', 'education-history.js'),
        'utf8'
    );
    const institution = {
        id: 'school',
        history: [
            { id: 'head-start', type: 'headmaster_appointed', year: 1900, entityId: 'c1', timestamp: 1 },
            { id: 'legacy-death', type: 'headmaster_ended', year: 1930, entityId: 'c1', reason: 'Died', timestamp: 2 }
        ]
    };
    const context = {
        window: { isValidYear: year => Number.isInteger(year) && year >= -10000 && year <= 9999 },
        HISTORY: {
            TEACHER_HIRED: 'teacher_hired',
            TEACHER_DEPARTED: 'teacher_departed',
            HEADMASTER_APPOINTED: 'headmaster_appointed',
            HEADMASTER_ENDED: 'headmaster_ended'
        },
        _getAllInstitutions: () => [{ id: institution.id }],
        _getInstitutionCanonical: id => id === institution.id ? institution : null,
        Date,
        Number,
        Array,
        Object
    };
    vm.runInNewContext(
        extractFunction(source, 'backdateDeathEventsForCharacter') +
        '\nthis.run = backdateDeathEventsForCharacter;',
        context
    );

    const result = context.run('c1', 1920, 'death:c1:life-1');

    assert.equal(result.success, true);
    assert.equal(institution.history[1].year, 1930);
    assert.equal(result.corrected.length, 0);
});


test('Education death handler validates source identity before changing appointment rosters', () => {
    const source = fs.readFileSync(
        path.join(__dirname, '..', 'js', 'education', 'education-commands.js'),
        'utf8'
    );
    const handler = extractFunction(source, 'handleCharacterDeath');
    assert.match(handler, /sourceEventId !== undefined && sourceEventId !== null/);
    assert.match(handler, /sourceEventId = sourceEventId \|\| null/);
    assert.ok(handler.indexOf('A non-empty death sourceEventId') < handler.indexOf('window.masterData.data.educationalInstitutions'));
});

test('Education teacher and headmaster death endings retain the source event identity', () => {
    const source = fs.readFileSync(
        path.join(__dirname, '..', 'js', 'education', 'education-history.js'),
        'utf8'
    );
    assert.match(source, /function recordTeacherDeparted\(institutionId, teacherId, year, reason, notes, sourceEventId\)/);
    assert.match(source, /function recordHeadmasterEnded\(institutionId, characterId, year, reason, notes, sourceEventId\)/);
    assert.match(source, /metadata: sourceEventId \? \{ sourceEventId: sourceEventId \} : null/);
});


test('legacy Education death correction does not backdate an appointment ended by a keyed death', () => {
    const source = fs.readFileSync(
        path.join(__dirname, '..', 'js', 'education', 'education-history.js'),
        'utf8'
    );
    const institution = {
        id: 'school',
        history: [
            { id: 'head-start', type: 'headmaster_appointed', year: 1900, entityId: 'c1', timestamp: 1 },
            { id: 'keyed-death', type: 'headmaster_ended', year: 1930, entityId: 'c1', reason: 'Died', metadata: { sourceEventId: 'death:c1:life-1' }, timestamp: 2 },
            { id: 'legacy-death', type: 'headmaster_ended', year: 1930, entityId: 'c1', reason: 'Died', timestamp: 3 }
        ]
    };
    const context = {
        window: { isValidYear: year => Number.isInteger(year) && year >= -10000 && year <= 9999 },
        HISTORY: {
            TEACHER_HIRED: 'teacher_hired', TEACHER_DEPARTED: 'teacher_departed',
            HEADMASTER_APPOINTED: 'headmaster_appointed', HEADMASTER_ENDED: 'headmaster_ended'
        },
        _getAllInstitutions: () => [{ id: institution.id }],
        _getInstitutionCanonical: id => id === institution.id ? institution : null,
        Date, Number, Array, Object
    };
    vm.runInNewContext(
        extractFunction(source, 'backdateDeathEventsForCharacter') +
        '\nthis.run = backdateDeathEventsForCharacter;',
        context
    );
    const result = context.run('c1', 1920);
    assert.equal(result.success, true);
    assert.equal(institution.history[1].year, 1930);
    assert.equal(institution.history[2].year, 1920);
    assert.equal(result.corrected.length, 1);
});
