'use strict';

const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const test = require('node:test');

const source = fs.readFileSync(
    path.join(__dirname, '..', 'js/government/government-commands.js'),
    'utf8'
);

function extractFunction(name, nextMarker) {
    const start = source.indexOf('function ' + name + '(');
    const end = source.indexOf(nextMarker, start);
    assert.ok(start >= 0 && end > start, name + ' must be present');
    return source.slice(start, end).trim().replace(/;$/, '');
}

function loadAssignment(professions) {
    let addedProfession = null;
    const assignments = [];
    const role = { id: 'role-engineer', name: 'Engineer', baseSalary: 0 };
    const context = {
        window: {
            isValidYear: () => true,
            generateId: prefix => prefix + '-new',
            RoleQueries: { findRoleById: id => id === role.id ? role : null },
            getCurrentYearSafe: () => 1450,
            markDataDirty: () => {}
        },
        C: {
            CODES: {
                NOT_FOUND: 'NOT_FOUND',
                DECEASED: 'DECEASED',
                VALIDATION: 'VALIDATION',
                ALREADY_ASSIGNED: 'ALREADY_ASSIGNED',
                ROLE: 'ROLE',
                PROFESSION_FAILED: 'PROFESSION_FAILED'
            },
            DEFAULT_SKILL_LEVEL: 20,
            EVENTS: { CHARACTER_ASSIGNED: 'characterAssigned' }
        },
        State: {
            _getDepartmentCanonical: id => id === 'dept-a'
                ? { id, name: 'Public Works' } : null,
            _getPositionCanonical: (departmentId, positionId) =>
                departmentId === 'dept-a' && positionId === 'position-a'
                    ? { id: positionId, name: 'Engineer', requiredRoleId: role.id }
                    : null,
            _getAssignmentsForPositionCanonical: () => [],
            _addAssignment: (departmentId, assignment) => assignments.push({ departmentId, assignment })
        },
        _CharacterQueries: {
            getCharacterFacts: id => ({
                id,
                fullName: 'Ari Example',
                isDeceased: false,
                isDeleted: false
            })
        },
        _CharacterCommands: {
            getProfessions: () => professions,
            addProfession: (characterId, professionData) => {
                addedProfession = { characterId, professionData };
                return { success: true };
            }
        },
        Rules: {
            planAssignment: input => {
                assert.equal(Array.from(input.character.roleIds).join(','), professions.map(p => p.id).join(','));
                assert.equal(input.character.skillLevels[role.id],
                    professions.find(p => p.id === role.id)?.skillLevel);
                const alreadyHasRole = input.character.roleIds.indexOf(role.id) !== -1;
                return {
                    valid: true,
                    roleToAdd: alreadyHasRole ? null : {
                        roleId: role.id,
                        skillLevel: 42
                    },
                    skillLevel: alreadyHasRole ? 64 : 42,
                    startYear: 1450
                };
            }
        },
        _now: () => 1450,
        _ok: data => ({ success: true, data }),
        _fail: reason => ({ success: false, reason }),
        _commit: () => {},
        _log: () => {}
    };

    const assign = vm.runInNewContext(
        '(' + extractFunction('assignCharacterToPosition', 'function endAssignment') + ')',
        context
    );
    return {
        assign,
        assignments,
        getAddedProfession: () => addedProfession
    };
}

test('required-role validation supports the canonical RoleQueries.findRoleById API', () => {
    const context = {
        window: {
            RoleQueries: {
                findRoleById: id => id === 'role-engineer'
                    ? { id, name: 'Engineer' }
                    : null
            }
        }
    };
    const validate = vm.runInNewContext(
        '(' + extractFunction('_validateRequiredRoleReference', 'function _validateAllowedRankReferences') + ')',
        context
    );

    assert.equal(validate('role-engineer'), null);
    assert.match(validate('missing-role'), /does not exist/);
});

test('government assignment adds a missing role using the object-based profession command', () => {
    const harness = loadAssignment([]);
    const result = harness.assign('dept-a', 'position-a', 'character-a', {});

    assert.equal(result.success, true);
    assert.equal(harness.assignments.length, 1);
    assert.deepEqual(JSON.parse(JSON.stringify(harness.getAddedProfession())), {
        characterId: 'character-a',
        professionData: {
            id: 'role-engineer',
            name: 'Engineer',
            skillLevel: 42,
            startYear: 1450,
            baseSalary: 0,
            paysSalary: true
        }
    });
});

test('government assignment recognises an existing profession and does not add it again', () => {
    const harness = loadAssignment([
        { id: 'role-engineer', name: 'Engineer', skillLevel: 64 }
    ]);
    const result = harness.assign('dept-a', 'position-a', 'character-a', {});

    assert.equal(result.success, true);
    assert.equal(harness.assignments.length, 1);
    assert.equal(harness.getAddedProfession(), null);
});
