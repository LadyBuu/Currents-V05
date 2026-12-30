'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const vm = require('node:vm');
const path = require('node:path');

const root = path.join(__dirname, '..');

function read(relativePath) {
    return fs.readFileSync(path.join(root, relativePath), 'utf8');
}

function extractFunction(source, name) {
    const pattern = new RegExp(
        '    function ' + name + '\\([^)]*\\) \\{[\\s\\S]*?\\n    \\}'
    );
    const match = source.match(pattern);
    assert.ok(match, 'Expected function ' + name + ' to exist');
    return match[0];
}

function loadMatchmakerPolicy() {
    const source = read('js/tabs/matchmaker-romance.js');
    const context = { year: () => 2026 };
    vm.runInNewContext([
        extractFunction(source, 'age'),
        extractFunction(source, 'agesSuit'),
        'this.agesSuit = agesSuit;'
    ].join('\\n'), context);
    return context;
}

function loadVacatedNote() {
    const source = read('js/tabs/matchmaker-residence.js');
    const context = {};
    vm.runInNewContext([
        extractFunction(source, 'vacatedNote'),
        'this.vacatedNote = vacatedNote;'
    ].join('\\n'), context);
    return context.vacatedNote;
}

function person(age) {
    return { birthYear: 2026 - age, isDeceased: false };
}

test('automatic Matchmaker age policy keeps under-18 matches within two years', () => {
    const { agesSuit } = loadMatchmakerPolicy();
    assert.equal(agesSuit(person(12), person(14)), true);
    assert.equal(agesSuit(person(12), person(15)), false);
    assert.equal(agesSuit(person(16), person(18)), true);
    assert.equal(agesSuit(person(16), person(19)), false);
    assert.equal(agesSuit(person(17), person(18)), true);
    assert.equal(agesSuit(person(17), person(20)), false);
});

test('automatic Matchmaker age policy leaves adult-to-adult age gaps unchanged', () => {
    const { agesSuit } = loadMatchmakerPolicy();
    assert.equal(agesSuit(person(18), person(90)), true);
    assert.equal(agesSuit(person(25), person(40)), true);
});

test('both automatic Matchmaker paths enforce the age policy', () => {
    const source = read('js/tabs/matchmaker-romance.js');
    assert.match(source, /if \(!agesSuit\(a, b\)\) continue/);
    assert.match(source, /!kinship\(a, b\) && agesSuit\(a, b\)/);
    assert.match(source, /function agesSuit\(a, b\)/);
});

test('Matchmaker residence history falls back to the last association end year when vacantYear is absent', () => {
    const vacatedNote = loadVacatedNote();
    assert.equal(vacatedNote({
        associationHistory: [{ endYear: 1924, householdName: 'North House' }]
    }), 'Vacated 1924 by North House');
    assert.equal(vacatedNote({
        vacantYear: null,
        associationHistory: [{ endYear: 1925, householdName: 'South House' }]
    }), 'Vacated 1925 by South House');
});

test('Matchmaker residence history preserves an explicit vacancy year, including year zero', () => {
    const vacatedNote = loadVacatedNote();
    assert.equal(vacatedNote({
        vacantYear: 0,
        associationHistory: [{ endYear: 1924, householdName: 'North House' }]
    }), 'Vacated 0 by North House');
});

test('Matchmaker distinguishes never-occupied units from unknown vacancy dates', () => {
    const vacatedNote = loadVacatedNote();
    assert.equal(vacatedNote({ associationHistory: [] }), 'Never occupied');
    assert.equal(vacatedNote({
        vacantYear: undefined,
        associationHistory: [{ householdName: 'North House' }]
    }), 'Vacated, year unknown');
});

test('previous relationship context is informational and does not change match eligibility', () => {
    const modal = read('js/relationships/modals-relationship.js');
    const matchmaker = read('js/tabs/matchmaker-romance.js');
    assert.match(modal, /function _previousRelationshipNote\(character\)/);
    assert.match(modal, /past\.status === 'widowed' \? 'Widowed' : 'Previous ended'/);
    assert.match(matchmaker, /function eligibleCharacters\(\)/);
    assert.doesNotMatch(matchmaker, /previousRelationshipNote/);
});
