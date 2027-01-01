'use strict';

const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const test = require('node:test');

const root = path.join(__dirname, '..');
const read = file => fs.readFileSync(path.join(root, file), 'utf8');

function loadProcessor(saveResults) {
    const data = {};
    let saves = 0;
    const context = {
        masterData: { data },
        isValidYear: year => Number.isInteger(year) && year > 0,
        getCurrentYearSafe: () => 1440,
        saveMasterData: () => {
            saves += 1;
            return saveResults ? saveResults(saves) : true;
        },
        getCharacters: () => [],
        getPlaces: () => [],
        HouseholdState: {
            getAllHouseholds: () => [],
            _internal: { getHouseholdRecord: () => null }
        },
        logEvent: () => {},
        _showToast: () => {}
    };
    context.window = context;
    context.module = { exports: {} };
    vm.runInNewContext(read('js/events/annualProcessing.js'), context, {
        filename: 'annualProcessing.js'
    });
    return { context, data, getSaves: () => saves };
}

const disabledStages = {
    processAging: false,
    processSalaries: false,
    processTuition: false,
    processEducation: false,
    processApprenticeships: false,
    processEducationFinances: false,
    processGovernmentSalaries: false,
    collectTaxes: false,
    processHouseholdEconomy: false,
    processResidences: false,
    processIndustry: false,
    processSettlements: false,
    showToast: false
};

test('annual processing durably locks a year before running and rejects duplicate attempts', () => {
    const harness = loadProcessor();
    const first = harness.context.processFullAnnualUpdate(1440, disabledStages);
    assert.equal(first.success, true);
    assert.equal(first.persistence.saved, true);
    assert.equal(harness.data.annualProcessingRuns.length, 1);
    assert.equal(harness.data.annualProcessingRuns[0].status, 'complete');

    const second = harness.context.processFullAnnualUpdate(1440, disabledStages);
    assert.equal(second.success, false);
    assert.match(second.reason, /already been attempted/);
    assert.equal(harness.getSaves(), 2, 'duplicate attempt must not save or execute the pipeline');
    assert.equal(harness.data.annualProcessingRuns.length, 1);
});

test('annual processing does not start when the durable lock cannot be saved', () => {
    const harness = loadProcessor(() => false);
    const result = harness.context.processFullAnnualUpdate(1441, disabledStages);
    assert.equal(result.success, false);
    assert.match(result.reason, /lock/);
    assert.equal(harness.data.annualProcessingRuns.length, 0);
    assert.equal(harness.getSaves(), 1);
});

test('annual household processing receives the explicitly selected year', () => {
    const harness = loadProcessor();
    const calls = [];
    harness.context.HouseholdQueries = {
        getAllHouseholds: () => [
            { id: 'household-a', name: 'A' },
            { id: 'household-b', name: 'B' }
        ]
    };
    harness.context.HouseholdEconomy = {
        processAnnualEconomy: (householdId, options) => {
            calls.push({ householdId: householdId, year: options && options.year });
            return {
                success: true,
                oldWealth: 100,
                newWealth: 110,
                netChange: 10,
                bankrupt: false
            };
        }
    };

    const result = harness.context._processAllHouseholdEconomy(1431, {});
    assert.equal(result.updated, 2);
    assert.equal(calls.length, 2);
    assert.equal(calls[0].householdId, 'household-a');
    assert.equal(calls[0].year, 1431);
    assert.equal(calls[1].householdId, 'household-b');
    assert.equal(calls[1].year, 1431);
});

test('annual workflow is explicit, reports its scope and exposes the report accessibly', () => {
    const page = read('AnnualProcessing.html');
    const dashboard = read('index.html');
    assert.match(dashboard, /href="AnnualProcessing\.html"/);
    assert.match(page, /Run annual processing/);
    assert.match(page, /window\.confirm\(confirmText\)/);
    assert.match(page, /rawYear===''\?NaN:Number\(rawYear\)/);
    assert.match(page, /button\.disabled=true/);
    assert.match(page, /aria-live="polite"/);
    assert.match(page, /getAnnualProcessingPreflight\(year,annualOptions\)/);
    assert.match(page, /processFullAnnualUpdate\(year,annualOptions\)/);
    assert.match(page, /Reported errors/);
    assert.match(page, /does not execute a dry run/);
    assert.match(page, /Education progression currently supports only the current world year/);
    assert.match(page, /Character life-state snapshot \(no new mortality roll\)/);
    assert.match(page, /does not roll new mortality/);
    assert.match(page, /Resident tax collection and residence-vacancy processing are excluded/);
    assert.doesNotMatch(page, /<li>Household tax collection<\/li>/);
    assert.doesNotMatch(page, /<li>Residence vacancy processing<\/li>/);
    assert.doesNotMatch(page, /taxesCollected/);
    assert.doesNotMatch(page, /one-run lock/);
});

test('annual page inline controller is syntactically valid JavaScript', () => {
    const page = read('AnnualProcessing.html');
    const scripts = [...page.matchAll(/<script type="text\/world">([\s\S]*?)<\/script>/g)]
        .map(match => match[1])
        .filter(source => source.includes('function boot()'));
    assert.equal(scripts.length, 1, 'expected one annual page controller');
    assert.doesNotThrow(() => new vm.Script(scripts[0], { filename: 'AnnualProcessing.html#controller' }));
});

test('annual workflow loads every referenced local script from the repository', () => {
    const page = read('AnnualProcessing.html');
    const scripts = [...page.matchAll(/<script src="([^"]+)"/g)].map(match => match[1].split('?')[0]);
    assert.ok(scripts.includes('js/events/annualProcessing.js'));
    for (const script of scripts) {
        assert.ok(fs.existsSync(path.join(root, script)), 'Missing annual workflow script: ' + script);
    }
});

test('full annual processor includes industry and settlement stages for the selected year', () => {
    const annual = read('js/events/annualProcessing.js');
    const industry = read('js/industry/industry-processor.js');
    assert.match(annual, /IndustryProcessor\.processAllEnterprises\(\{ year: processYear \}\)/);
    assert.match(annual, /SettlementAnnualProcessor\.processAllSettlementsAnnual\(\{ year: processYear \}\)/);
    assert.match(industry, /year: options\.year,[\s\S]*?persist: false/);
    assert.match(industry, /options\.year === undefined \|\| options\.year === null/);
});


test('annual character salaries use historical life state and household membership', () => {
    const harness = loadProcessor();
    const payments = [];
    harness.context.getCharacters = () => [
        {
            id: 'char-lived',
            name: 'Ari',
            isDeceased: true,
            isDeleted: false,
            professions: [{ id: 'profession-a', paysSalary: true }]
        },
        {
            id: 'char-not-yet-born',
            name: 'Bea',
            isDeceased: false,
            isDeleted: false,
            professions: [{ id: 'profession-b', paysSalary: true }]
        }
    ];
    harness.context.CharacterQueries = {
        getCharacterAtYear: id => id === 'char-lived'
            ? { id, isDeceased: false }
            : { id, isDeceased: true }
    };
    harness.context.HouseholdQueries = {
        getCharacterHouseholdAtYear: (id, year) => {
            assert.equal(year, 1431);
            return { id: 'historical-household', name: 'Historical House' };
        }
    };
    harness.context.CharacterCommands = {
        getProfessions: () => [{ id: 'profession-a', paysSalary: true }],
        getProfessionAtYear: () => ({ profession: { id: 'profession-a', paysSalary: true } })
    };
    harness.context.calculateCharacterSalary = () => ({
        success: true,
        salary: 75,
        breakdown: {}
    });
    harness.context.receiveSalary = (householdId, characterId, roleId, amount, year) => {
        payments.push({ householdId, characterId, roleId, amount, year });
        return { success: true };
    };

    const result = harness.context._processCharacterSalaries(1431, { showToast: false });

    assert.equal(result.paid, 1);
    assert.equal(result.totalAmount, 75);
    assert.deepEqual(payments, [{
        householdId: 'historical-household',
        characterId: 'char-lived',
        roleId: null,
        amount: 75,
        year: 1431
    }]);
});


test('annual character salaries exclude professions that begin after the selected year', () => {
    const harness = loadProcessor();
    const payments = [];
    harness.context.getCharacters = () => [{
        id: 'char-a',
        name: 'Ari',
        isDeleted: false,
        professions: [
            { id: 'profession-old', paysSalary: true, startYear: 1400 },
            { id: 'profession-future', paysSalary: true, startYear: 1440 }
        ]
    }];
    harness.context.CharacterQueries = {
        getCharacterAtYear: () => ({ id: 'char-a', isDeceased: false })
    };
    harness.context.HouseholdQueries = {
        getCharacterHouseholdAtYear: () => ({ id: 'household-a', name: 'House A' })
    };
    harness.context.CharacterCommands = {
        getProfessions: () => [
            { id: 'profession-old', paysSalary: true, startYear: 1400 }
        ],
        getProfessionAtYear: (characterId, professionId, year) => {
            assert.equal(characterId, 'char-a');
            assert.equal(year, 1431);
            return professionId === 'profession-old'
                ? { profession: { id: professionId, paysSalary: true, startYear: 1400 } }
                : null;
        }
    };
    harness.context.calculateCharacterSalary = (characterId, professionId) => ({
        success: true,
        salary: professionId === 'profession-old' ? 50 : 900,
        breakdown: {}
    });
    harness.context.receiveSalary = (householdId, characterId, roleId, amount, year) => {
        payments.push({ householdId, characterId, roleId, amount, year });
        return { success: true };
    };

    const result = harness.context._processCharacterSalaries(1431, { showToast: false });

    assert.equal(result.paid, 1);
    assert.equal(result.totalAmount, 50);
    assert.equal(result.details[0].salaries.length, 1);
    assert.equal(result.details[0].salaries[0].profession.id, 'profession-old');
    assert.deepEqual(payments, [{
        householdId: 'household-a',
        characterId: 'char-a',
        roleId: null,
        amount: 50,
        year: 1431
    }]);
});

test('annual character salary failures are not reported as paid', () => {
    const harness = loadProcessor();
    harness.context.getCharacters = () => [{
        id: 'char-a',
        name: 'Ari',
        isDeleted: false,
        professions: [{ id: 'profession-a', paysSalary: true }]
    }];
    harness.context.CharacterQueries = {
        getCharacterAtYear: () => ({ id: 'char-a', isDeceased: false })
    };
    harness.context.HouseholdQueries = {
        getCharacterHouseholdAtYear: () => ({ id: 'household-a', name: 'House A' })
    };
    harness.context.CharacterCommands = {
        getProfessions: () => [{ id: 'profession-a', paysSalary: true }],
        getProfessionAtYear: () => ({ profession: { id: 'profession-a', paysSalary: true } })
    };
    harness.context.calculateCharacterSalary = () => ({
        success: true,
        salary: 75,
        breakdown: {}
    });
    harness.context.receiveSalary = () => ({
        success: false,
        reason: 'Household ledger write failed.'
    });

    const result = harness.context._processCharacterSalaries(1431, { showToast: false });

    assert.equal(result.processed, 1);
    assert.equal(result.paid, 0);
    assert.equal(result.totalAmount, 0);
    assert.equal(result.errors.length, 1);
    assert.match(result.errors[0].error, /ledger write failed/);
    assert.equal(result.details[0].paymentStatus, 'failed');
});

test('annual tuition charges a selected-year student once and uses historical household membership', () => {
    const harness = loadProcessor();
    const tuitionCalls = [];
    const wealthCalls = [];
    harness.context.EducationState = {
        getAllInstitutions: () => [{
            id: 'school-a',
            name: 'School A',
            ownershipType: 'private',
            waiveTuition: false,
            students: [
                {
                    studentId: 'student-graduated-later',
                    enrollmentYear: 1400,
                    graduated: true,
                    graduationYear: 1460
                },
                {
                    studentId: 'student-not-enrolled-yet',
                    enrollmentYear: 1455,
                    graduated: false
                }
            ]
        }]
    };
    harness.context.calculateTuition = () => ({ success: true, tuition: 200 });
    harness.context.CharacterQueries = {
        getCharacterAtYear: id => ({
            id,
            name: 'Student',
            isDeceased: false,
            isDeleted: false
        })
    };
    harness.context.HouseholdQueries = {
        getCharacterHouseholdAtYear: (id, year) => {
            assert.equal(year, 1450);
            return { id: 'historical-household', name: 'Historical House' };
        }
    };
    harness.context.HouseholdEconomy = {
        getHouseholdWealthAtYear: (householdId, year) => {
            wealthCalls.push({ householdId, year });
            return { known: true, wealth: 1000 };
        }
    };
    harness.context.EducationCommands = {
        chargeAnnualTuition: (institutionId, studentId, year, commandOptions) => {
            if (studentId === 'student-not-enrolled-yet') {
                return { success: true, skipped: true, reason: 'Enrolment year tuition is charged at enrolment' };
            }
            tuitionCalls.push({
                householdId: commandOptions.household.id,
                amount: 200,
                institutionId,
                studentId,
                year,
                persist: commandOptions.persist,
                dryRun: commandOptions.dryRun
            });
            return {
                success: true,
                amount: 200,
                householdId: commandOptions.household.id,
                year
            };
        }
    };

    const result = harness.context._processTuitionPayments(1450, { showToast: false });

    assert.equal(result.processed, 1);
    assert.equal(result.totalAmount, 200);
    assert.equal(tuitionCalls.length, 1);
    assert.deepEqual(tuitionCalls[0], {
        householdId: 'historical-household',
        amount: 200,
        institutionId: 'school-a',
        studentId: 'student-graduated-later',
        year: 1450,
        persist: false,
        dryRun: false
    });
    assert.deepEqual(wealthCalls, [{
        householdId: 'historical-household',
        year: 1450
    }]);
});

test('annual tuition reports failed ledger writes without counting them as paid', () => {
    const harness = loadProcessor();
    harness.context.EducationState = {
        getAllInstitutions: () => [{
            id: 'school-a',
            name: 'School A',
            ownershipType: 'private',
            waiveTuition: false,
            students: [{ studentId: 'student-a', enrollmentYear: 1400 }]
        }]
    };
    harness.context.calculateTuition = () => ({ success: true, tuition: 200 });
    harness.context.CharacterQueries = {
        getCharacterAtYear: id => ({ id, name: 'Student', isDeceased: false, isDeleted: false })
    };
    harness.context.HouseholdQueries = {
        getCharacterHouseholdAtYear: () => ({ id: 'household-a', name: 'House A' })
    };
    harness.context.HouseholdEconomy = {
        getHouseholdWealthAtYear: () => ({ known: true, wealth: 1000 })
    };
    harness.context.EducationCommands = {
        chargeAnnualTuition: () => ({
            success: false,
            amount: 200,
            reason: 'Tuition ledger write failed.'
        })
    };

    const result = harness.context._processTuitionPayments(1450, { showToast: false });

    assert.equal(result.processed, 1);
    assert.equal(result.paid, 0);
    assert.equal(result.totalAmount, 200);
    assert.equal(result.paidAmount, 0);
    assert.equal(result.details[0].paymentStatus, 'failed');
    assert.match(result.errors[0].error, /ledger write failed/);
});

test('annual workflow blocks missing required stages before writing the one-run lock', () => {
    const harness = loadProcessor();
    const result = harness.context.processFullAnnualUpdate(1440, {
        processAging: false,
        processSalaries: false,
        processTuition: false,
        processEducation: false,
        processApprenticeships: false,
        processEducationFinances: false,
        processGovernmentSalaries: false,
        collectTaxes: true,
        processHouseholdEconomy: false,
        processResidences: false,
        processIndustry: false,
        processSettlements: false,
        showToast: false
    });

    assert.equal(result.success, false);
    assert.equal(result.preflight.ready, false);
    assert.ok(result.preflight.blockers.some(message =>
        /Household tax collection is unavailable/.test(message)
    ));
    assert.equal(harness.data.annualProcessingRuns, undefined);
    assert.equal(harness.getSaves(), 0, 'a blocked preflight must not consume the year');
});

test('annual preflight accepts the public EducationCommands finance API', () => {
    const harness = loadProcessor();
    const options = Object.assign({}, disabledStages, { processEducationFinances: true });
    harness.context.EducationCommands = { processAllSchoolFinances: () => ({ success: true }) };
    harness.context.EducationState = { getAllInstitutions: () => [] };
    const result = harness.context.getAnnualProcessingPreflight(1440, options);
    assert.equal(result.ready, true);
    assert.deepEqual(Array.from(result.blockers), []);
});

test('annual preflight blocks historical education progression before locking', () => {
    const harness = loadProcessor();
    const options = Object.assign({}, disabledStages, { processEducation: true });
    harness.context.EducationAnnual = { processAnnualEducation: () => ({ success: true }) };
    const result = harness.context.processFullAnnualUpdate(1439, options);
    assert.equal(result.success, false);
    assert.ok(result.preflight.blockers.some(message => /only supports the current world year/.test(message)));
    assert.equal(harness.data.annualProcessingRuns, undefined);
    assert.equal(harness.getSaves(), 0);
});
test('annual preflight is read-only and respects disabled stages', () => {
    const harness = loadProcessor();
    const result = harness.context.getAnnualProcessingPreflight(1440, disabledStages);
    assert.equal(result.success, true);
    assert.equal(result.ready, true);
    assert.deepEqual(Array.from(result.blockers), []);
    assert.equal(harness.data.annualProcessingRuns, undefined);
    assert.equal(harness.getSaves(), 0);
});


test('annual household processing reports failed household transactions', () => {
    const harness = loadProcessor();
    harness.context.HouseholdState = {
        getAllHouseholds: () => [
            { id: 'household-failed', name: 'Failed House' },
            { id: 'household-ok', name: 'Working House' }
        ]
    };
    harness.context.HouseholdEconomy = {
        processAnnualEconomy: householdId => householdId === 'household-failed'
            ? { success: false, reason: 'Recurring transfer failed.' }
            : {
                success: true,
                oldWealth: 100,
                newWealth: 120,
                netChange: 20,
                bankrupt: false
            }
    };

    const result = harness.context._processAllHouseholdEconomy(1431, {});

    assert.equal(result.updated, 1);
    assert.equal(result.errors.length, 1);
    assert.equal(result.errors[0].householdId, 'household-failed');
    assert.match(result.errors[0].reason, /Recurring transfer failed/);
});

test('annual dry-run is rejected before locking or running any stages', () => {
    const harness = loadProcessor();
    let stageCalls = 0;
    harness.context.HouseholdState = {
        getAllHouseholds: () => {
            stageCalls += 1;
            return [];
        }
    };

    const result = harness.context.processFullAnnualUpdate(1442, {
        dryRun: true,
        showToast: false
    });

    assert.equal(result.success, false);
    assert.match(result.reason, /not every processing stage guarantees read-only/);
    assert.equal(stageCalls, 0, 'no domain stage may run during an unsupported dry-run');
    assert.equal(harness.data.annualProcessingRuns, undefined, 'dry-run rejection must not create a durable lock');
    assert.equal(harness.getSaves(), 0);
});

test('annual aging is a read-only selected-year life-state projection', () => {
    const harness = loadProcessor();
    let projectionYear = null;
    harness.context.getCharacters = () => {
        throw new Error('canonical current-state characters must not be used');
    };
    harness.context.CharacterQueries = {
        getAllCharactersAtYear: (year, options) => {
            projectionYear = year;
            assert.equal(options.includeDeceased, true);
            return [
                { id: 'character-alive', name: 'Ari', surname: 'North', age: 40, isDeceased: false },
                { id: 'character-dead', name: 'Bea', surname: 'South', age: 63, isDeceased: true }
            ];
        }
    };
    harness.context.CharacterLifecycle = {
        advanceMortality: () => {
            throw new Error('forward mortality must not be substituted');
        }
    };

    const result = harness.context._processCharacterAging(1440);

    assert.equal(projectionYear, 1440);
    assert.equal(result.total, 2);
    assert.equal(result.aged, 1);
    assert.equal(result.died, 1);
    assert.equal(result.snapshotOnly, true);
    assert.equal(result.errors.length, 0);
    assert.equal(result.details[0].action, 'alive-in-selected-year');
    assert.equal(result.details[0].age, 40);
    assert.equal(result.details[1].action, 'deceased-in-selected-year');
    assert.equal(result.details[1].age, 63);
});


test('annual workflow reports unavailable or empty government payroll stages instead of silently succeeding', () => {
    const annual = read('js/events/annualProcessing.js');
    const start = annual.indexOf('if (options.processGovernmentSalaries !== false)');
    const end = annual.indexOf('// 7. COLLECT HOUSEHOLD TAXES', start);
    const stage = annual.slice(start, end);

    assert.match(stage, /GovernmentCommands\.processGovernmentSalaries is not available/);
    assert.match(stage, /Government salary processing returned no result/);
    assert.match(stage, /govSalaryResults\.success === false/);
    assert.match(stage, /Government salary processing did not complete successfully/);
    assert.match(stage, /e\.reason \|\| e\.error/);
});


test('annual workflow reports the missing residence vacancy policy instead of silently skipping the stage', () => {
    const annual = read('js/events/annualProcessing.js');
    const start = annual.indexOf('if (options.processResidences !== false)');
    const end = annual.indexOf('// 11. PROCESS SETTLEMENT ANNUAL FINANCE', start);
    const stage = annual.slice(start, end);

    assert.match(stage, /ResidenceSystem\.processAnnualVacancy is not available/);
    assert.match(stage, /no annual vacancy policy is implemented/);
    assert.match(stage, /Annual residence vacancy processing returned no result/);
    assert.match(stage, /residenceResults\.success === false/);
});

test('annual school finance consumes the actual top-level EducationCommands result contract', () => {
    const harness = loadProcessor();
    harness.context.EducationCommands = {
        processAllSchoolFinances: year => ({
            success: true,
            year,
            publicFunding: [{ institutionId: 'public-school', funding: 120 }],
            privateProfits: [{ institutionId: 'private-school', profit: 45 }],
            errors: [],
            totalFunding: 120,
            totalProfit: 45
        })
    };

    const result = harness.context._processEducationFinances(1431, {});
    assert.equal(result.success, true);
    assert.equal(result.year, 1431);
    assert.equal(result.totalFunding, 120);
    assert.equal(result.totalProfit, 45);
    assert.equal(result.publicFunding[0].institutionId, 'public-school');
    assert.equal(result.privateProfits[0].institutionId, 'private-school');
    assert.deepEqual(result.errors, []);
});

test('annual school finance surfaces per-institution and missing-result failures', () => {
    const harness = loadProcessor();
    harness.context.EducationCommands = {
        processAllSchoolFinances: () => ({
            success: true,
            publicFunding: [],
            privateProfits: [],
            errors: [{ institutionId: 'school-a', error: 'Funding could not be reconciled.' }],
            totalFunding: 0,
            totalProfit: 0
        })
    };
    const failed = harness.context._processEducationFinances(1431, {});
    assert.equal(failed.success, false);
    assert.equal(failed.errors[0].institutionId, 'school-a');

    harness.context.EducationCommands.processAllSchoolFinances = () => null;
    const missing = harness.context._processEducationFinances(1431, {});
    assert.equal(missing.success, false);
    assert.match(missing.errors[0].error, /returned no result/);
});

test('annual workflow preserves reason-only school finance error details', () => {
    const annual = read('js/events/annualProcessing.js');
    assert.match(annual, /e\.error \|\| e\.reason \|\| e\.message \|\| 'School finance processing failed\.'/);
});


test('annual tuition processing reports failed assessments and invalid amounts', () => {
    const harness = loadProcessor();
    harness.context.EducationState = {
        getAllInstitutions: () => [
            { id: 'school-failed', ownershipType: 'private', students: [{ studentId: 'student-a' }] },
            { id: 'school-invalid', ownershipType: 'private', students: [{ studentId: 'student-b' }] }
        ]
    };
    harness.context.calculateTuition = institutionId => institutionId === 'school-failed'
        ? { success: false, reason: 'Tuition rules unavailable.' }
        : { success: true, tuition: NaN };
    harness.context.EducationCommands = {
        chargeAnnualTuition: (institutionId, studentId, year) => {
            const assessment = harness.context.calculateTuition(institutionId, year);
            if (!assessment || assessment.success !== true) {
                return { success: false, reason: assessment && assessment.reason || 'Tuition assessment failed.' };
            }
            if (typeof assessment.tuition !== 'number' || !isFinite(assessment.tuition) ||
                assessment.tuition < 0) {
                return { success: false, reason: 'Annual tuition assessment returned an invalid non-negative amount.' };
            }
            return { success: true, amount: assessment.tuition };
        }
    };

    const result = harness.context._processTuitionPayments(1431, {});
    assert.equal(result.errors.length, 2);
    assert.equal(result.errors[0].institutionId, 'school-failed');
    assert.match(result.errors[0].error, /Tuition rules unavailable/);
    assert.equal(result.errors[1].institutionId, 'school-invalid');
    assert.match(result.errors[1].error, /invalid non-negative amount/);
});

test('annual tuition processing reports a missing historical household payer', () => {
    const harness = loadProcessor();
    harness.context.EducationState = {
        getAllInstitutions: () => [{
            id: 'school-a',
            ownershipType: 'private',
            students: [{ studentId: 'student-a', enrollmentYear: 1400 }]
        }]
    };
    harness.context.CharacterQueries = {
        getCharacterAtYear: () => ({ id: 'student-a', isDeceased: false, isDeleted: false })
    };
    harness.context.HouseholdQueries = {
        getCharacterHouseholdAtYear: () => null
    };
    harness.context.calculateTuition = () => ({ success: true, tuition: 100 });
    harness.context.EducationCommands = {
        chargeAnnualTuition: (institutionId, studentId, year, commandOptions) => {
            return commandOptions.household
                ? { success: true, amount: 100 }
                : { success: false, amount: 100, reason: 'No historical household membership exists for the student in the selected year.' };
        }
    };

    const result = harness.context._processTuitionPayments(1431, {});
    assert.equal(result.errors.length, 1);
    assert.equal(result.errors[0].institutionId, 'school-a');
    assert.equal(result.errors[0].studentId, 'student-a');
    assert.match(result.errors[0].error, /No historical household membership/);
});


test('annual salary processing reports unavailable historical eligibility dependencies', () => {
    const harness = loadProcessor();
    harness.context.getCharacters = () => [{
        id: 'worker-a', name: 'Worker', birthYear: 1400,
        professions: [{ id: 'profession-a', paysSalary: true }]
    }];
    const result = harness.context._processCharacterSalaries(1431, {});
    assert.equal(result.errors.length, 1);
    assert.match(result.errors[0].error, /Historical character projections are unavailable/);
});

test('annual salary processing reports a salary earner without a historical household payer', () => {
    const harness = loadProcessor();
    const payments = [];
    harness.context.getCharacters = () => [{
        id: 'worker-a', name: 'Worker', birthYear: 1400, isDeleted: false,
        professions: [{ id: 'profession-a', paysSalary: true }]
    }];
    harness.context.CharacterQueries = {
        getCharacterAtYear: () => ({ id: 'worker-a', isDeceased: false })
    };
    harness.context.HouseholdQueries = {
        getCharacterHouseholdAtYear: () => null
    };
    harness.context.CharacterCommands = {
        getProfessions: () => [{ id: 'profession-a', paysSalary: true }],
        getProfessionAtYear: () => ({ profession: { id: 'profession-a', paysSalary: true } })
    };
    harness.context.calculateCharacterSalary = () => ({ success: true, salary: 75 });
    harness.context.receiveSalary = (...args) => { payments.push(args); return { success: true }; };

    const result = harness.context._processCharacterSalaries(1431, {});
    assert.equal(result.paid, 0);
    assert.equal(result.errors.length, 1);
    assert.equal(result.errors[0].characterId, 'worker-a');
    assert.match(result.errors[0].error, /No household membership/);
    assert.deepEqual(payments, []);
});


test('annual workflow reports empty education and unavailable apprenticeship progression stages', () => {
    const annual = read('js/events/annualProcessing.js');
    const educationStart = annual.indexOf('if (!dryRun && options.processEducation !== false)');
    const apprenticeshipStart = annual.indexOf('if (!dryRun && options.processApprenticeships !== false)', educationStart);
    const financeStart = annual.indexOf('// 5. PROCESS EDUCATION FINANCES', apprenticeshipStart);
    const educationStage = annual.slice(educationStart, apprenticeshipStart);
    const apprenticeshipStage = annual.slice(apprenticeshipStart, financeStart);

    assert.match(educationStage, /EducationAnnual\.processAnnualEducation returned no result/);
    assert.match(educationStage, /educationResults\.success === false/);
    assert.match(apprenticeshipStage, /ApprenticeshipCommands\.advanceApprenticeshipSkills is not available/);
    assert.match(apprenticeshipStage, /apprenticeshipResults\.success !== true/);
});


test('annual household economy reports unavailable household enumeration', () => {
    const harness = loadProcessor();
    harness.context.HouseholdEconomy = {
        processAnnualEconomy: () => { mark('household-economy'); return { success: true }; }
    };
    harness.context.HouseholdState = {};
    const result = harness.context._processAllHouseholdEconomy(1431, {});
    assert.equal(result.errors.length, 1);
    assert.match(result.errors[0].error, /HouseholdQueries\.getAllHouseholds did not return a valid household list/);
});


test('annual tuition processing reports unavailable institution enumeration', () => {
    const harness = loadProcessor();
    harness.context.EducationState = {};
    const result = harness.context._processTuitionPayments(1431, {});
    assert.equal(result.errors.length, 1);
    assert.match(result.errors[0].error, /EducationState\.getAllInstitutions is not available/);
});


test('annual salary processing uses dated base and custom profession compensation without a missing external calculator', () => {
    const harness = loadProcessor();
    const payments = [];
    const workers = [
        { id: 'worker-base', name: 'Base Salary', birthYear: 1400, isDeleted: false },
        { id: 'worker-custom', name: 'Custom Salary', birthYear: 1400, isDeleted: false }
    ];
    harness.context.getCharacters = () => workers;
    harness.context.CharacterQueries = {
        getCharacterAtYear: id => ({ id, isDeceased: false })
    };
    harness.context.HouseholdQueries = {
        getCharacterHouseholdAtYear: () => ({ id: 'household-a', name: 'House A' }),
        getAllHouseholds: () => [{ id: 'household-a', name: 'House A' }]
    };
    harness.context.CharacterCommands = {
        getProfessions: characterId => [{
            id: characterId + '-profession',
            paysSalary: true
        }],
        getProfessionAtYear: (characterId, professionId) => ({
            profession: characterId === 'worker-custom'
                ? { id: professionId, paysSalary: true, baseSalary: 1500, customSalary: 900 }
                : { id: professionId, paysSalary: true, baseSalary: 1200, customSalary: null }
        })
    };
    harness.context.HouseholdState = {
        _internal: {
            getHouseholdRecord: () => ({ economy: { salaryIncomeHistory: [] } })
        }
    };
    harness.context.HouseholdEconomy = {
        reconcileAnnualSalary: (...args) => {
            payments.push(args);
            return { success: true };
        }
    };

    const result = harness.context._processCharacterSalaries(1440, { showToast: false });
    assert.equal(result.errors.length, 0);
    assert.equal(result.paid, 2);
    assert.equal(result.totalAmount, 2100);
    assert.deepEqual(payments.map(args => args[3]), [1200, 900]);
});

test('annual salary eligibility requests professions from the selected year', () => {
    const source = read('js/events/annualProcessing.js');
    assert.match(source, /getProfessions\(char\.id, year\)/);
});


test('annual aging reports a throwing historical character projection without mutating records', () => {
    const harness = loadProcessor();
    harness.context.CharacterQueries = {
        getAllCharactersAtYear: () => { throw new Error('Projection store unavailable.'); }
    };
    const result = harness.context._processCharacterAging(1431, {});
    assert.equal(result.total, 0);
    assert.equal(result.aged, 0);
    assert.equal(result.died, 0);
    assert.equal(result.errors.length, 1);
    assert.match(result.errors[0].error, /Projection store unavailable/);
});

test('annual aging rejects malformed historical character projection results', () => {
    const harness = loadProcessor();
    harness.context.CharacterQueries = {
        getAllCharactersAtYear: () => ({ characters: [] })
    };
    const result = harness.context._processCharacterAging(1431, {});
    assert.equal(result.total, 0);
    assert.equal(result.errors.length, 1);
    assert.match(result.errors[0].error, /invalid character list/);
});


test('annual salary processing reports unavailable historical profession queries', () => {
    const harness = loadProcessor();
    harness.context.getCharacters = () => [{
        id: 'worker-a', name: 'Worker', birthYear: 1400, isDeleted: false,
        professions: [{ id: 'profession-a', paysSalary: true }]
    }];
    harness.context.CharacterQueries = {
        getCharacterAtYear: () => ({ id: 'worker-a', isDeceased: false })
    };
    harness.context.HouseholdQueries = {
        getCharacterHouseholdAtYear: () => ({ id: 'household-a', name: 'House A' })
    };
    const result = harness.context._processCharacterSalaries(1431, {});
    assert.equal(result.errors.length, 1);
    assert.match(result.errors[0].error, /Historical profession queries are unavailable/);
});

test('annual salary preserves prior outcome when historical paysSalary eligibility is unknown', () => {
    const harness = loadProcessor();
    const payments = [];
    harness.context.getCharacters = () => [{
        id: 'worker-a', name: 'Worker', birthYear: 1400, isDeleted: false,
        professions: [{ id: 'profession-a', paysSalary: true }]
    }];
    harness.context.CharacterQueries = {
        getCharacterAtYear: () => ({ id: 'worker-a', isDeceased: false })
    };
    harness.context.HouseholdQueries = {
        getCharacterHouseholdAtYear: () => ({ id: 'household-a', name: 'House A' })
    };
    harness.context.CharacterCommands = {
        getProfessions: () => [{ id: 'profession-a', paysSalary: true }],
        getProfessionAtYear: () => ({
            profession: { id: 'profession-a', paysSalary: true, historicalPaysSalaryUnknown: true },
            historicalPaysSalaryUnknown: true
        })
    };
    harness.context.calculateCharacterSalary = () => ({ success: true, salary: 75 });
    harness.context.receiveSalary = (...args) => { payments.push(args); return { success: true }; };
    const result = harness.context._processCharacterSalaries(1431, {});
    assert.equal(result.paid, 0);
    assert.equal(result.errors.length, 1);
    assert.match(result.errors[0].error, /Historical salary eligibility is unknown/);
    assert.deepEqual(payments, []);
});


test('annual salary processing reverses a stale source when a character has no salary-eligible profession', () => {
    const harness = loadProcessor();
    const reversals = [];
    const sourceKey = 'annual-character-salary:1431:worker-a';
    harness.context.getCharacters = () => [{
        id: 'worker-a', name: 'Worker', birthYear: 1400, isDeleted: false
    }];
    harness.context.CharacterQueries = {
        getCharacterAtYear: () => ({ id: 'worker-a', isDeceased: false })
    };
    harness.context.HouseholdQueries = {
        getCharacterHouseholdAtYear: () => null
    };
    harness.context.CharacterCommands = {
        getProfessions: () => [],
        getProfessionAtYear: () => null
    };
    harness.context.HouseholdState = {
        getAllHouseholds: () => [{ id: 'household-a' }],
        _internal: {
            getHouseholdRecord: () => ({
                economy: {
                    salaryIncomeHistory: [{
                        year: 1431, characterId: 'worker-a', roleId: null,
                        amount: 75, sourceKey: sourceKey
                    }]
                }
            })
        }
    };
    harness.context.HouseholdEconomy = {
        reconcileAnnualSalary: (...args) => {
            reversals.push(args);
            return { success: true };
        }
    };

    const result = harness.context._processCharacterSalaries(1431, {});
    assert.equal(result.reversed, 1);
    assert.equal(result.reversedAmount, 75);
    assert.equal(result.errors.length, 0);
    assert.equal(reversals.length, 1);
    assert.equal(reversals[0][0], 'household-a');
    assert.equal(reversals[0][1], 'worker-a');
    assert.equal(reversals[0][2], null);
    assert.equal(reversals[0][3], 0);
    assert.equal(reversals[0][4], 1431);
    assert.equal(reversals[0][5].sourceKey, sourceKey);
});

test('annual salary processing refuses stale reversal when matching source exists in multiple households', () => {
    const harness = loadProcessor();
    const sourceKey = 'annual-character-salary:1431:worker-a';
    harness.context.getCharacters = () => [];
    harness.context.CharacterQueries = { getCharacterAtYear: () => null };
    harness.context.HouseholdQueries = { getCharacterHouseholdAtYear: () => null };
    harness.context.CharacterCommands = {
        getProfessions: () => [],
        getProfessionAtYear: () => null
    };
    harness.context.HouseholdState = {
        getAllHouseholds: () => [{ id: 'household-a' }, { id: 'household-b' }],
        _internal: {
            getHouseholdRecord: id => ({
                economy: {
                    salaryIncomeHistory: [{
                        year: 1431, characterId: 'worker-a', roleId: null,
                        amount: 75, sourceKey: sourceKey
                    }]
                }
            })
        }
    };
    const reversals = [];
    harness.context.HouseholdEconomy = {
        reconcileAnnualSalary: (...args) => {
            reversals.push(args);
            return { success: true };
        }
    };
    const result = harness.context._processCharacterSalaries(1431, {});
    assert.equal(result.reversed, 0);
    assert.equal(result.errors.length, 1);
    assert.match(result.errors[0].error, /Multiple household salary records/);
    assert.deepEqual(reversals, []);
});


test('annual salary does not reverse prior outcomes when character enumeration is unavailable', () => {
    const harness = loadProcessor();
    const reversals = [];
    harness.context.getCharacters = undefined;
    harness.context.masterData.data.characters = undefined;
    harness.context.HouseholdState = {
        getAllHouseholds: () => [{ id: 'household-a' }],
        _internal: {
            getHouseholdRecord: () => ({
                economy: {
                    salaryIncomeHistory: [{
                        year: 1431, characterId: 'worker-a', roleId: null,
                        amount: 75, sourceKey: 'annual-character-salary:1431:worker-a'
                    }]
                }
            })
        }
    };
    harness.context.HouseholdEconomy = {
        reconcileAnnualSalary: (...args) => { reversals.push(args); return { success: true }; }
    };
    const result = harness.context._processCharacterSalaries(1431, {});
    assert.equal(result.errors.length, 1);
    assert.match(result.errors[0].error, /Character enumeration is unavailable/);
    assert.deepEqual(reversals, []);
});


test('annual salary stale cleanup preserves salary when death occurred in the selected year', () => {
    const harness = loadProcessor();
    const reversals = [];
    harness.context.getCharacters = () => [{
        id: 'worker-a', name: 'Worker', birthYear: 1400, isDeleted: false
    }];
    harness.context.CharacterQueries = {
        getCharacterAtYear: () => ({
            id: 'worker-a', isDeceased: true, deathYear: 1431
        })
    };
    harness.context.HouseholdQueries = {
        getCharacterHouseholdAtYear: () => ({ id: 'household-a', name: 'House A' })
    };
    harness.context.CharacterCommands = {
        getProfessions: () => [],
        getProfessionAtYear: () => null
    };
    harness.context.HouseholdState = {
        getAllHouseholds: () => [{ id: 'household-a' }],
        _internal: {
            getHouseholdRecord: () => ({
                economy: {
                    salaryIncomeHistory: [{
                        year: 1431, characterId: 'worker-a', roleId: null,
                        amount: 75, sourceKey: 'annual-character-salary:1431:worker-a'
                    }]
                }
            })
        }
    };
    harness.context.HouseholdEconomy = {
        reconcileAnnualSalary: (...args) => { reversals.push(args); return { success: true }; }
    };
    const result = harness.context._processCharacterSalaries(1431, {});
    assert.equal(result.reversed, 0);
    assert.deepEqual(reversals, []);
});


test('annual payroll refuses unknown historical profession compensation and preserves prior salary', () => {
    const harness = loadProcessor();
    const payments = [];
    harness.context.getCharacters = () => [{
        id: 'worker-a', name: 'Worker', isDeleted: false,
        professions: [{ id: 'profession-a', paysSalary: true }]
    }];
    harness.context.CharacterQueries = {
        getCharacterAtYear: () => ({ id: 'worker-a', isDeceased: false })
    };
    harness.context.HouseholdQueries = {
        getCharacterHouseholdAtYear: () => ({ id: 'household-a', name: 'House A' })
    };
    harness.context.CharacterCommands = {
        getProfessions: () => [{ id: 'profession-a', paysSalary: true }],
        getProfessionAtYear: () => ({
            profession: { id: 'profession-a', paysSalary: true, historicalSalaryTermsUnknown: true },
            historicalSalaryTermsUnknown: true
        })
    };
    harness.context.calculateCharacterSalary = () => ({ success: true, salary: 900 });
    harness.context.HouseholdEconomy = {
        reconcileAnnualSalary: (...args) => { payments.push(args); return { success: true }; }
    };

    const result = harness.context._processCharacterSalaries(1431, { showToast: false });
    assert.equal(result.paid, 0);
    assert.equal(result.errors.length, 1);
    assert.match(result.errors[0].error, /compensation terms are unknown/);
    assert.deepEqual(payments, []);
});

test('annual salary calculator receives the selected-year profession projection', () => {
    const harness = loadProcessor();
    let receivedOptions = null;
    harness.context.getCharacters = () => [{
        id: 'worker-a', name: 'Worker', isDeleted: false,
        professions: [{ id: 'profession-a', paysSalary: true }]
    }];
    harness.context.CharacterQueries = {
        getCharacterAtYear: () => ({ id: 'worker-a', isDeceased: false })
    };
    harness.context.HouseholdQueries = {
        getCharacterHouseholdAtYear: () => ({ id: 'household-a', name: 'House A' })
    };
    harness.context.CharacterCommands = {
        getProfessions: () => [{ id: 'profession-a', paysSalary: true }],
        getProfessionAtYear: () => ({
            profession: {
                id: 'profession-a', paysSalary: true,
                baseSalary: 1500, customSalary: 1200,
                historicalSalaryTermsUnknown: false
            }
        })
    };
    harness.context.calculateCharacterSalary = (characterId, professionId, options) => {
        receivedOptions = options;
        return { success: true, salary: options.profession.customSalary };
    };
    harness.context.HouseholdEconomy = {
        reconcileAnnualSalary: () => ({ success: true })
    };

    const result = harness.context._processCharacterSalaries(1431, { showToast: false });
    assert.equal(result.paid, 1);
    assert.equal(result.totalAmount, 1200);
    assert.equal(receivedOptions.year, 1431);
    assert.equal(receivedOptions.profession.baseSalary, 1500);
    assert.equal(receivedOptions.profession.customSalary, 1200);
});


test('annual tuition processes graduate roster records and reports historical refunds', () => {
    const harness = loadProcessor();
    harness.context.EducationState = {
        getAllInstitutions: () => [{
            id: 'school-a',
            name: 'School A',
            ownershipType: 'private',
            students: [],
            graduates: [{
                studentId: 'student-a',
                enrollmentYear: 1400,
                graduated: true,
                graduationYear: 1420
            }]
        }]
    };
    harness.context.HouseholdQueries = {
        getCharacterHouseholdAtYear: () => null
    };
    const calls = [];
    harness.context.EducationCommands = {
        chargeAnnualTuition: (institutionId, studentId, year, commandOptions) => {
            calls.push({ institutionId, studentId, year, household: commandOptions.household });
            return {
                success: true,
                reversed: true,
                refundedAmount: 125,
                amount: 0,
                householdId: 'original-household',
                year
            };
        }
    };

    const result = harness.context._processTuitionPayments(1431, {});
    assert.equal(result.total, 1);
    assert.equal(result.processed, 1);
    assert.equal(result.refunded, 1);
    assert.equal(result.refundedAmount, 125);
    assert.equal(result.details[0].paymentStatus, 'refunded');
    assert.equal(result.details[0].householdId, 'original-household');
    assert.deepEqual(calls, [{
        institutionId: 'school-a',
        studentId: 'student-a',
        year: 1431,
        household: null
    }]);
});


test('annual tuition dry-run separates refund previews from completed refunds', () => {
    const harness = loadProcessor();
    harness.context.EducationState = {
        getAllInstitutions: () => [{
            id: 'school-a',
            name: 'School A',
            students: [],
            graduates: [{ studentId: 'student-a', enrollmentYear: 1400, graduated: true, graduationYear: 1420 }]
        }]
    };
    harness.context.EducationCommands = {
        chargeAnnualTuition: () => ({
            success: true,
            preview: true,
            reversed: true,
            refundedAmount: 125,
            amount: 0,
            householdId: 'original-household'
        })
    };

    const result = harness.context._processTuitionPayments(1431, { dryRun: true });
    assert.equal(result.refunded, 0);
    assert.equal(result.refundedAmount, 0);
    assert.equal(result.refundPreviewAmount, 125);
    assert.equal(result.details[0].paymentStatus, 'refund-preview');
});

test('full annual pipeline passes preflight and completes every configured stage', () => {
    const harness = loadProcessor();
    const calls = [];
    const loggedEvents = [];
    harness.context.logEvent = (...args) => { loggedEvents.push(args); };
    const mark = name => { calls.push(name); };
    harness.context.getCharacters = () => [];
    harness.context.CharacterQueries = {
        getAllCharactersAtYear: () => { mark('life-state'); return []; },
        getCharacterAtYear: () => null
    };
    harness.context.HouseholdQueries = { getCharacterHouseholdAtYear: () => null };
    harness.context.CharacterCommands = {
        getProfessions: () => [],
        getProfessionAtYear: () => null,
    };
    harness.context.HouseholdQueries = {
        getCharacterHouseholdAtYear: () => null,
        getAllHouseholds: () => [{ id: 'house-a', name: 'House A' }]
    };
    harness.context.HouseholdState = {
        _internal: { getHouseholdRecord: () => ({ economy: { salaryIncomeHistory: [] } }) }
    };
    harness.context.HouseholdEconomy = {
        reconcileAnnualSalary: () => ({ success: true }),
        getHouseholdWealthAtYear: () => ({ known: true, wealth: 0 }),
        processAnnualEconomy: () => { mark('household-economy'); return { success: true }; }
    };
    harness.context.EducationState = { getAllInstitutions: () => [] };
    harness.context.EducationCommands = {
        chargeAnnualTuition: () => ({ success: true }),
        processAllSchoolFinances: () => { mark('education-finances'); return { success: true, publicFunding: [], privateProfits: [], errors: [], totalFunding: 0, totalProfit: 0 }; }
    };
    harness.context.EducationAnnual = {
        processAnnualEducation: () => { mark('education'); return { success: true, processedStudentCount: 0, skillGains: [], withdrawals: [], readyForGraduation: [], errors: [] }; }
    };
    harness.context.ApprenticeshipCommands = { advanceApprenticeshipSkills: () => { mark('apprenticeships'); return { success: true, data: { advanced: [], failed: [] } }; } };
    harness.context.GovernmentCommands = {
        processGovernmentSalaries: () => { mark('government-payroll'); return { success: true, paid: 0, totalSalaryPaid: 0, details: [], errors: [] }; },
        collectAllHouseholdTaxes: () => { mark('taxes'); return { success: true, totalHouseholds: 0, totalCollected: 0, errors: [] }; }
    };
    harness.context.IndustryQueries = { getAllEnterprises: () => [] };
    harness.context.IndustryProcessor = { processAllEnterprises: () => { mark('industry'); return { success: true, attempted: 0, processed: 0, skipped: 0, failed: 0, failures: [] }; } };
    harness.context.ResidenceSystem = { processAnnualVacancy: () => { mark('residences'); return { success: true, total: 0, updated: 0, details: [], errors: [] }; } };
    harness.context.SettlementQueries = { getAllSettlements: () => [] };
    harness.context.SettlementAnnualProcessor = { processAllSettlementsAnnual: () => { mark('settlements'); return { success: true, processed: 0, skipped: 0, failed: 0, failures: [] }; } };

    const result = harness.context.processFullAnnualUpdate(1440, { showToast: false, collectTaxes: false, processResidences: false });
    assert.equal(result.success, true);
    assert.equal(result.persistence.saved, true);
    assert.equal(harness.data.annualProcessingRuns[0].status, 'complete');
    assert.deepEqual(calls, ['life-state', 'life-state', 'education', 'apprenticeships', 'education-finances', 'government-payroll', 'industry', 'household-economy', 'settlements']);
    assert.equal(loggedEvents.length, 1);
    assert.doesNotMatch(loggedEvents[0][2], /households taxed/);
});
