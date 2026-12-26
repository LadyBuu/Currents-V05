'use strict';

const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const test = require('node:test');

function loadMaintenance(audit) {
    const values = new Map();
    const localStorage = {
        getItem(key) { return values.has(key) ? values.get(key) : null; },
        setItem(key, value) { values.set(key, String(value)); },
        removeItem(key) { values.delete(key); }
    };
    let repairCalls = 0;
    let dirtyCalls = 0;
    const window = {
        auditDataIntegrity: audit,
        repairAllData() { repairCalls++; throw new Error('automatic repairs must not run'); },
        markDataDirty() { dirtyCalls++; throw new Error('read-only audit must not mark data dirty'); }
    };
    const source = fs.readFileSync(path.join(__dirname, '../js/core/maintenance.js'), 'utf8');
    vm.runInNewContext(source, {
        window, localStorage, Date, Number, Math, String, Object, Array, isFinite
    }, { filename: 'maintenance.js' });
    return {
        window,
        localStorage,
        get repairCalls() { return repairCalls; },
        get dirtyCalls() { return dirtyCalls; }
    };
}

test('maintenance scheduler records a read-only integrity report without invoking repairs or persistence', () => {
    const report = {
        version: 1,
        summary: { total: 3, critical: 1, errors: 2, warnings: 0, validatorsFailed: 0 },
        issues: [{ code: 'duplicate-id' }, { code: 'dangling-reference' }, { code: 'dangling-reference' }]
    };
    const app = loadMaintenance(() => report);
    app.window.MaintenanceDebug.clearAuditTimestamp();

    const result = app.window.autoAudit();
    assert.equal(result.ran, true);
    assert.equal(result.success, true);
    assert.equal(result.before, report);
    assert.equal(result.after, report);
    assert.equal(result.repairResult, null);
    assert.equal(app.repairCalls, 0);
    assert.equal(app.dirtyCalls, 0);
    assert.ok(app.window.getLastAuditTime() > 0);
});

test('failed integrity report does not advance the scheduler timestamp', () => {
    const app = loadMaintenance(() => { throw new Error('fixture validator failure'); });
    app.window.MaintenanceDebug.clearAuditTimestamp();

    const result = app.window.autoAudit();
    assert.equal(result.ran, true);
    assert.equal(result.success, false);
    assert.match(result.error, /fixture validator failure/);
    assert.equal(app.window.getLastAuditTime(), 0);
    assert.equal(app.repairCalls, 0);
    assert.equal(app.dirtyCalls, 0);
});

test('maintenance scheduler returns not due without requiring the integrity module', () => {
    const app = loadMaintenance(null);
    app.window.MaintenanceDebug.setAuditTimestamp(Date.now());
    const result = app.window.autoAudit();
    assert.deepEqual(JSON.parse(JSON.stringify(result)), { ran: false, reason: 'not due' });
});


test('validator failures are reported and do not advance the audit scheduler', () => {
    const report = {
        version: 1,
        summary: { total: 1, critical: 0, errors: 1, warnings: 0, validatorsFailed: 1 },
        issues: [{ code: 'validator-failed:household-member' }]
    };
    const app = loadMaintenance(() => report);
    app.window.MaintenanceDebug.clearAuditTimestamp();

    const result = app.window.autoAudit();
    assert.equal(result.ran, true);
    assert.equal(result.success, false);
    assert.match(result.error, /1 integrity validator/);
    assert.equal(result.before, report);
    assert.equal(app.window.getLastAuditTime(), 0);
    assert.equal(app.repairCalls, 0);
    assert.equal(app.dirtyCalls, 0);
});
