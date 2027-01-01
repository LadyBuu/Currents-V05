'use strict';

const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const test = require('node:test');

const root = path.join(__dirname, '..');

function clone(value) {
    return JSON.parse(JSON.stringify(value));
}

function loadIndustryCommands(options = {}) {
    const records = clone(options.enterprises || []);
    const household = options.household ? clone(options.household) : null;
    const enterpriseNotifications = [];
    const householdNotifications = [];
    const dispatchedEvents = [];
    let saveCalls = 0;
    let householdNotificationSawAfterCommit = false;

    const window = {
        IndustryRules: {
            validateEnterprisePatch: () => ({ valid: true, errors: [] })
        },
        generateId: () => 'generated-id',
        saveMasterData: () => { saveCalls++; return true; },
        getCurrentYear: () => 42,
        getCharacterById: id => {
            if (id === 'heir') return { id: 'heir', isDeceased: options.heirDeceased === true };
            if (id === 'deceased-leader') return { id: 'deceased-leader', name: 'Former', surname: 'Leader', isDeceased: true };
            return null;
        },
        CharacterQueries: {
            getCharacterAtYear(id, year) {
                if (id !== 'heir') return null;
                return {
                    id: 'heir',
                    isDeceased: Number.isInteger(options.heirDeathYear)
                        ? year >= options.heirDeathYear : false
                };
            }
        },
        getPlaceById: () => null,
        getHouseholdById: id => household && household.id === id ? household : null,
        CustomEvent: function (type, init) {
            this.type = type;
            this.detail = init && init.detail;
        },
        dispatchEvent: event => { dispatchedEvents.push(event); return true; }
    };

    const context = {
        window,
        module: { exports: {} },
        console
    };

    const constantsSource = fs.readFileSync(
        path.join(root, 'js/industry/industry-constants.js'), 'utf8'
    );
    const coordinatorSource = fs.readFileSync(
        path.join(root, 'js/core/cross-domain-transaction.js'), 'utf8'
    );
    const commandsSource = fs.readFileSync(
        path.join(root, 'js/industry/industry-commands.js'), 'utf8'
    );

    vm.runInNewContext(constantsSource, context, { filename: 'industry-constants.js' });
    vm.runInNewContext(coordinatorSource, context, { filename: 'cross-domain-transaction.js' });

    const constants = window.IndustryConstants;
    window.IndustryState = {
        getEnterprisesByOwner(ownerId, ownerType) {
            return clone(records.filter(record =>
                record.ownerId === ownerId && record.ownerType === ownerType
            ));
        },
        getAllEnterprises() {
            return clone(records);
        },
        getEnterprise(id) {
            const record = records.find(item => item.id === id);
            return record ? clone(record) : null;
        },
        _transactionSnapshotEnterprise(id) {
            const index = records.findIndex(item => item.id === id);
            if (index < 0) return null;
            return { enterpriseId: id, index, record: clone(records[index]) };
        },
        _transactionRestoreEnterprise(snapshot) {
            if (options.failRestoreId === snapshot.enterpriseId) return false;
            const index = records.findIndex(item => item.id === snapshot.enterpriseId);
            if (index < 0 || index !== snapshot.index) {
                throw new Error('Enterprise structure changed during test rollback.');
            }
            records[index] = clone(snapshot.record);
            return true;
        },
        _updateEnterprise(id, patch) {
            if (options.failUpdateId === id) return null;
            const index = records.findIndex(item => item.id === id);
            if (index < 0) return null;
            records[index] = Object.assign({}, records[index], clone(patch));
            return clone(records[index]);
        },
        _notifyTransactionEnterpriseUpdated(id) {
            enterpriseNotifications.push(id);
            return true;
        }
    };

    if (household) {
        window.HouseholdState = {
            _internal: {
                transactionSnapshotHousehold(id) {
                    if (!household || household.id !== id) return null;
                    return { householdId: id, record: clone(household) };
                },
                transactionRestoreHousehold(snapshot) {
                    if (options.failHouseholdRestore) return false;
                    if (!household || household.id !== snapshot.householdId) {
                        throw new Error('Household disappeared during test rollback.');
                    }
                    Object.keys(household).forEach(key => { delete household[key]; });
                    Object.assign(household, clone(snapshot.record));
                    return true;
                }
            }
        };
        window.HouseholdCommands = {
            addEnterpriseToHousehold() { return { success: true }; },
            removeEnterpriseFromHousehold() { return { success: true }; },
            commitTransactionEnterpriseOwnership() { return { success: true }; },
            updateHousehold(id, updates, updateOptions) {
                if (!window.CrossDomainTransaction.isActive() ||
                    !updateOptions || updateOptions.deferCommit !== true) {
                    return { success: false, reason: 'Deferred Household write outside transaction.' };
                }
                Object.assign(household, clone(updates));
                household.updatedAt = 999;
                if (options.failHouseholdApply) {
                    return { success: false, reason: 'Injected partial Household update failure.' };
                }
                return { success: true };
            },
            commitTransactionUpdate(id, changed) {
                householdNotificationSawAfterCommit =
                    window.CrossDomainTransaction.isAfterCommit() === true;
                householdNotifications.push({ id, changed: changed.slice() });
                return { success: true };
            }
        };
        window.IndustryEconomics = {
            calculateAnnualProfit() { return 25; }
        };
    }

    vm.runInNewContext(commandsSource, context, { filename: 'industry-commands.js' });

    return {
        commands: window.IndustryCommands,
        constants,
        records,
        household,
        enterpriseNotifications,
        householdNotifications,
        dispatchedEvents,
        get saveCalls() { return saveCalls; },
        get householdNotificationSawAfterCommit() { return householdNotificationSawAfterCommit; }
    };
}

function enterprise(id) {
    return {
        id,
        name: id,
        ownerType: 'character',
        ownerId: 'deceased',
        workerList: [],
        workerWages: {},
        history: [],
        wealth: 100,
        status: 'active'
    };
}

test('deceased characters can only be appointed as leaders with the explicit historical opt-in', () => {
    const harness = loadIndustryCommands({
        enterprises: [{
            ...enterprise('enterprise-history'),
            leaderId: null,
            successorId: null,
            leadershipHistory: []
        }]
    });

    const rejected = harness.commands.setEnterpriseLeader(
        'enterprise-history',
        'deceased-leader',
        { year: 42 }
    );
    assert.equal(rejected.success, false);
    assert.match(rejected.reason, /historical record keeping/i);

    const accepted = harness.commands.setEnterpriseLeader(
        'enterprise-history',
        'deceased-leader',
        { year: 42, allowDeceased: true }
    );
    assert.equal(accepted.success, true);
    assert.equal(harness.records[0].leaderId, 'deceased-leader');
    assert.equal(harness.records[0].leadershipHistory.length, 1);
    assert.equal(harness.records[0].leadershipHistory[0].characterId, 'deceased-leader');
    assert.equal(harness.records[0].leadershipHistory[0].startYear, 42);
    assert.equal(harness.records[0].leadershipHistory[0].endYear, null);
});

test('owner succession aborts and rolls back when any enterprise update is rejected', () => {
    const harness = loadIndustryCommands({
        enterprises: [enterprise('enterprise-a'), enterprise('enterprise-b')],
        failUpdateId: 'enterprise-b'
    });

    const result = harness.commands.resolveOwnerDeath('deceased', 'inherit', 'heir');

    assert.equal(result.success, false);
    assert.match(result.reason, /could not update enterprise "enterprise-b"/i);
    assert.deepEqual(harness.records.map(record => record.ownerId), ['deceased', 'deceased']);
    assert.deepEqual(harness.enterpriseNotifications, []);
    assert.equal(harness.saveCalls, 0, 'a partially applied succession must not be persisted');
});

test('owner succession exposes rollback failure instead of claiming restoration succeeded', () => {
    const harness = loadIndustryCommands({
        enterprises: [enterprise('enterprise-a'), enterprise('enterprise-b')],
        failUpdateId: 'enterprise-b',
        failRestoreId: 'enterprise-a'
    });

    const result = harness.commands.resolveOwnerDeath('deceased', 'inherit', 'heir');

    assert.equal(result.success, false);
    assert.equal(result.code, 'ROLLBACK_FAILED');
    assert.equal(result.rolledBack, false);
    assert.ok(result.rollbackErrors.length > 0);
    assert.equal(harness.records[0].ownerId, 'heir',
        'the injected restore failure leaves the first enterprise changed and must be reported honestly');
    assert.deepEqual(harness.enterpriseNotifications, []);
    assert.equal(harness.saveCalls, 0);
});

test('sale succession publishes the deferred Household update only after commit', () => {
    const harness = loadIndustryCommands({
        enterprises: [enterprise('enterprise-a')],
        household: { id: 'household-a', wealth: 100, updatedAt: 1, notes: 'preserve me' }
    });

    const result = harness.commands.resolveOwnerDeath(
        'deceased', 'sell', 'heir', 'household-a'
    );

    assert.equal(result.success, true);
    assert.equal(harness.records[0].ownerType, 'character');
    assert.equal(harness.records[0].ownerId, 'heir');
    assert.equal(harness.household.wealth, 125);
    assert.equal(harness.householdNotifications.length, 1);
    assert.equal(harness.householdNotifications[0].id, 'household-a');
    assert.deepEqual(Array.from(harness.householdNotifications[0].changed), ['wealth']);
    assert.equal(harness.householdNotificationSawAfterCommit, true);
    assert.equal(result.notificationErrors.length, 0);
    assert.equal(harness.saveCalls, 1);
});

test('failed sale proceeds restore the complete Household snapshot and publish no notification', () => {
    const original = {
        id: 'household-a',
        wealth: 100,
        updatedAt: 1,
        notes: 'preserve me',
        eventLog: [{ type: 'existing', year: 41 }]
    };
    const harness = loadIndustryCommands({
        enterprises: [enterprise('enterprise-a')],
        household: original,
        failHouseholdApply: true
    });

    const result = harness.commands.resolveOwnerDeath(
        'deceased', 'sell', 'heir', 'household-a'
    );

    assert.equal(result.success, false);
    assert.equal(result.rolledBack, true);
    assert.deepEqual(harness.household, original);
    assert.equal(harness.records[0].ownerId, 'deceased');
    assert.deepEqual(harness.enterpriseNotifications, []);
    assert.deepEqual(harness.householdNotifications, []);
    assert.equal(harness.saveCalls, 0);
});


test('owner succession checks heir life state in the effective year, not today', () => {
    const harness = loadIndustryCommands({
        enterprises: [enterprise('enterprise-historical-heir')],
        heirDeceased: true,
        heirDeathYear: 1920
    });
    const result = harness.commands.resolveOwnerDeath(
        'deceased', 'inherit', 'heir', null,
        { year: 1910, sourceEventId: 'death:deceased:life-1' }
    );

    assert.equal(result.success, true);
    assert.equal(harness.records[0].ownerId, 'heir');
});

test('owner succession records the effective death year and source event provenance', () => {
    const harness = loadIndustryCommands({
        enterprises: [enterprise('enterprise-dated')]
    });
    const result = harness.commands.resolveOwnerDeath(
        'deceased', 'inherit', 'heir', null,
        { year: 1910, sourceEventId: 'death:deceased:life-1' }
    );

    assert.equal(result.success, true);
    assert.equal(result.year, 1910);
    assert.equal(result.sourceEventId, 'death:deceased:life-1');
    const event = harness.records[0].history.find(item =>
        item && item.sourceEventId === 'death:deceased:life-1'
    );
    assert.ok(event);
    assert.equal(event.type, 'owner_changed');
    assert.equal(event.year, 1910);
    assert.equal(event.previousOwnerId, 'deceased');
    assert.equal(event.newOwnerId, 'heir');
    assert.equal(event.action, 'inherit');
    assert.equal(event.source, 'character_death');
});

test('owner succession retries are idempotent and do not persist a duplicate transfer', () => {
    const harness = loadIndustryCommands({
        enterprises: [enterprise('enterprise-idempotent')]
    });
    const options = { year: 1910, sourceEventId: 'death:deceased:life-1' };
    const first = harness.commands.resolveOwnerDeath('deceased', 'inherit', 'heir', null, options);
    const savesAfterFirst = harness.saveCalls;
    const second = harness.commands.resolveOwnerDeath('deceased', 'inherit', 'heir', null, options);

    assert.equal(first.success, true);
    assert.equal(second.success, true);
    assert.equal(second.alreadyApplied, true);
    assert.equal(harness.saveCalls, savesAfterFirst);
    assert.equal(harness.records[0].history.filter(item =>
        item && item.sourceEventId === options.sourceEventId
    ).length, 1);
});

test('owner succession retry remains idempotent after the successor later dies', () => {
    const settings = { enterprises: [enterprise('enterprise-heir-later-dies')] };
    const harness = loadIndustryCommands(settings);
    const options = { year: 1910, sourceEventId: 'death:deceased:life-1' };
    const first = harness.commands.resolveOwnerDeath('deceased', 'inherit', 'heir', null, options);
    settings.heirDeceased = true;
    const retry = harness.commands.resolveOwnerDeath('deceased', 'inherit', 'heir', null, options);

    assert.equal(first.success, true);
    assert.equal(retry.success, true);
    assert.equal(retry.alreadyApplied, true);
    assert.equal(harness.saveCalls, 1);
});

test('owner succession can correct its effective year without changing the successor', () => {
    const harness = loadIndustryCommands({
        enterprises: [enterprise('enterprise-corrected')]
    });
    const sourceEventId = 'death:deceased:life-1';
    const first = harness.commands.resolveOwnerDeath(
        'deceased', 'inherit', 'heir', null,
        { year: 1910, sourceEventId }
    );
    const corrected = harness.commands.resolveOwnerDeath(
        'deceased', 'inherit', 'heir', null,
        { year: 1908, sourceEventId }
    );

    assert.equal(first.success, true);
    assert.equal(corrected.success, true);
    assert.equal(corrected.corrected, true);
    assert.equal(harness.records[0].ownerId, 'heir');
    const events = harness.records[0].history.filter(item =>
        item && item.sourceEventId === sourceEventId
    );
    assert.equal(events.length, 1);
    assert.equal(events[0].year, 1908);
});

test('owner succession refuses to backdate across a later ownership event', () => {
    const record = enterprise('enterprise-later-owner-event');
    record.history.push({
        type: 'owner_changed',
        year: 1915,
        previousOwnerType: 'character',
        previousOwnerId: 'other-owner',
        newOwnerType: 'character',
        newOwnerId: 'deceased'
    });
    const harness = loadIndustryCommands({ enterprises: [record] });
    const result = harness.commands.resolveOwnerDeath(
        'deceased', 'inherit', 'heir', null,
        { year: 1910, sourceEventId: 'death:deceased:life-1' }
    );

    assert.equal(result.success, false);
    assert.match(result.reason, /same-year or later enterprise ownership event/i);
    assert.equal(harness.records[0].ownerId, 'deceased');
    assert.equal(harness.saveCalls, 0);
});

test('historical owner succession refuses to post current-state sale proceeds', () => {
    const harness = loadIndustryCommands({
        enterprises: [enterprise('enterprise-historical-sale')],
        household: { id: 'household-a', wealth: 100 }
    });
    const result = harness.commands.resolveOwnerDeath(
        'deceased', 'sell', 'heir', 'household-a',
        { year: 1910, sourceEventId: 'death:deceased:life-1' }
    );

    assert.equal(result.success, false);
    assert.match(result.reason, /historical sale proceeds cannot be posted safely/i);
    assert.equal(harness.records[0].ownerId, 'deceased');
    assert.equal(harness.saveCalls, 0);
});
