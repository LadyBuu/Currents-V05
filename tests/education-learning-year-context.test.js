'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const vm = require('node:vm');
const path = require('node:path');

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
            else if (ch === '\\') escaped = true;
            else if (ch === quote) quote = null;
            continue;
        }
        if (ch === "'" || ch === '"' || ch === '`') { quote = ch; continue; }
        if (ch === '{') depth++;
        if (ch === '}' && --depth === 0) return source.slice(start, i + 1);
    }
    throw new Error('Unclosed function: ' + name);
}

function loadAdvanceLearning(options) {
    options = options || {};
    const calls = [];
    const source = fs.readFileSync(
        path.join(__dirname, '..', 'js', 'education', 'education-commands.js'),
        'utf8'
    );
    const context = {
        _fail: reason => ({ success: false, reason }),
        _ok: data => Object.assign({ success: true }, data || {}),
        _getCurrentYear: () => 1440,
        _isValidWorldYear: year => Number.isInteger(year) && year >= -10000 && year <= 9999,
        _getCharacterById: () => ({ id: 'student-a', isDeceased: false }),
        _rules: () => ({
            LITERACY_SUBJECT_ID: 'literacy',
            progressKeyFor: item => item.id,
            calculateLearningResult: (level, progress) => ({
                newLevel: level + progress,
                increased: progress
            }),
            isLiterateAtLevel: () => options.literacy === true
        }),
        _cc: name => {
            if (name === 'ensureSubjectProgress') return (id, key, initial) => {
                calls.push({ type: 'ensure', id, key, lastStudied: initial.lastStudied });
                return { success: true, progress: { level: 10 } };
            };
            if (name === 'updateSubjectProgress') return (id, key, update) => {
                calls.push({ type: 'update', id, key, lastStudied: update.lastStudied });
                return { success: true };
            };
            if (name === 'isLiterate') return () => false;
            if (name === 'setLiterate') return (id, value, settings) => {
                calls.push({ type: 'literacy', id, value, effectiveYear: settings && settings.effectiveYear });
                return { success: true };
            };
            return () => ({ success: true });
        },
        _roleCommandsOrNull: () => options.roleCommands || null,
        window: { isValidYear: year => Number.isInteger(year) && year >= -10000 && year <= 9999 }
    };
    vm.runInNewContext(
        extractFunction(source, 'advanceLearning') +
        '\nthis.advanceLearning = advanceLearning;',
        context
    );
    return { advanceLearning: context.advanceLearning, calls };
}

test('annual learning records the selected year instead of the current clock year', () => {
    const harness = loadAdvanceLearning();
    const result = harness.advanceLearning(
        'student-a', { id: 'math', type: 'subject' }, 5, { year: 1412 }
    );
    assert.equal(result.success, true);
    assert.equal(harness.calls.length, 2);
    assert.equal(harness.calls[0].lastStudied, 1412);
    assert.equal(harness.calls[1].lastStudied, 1412);
});

test('annual role learning passes the selected year into profession skill history', () => {
    const roleCalls = [];
    const harness = loadAdvanceLearning({
        roleCommands: {
            recordCharacterSkillProgress: (...args) => {
                roleCalls.push(args);
                return { success: true };
            }
        }
    });
    const result = harness.advanceLearning(
        'student-a', { id: 'role-a', type: 'role' }, 5, { year: 1412 }
    );
    assert.equal(result.success, true);
    assert.equal(roleCalls.length, 1);
    assert.equal(roleCalls[0][3].effectiveYear, 1412);
});

test('annual learning rejects invalid selected years before writing progress', () => {
    const harness = loadAdvanceLearning();
    const result = harness.advanceLearning(
        'student-a', { id: 'math', type: 'subject' }, 5, { year: 1412.5 }
    );
    assert.equal(result.success, false);
    assert.match(result.reason, /valid year/);
    assert.equal(harness.calls.length, 0);
});

test('annual Education passes its selected year into learning progression', () => {
    const annual = fs.readFileSync(
        path.join(__dirname, '..', 'js', 'education', 'education-annual.js'),
        'utf8'
    );
    const roles = fs.readFileSync(
        path.join(__dirname, '..', 'js', 'roles', 'role-commands.js'),
        'utf8'
    );
    assert.match(annual, /advanceLearning\(student\.id, item, skillGainPerYear, \{\s*year: currentYear/);
    assert.match(roles, /effectiveYear: options\.effectiveYear/);
});


test('annual Education reports when a later student progression blocks backdated processing', () => {
    const source = fs.readFileSync(
        path.join(__dirname, '..', 'js', 'education', 'education-annual.js'),
        'utf8'
    );
    assert.match(source, /lastAnnualProcessedYear > currentYear/);
    assert.match(source, /historical_progression_not_supported/);
    assert.match(source, /this stage cannot safely reconstruct an earlier outcome/);
});

test('unrecorded historical Education progression cannot mutate current learning state', () => {
    const source = fs.readFileSync(
        path.join(__dirname, '..', 'js', 'education', 'education-annual.js'),
        'utf8'
    );
    assert.match(source, /Number\(currentYear\) !== Number\(_getCurrentYear\(\)\)/);
    assert.match(source, /annual learning can only mutate the current world year/);
});

test('same-year Education progression remains an idempotent no-op', () => {
    const source = fs.readFileSync(
        path.join(__dirname, '..', 'js', 'education', 'education-annual.js'),
        'utf8'
    );
    assert.match(source, /if \(recordedYear\) return result/);
    assert.match(source, /lastAnnualProcessedYear >= currentYear/);
});

test('annual literacy progression passes its selected year into literacy history', () => {
    const harness = loadAdvanceLearning({ literacy: true });
    const result = harness.advanceLearning(
        'student-a', { id: 'literacy', type: 'subject' }, 5, { year: 1412 }
    );
    assert.equal(result.success, true);
    const literacyCall = harness.calls.find(call => call.type === 'literacy');
    assert.ok(literacyCall);
    assert.equal(literacyCall.effectiveYear, 1412);
});
