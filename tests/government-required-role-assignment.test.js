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

test('government assignment adds a profession using the current object-based command contract', () => {
    let addedProfession = null;
    const assignments = [];
    const context = {
        window: {
            isValidYear: () => true,
            generateId: prefix => prefix + '-new',
            RoleQueries: {
                findRoleById: id => id === 'role-engineer'
                    ? { id, name: 'Engineer', baseSalary: 0 }
                    : null
            },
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
                    ? { id: positionId, name: 'Engineer', requiredRoleId: 'role-engineer' }
                    : null,
            _getAssignmentsForPositionCanonical: () => [],
            _addAssignment: (departmentId, assignment) => assignments.push({ departmentId, assignment })
        },
        _CharacterQueries: {
            getCharacterFacts: id => ({
                id,
                fullName: 'Ari Example',
                isDeceased: false,
                isDeleted: false,
                roleIds: [],
                skillLevels: {}
            })
        },
        _CharacterCommands: {
            addProfession: (characterId, professionData) => {
                addedProfession = { characterId, professionData };
                return { success: true };
            }
        },
        Rules: {
            planAssignment: () => ({
                valid: true,
                roleToAdd: { roleId: 'role-engineer', skillLevel: 42 },
                skillLevel: 42,
                startYear: 1450
            })
        },
        _now: () => 1450,
        _ok: data => ({ success: true, data }),
        _fail: reason => ({ success: false, reason }),
        _commit: () => {},
        _log: () => {}
    };
    context.window = Object.assign(context.window, {
        isValidYear: () => true,
        generateId: prefix => prefix + '-new'
    });

    const assign = vm.runInNewContext(
        '(' + extractFunction('assignCharacterToPosition', 'function endAssignment') + ')',
        context
    );
    const result = assign('dept-a', 'position-a', 'character-a', {});

    assert.equal(result.success, true);
    assert.equal(assignments.length, 1);
    assert.deepEqual(addedProfession, {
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
