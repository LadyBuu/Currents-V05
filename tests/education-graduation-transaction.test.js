'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const commandsPath = path.join(__dirname, '..', 'js/education/education-commands.js');
const modalPath = path.join(__dirname, '..', 'js/education/modals-education.js');

test('graduation coordinates institution, character and role side effects in one transaction', () => {
    const source = fs.readFileSync(commandsPath, 'utf8');
    const start = source.indexOf('function graduateStudent(');
    const end = source.indexOf('function withdrawStudent(', start);
    assert.ok(start !== -1 && end > start, 'graduation transaction wrapper is present');
    const wrapper = source.slice(start, end);

    assert.match(wrapper, /CrossDomainTransaction/);
    assert.match(wrapper, /_transactionSnapshotInstitution\(institutionId\)/);
    assert.match(wrapper, /_transactionSnapshotCharacter\(studentId\)/);
    assert.match(wrapper, /_transactionRestoreInstitution\(snapshot\.institution\)/);
    assert.match(wrapper, /_transactionRestoreCharacter\(snapshot\.character\)/);
    assert.match(wrapper, /_transactionFlushNotifications\(\)/);
    assert.match(wrapper, /_transactionFlushChanges\(\)/);
    assert.match(wrapper, /_transactionFlushEvents\(\)/);
    assert.match(wrapper, /shouldPersist\s*\?\s*function\s*\(\)\s*\{\s*return _persist\(\)/);
});

test('graduation side-effect failures abort instead of committing a partial graduation', () => {
    const source = fs.readFileSync(commandsPath, 'utf8');
    const start = source.indexOf('function _graduateStudentMutation(');
    const end = source.indexOf('function graduateStudent(', start);
    assert.ok(start !== -1 && end > start, 'graduation mutation is isolated behind the transaction wrapper');
    const mutation = source.slice(start, end);

    assert.match(mutation, /throw new Error\('Graduation proficiency cap failed/);
    assert.match(mutation, /throw new Error\('Graduation literacy progression failed/);
    assert.match(mutation, /throw new Error\('Graduation Education history write failed/);
    assert.match(mutation, /throw new Error\('Graduation reputation update failed/);
});

test('graduation applies curriculum proficiency caps through one character batch write', () => {
    const source = fs.readFileSync(
        path.join(__dirname, '..', 'js/character/character-commands.js'),
        'utf8'
    );
    const start = source.indexOf('function updateSubjectProgressBatch(');
    const end = source.indexOf('// =========================================================================', start);
    assert.ok(start !== -1 && end > start, 'batch progress command is present');
    const batch = source.slice(start, end);
    assert.equal((batch.match(/applyDomainFieldPatch\(/g) || []).length, 1);
    assert.match(batch, /Duplicate subject progress key/);

    const education = fs.readFileSync(commandsPath, 'utf8');
    assert.match(education, /_cc\('updateSubjectProgressBatch'\)\(studentId, progressUpdates\)/);
});

test('annual auto-graduation delegates its one durable save to the annual pipeline', () => {
    const source = fs.readFileSync(
        path.join(__dirname, '..', 'js/education/education-annual.js'),
        'utf8'
    );
    assert.match(source, /roleToGrant,\s*\{\s*persist:\s*shouldPersist\s*\}\s*\)/);
});

test('graduation modal does not perform a second save after the command commits', () => {
    const source = fs.readFileSync(modalPath, 'utf8');
    const start = source.indexOf('function openGraduateStudentModal(');
    const end = source.indexOf('// 11. DELETE INSTITUTION MODAL', start);
    assert.ok(start !== -1 && end > start, 'graduation modal is present');
    const modal = source.slice(start, end);
    assert.match(modal, /graduateStudent\(/);
    assert.doesNotMatch(modal, /_persistAndWarn\(/);
});


test('graduation archives the dated progression ledger instead of discarding it', () => {
    const source = fs.readFileSync(commandsPath, 'utf8');
    const start = source.indexOf('graduates.push({');
    const end = source.indexOf('var institutionUpdate', start);
    assert.ok(start !== -1 && end > start, 'graduate archive record is present');
    const graduateRecord = source.slice(start, end);
    assert.match(graduateRecord, /progressionHistory:\s*Array\.isArray\(record\.progressionHistory\)/);
    assert.match(graduateRecord, /completedDisciplineIds:\s*Array\.isArray\(record\.completedDisciplineIds\)/);
    assert.match(graduateRecord, /lastAnnualProcessedYear:/);
    assert.match(graduateRecord, /tuitionPayments:\s*Array\.isArray\(record\.tuitionPayments\)/);
    assert.match(graduateRecord, /tuitionPaid:/);
    assert.match(graduateRecord, /tuitionWaived: record\.tuitionWaived === true/);
    assert.match(graduateRecord, /graduated: true/);
    assert.match(graduateRecord, /skillGains:[\s\S]*?Object\.assign\(\{\}, gain\)/);
    assert.match(graduateRecord, /qualificationAwardsEarned:[\s\S]*?Object\.assign\(\{\}, award\)/);
});
