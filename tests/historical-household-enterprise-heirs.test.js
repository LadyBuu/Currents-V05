'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');

function extractFunction(source, name) {
    const start = source.indexOf('    function ' + name + '(');
    assert.notEqual(start, -1, 'function ' + name + ' exists');
    const brace = source.indexOf('{', start);
    let depth = 0, quote = null, escaped = false;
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

function fixture(config) {
    config = config || {};
    const households = {
        source: { id: 'source', name: 'Source', enterprises: ['mill', 'farm'] },
        target: { id: 'target', name: 'Heir household', enterprises: [] }
    };
    const enterprises = {
        mill: { id: 'mill', ownerType: 'household', ownerId: 'source', history: [] },
        farm: { id: 'farm', ownerType: 'household', ownerId: 'source', history: [] }
    };
    let saves = 0;
    const clone = value => JSON.parse(JSON.stringify(value));
    const internal = {
        transactionSnapshotHousehold: id => ({ householdId: id, record: clone(households[id]) }),
        transactionRestoreHousehold: snapshot => {
            households[snapshot.householdId] = clone(snapshot.record);
            return true;
        },
        getHouseholdRecord: id => households[id]
    };
    const commands = {
        removeEnterpriseFromHousehold: (id, enterpriseId) => {
            households[id].enterprises = households[id].enterprises.filter(x => x !== enterpriseId);
            return { success: true };
        },
        addEnterpriseToHousehold: (id, enterpriseId) => {
            if (config.failAdd === true) return { success: false, code: 'TARGET_INDEX_REJECTED', reason: 'Target index rejected transfer.' };
            households[id].enterprises.push(enterpriseId);
            return { success: true };
        },
        commitTransactionEnterpriseOwnership: () => ({ success: true })
    };
    const IS = {
        getEnterprisesByOwner: id => Object.values(enterprises)
            .filter(e => e.ownerType === 'household' && e.ownerId === id)
            .map(e => ({ id: e.id })),
        getAllEnterprises: () => Object.values(enterprises),
        getEnterprise: id => enterprises[id],
        _transactionSnapshotEnterprise: id => ({ enterpriseId: id, record: clone(enterprises[id]) }),
        _transactionRestoreEnterprise: snapshot => {
            enterprises[snapshot.enterpriseId] = clone(snapshot.record);
            return true;
        },
        _updateEnterprise: (id, patch) => {
            Object.assign(enterprises[id], patch);
            return enterprises[id];
        },
        _notifyTransactionEnterpriseUpdated: () => true
    };
    const context = {
        window: {
            getCurrentYear: () => 1920,
            getHouseholdById: id => households[id],
            HouseholdState: { _internal: internal },
            CrossDomainTransaction: {
                execute: options => {
                    const prepared = options.participants.map(p => p.prepare && p.prepare(options.context));
                    if (prepared.some(p => p && p.success === false))
                        return { success: false, code: 'PREPARATION_FAILED' };
                    const snapshots = options.participants.map(p => p.snapshot(options.context));
                    const applied = [];
                    for (let i = 0; i < options.participants.length; i++) {
                        applied.push(i);
                        const result = options.participants[i].apply(options.context);
                        if (!result || result.success !== true) {
                            for (let j = applied.length - 1; j >= 0; j--)
                                options.participants[applied[j]].rollback(snapshots[applied[j]], options.context);
                            return { success: false, code: 'APPLY_FAILED', reason: result && result.reason, rolledBack: true };
                        }
                    }
                    const persisted = options.persist(options.context);
                    if (!persisted || persisted.success !== true) {
                        for (let j = applied.length - 1; j >= 0; j--)
                            options.participants[applied[j]].rollback(snapshots[applied[j]], options.context);
                        return { success: false, code: 'PERSIST_FAILED', rolledBack: true };
                    }
                    options.participants.forEach(p => p.afterCommit && p.afterCommit(options.context));
                    return { success: true, notificationErrors: [] };
                }
            }
        },
        C: { OWNER_TYPE: { HOUSEHOLD: 'household' }, EVENT: { ENTERPRISE_UPDATED: 'enterprise_updated' } },
        IS,
        _hasId: value => typeof value === 'string' && value.length > 0,
        _fail: reason => ({ success: false, code: 'FAILED', reason }),
        _ok: data => Object.assign({ success: true }, data),
        _requireHouseholdCommands: () => commands,
        _commit: () => {},
        persist: () => { saves++; return config.persistResult || { success: true }; }
    };
    const source = fs.readFileSync(path.join(__dirname, '..', 'js', 'industry', 'industry-commands.js'), 'utf8');
    vm.runInNewContext(extractFunction(source, 'transferHouseholdEnterprisesToHeir') +
        '\nthis.transfer = transferHouseholdEnterprisesToHeir;', context);
    return { transfer: context.transfer, households, enterprises, get saves() { return saves; } };
}

test('external household heir receives every enterprise with source-keyed ownership history', () => {
    const f = fixture();
    const result = f.transfer('source', 'target', { year: 1920, sourceEventId: 'death:person:life-1', heirId: 'heir-character' });
    assert.equal(result.success, true);
    assert.deepEqual(Array.from(f.households.source.enterprises), []);
    assert.deepEqual(Array.from(f.households.target.enterprises).sort(), ['farm', 'mill']);
    for (const id of ['mill', 'farm']) {
        assert.equal(f.enterprises[id].ownerId, 'target');
        assert.equal(f.enterprises[id].history[0].sourceEventId, 'death:person:life-1');
        assert.equal(f.enterprises[id].history[0].heirId, 'heir-character');
        assert.equal(f.enterprises[id].history[0].action, 'inherit');
    }
    assert.equal(f.saves, 1);
});

test('enterprise succession retry is idempotent and does not persist twice', () => {
    const f = fixture();
    const options = { year: 1920, sourceEventId: 'death:person:life-1' };
    assert.equal(f.transfer('source', 'target', options).success, true);
    const retry = f.transfer('source', 'target', options);
    assert.equal(retry.success, true);
    assert.equal(retry.alreadyApplied, true);
    assert.equal(f.saves, 1);
});

test('enterprise succession refuses same-year or later ownership history without mutation', () => {
    const f = fixture();
    f.enterprises.mill.history.push({ type: 'owner_changed', year: 1921, newOwnerId: 'other' });
    const before = JSON.stringify({ households: f.households, enterprises: f.enterprises });
    const result = f.transfer('source', 'target', { year: 1920, sourceEventId: 'death:person:life-1' });
    assert.equal(result.success, false);
    assert.equal(JSON.stringify({ households: f.households, enterprises: f.enterprises }), before);
    assert.equal(f.saves, 0);
});


test('enterprise succession rolls back every domain when persistence fails', () => {
    const f = fixture({ persistResult: { success: false, code: 'STORAGE_FAILED', reason: 'Storage unavailable.' } });
    const beforeHouseholds = JSON.stringify(f.households);
    const beforeEnterprises = JSON.stringify(f.enterprises);
    const result = f.transfer('source', 'target', { year: 1920, sourceEventId: 'death:person:life-1' });

    assert.equal(result.success, false);
    assert.equal(result.code, 'PERSIST_FAILED');
    assert.equal(result.rolledBack, true);
    assert.equal(JSON.stringify(f.households), beforeHouseholds);
    assert.equal(JSON.stringify(f.enterprises), beforeEnterprises);
    assert.equal(f.saves, 1);
});

test('enterprise succession rolls back source index when target index rejects a transfer', () => {
    const f = fixture({ failAdd: true });
    const beforeHouseholds = JSON.stringify(f.households);
    const beforeEnterprises = JSON.stringify(f.enterprises);
    const result = f.transfer('source', 'target', { year: 1920, sourceEventId: 'death:person:life-1' });

    assert.equal(result.success, false);
    assert.equal(result.rolledBack, true);
    assert.equal(JSON.stringify(f.households), beforeHouseholds);
    assert.equal(JSON.stringify(f.enterprises), beforeEnterprises);
    assert.equal(f.saves, 0);
});


test('corrected death year updates transferred household enterprise history without changing ownership', () => {
    const f = fixture();
    const options = { year: 1920, sourceEventId: 'death:person:life-1' };
    assert.equal(f.transfer('source', 'target', options).success, true);

    const corrected = f.transfer('source', 'target', {
        year: 1918, sourceEventId: 'death:person:life-1'
    });
    assert.equal(corrected.success, true);
    assert.equal(corrected.corrected, true);
    for (const id of ['mill', 'farm']) {
        assert.equal(f.enterprises[id].ownerId, 'target');
        assert.equal(f.enterprises[id].history.length, 1);
        assert.equal(f.enterprises[id].history[0].year, 1918);
    }
    assert.equal(f.saves, 2);
});

test('corrected household enterprise succession refuses to overwrite a later owner event', () => {
    const f = fixture();
    const options = { year: 1920, sourceEventId: 'death:person:life-1' };
    assert.equal(f.transfer('source', 'target', options).success, true);
    f.enterprises.mill.history.push({
        type: 'owner_changed', year: 1922, newOwnerId: 'later-owner'
    });
    const before = JSON.stringify(f.enterprises);
    const result = f.transfer('source', 'target', {
        year: 1918, sourceEventId: 'death:person:life-1'
    });
    assert.equal(result.success, false);
    assert.equal(JSON.stringify(f.enterprises), before);
    assert.equal(f.saves, 1);
});


test('household enterprise succession correction refuses to move past an intervening owner event', () => {
    const f = fixture();
    assert.equal(f.transfer('source', 'target', {
        year: 1920, sourceEventId: 'death:person:life-1'
    }).success, true);
    f.enterprises.mill.history.push({
        type: 'owner_changed', year: 1921, newOwnerId: 'later-owner'
    });
    const before = JSON.stringify(f.enterprises);
    const result = f.transfer('source', 'target', {
        year: 1922, sourceEventId: 'death:person:life-1'
    });
    assert.equal(result.success, false);
    assert.equal(JSON.stringify(f.enterprises), before);
    assert.equal(f.saves, 1);
});
