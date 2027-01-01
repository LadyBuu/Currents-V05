'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');

test('annual apprenticeship advancement projects historical apprenticeships and refuses to overwrite later skill facts', () => {
    const source = fs.readFileSync(
        path.join(__dirname, '..', 'js/apprenticeship/apprenticeship-commands.js'),
        'utf8'
    );
    const start = source.indexOf('function advanceApprenticeshipSkills(year)');
    assert.notEqual(start, -1);
    const end = source.indexOf('// 17. CROSS-DOMAIN LISTENER', start);
    const annual = source.slice(start, end);
    assert.match(annual, /var historicalYear = Number\(year\) !== Number\(_getCurrentYear\(\)\)/);
    assert.match(annual, /getAllApprenticeshipsAtYear\(Number\(year\), \{ status: STATUS\.ONGOING \}\)/);
    assert.match(annual, /getProfessionAtYear\(/);
    assert.match(annual, /HISTORICAL_SKILL_CONFLICT/);
    assert.match(annual, /laterSkillEvent \|\| previousProfession\.skillLevel !== currentSkill/);
    assert.match(annual, /A later skill event exists/);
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


test('annual advancement repairs missing apprenticeship metadata from a persisted skill event', () => {
    const source = fs.readFileSync(
        path.join(__dirname, '..', 'js/apprenticeship/apprenticeship-commands.js'), 'utf8'
    );
    const start = source.indexOf('    function advanceApprenticeshipSkills(year)');
    const end = source.indexOf('    // =========================================================================\n    // 17. CROSS-DOMAIN LISTENER', start);
    assert.ok(start >= 0 && end > start);
    const annualFunction = source.slice(start, end);

    const operationId = 'apprenticeship:edge-1:annual_advance:1920';
    const edge = {
        id: 'edge-1',
        metadata: { roleId: 'smith', teachingHistory: [] }
    };
    const profession = {
        skillLevel: 15,
        skillHistory: [
            { year: 1900, skillLevel: 10, sequence: 0 },
            { year: 1920, skillLevel: 15, sequence: 1, operationId }
        ]
    };
    let skillWrites = 0;
    let metadataWrites = 0;
    const context = {
        STATUS: { ONGOING: 'ongoing' },
        TEACH: { COMPLETION_SKILL: 80 },
        _getCurrentYear: () => 1920,
        _queries: () => ({
            getActiveApprenticeships: () => [{
                id: 'edge-1', roleId: 'smith', masterId: 'master', apprenticeId: 'apprentice'
            }],
            getApprenticeshipById: () => edge
        }),
        _getSkill: () => 50,
        _getProfession: () => profession,
        _rules: () => ({
            calculateAnnualProgress: () => { throw new Error('must recover, not recalculate'); },
            getStageForSkill: () => ({ id: 'journeyman' })
        }),
        _roleCommands: () => ({
            recordCharacterSkillProgress: () => { skillWrites++; return { success: true }; }
        }),
        _readMetadata: record => JSON.parse(JSON.stringify(record.metadata)),
        _metadataWrite: (id, metadata) => {
            metadataWrites++;
            edge.metadata = metadata;
            return { success: true };
        },
        _commitAndNotify: () => {},
        _restoreProfessionSkill: () => ({ success: true }),
        _skillRollbackFailure: reason => reason,
        ok: data => ({ success: true, data }),
        fail: (code, reason) => ({ success: false, code, reason })
    };
    vm.runInNewContext(annualFunction + '\nthis.runAnnual = advanceApprenticeshipSkills;', context);

    const result = context.runAnnual(1920);
    assert.equal(result.success, true);
    assert.equal(skillWrites, 0, 'persisted skill event must not be written twice');
    assert.equal(metadataWrites, 1);
    assert.equal(edge.metadata.teachingHistory.length, 1);
    assert.equal(edge.metadata.teachingHistory[0].operationId, operationId);
    assert.equal(edge.metadata.teachingHistory[0].gain, 5);
    assert.equal(edge.metadata.teachingHistory[0].newLevel, 15);
});
