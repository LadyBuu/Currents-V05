/**
 * =============================================================================
 * STILL WATERS - SETTLEMENT EMPLOYMENT QUERIES
 * js/settlement/settlement-employment-queries.js
 * =============================================================================
 *
 * EMPLOYMENT QUERIES.
 *
 * Read-only queries about employment within a settlement.
 *
 * Location hierarchy:
 *   Owned by LocationQueries. Corrected from
 *   LocationState.getAllSubLocationIds to
 *   LocationQueries.getAllSubLocationIds.
 *
 * DEPENDENCIES (REQUIRED at load):
 *   - SettlementQueries
 *   - IndustryQueries
 *   - LocationQueries
 *   - getLocationPopulationCount
 *
 * OPTIONAL DEPENDENCIES (resolved at query time):
 *   - GovernmentQueries
 *   - GovernmentEconomy
 *
 * =============================================================================
 */

(function () {
    'use strict';

    // =========================================================================
    // 1. DEPENDENCIES
    // =========================================================================

    function _getSettlementQueries() {
        return window.SettlementQueries;
    }

    function _getIndustryQueries() {
        return window.IndustryQueries;
    }

    function _getPopulationAccessor() {
        return window.getLocationPopulationCount;
    }

    function _getLocationQueries() {
        return window.LocationQueries;
    }

    // =========================================================================
    // 2. CONSTANTS
    // =========================================================================

    var WORKING_AGE_FRACTION = 0.6;

    // =========================================================================
    // 3. HELPERS
    // =========================================================================

    function _getLocationIdsForSettlement(locationId) {
        var ids = _getLocationQueries().getAllSubLocationIds(locationId);
        var result = Array.isArray(ids) ? ids.slice() : [];
        if (result.indexOf(locationId) === -1) result.unshift(locationId);
        return result;
    }

    function _getCurrentYear() {
        if (typeof window.getCurrentYear !== 'function') return null;
        var year;
        try { year = window.getCurrentYear(); }
        catch (e) { return null; }
        return Number.isInteger(year) && Number.isFinite(year) ? year : null;
    }

    function _isActiveEmploymentRecord(record, year) {
        if (!record || typeof record.startDate !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(record.startDate)) return false;
        var startYear = Number(record.startDate.slice(0, 4));
        if (startYear > year) return false;
        if (record.endDate) {
            if (typeof record.endDate !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(record.endDate)) return false;
            if (Number(record.endDate.slice(0, 4)) < year) return false;
        }
        return true;
    }

    function _getEnterpriseWorkerIds(locationIds) {
        var industry = _getIndustryQueries();
        var ids = Object.create(null);
        if (!industry || typeof industry.getEnterprisesByLocation !== 'function') return ids;
        for (var i = 0; i < locationIds.length; i++) {
            var enterprises = industry.getEnterprisesByLocation(locationIds[i]) || [];
            for (var j = 0; j < enterprises.length; j++) {
                var workers = enterprises[j] && Array.isArray(enterprises[j].workerList)
                    ? enterprises[j].workerList : [];
                for (var k = 0; k < workers.length; k++) ids[workers[k]] = true;
            }
        }
        return ids;
    }

    function _getSelfEmployedWorkers(locationIds, year, existingWorkerIds) {
        var commands = window.CharacterCommands;
        var state = window.CharacterState;
        var result = Object.create(null);
        if (year === null || !state || typeof state.getAllCharacters !== 'function'
            || !commands || typeof commands.getEmploymentHistory !== 'function') return result;
        var locations = Object.create(null);
        for (var i = 0; i < locationIds.length; i++) locations[locationIds[i]] = true;
        var characters = state.getAllCharacters() || [];
        for (var j = 0; j < characters.length; j++) {
            var character = characters[j];
            if (!character || !character.id || existingWorkerIds[character.id]) continue;
            var history = commands.getEmploymentHistory(character.id) || [];
            for (var k = 0; k < history.length; k++) {
                var record = history[k];
                if (!record || record.employmentType !== 'self_employed'
                    || !locations[record.workLocationId]
                    || !_isActiveEmploymentRecord(record, year)) continue;
                result[character.id] = true;
                break;
            }
        }
        return result;
    }

    function _getHouseholdServiceWorkers(locationIds, year, existingWorkerIds) {
        var relationships = window.RelationshipQueries;
        var households = window.HouseholdQueries;
        var result = {
            workerIds: Object.create(null),
            paidWorkerIds: Object.create(null),
            totalWages: 0
        };
        if (year === null || !relationships || typeof relationships.getByType !== 'function'
            || !households || typeof households.getCharacterHousehold !== 'function') return result;

        var locations = Object.create(null);
        for (var i = 0; i < locationIds.length; i++) locations[locationIds[i]] = true;
        var records = relationships.getByType('service', { activeOnly: true }) || [];
        for (var j = 0; j < records.length; j++) {
            var record = records[j];
            if (!record || record.status !== 'ongoing'
                || typeof record.startYear !== 'number' || record.startYear > year
                || (record.endYear !== null && record.endYear !== undefined && record.endYear < year)) continue;

            var servantId = record.participantB;
            if (!servantId) continue;
            var employerHousehold = households.getCharacterHousehold(record.participantA);
            if (!employerHousehold || !locations[employerHousehold.locationId]) continue;

            // Service wages are annual G amounts under the shared salary
            // contract. Keep job-level payroll even when the person is
            // already counted through another employer, but deduplicate the
            // person-level employment and average-wage denominator.
            var wage = record.metadata && record.metadata.wage;
            if (typeof wage === 'number' && isFinite(wage) && wage > 0) {
                result.totalWages += wage;
                result.paidWorkerIds[servantId] = true;
            }
            if (!existingWorkerIds[servantId]) {
                result.workerIds[servantId] = true;
            }
        }
        return result;
    }

    function _getGovernmentWorkers(locationIds, year, existingWorkerIds) {
        var government = window.GovernmentQueries;
        var economy = window.GovernmentEconomy;
        var result = {
            workerIds: Object.create(null),
            paidWorkerIds: Object.create(null),
            totalWages: 0
        };
        if (year === null || !government ||
            typeof government.getDepartmentsByLocation !== 'function' ||
            typeof government.getAssignmentsForDepartment !== 'function') return result;

        var seenDepartments = Object.create(null);
        for (var i = 0; i < locationIds.length; i++) {
            var departments = government.getDepartmentsByLocation(locationIds[i]) || [];
            for (var j = 0; j < departments.length; j++) {
                var department = departments[j];
                if (!department || !department.id || seenDepartments[department.id]) continue;
                seenDepartments[department.id] = true;

                // Read the full dated history. The Government "activeOnly"
                // filter treats any endYear as inactive, even when that end
                // year is still in the future relative to this snapshot.
                var assignments = government.getAssignmentsForDepartment(
                    department.id, { activeOnly: false }) || [];
                for (var k = 0; k < assignments.length; k++) {
                    var assignment = assignments[k];
                    if (!assignment || !assignment.characterId) continue;
                    if (typeof assignment.startYear === 'number' && assignment.startYear > year) continue;
                    if (typeof assignment.endYear === 'number' && assignment.endYear < year) continue;

                    var characterId = assignment.characterId;
                    if (!existingWorkerIds[characterId]) result.workerIds[characterId] = true;

                    if (!economy || typeof economy.calculatePositionSalary !== 'function' ||
                        !assignment.positionId) continue;
                    var salary = economy.calculatePositionSalary(
                        department.id, assignment.positionId, assignment);
                    if (typeof salary !== 'number' || !isFinite(salary) || salary <= 0) continue;
                    result.totalWages += salary;
                    result.paidWorkerIds[characterId] = true;
                }
            }
        }
        return result;
    }

    function _getFacilityWorkers(locationId, year, existingWorkerIds) {
        var features = window.SettlementFeatureQueries;
        var result = {
            workerIds: Object.create(null),
            paidWorkerIds: Object.create(null),
            totalWages: 0
        };
        if (year === null || !features || typeof features.getActiveStaff !== 'function') return result;
        features.getActiveStaff(locationId, year).forEach(function (record) {
            if (!existingWorkerIds[record.characterId]) result.workerIds[record.characterId] = true;
            if (record.annualWage > 0) {
                result.totalWages += record.annualWage;
                result.paidWorkerIds[record.characterId] = true;
            }
        });
        return result;
    }

    function _getSettlementEnterprises(locationId) {
        var locationIds = _getLocationIdsForSettlement(locationId);
        var industryQueries = _getIndustryQueries();
        var result = [];

        for (var i = 0; i < locationIds.length; i++) {
            var enterprises = industryQueries.getLocationEnterprisesSummary(locationIds[i]);
            if (!enterprises) continue;
            for (var j = 0; j < enterprises.length; j++) {
                result.push(enterprises[j]);
            }
        }

        return result;
    }

    function _classifyOwnership(enterprise) {
        if (!enterprise) return 'private';

        if (enterprise.ownerType === 'state') return 'state';
        if (enterprise.ownerType === 'settlement') return 'public';
        if (enterprise.ownershipType === 'public') return 'public';
        if (enterprise.ownershipType === 'state') return 'state';

        return 'private';
    }

    // =========================================================================
    // 4. EMPLOYMENT CALCULATION
    // =========================================================================

    function getEmployment(locationId) {
        var settlement = _getSettlementQueries().getSettlementData(locationId);
        if (!settlement) return null;

        var population = _getPopulationAccessor()(locationId);
        if (typeof population !== 'number' || !isFinite(population)) {
            return null;
        }

        var workingAgePopulation = Math.max(0, Math.floor(population * WORKING_AGE_FRACTION));

        var enterprises = _getSettlementEnterprises(locationId);
        var locationIds = _getLocationIdsForSettlement(locationId);
        var enterpriseWorkerIds = _getEnterpriseWorkerIds(locationIds);
        var currentYear = _getCurrentYear();
        var selfEmployedWorkers = _getSelfEmployedWorkers(locationIds, currentYear, enterpriseWorkerIds);
        var selfEmployedCount = Object.keys(selfEmployedWorkers).length;
        var alreadyCountedWorkers = Object.create(null);
        Object.keys(enterpriseWorkerIds).forEach(function(id) { alreadyCountedWorkers[id] = true; });
        Object.keys(selfEmployedWorkers).forEach(function(id) { alreadyCountedWorkers[id] = true; });
        var governmentWorkers = _getGovernmentWorkers(locationIds, currentYear, alreadyCountedWorkers);
        Object.keys(governmentWorkers.workerIds).forEach(function(id) { alreadyCountedWorkers[id] = true; });
        var householdServiceWorkers = _getHouseholdServiceWorkers(locationIds, currentYear, alreadyCountedWorkers);
        var householdEmployeeCount = Object.keys(householdServiceWorkers.workerIds).length;
        Object.keys(householdServiceWorkers.workerIds).forEach(function(id) { alreadyCountedWorkers[id] = true; });
        var facilityWorkers = _getFacilityWorkers(locationId, currentYear, alreadyCountedWorkers);

        var stateEmployed = Object.keys(governmentWorkers.workerIds).length;
        var publicEmployed = Object.keys(facilityWorkers.workerIds).length;
        var privateEmployed = 0;
        var totalWages = 0;

        for (var i = 0; i < enterprises.length; i++) {
            var enterprise = enterprises[i];
            if (!enterprise) continue;

            var workerCount = typeof enterprise.workerCount === 'number'
                ? enterprise.workerCount
                : 0;
            if (workerCount <= 0) continue;

            var wages = typeof enterprise.wages === 'number'
                ? enterprise.wages
                : 0;

            var category = _classifyOwnership(enterprise);
            if (category === 'state') {
                stateEmployed += workerCount;
            } else if (category === 'public') {
                publicEmployed += workerCount;
            } else {
                privateEmployed += workerCount;
            }

            // Industry summary already resolves per-worker wage overrides.
            // Prefer its calculated total; retain the legacy calculation only
            // for older/custom summary providers that omit totalWages.
            totalWages += typeof enterprise.totalWages === 'number'
                && isFinite(enterprise.totalWages)
                ? enterprise.totalWages
                : workerCount * wages;
        }

        // Self-employed people count as privately employed, but their
        // business earnings are not employee wages and are not added to
        // totalWages. Enterprise workers take precedence to prevent the
        // same person being counted twice in the settlement headcount.
        privateEmployed += selfEmployedCount + householdEmployeeCount;
        totalWages += governmentWorkers.totalWages;
        totalWages += householdServiceWorkers.totalWages;
        totalWages += facilityWorkers.totalWages;

        var totalEmployed = stateEmployed + publicEmployed + privateEmployed;
        // Build the wage denominator from the same person-level sources as
        // payroll. This naturally deduplicates concurrent jobs across
        // enterprises, Government and household service, while excluding
        // self-employment and unpaid appointments unless the person also has
        // a paid job.
        var wageWorkerIds = Object.create(null);
        Object.keys(enterpriseWorkerIds).forEach(function(id) { wageWorkerIds[id] = true; });
        Object.keys(governmentWorkers.paidWorkerIds).forEach(function(id) { wageWorkerIds[id] = true; });
        Object.keys(householdServiceWorkers.paidWorkerIds).forEach(function(id) { wageWorkerIds[id] = true; });
        Object.keys(facilityWorkers.paidWorkerIds).forEach(function(id) { wageWorkerIds[id] = true; });
        var wageEmploymentCount = Object.keys(wageWorkerIds).length;
        var unemployed = Math.max(0, workingAgePopulation - totalEmployed);

        var employmentRate = workingAgePopulation > 0
            ? Math.round((totalEmployed / workingAgePopulation) * 100)
            : 0;

        if (employmentRate > 100) employmentRate = 100;

        var averageWage = wageEmploymentCount > 0
            ? Math.round(totalWages / wageEmploymentCount)
            : 0;

        return {
            workingAgePopulation: workingAgePopulation,
            totalEmployed: totalEmployed,
            stateEmployed: stateEmployed,
            publicEmployed: publicEmployed,
            privateEmployed: privateEmployed,
            selfEmployed: selfEmployedCount,
            householdEmployees: householdEmployeeCount,
            wageEmploymentCount: wageEmploymentCount,
            unemployed: unemployed,
            employmentRate: employmentRate,
            averageWage: averageWage,
            totalWages: totalWages
        };
    }

    // =========================================================================
    // 5. FOCUSED QUERIES
    // =========================================================================

    function getTotalWorkers(locationId) {
        var employment = getEmployment(locationId);
        return employment ? employment.totalEmployed : null;
    }

    function getUnemployed(locationId) {
        var employment = getEmployment(locationId);
        return employment ? employment.unemployed : null;
    }

    function getEmploymentRate(locationId) {
        var employment = getEmployment(locationId);
        return employment ? employment.employmentRate : null;
    }

    function getAverageWage(locationId) {
        var employment = getEmployment(locationId);
        return employment ? employment.averageWage : null;
    }

    // =========================================================================
    // 6. EXPORTS
    // =========================================================================

    window.SettlementEmploymentQueries = Object.freeze({
        getEmployment: getEmployment,
        getTotalWorkers: getTotalWorkers,
        getUnemployed: getUnemployed,
        getEmploymentRate: getEmploymentRate,
        getAverageWage: getAverageWage,
        WORKING_AGE_FRACTION: WORKING_AGE_FRACTION
    });

})();
