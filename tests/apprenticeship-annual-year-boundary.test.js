'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

test('annual apprenticeship advancement rejects historical years before reading or mutating apprenticeships', () => {
    const source = fs.readFileSync(
        path.join(__dirname, '..', 'js/apprenticeship/apprenticeship-commands.js'),
        'utf8'
    );
    const start = source.indexOf('function advanceApprenticeshipSkills(year)');
    assert.notEqual(start, -1);
    const end = source.indexOf('// 17. CROSS-DOMAIN LISTENER', start);
    const annual = source.slice(start, end);
    const guard = annual.indexOf('Number(year) !== Number(_getCurrentYear())');
    const read = annual.indexOf('_queries().getActiveApprenticeships()');
    assert.ok(guard >= 0);
    assert.ok(read > guard, 'historical guard must run before reading active apprenticeships');
    assert.match(annual, /HISTORICAL_PROGRESSION_NOT_SUPPORTED/);
    assert.match(annual, /skill gains and completion outcomes support year-keyed replacement and reversal/);
});


test('annual apprenticeship skill writes carry a stable cross-domain operation identity', () => {
    const apprenticeship = fs.readFileSync(
        path.join(__dirname, '..', 'js/apprenticeship/apprenticeship-commands.js'), 'utf8'
    );
    const roles = fs.readFileSync(
        path.join(__dirname, '..', 'js/roles/role-commands.js'), 'utf8'
    );
    const characters = fs.readFileSync(
        path.join(__dirname, '..', 'js/character/character-commands.js'), 'utf8'
    );
    assert.ok(apprenticeship.includes("var operationId = 'apprenticeship:' + projected.id + ':annual_advance:' + year;"));
    assert.ok(apprenticeship.includes('operationId: operationId'));
    assert.ok(roles.includes('operationId: options.operationId'));
    assert.ok(characters.includes("operationId: typeof options.operationId === 'string'"));
    assert.ok(characters.includes("operationId: typeof entry.operationId === 'string'"));
});


test('annual retry recovers an already-written skill event after metadata failure', () => {
    const source = fs.readFileSync(
        path.join(__dirname, '..', 'js/apprenticeship/apprenticeship-commands.js'), 'utf8'
    );
    const start = source.indexOf('function advanceApprenticeshipSkills(year)');
    const end = source.indexOf('// 17. CROSS-DOMAIN LISTENER', start);
    const annual = source.slice(start, end);
    assert.match(annual, /recordedAnnualEvent/);
    assert.ok(annual.includes('skillHistory[sh].operationId === operationId'));
    assert.match(annual, /annualEventWasRolledBack/);
    assert.ok(annual.includes("operationId + ':rollback'"));
    assert.match(annual, /progressResult = \{ success: true, unchanged: false \}/);
    assert.match(annual, /operationId: operationId/);
});
