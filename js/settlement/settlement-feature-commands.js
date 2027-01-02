/**
 * =============================================================================
 * STILL WATERS - SETTLEMENT FEATURE COMMANDS
 * js/settlement/settlement-feature-commands.js
 * =============================================================================
 *
 * (Header preserved — see current file. Only the time-dependency block
 * below changed.)
 *
 * Time dependency:
 *   window.getCurrentYear, defined in js/core/time.js. The deprecated
 *   window.getCurrentYearSafe alias is NOT used here.
 *
 * =============================================================================
 */

(function () {
    'use strict';

    function _getSettlementQueries() { return window.SettlementQueries; }
    function _getFeatureQueries()    { return window.SettlementFeatureQueries; }
    function _getFeatureRules()      { return window.SettlementFeatureRules; }
    function _getCommit()            { return window.SettlementCommandCommit; }

    function _failure(code, details) {
        return { success: false, code: code, details: details || {} };
    }

    function _copyWith(source, overrides) {
        var copy = {};
        for (var key in source) {
            if (!Object.prototype.hasOwnProperty.call(source, key)) continue;
            copy[key] = source[key];
        }
        for (var overrideKey in overrides) {
            if (!Object.prototype.hasOwnProperty.call(overrides, overrideKey)) continue;
            copy[overrideKey] = overrides[overrideKey];
        }
        return copy;
    }

    function _currentYear() {
        if (typeof window.getCurrentYear !== 'function') {
            throw new Error(
                'settlement-feature-commands.js requires time.js (getCurrentYear).'
            );
        }
        return window.getCurrentYear();
    }

    // Ends every open appointment at a facility. Anyone who only started this
    // year never served a full term, so their record is dropped.
    function _closeStaff(staff, featureId, year) {
        return (Array.isArray(staff) ? staff : []).reduce(function (result, record) {
            if (record.featureId !== featureId || typeof record.endYear === 'number') {
                result.push(record);
            } else if (record.startYear < year) {
                result.push(_copyWith(record, { endYear: year - 1 }));
            }
            return result;
        }, []);
    }

    function assignStaff(locationId, featureId, input) {
        var settlement = _getSettlementQueries().getSettlementData(locationId);
        if (!settlement) return _failure('SETTLEMENT_NOT_FOUND', { locationId: locationId });
        var feature = _getFeatureQueries().getFeatureById(featureId);
        if (!feature || !feature.staffRoles || (settlement.featureIds || []).indexOf(featureId) === -1) {
            return _failure('NOT_A_STAFFED_FACILITY', { featureId: featureId });
        }
        input = input || {};
        var title = String(input.title || '').trim();
        var wage = Number(input.annualWage);
        if (!input.characterId || !window.getCharacterById(input.characterId)) {
            return _failure('CHARACTER_NOT_FOUND', {});
        }
        if (!title) return _failure('TITLE_REQUIRED', {});
        if (!isFinite(wage) || wage < 0) return _failure('INVALID_WAGE', {});
        var year = _currentYear();
        var staff = Array.isArray(settlement.facilityStaff) ? settlement.facilityStaff : [];
        var duplicate = staff.some(function (record) {
            return record.featureId === featureId && record.characterId === input.characterId
                && typeof record.endYear !== 'number';
        });
        if (duplicate) return _failure('ALREADY_ON_STAFF', {});
        var record = {
            id: 'staff_' + Date.now().toString(36) + '_' + Math.random().toString(36).slice(2, 7),
            featureId: featureId,
            characterId: input.characterId,
            title: title,
            annualWage: wage,
            startYear: year,
            endYear: null
        };
        _getCommit().commit(locationId,
            _copyWith(settlement, { facilityStaff: staff.concat([record]) }),
            { type: 'facilityStaffAssigned', featureId: featureId, characterId: input.characterId, year: year });
        return { success: true, record: record };
    }

    function endStaff(locationId, staffId) {
        var settlement = _getSettlementQueries().getSettlementData(locationId);
        if (!settlement) return _failure('SETTLEMENT_NOT_FOUND', { locationId: locationId });
        var year = _currentYear();
        var found = false;
        var staff = (settlement.facilityStaff || []).reduce(function (result, record) {
            if (record.id !== staffId) {
                result.push(record);
            } else {
                found = true;
                if (record.startYear < year) result.push(_copyWith(record, { endYear: year - 1 }));
            }
            return result;
        }, []);
        if (!found) return _failure('STAFF_NOT_FOUND', {});
        _getCommit().commit(locationId, _copyWith(settlement, { facilityStaff: staff }),
            { type: 'facilityStaffEnded', staffId: staffId, year: year });
        return { success: true };
    }

    function buildFeature(locationId, featureId) {
        var settlement = _getSettlementQueries().getSettlementData(locationId);
        if (!settlement) {
            return _failure('SETTLEMENT_NOT_FOUND', { locationId: locationId });
        }

        var feature = _getFeatureQueries().getFeatureById(featureId);
        if (!feature) {
            return _failure('UNKNOWN_FEATURE', { featureId: featureId });
        }

        var currentFeatureIds = settlement.featureIds || [];

        var evaluation = _getFeatureRules().evaluatePurchase({
            featureId: featureId,
            currentFeatureIds: currentFeatureIds,
            wealth: settlement.wealth,
            allowFinancing: true
        });

        if (!evaluation.allowed) {
            return _failure('PURCHASE_REJECTED', {
                featureId: featureId,
                reasons: evaluation.reasons
            });
        }

        var cost = feature.cost;
        var wealthBefore = settlement.wealth;
        var wealthAfter = wealthBefore - cost;
        var debtDelta = 0;
        var debtBefore = settlement.totalDebt;
        var debtAfter = debtBefore;

        if (wealthAfter < 0 && wealthBefore >= 0) {
            debtDelta = -wealthAfter;
            debtAfter = debtBefore + debtDelta;
            wealthAfter += debtDelta;
        } else if (wealthAfter < 0 && wealthBefore < 0) {
            debtDelta = cost;
            debtAfter = debtBefore + debtDelta;
            // Borrowing offsets the purchase outflow. Preserve the
            // pre-existing negative treasury balance rather than charging
            // the same purchase to wealth and debt simultaneously.
            wealthAfter += debtDelta;
        }

        var candidateFeatureIds = currentFeatureIds.slice();
        candidateFeatureIds.push(feature.id);
        var featureHistory = Array.isArray(settlement.featureHistory)
            ? settlement.featureHistory.slice() : [];
        var builtYear = _currentYear();
        featureHistory.push({ featureId: feature.id, action: 'built', year: builtYear });

        var candidate = _copyWith(settlement, {
            featureIds: candidateFeatureIds,
            featureHistory: featureHistory,
            wealth: wealthAfter,
            totalDebt: debtAfter
        });

        var publishedEvent = _getCommit().commit(locationId, candidate, {
            type: 'featureBuilt',
            featureId: feature.id,
            year: builtYear,
            cost: cost,
            wealthAfter: wealthAfter,
            debtDelta: debtDelta
        });

        return {
            success: true,
            locationId: locationId,
            featureId: feature.id,
            featureName: feature.name,
            cost: cost,
            wealthBefore: wealthBefore,
            wealthAfter: wealthAfter,
            debtBefore: debtBefore,
            debtAfter: debtAfter,
            debtDelta: debtDelta,
            event: publishedEvent
        };
    }

    function removeFeature(locationId, featureId) {
        var settlement = _getSettlementQueries().getSettlementData(locationId);
        if (!settlement) {
            return _failure('SETTLEMENT_NOT_FOUND', { locationId: locationId });
        }

        var currentFeatureIds = settlement.featureIds || [];

        var evaluation = _getFeatureRules().evaluateRemoval({
            featureId: featureId,
            currentFeatureIds: currentFeatureIds
        });

        if (!evaluation.allowed) {
            return _failure('REMOVAL_REJECTED', {
                featureId: featureId,
                reasons: evaluation.reasons
            });
        }

        var feature = evaluation.feature;
        var refund = feature.cost;

        var candidateFeatureIds = [];
        for (var i = 0; i < currentFeatureIds.length; i++) {
            if (currentFeatureIds[i] !== feature.id) {
                candidateFeatureIds.push(currentFeatureIds[i]);
            }
        }

        var wealthBefore = settlement.wealth;
        var wealthAfter = wealthBefore + refund;

        var featureHistory = Array.isArray(settlement.featureHistory)
            ? settlement.featureHistory.slice() : [];
        featureHistory.push({ featureId: feature.id, action: 'removed', year: _currentYear() });
        var candidate = _copyWith(settlement, {
            featureIds: candidateFeatureIds,
            featureHistory: featureHistory,
            facilityStaff: _closeStaff(settlement.facilityStaff, feature.id, _currentYear()),
            wealth: wealthAfter
        });

        var publishedEvent = _getCommit().commit(locationId, candidate, {
            type: 'featureRemoved',
            featureId: feature.id,
            refund: refund,
            wealthAfter: wealthAfter
        });

        return {
            success: true,
            locationId: locationId,
            featureId: feature.id,
            featureName: feature.name,
            refund: refund,
            wealthBefore: wealthBefore,
            wealthAfter: wealthAfter,
            event: publishedEvent
        };
    }

    function demolishFeature(locationId, featureId, options) {
        options = options || {};

        var settlement = _getSettlementQueries().getSettlementData(locationId);
        if (!settlement) {
            return _failure('SETTLEMENT_NOT_FOUND', { locationId: locationId });
        }

        var currentFeatureIds = settlement.featureIds || [];

        var evaluation = _getFeatureRules().evaluateRemoval({
            featureId: featureId,
            currentFeatureIds: currentFeatureIds
        });

        if (!evaluation.allowed) {
            return _failure('DEMOLITION_REJECTED', {
                featureId: featureId,
                reasons: evaluation.reasons
            });
        }

        var feature = evaluation.feature;

        var candidateFeatureIds = [];
        for (var i = 0; i < currentFeatureIds.length; i++) {
            if (currentFeatureIds[i] !== feature.id) {
                candidateFeatureIds.push(currentFeatureIds[i]);
            }
        }

        var worldYear = (typeof options.year === 'number' && isFinite(options.year))
            ? options.year : _currentYear();
        var featureHistory = Array.isArray(settlement.featureHistory)
            ? settlement.featureHistory.slice() : [];
        featureHistory.push({ featureId: feature.id, action: 'demolished', year: worldYear });

        var historyRecord = {
            featureId: feature.id,
            featureName: feature.name,
            category: feature.category,
            demolishedYear: worldYear,
            demolishedReason: typeof options.reason === 'string' && options.reason.length > 0
                ? options.reason
                : 'Demolished',
            recordedAt: Date.now()
        };

        var currentHistory = settlement.demolitionHistory || [];
        var candidateHistory = currentHistory.slice();
        candidateHistory.push(historyRecord);

        var candidate = _copyWith(settlement, {
            featureIds: candidateFeatureIds,
            featureHistory: featureHistory,
            facilityStaff: _closeStaff(settlement.facilityStaff, feature.id, worldYear),
            demolitionHistory: candidateHistory
        });

        var publishedEvent = _getCommit().commit(locationId, candidate, {
            type: 'featureDemolished',
            featureId: feature.id,
            featureName: feature.name,
            demolishedYear: worldYear,
            year: worldYear
        });

        return {
            success: true,
            locationId: locationId,
            featureId: feature.id,
            featureName: feature.name,
            demolishedYear: worldYear,
            event: publishedEvent
        };
    }

    window.SettlementFeatureCommands = Object.freeze({
        assignStaff: assignStaff,
        endStaff: endStaff,
        buildFeature: buildFeature,
        removeFeature: removeFeature,
        demolishFeature: demolishFeature
    });

})();
