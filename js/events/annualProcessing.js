/**
 * =============================================================================
 * STILL WATERS - ANNUAL PROCESSING (annualProcessing.js)
 * =============================================================================
 * 
 * PURPOSE: Selected-year annual processing for supported world systems.
 * 
 * UPDATED: Added government salary processing
 * UPDATED: Added character salary processing
 * UPDATED: Added tuition processing
 * UPDATED: Added education finances (public school funding + private school profit)
 * 
 * DEPENDENCIES:
 *   - accessors.js (getCharacters, getPlaces, getCurrentYear, saveMasterData)
 *   - time.js (calculateAge, getCurrentYearSafe)
 *   - character-queries.js (historical character life-state projection)
 *   - character-commands.js (dated profession and compensation projection)
 *   - household-economy.js (HouseholdEconomy - for annual wealth processing, salary receipt)
 *   - education-commands.js (EducationCommands - for tuition calculation)
 *   - education-annual.js (EducationAnnual - student learning, readiness, budgets)
 *   - apprenticeship-commands.js (annual apprenticeship skill progression)
 *   - government-commands.js (GovernmentCommands - for salary/tax processing)
 *   - residence-system.js (ResidenceSystem - for vacancy processing)
 *   - randomness.js (chance, randomInt)
 * 
 * =============================================================================
 */

(function() {
    'use strict';

    // =========================================================================
    // 1. RECURSION GUARD
    // =========================================================================

    var _processingAnnual = false;

    // =========================================================================
    // 2. DEPENDENCY WRAPPERS
    // =========================================================================

    function _getCurrentYear() {
    // Delegates to time.js — do not add fallback logic here.
    return typeof window.getCurrentYearSafe === 'function'
        ? window.getCurrentYearSafe()
        : 1250;
}

    function _getCharacters() {
        if (typeof window.getCharacters === 'function') {
            return window.getCharacters();
        }
        return window.masterData?.data?.characters || [];
    }

    function _getPlaces() {
        if (typeof window.getPlaces === 'function') {
            return window.getPlaces();
        }
        return window.masterData?.data?.places || [];
    }

    // HouseholdQueries owns the public household enumeration API. HouseholdState
    // intentionally exposes canonical records only through its internal facade.
    // Keep the state fallback for older integrations, but prefer the query layer.
    function _getHouseholds() {
        if (window.HouseholdQueries &&
            typeof window.HouseholdQueries.getAllHouseholds === 'function') {
            return window.HouseholdQueries.getAllHouseholds({ includeDeprecated: false });
        }
        if (window.HouseholdState &&
            typeof window.HouseholdState.getAllHouseholds === 'function') {
            return window.HouseholdState.getAllHouseholds({ includeDeprecated: false });
        }
        return null;
    }

    function _saveMasterData() {
        if (typeof window.saveMasterData !== 'function') {
            return false;
        }
        return window.saveMasterData() === true;
    }

    // Read-only readiness check. Run this before writing the permanent year lock.
    function getAnnualProcessingPreflight(year, options) {
        options = options || {};
        var blockers = [];
        var data = window.masterData && window.masterData.data;
        if (typeof window.isValidYear !== 'function' || window.isValidYear(year) !== true) blockers.push('Invalid world year.');
        if (options.dryRun === true) blockers.push('Annual dry-run is unavailable because not every processing stage guarantees read-only behaviour. No stages were run.');
        if (!data || typeof data !== 'object') blockers.push('World data is unavailable.');
        else if (data.annualProcessingRuns !== undefined && !Array.isArray(data.annualProcessingRuns)) blockers.push('Annual-processing run ledger is malformed.');
        else if (Array.isArray(data.annualProcessingRuns) && data.annualProcessingRuns.some(function (run) { return run && Number(run.year) === Number(year); })) blockers.push('Annual processing for year ' + year + ' has already been attempted.');
        function need(label, owner, method) { if (!owner || typeof owner[method] !== 'function') blockers.push(label + ' is unavailable.'); }
        var checkedCollections = Object.create(null);
        function verifyList(label, key, owner, method, args) {
            if (checkedCollections[key] || !owner || typeof owner[method] !== 'function') return;
            checkedCollections[key] = true;
            try {
                var value = owner[method].apply(owner, args || []);
                if (!Array.isArray(value)) blockers.push(label + ' did not return a valid list.');
            } catch (error) {
                blockers.push(label + ' could not be read: ' + (error && error.message || error));
            }
        }
        if (options.processAging !== false) {
            need('Historical character projection', window.CharacterQueries, 'getAllCharactersAtYear');
            verifyList('Historical character projection', 'characters', window.CharacterQueries, 'getAllCharactersAtYear', [year, { includeDeceased: true }]);
        }
        if (options.processSalaries !== false) {
            if (typeof window.getCharacters === 'function') {
                verifyList('Character enumeration', 'liveCharacters', window, 'getCharacters');
            } else if (!(data && Array.isArray(data.characters))) blockers.push('Character enumeration is unavailable.');
            need('Historical character lookup', window.CharacterQueries, 'getCharacterAtYear');
            need('Historical household lookup', window.HouseholdQueries, 'getCharacterHouseholdAtYear');
            need('Historical profession lookup', window.CharacterCommands, 'getProfessions');
            need('Historical profession projection', window.CharacterCommands, 'getProfessionAtYear');
            if (!(window.HouseholdEconomy && (typeof window.HouseholdEconomy.reconcileAnnualSalary === 'function' || typeof window.HouseholdEconomy.receiveSalary === 'function') || typeof window.receiveSalary === 'function')) blockers.push('Household salary reconciliation is unavailable.');
            need('Household enumeration', window.HouseholdQueries, 'getAllHouseholds');
            verifyList('Household enumeration', 'households', window.HouseholdQueries, 'getAllHouseholds', [{ includeDeprecated: false }]);
            if (!window.HouseholdState || !window.HouseholdState._internal || typeof window.HouseholdState._internal.getHouseholdRecord !== 'function') blockers.push('Household salary-history access is unavailable.');
        }
        if (options.processTuition !== false) {
            need('Education institution enumeration', window.EducationState, 'getAllInstitutions');
            verifyList('Education institution enumeration', 'institutions', window.EducationState, 'getAllInstitutions');
            need('Annual tuition command', window.EducationCommands, 'chargeAnnualTuition');
            need('Historical student lookup', window.CharacterQueries, 'getCharacterAtYear');
            need('Historical student household lookup', window.HouseholdQueries, 'getCharacterHouseholdAtYear');
            need('Historical household wealth lookup', window.HouseholdEconomy, 'getHouseholdWealthAtYear');
        }
        if (options.processEducation !== false) {
            need('Education institution enumeration', window.EducationState, 'getAllInstitutions');
            verifyList('Education institution enumeration', 'institutions', window.EducationState, 'getAllInstitutions');
            need('Annual education progression', window.EducationAnnual, 'processAnnualEducation');
            if (Number(year) !== Number(_getCurrentYear())) blockers.push('Annual education progression only supports the current world year.');
        }
        if (options.processApprenticeships !== false) need('Annual apprenticeship progression', window.ApprenticeshipCommands, 'advanceApprenticeshipSkills');
        if (options.processEducationFinances !== false) {
            if (!(window.EducationAnnual && typeof window.EducationAnnual._processSchoolFinances === 'function') && !(window.EducationCommands && typeof window.EducationCommands.processAllSchoolFinances === 'function')) blockers.push('Annual education finance processing is unavailable.');
            need('Education institution enumeration', window.EducationState, 'getAllInstitutions');
            verifyList('Education institution enumeration', 'institutions', window.EducationState, 'getAllInstitutions');
        }
        if (options.processGovernmentSalaries !== false) need('Government salary processing', window.GovernmentCommands, 'processGovernmentSalaries');
        if (options.collectTaxes !== false) need('Household tax collection', window.GovernmentCommands, 'collectAllHouseholdTaxes');
        if (options.processIndustry !== false) {
            need('Industry annual processing', window.IndustryProcessor, 'processAllEnterprises');
            need('Enterprise enumeration', window.IndustryQueries, 'getAllEnterprises');
            verifyList('Enterprise enumeration', 'enterprises', window.IndustryQueries, 'getAllEnterprises');
        }
        if (options.processHouseholdEconomy !== false) { need('Household enumeration', window.HouseholdQueries, 'getAllHouseholds'); verifyList('Household enumeration', 'households', window.HouseholdQueries, 'getAllHouseholds', [{ includeDeprecated: false }]); need('Household annual economy', window.HouseholdEconomy, 'processAnnualEconomy'); }
        if (options.processResidences !== false) need('Annual residence vacancy processing', window.ResidenceSystem, 'processAnnualVacancy');
        if (options.processSettlements !== false) {
            need('Settlement annual processing', window.SettlementAnnualProcessor, 'processAllSettlementsAnnual');
            need('Settlement enumeration', window.SettlementQueries, 'getAllSettlements');
            verifyList('Settlement enumeration', 'settlements', window.SettlementQueries, 'getAllSettlements');
        }
        return { success: blockers.length === 0, ready: blockers.length === 0, year: year, blockers: blockers };
    }
    function _showToast(message, type) {
        if (typeof window._showToast === 'function') {
            window._showToast(message, type);
        } else if (typeof window.showToast === 'function') {
            window.showToast(message, type);
        } else if (typeof window.showToastMessage === 'function') {
            window.showToastMessage(message, type);
        }
    }

    function _logEvent(category, type, message, subjects) {
        if (typeof window.logEvent === 'function') {
            window.logEvent(category, type, message, subjects);
        }
    }

    function _chance(probability) {
        if (typeof window.chance === 'function') {
            return window.chance(probability);
        }
        return Math.random() < probability;
    }

    function _randomInt(min, max) {
        if (typeof window.randomInt === 'function') {
            return window.randomInt(min, max);
        }
        return Math.floor(Math.random() * (max - min + 1)) + min;
    }

    // =========================================================================
    // 3. CHARACTER SALARY PROCESSING
    // =========================================================================

    function _processCharacterSalaries(year, options) {
        options = options || {};
        var dryRun = options.dryRun || false;
        var showToast = options.showToast !== false;

        var hasCharacterEnumeration = typeof window.getCharacters === 'function' ||
            (window.masterData && window.masterData.data &&
                Array.isArray(window.masterData.data.characters));
        var characters = _getCharacters();
        var results = {
            total: 0,
            processed: 0,
            paid: 0,
            totalAmount: 0,
            reversed: 0,
            reversedAmount: 0,
            details: [],
            errors: []
        };
        var activeSalarySources = Object.create(null);
        var preservedSalarySources = Object.create(null);

        if (!hasCharacterEnumeration || !Array.isArray(characters)) {
            results.errors.push({
                system: 'character_salary',
                error: 'Character enumeration is unavailable or malformed; annual salary outcomes were not reconciled.'
            });
            return results;
        }

        if (!window.CharacterQueries ||
            typeof window.CharacterQueries.getCharacterAtYear !== 'function') {
            results.errors.push({
                system: 'character_salary',
                error: 'Historical character projections are unavailable; annual salary eligibility could not be evaluated.'
            });
            return results;
        }
        if (!window.HouseholdQueries ||
            typeof window.HouseholdQueries.getCharacterHouseholdAtYear !== 'function') {
            results.errors.push({
                system: 'character_salary',
                error: 'Historical household membership queries are unavailable; annual salary recipients could not be resolved.'
            });
            return results;
        }
        if (!window.CharacterCommands ||
            typeof window.CharacterCommands.getProfessions !== 'function' ||
            typeof window.CharacterCommands.getProfessionAtYear !== 'function') {
            results.errors.push({
                system: 'character_salary',
                error: 'Historical profession queries are unavailable; annual salary eligibility could not be evaluated.'
            });
            return results;
        }

        for (var i = 0; i < characters.length; i++) {
            var char = characters[i];
            if (!char) continue;
            var salarySourceKey = 'annual-character-salary:' + year + ':' + char.id;
            if (char.isDeleted) {
                preservedSalarySources[salarySourceKey] = true;
                continue;
            }

            // Annual processing is explicitly year-scoped. The live character
            // record may now be deceased even though the person was alive in
            // the selected historical snapshot (or vice versa).
            var historicalCharacter = window.CharacterQueries.getCharacterAtYear(char.id, year);
            if (!historicalCharacter) {
                if (typeof char.birthYear === 'number' && char.birthYear > year) {
                    continue;
                }
                preservedSalarySources[salarySourceKey] = true;
                results.errors.push({
                    characterId: char.id,
                    characterName: char.name,
                    error: 'Historical character projection is missing for a character who should exist in the selected year.'
                });
                continue;
            }
            if (historicalCharacter.isDeceased === true) {
                // A death recorded in the selected year may still leave the
                // person entitled to that year's salary. Only a death before
                // the selected year makes the old annual source stale.
                if (typeof historicalCharacter.deathYear !== 'number' ||
                    historicalCharacter.deathYear >= year) {
                    preservedSalarySources[salarySourceKey] = true;
                }
                continue;
            }

            var household = _getCharacterHouseholdAtYear(char.id, year);

            // Resolve profession eligibility against the selected year. The
            // live character record may contain a profession that starts later
            // than this snapshot, so current profession membership is not a
            // sufficient historical eligibility check.
            var currentProfessions = window.CharacterCommands.getProfessions(char.id, year);
            if (!Array.isArray(currentProfessions)) {
                preservedSalarySources[salarySourceKey] = true;
                results.errors.push({
                    characterId: char.id,
                    characterName: char.name,
                    error: 'Historical profession query returned an invalid profession list.'
                });
                continue;
            }
            if (currentProfessions.length === 0) {
                continue;
            }

            var characterSalaries = [];
            var salaryCalculationFailed = false;

            for (var j = 0; j < currentProfessions.length; j++) {
                var prof = currentProfessions[j];
                if (!prof) continue;
                var historicalProfession = window.CharacterCommands.getProfessionAtYear(
                    char.id, prof.id, year);
                if (!historicalProfession || !historicalProfession.profession) {
                    salaryCalculationFailed = true;
                    results.errors.push({
                        characterId: char.id,
                        characterName: char.name,
                        roleId: prof.id,
                        error: 'Historical profession projection is unavailable; prior annual salary was preserved.'
                    });
                    continue;
                }
                if (historicalProfession.historicalPaysSalaryUnknown === true ||
                    historicalProfession.profession.historicalPaysSalaryUnknown === true ||
                    historicalProfession.historicalSalaryTermsUnknown === true ||
                    historicalProfession.profession.historicalSalaryTermsUnknown === true) {
                    salaryCalculationFailed = true;
                    results.errors.push({
                        characterId: char.id,
                        characterName: char.name,
                        roleId: prof.id,
                        error: 'Historical salary eligibility is unknown or compensation terms are unknown for this profession; prior annual salary was preserved.'
                    });
                    continue;
                }
                prof = historicalProfession.profession;
                if (prof.paysSalary === false) continue;

                try {
                    var salaryResult = _calculateCharacterSalary(char.id, prof.id, {
                        year: year,
                        profession: prof
                    });
                    if (!salaryResult || salaryResult.success !== true ||
                        typeof salaryResult.salary !== 'number' ||
                        !isFinite(salaryResult.salary) || salaryResult.salary < 0) {
                        salaryCalculationFailed = true;
                        results.errors.push({
                            characterId: char.id,
                            characterName: char.name,
                            roleId: prof.id,
                            error: salaryResult && salaryResult.reason
                                ? salaryResult.reason
                                : 'Salary calculation returned no valid annual amount.'
                        });
                        continue;
                    }
                    if (salaryResult.salary > 0) {
                        characterSalaries.push({
                            profession: prof,
                            salary: salaryResult.salary,
                            breakdown: salaryResult.breakdown
                        });
                    }
                } catch (e) {
                    salaryCalculationFailed = true;
                    results.errors.push({
                        characterId: char.id,
                        characterName: char.name,
                        roleId: prof.id,
                        error: e.message || 'Unknown error'
                    });
                }
            }

            // A character's annual salary is one aggregate outcome. If any
            // eligible profession failed to calculate, committing the partial
            // sum would silently overwrite a previously reconciled full salary.
            // Leave the prior outcome untouched and report the whole character
            // as failed so a later retry can safely calculate every role.
            if (salaryCalculationFailed) {
                preservedSalarySources[salarySourceKey] = true;
                results.total++;
                results.details.push({
                    characterId: char.id,
                    characterName: char.name,
                    householdId: household ? household.id : null,
                    householdName: household ? household.name : null,
                    salaries: characterSalaries,
                    paymentStatus: 'failed',
                    error: 'At least one profession salary could not be calculated; prior annual salary was preserved.'
                });
                continue;
            }

            if (characterSalaries.length === 0) {
                continue;
            }

            var totalSalary = 0;
            for (var j = 0; j < characterSalaries.length; j++) {
                totalSalary += characterSalaries[j].salary;
            }

            if (totalSalary > 0) {
                if (!household) {
                    results.total++;
                    results.errors.push({
                        characterId: char.id,
                        characterName: char.name,
                        error: 'No household membership exists for this salary earner in the selected year.'
                    });
                    results.details.push({
                        characterId: char.id,
                        characterName: char.name,
                        householdId: null,
                        householdName: null,
                        totalSalary: totalSalary,
                        salaries: characterSalaries,
                        paymentStatus: 'failed'
                    });
                    continue;
                }

                results.processed++;

                var paymentResult = dryRun
                    ? { success: true, preview: true }
                    : _receiveSalary(household.id, char.id, null, totalSalary, year);
                var paymentSucceeded = paymentResult === true ||
                    (paymentResult && paymentResult.success === true);

                if (!paymentSucceeded) {
                    preservedSalarySources[salarySourceKey] = true;
                    results.errors.push({
                        characterId: char.id,
                        characterName: char.name,
                        householdId: household.id,
                        error: paymentResult && paymentResult.reason
                            ? paymentResult.reason
                            : 'Salary payment could not be recorded.'
                    });
                    results.details.push({
                        characterId: char.id,
                        characterName: char.name,
                        householdId: household.id,
                        householdName: household.name,
                        totalSalary: totalSalary,
                        salaries: characterSalaries,
                        paymentStatus: 'failed'
                    });
                    results.total++;
                    continue;
                }
                activeSalarySources[salarySourceKey] = true;
                results.paid++;
                results.totalAmount += totalSalary;
                results.details.push({
                    characterId: char.id,
                    characterName: char.name,
                    householdId: household.id,
                    householdName: household.name,
                    totalSalary: totalSalary,
                    salaries: characterSalaries,
                    paymentStatus: dryRun ? 'preview' : 'paid'
                });
            }

            results.total++;
        }

        if (!dryRun) {
            _reverseStaleAnnualCharacterSalarySources(
                year, activeSalarySources, preservedSalarySources, results
            );
        }

        return results;
    }

    function _reverseStaleAnnualCharacterSalarySources(year, activeSources, preservedSources, results) {
        var state = window.HouseholdState;
        var economy = window.HouseholdEconomy;
        var households = _getHouseholds();
        if (!Array.isArray(households) ||
            !state || !state._internal ||
            typeof state._internal.getHouseholdRecord !== 'function') {
            results.errors.push({
                system: 'character_salary',
                error: 'Household enumeration or canonical household records are unavailable; stale annual salary reconciliation could not run.'
            });
            return;
        }
        var prefix = 'annual-character-salary:' + year + ':';
        var candidates = Object.create(null);
        for (var hi = 0; hi < households.length; hi++) {
            var household = households[hi];
            if (!household || !household.id) continue;
            var record = state._internal.getHouseholdRecord(household.id);
            var history = record && record.economy && record.economy.salaryIncomeHistory;
            if (!Array.isArray(history)) continue;
            for (var si = 0; si < history.length; si++) {
                var entry = history[si];
                if (!entry || entry.year !== year || typeof entry.characterId !== 'string') continue;
                var sourceKey = typeof entry.sourceKey === 'string' && entry.sourceKey
                    ? entry.sourceKey
                    : prefix + entry.characterId;
                if (sourceKey.indexOf(prefix) !== 0 ||
                    activeSources[sourceKey] || preservedSources[sourceKey]) continue;
                if (typeof entry.amount !== 'number' || !isFinite(entry.amount) || entry.amount <= 0) continue;
                if (!candidates[sourceKey]) candidates[sourceKey] = [];
                candidates[sourceKey].push({
                    householdId: household.id,
                    characterId: entry.characterId,
                    roleId: entry.roleId || null,
                    amount: entry.amount
                });
            }
        }

        var candidateKeys = Object.keys(candidates);
        if (candidateKeys.length > 0 &&
            (!economy || typeof economy.reconcileAnnualSalary !== 'function')) {
            results.errors.push({
                system: 'character_salary',
                error: 'Stale annual salary reconciliation is unavailable; previous salary credits may remain.'
            });
            return;
        }

        candidateKeys.forEach(function(sourceKey) {
            var matches = candidates[sourceKey];
            if (matches.length !== 1) {
                results.errors.push({
                    system: 'character_salary',
                    sourceKey: sourceKey,
                    error: 'Multiple household salary records match this annual source; stale reversal was refused.'
                });
                return;
            }
            var stale = matches[0];
            var reversal = economy.reconcileAnnualSalary(
                stale.householdId,
                stale.characterId,
                stale.roleId,
                0,
                year,
                { sourceKey: sourceKey }
            );
            if (!reversal || reversal.success !== true) {
                results.errors.push({
                    system: 'character_salary',
                    sourceKey: sourceKey,
                    householdId: stale.householdId,
                    characterId: stale.characterId,
                    error: reversal && reversal.reason
                        ? reversal.reason : 'Stale annual salary could not be reversed.'
                });
                return;
            }
            results.reversed++;
            results.reversedAmount += stale.amount;
            results.details.push({
                characterId: stale.characterId,
                householdId: stale.householdId,
                reversedAmount: stale.amount,
                paymentStatus: 'reversed'
            });
        });
    }

    function _getCharacterHousehold(characterId) {
        if (typeof window.getCharacterHousehold === 'function') {
            return window.getCharacterHousehold(characterId);
        }
        if (typeof window.HouseholdState !== 'undefined' && window.HouseholdState.getCharacterHousehold) {
            return window.HouseholdState.getCharacterHousehold(characterId);
        }
        return null;
    }

    function _getCharacterHouseholdAtYear(characterId, year) {
        if (window.HouseholdQueries &&
            typeof window.HouseholdQueries.getCharacterHouseholdAtYear === 'function') {
            return window.HouseholdQueries.getCharacterHouseholdAtYear(characterId, year);
        }
        return null;
    }

    function _calculateCharacterSalary(characterId, roleId, options) {
        if (typeof window.calculateCharacterSalary === 'function') {
            return window.calculateCharacterSalary(characterId, roleId, options);
        }
        if (typeof window.CharacterCommands !== 'undefined' &&
            typeof window.CharacterCommands.calculateCharacterSalary === 'function') {
            return window.CharacterCommands.calculateCharacterSalary(characterId, roleId, options);
        }

        // Profession compensation fields are annual G amounts. The selected-year
        // projection has already resolved dated compensationHistory, so use its
        // custom override when present and otherwise its base annual salary.
        // Never substitute zero for malformed or unknown terms.
        var profession = options && options.profession;
        if (!profession || typeof profession !== 'object') {
            return { success: false, reason: 'Selected-year profession compensation is unavailable.' };
        }
        if (profession.paysSalary === false) {
            return { success: true, salary: 0, breakdown: { source: 'not-salary-eligible' } };
        }
        var useCustomSalary = profession.customSalary !== null &&
            profession.customSalary !== undefined;
        var salary = useCustomSalary ? profession.customSalary : profession.baseSalary;
        if (typeof salary !== 'number' || !isFinite(salary) || salary < 0) {
            return { success: false, reason: 'Selected-year profession has no valid annual salary amount.' };
        }
        return {
            success: true,
            salary: salary,
            breakdown: {
                source: useCustomSalary ? 'customSalary' : 'baseSalary',
                currency: 'G',
                period: 'annual'
            }
        };
    }

    function _receiveSalary(householdId, characterId, roleId, amount, year) {
        if (window.HouseholdEconomy &&
            typeof window.HouseholdEconomy.reconcileAnnualSalary === 'function') {
            return window.HouseholdEconomy.reconcileAnnualSalary(
                householdId, characterId, roleId, amount, year
            );
        }
        // Compatibility fallback for reduced test harnesses and older integrations.
        if (typeof window.receiveSalary === 'function') {
            return window.receiveSalary(householdId, characterId, roleId, amount, year);
        }
        if (window.HouseholdEconomy && typeof window.HouseholdEconomy.receiveSalary === 'function') {
            return window.HouseholdEconomy.receiveSalary(householdId, characterId, roleId, amount, year);
        }
        return false;
    }

    // =========================================================================
    // 4. TUITION PROCESSING
    // =========================================================================

    function _processTuitionPayments(year, options) {
        options = options || {};
        var dryRun = options.dryRun === true;

        var institutions = [];
        var educationStateAvailable = typeof window.EducationState !== 'undefined' &&
            typeof window.EducationState.getAllInstitutions === 'function';
        if (educationStateAvailable) {
            institutions = window.EducationState.getAllInstitutions();
        }

        var results = {
            total: 0,
            processed: 0,
            paid: 0,
            refunded: 0,
            totalAmount: 0,
            paidAmount: 0,
            refundedAmount: 0,
            refundPreviewAmount: 0,
            details: [],
            errors: []
        };

        if (!educationStateAvailable || !Array.isArray(institutions)) {
            results.errors.push({
                system: 'tuition',
                error: !educationStateAvailable
                    ? 'EducationState.getAllInstitutions is not available; tuition obligations could not be enumerated.'
                    : 'EducationState.getAllInstitutions did not return a valid institution list.'
            });
            return results;
        }

        if (!window.EducationCommands ||
            typeof window.EducationCommands.chargeAnnualTuition !== 'function') {
            results.errors.push({
                system: 'tuition',
                error: 'EducationCommands.chargeAnnualTuition is not available; source-keyed tuition transactions cannot be processed.'
            });
            return results;
        }

        for (var i = 0; i < institutions.length; i++) {
            var inst = institutions[i];
            if (!inst) continue;
            var enrolledStudents = Array.isArray(inst.students) ? inst.students : [];
            var graduates = Array.isArray(inst.graduates) ? inst.graduates : [];
            var tuitionStudents = enrolledStudents.concat(graduates);
            if (tuitionStudents.length === 0) continue;

            var seenStudentIds = Object.create(null);
            for (var j = 0; j < tuitionStudents.length; j++) {
                var studentRecord = tuitionStudents[j];
                if (!studentRecord || typeof studentRecord.studentId !== 'string' ||
                    !studentRecord.studentId) continue;

                if (seenStudentIds[studentRecord.studentId]) {
                    results.errors.push({
                        institutionId: inst.id,
                        studentId: studentRecord.studentId,
                        error: 'Student appears in both current and graduate institution rosters; tuition was not processed twice.'
                    });
                    continue;
                }
                seenStudentIds[studentRecord.studentId] = true;
                var enrollmentYear = typeof studentRecord.enrollmentYear === 'number'
                    ? studentRecord.enrollmentYear : null;
                if (enrollmentYear !== null && year <= enrollmentYear) continue;
                results.total++;

                var household = null;
                if (window.HouseholdQueries &&
                    typeof window.HouseholdQueries.getCharacterHouseholdAtYear === 'function') {
                    try {
                        household = window.HouseholdQueries.getCharacterHouseholdAtYear(
                            studentRecord.studentId, year
                        );
                    } catch (householdError) {
                        household = null;
                    }
                }

                var availableWealth = null;
                if (household && window.HouseholdEconomy &&
                    typeof window.HouseholdEconomy.getHouseholdWealthAtYear === 'function') {
                    try {
                        var wealthProjection = window.HouseholdEconomy.getHouseholdWealthAtYear(
                            household.id, year
                        );
                        if (wealthProjection && wealthProjection.known === true &&
                            typeof wealthProjection.wealth === 'number' &&
                            isFinite(wealthProjection.wealth)) {
                            availableWealth = wealthProjection.wealth;
                        }
                    } catch (wealthError) {
                        availableWealth = null;
                    }
                }

                var currentWorldYear = typeof window.getCurrentYear === 'function'
                    ? Number(window.getCurrentYear())
                    : (typeof window.getCurrentYearSafe === 'function'
                        ? Number(window.getCurrentYearSafe()) : null);
                var requireHistoricalWealth = !Number.isInteger(currentWorldYear) ||
                    Number(year) !== currentWorldYear;

                var paymentResult;
                try {
                    paymentResult = window.EducationCommands.chargeAnnualTuition(
                        inst.id, studentRecord.studentId, year, {
                            persist: false,
                            dryRun: dryRun,
                            household: household,
                            requireHousehold: true,
                            availableWealth: availableWealth,
                            requireKnownWealth: requireHistoricalWealth
                        }
                    );
                } catch (paymentError) {
                    paymentResult = {
                        success: false,
                        reason: paymentError && paymentError.message
                            ? paymentError.message : 'Annual tuition command threw.'
                    };
                }

                results.processed++;
                if (!paymentResult || paymentResult.success !== true) {
                    var failedAmount = paymentResult && typeof paymentResult.amount === 'number'
                        ? paymentResult.amount : 0;
                    results.totalAmount += failedAmount;
                    var failure = {
                        institutionId: inst.id,
                        studentId: studentRecord.studentId,
                        householdId: household ? household.id : null,
                        error: paymentResult && paymentResult.reason
                            ? paymentResult.reason : 'Annual tuition transaction failed.'
                    };
                    results.errors.push(failure);
                    results.details.push({
                        institutionId: inst.id,
                        institutionName: inst.name,
                        studentId: studentRecord.studentId,
                        householdId: household ? household.id : null,
                        tuition: failedAmount,
                        paymentStatus: 'failed',
                        error: failure.error
                    });
                    continue;
                }

                var detail = {
                    institutionId: inst.id,
                    institutionName: inst.name,
                    studentId: studentRecord.studentId,
                    householdId: paymentResult.householdId ||
                        (household ? household.id : null),
                    tuition: typeof paymentResult.amount === 'number'
                        ? paymentResult.amount : 0,
                    paymentStatus: 'skipped',
                    reason: paymentResult.reason || null
                };

                if (paymentResult.reversed === true) {
                    detail.paymentStatus = dryRun ? 'refund-preview' : 'refunded';
                    detail.refundedAmount = paymentResult.refundedAmount || 0;
                    if (dryRun) {
                        results.refundPreviewAmount += paymentResult.refundedAmount || 0;
                    } else {
                        results.refundedAmount += paymentResult.refundedAmount || 0;
                        results.refunded++;
                    }
                } else if (paymentResult.preview === true) {
                    detail.paymentStatus = 'preview';
                    results.totalAmount += paymentResult.amount || 0;
                } else if (paymentResult.skipped === true) {
                    detail.paymentStatus = paymentResult.alreadyPaid === true
                        ? 'alreadyPaid' : 'skipped';
                    if (paymentResult.alreadyPaid === true) {
                        results.totalAmount += paymentResult.amount || 0;
                    }
                } else {
                    detail.paymentStatus = 'paid';
                    results.totalAmount += paymentResult.amount || 0;
                    if (!dryRun) {
                        results.paid++;
                        results.paidAmount += paymentResult.amount || 0;
                    }
                }

                results.details.push(detail);
            }
        }

        return results;
    }

    function _calculateTuition(institutionId, year) {
        if (typeof window.calculateTuition === 'function') {
            return window.calculateTuition(institutionId, year);
        }
        if (typeof window.EducationCommands !== 'undefined' && window.EducationCommands.calculateTuition) {
            return window.EducationCommands.calculateTuition(institutionId, year);
        }
        return { success: false, reason: 'Tuition calculation not available' };
    }

    function _trackTuitionExpense(householdId, tuition, institutionId, studentId, year) {
        if (typeof window.trackTuitionExpense === 'function') {
            return window.trackTuitionExpense(householdId, tuition, institutionId, studentId, year);
        }
        if (typeof window.HouseholdEconomy !== 'undefined' && window.HouseholdEconomy.trackTuitionExpense) {
            return window.HouseholdEconomy.trackTuitionExpense(householdId, tuition, institutionId, studentId, year);
        }
        return false;
    }

    function _updateHouseholdWealth(householdId, delta, reason) {
        if (typeof window.updateHouseholdWealth === 'function') {
            return window.updateHouseholdWealth(householdId, delta, reason);
        }
        if (typeof window.HouseholdEconomy !== 'undefined' && window.HouseholdEconomy.updateHouseholdWealth) {
            return window.HouseholdEconomy.updateHouseholdWealth(householdId, delta, reason);
        }
        return 0;
    }

    function _getCharacterById(id) {
        if (typeof window.getCharacterById === 'function') {
            return window.getCharacterById(id);
        }
        return null;
    }

    // =========================================================================
    // 5. CHARACTER AGING PROCESSING
    // =========================================================================

    function _processCharacterAging(year, options) {
        options = options || {};
        var results = {
            total: 0,
            aged: 0,
            died: 0,
            snapshotOnly: true,
            details: [],
            errors: []
        };

        // Selecting/reconciling a historical year is a read operation. It must
        // never roll mortality again or mutate a character's canonical age or
        // life state. The old applyAgingMortality call was not a real API and
        // forward-only advanceMortality is deliberately not a substitute.
        if (!window.CharacterQueries ||
            typeof window.CharacterQueries.getAllCharactersAtYear !== 'function') {
            results.errors.push({
                system: 'character_aging',
                error: 'Historical character projection is unavailable. No characters were mutated.'
            });
            return results;
        }

        var characters;
        try {
            characters = window.CharacterQueries.getAllCharactersAtYear(year, {
                includeDeceased: true
            });
        } catch (projectionError) {
            results.errors.push({
                system: 'character_aging',
                error: projectionError && projectionError.message
                    ? projectionError.message
                    : 'Historical character projection failed. No characters were mutated.'
            });
            return results;
        }
        if (!Array.isArray(characters)) {
            results.errors.push({
                system: 'character_aging',
                error: 'Historical character projection returned an invalid character list. No characters were mutated.'
            });
            return results;
        }
        results.total = characters.length;

        for (var i = 0; i < characters.length; i++) {
            var character = characters[i];
            if (!character) continue;

            var deceased = character.isDeceased === true;
            if (deceased) results.died++;
            else results.aged++;

            results.details.push({
                characterId: character.id,
                name: (character.name || 'Unknown') + (character.surname ? ' ' + character.surname : ''),
                age: typeof character.age === 'number' ? character.age : null,
                action: deceased ? 'deceased-in-selected-year' : 'alive-in-selected-year',
                snapshotYear: year
            });
        }

        return results;
    }

    // =========================================================================
    // 6. HOUSEHOLD ECONOMY PROCESSING
    // =========================================================================

    function _processAllHouseholdEconomy(year, options) {
        options = options || {};
        var households = _getHouseholds();
        var householdEnumerationAvailable = Array.isArray(households);

        var results = {
            total: Array.isArray(households) ? households.length : 0,
            updated: 0,
            bankruptcies: 0,
            details: [],
            errors: []
        };

        if (!householdEnumerationAvailable) {
            results.errors.push({
                system: 'household_economy',
                error: 'HouseholdQueries.getAllHouseholds did not return a valid household list; annual household coverage could not be enumerated.'
            });
            return results;
        }

        if (!window.HouseholdEconomy ||
            typeof window.HouseholdEconomy.processAnnualEconomy !== 'function') {
            results.errors.push({
                system: 'household_economy',
                error: 'HouseholdEconomy.processAnnualEconomy is not available.'
            });
            return results;
        }

        for (var i = 0; i < households.length; i++) {
            var household = households[i];
            try {
                var result = window.HouseholdEconomy.processAnnualEconomy(
                    household.id, { year: year });
                if (result && result.success) {
                    results.updated++;
                    if (result.bankrupt) {
                        results.bankruptcies++;
                    }
                    results.details.push({
                        householdId: household.id,
                        name: household.name,
                        oldWealth: result.oldWealth,
                        newWealth: result.newWealth,
                        netChange: result.netChange,
                        bankrupt: result.bankrupt || false,
                        event: result.event ? result.event.name : null
                    });
                } else {
                    results.errors.push({
                        householdId: household.id,
                        name: household.name || 'Unknown',
                        reason: result && result.reason
                            ? result.reason
                            : 'Annual household economy returned no successful result.'
                    });
                }
            } catch (err) {
                results.errors.push({
                    householdId: household.id,
                    name: household.name || 'Unknown',
                    reason: err.message || 'Unknown error'
                });
            }
        }

        return results;
    }

    // =========================================================================
    // 7. EDUCATION FINANCES PROCESSING (NEW)
    // =========================================================================

    function _processEducationFinances(year, options) {
        options = options || {};
        var dryRun = options.dryRun || false;

        var results = {
            success: true,
            year: year || _getCurrentYear(),
            publicFunding: [],
            privateProfits: [],
            errors: [],
            totalFunding: 0,
            totalProfit: 0
        };

        try {
            if (typeof window.EducationAnnual !== 'undefined' &&
                typeof window.EducationAnnual._processSchoolFinances === 'function') {
                var financeResults = window.EducationAnnual._processSchoolFinances(year, {
                    silent: true,
                    dryRun: dryRun
                });
                if (financeResults) {
                    results.publicFunding = financeResults.publicFunding || [];
                    results.privateProfits = financeResults.privateProfits || [];
                    results.errors = financeResults.errors || [];
                    results.totalFunding = financeResults.totalFunding || 0;
                    results.totalProfit = financeResults.totalProfit || 0;
                    results.success = financeResults.success !== false && results.errors.length === 0;
                    if (financeResults.success === false && results.errors.length === 0) {
                        results.errors.push({
                            error: financeResults.reason ||
                                'Education annual school finance processing did not complete successfully.'
                        });
                    }
                } else {
                    results.success = false;
                    results.errors.push({
                        error: 'Education annual school finance processing returned no result.'
                    });
                }
            } else if (typeof window.EducationCommands !== 'undefined' &&
                typeof window.EducationCommands.processAllSchoolFinances === 'function') {
                // EducationCommands returns finance arrays and totals at the top level.
                // Accept the older nested results envelope as a compatibility shape.
                var financeResults = window.EducationCommands.processAllSchoolFinances(year);
                if (financeResults) {
                    var financeData = financeResults.results &&
                        typeof financeResults.results === 'object'
                        ? financeResults.results : financeResults;
                    results.publicFunding = financeData.publicFunding || [];
                    results.privateProfits = financeData.privateProfits || [];
                    results.errors = financeData.errors || [];
                    results.totalFunding = typeof financeData.totalFunding === 'number'
                        ? financeData.totalFunding : (financeResults.totalFunding || 0);
                    results.totalProfit = typeof financeData.totalProfit === 'number'
                        ? financeData.totalProfit : (financeResults.totalProfit || 0);
                    results.success = financeResults.success !== false && results.errors.length === 0;
                    if (financeResults.success === false && results.errors.length === 0) {
                        results.errors.push({
                            error: financeResults.reason ||
                                'Education school finance processing did not complete successfully.'
                        });
                    }
                } else {
                    results.success = false;
                    results.errors.push({
                        error: 'Education school finance processing returned no result.'
                    });
                }
            } else {
                results.success = false;
                results.errors.push({
                    error: 'Education finance system not available.'
                });
            }
        } catch (err) {
            results.errors.push({
                error: err.message || 'Unknown error in education finances'
            });
            results.success = false;
        }

        return results;
    }

    // =========================================================================
    // 8. PROCESS FULL ANNUAL UPDATE
    // =========================================================================

    function processFullAnnualUpdate(year, options) {
        if (_processingAnnual) {
            return { success: false, reason: 'Annual processing already running' };
        }
        _processingAnnual = true;

        try {
            options = options || {};
            var processYear = (year === undefined || year === null)
                ? _getCurrentYear()
                : year;
            var preflight = getAnnualProcessingPreflight(processYear, options);
            if (!preflight.success) {
                return {
                    success: false,
                    year: processYear,
                    reason: preflight.blockers.join(' '),
                    preflight: preflight,
                    errors: preflight.blockers.map(function (message) { return { system: 'preflight', error: message }; })
                };
            }
            var dryRun = false;
            var showToast = options.showToast !== false;
            var worldData = window.masterData.data;
            if (!Array.isArray(worldData.annualProcessingRuns)) worldData.annualProcessingRuns = [];
            var runRecord = { year: processYear, status: 'started', startedAt: new Date().toISOString() };
            worldData.annualProcessingRuns.push(runRecord);
            if (!_saveMasterData()) {
                worldData.annualProcessingRuns.pop();
                return { success: false, year: processYear, reason: 'Could not save the annual-processing lock. No annual stages were run.' };
            }

            var results = {
                year: processYear,
                success: true,
                characters: {
                    processed: 0,
                    aged: 0,
                    died: 0,
                    details: []
                },
                salaries: {
                    processed: 0,
                    paid: 0,
                    totalAmount: 0,
                    details: []
                },
                tuition: {
                    processed: 0,
                    totalAmount: 0,
                    details: []
                },
                education: {
                    processedStudents: 0,
                    skillGains: [],
                    withdrawals: [],
                    readyForGraduation: [],
                    errors: []
                },
                apprenticeships: {
                    advanced: [],
                    failed: []
                },
                educationFinances: {
                    publicFunding: [],
                    privateProfits: [],
                    totalFunding: 0,
                    totalProfit: 0,
                    errors: []
                },
                households: {
                    processed: 0,
                    wealthUpdated: 0,
                    bankruptcies: 0,
                    details: []
                },
                industry: { attempted: 0, processed: 0, skipped: 0, failed: 0, failures: [] },
                settlements: { processed: 0, skipped: 0, failed: 0, failures: [] },
                government: {
                    salariesPaid: 0,
                    totalSalaryPaid: 0,
                    taxesCollected: 0,
                    totalTaxCollected: 0,
                    details: []
                },
                residences: {
                    processed: 0,
                    vacanciesUpdated: 0,
                    details: []
                },
                errors: []
            };

            // =====================================================================
            // 1. PROCESS CHARACTER AGING AND MORTALITY
            // =====================================================================
            if (options.processAging !== false) {
                try {
                    var agingResults = _processCharacterAging(processYear, { dryRun: dryRun, showToast: false });
                    results.characters.processed = agingResults.total || 0;
                    results.characters.aged = agingResults.aged || 0;
                    results.characters.died = agingResults.died || 0;
                    results.characters.details = agingResults.details || [];
                    if (agingResults.errors && agingResults.errors.length > 0) {
                        results.errors = results.errors.concat(agingResults.errors);
                    }
                } catch (err) {
                    results.errors.push({ system: 'character_aging', error: err.message });
                }
            }

            // =====================================================================
            // 2. PROCESS CHARACTER SALARIES
            // =====================================================================
            if (options.processSalaries !== false) {
                try {
                    var salaryResults = _processCharacterSalaries(processYear, {
                        dryRun: dryRun,
                        showToast: false
                    });
                    if (salaryResults) {
                        results.salaries.processed = salaryResults.processed || 0;
                        results.salaries.paid = salaryResults.paid || 0;
                        results.salaries.totalAmount = salaryResults.totalAmount || 0;
                        results.salaries.details = salaryResults.details || [];
                        if (salaryResults.errors && salaryResults.errors.length > 0) {
                            results.errors = results.errors.concat(salaryResults.errors);
                        }
                    }
                } catch (err) {
                    results.errors.push({ system: 'character_salaries', error: err.message });
                }
            }

            // =====================================================================
            // 3. PROCESS TUITION PAYMENTS
            // =====================================================================
            if (options.processTuition !== false) {
                try {
                    var tuitionResults = _processTuitionPayments(processYear, {
                        dryRun: dryRun,
                        showToast: false
                    });
                    if (tuitionResults) {
                        results.tuition.processed = tuitionResults.processed || 0;
                        results.tuition.totalAmount = tuitionResults.totalAmount || 0;
                        results.tuition.details = tuitionResults.details || [];
                        if (tuitionResults.errors && tuitionResults.errors.length > 0) {
                            results.errors = results.errors.concat(tuitionResults.errors);
                        }
                    }
                } catch (err) {
                    results.errors.push({ system: 'tuition_payments', error: err.message });
                }
            }

            // =====================================================================
            // 4. PROCESS EDUCATION LEARNING AND APPRENTICESHIP PROGRESSION
            // =====================================================================
            // EducationAnnual owns annual student learning, readiness and
            // settlement education-budget allocation. Finances remain in the
            // existing step below so tuition/funding are not processed twice.
            if (!dryRun && options.processEducation !== false) {
                try {
                    if (window.EducationAnnual &&
                        typeof window.EducationAnnual.processAnnualEducation === 'function') {
                        var educationResults = window.EducationAnnual.processAnnualEducation(
                            processYear,
                            { processFinances: false, processBudgets: true, persist: false }
                        );
                        if (educationResults) {
                            results.education.processedStudents =
                                educationResults.processedStudentCount || 0;
                            results.education.skillGains = educationResults.skillGains || [];
                            results.education.withdrawals = educationResults.withdrawals || [];
                            results.education.readyForGraduation =
                                educationResults.readyForGraduation || [];
                            results.education.errors = educationResults.errors || [];
                            if (educationResults.errors && educationResults.errors.length) {
                                results.errors = results.errors.concat(
                                    educationResults.errors.map(function (e) {
                                        return {
                                            system: 'education_learning',
                                            institutionId: e.institutionId || null,
                                            studentId: e.studentId || null,
                                            locationId: e.locationId || null,
                                            error: e.error || e.reason || e.scope || 'Education processing failed.'
                                        };
                                    })
                                );
                            }
                            if (educationResults.success === false &&
                                (!educationResults.errors || educationResults.errors.length === 0)) {
                                results.errors.push({
                                    system: 'education_learning',
                                    error: educationResults.reason ||
                                        'Annual education learning did not complete successfully.'
                                });
                            }
                        } else {
                            results.errors.push({
                                system: 'education_learning',
                                error: 'EducationAnnual.processAnnualEducation returned no result.'
                            });
                        }
                    } else {
                        results.errors.push({
                            system: 'education_learning',
                            error: 'EducationAnnual.processAnnualEducation is not available.'
                        });
                    }
                } catch (educationError) {
                    results.errors.push({
                        system: 'education_learning',
                        error: educationError.message || 'Annual education processing failed.'
                    });
                }
            }

            if (!dryRun && options.processApprenticeships !== false) {
                try {
                    if (window.ApprenticeshipCommands &&
                        typeof window.ApprenticeshipCommands.advanceApprenticeshipSkills === 'function') {
                        var apprenticeshipResults =
                            window.ApprenticeshipCommands.advanceApprenticeshipSkills(processYear);
                        var apprenticeshipData = apprenticeshipResults &&
                            apprenticeshipResults.data ? apprenticeshipResults.data : {};
                        results.apprenticeships.advanced = apprenticeshipData.advanced || [];
                        results.apprenticeships.failed = apprenticeshipData.failed || [];
                        if (!apprenticeshipResults || apprenticeshipResults.success !== true) {
                            results.errors.push({
                                system: 'apprenticeship_progression',
                                error: apprenticeshipResults && apprenticeshipResults.reason
                                    ? apprenticeshipResults.reason
                                    : 'One or more apprenticeship progression updates failed.'
                            });
                        }
                    } else {
                        results.errors.push({
                            system: 'apprenticeship_progression',
                            error: 'ApprenticeshipCommands.advanceApprenticeshipSkills is not available.'
                        });
                    }
                } catch (apprenticeshipError) {
                    results.errors.push({
                        system: 'apprenticeship_progression',
                        error: apprenticeshipError.message || 'Annual apprenticeship progression failed.'
                    });
                }
            }

            // =====================================================================
            // 5. PROCESS EDUCATION FINANCES
            // =====================================================================
            if (options.processEducationFinances !== false) {
                try {
                    var eduFinanceResults = _processEducationFinances(processYear, {
                        dryRun: dryRun
                    });
                    if (eduFinanceResults) {
                        results.educationFinances.publicFunding = eduFinanceResults.publicFunding || [];
                        results.educationFinances.privateProfits = eduFinanceResults.privateProfits || [];
                        results.educationFinances.totalFunding = eduFinanceResults.totalFunding || 0;
                        results.educationFinances.totalProfit = eduFinanceResults.totalProfit || 0;
                        results.educationFinances.errors = eduFinanceResults.errors || [];
                        if (eduFinanceResults.errors && eduFinanceResults.errors.length > 0) {
                            results.errors = results.errors.concat(
                                eduFinanceResults.errors.map(function(e) {
                                    return { system: 'education_finances', error: e.error || e.reason || e.message || 'School finance processing failed.', institutionId: e.institutionId || null };
                                })
                            );
                        }
                    }
                } catch (err) {
                    results.errors.push({ system: 'education_finances', error: err.message });
                }
            }

            // =====================================================================
            // 6. PROCESS GOVERNMENT SALARIES
            // =====================================================================
            if (options.processGovernmentSalaries !== false) {
                try {
                    if (typeof window.GovernmentCommands !== 'undefined' &&
                        typeof window.GovernmentCommands.processGovernmentSalaries === 'function') {
                        var govSalaryResults = window.GovernmentCommands.processGovernmentSalaries(processYear, {
                            showToast: false,
                            dryRun: dryRun
                        });
                        if (govSalaryResults) {
                            results.government.salariesPaid = govSalaryResults.paid || 0;
                            results.government.totalSalaryPaid = govSalaryResults.totalSalaryPaid || 0;
                            results.government.details = govSalaryResults.details || [];
                            if (govSalaryResults.errors && govSalaryResults.errors.length > 0) {
                                results.errors = results.errors.concat(
                                    govSalaryResults.errors.map(function(e) {
                                        return {
                                            system: 'government_salaries',
                                            error: e.reason || e.error || 'Government salary processing failed.',
                                            assignmentId: e.assignmentId || null
                                        };
                                    })
                                );
                            }
                            if (govSalaryResults.success === false &&
                                (!govSalaryResults.errors || govSalaryResults.errors.length === 0)) {
                                results.errors.push({
                                    system: 'government_salaries',
                                    error: govSalaryResults.reason ||
                                        'Government salary processing did not complete successfully.'
                                });
                            }
                        } else {
                            results.errors.push({
                                system: 'government_salaries',
                                error: 'Government salary processing returned no result.'
                            });
                        }
                    } else {
                        results.errors.push({
                            system: 'government_salaries',
                            error: 'GovernmentCommands.processGovernmentSalaries is not available.'
                        });
                    }
                } catch (err) {
                    results.errors.push({
                        system: 'government_salaries',
                        error: err.message || 'Government salary processing failed.'
                    });
                }
            }

            // =====================================================================
            // 7. COLLECT HOUSEHOLD TAXES
            // =====================================================================
            if (options.collectTaxes !== false) {
                try {
                    if (typeof window.GovernmentCommands !== 'undefined' &&
                        typeof window.GovernmentCommands.collectAllHouseholdTaxes === 'function') {
                        var taxResults = window.GovernmentCommands.collectAllHouseholdTaxes(processYear, {
                            showToast: false,
                            dryRun: dryRun
                        });
                        if (taxResults) {
                            results.government.taxesCollected = taxResults.totalHouseholds || 0;
                            results.government.totalTaxCollected = taxResults.totalCollected || 0;
                            if (taxResults.errors && taxResults.errors.length > 0) {
                                results.errors = results.errors.concat(
                                    taxResults.errors.map(function(e) {
                                        return {
                                            system: 'tax_collection',
                                            error: e.reason || e.error || 'Household tax collection failed.',
                                            locationId: e.locationId || null
                                        };
                                    })
                                );
                            }
                            if (taxResults.success === false && (!taxResults.errors || !taxResults.errors.length)) {
                                results.errors.push({
                                    system: 'tax_collection',
                                    error: taxResults.reason || 'Household tax collection did not complete successfully.'
                                });
                            }
                        } else {
                            results.errors.push({
                                system: 'tax_collection',
                                error: 'Household tax collection returned no result.'
                            });
                        }
                    } else {
                        results.errors.push({
                            system: 'tax_collection',
                            error: 'GovernmentCommands.collectAllHouseholdTaxes is not available.'
                        });
                    }
                } catch (err) {
                    results.errors.push({ system: 'tax_collection', error: err.message });
                }
            }

            // =====================================================================
            // 8. PROCESS INDUSTRY ANNUAL ECONOMY
            // =====================================================================
            if (options.processIndustry !== false) {
                try {
                    if (window.IndustryProcessor &&
                        typeof window.IndustryProcessor.processAllEnterprises === 'function') {
                        var industryResults = window.IndustryProcessor.processAllEnterprises({ year: processYear });
                        results.industry.attempted = industryResults.attempted || 0;
                        results.industry.processed = industryResults.processed || 0;
                        results.industry.skipped = industryResults.skipped || 0;
                        results.industry.failed = industryResults.failed || 0;
                        results.industry.failures = industryResults.failures || [];
                        if (industryResults.success !== true) {
                            results.errors = results.errors.concat(results.industry.failures.map(function (failure) {
                                return { system: 'industry', enterpriseId: failure.enterpriseId || null,
                                    error: failure.reason || failure.code || 'Industry annual processing failed.' };
                            }));
                            if (!results.industry.failures.length) results.errors.push({
                                system: 'industry', error: 'Industry annual processing did not complete successfully.'
                            });
                        }
                    } else {
                        results.errors.push({ system: 'industry', error: 'IndustryProcessor.processAllEnterprises is not available.' });
                    }
                } catch (industryError) {
                    results.errors.push({ system: 'industry', error: industryError.message || 'Annual industry processing failed.' });
                }
            }

            // =====================================================================
            // 9. PROCESS HOUSEHOLD ECONOMY
            // =====================================================================
            if (options.processHouseholdEconomy !== false) {
                try {
                    var householdResults = _processAllHouseholdEconomy(processYear, { 
                        dryRun: dryRun, 
                        showToast: false 
                    });
                    results.households.processed = householdResults.total || 0;
                    results.households.wealthUpdated = householdResults.updated || 0;
                    results.households.bankruptcies = householdResults.bankruptcies || 0;
                    results.households.details = householdResults.details || [];
                    if (householdResults.errors && householdResults.errors.length > 0) {
                        results.errors = results.errors.concat(
                            householdResults.errors.map(function(e) { 
                                return { system: 'household_economy', error: e.reason, householdId: e.householdId };
                            })
                        );
                    }
                } catch (err) {
                    results.errors.push({ system: 'household_economy', error: err.message });
                }
            }

            // =====================================================================
            // 9. PROCESS RESIDENCE VACANCY
            // =====================================================================
            if (options.processResidences !== false) {
                try {
                    if (typeof window.ResidenceSystem !== 'undefined' &&
                        typeof window.ResidenceSystem.processAnnualVacancy === 'function') {
                        var residenceResults = window.ResidenceSystem.processAnnualVacancy(processYear, {
                            dryRun: dryRun,
                            showToast: false
                        });
                        if (residenceResults) {
                            results.residences.processed = residenceResults.total || 0;
                            results.residences.vacanciesUpdated = residenceResults.updated || 0;
                            results.residences.details = residenceResults.details || [];
                            if (residenceResults.errors && residenceResults.errors.length > 0) {
                                results.errors = results.errors.concat(
                                    residenceResults.errors.map(function(e) {
                                        return {
                                            system: 'residence_vacancy',
                                            error: e.reason || e.error || 'Annual residence vacancy processing failed.',
                                            residenceId: e.residenceId || null
                                        };
                                    })
                                );
                            }
                            if (residenceResults.success === false &&
                                (!residenceResults.errors || residenceResults.errors.length === 0)) {
                                results.errors.push({
                                    system: 'residence_vacancy',
                                    error: residenceResults.reason ||
                                        'Annual residence vacancy processing did not complete successfully.'
                                });
                            }
                        } else {
                            results.errors.push({
                                system: 'residence_vacancy',
                                error: 'Annual residence vacancy processing returned no result.'
                            });
                        }
                    } else {
                        results.errors.push({
                            system: 'residence_vacancy',
                            error: 'ResidenceSystem.processAnnualVacancy is not available; no annual vacancy policy is implemented.'
                        });
                    }
                } catch (err) {
                    results.errors.push({
                        system: 'residence_vacancy',
                        error: err.message || 'Annual residence vacancy processing failed.'
                    });
                }
            }

            // =====================================================================
            // 11. PROCESS SETTLEMENT ANNUAL FINANCE
            // =====================================================================
            if (options.processSettlements !== false) {
                try {
                    if (window.SettlementAnnualProcessor &&
                        typeof window.SettlementAnnualProcessor.processAllSettlementsAnnual === 'function') {
                        var settlementResults = window.SettlementAnnualProcessor.processAllSettlementsAnnual({ year: processYear });
                        results.settlements.processed = settlementResults.processed || 0;
                        results.settlements.skipped = settlementResults.skipped || 0;
                        results.settlements.failed = settlementResults.failed || 0;
                        results.settlements.failures = settlementResults.failures || [];
                        if (settlementResults.success !== true) {
                            results.errors = results.errors.concat(results.settlements.failures.map(function (failure) {
                                return { system: 'settlements', locationId: failure.locationId || null,
                                    error: failure.message || failure.code || 'Settlement annual processing failed.' };
                            }));
                            if (!results.settlements.failures.length) results.errors.push({
                                system: 'settlements', error: 'Settlement annual processing did not complete successfully.'
                            });
                        }
                    } else {
                        results.errors.push({ system: 'settlements', error: 'SettlementAnnualProcessor.processAllSettlementsAnnual is not available.' });
                    }
                } catch (settlementError) {
                    results.errors.push({ system: 'settlements', error: settlementError.message || 'Annual settlement processing failed.' });
                }
            }

            // =====================================================================
            // 12. SAVE AND FINALIZE
            // =====================================================================
            if (!dryRun) {
                var summaryMsg = 'Annual processing complete for year ' + processYear + ': ' +
                    results.characters.aged + ' alive in the selected-year snapshot, ' +
                    results.characters.died + ' already deceased in that year, ' +
                    results.salaries.paid + ' salaries paid (' + Math.round(results.salaries.totalAmount) + ' gold), ' +
                    results.tuition.processed + ' tuition payments (' + Math.round(results.tuition.totalAmount) + ' gold), ' +
                    results.education.processedStudents + ' students processed, ' +
                    results.apprenticeships.advanced.length + ' apprentices advanced, ' +
                    results.educationFinances.totalFunding + ' education funding, ' +
                    results.educationFinances.totalProfit + ' education profit, ' +
                    results.government.salariesPaid + ' government salaries paid (' + results.government.totalSalaryPaid + ' gold), ' +
                    results.households.processed + ' households processed';

                _logEvent('annual', 'processing_complete', summaryMsg, []);

                // Persist after the completion event is added so the event
                // log and the annual changes are part of the same save.
                var runEntry = worldData && Array.isArray(worldData.annualProcessingRuns)
                    ? worldData.annualProcessingRuns.filter(function (run) {
                        return run && Number(run.year) === Number(processYear);
                    })[0]
                    : null;
                if (runEntry) {
                    runEntry.status = results.errors.length ? 'partial' : 'complete';
                    runEntry.finishedAt = new Date().toISOString();
                    runEntry.errorCount = results.errors.length;
                }
                var annualSaveSucceeded = _saveMasterData();
                if (!annualSaveSucceeded && runEntry) {
                    runEntry.status = 'save_failed';
                }
                results.persistence = { saved: annualSaveSucceeded };
                if (!annualSaveSucceeded) {
                    results.errors.push({
                        system: 'persistence',
                        error: 'Annual processing ran, but the updated world could not be saved. Changes remain in memory and are not durable.'
                    });
                }

                if (showToast) {
                    var toastMsg = annualSaveSucceeded
                        ? 'Year ' + processYear + ' complete: '
                        : 'Year ' + processYear + ' finished but NOT SAVED: ' +
                        results.characters.aged + ' alive in the selected-year snapshot, ' +
                        results.characters.died + ' already deceased in that year';
                    if (results.salaries.paid > 0) {
                        toastMsg += ', ' + results.salaries.paid + ' salaries paid';
                    }
                    if (results.tuition.processed > 0) {
                        toastMsg += ', ' + results.tuition.processed + ' tuition payments';
                    }
                    if (results.educationFinances.totalFunding > 0 || results.educationFinances.totalProfit > 0) {
                        toastMsg += ', education: ' + results.educationFinances.totalFunding + 'g funding, ' + 
                            results.educationFinances.totalProfit + 'g profit';
                    }
                    if (results.government.salariesPaid > 0) {
                        toastMsg += ', ' + results.government.salariesPaid + ' gov salaries';
                    }
                    if (results.government.taxesCollected > 0) {
                        toastMsg += ', ' + results.government.taxesCollected + ' taxed';
                    }
                    if (results.errors.length > 0) {
                        toastMsg += ' ⚠️ ' + results.errors.length + ' errors';
                    }
                    _showToast(toastMsg, results.errors.length > 0 ? 'warning' : 'success');
                }
            }

            results.success = results.errors.length === 0;

            return results;

        } finally {
            _processingAnnual = false;
        }
    }

    // =========================================================================
    // 9. EXPORTS
    // =========================================================================

    window.getAnnualProcessingPreflight = getAnnualProcessingPreflight;
    window.processFullAnnualUpdate = processFullAnnualUpdate;
    window._processCharacterAging = _processCharacterAging;
    window._processAllHouseholdEconomy = _processAllHouseholdEconomy;
    window._processCharacterSalaries = _processCharacterSalaries;
    window._processTuitionPayments = _processTuitionPayments;
    window._processEducationFinances = _processEducationFinances;

    // Legacy alias
    window.processAnnualUpdate = processFullAnnualUpdate;

    if (typeof module !== 'undefined' && module.exports) {
        module.exports = {
            getAnnualProcessingPreflight: getAnnualProcessingPreflight,
            processFullAnnualUpdate: processFullAnnualUpdate,
            _processCharacterAging: _processCharacterAging,
            _processAllHouseholdEconomy: _processAllHouseholdEconomy,
            _processCharacterSalaries: _processCharacterSalaries,
            _processTuitionPayments: _processTuitionPayments,
            _processEducationFinances: _processEducationFinances
        };
    }

})();