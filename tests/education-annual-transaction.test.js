const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');

const root = path.join(__dirname, '..');

function loadTuitionHarness(options = {}) {
    const studentRecord = {
        studentId: 'student-a',
        enrollmentYear: options.enrollmentYear === undefined ? 40 : options.enrollmentYear,
        graduated: options.graduated === true,
        graduationYear: options.graduationYear === undefined ? null : options.graduationYear,
        withdrawn: options.withdrawn === true,
        withdrawalYear: options.withdrawalYear === undefined ? null : options.withdrawalYear,
        tuitionWaived: options.tuitionWaived === true,
        tuitionPayments: options.priorPayment ? [Object.assign({}, options.priorPayment)] : [],
        tuitionPaid: options.priorPayment ? options.priorPayment.amount : 0
    };
    let institution = {
        id: 'school-a',
        name: 'Private School',
        type: 'town_school',
        ownershipType: 'private',
        ownerId: options.schoolOwnerId || null,
        ownerType: options.schoolOwnerId ? 'household' : null,
        profitHistory: [],
        teachers: [],
        customTuition: 100,
        tuitionPolicyHistory: options.tuitionPolicyHistory || [],
        students: options.activeStudentRecord ? [Object.assign({}, options.activeStudentRecord)] :
            (options.graduateRoster ? [] : [studentRecord]),
        graduates: options.graduateRecords || (options.graduateRoster ? [studentRecord] : [])
    };
    const priorPayment = options.priorPayment || null;
    const priorSourceKey = priorPayment
        ? priorPayment.sourceKey || 'annual-tuition:school-a:student-a:42'
        : null;
    let household = {
        id: 'house-a',
        wealth: 500 - (priorPayment ? priorPayment.amount : 0),
        economy: {
            tuitionExpenses: priorPayment ? priorPayment.amount : 0,
            tuitionExpensesHistory: priorPayment ? [{
                year: 42,
                institutionId: 'school-a',
                studentId: 'student-a',
                amount: priorPayment.amount,
                settled: true,
                sourceKey: priorSourceKey
            }] : [],
            transactions: []
        }
    };
    let saveCalls = 0;
    let householdWrites = 0;
    let educationWrites = 0;
    let pendingHouseholdEvents = 0;
    let publishedHouseholdEvents = 0;
    let discardedHouseholdEvents = 0;
    let pendingEducationEvents = 0;
    let publishedEducationEvents = 0;
    let discardedEducationEvents = 0;

    const window = {
        INSTITUTION_TYPES: { TOWN_SCHOOL: { id: 'town_school', baseTuition: 10 } },
        TUITION_DEFAULTS: { defaultTuition: 10 },
        TUITION_TYPE_MULTIPLIERS: { town_school: 1 },
        getCurrentYear: () => 42,
        isValidYear: year => Number.isInteger(year) && year >= -10000 && year <= 9999,
        CharacterQueries: {
            getCharacterAtYear: id => options.characterProjection ||
                (id === 'student-a'
                    ? { id, name: 'Student A', isDeceased: false, isDeleted: false }
                    : null)
        },
        getCharacterById: id => id === 'student-a' ? { id, name: 'Student A' } : null,
        getCharacterHousehold: id => id === 'student-a' ? { id: 'house-a' } : null,
        HouseholdState: {
            _internal: {
                transactionSnapshotHousehold(id) {
                    return id === household.id ? { householdId: id, record: JSON.parse(JSON.stringify(household)) } : null;
                },
                transactionRestoreHousehold(snapshot) {
                    if (options.failHouseholdRestore) {
                        return { success: false, reason: 'Injected household restore failure.' };
                    }
                    household = JSON.parse(JSON.stringify(snapshot.record));
                    return true;
                }
            }
        },
        HouseholdCommands: {
            _transactionFlushSideEffects() {
                publishedHouseholdEvents += pendingHouseholdEvents;
                pendingHouseholdEvents = 0;
                return { success: true };
            },
            _transactionDiscardSideEffects() {
                discardedHouseholdEvents += pendingHouseholdEvents;
                pendingHouseholdEvents = 0;
                return { success: true };
            }
        },
        HouseholdEconomy: {
            getHouseholdWealth() { return household.wealth; },
            receiveSchoolProfit(id, amount, institutionId, year, mutationOptions) {
                const sourceKey = mutationOptions && mutationOptions.sourceKey;
                const history = household.economy.schoolProfitHistory || (household.economy.schoolProfitHistory = []);
                const prior = history.find(entry => entry.sourceKey === sourceKey);
                const delta = amount - (prior ? prior.amount : 0);
                household.wealth += delta;
                household.economy.schoolProfits = (household.economy.schoolProfits || 0) + delta;
                if (prior) prior.amount = amount;
                else history.push({ year, institutionId, amount, sourceKey });
                return { success: true };
            },
            trackTuitionExpense(id, amount, institutionId, studentId, year, mutationOptions) {
                householdWrites++;
                pendingHouseholdEvents++;
                const sourceKey = mutationOptions && mutationOptions.sourceKey;
                const prior = sourceKey
                    ? household.economy.tuitionExpensesHistory.find(entry => entry.sourceKey === sourceKey)
                    : null;
                const delta = amount - (prior ? prior.amount : 0);
                household.wealth -= delta;
                household.economy.tuitionExpenses += delta;
                if (prior) {
                    prior.amount = amount;
                    prior.timestamp = Date.now();
                } else {
                    household.economy.tuitionExpensesHistory.push({
                        year, institutionId, studentId, amount, settled: true, sourceKey
                    });
                }
                return { success: true, skippedPersist: mutationOptions.skipPersist === true };
            }
        },
        EducationState: {
            _getInstitutionCanonical(id) {
                return id === institution.id ? institution : null;
            },
            _transactionSnapshotInstitution(id) {
                return id === institution.id ? JSON.parse(JSON.stringify(institution)) : null;
            },
            _transactionDiscardNotifications() {
                discardedEducationEvents += pendingEducationEvents;
                pendingEducationEvents = 0;
            },
            _transactionFlushNotifications() {
                publishedEducationEvents += pendingEducationEvents;
                pendingEducationEvents = 0;
            },
            _transactionRestoreInstitution(snapshot) {
                if (options.failEducationRestore) {
                    return { success: false, reason: 'Injected institution restore failure.' };
                }
                institution = JSON.parse(JSON.stringify(snapshot));
                return { success: true };
            },
            _updateInstitution(id, patch) {
                if (options.failInstitutionUpdate) return null;
                if (id !== institution.id) return null;
                institution = Object.assign({}, institution, patch);
                educationWrites++;
                pendingEducationEvents++;
                return institution;
            }
        },
        saveMasterData() {
            saveCalls++;
            return options.failPersist !== true;
        }
    };

    const context = { window, module: { exports: {} }, console, Date, getCurrentYear: () => 42 };
    for (const file of [
        'js/core/cross-domain-transaction.js',
        'js/education/education-commands.js'
    ]) {
        vm.runInNewContext(fs.readFileSync(path.join(root, file), 'utf8'), context, {
            filename: file
        });
    }

    return {
        commands: window.EducationCommands,
        get institution() { return JSON.parse(JSON.stringify(institution)); },
        get household() { return JSON.parse(JSON.stringify(household)); },
        get saveCalls() { return saveCalls; },
        get householdWrites() { return householdWrites; },
        get educationWrites() { return educationWrites; },
        get publishedHouseholdEvents() { return publishedHouseholdEvents; },
        get discardedHouseholdEvents() { return discardedHouseholdEvents; },
        get publishedEducationEvents() { return publishedEducationEvents; },
        get discardedEducationEvents() { return discardedEducationEvents; },
        setTuition(amount) { institution.customTuition = amount; }
    };
}

test('annual tuition debits the household and records payment in one durable transaction', () => {
    const harness = loadTuitionHarness();

    const result = harness.commands.chargeAnnualTuition('school-a', 'student-a', 42);

    assert.equal(result.success, true, JSON.stringify(result));
    assert.equal(result.amount, 100);
    assert.equal(harness.household.wealth, 400);
    assert.equal(harness.household.economy.tuitionExpensesHistory[0].sourceKey,
        'annual-tuition:school-a:student-a:42');
    assert.equal(harness.household.economy.tuitionExpenses, 100);
    assert.equal(harness.institution.students[0].tuitionPayments.length, 1);
    assert.equal(harness.institution.students[0].tuitionPaid, 100);
    assert.equal(harness.saveCalls, 1);
    assert.equal(harness.publishedHouseholdEvents, 1);
    assert.equal(harness.publishedEducationEvents, 1);
    assert.equal(harness.discardedHouseholdEvents, 0);
    assert.equal(harness.discardedEducationEvents, 0);

    const repeated = harness.commands.chargeAnnualTuition('school-a', 'student-a', 42);
    assert.equal(repeated.success, true);
    assert.equal(repeated.alreadyPaid, true);
    assert.equal(harness.household.wealth, 400);
    assert.equal(harness.saveCalls, 1);
});

test('annual tuition uses selected-year institution policy instead of stale enrollment waiver snapshot', () => {
    const harness = loadTuitionHarness({
        tuitionWaived: true,
        tuitionPolicyHistory: [
            {
                year: 40,
                ownershipType: 'public',
                waiveTuition: true,
                type: 'town_school',
                reputation: 0,
                customTuition: 0,
                tuitionPerYear: 0
            },
            {
                year: 41,
                ownershipType: 'private',
                waiveTuition: false,
                type: 'town_school',
                reputation: 0,
                customTuition: 100,
                tuitionPerYear: 100
            }
        ]
    });

    const result = harness.commands.chargeAnnualTuition('school-a', 'student-a', 41, {
        household: { id: 'house-a' },
        availableWealth: 500
    });

    assert.equal(result.success, true, JSON.stringify(result));
    assert.equal(result.amount, 100);
    assert.equal(harness.household.wealth, 400);
    assert.equal(harness.institution.students[0].tuitionPayments[0].year, 41);
    assert.equal(harness.institution.students[0].tuitionPaid, 100);
});

test('annual tuition policy history supports BCE and year-zero transitions', () => {
    const harness = loadTuitionHarness({
        enrollmentYear: -1,
        tuitionWaived: true,
        tuitionPolicyHistory: [
            {
                year: -1,
                ownershipType: 'public',
                waiveTuition: true,
                type: 'town_school',
                reputation: 0,
                customTuition: 0,
                tuitionPerYear: 0
            },
            {
                year: 0,
                ownershipType: 'private',
                waiveTuition: false,
                type: 'town_school',
                reputation: 0,
                customTuition: 100,
                tuitionPerYear: 100
            }
        ]
    });

    const result = harness.commands.chargeAnnualTuition('school-a', 'student-a', 0, {
        household: { id: 'house-a' },
        availableWealth: 500
    });

    assert.equal(result.success, true, JSON.stringify(result));
    assert.equal(result.amount, 100);
    assert.equal(harness.household.wealth, 400);
    assert.equal(harness.institution.students[0].tuitionPayments[0].year, 0);
});

test('annual tuition can stage in-memory changes without taking ownership of persistence', () => {
    const harness = loadTuitionHarness();

    const result = harness.commands.chargeAnnualTuition(
        'school-a', 'student-a', 42, { persist: false }
    );

    assert.equal(result.success, true);
    assert.equal(harness.household.wealth, 400);
    assert.equal(harness.institution.students[0].tuitionPayments.length, 1);
    assert.equal(harness.saveCalls, 0);
});

test('annual tuition restores the household when the institution payment record fails', () => {
    const harness = loadTuitionHarness({ failInstitutionUpdate: true });

    const result = harness.commands.chargeAnnualTuition('school-a', 'student-a', 42);

    assert.equal(result.success, false);
    assert.equal(result.rolledBack, true);
    assert.equal(harness.household.wealth, 500);
    assert.equal(harness.household.economy.tuitionExpenses, 0);
    assert.equal(harness.institution.students[0].tuitionPayments.length, 0);
    assert.equal(harness.saveCalls, 0);
    assert.equal(harness.publishedHouseholdEvents, 0);
    assert.equal(harness.publishedEducationEvents, 0);
    assert.equal(harness.discardedHouseholdEvents, 1);
    assert.equal(harness.discardedEducationEvents, 0,
        'the failed institution write did not queue an Education notification');
});

test('annual tuition does not claim rollback when household restoration fails', () => {
    const harness = loadTuitionHarness({
        failInstitutionUpdate: true,
        failHouseholdRestore: true
    });

    const result = harness.commands.chargeAnnualTuition('school-a', 'student-a', 42);

    assert.equal(result.success, false);
    assert.equal(result.rolledBack, false);
    assert.equal(result.partial, true);
    assert.ok(result.rollbackErrors.some(error => error.participant === 'tuition-household'));
    assert.equal(harness.household.wealth, 400);
});

test('annual tuition persistence failure restores both domains and reports failed compensation', () => {
    const harness = loadTuitionHarness({ failPersist: true });

    const result = harness.commands.chargeAnnualTuition('school-a', 'student-a', 42);

    assert.equal(result.success, false);
    assert.equal(result.rolledBack, false);
    assert.equal(result.partial, true);
    assert.ok(result.rollbackErrors.some(error => error.participant === 'persistence'));
    assert.equal(harness.household.wealth, 500);
    assert.equal(harness.institution.students[0].tuitionPayments.length, 0);
    assert.equal(harness.saveCalls, 2);
    assert.equal(harness.publishedHouseholdEvents, 0);
    assert.equal(harness.publishedEducationEvents, 0);
});

test('annual pipeline passes persistence ownership into every Education stage', () => {
    const source = fs.readFileSync(path.join(root, 'js/education/education-annual.js'), 'utf8');
    assert.match(source, /function _advanceStudentYear\(studentRecord, institution, currentYear, shouldPersist\)/);
    assert.match(source, /persist: shouldPersist === true \? function \(\)/);
    assert.match(source, /chargeAnnualTuition\([\s\S]*?\{ persist: shouldPersist \}/);
    assert.match(source, /graduateStudent\([\s\S]*?\{ persist: shouldPersist \}/);
    assert.match(source, /_stepBudgetAllocation\(currentYear, results, shouldPersist\)/);
    assert.match(source, /receiveSettlementBudget\([\s\S]*?\{ persist: shouldPersist !== false \}/);
    assert.match(source, /if \(shouldPersist && !results\.persistenceBlocked\)/);
    assert.match(source, /Final flush skipped because an earlier stage could not confirm rollback/);
    assert.match(source, /School finance stage was skipped because it requires durable persistence/);
    assert.equal((source.match(/if \(shouldPersist && !results\.persistenceBlocked\)/g) || []).length, 2);
    assert.match(source, /Final institution flush skipped because an earlier stage could not confirm rollback/);
});



test('annual tuition replaces a changed same-year amount instead of charging twice', () => {
    const harness = loadTuitionHarness();
    const first = harness.commands.chargeAnnualTuition('school-a', 'student-a', 42);
    assert.equal(first.success, true);
    assert.equal(harness.household.wealth, 400);

    harness.setTuition(150);
    const corrected = harness.commands.chargeAnnualTuition('school-a', 'student-a', 42);

    assert.equal(corrected.success, true, JSON.stringify(corrected));
    assert.equal(corrected.amount, 150);
    assert.equal(harness.household.wealth, 350,
        'only the 50 increase should be debited after the original 100 payment');
    assert.equal(harness.household.economy.tuitionExpenses, 150);
    assert.equal(harness.household.economy.tuitionExpensesHistory.length, 1);
    assert.equal(harness.household.economy.tuitionExpensesHistory[0].amount, 150);
    assert.equal(harness.institution.students[0].tuitionPayments.length, 1);
    assert.equal(harness.institution.students[0].tuitionPayments[0].amount, 150);
    assert.equal(harness.institution.students[0].tuitionPaid, 150);
    assert.equal(harness.saveCalls, 2);
});

test('annual tuition refunds a same-year decrease and keeps one payment record', () => {
    const harness = loadTuitionHarness();
    harness.commands.chargeAnnualTuition('school-a', 'student-a', 42);
    harness.setTuition(60);

    const corrected = harness.commands.chargeAnnualTuition('school-a', 'student-a', 42);

    assert.equal(corrected.success, true, JSON.stringify(corrected));
    assert.equal(harness.household.wealth, 440,
        'the 40 decrease should be refunded rather than retaining the original 100 debit');
    assert.equal(harness.household.economy.tuitionExpenses, 60);
    assert.equal(harness.household.economy.tuitionExpensesHistory.length, 1);
    assert.equal(harness.institution.students[0].tuitionPayments.length, 1);
    assert.equal(harness.institution.students[0].tuitionPaid, 60);
});


test('annual tuition uses one stable source key across household and institution records', () => {
    const commands = fs.readFileSync(path.join(root, 'js/education/education-commands.js'), 'utf8');
    const educationStart = commands.indexOf('function chargeAnnualTuition');
    const educationEnd = commands.indexOf('function updateTuition', educationStart);
    const annualCharge = commands.slice(educationStart, educationEnd);
    assert.match(annualCharge, /sourceKey: 'annual-tuition:' \+ context\.institutionId/);
    assert.match(annualCharge, /expectedPriorAmount: prior \? prior\.amount : 0/);
    assert.match(annualCharge, /prior\.householdId !== household\.id/);
    assert.match(annualCharge, /prior \? prior\.amount : 0/);
    assert.match(annualCharge, /updatedPayments\[priorIndex\] = replacementPayment/);

    const economy = fs.readFileSync(path.join(root, 'js/households/household-economy.js'), 'utf8');
    const householdStart = economy.indexOf('function trackTuitionExpense');
    const householdEnd = economy.indexOf('function getTuitionExpenses', householdStart);
    const reconciliation = economy.slice(householdStart, householdEnd);
    assert.match(reconciliation, /var delta = tuition - previousAmount/);
    assert.match(reconciliation, /economy\.tuitionExpenses = [\s\S]*?\+ delta/);
    assert.match(reconciliation, /ledgerEntry\.amount = -tuition/);
    assert.match(reconciliation, /historyEntry\.amount = tuition/);
});


test('private school annual profit replaces a changed same-year owner payment', () => {
    const harness = loadTuitionHarness({ schoolOwnerId: 'house-a' });
    const first = harness.commands.processPrivateSchoolProfit('school-a', 42);
    assert.equal(first.success, true, JSON.stringify(first));
    assert.equal(first.profit, 98);
    assert.equal(harness.household.wealth, 598);

    harness.setTuition(150);
    const corrected = harness.commands.processPrivateSchoolProfit('school-a', 42);
    assert.equal(corrected.success, true, JSON.stringify(corrected));
    assert.equal(corrected.profit, 148);
    assert.equal(harness.household.wealth, 648,
        'only the 50 profit increase should be credited');
    assert.equal(harness.institution.profitHistory.length, 1);
    assert.equal(harness.institution.profitHistory[0].profit, 148);
    assert.equal(harness.institution.profitHistory[0].householdId, 'house-a');
    assert.equal(harness.household.economy.schoolProfitHistory.length, 1);
    assert.equal(harness.household.economy.schoolProfitHistory[0].amount, 148);
});

test('private school annual profit does not pay the same owner twice on a rerun', () => {
    const harness = loadTuitionHarness({ schoolOwnerId: 'house-a' });
    harness.commands.processPrivateSchoolProfit('school-a', 42);
    const rerun = harness.commands.processPrivateSchoolProfit('school-a', 42);
    assert.equal(rerun.success, true);
    assert.equal(rerun.alreadyProcessed, true);
    assert.equal(harness.household.wealth, 598);
    assert.equal(harness.institution.profitHistory.length, 1);
});


test('annual tuition reverses a prior payment when graduation predates the selected year', () => {
    const priorPayment = {
        year: 42, amount: 100, householdId: 'house-a', status: 'paid',
        sourceKey: 'annual-tuition:school-a:student-a:42'
    };
    const harness = loadTuitionHarness({
        graduated: true,
        graduationYear: 41,
        priorPayment
    });

    const result = harness.commands.chargeAnnualTuition('school-a', 'student-a', 42);
    assert.equal(result.success, true, JSON.stringify(result));
    assert.equal(result.reversed, true);
    assert.equal(result.refundedAmount, 100);
    assert.equal(harness.household.wealth, 500);
    assert.equal(harness.household.economy.tuitionExpenses, 0);
    assert.equal(harness.household.economy.tuitionExpensesHistory[0].amount, 0);
    assert.equal(harness.institution.students[0].tuitionPayments[0].status, 'reversed');
    assert.equal(harness.institution.students[0].tuitionPaid, 0);
    assert.equal(harness.saveCalls, 1);

    const repeated = harness.commands.chargeAnnualTuition('school-a', 'student-a', 42);
    assert.equal(repeated.success, true);
    assert.equal(repeated.skipped, true);
    assert.equal(harness.household.wealth, 500);
    assert.equal(harness.saveCalls, 1);
});

test('graduation in the selected year remains eligible for annual tuition', () => {
    const harness = loadTuitionHarness({
        graduated: true,
        graduationYear: 42
    });

    const result = harness.commands.chargeAnnualTuition('school-a', 'student-a', 42);
    assert.equal(result.success, true, JSON.stringify(result));
    assert.equal(result.amount, 100);
    assert.equal(harness.household.wealth, 400);
    assert.equal(harness.institution.students[0].tuitionPaid, 100);
});

test('annual tuition refuses to guess when a graduated student has a prior payment but no graduation year', () => {
    const priorPayment = {
        year: 42, amount: 100, householdId: 'house-a', status: 'paid',
        sourceKey: 'annual-tuition:school-a:student-a:42'
    };
    const harness = loadTuitionHarness({
        graduated: true,
        priorPayment
    });

    const result = harness.commands.chargeAnnualTuition('school-a', 'student-a', 42);
    assert.equal(result.success, false);
    assert.match(result.reason, /Graduation year is unknown/);
    assert.equal(harness.household.wealth, 400);
    assert.equal(harness.institution.students[0].tuitionPayments[0].status, 'paid');
    assert.equal(harness.saveCalls, 0);
});

test('withdrawal in the selected year does not invent a partial-year tuition refund', () => {
    const priorPayment = {
        year: 42, amount: 100, householdId: 'house-a', status: 'paid',
        sourceKey: 'annual-tuition:school-a:student-a:42'
    };
    const harness = loadTuitionHarness({
        withdrawn: true,
        withdrawalYear: 42,
        priorPayment
    });

    const result = harness.commands.chargeAnnualTuition('school-a', 'student-a', 42);
    assert.equal(result.success, true);
    assert.equal(result.skipped, true);
    assert.equal(result.alreadyPaid, true);
    assert.equal(harness.household.wealth, 400);
    assert.equal(harness.institution.students[0].tuitionPayments[0].status, 'paid');
    assert.equal(harness.saveCalls, 0);
});

test('annual tuition reversal restores the household if the institution refund record fails', () => {
    const priorPayment = {
        year: 42, amount: 100, householdId: 'house-a', status: 'paid',
        sourceKey: 'annual-tuition:school-a:student-a:42'
    };
    const harness = loadTuitionHarness({
        graduated: true,
        graduationYear: 41,
        priorPayment,
        failInstitutionUpdate: true
    });

    const result = harness.commands.chargeAnnualTuition('school-a', 'student-a', 42);
    assert.equal(result.success, false);
    assert.equal(result.rolledBack, true);
    assert.equal(harness.household.wealth, 400);
    assert.equal(harness.household.economy.tuitionExpenses, 100);
    assert.equal(harness.institution.students[0].tuitionPayments[0].status, 'paid');
    assert.equal(harness.institution.students[0].tuitionPaid, 100);
    assert.equal(harness.saveCalls, 0);
});


test('annual tuition reverses a prior payment when year-zero withdrawal predates the selected year', () => {
    const priorPayment = {
        year: 42, amount: 100, householdId: 'house-a', status: 'paid',
        sourceKey: 'annual-tuition:school-a:student-a:42'
    };
    const harness = loadTuitionHarness({
        withdrawn: true,
        withdrawalYear: 0,
        priorPayment
    });

    const result = harness.commands.chargeAnnualTuition('school-a', 'student-a', 42);
    assert.equal(result.success, true, JSON.stringify(result));
    assert.equal(result.reversed, true);
    assert.equal(result.refundedAmount, 100);
    assert.equal(harness.household.wealth, 500);
    assert.equal(harness.institution.students[0].tuitionPayments[0].status, 'reversed');
    assert.equal(harness.institution.students[0].tuitionPaid, 0);
});


test('annual tuition reverses a stale payment stored on the graduate roster', () => {
    const priorPayment = {
        year: 42, amount: 100, householdId: 'house-a', status: 'paid',
        sourceKey: 'annual-tuition:school-a:student-a:42'
    };
    const harness = loadTuitionHarness({
        graduated: true,
        graduationYear: 41,
        graduateRoster: true,
        priorPayment
    });

    const result = harness.commands.chargeAnnualTuition('school-a', 'student-a', 42);
    assert.equal(result.success, true, JSON.stringify(result));
    assert.equal(result.reversed, true);
    assert.equal(harness.institution.graduates[0].tuitionPayments[0].status, 'reversed');
    assert.equal(harness.institution.students.length, 0);
    assert.equal(harness.household.wealth, 500);
});

test('annual tuition can settle the graduation year from the graduate roster', () => {
    const harness = loadTuitionHarness({
        graduated: true,
        graduationYear: 42,
        graduateRoster: true
    });

    const result = harness.commands.chargeAnnualTuition('school-a', 'student-a', 42);
    assert.equal(result.success, true, JSON.stringify(result));
    assert.equal(result.amount, 100);
    assert.equal(harness.institution.graduates[0].tuitionPayments[0].status, 'paid');
    assert.equal(harness.institution.students.length, 0);
    assert.equal(harness.household.wealth, 400);
});


test('annual tuition reverses a prior payment when the student died before the selected year', () => {
    const priorPayment = {
        year: 42, amount: 100, householdId: 'house-a', status: 'paid',
        sourceKey: 'annual-tuition:school-a:student-a:42'
    };
    const harness = loadTuitionHarness({
        priorPayment,
        characterProjection: {
            id: 'student-a', name: 'Student A',
            isDeceased: true, isDeleted: false, deathYear: 41
        }
    });

    const result = harness.commands.chargeAnnualTuition('school-a', 'student-a', 42);
    assert.equal(result.success, true, JSON.stringify(result));
    assert.equal(result.reversed, true);
    assert.equal(result.refundedAmount, 100);
    assert.equal(harness.household.wealth, 500);
    assert.equal(harness.institution.students[0].tuitionPayments[0].status, 'reversed');
});

test('death in the selected year preserves prior tuition without inventing a partial-year refund', () => {
    const priorPayment = {
        year: 42, amount: 100, householdId: 'house-a', status: 'paid',
        sourceKey: 'annual-tuition:school-a:student-a:42'
    };
    const harness = loadTuitionHarness({
        priorPayment,
        characterProjection: {
            id: 'student-a', name: 'Student A',
            isDeceased: true, isDeleted: false, deathYear: 42
        }
    });

    const result = harness.commands.chargeAnnualTuition('school-a', 'student-a', 42);
    assert.equal(result.success, true);
    assert.equal(result.skipped, true);
    assert.equal(result.alreadyPaid, true);
    assert.equal(harness.household.wealth, 400);
    assert.equal(harness.institution.students[0].tuitionPayments[0].status, 'paid');
    assert.equal(harness.saveCalls, 0);
});

test('dry-run previews a stale tuition refund without mutating either domain', () => {
    const priorPayment = {
        year: 42, amount: 100, householdId: 'house-a', status: 'paid',
        sourceKey: 'annual-tuition:school-a:student-a:42'
    };
    const harness = loadTuitionHarness({
        graduated: true,
        graduationYear: 41,
        priorPayment
    });

    const result = harness.commands.chargeAnnualTuition(
        'school-a', 'student-a', 42, { dryRun: true, persist: false }
    );
    assert.equal(result.success, true);
    assert.equal(result.preview, true);
    assert.equal(result.reversed, true);
    assert.equal(result.refundedAmount, 100);
    assert.equal(harness.household.wealth, 400);
    assert.equal(harness.institution.students[0].tuitionPayments[0].status, 'paid');
    assert.equal(harness.saveCalls, 0);
});


test('annual education forwards its persistence choice into per-student learning transactions', () => {
    const source = fs.readFileSync(path.join(root, 'js/education/education-annual.js'), 'utf8');
    assert.match(source, /function _stepLearningAndReadiness\(currentYear, results, shouldPersist\)/);
    assert.match(source, /_stepLearningAndReadiness\(currentYear, results, shouldPersist\);/);
});


test('annual tuition reverses a prior payment when the student died in a BCE year', () => {
    const harness = loadTuitionHarness({
        priorPayment: { year: 42, amount: 100, status: 'paid', householdId: 'house-a', sourceKey: 'annual-tuition:school-a:student-a:42' },
        characterProjection: {
            id: 'student-a',
            name: 'Student A',
            isDeceased: true,
            isDeleted: false,
            deathYear: -5
        }
    });

    const result = harness.commands.chargeAnnualTuition('school-a', 'student-a', 42);

    assert.equal(result.success, true, JSON.stringify(result));
    assert.equal(result.reversed, true);
    assert.equal(harness.household.wealth, 500);
    assert.equal(harness.institution.students[0].tuitionPayments.length, 1);
    assert.equal(harness.institution.students[0].tuitionPayments[0].status, 'reversed');
    assert.equal(harness.institution.students[0].tuitionPayments[0].amount, 0);
    assert.equal(harness.institution.students[0].tuitionPaid, 0);
});


test('annual tuition recognises year-zero withdrawal, graduation and death boundaries', () => {
    const withdrawn = loadTuitionHarness({
        enrollmentYear: -1,
        withdrawn: true,
        withdrawalYear: 0
    });
    const withdrawalResult = withdrawn.commands.chargeAnnualTuition('school-a', 'student-a', 1);
    assert.equal(withdrawalResult.success, true);
    assert.equal(withdrawalResult.skipped, true);
    assert.equal(withdrawalResult.reason, 'Student withdrew before the selected year');

    const graduated = loadTuitionHarness({
        enrollmentYear: -1,
        graduated: true,
        graduateRoster: true,
        graduationYear: -1
    });
    const graduationResult = graduated.commands.chargeAnnualTuition('school-a', 'student-a', 1);
    assert.equal(graduationResult.success, true);
    assert.equal(graduationResult.skipped, true);
    assert.equal(graduationResult.reason, 'Student graduated before the selected year');

    const deceased = loadTuitionHarness({
        enrollmentYear: -1,
        characterProjection: {
            id: 'student-a',
            name: 'Student A',
            isDeceased: true,
            isDeleted: false,
            deathYear: -2
        }
    });
    const deathResult = deceased.commands.chargeAnnualTuition('school-a', 'student-a', 1);
    assert.equal(deathResult.success, true);
    assert.equal(deathResult.skipped, true);
    assert.equal(deathResult.reason, 'Student died before the selected year');
});


test('annual tuition can target an archived graduate when the student has re-enrolled', () => {
    const priorPayment = {
        year: 42, amount: 100, householdId: 'house-a', status: 'paid',
        sourceKey: 'annual-tuition:school-a:student-a:42'
    };
    const harness = loadTuitionHarness({
        graduated: false,
        graduationYear: 41,
        graduateRoster: true,
        priorPayment,
        activeStudentRecord: {
            studentId: 'student-a',
            enrollmentYear: 50,
            graduated: false,
            graduationYear: null,
            tuitionPayments: [],
            tuitionPaid: 0
        }
    });

    const result = harness.commands.chargeAnnualTuition(
        'school-a', 'student-a', 42, { graduationYear: 41 }
    );
    assert.equal(result.success, true, JSON.stringify(result));
    assert.equal(result.reversed, true);
    assert.equal(harness.institution.graduates[0].tuitionPayments[0].status, 'reversed');
    assert.equal(harness.institution.students[0].tuitionPayments.length, 0);
    assert.equal(harness.household.wealth, 500);
});


test('annual tuition reversal updates the selected graduate episode, not an earlier episode', () => {
    const earlierPayment = {
        year: 40, amount: 80, householdId: 'house-a', status: 'paid',
        sourceKey: 'annual-tuition:school-a:student-a:40'
    };
    const selectedPayment = {
        year: 42, amount: 100, householdId: 'house-a', status: 'paid',
        sourceKey: 'annual-tuition:school-a:student-a:42'
    };
    const harness = loadTuitionHarness({
        graduateRoster: true,
        activeStudentRecord: {
            studentId: 'student-a',
            enrollmentYear: 50,
            graduated: false,
            tuitionPayments: []
        },
        graduateRecords: [
            {
                studentId: 'student-a',
                graduated: true,
                graduationYear: 39,
                enrollmentYear: 35,
                tuitionPayments: [earlierPayment],
                tuitionPaid: 80
            },
            {
                studentId: 'student-a',
                graduated: true,
                graduationYear: 41,
                enrollmentYear: 40,
                tuitionPayments: [selectedPayment],
                tuitionPaid: 100
            }
        ],
        priorPayment: selectedPayment
    });

    const result = harness.commands.chargeAnnualTuition(
        'school-a', 'student-a', 42, { graduationYear: 41 }
    );
    assert.equal(result.success, true, JSON.stringify(result));
    assert.equal(result.reversed, true);
    assert.equal(harness.institution.graduates[0].tuitionPayments[0].status, 'paid');
    assert.equal(harness.institution.graduates[1].tuitionPayments[0].status, 'reversed');
    assert.equal(harness.institution.students[0].tuitionPayments.length, 0);
});
