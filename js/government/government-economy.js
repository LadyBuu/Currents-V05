/**
 * government-economy.js
 * Pure Government salary calculations. No mutations. No toasts. No State writes.
 * Reads via GovernmentQueries. Constants from GovernmentConstants.
 *
 * All coefficients come from GovernmentConstants. No inline numbers.
 */
(function() {
    'use strict';

    var C = window.GovernmentConstants;
    var Rules = window.GovernmentRules;
    var Queries = window.GovernmentQueries;
    var _ProsperityQueries = window.SettlementProsperityQueries;

    if (!C)                    throw new Error('government-economy.js requires GovernmentConstants');
    if (!Rules)                throw new Error('government-economy.js requires GovernmentRules');
    if (!Queries)              throw new Error('government-economy.js requires GovernmentQueries');
    if (!_ProsperityQueries)   throw new Error('government-economy.js requires SettlementProsperityQueries');

    if (typeof _ProsperityQueries.getProsperityValue !== 'function') {
        throw new Error('government-economy.js: SettlementProsperityQueries.getProsperityValue required');
    }

    function _now() { return window.getCurrentYearSafe(); }

    // ---- Salary calculation (pure) -------------------------------------------
    // Position salary calculations and overrides are annual G amounts. The
    // specialised position formula remains unchanged; callers must not treat
    // its result as a per-month, per-week or per-assignment payment.
    // positionFacts: { priority, salaryOverrides }
    // context:       { prosperity, experienceYears, currentYear }

    function calculateSalaryFromFacts(positionFacts, context) {
        if (!positionFacts) return null;
        if (!context) return null;

        var overrides = positionFacts.salaryOverrides;
        if (overrides && overrides.length > 0) {
            var latest = _pickLatestOverride(overrides, context.currentYear, context.requireDatedOverrides === true);
            if (latest) return latest.salary;
        }

        var tier = Rules.getSalaryTier(positionFacts.priority);

        var prosperity = context.prosperity;
        var locationModifier = 1.0;
        if (prosperity != null) {
            locationModifier = C.SALARY_PROSPERITY_BASE_MODIFIER +
                (prosperity / C.SALARY_PROSPERITY_DIVISOR);
        }

        var experienceModifier = C.SALARY_EXPERIENCE_BASE_MODIFIER;
        var expYears = context.experienceYears;
        if (expYears != null && expYears > 0) {
            experienceModifier = C.SALARY_EXPERIENCE_BASE_MODIFIER +
                (Math.min(expYears, C.SALARY_EXPERIENCE_CAP_YEARS) / C.SALARY_EXPERIENCE_DIVISOR);
        }

        var salary = tier.base * tier.multiplier * locationModifier * experienceModifier;
        return Math.round(salary);
    }

    function _pickLatestOverride(overrides, currentYear, requireDated) {
        if (!overrides || overrides.length === 0) return null;
        var best = null;
        for (var i = 0; i < overrides.length; i++) {
            var o = overrides[i];
            if (requireDated && !_isValidYear(o.year)) continue;
            if (o.year != null && currentYear != null && o.year > currentYear) continue;
            if (!best || (o.year != null && (best.year == null || o.year >= best.year))) {
                best = o;
            }
        }
        return best;
    }

    function _isValidYear(year) {
        return typeof year === 'number' && isFinite(year) && Math.floor(year) === year;
    }

    function calculatePositionSalary(departmentId, positionId, assignment, year) {
        if (year !== undefined && year !== null && !_isValidYear(year)) return null;
        var position = Queries.getPosition(departmentId, positionId);
        if (!position) return null;

        var dept = Queries.getDepartment(departmentId);
        if (!dept) return null;

        var currentYear = _isValidYear(year) ? year : _now();
        if (assignment) {
            if (typeof assignment.startYear === 'number' && assignment.startYear > currentYear) return null;
            if (typeof assignment.endYear === 'number' && assignment.endYear < currentYear) return null;
        }

        // Prosperity is currently a live Settlement projection, not a
        // year-indexed fact. Never feed today's value into a historical
        // salary calculation. Until Settlement exposes dated prosperity
        // inputs, historical salaries use the neutral 1.0 location modifier.
        var prosperity = null;
        if (dept.locationId && currentYear === _now()) {
            prosperity = _ProsperityQueries.getProsperityValue(dept.locationId);
        }

        var currentAssignments = assignment ? [] : Queries.getAssignmentsForPosition(
            departmentId, positionId, { year: currentYear });
        var experienceYears = 0;
        var referenceAssignment = assignment || (currentAssignments.length > 0
            ? currentAssignments[0] : null);
        if (referenceAssignment && referenceAssignment.startYear != null) {
            experienceYears = Math.max(0, currentYear - referenceAssignment.startYear);
        }

        var salaryOverrides = position.salaryOverrides || [];
        var priority = position.priority;
        var datedPriority = typeof Queries.getPositionPriorityAtYear === 'function'
            ? Queries.getPositionPriorityAtYear(departmentId, positionId, currentYear)
            : null;
        if (currentYear !== _now()) {
            var historicalOverride = _pickLatestOverride(salaryOverrides, currentYear, true);
            if (!historicalOverride && datedPriority == null) return null;
            priority = datedPriority;
        } else if (datedPriority != null) {
            // This also activates a future-effective priority event when the
            // selected world year reaches it, without mutating on read.
            priority = datedPriority;
        }

        return calculateSalaryFromFacts(
            {
                priority: priority,
                salaryOverrides: salaryOverrides
            },
            {
                prosperity: prosperity,
                experienceYears: experienceYears,
                currentYear: currentYear,
                requireDatedOverrides: currentYear !== _now()
            }
        );
    }

    // ---- Department salary requirements --------------------------------------

    function calculateDepartmentSalaryRequirements(departmentId, year) {
        if (year !== undefined && year !== null && !_isValidYear(year)) return null;
        var dept = Queries.getDepartment(departmentId);
        if (!dept) return null;

        var currentYear = _isValidYear(year) ? year : _now();
        var assignments = Queries.getAssignmentsForDepartment(departmentId, { year: currentYear });
        var positions = Queries.getPositionsForDepartment(departmentId, {});

        var details = [];
        var total = 0;
        var calculationIncomplete = false;

        for (var i = 0; i < assignments.length; i++) {
            var a = assignments[i];
            var salary = calculatePositionSalary(departmentId, a.positionId, a, currentYear);
            if (salary == null) {
                calculationIncomplete = true;
            } else {
                total += salary;
            }
            details.push({
                assignmentId: a.id,
                characterId: a.characterId,
                characterName: a.characterName,
                positionId: a.positionId,
                positionName: a.positionName,
                salary: salary,
                calculationAvailable: salary != null
            });
        }

        var historical = currentYear !== _now();
        return {
            departmentId: departmentId,
            departmentName: historical ? null : dept.name,
            currentDepartmentName: historical ? dept.name : null,
            currency: 'G',
            salaryPeriod: 'annual',
            snapshotYear: currentYear,
            locationId: historical ? null : dept.locationId,
            currentLocationId: historical ? dept.locationId : null,
            totalPositions: historical ? null : positions.length,
            filledPositions: assignments.length,
            vacantPositions: historical ? null : positions.length - assignments.length,
            totalSalaryRequirement: calculationIncomplete ? null : Math.round(total),
            averageSalary: calculationIncomplete ? null : (assignments.length > 0
                ? Math.round(total / assignments.length)
                : 0),
            salaryCalculationComplete: !calculationIncomplete,
            positionDefinitionHistoricalUnknown: historical,
            details: details
        };
    }

    function calculateLocationSalaryRequirements(locationId, year) {
        if (year !== undefined && year !== null && !_isValidYear(year)) return null;
        var currentYear = _isValidYear(year) ? year : _now();
        if (currentYear !== _now()) {
            return {
                locationId: locationId,
                currency: 'G',
                salaryPeriod: 'annual',
                snapshotYear: currentYear,
                totalSalaryRequirement: null,
                departments: [],
                departmentCount: null,
                salaryCalculationComplete: false,
                reason: 'Historical department jurisdiction and position definitions are not fully dated'
            };
        }
        var departments = Queries.getDepartmentsByLocation(locationId, {});
        var total = 0;
        var details = [];

        for (var i = 0; i < departments.length; i++) {
            var req = calculateDepartmentSalaryRequirements(departments[i].id, currentYear);
            if (req) {
                total += req.totalSalaryRequirement;
                details.push(req);
            }
        }

        return {
            locationId: locationId,
            currency: 'G',
            salaryPeriod: 'annual',
            snapshotYear: currentYear,
            totalSalaryRequirement: Math.round(total),
            departments: details,
            departmentCount: details.length
        };
    }

    // ---- Salary history ------------------------------------------------------

    function getPositionSalaryHistory(departmentId, positionId) {
        var dept = Queries.getDepartment(departmentId);
        if (!dept) return null;

        var position = Queries.getPosition(departmentId, positionId);
        if (!position) return null;

        var overrides = position.salaryOverrides || [];
        var history = [];

        for (var i = 0; i < overrides.length; i++) {
            var o = overrides[i];
            history.push({
                year: o.year != null ? o.year : null,
                salary: o.salary,
                source: 'override',
                reason: o.reason || null
            });
        }

        var currentYear = _now();
        var currentSalary = calculatePositionSalary(departmentId, positionId);
        history.push({
            year: currentYear,
            salary: currentSalary,
            source: 'calculated',
            reason: null
        });

        history.sort(function(a, b) {
            var ay = a.year != null ? a.year : -Infinity;
            var by = b.year != null ? b.year : -Infinity;
            return ay - by;
        });

        return history;
    }

    // ---- Export --------------------------------------------------------------

    window.GovernmentEconomy = {
        calculateSalaryFromFacts: calculateSalaryFromFacts,
        calculatePositionSalary: calculatePositionSalary,
        calculateDepartmentSalaryRequirements: calculateDepartmentSalaryRequirements,
        calculateLocationSalaryRequirements: calculateLocationSalaryRequirements,
        getPositionSalaryHistory: getPositionSalaryHistory
    };

    if (typeof module !== 'undefined' && module.exports) {
        module.exports = window.GovernmentEconomy;
    }
})();
