/**
 * =============================================================================
 * STILL WATERS - HOUSEHOLD ECONOMY (household-economy.js)
 * =============================================================================
 *
 * LOCATION: js/households/household-economy.js
 *
 * PURPOSE
 * -------
 * Household economic domain: pure calculation, canonical mutation of
 * household wealth / debt / resources / income / expense history, and
 * annual economy processing.
 *
 * CONVERGED PATTERN
 * -----------------
 *   - Pure calculations never mutate. Never throw on missing household;
 *     return 0 / false / null / empty as appropriate.
 *   - Mutations route through HouseholdCommands.updateHousehold with a
 *     real patch object, then HouseholdCommands.persist() exactly ONCE
 *     per logical operation.
 *   - One logical operation → one mutation primitive → one commit →
 *     one persist.
 *   - No direct calls to HouseholdState._internal.replaceHouseholds.
 *   - Structured results everywhere:
 *       { success: true,  data: ... }
 *       { success: false, code: 'SOME_CODE', reason: 'human message' }
 *
 * CONSTANTS AND RULES
 * -------------------
 * Every economic catalog (ECONOMIC_TIERS, INCOME_SOURCES,
 * EXPENSE_CATEGORIES, ECONOMIC_EVENTS), every threshold
 * (BANKRUPTCY, DEBT_INTEREST_RATE, history caps), and every
 * residence-cost multiplier lives in household-constants.js.
 *
 * Every pure economic calculation (getEconomicTier, netAnnualChange,
 * calculateAnnualDebtInterest, evaluateBankruptcy,
 * calculateEnterpriseNet) lives in household-rules.js. This module
 * delegates to those functions; it does not reimplement them.
 *
 * This module previously carried its own copies of the constants and
 * rules. That produced two divergent catalogs and made it impossible to
 * change a threshold without editing three files. The local copies are
 * gone.
 *
 * RANDOMNESS
 * ----------
 * The economic-event system no longer rolls internally. The catalog
 * describes bounds (minDelta, maxDelta) and a probability weight
 * (chance). The delta is computed by
 * HouseholdConstants.getEconomicEventDelta(eventId, randomFn), which
 * takes a caller-supplied random function.
 *
 * applyRandomEconomicEvent therefore accepts an options.random (or uses
 * window.random from randomness.js). No function in this module calls
 * Math.random. A missing random source throws — silent fallback to
 * Math.random would break seeded simulation reproducibility.
 *
 * CLOCK CONTRACT
 * --------------
 * Annual economy is processed AGAINST AN EXPLICIT YEAR. Every function
 * that needs "now" accepts options.year (or the `year` parameter
 * directly). When the caller omits it, the function falls back to
 * getCurrentYearSafe(). This is required so a multi-year simulation
 * driver can call:
 *
 *     for (var y = startYear + 1; y <= finalYear; y++) {
 *         HouseholdEconomy.processAnnualEconomy(householdId, { year: y });
 *     }
 *
 * ...without every year's accounting collapsing onto the wall-clock
 * year. The prior version read getCurrentYearSafe() inside every
 * calculation, which made a 5-year advance produce 5 identical
 * ledger entries tagged with the same year.
 *
 * CROSS-DOMAIN
 * ------------
 *   - Enterprise ownership  → IndustryQueries (read-only here)
 *   - Rent income/expenses  → ResidenceSystem (read-only here)
 *   - Salary / tuition      → stored on household.economy (local history)
 *
 * DEPENDENCIES (REQUIRED, verified at load):
 *   - household-constants.js
 *   - household-rules.js
 *   - household-commands.js  (updateHousehold, recordEvent, setStatus, persist)
 *   - household-queries.js   (getHousehold, getHouseholdEnterpriseSummaries)
 *   - time.js                (getCurrentYearSafe)
 *   - randomness.js          (random)
 *   - accessors.js           (getCharacterById)
 *
 * DEPENDENCIES (OPTIONAL, checked at call time):
 *   - residence-system.js    (calculateRentIncome/Expenses)
 *   - industry-queries.js    (getHouseholdEnterpriseSummaries)
 *
 * ICON POLICY: No emojis. No icons.
 *
 * =============================================================================
 */

(function() {
    'use strict';

    // =========================================================================
    // 0. HARD DEPENDENCY CHECKS
    // =========================================================================

    function _requireObject(name, obj) {
        if (typeof obj === 'undefined' || obj === null) {
            throw new Error('HouseholdEconomy: ' + name + ' is required');
        }
        return obj;
    }

    function _requireFunction(name, fn) {
        if (typeof fn !== 'function') {
            throw new Error('HouseholdEconomy: ' + name + ' is required');
        }
        return fn;
    }

    // Constants + rules — required
    var C = _requireObject('HouseholdConstants', window.HouseholdConstants);
    if (!C.THRESHOLDS || typeof C.THRESHOLDS.BANKRUPTCY !== 'number') {
        throw new Error(
            'HouseholdEconomy: HouseholdConstants.THRESHOLDS is missing or too old.'
        );
    }
    if (typeof C.getEconomicEventDelta !== 'function') {
        throw new Error(
            'HouseholdEconomy: HouseholdConstants.getEconomicEventDelta is required.'
        );
    }

    var R = _requireObject('HouseholdRules', window.HouseholdRules);
    _requireFunction('HouseholdRules.getEconomicTier', R.getEconomicTier);
    _requireFunction('HouseholdRules.netAnnualChange', R.netAnnualChange);
    _requireFunction('HouseholdRules.calculateAnnualDebtInterest',
        R.calculateAnnualDebtInterest);
    _requireFunction('HouseholdRules.evaluateBankruptcy', R.evaluateBankruptcy);
    _requireFunction('HouseholdRules.calculateEnterpriseNet',
        R.calculateEnterpriseNet);

    // Commands + queries — required
    var _commands = _requireObject('HouseholdCommands', window.HouseholdCommands);
    _requireFunction('HouseholdCommands.applyEconomyPatch', _commands.applyEconomyPatch);
    _requireFunction('HouseholdCommands.recordEvent', _commands.recordEvent);
    _requireFunction('HouseholdCommands.setStatus', _commands.setStatus);
    _requireFunction('HouseholdCommands.persist', _commands.persist);

    var _queries = _requireObject('HouseholdQueries', window.HouseholdQueries);
    _requireFunction('HouseholdQueries.getHousehold', _queries.getHousehold);
    _requireFunction('HouseholdQueries.getHouseholdEnterpriseSummaries',
        _queries.getHouseholdEnterpriseSummaries);

    // Time + randomness + accessors — required
    var _getCurrentYearSafe = _requireFunction('getCurrentYearSafe',
        window.getCurrentYearSafe);
    var _getCharacterById = _requireFunction('getCharacterById',
        window.getCharacterById);

    if (typeof window.random !== 'function') {
        throw new Error(
            'HouseholdEconomy: randomness.js must load first (random missing).'
        );
    }
    var _random = window.random;

    // Optional deps — checked at call time
    function _residenceSystem() {
        return (typeof window.ResidenceSystem !== 'undefined'
                && window.ResidenceSystem !== null)
            ? window.ResidenceSystem
            : null;
    }

    // =========================================================================
    // 1. RESULT HELPERS
    // =========================================================================

    function _ok(data) {
        return { success: true, data: data === undefined ? null : data };
    }
    function _fail(code, reason, extra) {
        var result = { success: false, code: code, reason: reason || code };
        if (extra) {
            for (var k in extra) {
                if (Object.prototype.hasOwnProperty.call(extra, k)) {
                    result[k] = extra[k];
                }
            }
        }
        return result;
    }

    // =========================================================================
    // 2. YEAR / NUMBER HELPERS
    // =========================================================================

    function _effectiveYear(options) {
        options = options || {};
        if (options.year !== undefined && options.year !== null) {
            if (typeof options.year === 'number' && isFinite(options.year)) {
                return options.year;
            }
            // Invalid explicit year is a caller bug; return null so
            // callers abort rather than silently substituting current year.
            return null;
        }
        return _getCurrentYearSafe();
    }

    function _isFiniteNumber(v) {
        return typeof v === 'number' && isFinite(v);
    }

    function _readArrayHistory(arr, limit) {
        if (!Array.isArray(arr)) return [];
        if (typeof limit !== 'number' || !isFinite(limit) || limit <= 0) {
            return arr.slice();
        }
        if (arr.length <= limit) return arr.slice();
        return arr.slice(-limit);
    }

    // =========================================================================
    // 3. PURE CALCULATIONS
    // =========================================================================
    //
    // These never mutate. Missing household / missing data returns 0
    // (or an empty object). Invalid arguments return 0.
    //
    // Every function accepts options.year where the calculation depends
    // on "now"; the fallback is getCurrentYearSafe().

    /**
     * Returns the economic tier object for a wealth value.
     * Delegates to HouseholdRules.getEconomicTier.
     */
    function getEconomicTier(wealth) {
        return R.getEconomicTier(wealth);
    }

    function getHouseholdWealth(householdId) {
        var h = _queries.getHousehold(householdId);
        return h && _isFiniteNumber(h.wealth) ? h.wealth : 0;
    }

    /**
     * Consolidated net worth is a reporting calculation only. It never
     * changes household-owned cash or grants the household access to a
     * member's personal funds.
     */
    function getHouseholdNetWorth(householdId, options) {
        var wealth = window.WealthSystem;
        if (!wealth || typeof wealth.getHouseholdNetWorth !== 'function') {
            return _fail('WEALTH_SYSTEM_UNAVAILABLE',
                'WealthSystem is not loaded; consolidated net worth cannot be calculated.');
        }
        return wealth.getHouseholdNetWorth(householdId, options || {});
    }

    function getHouseholdFinancialSummary(householdId, options) {
        var result = getHouseholdNetWorth(householdId, options);
        if (!result || result.success !== true || !result.summary) return result;
        var s = result.summary;
        return _ok({
            currency: s.currency,
            referenceYear: s.referenceYear,
            householdCash: s.householdCash,
            householdDebt: s.householdDebt,
            memberDebt: s.memberDebt,
            personalCash: s.memberCash,
            personalBankBalances: s.memberBankBalances,
            personalLiquidWealth: s.personalLiquidWealth,
            householdOwnedAssets: s.householdOwnedAssetValue,
            memberOwnedAssets: s.memberOwnedAssetValue,
            householdOwnedProperty: s.householdOwnedPropertyValue,
            memberOwnedProperty: s.memberOwnedPropertyValue,
            householdEnterpriseEquity: s.householdEnterpriseEquity,
            memberEnterpriseEquity: s.memberEnterpriseEquity,
            totalAssets: s.totalAssets,
            totalLiabilities: s.totalLiabilities,
            netWorth: s.netWorth,
            excludedOtherCurrencies: s.excludedOtherCurrencies || [],
            detail: s
        });
    }

    function getHouseholdEconomicTier(householdId, options) {
        var result = getHouseholdNetWorth(householdId, options);
        if (!result || result.success !== true || !result.summary) return result;
        return _ok({
            tier: R.getEconomicTier(result.summary.netWorth),
            netWorth: result.summary.netWorth,
            referenceYear: result.summary.referenceYear
        });
    }

    // Shared disposable cash remains the household's own balance. Member
    // cash and bank accounts are deliberately excluded from this figure.
    function getHouseholdDisposableCash(householdId) {
        return getHouseholdWealth(householdId);
    }

    function getFinancialTransfers(householdId, options) {
        var payments = window.RecurringPayments;
        if (!payments || typeof payments.getTransfersForParty !== 'function') return [];
        return payments.getTransfersForParty('household', householdId, options || {});
    }

    function getHouseholdDebt(householdId) {
        var h = _queries.getHousehold(householdId);
        return h && _isFiniteNumber(h.debt) ? h.debt : 0;
    }

    function getHouseholdResources(householdId) {
        var h = _queries.getHousehold(householdId);
        if (!h) return { food: 0, livestock: 0, goods: 0 };

        // Resources are not on the flat projection; read the canonical
        // record read-only via HouseholdState._internal.
        var state = window.HouseholdState;
        if (!state || !state._internal
            || typeof state._internal.getHouseholdRecord !== 'function') {
            return { food: 0, livestock: 0, goods: 0 };
        }
        var record = state._internal.getHouseholdRecord(householdId);
        if (!record) return { food: 0, livestock: 0, goods: 0 };
        var r = record.resources || {};
        return {
            food: _isFiniteNumber(r.food) ? r.food : 0,
            livestock: _isFiniteNumber(r.livestock) ? r.livestock : 0,
            goods: _isFiniteNumber(r.goods) ? r.goods : 0
        };
    }

    function calculateRentIncome(householdId, year) {
        var rs = _residenceSystem();
        if (rs && typeof rs.getAnnualRentTotals === 'function') {
            var totals = rs.getAnnualRentTotals(householdId, year);
            return _isFiniteNumber(totals.income) ? totals.income : 0;
        }
        if (!rs || typeof rs.getTotalRentIncome !== 'function') return 0;
        var v = rs.getTotalRentIncome(householdId, 'household');
        return _isFiniteNumber(v) ? v : 0;
    }

    function calculateRentExpenses(householdId, year) {
        var rs = _residenceSystem();
        if (rs && typeof rs.getAnnualRentTotals === 'function') {
            var totals = rs.getAnnualRentTotals(householdId, year);
            return _isFiniteNumber(totals.expenses) ? totals.expenses : 0;
        }
        if (!rs || typeof rs.getTotalRentExpenses !== 'function') return 0;
        var v = rs.getTotalRentExpenses(householdId, 'household');
        return _isFiniteNumber(v) ? v : 0;
    }

    /**
     * Enterprise net income/expense. Delegates to HouseholdRules.
     * Returns {income, expense}. Missing IndustryQueries → 0/0.
     */
    function calculateEnterpriseNet(householdId, year) {
        if (year === undefined || year === null) year = _getCurrentYearSafe();
        var summaries = [];
        var industry = window.IndustryQueries;
        try {
            if (industry && typeof industry.getHouseholdEnterpriseSummariesAtYear === 'function') {
                summaries = industry.getHouseholdEnterpriseSummariesAtYear(householdId, year);
            } else if (year === undefined || year === null || year === _getCurrentYearSafe()) {
                summaries = _queries.getHouseholdEnterpriseSummaries(householdId);
            }
        } catch (e) {
            // Household has enterprises but Industry is not loaded.
            // Return 0/0 rather than throwing — annual processing should
            // still work for a household whose enterprises cannot be
            // summarised right now.
            return { income: 0, expense: 0 };
        }
        return R.calculateEnterpriseNet(summaries);
    }

    // Legacy standing sources have no trustworthy historical start date.
    // They remain usable in the currently selected year, but are not projected
    // backwards as though today's configuration had always existed.
    function _sourceAppliesToYear(source, year) {
        if (!source || typeof source !== 'object') return false;
        if (_isFiniteNumber(source.year)) return source.year === year;
        var start = _isFiniteNumber(source.startYear) ? source.startYear
            : (_isFiniteNumber(source.effectiveYear) ? source.effectiveYear : null);
        var end = _isFiniteNumber(source.endYear) ? source.endYear
            : (_isFiniteNumber(source.throughYear) ? source.throughYear : null);
        if (start !== null && year < start) return false;
        if (end !== null && year > end) return false;
        if (start !== null || end !== null) return true;
        return year === _getCurrentYearSafe();
    }

    /**
     * Total annual income.
     *
     * Includes household-owned income sources, private enterprise profit,
     * rent income and school-profit entries for the effective year.
     * Member employment income is calculated separately and can be included
     * in reported totals only with includeMemberEmployment: true.
     *
     * @param {string} householdId
     * @param {Object} [options] - {year}
     * @returns {number}
     */
    function calculateAnnualIncome(householdId, options) {
        options = options || {};
        var year = _effectiveYear(options);
        if (year === null) return 0;

        var state = window.HouseholdState;
        if (!state || !state._internal
            || typeof state._internal.getHouseholdRecord !== 'function') {
            return 0;
        }
        var record = state._internal.getHouseholdRecord(householdId);
        if (!record) return 0;

        var income = 0;
        var economy = record.economy || {};

        // Explicit sources are included only when their effective interval
        // covers the requested year. Undated legacy sources are current-year
        // only because their historical start cannot be reconstructed.
        if (Array.isArray(economy.incomeSources)) {
            for (var i = 0; i < economy.incomeSources.length; i++) {
                var source = economy.incomeSources[i];
                if (_sourceAppliesToYear(source, year) && _isFiniteNumber(source.amount)) income += source.amount;
            }
        }

        // Member salaries are personal income, not automatically shared
        // household cash. They can be included in an explicitly requested
        // reported-income total, but annual budgets exclude them by default.
        if (options.includeMemberEmployment === true) {
            var memberEmployment = calculateMemberEmploymentIncome(householdId, year, { currency: options.currency || 'G' });
            if (memberEmployment && memberEmployment.success === true) income += memberEmployment.amount;
        }

        // Enterprise summaries are mutable current-state figures. Use them
        // only for the current year unless the industry domain supplies a
        // dedicated historical projection.
        var ent = calculateEnterpriseNet(householdId, year);
        income += ent.income;

        // Rent income (year-agnostic — current contract rent).
        income += calculateRentIncome(householdId, year);

        // School profit for the effective year only.
        if (Array.isArray(economy.schoolProfitHistory)) {
            for (var m = 0; m < economy.schoolProfitHistory.length; m++) {
                if (economy.schoolProfitHistory[m].year === year) {
                    income += economy.schoolProfitHistory[m].amount || 0;
                }
            }
        }

        return income;
    }

    /**
     * Total annual expenses.
     *
     * Includes: explicit expense entries, staff wages, private
     * enterprise loss, rent expenses, tuition for the effective year,
     * and debt interest.
     *
     * @param {string} householdId
     * @param {Object} [options] - {year}
     * @returns {number}
     */
    function calculateMemberEmploymentIncome(householdId, year, options) {
        var employmentHistory = window.EmploymentHistory;
        if (!employmentHistory || typeof employmentHistory.calculateHouseholdAnnualIncome !== 'function') {
            return _fail('EMPLOYMENT_HISTORY_UNAVAILABLE', 'EmploymentHistory is not loaded.');
        }
        return employmentHistory.calculateHouseholdAnnualIncome(
            householdId, year, Object.assign({ currency: 'G' }, options || {})
        );
    }

    function calculateAnnualIncomeBreakdown(householdId, options) {
        options = options || {};
        var year = _effectiveYear(options);
        if (year === null) return _fail('INVALID_YEAR', 'Invalid year');
        var householdIncome = calculateAnnualIncome(householdId, { year: year });
        var memberIncome = calculateMemberEmploymentIncome(householdId, year, { currency: options.currency || 'EUR' });
        return _ok({
            year: year,
            householdIncome: householdIncome,
            memberEmploymentIncome: memberIncome && memberIncome.success === true ? memberIncome.amount : 0,
            memberEmploymentDetail: memberIncome,
            reportedCombinedIncome: householdIncome + (memberIncome && memberIncome.success === true ? memberIncome.amount : 0)
        });
    }

    /**
     * Annual G payroll for active household service relationships.
     * Household staff roster entries without a service wage contract are
     * appointments only and do not create an assumed expense.
     */
    function _getServiceWageAtYear(relationship, year) {
        var metadata = relationship && relationship.metadata || {};
        var history = Array.isArray(metadata.wageHistory) ? metadata.wageHistory : [];
        var selected = null;
        history.forEach(function (entry) {
            if (!entry || !_isFiniteNumber(entry.year) || entry.year > year) return;
            var amount = _isFiniteNumber(entry.wage) ? entry.wage : entry.amount;
            if (!_isFiniteNumber(amount) || amount < 0) return;
            if (!selected || entry.year >= selected.year) {
                selected = { year: entry.year, wage: amount };
            }
        });
        if (selected) return selected.wage;
        return year === _getCurrentYearSafe() && _isFiniteNumber(metadata.wage)
            ? metadata.wage : null;
    }

    function calculateAnnualStaffWages(householdId, year) {
        if (!_isFiniteNumber(year)) return 0;
        var relationships = window.RelationshipQueries;
        var householdQueries = window.HouseholdQueries;
        if (!relationships || typeof relationships.getByType !== 'function'
            || !householdQueries || typeof householdQueries.getCharacterHousehold !== 'function') {
            return 0;
        }

        // Include ended service records: a contract that ended after the
        // requested year was still active in that historical snapshot.
        var records = relationships.getByType('service') || [];
        var total = 0;
        for (var i = 0; i < records.length; i++) {
            var relationship = records[i];
            if (!relationship || relationship.type !== 'service'
                || typeof relationship.startYear !== 'number'
                || relationship.startYear > year
                || (relationship.endYear !== null && relationship.endYear !== undefined
                    && relationship.endYear < year)) continue;

            var employerHousehold = typeof householdQueries.getCharacterHouseholdAtYear === 'function'
                ? householdQueries.getCharacterHouseholdAtYear(relationship.participantA, year)
                : (year === _getCurrentYearSafe()
                    ? householdQueries.getCharacterHousehold(relationship.participantA) : null);
            if (!employerHousehold || employerHousehold.id !== householdId) continue;

            var wage = _getServiceWageAtYear(relationship, year);
            if (_isFiniteNumber(wage) && wage > 0) total += wage;
        }
        return total;
    }

    function calculateAnnualExpenses(householdId, options) {
        var year = _effectiveYear(options);
        if (year === null) return 0;

        var state = window.HouseholdState;
        if (!state || !state._internal
            || typeof state._internal.getHouseholdRecord !== 'function') {
            return 0;
        }
        var record = state._internal.getHouseholdRecord(householdId);
        if (!record) return 0;

        var expenses = 0;
        var economy = record.economy || {};

        if (Array.isArray(economy.expenses)) {
            for (var i = 0; i < economy.expenses.length; i++) {
                var expense = economy.expenses[i];
                if (_sourceAppliesToYear(expense, year) && _isFiniteNumber(expense.amount)) expenses += expense.amount;
            }
        }

        // Staff payroll comes from canonical service contracts. Staff
        // roster/position entries without an explicit wage are not paid
        // employment and must not create an assumed expense.
        expenses += calculateAnnualStaffWages(householdId, year);

        // Enterprise loss.
        var ent = calculateEnterpriseNet(householdId, year);
        expenses += ent.expense;

        // Rent expenses.
        expenses += calculateRentExpenses(householdId, year);

        // Tuition is debited immediately by trackTuitionExpense. Its history is
        // an audit ledger, not a second annual expense source. Counting it here
        // would charge both enrolment and annual tuition twice.

        // Debt interest must use the balance that existed in this year.
        // If no historical baseline exists, today's debt is not a valid
        // substitute for a past year.
        var debtSnapshot = getHouseholdDebtAtYear(householdId, year);
        var hasDebtBaseline = _isFiniteNumber((record.economy || {}).debtLedgerStartYear);
        var debtForYear = debtSnapshot && debtSnapshot.known
            ? debtSnapshot.value
            : (year === _getCurrentYearSafe() && !hasDebtBaseline ? record.debt : null);
        if (_isFiniteNumber(debtForYear)) {
            expenses += R.calculateAnnualDebtInterest(debtForYear);
        }

        return expenses;
    }

    function computeNetAnnualChange(householdId, options) {
        return calculateAnnualIncome(householdId, options)
             - calculateAnnualExpenses(householdId, options);
    }

    function isBankrupt(householdId) {
        var h = _queries.getHousehold(householdId);
        if (!h) return false;
        return R.evaluateBankruptcy(h.wealth);
    }

    // =========================================================================
    // 4. MUTATION CORE
    // =========================================================================
    //
    // _applyMutation is the ONLY place in this module that mutates a
    // household record. It:
    //
    //   1. Reads the canonical record via HouseholdQueries (verifying
    //      the household exists).
    //   2. Runs a PURE projection function (`mutator`) that receives
    //      the current record and returns a PATCH object — a plain
    //      object of field → new value. The mutator MUST NOT mutate
    //      the record it was given.
    //   3. Applies the patch via HouseholdCommands.updateHousehold. The
    //      command validates the allowlist and commits (marks dirty,
    //      publishes, dispatches).
    //   4. Persists ONCE via HouseholdCommands.persist.
    //
    // Why patch-then-command instead of mutate-then-commit:
    //
    //   - updateHousehold validates field ownership. A mutator that
    //     wrote a forbidden field would have partially applied the
    //     mutation before the command rejected it. Patch-then-command
    //     means the command sees the whole change at once and can
    //     reject it cleanly before any field is touched.
    //
    //   - The mutation is expressed in one place (the patch), so the
    //     audit trail (transaction history) and the actual change are
    //     built from the same values.
    //
    // Mutator contract:
    //
    //   function mutator(record) -> patch
    //     - record is the CANONICAL household object; treat as read-only.
    //     - patch is a plain object whose keys are in the
    //       _ALLOWED_HOUSEHOLD_UPDATE_FIELDS allowlist of
    //       household-commands.js. Typically { wealth, debt, resources,
    //       economy, eventLog, status }.
    //     - Mutators that need to abort return { __abort: true,
    //       code, reason }. _applyMutation surfaces that as a _fail.
    //
    // _applyMutation returns:
    //
    //   _ok({ householdId, ...extra })
    //   _fail(code, reason)
    //
    // It does NOT dispatch domain-specific events beyond what
    // HouseholdCommands.updateHousehold already publishes
    // ('householdUpdated'). Callers that need a distinct event name (for
    // subscriber listeners) call HouseholdState.publish themselves
    // AFTER the mutation succeeds.

    function _applyMutation(householdId, mutator, extraData, options) {
        var state = window.HouseholdState;
        if (!state || !state._internal
            || typeof state._internal.getHouseholdRecord !== 'function') {
            return _fail('STATE_UNAVAILABLE', 'HouseholdState is not available');
        }
        var record = state._internal.getHouseholdRecord(householdId);
        if (!record) return _fail('NOT_FOUND', 'Household not found');

        // Run the pure projection.
        var patch;
        try {
            patch = mutator(record);
        } catch (e) {
            return _fail(
                'MUTATOR_THREW',
                (e && e.message) ? e.message : 'Mutator threw'
            );
        }

        if (!patch || typeof patch !== 'object') {
            return _fail(
                'MUTATOR_INVALID',
                'Mutator returned a non-object patch'
            );
        }
        if (patch.__abort === true) {
            return _fail(
                patch.code || 'MUTATION_ABORTED',
                patch.reason || 'Mutation aborted'
            );
        }

        // Apply via the command. The command's allowlist rejects
        // forbidden fields. The command's _commit does markDirty +
        // publish('householdUpdated') + dispatch.
        var commitResult = _commands.applyEconomyPatch(householdId, patch);
        if (!commitResult || commitResult.success === false) {
            return _fail(
                (commitResult && commitResult.code) || 'COMMIT_FAILED',
                (commitResult && commitResult.reason) || 'Failed to apply mutation'
            );
        }

        // Persist once.
        var persistResult = (options && options.skipPersist)
            ? { success: true }
            : _commands.persist();
        if (!persistResult || persistResult.success === false) {
            return _fail(
                (persistResult && persistResult.code) || 'PERSIST_FAILED',
                (persistResult && persistResult.reason) || 'Failed to persist'
            );
        }

        var data = { householdId: householdId };
        if (extraData && typeof extraData === 'object') {
            for (var k in extraData) {
                if (Object.prototype.hasOwnProperty.call(extraData, k)) {
                    data[k] = extraData[k];
                }
            }
        }
        return _ok(data);
    }

    /**
     * Appends a transaction entry to the household's economy.transactions
     * and trims the history. Mutates `economy` in place — callers pass a
     * shallow copy of the current economy object.
     *
     * @private
     */
    function _pushTransaction(economy, entry) {
        if (!economy || typeof economy !== 'object') return;
        if (!Array.isArray(economy.transactions)) economy.transactions = [];
        economy.transactions.push(entry);
        var cap = C.THRESHOLDS.MAX_TRANSACTION_HISTORY;
        if (economy.transactions.length > cap) {
            economy.transactions = economy.transactions.slice(-cap);
        }
    }

    /**
     * Returns a shallow copy of the household's economy object plus an
     * `economy.transactions` array that is guaranteed to exist and to be
     * a real array (not a reference into canonical state).
     *
     * @private
     */
    function _copyEconomy(record) {
        var economy = (record && record.economy && typeof record.economy === 'object')
            ? Object.assign({}, record.economy)
            : {};
        economy.transactions = Array.isArray(economy.transactions)
            ? economy.transactions.map(function(entry) {
                return entry && typeof entry === 'object' ? Object.assign({}, entry) : entry;
            })
            : [];
        economy.salaryIncomeHistory = Array.isArray(economy.salaryIncomeHistory)
            ? economy.salaryIncomeHistory.map(function(entry) {
                return entry && typeof entry === 'object' ? Object.assign({}, entry) : entry;
            })
            : [];
        economy.tuitionExpensesHistory = Array.isArray(economy.tuitionExpensesHistory)
            ? economy.tuitionExpensesHistory.map(function(entry) {
                return entry && typeof entry === 'object' ? Object.assign({}, entry) : entry;
            })
            : [];
        ['wealthLedger', 'debtLedger', 'foodLedger', 'livestockLedger', 'goodsLedger']
            .forEach(function (key) {
                economy[key] = Array.isArray(economy[key])
                    ? economy[key].map(function (event) {
                        return event && typeof event === 'object'
                            ? Object.assign({}, event) : event;
                    })
                    : [];
            });
        return economy;
    }

    /**
     * Records a dated wealth event independently of the mutable current
     * balance. The opening balance is a baseline at the start of the first
     * tracked year. Events entered before that baseline adjust the baseline
     * and remain marked as already incorporated, so later snapshots do not
     * count them twice. Years before the baseline remain explicitly unknown.
     */
    function _recordWealthLedger(economy, year, delta, type, metadata, balanceBefore) {
        if (!economy || typeof economy !== 'object'
            || !_isFiniteNumber(year) || !_isFiniteNumber(delta)) return null;
        if (!Array.isArray(economy.wealthLedger)) economy.wealthLedger = [];
        if (!_isFiniteNumber(economy.wealthLedgerStartYear)
            || !_isFiniteNumber(economy.wealthLedgerOpeningBalance)) {
            economy.wealthLedgerStartYear = year;
            economy.wealthLedgerOpeningBalance = _isFiniteNumber(balanceBefore)
                ? balanceBefore : 0;
        }
        var incorporated = year < economy.wealthLedgerStartYear;
        if (incorporated) economy.wealthLedgerOpeningBalance += delta;
        var sequence = _isFiniteNumber(economy.wealthLedgerNextSequence)
            ? economy.wealthLedgerNextSequence : 0;
        if (!_isFiniteNumber(economy.wealthLedgerNextSequence)) {
            economy.wealthLedger.forEach(function (existing) {
                if (existing && _isFiniteNumber(existing.sequence)) {
                    sequence = Math.max(sequence, existing.sequence + 1);
                }
            });
        }
        economy.wealthLedgerNextSequence = sequence + 1;
        var event = {
            id: 'wealth-' + sequence,
            sequence: sequence,
            year: year,
            type: type || 'adjustment',
            amount: delta,
            includedInOpeningBalance: incorporated,
            timestamp: Date.now()
        };
        if (metadata && typeof metadata === 'object') {
            Object.keys(metadata).forEach(function (key) {
                if (key !== 'id' && key !== 'sequence' && key !== 'year'
                    && key !== 'amount' && key !== 'includedInOpeningBalance') {
                    event[key] = metadata[key];
                }
            });
        }
        economy.wealthLedger.push(event);
        return event;
    }

    // Annual economy results are derived records, not one-way payments.
    // Replacing a year's result removes its previous contribution before the
    // new result is recorded, including when that event was folded into a
    // later-established opening balance.
    function _replaceAnnualWealthEvent(economy, year, delta, metadata, balanceBefore) {
        if (!economy || !_isFiniteNumber(year) || !_isFiniteNumber(delta)) return null;
        if (!Array.isArray(economy.wealthLedger)) economy.wealthLedger = [];
        economy.wealthLedger = economy.wealthLedger.filter(function (event) {
            if (!event || event.type !== 'annual_economy' || event.year !== year) return true;
            if (event.includedInOpeningBalance === true
                && _isFiniteNumber(economy.wealthLedgerOpeningBalance)
                && _isFiniteNumber(event.amount)) {
                economy.wealthLedgerOpeningBalance -= event.amount;
            }
            return false;
        });
        return _recordWealthLedger(economy, year, delta, 'annual_economy', metadata, balanceBefore);
    }

    function _recordDatedBalanceLedger(economy, key, year, delta, type, metadata, balanceBefore) {
        if (!economy || typeof economy !== 'object'
            || !_isFiniteNumber(year) || !_isFiniteNumber(delta)
            || typeof key !== 'string' || !key) return null;
        var ledgerKey = key + 'Ledger';
        var startKey = key + 'LedgerStartYear';
        var openingKey = key + 'LedgerOpeningBalance';
        var sequenceKey = key + 'LedgerNextSequence';
        if (!Array.isArray(economy[ledgerKey])) economy[ledgerKey] = [];
        if (!_isFiniteNumber(economy[startKey]) || !_isFiniteNumber(economy[openingKey])) {
            economy[startKey] = year;
            economy[openingKey] = _isFiniteNumber(balanceBefore) ? balanceBefore : 0;
        }
        var incorporated = year < economy[startKey];
        if (incorporated) economy[openingKey] += delta;
        var sequence = _isFiniteNumber(economy[sequenceKey]) ? economy[sequenceKey] : 0;
        if (!_isFiniteNumber(economy[sequenceKey])) {
            economy[ledgerKey].forEach(function (existing) {
                if (existing && _isFiniteNumber(existing.sequence)) {
                    sequence = Math.max(sequence, existing.sequence + 1);
                }
            });
        }
        economy[sequenceKey] = sequence + 1;
        var event = {
            id: key + '-' + sequence,
            sequence: sequence,
            year: year,
            type: type || 'adjustment',
            amount: delta,
            includedInOpeningBalance: incorporated,
            timestamp: Date.now()
        };
        if (metadata && typeof metadata === 'object') {
            Object.keys(metadata).forEach(function (name) {
                if (name !== 'id' && name !== 'sequence' && name !== 'year'
                    && name !== 'amount' && name !== 'includedInOpeningBalance') {
                    event[name] = metadata[name];
                }
            });
        }
        economy[ledgerKey].push(event);
        return event;
    }

    function _calculateDatedBalanceAtYear(economy, key, year) {
        var ledgerKey = key + 'Ledger';
        var startKey = key + 'LedgerStartYear';
        var openingKey = key + 'LedgerOpeningBalance';
        if (!_isFiniteNumber(year) || !economy
            || !_isFiniteNumber(economy[startKey])
            || !_isFiniteNumber(economy[openingKey])
            || !Array.isArray(economy[ledgerKey])) {
            return { known: false, value: null, year: year, reason: 'No dated ' + key + ' baseline exists' };
        }
        if (year < economy[startKey]) {
            return {
                known: false, value: null, year: year, baselineYear: economy[startKey],
                reason: 'The ' + key + ' ledger does not establish a balance before its baseline year'
            };
        }
        var value = economy[openingKey];
        var events = economy[ledgerKey].slice().sort(function (a, b) {
            return a.year - b.year || (a.sequence || 0) - (b.sequence || 0);
        });
        events.forEach(function (event) {
            if (!event || event.includedInOpeningBalance === true || event.year > year) return;

            // Re-evaluate clamped debt/resource changes against the balance
            // produced by earlier events in this historical replay.
            if ((key === 'debt' || key === 'food' || key === 'livestock' || key === 'goods')
                && event.replayPolicy === 'clamp-at-zero'
                && _isFiniteNumber(event.requestedDelta)) {
                value = Math.max(0, value + event.requestedDelta);
                return;
            }

            // Older events and transfers/trades without replay inputs retain
            // their recorded signed balance delta.
            if (_isFiniteNumber(event.amount)) value += event.amount;
        });
        return { known: true, value: value, year: year, baselineYear: economy[startKey] };
    }

    // Reconcile only balances backed by an explicit ledger baseline.
    // The selected world year is the canonical balance horizon; a future-dated
    // event must not be pulled into the currently selected snapshot.
    function _reconcileDatedBalancePatch(economy, year) {
        var patch = {};
        if (!_isFiniteNumber(year) || Math.floor(year) !== year || !economy) return patch;
        ['debt', 'food', 'livestock', 'goods'].forEach(function (key) {
            var snapshot = _calculateDatedBalanceAtYear(economy, key, year);
            if (!snapshot.known) return;
            if (key === 'debt') patch.debt = snapshot.value;
            else {
                if (!patch.resources) patch.resources = {};
                patch.resources[key] = snapshot.value;
            }
        });
        return patch;
    }

    function _calculateWealthAtYear(economy, year) {
        if (!_isFiniteNumber(year) || !economy
            || !_isFiniteNumber(economy.wealthLedgerStartYear)
            || !_isFiniteNumber(economy.wealthLedgerOpeningBalance)
            || !Array.isArray(economy.wealthLedger)) {
            return { known: false, wealth: null, year: year, reason: 'No dated wealth baseline exists' };
        }
        if (year < economy.wealthLedgerStartYear) {
            return {
                known: false,
                wealth: null,
                year: year,
                baselineYear: economy.wealthLedgerStartYear,
                reason: 'The wealth ledger does not establish a balance before its baseline year'
            };
        }
        var wealth = economy.wealthLedgerOpeningBalance;
        var events = economy.wealthLedger.slice().sort(function (a, b) {
            return a.year - b.year || (a.sequence || 0) - (b.sequence || 0);
        });
        for (var i = 0; i < events.length; i++) {
            var event = events[i];
            if (!event || event.includedInOpeningBalance === true || event.year > year) continue;
            if (_isFiniteNumber(event.amount)) wealth += event.amount;
        }
        return {
            known: true,
            wealth: wealth,
            year: year,
            baselineYear: economy.wealthLedgerStartYear,
            openingBalance: economy.wealthLedgerOpeningBalance
        };
    }

    function _getHouseholdBalanceAtYear(householdId, year, key) {
        if (!_isFiniteNumber(year) || Math.floor(year) !== year) {
            return { known: false, value: null, year: year, reason: 'A whole-number year is required' };
        }
        var state = window.HouseholdState;
        if (!state || !state._internal
            || typeof state._internal.getHouseholdRecord !== 'function') {
            return { known: false, value: null, year: year, reason: 'Household state is unavailable' };
        }
        var record = state._internal.getHouseholdRecord(householdId);
        if (!record) return { known: false, value: null, year: year, reason: 'Household not found' };
        return _calculateDatedBalanceAtYear(record.economy || {}, key, year);
    }

    function getHouseholdDebtAtYear(householdId, year) {
        return _getHouseholdBalanceAtYear(householdId, year, 'debt');
    }

    function getHouseholdResourceAtYear(householdId, resourceType, year) {
        if (['food', 'livestock', 'goods'].indexOf(resourceType) === -1) {
            return { known: false, value: null, year: year, reason: 'Invalid resource type' };
        }
        return _getHouseholdBalanceAtYear(householdId, year, resourceType);
    }

    function establishHouseholdFinancialBaseline(householdId, year) {
        if (!_isFiniteNumber(year) || Math.floor(year) !== year) {
            return _fail('INVALID_YEAR', 'A whole-number year is required');
        }
        var state = window.HouseholdState;
        if (!state || !state._internal
            || typeof state._internal.getHouseholdRecord !== 'function') {
            return _fail('STATE_UNAVAILABLE', 'HouseholdState is not available');
        }
        var record = state._internal.getHouseholdRecord(householdId);
        if (!record) return _fail('NOT_FOUND', 'Household not found');
        var currentResources = record.resources && typeof record.resources === 'object'
            ? record.resources : {};
        var balances = {
            wealth: _isFiniteNumber(record.wealth) ? record.wealth : 0,
            debt: _isFiniteNumber(record.debt) ? record.debt : 0,
            food: _isFiniteNumber(currentResources.food) ? currentResources.food : 0,
            livestock: _isFiniteNumber(currentResources.livestock) ? currentResources.livestock : 0,
            goods: _isFiniteNumber(currentResources.goods) ? currentResources.goods : 0
        };
        var economy = _copyEconomy(record);
        var baselineKeys = [
            'wealthLedgerStartYear', 'debtLedgerStartYear',
            'foodLedgerStartYear', 'livestockLedgerStartYear', 'goodsLedgerStartYear'
        ];
        var ledgerKeys = [
            'wealthLedger', 'debtLedger', 'foodLedger', 'livestockLedger', 'goodsLedger'
        ];
        if (baselineKeys.some(function (key) { return _isFiniteNumber(economy[key]); })
            || ledgerKeys.some(function (key) {
                return Array.isArray(economy[key]) && economy[key].length > 0;
            })) {
            return _fail('BASELINE_ALREADY_EXISTS', 'A household financial baseline already exists');
        }
        ['wealth', 'debt', 'food', 'livestock', 'goods'].forEach(function (key) {
            economy[key + 'LedgerStartYear'] = year;
            economy[key + 'LedgerOpeningBalance'] = balances[key];
            economy[key + 'LedgerNextSequence'] = 0;
            economy[key + 'Ledger'] = [];
        });
        return _applyMutation(householdId, function () {
            return { economy: economy };
        }, { year: year, openingBalances: balances });
    }

    function recordExternalWealthChange(record, year, delta, metadata, balanceBefore) {
        if (!record || typeof record !== 'object') {
            return _fail('INVALID_HOUSEHOLD_RECORD', 'A canonical household record is required');
        }
        if (!_isFiniteNumber(year) || Math.floor(year) !== year || !_isFiniteNumber(delta)) {
            return _fail('INVALID_LEDGER_EVENT', 'A whole-number year and finite delta are required');
        }
        var economy = _copyEconomy(record);
        _recordWealthLedger(
            economy, year, delta, 'financial_transfer', metadata || {},
            _isFiniteNumber(balanceBefore) ? balanceBefore : (Number(record.wealth) || 0) - delta
        );
        record.economy = economy;
        return _ok({ year: year, delta: delta });
    }

    function getHouseholdWealthAtYear(householdId, year) {
        if (!_isFiniteNumber(year) || Math.floor(year) !== year) {
            return { known: false, wealth: null, year: year, reason: 'A whole-number year is required' };
        }
        var state = window.HouseholdState;
        if (!state || !state._internal
            || typeof state._internal.getHouseholdRecord !== 'function') {
            return { known: false, wealth: null, year: year, reason: 'Household state is unavailable' };
        }
        var record = state._internal.getHouseholdRecord(householdId);
        if (!record) return { known: false, wealth: null, year: year, reason: 'Household not found' };
        return _calculateWealthAtYear(record.economy || {}, year);
    }

    // =========================================================================
    // 5. WEALTH / DEBT / RESOURCE MUTATIONS
    // =========================================================================

    function updateHouseholdWealth(householdId, delta, reason, options) {
        if (!_isFiniteNumber(delta)) {
            return _fail('INVALID_DELTA', 'delta must be a finite number');
        }
        var h = _queries.getHousehold(householdId);
        if (!h) return _fail('NOT_FOUND', 'Household not found');

        var year = _effectiveYear(options);
        if (year === null) return _fail('INVALID_YEAR', 'Invalid year');

        var oldWealth = _isFiniteNumber(h.wealth) ? h.wealth : 0;

        return _applyMutation(householdId, function(record) {
            var currentWealth = _isFiniteNumber(record.wealth) ? record.wealth : 0;
            var newWealth = currentWealth + delta;

            var economy = _copyEconomy(record);
            _recordWealthLedger(economy, year, delta, 'wealth_change', {
                reason: reason || 'Wealth adjustment'
            }, currentWealth);
            _pushTransaction(economy, {
                year: year,
                type: 'wealth_change',
                amount: delta,
                reason: reason || 'Wealth adjustment',
                oldWealth: currentWealth,
                newWealth: newWealth,
                timestamp: Date.now()
            });

            return {
                wealth: newWealth,
                economy: economy
            };
        }, {
            oldWealth: oldWealth,
            newWealth: oldWealth + delta,
            delta: delta
        });
    }

    function modifyHouseholdDebt(householdId, delta, options) {
        if (!_isFiniteNumber(delta)) {
            return _fail('INVALID_DELTA', 'delta must be a finite number');
        }
        var h = _queries.getHousehold(householdId);
        if (!h) return _fail('NOT_FOUND', 'Household not found');

        var year = _effectiveYear(options);
        if (year === null) return _fail('INVALID_YEAR', 'Invalid year');

        var oldDebt = _isFiniteNumber(h.debt) ? h.debt : 0;

        return _applyMutation(householdId, function(record) {
            var currentDebt = _isFiniteNumber(record.debt) ? record.debt : 0;
            var newDebt = Math.max(0, currentDebt + delta);

            var economy = _copyEconomy(record);
            _recordDatedBalanceLedger(
                economy, 'debt', year, newDebt - currentDebt, 'debt_change',
                { requestedDelta: delta, replayPolicy: 'clamp-at-zero' }, currentDebt
            );
            _pushTransaction(economy, {
                year: year,
                type: 'debt_change',
                amount: delta,
                oldDebt: currentDebt,
                newDebt: newDebt,
                timestamp: Date.now()
            });

            var reconciliationYear = _getCurrentYearSafe();
            var reconciled = _isFiniteNumber(reconciliationYear)
                && Math.floor(reconciliationYear) === reconciliationYear
                && year <= reconciliationYear
                ? _reconcileDatedBalancePatch(economy, reconciliationYear)
                : {};
            return {
                debt: reconciled.debt !== undefined ? reconciled.debt : newDebt,
                economy: economy
            };
        }, {
            oldDebt: oldDebt,
            newDebt: Math.max(0, oldDebt + delta),
            delta: delta
        });
    }

    function updateHouseholdResources(householdId, resourceType, delta, options) {
        var valid = ['food', 'livestock', 'goods'];
        if (valid.indexOf(resourceType) === -1) {
            return _fail(
                'INVALID_RESOURCE_TYPE',
                'Resource type must be food, livestock, or goods'
            );
        }
        if (!_isFiniteNumber(delta)) {
            return _fail('INVALID_DELTA', 'delta must be a finite number');
        }

        var year = _effectiveYear(options);
        if (year === null) return _fail('INVALID_YEAR', 'Invalid year');

        var current = getHouseholdResources(householdId);
        var oldValue = current[resourceType] || 0;
        var newValue = Math.max(0, oldValue + delta);

        return _applyMutation(householdId, function(record) {
            var currentResources = (record.resources
                && typeof record.resources === 'object')
                ? Object.assign({}, record.resources)
                : { food: 0, livestock: 0, goods: 0 };

            var currentVal = _isFiniteNumber(currentResources[resourceType])
                ? currentResources[resourceType]
                : 0;
            var newVal = Math.max(0, currentVal + delta);

            var economy = _copyEconomy(record);
            _recordDatedBalanceLedger(
                economy, resourceType, year, newVal - currentVal,
                'resource_change',
                { requestedDelta: delta, replayPolicy: 'clamp-at-zero' }, currentVal
            );
            if (!Array.isArray(economy.resourceHistory)) economy.resourceHistory = [];
            economy.resourceHistory.push({
                year: year,
                resource: resourceType,
                delta: delta,
                oldValue: currentVal,
                newValue: newVal,
                timestamp: Date.now()
            });
            var cap = C.THRESHOLDS.MAX_RESOURCE_HISTORY;
            if (economy.resourceHistory.length > cap) {
                economy.resourceHistory = economy.resourceHistory.slice(-cap);
            }

            currentResources[resourceType] = newVal;
            var reconciliationYear = _getCurrentYearSafe();
            var reconciled = _isFiniteNumber(reconciliationYear)
                && Math.floor(reconciliationYear) === reconciliationYear
                && year <= reconciliationYear
                ? _reconcileDatedBalancePatch(economy, reconciliationYear)
                : {};
            if (reconciled.resources) {
                ['food', 'livestock', 'goods'].forEach(function (key) {
                    if (reconciled.resources[key] !== undefined) {
                        currentResources[key] = reconciled.resources[key];
                    }
                });
            }

            return {
                resources: currentResources,
                economy: economy
            };
        }, {
            resourceType: resourceType,
            oldValue: oldValue,
            newValue: newValue,
            delta: delta
        });
    }

    // =========================================================================
    // 6. SALARY / TUITION / SCHOOL PROFIT
    // =========================================================================

    function receiveSalary(householdId, characterId, roleId, salary, year) {
        if (!_isFiniteNumber(salary)) {
            return _fail('INVALID_SALARY', 'salary must be a finite number');
        }

        var h = _queries.getHousehold(householdId);
        if (!h) return _fail('NOT_FOUND', 'Household not found');

        var y = (year === undefined || year === null)
            ? _getCurrentYearSafe()
            : year;
        if (!_isFiniteNumber(y)) {
            return _fail('INVALID_YEAR', 'Invalid year');
        }

        var oldWealth = _isFiniteNumber(h.wealth) ? h.wealth : 0;

        return _applyMutation(householdId, function(record) {
            var currentWealth = _isFiniteNumber(record.wealth) ? record.wealth : 0;
            var newWealth = currentWealth + salary;

            var economy = _copyEconomy(record);

            _recordWealthLedger(economy, y, salary, 'salary_received', {
                characterId: characterId, roleId: roleId || null
            }, currentWealth);
            economy.salaryIncome = (_isFiniteNumber(economy.salaryIncome)
                ? economy.salaryIncome : 0) + salary;

            if (!Array.isArray(economy.salaryIncomeHistory)) {
                economy.salaryIncomeHistory = [];
            }
            economy.salaryIncomeHistory.push({
                year: y,
                characterId: characterId,
                roleId: roleId || null,
                amount: salary,
                timestamp: Date.now()
            });
            var cap = C.THRESHOLDS.MAX_SALARY_HISTORY;
            if (economy.salaryIncomeHistory.length > cap) {
                economy.salaryIncomeHistory = economy.salaryIncomeHistory.slice(-cap);
            }

            _pushTransaction(economy, {
                year: y,
                type: 'salary_received',
                amount: salary,
                roleId: roleId || null,
                characterId: characterId,
                oldWealth: currentWealth,
                newWealth: newWealth,
                timestamp: Date.now()
            });

            return {
                wealth: newWealth,
                economy: economy
            };
        }, {
            characterId: characterId,
            roleId: roleId || null,
            amount: salary,
            year: y
        });
    }

    /**
     * Reconciles one character's annual household salary as a replaceable
     * year-scoped outcome. The source key is stable across retries and salary
     * corrections, so a changed calculation adjusts the existing credit
     * instead of appending another payment.
     *
     * Recipient changes are deliberately refused here: moving an existing
     * source between households requires a coordinated two-household
     * compensation boundary, not two unrelated credits.
     */
    function reconcileAnnualSalary(householdId, characterId, roleId, salary, year, options) {
        options = options || {};
        if (!_isFiniteNumber(salary) || salary < 0) {
            return _fail('INVALID_SALARY', 'Annual salary must be a finite non-negative number');
        }
        if (!_isFiniteNumber(year) || Math.floor(year) !== year) {
            return _fail('INVALID_YEAR', 'Annual salary requires a whole-number year');
        }
        if (typeof characterId !== 'string' || !characterId) {
            return _fail('INVALID_CHARACTER', 'Annual salary requires a character id');
        }

        var sourceKey = typeof options.sourceKey === 'string' && options.sourceKey
            ? options.sourceKey
            : 'annual-character-salary:' + year + ':' + characterId;
        var state = window.HouseholdState;
        if (!state || !state._internal ||
            typeof state._internal.getHouseholdRecord !== 'function') {
            return _fail('STATE_UNAVAILABLE', 'HouseholdState is not available');
        }

        // Detect a previously reconciled source in another household. Never
        // silently credit the new recipient while leaving the old credit in
        // place.
        if (!state._internal ||
            typeof state._internal.getAllHouseholdRecords !== 'function') {
            return _fail('STATE_UNAVAILABLE',
                'HouseholdState household enumeration is required to verify annual salary recipient identity');
        }
        var allHouseholds = state._internal.getAllHouseholdRecords({ includeDeprecated: true });
        if (!Array.isArray(allHouseholds)) {
            return _fail('STATE_UNAVAILABLE',
                'HouseholdState.getAllHouseholds returned an invalid household list');
        }
        for (var hi = 0; hi < allHouseholds.length; hi++) {
            var other = allHouseholds[hi];
            if (!other || other.id === householdId) continue;
            var otherRecord = state._internal.getHouseholdRecord(other.id);
            var otherHistory = otherRecord && otherRecord.economy &&
                otherRecord.economy.salaryIncomeHistory;
            if (Array.isArray(otherHistory) && otherHistory.some(function(entry) {
                return entry && (entry.sourceKey === sourceKey ||
                    (!entry.sourceKey && entry.year === year &&
                     entry.characterId === characterId && (entry.roleId || null) === (roleId || null)));
            })) {
                return _fail('SALARY_RECIPIENT_CHANGED',
                    'This annual salary is already recorded against another household; recipient migration needs a coordinated reversal.');
            }
        }

        var household = _queries.getHousehold(householdId);
        if (!household) return _fail('NOT_FOUND', 'Household not found');

        return _applyMutation(householdId, function(record) {
            var currentWealth = _isFiniteNumber(record.wealth) ? record.wealth : 0;
            var economy = _copyEconomy(record);
            if (!Array.isArray(economy.salaryIncomeHistory)) economy.salaryIncomeHistory = [];

            var historyMatches = [];
            for (var i = 0; i < economy.salaryIncomeHistory.length; i++) {
                var history = economy.salaryIncomeHistory[i];
                if (!history) continue;
                if (history.sourceKey === sourceKey ||
                    (!history.sourceKey && history.year === year &&
                     history.characterId === characterId && (history.roleId || null) === (roleId || null))) {
                    historyMatches.push(history);
                }
            }
            if (historyMatches.length > 1) {
                return { __abort: true, code: 'AMBIGUOUS_LEGACY_SALARY',
                    reason: 'Multiple legacy salary entries match this character and year; refusing an unsafe automatic merge.' };
            }

            var ledgerMatches = [];
            for (var li = 0; li < economy.wealthLedger.length; li++) {
                var ledgerEvent = economy.wealthLedger[li];
                if (!ledgerEvent) continue;
                if (ledgerEvent.sourceKey === sourceKey ||
                    (ledgerEvent.type === 'salary_received' && !ledgerEvent.sourceKey &&
                     ledgerEvent.year === year && ledgerEvent.characterId === characterId &&
                     (ledgerEvent.roleId || null) === (roleId || null))) {
                    ledgerMatches.push(ledgerEvent);
                }
            }
            if (ledgerMatches.length > 1) {
                return { __abort: true, code: 'AMBIGUOUS_LEGACY_SALARY',
                    reason: 'Multiple legacy salary ledger entries match this character and year; refusing an unsafe automatic merge.' };
            }

            var historyEntry = historyMatches.length ? historyMatches[0] : null;
            var ledgerEntry = ledgerMatches.length ? ledgerMatches[0] : null;
            var ledgerSalaryAmount = ledgerEntry && _isFiniteNumber(ledgerEntry.reconciledSalaryAmount)
                ? ledgerEntry.reconciledSalaryAmount
                : (ledgerEntry && _isFiniteNumber(ledgerEntry.amount) ? ledgerEntry.amount : null);
            var previousAmount = historyEntry && _isFiniteNumber(historyEntry.amount)
                ? historyEntry.amount
                : (ledgerSalaryAmount !== null ? ledgerSalaryAmount : 0);
            if (historyEntry && ledgerEntry && ledgerSalaryAmount !== null &&
                Math.abs(historyEntry.amount - ledgerSalaryAmount) > 0.000001) {
                return { __abort: true, code: 'SALARY_HISTORY_MISMATCH',
                    reason: 'Salary history and wealth ledger disagree; refusing to guess which balance is authoritative.' };
            }

            var delta = salary - previousAmount;
            var newWealth = currentWealth + delta;
            if (ledgerEntry) {
                if (ledgerEntry.includedInOpeningBalance === true &&
                    _isFiniteNumber(economy.wealthLedgerOpeningBalance)) {
                    economy.wealthLedgerOpeningBalance += delta;
                }
                if (ledgerEntry.type === 'salary_adjustment' &&
                    _isFiniteNumber(ledgerEntry.reconciledSalaryAmount)) {
                    ledgerEntry.amount = (_isFiniteNumber(ledgerEntry.amount)
                        ? ledgerEntry.amount : 0) + delta;
                    ledgerEntry.reconciledSalaryAmount = salary;
                } else {
                    ledgerEntry.amount = salary;
                }
                ledgerEntry.sourceKey = sourceKey;
                ledgerEntry.characterId = characterId;
                ledgerEntry.roleId = roleId || null;
            } else {
                // A legacy history row may predate wealth-ledger coverage.
                // Record only the correction delta, never replay the already
                // paid original amount into the historical balance.
                var salaryEvent = _recordWealthLedger(economy, year, historyEntry ? delta : salary,
                    historyEntry ? 'salary_adjustment' : 'salary_received', {
                        characterId: characterId, roleId: roleId || null, sourceKey: sourceKey
                    }, currentWealth);
                if (historyEntry && salaryEvent) salaryEvent.reconciledSalaryAmount = salary;
            }

            if (historyEntry) {
                historyEntry.amount = salary;
                historyEntry.sourceKey = sourceKey;
                historyEntry.characterId = characterId;
                historyEntry.roleId = roleId || null;
                historyEntry.timestamp = Date.now();
            } else {
                economy.salaryIncomeHistory.push({
                    year: year, characterId: characterId, roleId: roleId || null,
                    amount: salary, sourceKey: sourceKey, timestamp: Date.now()
                });
            }
            var salaryHistoryCap = C.THRESHOLDS.MAX_SALARY_HISTORY;
            if (economy.salaryIncomeHistory.length > salaryHistoryCap) {
                economy.salaryIncomeHistory = economy.salaryIncomeHistory.slice(-salaryHistoryCap);
            }

            economy.salaryIncome = (_isFiniteNumber(economy.salaryIncome)
                ? economy.salaryIncome : 0) + delta;
            var transaction = null;
            var transactionMatches = 0;
            for (var ti = economy.transactions.length - 1; ti >= 0; ti--) {
                var candidateTransaction = economy.transactions[ti];
                if (!candidateTransaction || candidateTransaction.type !== 'salary_received') continue;
                if (candidateTransaction.sourceKey === sourceKey ||
                    (!candidateTransaction.sourceKey && candidateTransaction.year === year &&
                     candidateTransaction.characterId === characterId &&
                     (candidateTransaction.roleId || null) === (roleId || null))) {
                    transaction = candidateTransaction;
                    transactionMatches++;
                }
            }
            if (transactionMatches > 1) {
                return { __abort: true, code: 'AMBIGUOUS_LEGACY_SALARY',
                    reason: 'Multiple legacy salary transactions match this character and year; refusing an unsafe automatic merge.' };
            }
            if (transaction) {
                transaction.sourceKey = sourceKey;
                transaction.characterId = characterId;
                transaction.roleId = roleId || null;
                transaction.amount = salary;
                transaction.oldWealth = currentWealth;
                transaction.newWealth = newWealth;
                transaction.timestamp = Date.now();
            } else {
                _pushTransaction(economy, {
                    year: year, type: 'salary_received', amount: salary,
                    roleId: roleId || null, characterId: characterId,
                    sourceKey: sourceKey, oldWealth: currentWealth,
                    newWealth: newWealth, timestamp: Date.now()
                });
            }

            return { wealth: newWealth, economy: economy };
        }, {
            characterId: characterId, roleId: roleId || null,
            amount: salary, year: year, sourceKey: sourceKey
        });
    }

    function getSalaryIncome(householdId, year) {
        var y = (year === undefined || year === null)
            ? _getCurrentYearSafe()
            : year;
        if (!_isFiniteNumber(y)) return 0;

        var state = window.HouseholdState;
        if (!state || !state._internal
            || typeof state._internal.getHouseholdRecord !== 'function') {
            return 0;
        }
        var record = state._internal.getHouseholdRecord(householdId);
        if (!record || !record.economy
            || !Array.isArray(record.economy.salaryIncomeHistory)) {
            return 0;
        }
        var total = 0;
        var hist = record.economy.salaryIncomeHistory;
        for (var i = 0; i < hist.length; i++) {
            if (hist[i].year === y) total += hist[i].amount || 0;
        }
        return total;
    }

    function getTotalSalariesReceived(householdId) {
        var state = window.HouseholdState;
        if (!state || !state._internal
            || typeof state._internal.getHouseholdRecord !== 'function') {
            return 0;
        }
        var record = state._internal.getHouseholdRecord(householdId);
        if (!record || !record.economy) return 0;
        return _isFiniteNumber(record.economy.salaryIncome)
            ? record.economy.salaryIncome
            : 0;
    }

    function trackTuitionExpense(householdId, tuition, institutionId, studentId, year, options) {
        options = options || {};
        if (!_isFiniteNumber(tuition) || tuition < 0) {
            return _fail('INVALID_TUITION', 'tuition must be a finite non-negative number');
        }

        var h = _queries.getHousehold(householdId);
        if (!h) return _fail('NOT_FOUND', 'Household not found');

        var y = (year === undefined || year === null)
            ? _getCurrentYearSafe()
            : year;
        if (!_isFiniteNumber(y)) {
            return _fail('INVALID_YEAR', 'Invalid year');
        }

        var sourceKey = typeof options.sourceKey === 'string' && options.sourceKey
            ? options.sourceKey : null;

        return _applyMutation(householdId, function(record) {
            var currentWealth = _isFiniteNumber(record.wealth) ? record.wealth : 0;
            var economy = _copyEconomy(record);
            if (!Array.isArray(economy.tuitionExpensesHistory)) {
                economy.tuitionExpensesHistory = [];
            }

            var historyEntry = null;
            var ledgerEntry = null;
            var previousAmount = 0;
            if (sourceKey) {
                var historyMatches = economy.tuitionExpensesHistory.filter(function(entry) {
                    return entry && (entry.sourceKey === sourceKey ||
                        (!entry.sourceKey && entry.year === y &&
                         (entry.institutionId || null) === (institutionId || null) &&
                         (entry.studentId || null) === (studentId || null)));
                });
                if (historyMatches.length > 1) {
                    return { __abort: true, code: 'AMBIGUOUS_LEGACY_TUITION',
                        reason: 'Multiple legacy tuition entries match this student and year; refusing an unsafe automatic merge.' };
                }
                historyEntry = historyMatches.length ? historyMatches[0] : null;

                var ledgerMatches = economy.wealthLedger.filter(function(event) {
                    return event && (event.sourceKey === sourceKey ||
                        (event.type === 'tuition_paid' && !event.sourceKey &&
                         event.year === y &&
                         (event.institutionId || null) === (institutionId || null) &&
                         (event.studentId || null) === (studentId || null)));
                });
                if (ledgerMatches.length > 1) {
                    return { __abort: true, code: 'AMBIGUOUS_LEGACY_TUITION',
                        reason: 'Multiple legacy tuition ledger entries match this student and year; refusing an unsafe automatic merge.' };
                }
                ledgerEntry = ledgerMatches.length ? ledgerMatches[0] : null;
                var ledgerAmount = ledgerEntry && _isFiniteNumber(ledgerEntry.reconciledTuitionAmount)
                    ? ledgerEntry.reconciledTuitionAmount
                    : (ledgerEntry && _isFiniteNumber(ledgerEntry.amount) ? -ledgerEntry.amount : null);
                previousAmount = historyEntry && _isFiniteNumber(historyEntry.amount)
                    ? historyEntry.amount : (ledgerAmount !== null ? ledgerAmount : 0);
                if (historyEntry && ledgerAmount !== null &&
                    Math.abs(historyEntry.amount - ledgerAmount) > 0.000001) {
                    return { __abort: true, code: 'TUITION_HISTORY_MISMATCH',
                        reason: 'Tuition history and wealth ledger disagree; refusing to guess which balance is authoritative.' };
                }
                if (_isFiniteNumber(options.expectedPriorAmount) &&
                    Math.abs(previousAmount - options.expectedPriorAmount) > 0.000001) {
                    return { __abort: true, code: 'TUITION_HISTORY_MISMATCH',
                        reason: 'The institution payment and household tuition history disagree; refusing to apply a duplicate or incomplete correction.' };
                }
            }

            var delta = tuition - previousAmount;
            var newWealth = currentWealth - delta;
            if (sourceKey && ledgerEntry) {
                if (ledgerEntry.includedInOpeningBalance === true &&
                    _isFiniteNumber(economy.wealthLedgerOpeningBalance)) {
                    economy.wealthLedgerOpeningBalance -= delta;
                }
                if (ledgerEntry.type === 'tuition_adjustment' &&
                    _isFiniteNumber(ledgerEntry.reconciledTuitionAmount)) {
                    ledgerEntry.amount = (_isFiniteNumber(ledgerEntry.amount)
                        ? ledgerEntry.amount : 0) - delta;
                    ledgerEntry.reconciledTuitionAmount = tuition;
                } else {
                    ledgerEntry.amount = -tuition;
                }
                ledgerEntry.sourceKey = sourceKey;
                ledgerEntry.institutionId = institutionId || null;
                ledgerEntry.studentId = studentId || null;
            } else {
                var tuitionEvent = _recordWealthLedger(
                    economy, y, sourceKey && historyEntry ? -delta : -tuition,
                    sourceKey && historyEntry ? 'tuition_adjustment' : 'tuition_paid',
                    {
                        institutionId: institutionId || null,
                        studentId: studentId || null,
                        sourceKey: sourceKey
                    },
                    currentWealth
                );
                if (sourceKey && historyEntry && tuitionEvent) {
                    tuitionEvent.reconciledTuitionAmount = tuition;
                }
            }

            if (sourceKey && historyEntry) {
                historyEntry.amount = tuition;
                historyEntry.sourceKey = sourceKey;
                historyEntry.institutionId = institutionId || null;
                historyEntry.studentId = studentId || null;
                historyEntry.settled = true;
                historyEntry.timestamp = Date.now();
            } else {
                var historyRecord = {
                    year: y,
                    institutionId: institutionId || null,
                    studentId: studentId || null,
                    amount: tuition,
                    settled: true,
                    timestamp: Date.now()
                };
                if (sourceKey) historyRecord.sourceKey = sourceKey;
                economy.tuitionExpensesHistory.push(historyRecord);
            }
            var cap = C.THRESHOLDS.MAX_TUITION_HISTORY;
            if (economy.tuitionExpensesHistory.length > cap) {
                economy.tuitionExpensesHistory = economy.tuitionExpensesHistory.slice(-cap);
            }

            economy.tuitionExpenses = (_isFiniteNumber(economy.tuitionExpenses)
                ? economy.tuitionExpenses : 0) + delta;
            var transaction = null;
            var transactionMatches = 0;
            if (sourceKey) {
                for (var ti = economy.transactions.length - 1; ti >= 0; ti--) {
                    var candidate = economy.transactions[ti];
                    if (!candidate || candidate.type !== 'tuition_paid') continue;
                    if (candidate.sourceKey === sourceKey ||
                        (!candidate.sourceKey && candidate.year === y &&
                         (candidate.institutionId || null) === (institutionId || null) &&
                         (candidate.studentId || null) === (studentId || null))) {
                        transaction = candidate;
                        transactionMatches++;
                    }
                }
                if (transactionMatches > 1) {
                    return { __abort: true, code: 'AMBIGUOUS_LEGACY_TUITION',
                        reason: 'Multiple legacy tuition transactions match this student and year; refusing an unsafe automatic merge.' };
                }
            }
            if (transaction) {
                transaction.sourceKey = sourceKey;
                transaction.amount = -tuition;
                transaction.oldWealth = currentWealth;
                transaction.newWealth = newWealth;
                transaction.timestamp = Date.now();
            } else {
                _pushTransaction(economy, {
                    year: y,
                    type: 'tuition_paid',
                    amount: -tuition,
                    institutionId: institutionId || null,
                    studentId: studentId || null,
                    sourceKey: sourceKey,
                    oldWealth: currentWealth,
                    newWealth: newWealth,
                    timestamp: Date.now()
                });
            }

            return { wealth: newWealth, economy: economy };
        }, {
            institutionId: institutionId || null,
            studentId: studentId || null,
            amount: tuition,
            year: y,
            sourceKey: sourceKey
        }, options);
    }

    function getTuitionExpenses(householdId, year) {
        var y = (year === undefined || year === null)
            ? _getCurrentYearSafe()
            : year;
        if (!_isFiniteNumber(y)) return 0;

        var state = window.HouseholdState;
        if (!state || !state._internal
            || typeof state._internal.getHouseholdRecord !== 'function') {
            return 0;
        }
        var record = state._internal.getHouseholdRecord(householdId);
        if (!record || !record.economy
            || !Array.isArray(record.economy.tuitionExpensesHistory)) {
            return 0;
        }
        var total = 0;
        var hist = record.economy.tuitionExpensesHistory;
        for (var i = 0; i < hist.length; i++) {
            if (hist[i].year === y) total += hist[i].amount || 0;
        }
        return total;
    }

    function receiveSchoolProfit(householdId, amount, institutionId, year, options) {
        options = options || {};
        if (!_isFiniteNumber(amount)) {
            return _fail('INVALID_AMOUNT', 'amount must be finite');
        }

        var h = _queries.getHousehold(householdId);
        if (!h) return _fail('NOT_FOUND', 'Household not found');
        var y = (year === undefined || year === null) ? _getCurrentYearSafe() : year;
        if (!_isFiniteNumber(y) || Math.floor(y) !== y) return _fail('INVALID_YEAR', 'Invalid year');
        var sourceKey = typeof options.sourceKey === 'string' && options.sourceKey
            ? options.sourceKey : null;
        var state = window.HouseholdState;
        if (sourceKey && state && typeof state.getAllHouseholds === 'function' &&
            state._internal && typeof state._internal.getHouseholdRecord === 'function') {
            var all = state.getAllHouseholds();
            for (var hi = 0; hi < all.length; hi++) {
                if (!all[hi] || all[hi].id === householdId) continue;
                var otherRecord = state._internal.getHouseholdRecord(all[hi].id);
                var otherHistory = otherRecord && otherRecord.economy && otherRecord.economy.schoolProfitHistory;
                if (Array.isArray(otherHistory) && otherHistory.some(function(entry) {
                    return entry && entry.sourceKey === sourceKey;
                })) {
                    return _fail('SCHOOL_PROFIT_RECIPIENT_CHANGED',
                        'This annual school profit is already recorded against another household; coordinated recipient migration is required.');
                }
            }
        }

        return _applyMutation(householdId, function(record) {
            var currentWealth = _isFiniteNumber(record.wealth) ? record.wealth : 0;
            var newWealth = currentWealth + amount;
            var economy = _copyEconomy(record);
            if (!Array.isArray(economy.schoolProfitHistory)) economy.schoolProfitHistory = [];
            var matches = economy.schoolProfitHistory.filter(function(entry) {
                return entry && (sourceKey
                    ? entry.sourceKey === sourceKey ||
                        (!entry.sourceKey && entry.year === y && entry.institutionId === institutionId)
                    : entry.year === y && entry.institutionId === institutionId);
            });
            if (matches.length > 1) {
                return { __abort: true, code: 'AMBIGUOUS_SCHOOL_PROFIT',
                    reason: 'Multiple school profit records match this institution and year; refusing an unsafe merge.' };
            }
            var historyEntry = matches.length ? matches[0] : null;
            var previousAmount = historyEntry && _isFiniteNumber(historyEntry.amount)
                ? historyEntry.amount : 0;
            var delta = amount - previousAmount;
            newWealth = currentWealth + delta;

            var ledgerMatches = economy.wealthLedger.filter(function(entry) {
                return entry && (sourceKey ? entry.sourceKey === sourceKey :
                    entry.type === 'school_profit' && entry.year === y && entry.institutionId === institutionId);
            });
            if (ledgerMatches.length > 1) {
                return { __abort: true, code: 'AMBIGUOUS_SCHOOL_PROFIT_LEDGER',
                    reason: 'Multiple school profit ledger entries match this operation; refusing an unsafe merge.' };
            }
            var ledgerEntry = ledgerMatches.length ? ledgerMatches[0] : null;
            if (ledgerEntry) {
                if (ledgerEntry.includedInOpeningBalance === true &&
                    _isFiniteNumber(economy.wealthLedgerOpeningBalance)) {
                    economy.wealthLedgerOpeningBalance += delta;
                }
                ledgerEntry.amount = delta;
                ledgerEntry.reconciledAmount = amount;
                ledgerEntry.sourceKey = sourceKey || ledgerEntry.sourceKey;
            } else {
                var event = _recordWealthLedger(economy, y, historyEntry ? delta : amount,
                    historyEntry ? 'school_profit_adjustment' : 'school_profit',
                    { institutionId: institutionId || null, sourceKey: sourceKey }, currentWealth);
                if (event && historyEntry) event.reconciledAmount = amount;
            }

            if (historyEntry) {
                historyEntry.amount = amount;
                historyEntry.sourceKey = sourceKey || historyEntry.sourceKey;
                historyEntry.timestamp = Date.now();
            } else {
                economy.schoolProfitHistory.push({
                    year: y, institutionId: institutionId || null,
                    amount: amount, sourceKey: sourceKey, timestamp: Date.now()
                });
            }
            var cap = C.THRESHOLDS.MAX_SCHOOL_PROFIT_HISTORY;
            if (economy.schoolProfitHistory.length > cap) {
                economy.schoolProfitHistory = economy.schoolProfitHistory.slice(-cap);
            }
            economy.schoolProfits = (_isFiniteNumber(economy.schoolProfits)
                ? economy.schoolProfits : 0) + delta;

            var transaction = null;
            var txMatches = economy.transactions.filter(function(entry) {
                return entry && entry.type === 'school_profit' &&
                    (sourceKey ? entry.sourceKey === sourceKey :
                        entry.year === y && entry.institutionId === institutionId);
            });
            if (txMatches.length > 1) {
                return { __abort: true, code: 'AMBIGUOUS_SCHOOL_PROFIT_TRANSACTION',
                    reason: 'Multiple school profit transactions match this operation; refusing an unsafe merge.' };
            }
            transaction = txMatches.length ? txMatches[0] : null;
            if (transaction) {
                transaction.amount = amount;
                transaction.sourceKey = sourceKey || transaction.sourceKey;
                transaction.oldWealth = currentWealth;
                transaction.newWealth = newWealth;
                transaction.timestamp = Date.now();
            } else {
                _pushTransaction(economy, {
                    year: y, type: 'school_profit', amount: amount,
                    institutionId: institutionId || null, sourceKey: sourceKey,
                    oldWealth: currentWealth, newWealth: newWealth,
                    timestamp: Date.now()
                });
            }
            return { wealth: newWealth, economy: economy };
        }, { institutionId: institutionId || null, amount: amount, year: y, sourceKey: sourceKey }, options);
    }

    function getSchoolProfits(householdId, year) {
        var y = (year === undefined || year === null)
            ? _getCurrentYearSafe()
            : year;
        if (!_isFiniteNumber(y)) return 0;

        var state = window.HouseholdState;
        if (!state || !state._internal
            || typeof state._internal.getHouseholdRecord !== 'function') {
            return 0;
        }
        var record = state._internal.getHouseholdRecord(householdId);
        if (!record || !record.economy
            || !Array.isArray(record.economy.schoolProfitHistory)) {
            return 0;
        }
        var total = 0;
        var hist = record.economy.schoolProfitHistory;
        for (var i = 0; i < hist.length; i++) {
            if (hist[i].year === y) total += hist[i].amount || 0;
        }
        return total;
    }

    // =========================================================================
    // 7. TRADE
    // =========================================================================
    //
    // Trade touches two households. Each side is its own logical operation
    // (its own commit + persist). If the target side fails after the
    // source succeeds, we attempt a rollback of the source through the
    // same mutation primitive.
    //
    // Both sides are validated BEFORE either is applied, so we never
    // start a trade that cannot finish.

    function executeTrade(sourceId, targetId, trade, options) {
        if (!trade || typeof trade !== 'object' || Array.isArray(trade)) {
            return _fail('INVALID_TRADE', 'Trade data must be an object');
        }
        if (typeof sourceId !== 'string' || !sourceId
            || typeof targetId !== 'string' || !targetId) {
            return _fail('INVALID_TRADE_PARTIES', 'Source and target household ids are required');
        }
        if (sourceId === targetId) {
            return _fail('SELF_TRADE', 'A household cannot trade with itself');
        }
        var source = _queries.getHousehold(sourceId);
        var target = _queries.getHousehold(targetId);
        if (!source) return _fail('SOURCE_NOT_FOUND', 'Source household not found');
        if (!target) return _fail('TARGET_NOT_FOUND', 'Target household not found');

        var year = _effectiveYear(options);
        if (year === null) return _fail('INVALID_YEAR', 'Invalid year');
        // Both household sides share one stable operation identifier. Their
        // dated ledger deltas are exact opposites, so replay preserves the
        // transfer without independently clamping either party's holdings.
        var tradeId = 'trade-' + year + '-' + Date.now();

        var sourceGives = trade.sourceGives === undefined ? {} : trade.sourceGives;
        var targetGives = trade.targetGives === undefined ? {} : trade.targetGives;
        var tradeKeys = ['wealth', 'food', 'livestock', 'goods'];
        function validateSide(side, label) {
            if (!side || typeof side !== 'object' || Array.isArray(side)) {
                return _fail('INVALID_TRADE', label + ' must be an object');
            }
            var keys = Object.keys(side);
            for (var i = 0; i < keys.length; i++) {
                if (tradeKeys.indexOf(keys[i]) === -1) {
                    return _fail('INVALID_TRADE', label + ' contains unsupported field "' + keys[i] + '"');
                }
            }
            for (var j = 0; j < tradeKeys.length; j++) {
                var value = side[tradeKeys[j]];
                if (value !== undefined
                    && (!_isFiniteNumber(value) || value < 0)) {
                    return _fail('INVALID_TRADE_AMOUNT',
                        label + '.' + tradeKeys[j] + ' must be a finite non-negative number');
                }
            }
            return null;
        }
        var sourceValidation = validateSide(sourceGives, 'sourceGives');
        if (sourceValidation) return sourceValidation;
        var targetValidation = validateSide(targetGives, 'targetGives');
        if (targetValidation) return targetValidation;

        var sourceResources = getHouseholdResources(sourceId);
        var targetResources = getHouseholdResources(targetId);
        var sourceWealth = _isFiniteNumber(source.wealth) ? source.wealth : 0;
        var targetWealth = _isFiniteNumber(target.wealth) ? target.wealth : 0;

        // Validate both sides can afford what they're giving.
        if ((sourceGives.wealth || 0) > sourceWealth) {
            return _fail('INSUFFICIENT_WEALTH', 'Source cannot afford wealth portion');
        }
        if ((sourceGives.food || 0) > sourceResources.food) {
            return _fail('INSUFFICIENT_FOOD', 'Source lacks food');
        }
        if ((sourceGives.livestock || 0) > sourceResources.livestock) {
            return _fail('INSUFFICIENT_LIVESTOCK', 'Source lacks livestock');
        }
        if ((sourceGives.goods || 0) > sourceResources.goods) {
            return _fail('INSUFFICIENT_GOODS', 'Source lacks goods');
        }
        if ((targetGives.wealth || 0) > targetWealth) {
            return _fail('INSUFFICIENT_WEALTH', 'Target cannot afford wealth portion');
        }
        if ((targetGives.food || 0) > targetResources.food) {
            return _fail('INSUFFICIENT_FOOD', 'Target lacks food');
        }
        if ((targetGives.livestock || 0) > targetResources.livestock) {
            return _fail('INSUFFICIENT_LIVESTOCK', 'Target lacks livestock');
        }
        if ((targetGives.goods || 0) > targetResources.goods) {
            return _fail('INSUFFICIENT_GOODS', 'Target lacks goods');
        }

        // Snapshot the source for rollback.
        var sourceSnapshot = {
            wealth: sourceWealth,
            resources: {
                food: sourceResources.food,
                livestock: sourceResources.livestock,
                goods: sourceResources.goods
            }
        };
        var targetSnapshot = {
            wealth: targetWealth,
            resources: {
                food: targetResources.food,
                livestock: targetResources.livestock,
                goods: targetResources.goods
            }
        };
        var projectedSource = {
            wealth: sourceWealth - (sourceGives.wealth || 0) + (targetGives.wealth || 0),
            food: sourceResources.food - (sourceGives.food || 0) + (targetGives.food || 0),
            livestock: sourceResources.livestock - (sourceGives.livestock || 0) + (targetGives.livestock || 0),
            goods: sourceResources.goods - (sourceGives.goods || 0) + (targetGives.goods || 0)
        };
        var projectedTarget = {
            wealth: targetWealth - (targetGives.wealth || 0) + (sourceGives.wealth || 0),
            food: targetResources.food - (targetGives.food || 0) + (sourceGives.food || 0),
            livestock: targetResources.livestock - (targetGives.livestock || 0) + (sourceGives.livestock || 0),
            goods: targetResources.goods - (targetGives.goods || 0) + (sourceGives.goods || 0)
        };
        var projectedValues = [
            projectedSource.wealth, projectedSource.food, projectedSource.livestock, projectedSource.goods,
            projectedTarget.wealth, projectedTarget.food, projectedTarget.livestock, projectedTarget.goods
        ];
        if (projectedValues.some(function(value) {
            return !_isFiniteNumber(value) || value < 0;
        })) {
            return _fail('INVALID_TRADE_TOTAL',
                'Trade results must remain finite and non-negative');
        }

        // Apply source side.
        var sourceResult = _applyTradeSide(
            sourceId,
            sourceWealth - (sourceGives.wealth || 0) + (targetGives.wealth || 0),
            {
                food: sourceResources.food - (sourceGives.food || 0) + (targetGives.food || 0),
                livestock: sourceResources.livestock - (sourceGives.livestock || 0) + (targetGives.livestock || 0),
                goods: sourceResources.goods - (sourceGives.goods || 0) + (targetGives.goods || 0)
            },
            {
                year: year,
                partnerId: targetId,
                type: 'export',
                tradeId: tradeId,
                gave: JSON.parse(JSON.stringify(sourceGives)),
                received: JSON.parse(JSON.stringify(targetGives))
            }
        );
        if (!sourceResult.success) {
            var sourceRollback;
            try {
                sourceRollback = _applyTradeSide(sourceId,
                    sourceSnapshot.wealth, sourceSnapshot.resources, {
                        year: year, partnerId: targetId, type: 'rollback',
                        gave: {}, received: {}, reason: 'Source trade compensation'
                    });
            } catch (sourceRollbackError) {
                sourceRollback = {
                    success: false,
                    reason: sourceRollbackError.message || String(sourceRollbackError)
                };
            }
            var sourceCompensated = !!sourceRollback && sourceRollback.success === true;
            return _fail(
                'SOURCE_UPDATE_FAILED',
                sourceResult.reason || 'Failed to update source',
                {
                    compensated: sourceCompensated,
                    partial: !sourceCompensated,
                    rollbackFailures: sourceCompensated ? [] : [{
                        householdId: sourceId,
                        reason: (sourceRollback && sourceRollback.reason) || 'Source compensation failed'
                    }]
                }
            );
        }

        // Apply target side.
        var targetResult = _applyTradeSide(
            targetId,
            targetWealth - (targetGives.wealth || 0) + (sourceGives.wealth || 0),
            {
                food: targetResources.food - (targetGives.food || 0) + (sourceGives.food || 0),
                livestock: targetResources.livestock - (targetGives.livestock || 0) + (sourceGives.livestock || 0),
                goods: targetResources.goods - (targetGives.goods || 0) + (sourceGives.goods || 0)
            },
            {
                year: year,
                partnerId: sourceId,
                type: 'import',
                tradeId: tradeId,
                gave: JSON.parse(JSON.stringify(targetGives)),
                received: JSON.parse(JSON.stringify(sourceGives))
            }
        );
        if (!targetResult.success) {
            // Either side may have changed in memory before a persistence
            // failure was reported. Compensate both sides, and report any
            // compensation failure instead of pretending the trade vanished.
            var rollbackResults = [];
            try {
                rollbackResults.push({
                    householdId: sourceId,
                    result: _applyTradeSide(sourceId, sourceSnapshot.wealth,
                        sourceSnapshot.resources, {
                            year: year, partnerId: targetId, type: 'rollback',
                            gave: {}, received: {}, reason: 'Trade compensation'
                        })
                });
            } catch (sourceRollbackError) {
                rollbackResults.push({
                    householdId: sourceId,
                    result: { success: false, reason: sourceRollbackError.message || String(sourceRollbackError) }
                });
            }
            try {
                rollbackResults.push({
                    householdId: targetId,
                    result: _applyTradeSide(targetId, targetSnapshot.wealth,
                        targetSnapshot.resources, {
                            year: year, partnerId: sourceId, type: 'rollback',
                            gave: {}, received: {}, reason: 'Trade compensation'
                        })
                });
            } catch (targetRollbackError) {
                rollbackResults.push({
                    householdId: targetId,
                    result: { success: false, reason: targetRollbackError.message || String(targetRollbackError) }
                });
            }
            var rollbackFailures = rollbackResults.filter(function(item) {
                return !item.result || item.result.success !== true;
            });
            return _fail(
                'TARGET_UPDATE_FAILED',
                targetResult.reason || 'Failed to update target',
                {
                    compensated: rollbackFailures.length === 0,
                    partial: rollbackFailures.length > 0,
                    rollbackFailures: rollbackFailures
                }
            );
        }

        return _ok({
            sourceId: sourceId,
            targetId: targetId,
            year: year
        });
    }

    /**
     * Applies one side of a trade. Builds a patch that sets wealth +
     * resources and appends a trade history entry, then applies via
     * _applyMutation (one commit, one persist per side).
     */
    function _applyTradeSide(householdId, newWealth, newResources, tradeEntry) {
        return _applyMutation(householdId, function(record) {
            var economy = _copyEconomy(record);
            var currentWealth = _isFiniteNumber(record.wealth) ? record.wealth : 0;
            _recordWealthLedger(
                economy, tradeEntry.year, newWealth - currentWealth,
                'trade', { partnerId: tradeEntry.partnerId, tradeType: tradeEntry.type,
                    tradeId: tradeEntry.tradeId, counterpartyRole: tradeEntry.type },
                currentWealth
            );
            if (!Array.isArray(economy.trades)) economy.trades = [];
            economy.trades.push(tradeEntry);
            var cap = C.THRESHOLDS.MAX_TRANSACTION_HISTORY;
            if (economy.trades.length > cap) {
                economy.trades = economy.trades.slice(-cap);
            }

            // Overwrite resources wholesale — the caller computed the
            // full new resource state. This matches the previous
            // behaviour and is safe because the caller validated bounds.
            var resourcesCopy = {
                food: _isFiniteNumber(newResources.food) ? newResources.food : 0,
                livestock: _isFiniteNumber(newResources.livestock) ? newResources.livestock : 0,
                goods: _isFiniteNumber(newResources.goods) ? newResources.goods : 0
            };
            ['food', 'livestock', 'goods'].forEach(function (resource) {
                var before = record.resources && _isFiniteNumber(record.resources[resource])
                    ? record.resources[resource] : 0;
                _recordDatedBalanceLedger(
                    economy, resource, tradeEntry.year,
                    resourcesCopy[resource] - before, 'trade',
                    { partnerId: tradeEntry.partnerId, tradeId: tradeEntry.tradeId,
                        counterpartyRole: tradeEntry.type }, before
                );
            });

            return {
                wealth: newWealth,
                resources: resourcesCopy,
                economy: economy
            };
        }, {
            partnerId: tradeEntry.partnerId,
            type: tradeEntry.type
        });
    }

    function getTradePartners(householdId) {
        var state = window.HouseholdState;
        if (!state || !state._internal
            || typeof state._internal.getHouseholdRecord !== 'function') {
            return [];
        }
        var record = state._internal.getHouseholdRecord(householdId);
        if (!record || !record.economy
            || !Array.isArray(record.economy.trades)) {
            return [];
        }
        var seen = {};
        var result = [];
        for (var i = 0; i < record.economy.trades.length; i++) {
            var pid = record.economy.trades[i].partnerId;
            if (pid && !seen[pid]) {
                seen[pid] = true;
                var partner = _queries.getHousehold(pid);
                if (partner) result.push(partner);
            }
        }
        return result;
    }

    // =========================================================================
    // 8. ECONOMIC EVENTS
    // =========================================================================
    //
    // The catalog lives in household-constants.js. The delta calculation
    // lives in HouseholdConstants.getEconomicEventDelta(eventId, randomFn).
    // This module only:
    //   - validates the event id
    //   - picks a random event weighted by chance (applyRandomEconomicEvent)
    //   - dispatches to updateHouseholdWealth + recordEvent for the actual
    //     mutation
    //
    // All randomness routes through window.random (or options.random).

    function _resolveRandom(options) {
        if (options && typeof options.random === 'function') {
            return options.random;
        }
        return _random;
    }

    /**
     * Fires a specific economic event.
     *
     * Single logical operation: the wealth change and the event-log entry
     * are applied in ONE patch (so a mid-operation failure cannot leave
     * wealth changed but the event unrecorded), then committed and
     * persisted once.
     *
     * @param {string} householdId
     * @param {string} eventTypeId
     * @param {Object} [options] - { year, random }
     * @returns {{success, data?, code?, reason?}}
     */
    function triggerEconomicEvent(householdId, eventTypeId, options) {
        var event = C.ECONOMIC_EVENTS[eventTypeId];
        if (!event) {
            return _fail('INVALID_EVENT', 'Unknown economic event "' +
                String(eventTypeId) + '"');
        }

        var h = _queries.getHousehold(householdId);
        if (!h) return _fail('NOT_FOUND', 'Household not found');

        var year = _effectiveYear(options);
        if (year === null) return _fail('INVALID_YEAR', 'Invalid year');

        var randomFn = _resolveRandom(options);
        var delta;
        try {
            delta = C.getEconomicEventDelta(eventTypeId, randomFn);
        } catch (e) {
            return _fail(
                'INVALID_DELTA',
                (e && e.message) ? e.message : 'Failed to compute event delta'
            );
        }

        if (delta === 0) {
            return _ok({
                householdId: householdId,
                event: event,
                delta: 0,
                newWealth: _isFiniteNumber(h.wealth) ? h.wealth : 0,
                noChange: true
            });
        }

        var oldWealth = _isFiniteNumber(h.wealth) ? h.wealth : 0;

        return _applyMutation(householdId, function(record) {
            var currentWealth = _isFiniteNumber(record.wealth) ? record.wealth : 0;
            var newWealth = currentWealth + delta;

            var economy = _copyEconomy(record);
            _recordWealthLedger(economy, year, delta, 'economic_event', {
                eventId: event.id, eventName: event.name
            }, currentWealth);
            _pushTransaction(economy, {
                year: year,
                type: 'economic_event',
                eventId: event.id,
                eventName: event.name,
                amount: delta,
                oldWealth: currentWealth,
                newWealth: newWealth,
                timestamp: Date.now()
            });

            // Also append to eventLog so it shows in the UI history.
            var eventLog = Array.isArray(record.eventLog)
                ? record.eventLog.slice()
                : [];
            eventLog.push({
                year: year,
                type: 'economic_event',
                message: event.name,
                details: event.description,
                amount: delta,
                timestamp: Date.now()
            });
            var cap = C.THRESHOLDS.MAX_EVENT_LOG;
            if (eventLog.length > cap) eventLog = eventLog.slice(-cap);

            return {
                wealth: newWealth,
                economy: economy,
                eventLog: eventLog
            };
        }, {
            event: event,
            delta: delta,
            newWealth: oldWealth + delta,
            year: year
        });
    }

    /**
     * Rolls a weighted random event and triggers it if one fires.
     *
     * The chance weights come from the catalog. Only events whose chance
     * is > 0 participate. The roll is a single draw against the sum of
     * weights; if the draw exceeds the sum, no event fires (the "nothing
     * happens" probability is 1 - sum(chances)).
     *
     * @param {string} householdId
     * @param {Object} [options] - { year, random }
     */
    function applyRandomEconomicEvent(householdId, options) {
        options = options || {};

        var h = _queries.getHousehold(householdId);
        if (!h) return _fail('NOT_FOUND', 'Household not found');

        var year = _effectiveYear(options);
        if (year === null) return _fail('INVALID_YEAR', 'Invalid year');

        var randomFn = _resolveRandom(options);

        // Build weighted list from catalog.
        var weights = [];
        var totalChance = 0;
        for (var i = 0; i < C.ECONOMIC_EVENT_IDS.length; i++) {
            var id = C.ECONOMIC_EVENT_IDS[i];
            var event = C.ECONOMIC_EVENTS[id];
            var chance = _isFiniteNumber(event.chance) ? event.chance : 0;
            if (chance > 0) {
                weights.push({ id: id, chance: chance });
                totalChance += chance;
            }
        }

        if (totalChance <= 0) {
            return _ok({ householdId: householdId, triggered: false });
        }

        var roll = randomFn();
        if (roll >= totalChance) {
            return _ok({
                householdId: householdId,
                triggered: false,
                roll: roll,
                totalChance: totalChance
            });
        }

        var cumulative = 0;
        for (var j = 0; j < weights.length; j++) {
            cumulative += weights[j].chance;
            if (roll < cumulative) {
                var triggerResult = triggerEconomicEvent(householdId, weights[j].id, {
                    year: year,
                    random: randomFn
                });
                if (!triggerResult.success) return triggerResult;
                return _ok(Object.assign({ triggered: true }, triggerResult.data));
            }
        }

        // Floating-point safety net; should not be reachable.
        return _ok({ householdId: householdId, triggered: false });
    }

    // =========================================================================
    // 9. ANNUAL PROCESSING
    // =========================================================================

    /**
     * Processes one year of economy for a household.
     *
     * Single patch:
     *   - wealth += net change
     *   - append annual_economy transaction
     *   - append event-log entries for enterprise profit/loss, rent
     *     income, rent expense (year-tagged)
     *   - flip status to 'bankrupt' if the new wealth crosses the
     *     threshold
     *
     * One commit, one persist.
     *
     * @param {string} householdId
     * @param {Object} [options] - { year }
     */
    function _processRecurringPaymentsThroughYear(year) {
        var payments = window.RecurringPayments;
        if (!payments || typeof payments.processDuePayments !== 'function') {
            return { success: true, skipped: true };
        }
        var cutoff = String(year).padStart(4, '0') + '-12-31';
        return payments.processDuePayments(cutoff);
    }

    function processAnnualEconomy(householdId, options) {
        var h = _queries.getHousehold(householdId);
        if (!h) return _fail('NOT_FOUND', 'Household not found');

        var year = _effectiveYear(options);
        if (year === null) return _fail('INVALID_YEAR', 'Invalid year');

        // The simulation clock is year-based. Process all scheduled transfers
        // through this year's explicit year-end checkpoint before the annual
        // household budget is calculated. Occurrence keys make repeated calls safe.
        var transferProcessing = _processRecurringPaymentsThroughYear(year);
        if (!transferProcessing || transferProcessing.success !== true) {
            return _fail('TRANSFER_PROCESSING_FAILED', transferProcessing && transferProcessing.reason || 'Recurring transfers could not be processed.');
        }

        // A year may be reconciled again after its source records change.
        // Recurring-payment occurrence keys protect actual transfers; the
        // annual budget itself is replaced below rather than duplicated.

        var oldWealth = _isFiniteNumber(h.wealth) ? h.wealth : 0;
        var income = calculateAnnualIncome(householdId, { year: year });
        var expenses = calculateAnnualExpenses(householdId, { year: year });
        var netChange = income - expenses;
        var newWealth = oldWealth + netChange;
        var nowBankrupt = R.evaluateBankruptcy(newWealth);

        var rentIncome = calculateRentIncome(householdId, year);
        var rentExpense = calculateRentExpenses(householdId, year);

        var enterpriseSummaries = [];
        try {
            enterpriseSummaries = _queries.getHouseholdEnterpriseSummaries(householdId);
        } catch (e) {
            enterpriseSummaries = [];
        }

        return _applyMutation(householdId, function(record) {
            var currentWealth = _isFiniteNumber(record.wealth) ? record.wealth : 0;
            var computedWealth = currentWealth + netChange;

            var economy = _copyEconomy(record);
            // Keep the legacy marker for catch-up compatibility, but never
            // use it to block a corrected annual result.
            if (!Array.isArray(economy.processedYears)) economy.processedYears = [];
            if (economy.processedYears.indexOf(year) === -1) economy.processedYears.push(year);
            economy.processedYears.sort(function(a,b){return a-b;});
            if (!_isFiniteNumber(economy.processedThrough) || economy.processedThrough < year) {
                economy.processedThrough = year;
            }
            _replaceAnnualWealthEvent(economy, year, netChange, {
                income: income, expenses: expenses, derived: true
            }, currentWealth);
            economy.transactions = economy.transactions.filter(function (entry) {
                return !entry || entry.type !== 'annual_economy' || entry.year !== year;
            });
            var annualSnapshot = _calculateWealthAtYear(economy, year);
            computedWealth = annualSnapshot.known ? annualSnapshot.wealth : currentWealth + netChange;
            nowBankrupt = R.evaluateBankruptcy(computedWealth);
            _pushTransaction(economy, {
                year: year,
                type: 'annual_economy',
                amount: netChange,
                income: income,
                expenses: expenses,
                oldWealth: currentWealth,
                newWealth: computedWealth,
                timestamp: Date.now()
            });

            // Append event-log entries.
            var eventLog = Array.isArray(record.eventLog)
                ? record.eventLog.filter(function (entry) {
                    return !entry || entry.year !== year ||
                        ['enterprise_profit', 'enterprise_loss', 'rent_income', 'rent_expense']
                            .indexOf(entry.type) === -1;
                })
                : [];

            for (var i = 0; i < enterpriseSummaries.length; i++) {
                var s = enterpriseSummaries[i];
                if (!_isFiniteNumber(s.annualProfit) || s.annualProfit === 0) {
                    continue;
                }
                eventLog.push({
                    year: year,
                    type: s.annualProfit > 0
                        ? 'enterprise_profit'
                        : 'enterprise_loss',
                    amount: Math.abs(s.annualProfit),
                    details: s.name,
                    timestamp: Date.now()
                });
            }

            if (rentIncome > 0) {
                eventLog.push({
                    year: year,
                    type: 'rent_income',
                    amount: rentIncome,
                    message: 'Rent income from properties owned',
                    timestamp: Date.now()
                });
            }
            if (rentExpense > 0) {
                eventLog.push({
                    year: year,
                    type: 'rent_expense',
                    amount: rentExpense,
                    message: 'Rent expenses for properties rented',
                    timestamp: Date.now()
                });
            }

            var eventCap = C.THRESHOLDS.MAX_EVENT_LOG;
            if (eventLog.length > eventCap) {
                eventLog = eventLog.slice(-eventCap);
            }

            // Status transition.
            var patch = {
                wealth: computedWealth,
                economy: economy,
                eventLog: eventLog
            };

            if (nowBankrupt && record.status !== 'bankrupt') {
                patch.status = 'bankrupt';
            } else if (!nowBankrupt && record.status === 'bankrupt' && computedWealth > 10) {
                patch.status = 'active';
            }

            return patch;
        }, {
            householdName: h.name || 'Unnamed',
            year: year,
            oldWealth: oldWealth,
            newWealth: newWealth,
            income: income,
            expenses: expenses,
            netChange: netChange,
            rentIncome: rentIncome,
            rentExpenses: rentExpense,
            bankrupt: nowBankrupt
        }, options);
    }

    // A single catch-up never runs more years than this per household.
    var MAX_CATCH_UP_YEARS = 100;

    /**
     * Runs the yearly economy for every year that has passed since each
     * household was last processed, then saves once.
     *
     * A household with no marker yet is only marked, never charged for the
     * past. Moving the year backwards changes nothing.
     */
    function catchUpHouseholdEconomies() {
        var year = _effectiveYear();
        if (year === null) return _fail('INVALID_YEAR', 'Invalid year');

        var list = _queries.getAllHouseholds({ includeDeprecated: false }) || [];
        var updated = 0;
        var years = 0;
        var errors = [];
        var dirty = false;

        for (var i = 0; i < list.length; i++) {
            var record = window.HouseholdState._internal.getHouseholdRecord(list[i].id);
            if (!record) continue;
            var mark = record.economy ? record.economy.processedThrough : null;

            if (!_isFiniteNumber(mark)) {
                var economy = _copyEconomy(record);
                economy.processedThrough = year;
                _commands.applyEconomyPatch(record.id, { economy: economy });
                dirty = true;
                continue;
            }

            var first = Math.max(mark + 1, year - MAX_CATCH_UP_YEARS + 1);
            var ran = 0;
            for (var y = first; y <= year; y++) {
                var result = processAnnualEconomy(record.id,
                    { year: y, skipPersist: true });
                if (!result.success) {
                    errors.push({ householdId: record.id, reason: result.reason });
                    break;
                }
                ran++;
            }
            if (ran > 0) {
                updated++;
                years = Math.max(years, ran);
                dirty = true;
            }
        }

        // If no household needed annual catch-up, still process due transfers
        // through the current year's checkpoint. This also handles newly added
        // schedules after all household budgets for the year were processed.
        if (years === 0) {
            var dueTransfers = _processRecurringPaymentsThroughYear(year);
            if (!dueTransfers || dueTransfers.success !== true) {
                return _fail('TRANSFER_PROCESSING_FAILED', dueTransfers && dueTransfers.reason || 'Recurring transfers could not be processed.');
            }
        }

        if (dirty) {
            var saved = _commands.persist();
            if (!saved || saved.success === false) {
                return _fail('PERSIST_FAILED',
                    (saved && saved.reason) || 'Failed to persist');
            }
        }
        return _ok({ updated: updated, years: years, errors: errors });
    }

    /**
     * Consumes annual food based on member count. Falls back to livestock,
     * then emergency wealth purchase. One commit, one persist.
     */
    function consumeAnnualFood(householdId, options) {
        var state = window.HouseholdState;
        if (!state || !state._internal
            || typeof state._internal.getHouseholdRecord !== 'function') {
            return _fail('STATE_UNAVAILABLE', 'HouseholdState is not available');
        }
        var record = state._internal.getHouseholdRecord(householdId);
        if (!record) return _fail('NOT_FOUND', 'Household not found');

        var year = _effectiveYear(options);
        if (year === null) return _fail('INVALID_YEAR', 'Invalid year');

        var memberCount = Array.isArray(record.members) ? record.members.length : 0;
        var foodNeeded = memberCount * 2;

        var resources = getHouseholdResources(householdId);
        var availableFood = resources.food;
        var availableLivestock = resources.livestock;

        var foodUsed = 0;
        var livestockUsed = 0;
        var emergencyCost = 0;
        var deficit = 0;

        if (availableFood >= foodNeeded) {
            foodUsed = foodNeeded;
        } else {
            foodUsed = availableFood;
            deficit = foodNeeded - availableFood;

            if (availableLivestock > 0) {
                var livestockNeeded = Math.ceil(deficit / 3);
                livestockUsed = Math.min(availableLivestock, livestockNeeded);
                deficit -= livestockUsed * 3;
            }
            if (deficit > 0) {
                emergencyCost = deficit * 0.5;
            }
        }

        var computedNewFood = Math.max(0, availableFood - foodUsed);
        var computedNewLivestock = Math.max(0, availableLivestock - livestockUsed);

        return _applyMutation(householdId, function(r) {
            var currentWealth = _isFiniteNumber(r.wealth) ? r.wealth : 0;
            var newWealth = currentWealth - emergencyCost;

            var currentResources = (r.resources && typeof r.resources === 'object')
                ? Object.assign({}, r.resources)
                : { food: 0, livestock: 0, goods: 0 };
            currentResources.food = computedNewFood;
            currentResources.livestock = computedNewLivestock;

            var economy = _copyEconomy(r);
            _recordDatedBalanceLedger(
                economy, 'food', year, computedNewFood - availableFood,
                'food_consumption', null, availableFood
            );
            _recordDatedBalanceLedger(
                economy, 'livestock', year, computedNewLivestock - availableLivestock,
                'food_consumption', null, availableLivestock
            );
            _recordWealthLedger(economy, year, -emergencyCost, 'food_consumption', {
                foodUsed: foodUsed, livestockUsed: livestockUsed
            }, currentWealth);
            _pushTransaction(economy, {
                year: year,
                type: 'food_consumption',
                foodUsed: foodUsed,
                livestockUsed: livestockUsed,
                emergencyCost: emergencyCost,
                oldWealth: currentWealth,
                newWealth: newWealth,
                timestamp: Date.now()
            });

            return {
                wealth: newWealth,
                resources: currentResources,
                economy: economy
            };
        }, {
            foodUsed: foodUsed,
            livestockUsed: livestockUsed,
            emergencyCost: emergencyCost,
            insufficient: deficit > 0,
            newFood: computedNewFood,
            newLivestock: computedNewLivestock
        });
    }

    // =========================================================================
    // 10. BANKRUPTCY
    // =========================================================================

    function handleBankruptcy(householdId, options) {
        if (!isBankrupt(householdId)) {
            return _fail('NOT_BANKRUPT', 'Household is not bankrupt');
        }

        var year = _effectiveYear(options);
        if (year === null) return _fail('INVALID_YEAR', 'Invalid year');

        var h = _queries.getHousehold(householdId);
        var oldWealth = h && _isFiniteNumber(h.wealth) ? h.wealth : 0;
        var oldDebt = h && _isFiniteNumber(h.debt) ? h.debt : 0;

        return _applyMutation(householdId, function(record) {
            var economy = _copyEconomy(record);
            _recordWealthLedger(economy, year, -oldWealth, 'bankruptcy', {
                oldDebt: oldDebt
            }, oldWealth);
            _recordDatedBalanceLedger(
                economy, 'debt', year, -oldDebt, 'bankruptcy', null, oldDebt
            );
            var eventLog = Array.isArray(record.eventLog)
                ? record.eventLog.slice()
                : [];
            eventLog.push({
                year: year,
                type: 'status_changed',
                from: record.status || 'active',
                to: 'bankrupt',
                reason: 'Bankruptcy processed - debt forgiven',
                timestamp: Date.now()
            });
            var cap = C.THRESHOLDS.MAX_EVENT_LOG;
            if (eventLog.length > cap) eventLog = eventLog.slice(-cap);

            return {
                wealth: 0,
                debt: 0,
                status: 'bankrupt',
                economy: economy,
                eventLog: eventLog
            };
        }, {
            year: year,
            oldWealth: oldWealth,
            oldDebt: oldDebt,
            newWealth: 0,
            newDebt: 0
        });
    }

    // =========================================================================
    // 11. CONSTANT / RULE RE-EXPORTS (compatibility surface)
    // =========================================================================
    //
    // The prior module exposed ECONOMIC_TIERS, INCOME_SOURCES,
    // EXPENSE_CATEGORIES, ECONOMIC_EVENTS, BANKRUPTCY_THRESHOLD directly
    // on window.HouseholdEconomy. Those re-exports are preserved so
    // existing callers don't break — but they point at the SAME frozen
    // objects as HouseholdConstants, so there is no divergence risk.

    // =========================================================================
    // 12. EXPORTS
    // =========================================================================

    window.HouseholdEconomy = {
        // ===== Constant re-exports (compatibility surface) =====
        ECONOMIC_TIERS: C.ECONOMIC_TIERS,
        INCOME_SOURCES: C.INCOME_SOURCES,
        EXPENSE_CATEGORIES: C.EXPENSE_CATEGORIES,
        ECONOMIC_EVENTS: C.ECONOMIC_EVENTS,
        BANKRUPTCY_THRESHOLD: C.THRESHOLDS.BANKRUPTCY,

        // ===== Pure calculations =====
        getEconomicTier: getEconomicTier,
        getHouseholdWealth: getHouseholdWealth,
        establishHouseholdFinancialBaseline: establishHouseholdFinancialBaseline,
        recordExternalWealthChange: recordExternalWealthChange,
        getHouseholdWealthAtYear: getHouseholdWealthAtYear,
        getHouseholdDebtAtYear: getHouseholdDebtAtYear,
        getHouseholdResourceAtYear: getHouseholdResourceAtYear,
        getHouseholdDisposableCash: getHouseholdDisposableCash,
        getHouseholdNetWorth: getHouseholdNetWorth,
        getHouseholdFinancialSummary: getHouseholdFinancialSummary,
        getHouseholdEconomicTier: getHouseholdEconomicTier,
        getFinancialTransfers: getFinancialTransfers,
        getHouseholdDebt: getHouseholdDebt,
        getHouseholdResources: getHouseholdResources,
        calculateRentIncome: calculateRentIncome,
        calculateRentExpenses: calculateRentExpenses,
        calculateEnterpriseNet: calculateEnterpriseNet,
        calculateAnnualIncome: calculateAnnualIncome,
        calculateMemberEmploymentIncome: calculateMemberEmploymentIncome,
        calculateAnnualIncomeBreakdown: calculateAnnualIncomeBreakdown,
        calculateAnnualStaffWages: calculateAnnualStaffWages,
        calculateAnnualExpenses: calculateAnnualExpenses,
        computeNetAnnualChange: computeNetAnnualChange,
        isBankrupt: isBankrupt,

        // ===== Wealth / debt / resource mutations =====
        updateHouseholdWealth: updateHouseholdWealth,
        modifyHouseholdDebt: modifyHouseholdDebt,
        updateHouseholdResources: updateHouseholdResources,

        // ===== Salary / tuition / school =====
        receiveSalary: receiveSalary,
        reconcileAnnualSalary: reconcileAnnualSalary,
        getSalaryIncome: getSalaryIncome,
        getTotalSalariesReceived: getTotalSalariesReceived,
        trackTuitionExpense: trackTuitionExpense,
        getTuitionExpenses: getTuitionExpenses,
        receiveSchoolProfit: receiveSchoolProfit,
        getSchoolProfits: getSchoolProfits,

        // ===== Trade =====
        executeTrade: executeTrade,
        getTradePartners: getTradePartners,

        // ===== Events =====
        triggerEconomicEvent: triggerEconomicEvent,
        applyRandomEconomicEvent: applyRandomEconomicEvent,

        // ===== Annual processing =====
        processAnnualEconomy: processAnnualEconomy,
        catchUpHouseholdEconomies: catchUpHouseholdEconomies,
        consumeAnnualFood: consumeAnnualFood,

        // ===== Bankruptcy =====
        handleBankruptcy: handleBankruptcy
    };

    if (typeof module !== 'undefined' && module.exports) {
        module.exports = window.HouseholdEconomy;
    }

})();
