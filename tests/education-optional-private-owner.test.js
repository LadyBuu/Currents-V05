'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const read = file => fs.readFileSync(path.join(__dirname, '..', file), 'utf8');

test('private institutions can be created and edited without an owner', () => {
    const commands = read('js/education/education-commands.js');
    const modals = read('js/education/modals-education.js');

    assert.doesNotMatch(commands, /Private institutions require an ownerId/);
    assert.doesNotMatch(commands, /Private ownership requires an ownerId/);
    assert.doesNotMatch(commands, /ownerId is required for private ownership/);
    assert.match(commands, /ownershipType === 'private'[\s\S]{0,650}ownerId = null/);
    assert.match(modals, /Owner optional/);
    assert.doesNotMatch(modals, /Please select an owner/);
    assert.doesNotMatch(modals, /Select an owner for this private institution/);
});

test('ownerless private-school profits are recorded without a household transfer', () => {
    const commands = read('js/education/education-commands.js');
    const start = commands.indexOf('function processPrivateSchoolProfit(');
    const end = commands.indexOf('function processAllSchoolFinances(', start);
    assert.ok(start >= 0 && end > start, 'private school finance functions should exist');
    const implementation = commands.slice(start, end);

    assert.doesNotMatch(implementation, /if \(!inst\.ownerId\) return _fail/);
    assert.match(implementation, /if \(inst\.ownerId\) \{/);
    assert.match(implementation, /_state\(\)\._updateInstitution\(institutionId, \{/);
    assert.match(implementation, /ownerId: inst\.ownerId/);
});

test('education README documents tuition, rent and optional-owner finance behaviour', () => {
    const readme = read('js/education/README.md');
    assert.match(readme, /Ownerless private institutions are valid/);
    assert.match(readme, /immediately subtracts the amount from that household's wealth/);
    assert.match(readme, /processAnnualEconomy\(\)/);
    assert.match(readme, /recordRentPayment\(\).*does not itself debit household wealth/s);
    assert.match(readme, /no owner is assigned, the institution's annual income/);
});
