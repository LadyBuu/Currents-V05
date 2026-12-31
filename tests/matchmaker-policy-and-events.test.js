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

test('automatic Matchmaker policy limits pairs involving someone under 18 to two years', () => {
    const source = read('js/tabs/matchmaker-romance.js');
    assert.match(source, /function agesSuit\(a, b\)/);
    assert.match(source, /return Math\.min\(x, y\) >= 18 \|\| Math\.abs\(x - y\) <= 2/);

    const policy = source.match(/return (Math\.min\(x, y\) >= 18 \|\| Math\.abs\(x - y\) <= 2);/);
    assert.ok(policy, 'age policy expression should be present');
    const allows = (a, b) => {
        const x = a;
        const y = b;
        return vm.runInNewContext(policy[1], { x, y });
    };

    assert.equal(allows(12, 14), true);
    assert.equal(allows(12, 15), false);
    assert.equal(allows(16, 18), true);
    assert.equal(allows(16, 19), false);
    assert.equal(allows(17, 18), true);
    assert.equal(allows(17, 20), false);
    assert.equal(allows(18, 90), true);
    assert.equal(allows(25, 40), true);
});

test('both automatic Matchmaker paths enforce the age policy', () => {
    const source = read('js/tabs/matchmaker-romance.js');
    assert.match(source, /if \(!agesSuit\(a, b\) \|\| !locationRulePasses\(a, b\)\) continue/);
    assert.match(source, /!kinship\(a, b\) && agesSuit\(a, b\)/);
});

test('Matchmaker residence history falls back to the last association end year when vacantYear is absent', () => {
    const source = read('js/tabs/matchmaker-residence.js');
    assert.match(source, /var when = unit\.vacantYear !== null && unit\.vacantYear !== undefined\s*\? unit\.vacantYear\s*:\s*last && last\.endYear/);
    assert.match(source, /return 'Vacated ' \+ when/);
});

test('Matchmaker residence history preserves explicit vacancy year zero', () => {
    const source = read('js/tabs/matchmaker-residence.js');
    assert.match(source, /unit\.vacantYear !== null && unit\.vacantYear !== undefined/);
    assert.doesNotMatch(source, /unit\.vacantYear \|\| last\.endYear/);
});

test('Matchmaker distinguishes never-occupied units from unknown vacancy dates', () => {
    const source = read('js/tabs/matchmaker-residence.js');
    assert.match(source, /if \(!last\) return 'Never occupied'/);
    assert.match(source, /when === null \|\| when === undefined/);
    assert.match(source, /return 'Vacated, year unknown'/);
});

test('previous relationship context is informational and does not change match eligibility', () => {
    const modal = read('js/relationships/modals-relationship.js');
    const matchmaker = read('js/tabs/matchmaker-romance.js');
    assert.match(modal, /function _previousRelationshipNote\(character\)/);
    assert.match(modal, /past\.status === 'widowed' \? 'Widowed' : 'Previous ended'/);
    assert.match(matchmaker, /function eligibleCharacters\(\)/);
    assert.doesNotMatch(matchmaker, /previousRelationshipNote/);
});
