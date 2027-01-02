/**
 * =============================================================================
 * STILL WATERS - INDUSTRY QUERIES (industry-queries.js)
 * =============================================================================
 *
 * LOCATION: js/industry/industry-queries.js
 *
 * Read operations for the industry system.
 *
 * ARCHITECTURAL RULES:
 *   - No recursion guards. Composition is expected.
 *   - No fabricated dependency fallbacks. Missing deps fail loudly.
 *   - No domain defaults. Missing data stays missing.
 *   - No silent catches. Errors propagate.
 *   - Reads from IndustryState (indexes) and cross-domain accessors.
 *
 * PHASE 3:
 *   - Resolves typeName, category, isPublic, workerCount on read.
 *   - These fields are NO LONGER stored on the canonical record.
 *   - A missing typeId resolves to null metadata, not a fabricated type.
 *
 * DEPENDENCIES (REQUIRED at load):
 *   - industry-state.js    (IndustryState)
 *   - industry-types.js    (IndustryTypes)
 *   - accessors.js         (getCharacterById, getPlaceById, getHouseholdById)
 *
 * ICON POLICY: No emojis. No icons.
 *
 * =============================================================================
 */

(function () {
    'use strict';

    // =========================================================================
    // 1. LOAD-TIME DEPENDENCY VERIFICATION
    // =========================================================================

    if (typeof window.IndustryState === 'undefined') {
        throw new Error(
            'industry-queries.js requires industry-state.js to load first.'
        );
    }
    if (typeof window.IndustryTypes === 'undefined') {
        throw new Error(
            'industry-queries.js requires industry-types.js to load first.'
        );
    }
    if (typeof window.getCharacterById !== 'function') {
        throw new Error(
            'industry-queries.js requires accessors.js (getCharacterById).'
        );
    }
    if (typeof window.getPlaceById !== 'function') {
        throw new Error('industry-queries.js requires accessors.js (getPlaceById).');
    }
    if (typeof window.getHouseholdById !== 'function') {
        throw new Error(
            'industry-queries.js requires accessors.js (getHouseholdById).'
        );
    }

    var IS = window.IndustryState;
    var IT = window.IndustryTypes;

    // =========================================================================
    // 2. RESOLVERS
    // =========================================================================

    /**
     * Resolves typeName and category from typeId.
     *
     * A broken reference (typeId points to a type that does not exist)
     * resolves to null metadata. It is NOT repaired.
     *
     * @param {Object} enterprise
     * @returns {{ typeName: string|null, category: string|null }}
     */
    function resolveTypeMetadata(enterprise) {
        if (!enterprise || typeof enterprise.typeId !== 'string'
            || enterprise.typeId.length === 0) {
            return { typeName: null, category: null };
        }
        var type = IT.getEnterpriseTypeById(enterprise.typeId);
        if (!type) {
            return { typeName: null, category: null };
        }
        return { typeName: type.name, category: type.category };
    }

    function resolveIsPublic(enterprise) {
        return enterprise.ownershipType === 'public';
    }

    function resolveWorkerCount(enterprise) {
        return Array.isArray(enterprise.workerList)
            ? enterprise.workerList.length
            : 0;
    }

    // =========================================================================
    // 3. ENTERPRISE QUERIES
    // =========================================================================

    function getEnterprise(id) {
        if (!id) return null;
        return IS.getEnterprise(id);
    }

    function getAllEnterprises() {
        return IS.getAllEnterprises();
    }

    function _validHistoryYear(value) {
        return Number.isInteger(value) &&
            (typeof window.isValidYear !== 'function' || window.isValidYear(value) === true);
    }

    function getEnterpriseOwnershipAtYear(enterpriseId, referenceYear) {
        var y = Number(referenceYear), enterprise = getEnterprise(enterpriseId);
        if (!enterprise) return null;
        if (!_validHistoryYear(y)) return { known: false, year: referenceYear, reason: 'Invalid year.' };
        var founded = Number(enterprise.foundedYear);
        if (Number.isInteger(founded) && y < founded) {
            return { known: true, exists: false, year: y, ownerType: 'none', ownerId: null };
        }
        var history = Array.isArray(enterprise.history) ? enterprise.history : [];
        var events = [];
        history.forEach(function (entry, index) {
            if (!entry || ['owner_baseline', 'owner_assigned', 'owner_changed'].indexOf(entry.type) === -1) return;
            if (!_validHistoryYear(entry.year)) { events.push({ invalid: true }); return; }
            if (entry.type === 'owner_changed') {
                if (typeof entry.previousOwnerType !== 'string' || typeof entry.newOwnerType !== 'string' ||
                    (entry.previousOwnerId != null && typeof entry.previousOwnerId !== 'string') ||
                    (entry.newOwnerId != null && typeof entry.newOwnerId !== 'string')) {
                    events.push({ invalid: true }); return;
                }
            } else if (typeof entry.ownerType !== 'string' ||
                (entry.ownerId != null && typeof entry.ownerId !== 'string')) {
                events.push({ invalid: true }); return;
            }
            events.push({ entry: entry, index: index });
        });
        if (!events.length || events.some(function (event) { return event.invalid; })) {
            return { known: false, exists: true, year: y, reason: 'A complete dated enterprise ownership baseline is unavailable.' };
        }
        events.sort(function (a, b) {
            return a.entry.year - b.entry.year ||
                (Number(a.entry.timestamp) || 0) - (Number(b.entry.timestamp) || 0) ||
                a.index - b.index;
        });
        var first = events[0].entry;
        var state;
        if (first.type === 'owner_baseline' || first.type === 'owner_assigned') {
            if ((first.type === 'owner_assigned' || first.type === 'owner_baseline') && Number.isInteger(founded) && first.year > founded && y < first.year) {
                return { known: false, exists: true, year: y, reason: 'Ownership history does not establish the owner before the first assignment.' };
            }
            state = { ownerType: 'none', ownerId: null };
        } else {
            if (y < first.year) return { known: false, exists: true, year: y, reason: 'Ownership history begins after the requested year.' };
            if (typeof first.previousOwnerType !== 'string') return { known: false, exists: true, year: y, reason: 'The first ownership transition has no previous owner state.' };
            state = { ownerType: first.previousOwnerType, ownerId: first.previousOwnerId == null ? null : first.previousOwnerId };
        }
        events.forEach(function (wrapped) {
            var entry = wrapped.entry;
            if (entry.year > y) return;
            if (entry.type === 'owner_baseline' || entry.type === 'owner_assigned') {
                state = { ownerType: entry.ownerType, ownerId: entry.ownerId == null ? null : entry.ownerId };
            } else {
                state = { ownerType: entry.newOwnerType, ownerId: entry.newOwnerId == null ? null : entry.newOwnerId };
            }
        });
        var latest = events[events.length - 1].entry;
        var finalType = latest.type === 'owner_changed' ? latest.newOwnerType : latest.ownerType;
        var finalId = latest.type === 'owner_changed' ? latest.newOwnerId : latest.ownerId;
        if (enterprise.ownerType !== finalType || (enterprise.ownerId || null) !== (finalId || null)) {
            return { known: false, exists: true, year: y, reason: 'Current enterprise ownership does not reconcile with its dated history.' };
        }
        return { known: true, exists: true, year: y, ownerType: state.ownerType, ownerId: state.ownerId };
    }

    function getEnterpriseOwnershipTypeAtYear(enterpriseId, referenceYear) {
        var y = Number(referenceYear), enterprise = getEnterprise(enterpriseId);
        if (!enterprise) return null;
        if (!_validHistoryYear(y)) return { known: false, year: referenceYear, reason: 'Invalid year.' };
        var founded = Number(enterprise.foundedYear);
        if (Number.isInteger(founded) && y < founded) return { known: true, exists: false, year: y, ownershipType: null };
        var events = [], history = Array.isArray(enterprise.history) ? enterprise.history : [];
        history.forEach(function (entry, index) {
            if (!entry || ['ownership_type_baseline', 'ownership_type_changed'].indexOf(entry.type) === -1) return;
            if (!_validHistoryYear(entry.year) ||
                (entry.type === 'ownership_type_baseline' && typeof entry.ownershipType !== 'string') ||
                (entry.type === 'ownership_type_changed' &&
                    (typeof entry.previousOwnershipType !== 'string' || typeof entry.newOwnershipType !== 'string'))) {
                events.push({ invalid: true }); return;
            }
            events.push({ entry: entry, index: index });
        });
        if (!events.length || events.some(function (event) { return event.invalid; })) {
            return { known: false, exists: true, year: y, reason: 'A dated enterprise ownership-type baseline is unavailable.' };
        }
        events.sort(function (a, b) {
            return a.entry.year - b.entry.year ||
                (Number(a.entry.timestamp) || 0) - (Number(b.entry.timestamp) || 0) ||
                a.index - b.index;
        });
        var first = events[0].entry, state;
        if (first.type === 'ownership_type_baseline') {
            if (Number.isInteger(founded) && first.year > founded && y < first.year) {
                return { known: false, exists: true, year: y, reason: 'Ownership-type history begins after the requested year.' };
            }
            state = first.ownershipType;
        } else {
            if (y < first.year) return { known: false, exists: true, year: y, reason: 'Ownership-type history begins after the requested year.' };
            state = first.previousOwnershipType;
        }
        events.forEach(function (event) {
            if (event.entry.year > y) return;
            if (event.entry.type === 'ownership_type_baseline') state = event.entry.ownershipType;
            else state = event.entry.newOwnershipType;
        });
        var latest = events[events.length - 1].entry;
        var finalType = latest.type === 'ownership_type_changed' ? latest.newOwnershipType : latest.ownershipType;
        if (enterprise.ownershipType !== finalType) {
            return { known: false, exists: true, year: y, reason: 'Current enterprise ownership type does not reconcile with its dated history.' };
        }
        return { known: true, exists: true, year: y, ownershipType: state };
    }

    function getEnterpriseShareholdersAtYear(enterpriseId, referenceYear) {
        var y = Number(referenceYear), enterprise = getEnterprise(enterpriseId);
        if (!enterprise) return null;
        if (!_validHistoryYear(y)) return { known: false, year: referenceYear, reason: 'Invalid year.' };
        var founded = Number(enterprise.foundedYear);
        if (Number.isInteger(founded) && y < founded) {
            return { known: true, exists: false, year: y, shareholders: [], totalShares: 0 };
        }
        var baseline = Number(enterprise.shareHistoryStartYear);
        if (enterprise.shareHistoryStartYear == null || !Number.isInteger(baseline) || (Number.isInteger(founded) && baseline < founded)) {
            return { known: false, exists: true, year: y, reason: 'No dated share-register baseline exists.' };
        }
        if (y < baseline) return { known: false, exists: true, year: y, reason: 'Share-register history begins after the requested year.' };
        var history = Array.isArray(enterprise.shareHistory) ? enterprise.shareHistory : [];
        var current = Array.isArray(enterprise.shareholders) ? enterprise.shareholders : [];
        var groups = Object.create(null), currentMap = Object.create(null), malformed = false;
        current.forEach(function (holder) {
            if (!holder || typeof holder.holderType !== 'string' || typeof holder.holderId !== 'string' ||
                !Number.isFinite(Number(holder.shares)) || Number(holder.shares) < 0) { malformed = true; return; }
            var key = holder.holderType + '|' + holder.holderId;
            if (Object.prototype.hasOwnProperty.call(currentMap, key)) malformed = true;
            currentMap[key] = Number(holder.shares);
        });
        history.forEach(function (entry, index) {
            if (!entry || !_validHistoryYear(entry.year) || entry.year < baseline ||
                typeof entry.holderType !== 'string' || typeof entry.holderId !== 'string' ||
                !Number.isFinite(Number(entry.previousShares)) || Number(entry.previousShares) < 0 ||
                !Number.isFinite(Number(entry.shares)) || Number(entry.shares) < 0) { malformed = true; return; }
            var key = entry.holderType + '|' + entry.holderId;
            if (!groups[key]) groups[key] = [];
            groups[key].push({ entry: entry, index: index });
        });
        if (malformed) return { known: false, exists: true, year: y, reason: 'Share-register history contains malformed records.' };
        var keys = Object.keys(groups);
        Object.keys(currentMap).forEach(function (key) {
            if (!groups[key]) malformed = true;
        });
        if (malformed) return { known: false, exists: true, year: y, reason: 'A current shareholder has no dated share history.' };
        var projected = [], total = 0;
        keys.forEach(function (key) {
            var events = groups[key];
            events.sort(function (a, b) {
                return a.entry.year - b.entry.year ||
                    (Number(a.entry.timestamp) || 0) - (Number(b.entry.timestamp) || 0) ||
                    a.index - b.index;
            });
            var first = events[0].entry;
            var chainValue = Number(first.shares);
            for (var i = 1; i < events.length; i++) {
                if (Math.abs(Number(events[i].entry.previousShares) - chainValue) > 0.000001) {
                    malformed = true;
                    return;
                }
                chainValue = Number(events[i].entry.shares);
            }
            var value;
            if (first.year > y) {
                if (Math.abs(Number(first.previousShares)) > 0.000001) { malformed = true; return; }
                value = 0;
            } else {
                value = Number(first.shares);
                for (var j = 1; j < events.length; j++) {
                    if (events[j].entry.year <= y) value = Number(events[j].entry.shares);
                }
            }
            var last = Number(events[events.length - 1].entry.shares);
            if (Math.abs(last - (currentMap[key] || 0)) > 0.000001) malformed = true;
            if (value > 0) {
                var parts = key.split('|');
                projected.push({ holderType: parts[0], holderId: parts.slice(1).join('|'), shares: value });
                total += value;
            }
        });
        if (malformed) return { known: false, exists: true, year: y, reason: 'Current shareholdings do not reconcile with the dated share history.' };
        return { known: true, exists: true, year: y, shareholders: projected, totalShares: total };
    }

    function getEnterpriseValuationAtYear(enterpriseId, referenceYear) {
        var y = Number(referenceYear), enterprise = getEnterprise(enterpriseId);
        if (!enterprise) return null;
        if (!_validHistoryYear(y)) return { known: false, year: referenceYear, reason: 'Invalid year.' };
        var founded = Number(enterprise.foundedYear);
        if (Number.isInteger(founded) && y < founded) return { known: true, exists: false, year: y, value: null };
        var history = Array.isArray(enterprise.valuationHistory) ? enterprise.valuationHistory : [];
        if (!history.length) return { known: false, exists: true, year: y, reason: 'No dated enterprise equity valuation exists.' };
        var events = [];
        history.forEach(function (entry, index) {
            if (!entry || !_validHistoryYear(entry.year) || !Number.isFinite(Number(entry.estimatedValue)) || Number(entry.estimatedValue) < 0) {
                events.push({ invalid: true }); return;
            }
            events.push({ entry: entry, index: index });
        });
        if (events.some(function (event) { return event.invalid; })) return { known: false, exists: true, year: y, reason: 'Enterprise valuation history contains malformed records.' };
        events.sort(function (a, b) {
            return a.entry.year - b.entry.year ||
                (Number(a.entry.timestamp) || 0) - (Number(b.entry.timestamp) || 0) ||
                a.index - b.index;
        });
        var selected = null;
        events.forEach(function (event) { if (event.entry.year <= y) selected = event.entry; });
        if (!selected) return { known: false, exists: true, year: y, reason: 'Enterprise valuation history begins after the requested year.' };
        var latest = events[events.length - 1].entry;
        if (!Number.isFinite(Number(enterprise.estimatedValue)) ||
            Math.abs(Number(enterprise.estimatedValue) - Number(latest.estimatedValue)) > 0.01) {
            return { known: false, exists: true, year: y, reason: 'Current enterprise equity does not reconcile with its dated valuation history.' };
        }
        return { known: true, exists: true, year: y, value: Number(selected.estimatedValue), currency: selected.currency || enterprise.valuationCurrency || 'G' };
    }

    function getEnterprisesByOwner(ownerId, ownerType) {
        if (!ownerId) return [];
        if (ownerType === undefined || ownerType === null) {
            throw new Error(
                'IndustryQueries.getEnterprisesByOwner: ownerType is required'
            );
        }
        return IS.getEnterprisesByOwner(ownerId, ownerType);
    }

    function getEnterprisesByLocation(locationId) {
        if (!locationId) return [];
        return IS.getEnterprisesByLocation(locationId);
    }

    function getEnterprisesByCategory(category) {
        if (!category) return [];
        var all = IS.getAllEnterprises();
        var result = [];
        for (var i = 0; i < all.length; i++) {
            var meta = resolveTypeMetadata(all[i]);
            if (meta.category === category) {
                result.push(all[i]);
            }
        }
        return result;
    }

    function getEnterprisesByStatus(status) {
        if (!status) return [];
        return IS.getEnterprisesByStatus(status);
    }

    function getStateEnterprises(locationId) {
        if (!locationId) return [];
        var all = IS.getAllEnterprises();
        var result = [];
        for (var i = 0; i < all.length; i++) {
            if (all[i].ownerType === 'state' && all[i].ownerId === locationId) {
                result.push(all[i]);
            }
        }
        return result;
    }

    // =========================================================================
    // 4. OWNERSHIP TYPE QUERIES
    // =========================================================================

    function getEnterprisesByOwnershipType(ownershipType, locationId) {
        if (!ownershipType) return [];
        var enterprises = IS.getEnterprisesByOwnershipType(ownershipType);
        if (locationId !== undefined && locationId !== null) {
            return enterprises.filter(function (e) {
                return e.locationId === locationId;
            });
        }
        return enterprises;
    }

    function getPublicEnterprises(locationId) {
        return getEnterprisesByOwnershipType('public', locationId);
    }

    function getPrivateEnterprises(locationId) {
        return getEnterprisesByOwnershipType('private', locationId);
    }

    function getEnterpriseOwnershipType(enterpriseId) {
        var enterprise = getEnterprise(enterpriseId);
        if (!enterprise) return null;
        return enterprise.ownershipType;
    }

    // =========================================================================
    // 5. WORKER RESOLUTION
    // =========================================================================

    function getEnterpriseWorkers(enterpriseId) {
        var enterprise = getEnterprise(enterpriseId);
        if (!enterprise) return [];

        var list = enterprise.workerList || [];
        var overrides = enterprise.workerWages || {};
        var baseWage = enterprise.wages;

        var result = [];
        for (var i = 0; i < list.length; i++) {
            var workerId = list[i];
            var character = window.getCharacterById(workerId);
            var name = character
                ? (character.name + (character.surname ? ' ' + character.surname : ''))
                : workerId;

            var wage;
            if (overrides[workerId] !== undefined && overrides[workerId] !== null) {
                wage = overrides[workerId];
            } else if (baseWage !== undefined && baseWage !== null) {
                wage = baseWage;
            } else {
                wage = undefined;
            }

            result.push({ id: workerId, name: name, wage: wage });
        }
        return result;
    }

    // =========================================================================
    // 6. ENTERPRISE SUMMARY
    // =========================================================================

    function _calculateTotalWages(enterprise, workerList) {
        var baseWage = enterprise.wages;
        var overrides = enterprise.workerWages || {};
        var total = 0;

        for (var i = 0; i < workerList.length; i++) {
            var workerId = workerList[i];
            var override = overrides[workerId];
            if (override !== undefined && override !== null) {
                total += override;
            } else if (baseWage !== undefined && baseWage !== null) {
                total += baseWage;
            }
        }

        // Match IndustryEconomics.calculateTotalWages: unnamed workforce
        // payroll is part of annual payroll even though it has no character
        // row and therefore does not increase workerCount.
        var otherPayroll = enterprise.otherPayroll;
        if (otherPayroll !== undefined && otherPayroll !== null) {
            if (!Number.isFinite(otherPayroll) || otherPayroll < 0) {
                throw new Error('IndustryQueries: enterprise.otherPayroll must be a non-negative finite number');
            }
            total += otherPayroll;
        }
        return total;
    }

    function _resolveOwnerName(enterprise) {
        if (!enterprise.ownerId || !enterprise.ownerType) return null;

        if (enterprise.ownerType === 'character') {
            var char = window.getCharacterById(enterprise.ownerId);
            if (!char) return null;
            return char.name + (char.surname ? ' ' + char.surname : '');
        }
        if (enterprise.ownerType === 'household') {
            var hh = window.getHouseholdById(enterprise.ownerId);
            return hh ? hh.name : null;
        }
        if (enterprise.ownerType === 'state' || enterprise.ownerType === 'settlement') {
            var place = window.getPlaceById(enterprise.ownerId);
            return place ? place.displayName : null;
        }
        return null;
    }

    function _resolveLocationName(enterprise) {
        if (!enterprise.locationId) return null;
        var place = window.getPlaceById(enterprise.locationId);
        return place ? place.displayName : null;
    }

    function getEnterpriseSummary(enterpriseId) {
        var enterprise = getEnterprise(enterpriseId);
        if (!enterprise) return null;

        var workerList = enterprise.workerList || [];
        var workerCount = workerList.length;
        var totalWages = _calculateTotalWages(enterprise, workerList);

        var income = enterprise.income;
        var expenses = enterprise.expenses;
        var annualProfit;
        if (typeof income === 'number' && typeof expenses === 'number') {
            annualProfit = income - expenses - totalWages;
        } else {
            annualProfit = undefined;
        }

        var typeMeta = resolveTypeMetadata(enterprise);
        var ownerName = _resolveOwnerName(enterprise);
        var locationName = _resolveLocationName(enterprise);
        var isPublic = resolveIsPublic(enterprise);

        return {
            id: enterprise.id,
            name: enterprise.name,
            type: typeMeta.typeName,
            category: typeMeta.category,

            ownershipType: enterprise.ownershipType,
            isPublic: isPublic,

            ownerType: enterprise.ownerType,
            ownerId: enterprise.ownerId,
            ownerName: ownerName,

            locationId: enterprise.locationId,
            locationName: locationName,

            wealth: enterprise.wealth,
            debt: enterprise.debt,
            estimatedValue: enterprise.estimatedValue !== undefined ? enterprise.estimatedValue : null,
            valuationCurrency: enterprise.valuationCurrency || null,
            valuationMethod: enterprise.valuationMethod || null,
            valuationYear: enterprise.valuationYear !== undefined ? enterprise.valuationYear : null,
            valuationHistory: Array.isArray(enterprise.valuationHistory) ? enterprise.valuationHistory.map(function (v) { return Object.assign({}, v); }) : [],
            income: enterprise.income,
            expenses: enterprise.expenses,
            wages: enterprise.wages,
            totalWages: totalWages,

            workerCount: workerCount,
            maxWorkers: enterprise.maxWorkers,

            annualProfit: annualProfit,

            status: enterprise.status,
            foundedYear: enterprise.foundedYear,
            lastProcessedYear: enterprise.lastProcessedYear,
            notes: enterprise.notes
        };
    }

    function getOwnerEnterprisesSummary(ownerId, ownerType) {
        var enterprises = getEnterprisesByOwner(ownerId, ownerType);
        var result = [];
        for (var i = 0; i < enterprises.length; i++) {
            var summary = getEnterpriseSummary(enterprises[i].id);
            if (summary) result.push(summary);
        }
        return result;
    }

    function getLocationEnterprisesSummary(locationId) {
        var enterprises = getEnterprisesByLocation(locationId);
        var result = [];
        for (var i = 0; i < enterprises.length; i++) {
            var summary = getEnterpriseSummary(enterprises[i].id);
            if (summary) result.push(summary);
        }
        return result;
    }

    // Historical enterprise profit is available only where a single-year
    // annual-processing record captured the income and expense inputs. A
    // multi-year aggregate cannot honestly be assigned to each year.
    function getHouseholdEnterpriseSummariesAtYear(householdId, year) {
        if (!householdId || typeof year !== 'number' || !Number.isFinite(year)
            || Math.floor(year) !== year) return [];
        var enterprises = IS.getEnterprisesByOwner(householdId, 'household') || [];
        var currentYear = typeof window.getCurrentYear === 'function'
            ? window.getCurrentYear() : null;
        var result = [];
        for (var i = 0; i < enterprises.length; i++) {
            var enterprise = enterprises[i];
            if (!enterprise || (typeof enterprise.foundedYear === 'number'
                && enterprise.foundedYear > year)) continue;
            var summary = getEnterpriseSummary(enterprise.id);
            if (!summary) continue;
            if (year === currentYear) {
                result.push(summary);
                continue;
            }
            var history = Array.isArray(enterprise.history) ? enterprise.history : [];
            var annual = null;
            history.forEach(function (entry) {
                if (!entry || entry.type !== 'annual_processing' || entry.year !== year
                    || entry.yearsProcessed !== 1
                    || typeof entry.annualIncome !== 'number'
                    || typeof entry.annualExpenses !== 'number') return;
                if (!annual || (entry.timestamp || 0) >= (annual.timestamp || 0)) annual = entry;
            });
            if (!annual) continue;
            summary.annualIncome = annual.annualIncome;
            summary.annualExpenses = annual.annualExpenses;
            summary.annualProfit = annual.annualIncome - annual.annualExpenses;
            summary.historicalSnapshot = true;
            summary.snapshotYear = year;
            result.push(summary);
        }
        return result;
    }

    // =========================================================================
    // 7. SEARCH
    // =========================================================================

    function searchEnterprises(query) {
        var all = getAllEnterprises();
        if (!query || query.trim() === '') return all;

        var lowerQuery = query.toLowerCase().trim();
        var result = [];
        for (var i = 0; i < all.length; i++) {
            var e = all[i];
            if (e.name && e.name.toLowerCase().indexOf(lowerQuery) !== -1) {
                result.push(e);
                continue;
            }
            var meta = resolveTypeMetadata(e);
            if (meta.typeName
                && meta.typeName.toLowerCase().indexOf(lowerQuery) !== -1) {
                result.push(e);
            }
        }
        return result;
    }

    // =========================================================================
    // 8. STATISTICS
    // =========================================================================

    function _increment(obj, key) {
        if (key === undefined || key === null) {
            obj._unknown = (obj._unknown || 0) + 1;
            return;
        }
        obj[key] = (obj[key] || 0) + 1;
    }

    function getEnterpriseStatistics() {
        var all = getAllEnterprises();
        var stats = {
            total: all.length,
            byStatus: {},
            byCategory: {},
            byOwnerType: {},
            byOwnershipType: {},
            totalWealth: 0,
            totalDebt: 0,
            totalWorkers: 0,
            profitable: 0,
            unprofitable: 0,
            neutral: 0,
            publicCount: 0,
            privateCount: 0,
            unknownOwnershipCount: 0,
            brokenTypeReferences: 0
        };

        for (var i = 0; i < all.length; i++) {
            var e = all[i];
            var summary = getEnterpriseSummary(e.id);
            if (!summary) continue;

            _increment(stats.byStatus, e.status);

            var meta = resolveTypeMetadata(e);
            if (meta.category) {
                _increment(stats.byCategory, meta.category);
            } else {
                stats.brokenTypeReferences++;
            }

            _increment(stats.byOwnerType, e.ownerType);

            if (e.ownershipType === 'public') {
                _increment(stats.byOwnershipType, 'public');
                stats.publicCount++;
            } else if (e.ownershipType === 'private') {
                _increment(stats.byOwnershipType, 'private');
                stats.privateCount++;
            } else {
                stats.unknownOwnershipCount++;
            }

            if (typeof summary.wealth === 'number') stats.totalWealth += summary.wealth;
            if (typeof summary.debt === 'number') stats.totalDebt += summary.debt;
            stats.totalWorkers += resolveWorkerCount(e);

            if (typeof summary.annualProfit === 'number') {
                if (summary.annualProfit > 0) stats.profitable++;
                else if (summary.annualProfit < 0) stats.unprofitable++;
                else stats.neutral++;
            }
        }

        return stats;
    }

    // =========================================================================
    // 9. EXPORTS
    // =========================================================================

    window.IndustryQueries = Object.freeze({
        getEnterprise: getEnterprise,
        getEnterpriseOwnershipAtYear: getEnterpriseOwnershipAtYear,
        getEnterpriseOwnershipTypeAtYear: getEnterpriseOwnershipTypeAtYear,
        getEnterpriseShareholdersAtYear: getEnterpriseShareholdersAtYear,
        getEnterpriseValuationAtYear: getEnterpriseValuationAtYear,
        getAllEnterprises: getAllEnterprises,
        getEnterprisesByOwner: getEnterprisesByOwner,
        getEnterprisesByLocation: getEnterprisesByLocation,
        getEnterprisesByCategory: getEnterprisesByCategory,
        getEnterprisesByStatus: getEnterprisesByStatus,
        getStateEnterprises: getStateEnterprises,

        getEnterprisesByOwnershipType: getEnterprisesByOwnershipType,
        getPublicEnterprises: getPublicEnterprises,
        getPrivateEnterprises: getPrivateEnterprises,
        getEnterpriseOwnershipType: getEnterpriseOwnershipType,

        getEnterpriseWorkers: getEnterpriseWorkers,

        getEnterpriseSummary: getEnterpriseSummary,
        getOwnerEnterprisesSummary: getOwnerEnterprisesSummary,
        getHouseholdEnterpriseSummariesAtYear: getHouseholdEnterpriseSummariesAtYear,
        getLocationEnterprisesSummary: getLocationEnterprisesSummary,

        searchEnterprises: searchEnterprises,
        getEnterpriseStatistics: getEnterpriseStatistics,

        resolveTypeMetadata: resolveTypeMetadata,
        resolveIsPublic: resolveIsPublic,
        resolveWorkerCount: resolveWorkerCount
    });

    if (typeof module !== 'undefined' && module.exports) {
        module.exports = window.IndustryQueries;
    }
})();
