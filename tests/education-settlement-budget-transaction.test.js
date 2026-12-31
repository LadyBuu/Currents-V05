'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');

const root = path.join(__dirname, '..');

function loadEducationCommands(options = {}) {
    let institutions = [
        { id: 'school-a', name: 'Public School', locationId: 'town-a', ownershipType: 'public', type: 'town_school', students: [{ studentId: 'student-a' }], taughtRoles: options.taughtRoles || [], curriculum: options.curriculum || [], governmentFunding: 10, lastFunded: 1, reputation: 50 },
        { id: 'school-b', name: 'Private School', locationId: 'town-a', ownershipType: 'private', ownerId: 'house-a', ownerType: 'household', customTuition: 100, students: [{ studentId: 'student-b' }], teachers: [], governmentFunding: 20, lastFunded: 1 },
        { id: 'school-c', locationId: 'town-b', governmentFunding: 30, lastFunded: 1 }
    ];
    let pendingNotifications = 0;
    let publishedNotifications = 0;
    let discardedNotifications = 0;
    let pendingCharacterChanges = 0;
    let publishedCharacterChanges = 0;
    let discardedCharacterChanges = 0;
    let pendingRoleEvents = 0;
    let publishedRoleEvents = 0;
    let discardedRoleEvents = 0;
    let saveCalls = 0;
    let flushPhaseWasCorrect = false;
    let reputationHistoryEntries = 0;
    const character = {
        id: 'student-a',
        education: { 'school-a': { graduated: false } },
        educationHistory: [],
        subjectProgress: { literacy: { level: 15 } },
        isLiterate: false,
        professions: []
    };
    let settlementWealth = 1000;
    let householdWealth = 500;
    let settlementTransferCalls = 0;
    let householdTransferCalls = 0;
    const settlementEvents = [];

    const window = {
        INSTITUTION_TYPES: { TOWN_SCHOOL: { id: 'town_school', baseTuition: 10 } },
        TUITION_DEFAULTS: { defaultTuition: 10, reputationNeutral: 50, reputationModifierMin: 0.5, reputationModifierMax: 1.5 },
        TUITION_TYPE_MULTIPLIERS: { town_school: 1 },
        SettlementQueries: {
            getSettlementSummary() { return { prosperity: 50 }; }
        },
        SettlementCommands: {
            updateWealth(locationId, delta) {
                settlementTransferCalls++;
                if (delta > 0 && options.failSettlementCompensation) {
                    return { success: false, reason: 'Injected settlement compensation rejection.' };
                }
                settlementWealth += delta;
                return { success: true, wealth: settlementWealth };
            }
        },
        SettlementWealthCommands: options.useDatedSettlementWealth ? {
            adjustWealth(locationId, targetDelta, mutationOptions) {
                settlementTransferCalls++;
                const key = mutationOptions && mutationOptions.sourceKey;
                const prior = key && settlementEvents.find(event => event.sourceKey === key);
                const previous = prior ? prior.amount : 0;
                const delta = targetDelta - previous;
                if (delta > 0 && options.failSettlementCompensation) {
                    return { success: false, reason: 'Injected settlement compensation rejection.' };
                }
                settlementWealth += delta;
                if (prior) prior.amount = targetDelta;
                else settlementEvents.push({ sourceKey: key, amount: targetDelta, year: mutationOptions.year });
                return { success: true, delta, wealthAfter: settlementWealth };
            }
        } : null,
        HouseholdState: {
            getHousehold(id) { return id === 'house-a' ? { id, name: 'House A' } : null; }
        },
        HouseholdEconomy: {
            getHouseholdWealth() { return householdWealth; },
            updateHouseholdWealth(id, delta) {
                householdTransferCalls++;
                if (delta < 0 && options.failHouseholdCompensation) {
                    return { success: false, reason: 'Injected household compensation rejection.' };
                }
                householdWealth += delta;
                return { success: true, wealth: householdWealth };
            }
        },
        getCurrentYear: () => 42,
        EducationHistory: {
            recordReputationChanged() { reputationHistoryEntries++; },
            recordStudentGraduated() {
                return options.failGraduationHistory ? null : { id: 'graduation-event' };
            }
        },
        CharacterCommands: {
            completeEducationGraduation(characterId, institutionId, data, historyEntry) {
                if (characterId !== character.id) return { success: false, reason: 'Character missing.' };
                character.education[institutionId] = Object.assign({}, data, { graduated: true });
                character.educationHistory.push(historyEntry);
                pendingCharacterChanges++;
                return { success: true };
            },
            updateSubjectProgressBatch(characterId, updates) {
                if (options.failProgressBatch) return { success: false, reason: 'Injected progress batch failure.' };
                if (characterId !== character.id) return { success: false, reason: 'Character missing.' };
                updates.forEach(update => {
                    character.subjectProgress[update.key] = Object.assign(
                        {}, character.subjectProgress[update.key], update.patch
                    );
                });
                pendingCharacterChanges++;
                return { success: true, updated: updates.length };
            },
            // Keep these transaction-focused tests isolated from the separate
            // literacy progression side effect added to graduation.
            getEducationRecords() { return [{ graduated: true }]; },
            getSubjectProgress() { return { level: 15 }; }
        },
        EducationState: {
            isHydrated: () => true,
            _transactionSnapshotInstitution(id) {
                const institution = institutions.find(item => item.id === id);
                return institution ? JSON.parse(JSON.stringify(institution)) : null;
            },
            _transactionRestoreInstitution(snapshot) {
                if (options.failRestore) return { success: false, reason: 'Injected Education restore failure.' };
                const index = institutions.findIndex(item => item.id === snapshot.id);
                if (index < 0) return { success: false, reason: 'Institution missing.' };
                institutions[index] = JSON.parse(JSON.stringify(snapshot));
                pendingNotifications++;
                return { success: true };
            },
            _getInstitutionCanonical(id) {
                return institutions.find(item => item.id === id) || null;
            },
            _getAllInstitutionsCanonical() {
                return institutions.slice();
            },
            getInstitutionsByLocation(locationId) {
                return institutions
                    .filter(item => item.locationId === locationId)
                    .map(item => JSON.parse(JSON.stringify(item)));
            },
            _transactionSnapshotInstitutionState() {
                return JSON.parse(JSON.stringify(institutions));
            },
            _transactionRestoreInstitutionState(snapshot) {
                if (options.failRestore) {
                    return { success: false, reason: 'Injected Education restore failure.' };
                }
                institutions = JSON.parse(JSON.stringify(snapshot));
                return { success: true };
            },
            _transactionDiscardNotifications() {
                pendingNotifications = 0;
                discardedNotifications++;
            },
            _transactionFlushNotifications() {
                flushPhaseWasCorrect =
                    window.CrossDomainTransaction.isActive() === false &&
                    window.CrossDomainTransaction.isAfterCommit() === true;
                publishedNotifications += pendingNotifications;
                pendingNotifications = 0;
            },
            _updateInstitution(id, patch) {
                if (id === options.failUpdateId ||
                    (id === 'school-a' && options.failReputationUpdate &&
                     Object.prototype.hasOwnProperty.call(patch, 'reputation'))) return null;
                const index = institutions.findIndex(item => item.id === id);
                if (index < 0) return null;
                institutions[index] = Object.assign({}, institutions[index], patch);
                pendingNotifications++;
                return JSON.parse(JSON.stringify(institutions[index]));
            }
        }
    };

    window.CharacterState = {
        _transactionSnapshotCharacter(id) {
            return id === character.id ? JSON.parse(JSON.stringify(character)) : null;
        },
        _transactionRestoreCharacter(snapshot) {
            if (options.failCharacterRestore) return { success: false, reason: 'Injected Character restore failure.' };
            Object.keys(character).forEach(key => delete character[key]);
            Object.assign(character, JSON.parse(JSON.stringify(snapshot)));
            pendingCharacterChanges++;
            return { success: true };
        },
        _transactionDiscardChanges() {
            pendingCharacterChanges = 0;
            discardedCharacterChanges++;
        },
        _transactionFlushChanges() {
            flushPhaseWasCorrect =
                window.CrossDomainTransaction.isActive() === false &&
                window.CrossDomainTransaction.isAfterCommit() === true;
            publishedCharacterChanges += pendingCharacterChanges;
            pendingCharacterChanges = 0;
        }
    };
    window.EducationRules = {
        progressKeyFor(item) { return item.id; }
    };
    window.RoleState = {
        getRole(id) { return id === 'role-a' ? { id: id, name: 'Graduate Role' } : null; }
    };
    window.RoleCommands = {
        assignRoleToCharacter(characterId, roleId) {
            if (options.failRoleGrant) return { success: false, reason: 'Injected role grant failure.' };
            character.professions.push({ id: roleId });
            pendingRoleEvents++;
            pendingCharacterChanges++;
            return { success: true };
        },
        removeRoleFromCharacter(characterId, roleId) {
            character.professions = character.professions.filter(item => item.id !== roleId);
            pendingRoleEvents++;
            pendingCharacterChanges++;
            return { success: true };
        },
        _transactionDiscardEvents() { pendingRoleEvents = 0; discardedRoleEvents++; },
        _transactionFlushEvents() { publishedRoleEvents += pendingRoleEvents; pendingRoleEvents = 0; }
    };
    window.saveMasterData = function () {
        saveCalls++;
        return options.failPersist ? false : true;
    };

    const context = { window, module: { exports: {} }, console, getCurrentYear: () => 42 };
    const coordinator = fs.readFileSync(
        path.join(root, 'js/core/cross-domain-transaction.js'), 'utf8'
    );
    const commands = fs.readFileSync(
        path.join(root, 'js/education/education-commands.js'), 'utf8'
    );
    vm.runInNewContext(coordinator, context, { filename: 'cross-domain-transaction.js' });
    vm.runInNewContext(commands, context, { filename: 'education-commands.js' });

    return {
        commands: window.EducationCommands,
        get institutions() { return JSON.parse(JSON.stringify(institutions)); },
        get publishedNotifications() { return publishedNotifications; },
        get discardedNotifications() { return discardedNotifications; },
        get publishedCharacterChanges() { return publishedCharacterChanges; },
        get discardedCharacterChanges() { return discardedCharacterChanges; },
        get publishedRoleEvents() { return publishedRoleEvents; },
        get discardedRoleEvents() { return discardedRoleEvents; },
        get saveCalls() { return saveCalls; },
        get character() { return JSON.parse(JSON.stringify(character)); },
        get flushPhaseWasCorrect() { return flushPhaseWasCorrect; },
        get reputationHistoryEntries() { return reputationHistoryEntries; },
        get settlementWealth() { return settlementWealth; },
        get householdWealth() { return householdWealth; },
        get settlementTransferCalls() { return settlementTransferCalls; },
        get householdTransferCalls() { return householdTransferCalls; },
        get settlementEvents() { return JSON.parse(JSON.stringify(settlementEvents)); },
        setPublicStudentCount(count) { institutions[0].students = Array.from({ length: count }, (_, index) => ({ studentId: 'student-' + index })); }
    };
}

test('settlement education budget updates all matching institutions and flushes after commit', () => {
    const harness = loadEducationCommands();

    const result = harness.commands.receiveSettlementBudget('town-a', 120, 42);

    assert.equal(result.success, true);
    assert.equal(result.institutions, 2);
    assert.equal(result.perInstitution, 60);
    assert.deepEqual(
        harness.institutions.filter(item => item.locationId === 'town-a')
            .map(item => [item.governmentFunding, item.governmentFundingYear, item.lastFunded]),
        [[60, 42, 42], [60, 42, 42]]
    );
    assert.equal(harness.institutions.find(item => item.id === 'school-c').governmentFunding, 30);
    assert.equal(harness.publishedNotifications, 2);
    assert.equal(harness.discardedNotifications, 0);
    assert.equal(harness.flushPhaseWasCorrect, true);
    assert.equal(harness.saveCalls, 1, 'the budget stage persists inside its transaction');
});

test('settlement education budget rolls back earlier institutions when a later update fails', () => {
    const harness = loadEducationCommands({ failUpdateId: 'school-b' });

    const result = harness.commands.receiveSettlementBudget('town-a', 120, 42);

    assert.equal(result.success, false);
    assert.equal(result.rolledBack, true);
    assert.deepEqual(
        harness.institutions.map(item => [item.id, item.governmentFunding, item.lastFunded]),
        [['school-a', 10, 1], ['school-b', 20, 1], ['school-c', 30, 1]]
    );
    assert.equal(harness.publishedNotifications, 0);
    assert.equal(harness.discardedNotifications, 1);
    assert.equal(harness.saveCalls, 0, 'a rejected budget stage never reaches persistence');
});

test('settlement education budget reports rollback failure honestly', () => {
    const harness = loadEducationCommands({
        failUpdateId: 'school-b',
        failRestore: true
    });

    const result = harness.commands.receiveSettlementBudget('town-a', 120, 42);

    assert.equal(result.success, false);
    assert.equal(result.rolledBack, false);
    assert.equal(result.transactionCode, 'ROLLBACK_FAILED');
    assert.ok(result.rollbackErrors.length > 0);
    assert.equal(harness.publishedNotifications, 0);
});

test('settlement education budget reports persistence and compensation failure honestly', () => {
    const harness = loadEducationCommands({ failPersist: true });

    const result = harness.commands.receiveSettlementBudget('town-a', 120, 42);

    assert.equal(result.success, false);
    assert.equal(result.rolledBack, false);
    assert.equal(result.transactionCode, 'ROLLBACK_FAILED');
    assert.ok(result.rollbackErrors.some(error => error.participant === 'persistence'));
    assert.deepEqual(
        harness.institutions.map(item => [item.id, item.governmentFunding, item.lastFunded]),
        [['school-a', 10, 1], ['school-b', 20, 1], ['school-c', 30, 1]]
    );
    assert.equal(harness.saveCalls, 2);
    assert.equal(harness.publishedNotifications, 0);
});

test('settlement education budget rejects invalid totals before mutation', () => {
    const harness = loadEducationCommands();

    const result = harness.commands.receiveSettlementBudget('town-a', -10, 42);

    assert.equal(result.success, false);
    assert.match(result.reason, /finite, non-negative number/i);
    assert.deepEqual(
        harness.institutions.map(item => item.governmentFunding),
        [10, 20, 30]
    );
    assert.equal(harness.publishedNotifications, 0);
});


test('public school funding reverses the settlement debit when the funding record cannot persist', () => {
    const harness = loadEducationCommands({ failPersist: true });

    const result = harness.commands.applyGovernmentFunding('school-a', 42);

    assert.equal(result.success, false);
    assert.equal(result.compensationSucceeded, true);
    assert.equal(harness.settlementWealth, 1000);
    assert.equal(harness.institutions[0].governmentFunding, 10);
    assert.equal((harness.institutions[0].governmentFundingHistory || []).length, 0);
});

test('public school funding reports an unconfirmed settlement compensation after persistence failure', () => {
    const harness = loadEducationCommands({
        failPersist: true,
        failSettlementCompensation: true
    });

    const result = harness.commands.applyGovernmentFunding('school-a', 42);

    assert.equal(result.success, false);
    assert.equal(result.partial, true);
    assert.equal(result.compensationSucceeded, false);
    assert.equal(harness.settlementWealth, 992, 'the eight-unit funding debit remains when compensation is rejected');
});

test('private school profit reverses the owner transfer when the profit record cannot persist', () => {
    const harness = loadEducationCommands({ failPersist: true });

    const result = harness.commands.processPrivateSchoolProfit('school-b', 42);

    assert.equal(result.success, false);
    assert.equal(result.compensationSucceeded, true);
    assert.equal(harness.householdWealth, 500);
    assert.equal((harness.institutions[1].profitHistory || []).length, 0);
});

test('private school profit reports an unconfirmed owner compensation after persistence failure', () => {
    const harness = loadEducationCommands({
        failPersist: true,
        failHouseholdCompensation: true
    });

    const result = harness.commands.processPrivateSchoolProfit('school-b', 42);

    assert.equal(result.success, false);
    assert.equal(result.partial, true);
    assert.equal(result.compensationSucceeded, false);
    assert.ok(harness.householdWealth > 500);
});

test('annual school finance aggregation preserves unresolved compensation details', () => {
    const harness = loadEducationCommands({
        failPersist: true,
        failSettlementCompensation: true
    });

    const result = harness.commands.processAllSchoolFinances(42);
    const publicFailure = result.errors.find(error => error.institutionId === 'school-a');

    assert.ok(publicFailure);
    assert.equal(publicFailure.partial, true);
    assert.equal(publicFailure.compensationSucceeded, false);
});

test('institution reputation failure does not create a reputation history entry', () => {
    const harness = loadEducationCommands({ failUpdateId: 'school-a' });

    const result = harness.commands.updateReputation('school-a', 10);

    assert.equal(result.success, false);
    assert.match(result.reason, /failed to update institution reputation/i);
    assert.equal(harness.institutions[0].reputation, 50);
    assert.equal(harness.reputationHistoryEntries, 0);
});

test('institution reputation history is recorded only after the state write succeeds', () => {
    const harness = loadEducationCommands();

    const result = harness.commands.updateReputation('school-a', 10);

    assert.equal(result.success, true);
    assert.equal(harness.institutions[0].reputation, 60);
    assert.equal(harness.reputationHistoryEntries, 1);
});


test('public school funding reports a rejected settlement compensation', () => {
    const harness = loadEducationCommands({
        failUpdateId: 'school-a',
        failSettlementCompensation: true
    });

    const result = harness.commands.applyGovernmentFunding('school-a', 42);

    assert.equal(result.success, false);
    assert.equal(result.compensationSucceeded, false);
    assert.match(result.reason, /settlement rollback was rejected/i);
    assert.equal(harness.settlementTransferCalls, 2);
    assert.equal(harness.settlementWealth, 992);
});

test('public school funding reports successful settlement compensation', () => {
    const harness = loadEducationCommands({ failUpdateId: 'school-a' });

    const result = harness.commands.applyGovernmentFunding('school-a', 42);

    assert.equal(result.success, false);
    assert.equal(result.compensationSucceeded, true);
    assert.equal(harness.settlementTransferCalls, 2);
    assert.equal(harness.settlementWealth, 1000);
});

test('private school profit reports a rejected household compensation', () => {
    const harness = loadEducationCommands({
        failUpdateId: 'school-b',
        failHouseholdCompensation: true
    });

    const result = harness.commands.processPrivateSchoolProfit('school-b', 42);

    assert.equal(result.success, false);
    assert.equal(result.compensationSucceeded, false);
    assert.match(result.reason, /household rollback was rejected/i);
    assert.equal(harness.householdTransferCalls, 2);
    assert.ok(harness.householdWealth > 500);
});

test('private school profit reports successful household compensation', () => {
    const harness = loadEducationCommands({ failUpdateId: 'school-b' });

    const result = harness.commands.processPrivateSchoolProfit('school-b', 42);

    assert.equal(result.success, false);
    assert.equal(result.compensationSucceeded, true);
    assert.equal(harness.householdTransferCalls, 2);
    assert.equal(harness.householdWealth, 500);
});


test('graduation history failure rolls back institution and character changes', () => {
    const harness = loadEducationCommands({ failGraduationHistory: true });

    const result = harness.commands.graduateStudent('school-a', 'student-a', 42);

    assert.equal(result.success, false);
    assert.equal(result.rolledBack, true);
    assert.match(result.reason, /history event was not recorded/i);
    assert.equal(harness.institutions[0].students.length, 1);
    assert.equal((harness.institutions[0].graduates || []).length, 0);
    assert.equal(harness.character.education['school-a'].graduated, false);
    assert.equal(harness.character.educationHistory.length, 0);
    assert.equal(harness.publishedNotifications, 0);
    assert.equal(harness.publishedCharacterChanges, 0);
    assert.equal(harness.discardedNotifications, 1);
    assert.equal(harness.discardedCharacterChanges, 1);
    assert.equal(harness.saveCalls, 0, 'a failed apply never reaches durable persistence');
});

test('graduation reputation failure rolls back the completed graduation and character history', () => {
    const harness = loadEducationCommands({ failReputationUpdate: true });

    const result = harness.commands.graduateStudent('school-a', 'student-a', 42);

    assert.equal(result.success, false);
    assert.equal(result.rolledBack, true);
    assert.match(result.reason, /reputation update failed/i);
    assert.equal(harness.institutions[0].students.length, 1);
    assert.equal((harness.institutions[0].graduates || []).length, 0);
    assert.equal(harness.character.education['school-a'].graduated, false);
    assert.equal(harness.character.educationHistory.length, 0);
    assert.equal(harness.publishedNotifications, 0);
    assert.equal(harness.publishedCharacterChanges, 0);
    assert.equal(harness.discardedNotifications, 1);
    assert.equal(harness.discardedCharacterChanges, 1);
});

test('graduation role-grant failure leaves the student enrolled and publishes no role event', () => {
    const harness = loadEducationCommands({
        taughtRoles: ['role-a'],
        failRoleGrant: true
    });

    const result = harness.commands.graduateStudent('school-a', 'student-a', 42);

    assert.equal(result.success, false);
    assert.equal(result.rolledBack, true);
    assert.match(result.reason, /role grant failed/i);
    assert.equal(harness.institutions[0].students.length, 1);
    assert.equal((harness.institutions[0].graduates || []).length, 0);
    assert.equal(harness.character.professions.length, 0);
    assert.equal(harness.publishedRoleEvents, 0);
    assert.equal(harness.discardedRoleEvents, 1);
    assert.equal(harness.saveCalls, 0);
});

test('graduation curriculum batch failure restores earlier graduation writes', () => {
    const harness = loadEducationCommands({
        curriculum: [{ id: 'maths', name: 'Mathematics' }],
        failProgressBatch: true
    });

    const result = harness.commands.graduateStudent('school-a', 'student-a', 42);

    assert.equal(result.success, false);
    assert.equal(result.rolledBack, true);
    assert.match(result.reason, /proficiency cap failed/i);
    assert.equal(harness.institutions[0].students.length, 1);
    assert.equal((harness.institutions[0].graduates || []).length, 0);
    assert.equal(harness.character.education['school-a'].graduated, false);
    assert.equal(harness.character.educationHistory.length, 0);
    assert.equal(harness.publishedNotifications, 0);
    assert.equal(harness.publishedCharacterChanges, 0);
    assert.equal(harness.saveCalls, 0);
});

test('successful graduation persists once and publishes staged notifications after commit', () => {
    const harness = loadEducationCommands();

    const result = harness.commands.graduateStudent('school-a', 'student-a', 42);

    assert.equal(result.success, true);
    assert.equal(result.historyRecorded, true);
    assert.equal(result.reputationUpdate.success, true);
    assert.equal(result.warnings.length, 0);
    assert.equal(harness.institutions[0].students.length, 0);
    assert.equal(harness.institutions[0].graduates.length, 1);
    assert.equal(harness.character.education['school-a'].graduated, true);
    assert.equal(harness.character.educationHistory.length, 1);
    assert.ok(harness.publishedNotifications > 0);
    assert.equal(harness.publishedCharacterChanges, 1);
    assert.equal(harness.discardedNotifications, 0);
    assert.equal(harness.discardedCharacterChanges, 0);
    assert.equal(harness.saveCalls, 1);
    assert.equal(harness.flushPhaseWasCorrect, true);
});

test('graduation persistence failure restores institution and character state', () => {
    const harness = loadEducationCommands({ failPersist: true });

    const result = harness.commands.graduateStudent('school-a', 'student-a', 42);

    assert.equal(result.success, false);
    assert.equal(result.rolledBack, false,
        'the in-memory rollback succeeded but the failed compensating save cannot prove durable restoration');
    assert.equal(result.transactionCode, 'ROLLBACK_FAILED');
    assert.ok(result.rollbackErrors.some(error => error.participant === 'persistence'));
    assert.equal(harness.institutions[0].students.length, 1);
    assert.equal((harness.institutions[0].graduates || []).length, 0);
    assert.equal(harness.character.education['school-a'].graduated, false);
    assert.equal(harness.character.educationHistory.length, 0);
    assert.equal(harness.saveCalls, 2, 'the coordinator persists the restored state after a failed save');
    assert.equal(harness.publishedNotifications, 0);
    assert.equal(harness.publishedCharacterChanges, 0);
});



test('public school annual funding replaces the prior treasury debit when student count changes', () => {
    const harness = loadEducationCommands({ useDatedSettlementWealth: true });
    const first = harness.commands.applyGovernmentFunding('school-a', 42);
    assert.equal(first.success, true);
    assert.equal(first.funding, 8);
    assert.equal(harness.settlementWealth, 992);

    harness.setPublicStudentCount(2);
    const corrected = harness.commands.applyGovernmentFunding('school-a', 42);

    assert.equal(corrected.success, true, JSON.stringify(corrected));
    assert.equal(corrected.funding, 16);
    assert.equal(harness.settlementWealth, 984,
        'only the additional eight units should be debited');
    assert.equal(harness.institutions[0].governmentFundingHistory.length, 1);
    assert.equal(harness.institutions[0].governmentFundingHistory[0].amount, 16);
    assert.equal(harness.settlementEvents.length, 1);
    assert.equal(harness.settlementEvents[0].amount, -16);
    assert.equal(harness.settlementEvents[0].sourceKey,
        'annual-public-school-funding:school-a:42');
});
