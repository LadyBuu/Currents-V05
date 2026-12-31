/**
 * =============================================================================
 * STILL WATERS - SETTLEMENT WEALTH COMMANDS
 * js/settlement/settlement-wealth-commands.js
 * =============================================================================
 *
 * WEALTH MUTATION COMMANDS.
 *
 * This file contains commands that change a settlement's canonical
 * wealth balance:
 *   - adjustWealth : apply a signed delta to wealth
 *
 * Under the frozen Debt Contract (§18), wealth and totalDebt are
 * independent canonical balances. This module changes only wealth. It
 * does NOT touch totalDebt, and it does NOT derive debt from negative
 * wealth. A caller that needs to change both must do so through a
 * command that owns both fields (e.g. SettlementDebtCommands.repayDebt).
 *
 * The command is one logical transaction:
 *
 *   read canonical
 *     ↓
 *   validate delta
 *     ↓
 *   build candidate
 *     ↓
 *   commit candidate        (SettlementCommandCommit.commit)
 *     ↓
 *   return structured result
 *
 * The commit helper owns the write / rebuild / persist / publish
 * sequence. This module does not reimplement any part of it.
 *
 * Contract reference: Settlement Architecture Contracts §5 (Missing-Value
 * Semantics), §12 (Command Contract), §13 (Persistence Contract), §14
 * (Notification Contract), §18 (Debt Contract), §32 (Completion
 * Standard).
 *
 * Notes:
 *   - The delta may be any finite number: positive to add, negative to
 *     subtract.
 *   - The command does NOT clamp wealth at zero. Negative wealth is
 *     legitimate under §18.
 *   - The `reason` field is optional and is used only for the published
 *     event payload. It is not stored on the settlement record. If a
 *     persistent audit trail of wealth changes is required, that is a
 *     separate command and a separate storage decision.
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

    function _getCommit() {
        return window.SettlementCommandCommit;
    }

    // =========================================================================
    // 2. HELPERS
    // =========================================================================

    function _failure(code, details) {
        return {
            success: false,
            code: code,
            details: details || {}
        };
    }

    function _copyWith(source, overrides) {
        var copy = {};
        for (var key in source) {
            if (!Object.prototype.hasOwnProperty.call(source, key)) continue;
            copy[key] = key === 'financialLedger' && Array.isArray(source[key])
                ? source[key].map(function (entry) {
                    return entry && typeof entry === 'object'
                        ? Object.assign({}, entry) : entry;
                })
                : source[key];
        }
        for (var overrideKey in overrides) {
            if (!Object.prototype.hasOwnProperty.call(overrides, overrideKey)) continue;
            copy[overrideKey] = overrides[overrideKey];
        }
        return copy;
    }

    function _isFiniteNumber(value) {
        return typeof value === 'number' && isFinite(value);
    }

    function _resolveYear(options) {
        if (options && options.year !== undefined && options.year !== null) {
            if (!_isFiniteNumber(options.year) || Math.floor(options.year) !== options.year) return null;
            if (typeof window.isValidYear === 'function' && window.isValidYear(options.year) !== true) return null;
            return options.year;
        }
        return typeof window.getCurrentYear === 'function' ? window.getCurrentYear() : null;
    }

    // =========================================================================
    // 3. ADJUST WEALTH
    // =========================================================================

    /**
     * Applies a signed delta to the settlement's wealth.
     *
     * @param {string} locationId
     * @param {number} delta
     * @param {Object} [options]
     * @param {string} [options.reason]   descriptive label for the event
     * @returns {Object} structured result
     */
    function adjustWealth(locationId, delta, options) {
        options = options || {};

        if (!_isFiniteNumber(delta)) {
            return _failure('INVALID_DELTA', {
                expected: 'finite number',
                actual: typeof delta
            });
        }

        var settlement = _getSettlementQueries().getSettlementData(locationId);
        if (!settlement) {
            return _failure('SETTLEMENT_NOT_FOUND', { locationId: locationId });
        }

        if (!_isFiniteNumber(settlement.wealth)) {
            return _failure('INVALID_CURRENT_WEALTH', {
                actual: settlement.wealth
            });
        }

        var year = _resolveYear(options);
        if (year === null) return _failure('INVALID_YEAR', { year: options.year });
        var wealthBefore = settlement.wealth;
        var debtBefore = _isFiniteNumber(settlement.totalDebt) ? settlement.totalDebt : 0;
        var sourceKey = typeof options.sourceKey === 'string' && options.sourceKey
            ? options.sourceKey : null;
        var effectiveDelta = delta;
        var candidate = _copyWith(settlement, {});
        if (sourceKey) {
            var matches = (Array.isArray(candidate.financialLedger) ? candidate.financialLedger : [])
                .filter(function (event) {
                    return event && (event.sourceKey === sourceKey ||
                        (!event.sourceKey && options.legacyReasonPrefix &&
                         event.type === 'wealth_adjustment' && event.year === year &&
                         typeof event.reason === 'string' &&
                         event.reason.indexOf(options.legacyReasonPrefix) === 0));
                });
            if (matches.length > 1) {
                return _failure('AMBIGUOUS_SOURCE_KEY', {
                    sourceKey: sourceKey,
                    reason: 'Multiple settlement financial events match this annual operation.'
                });
            }
            if (matches.length === 1) {
                var prior = matches[0];
                if (prior.year !== year) {
                    return _failure('SOURCE_KEY_YEAR_MISMATCH', { sourceKey: sourceKey, year: prior.year });
                }
                if (!prior.sourceKey) prior.sourceKey = sourceKey;
                var previousOutcome = _isFiniteNumber(prior.reconciledWealthDelta)
                    ? prior.reconciledWealthDelta : prior.wealthDelta;
                if (!_isFiniteNumber(previousOutcome)) {
                    return _failure('INVALID_PRIOR_SOURCE_OUTCOME', { sourceKey: sourceKey });
                }
                effectiveDelta = delta - previousOutcome;
            }
        }
        var wealthAfter = wealthBefore + effectiveDelta;
        candidate.wealth = wealthAfter;
        var history = window.SettlementFinancialHistory;
        if (!history || typeof history.record !== 'function') {
            return _failure('FINANCIAL_HISTORY_UNAVAILABLE', {});
        }
        var ledgerResult = history.record(candidate, year, effectiveDelta, 0, {
            type: 'wealth_adjustment',
            reason: typeof options.reason === 'string' ? options.reason : null,
            sourceKey: sourceKey,
            reconciledWealthDelta: sourceKey ? delta : undefined
        }, { wealth: wealthBefore, debt: debtBefore });
        if (!ledgerResult || ledgerResult.success !== true) {
            return _failure('FINANCIAL_HISTORY_FAILED', { result: ledgerResult || null });
        }

        var eventPayload = {
            type: 'wealthAdjusted',
            year: year,
            delta: effectiveDelta,
            wealthBefore: wealthBefore,
            wealthAfter: wealthAfter
        };

        if (typeof options.reason === 'string' && options.reason.length > 0) {
            eventPayload.reason = options.reason;
        }

        var publishedEvent = _getCommit().commit(locationId, candidate, eventPayload);

        return {
            success: true,
            locationId: locationId,
            wealthBefore: wealthBefore,
            wealthAfter: wealthAfter,
            delta: effectiveDelta,
            requestedOutcome: sourceKey ? delta : undefined,
            sourceKey: sourceKey,
            event: publishedEvent
        };
    }

    /**
     * Replaces one dated wealth outcome with a corrected target amount.
     * Unlike adjustWealth without a source key, targetDelta is the complete
     * signed outcome for this source/year, not an additional delta.
     */
    function reconcileWealth(locationId, sourceKey, targetDelta, options) {
        if (typeof sourceKey !== 'string' || !sourceKey) {
            return _failure('INVALID_SOURCE_KEY', { sourceKey: sourceKey });
        }
        if (!_isFiniteNumber(targetDelta)) {
            return _failure('INVALID_DELTA', { expected: 'finite target outcome' });
        }
        var settings = Object.assign({}, options || {}, { sourceKey: sourceKey });
        return adjustWealth(locationId, targetDelta, settings);
    }

    function establishFinancialBaseline(locationId, year) {
        var effectiveYear = _resolveYear({ year: year });
        if (effectiveYear === null) return _failure('INVALID_YEAR', { year: year });
        var settlement = _getSettlementQueries().getSettlementData(locationId);
        if (!settlement) return _failure('SETTLEMENT_NOT_FOUND', { locationId: locationId });
        if (!_isFiniteNumber(settlement.wealth) || !_isFiniteNumber(settlement.totalDebt)) {
            return _failure('INVALID_OPENING_BALANCE', {
                wealth: settlement.wealth, debt: settlement.totalDebt
            });
        }
        var history = window.SettlementFinancialHistory;
        if (!history || typeof history.establishBaseline !== 'function') {
            return _failure('FINANCIAL_HISTORY_UNAVAILABLE', {});
        }
        var candidate = _copyWith(settlement, {});
        var result = history.establishBaseline(candidate, effectiveYear, {
            wealth: settlement.wealth,
            debt: settlement.totalDebt
        });
        if (!result || result.success !== true) {
            return _failure(result && result.code || 'BASELINE_FAILED', {});
        }
        var publishedEvent = _getCommit().commit(locationId, candidate, {
            type: 'settlementFinancialBaselineEstablished',
            year: effectiveYear,
            wealth: settlement.wealth,
            debt: settlement.totalDebt
        });
        return {
            success: true,
            locationId: locationId,
            year: effectiveYear,
            wealth: settlement.wealth,
            debt: settlement.totalDebt,
            event: publishedEvent
        };
    }

    // =========================================================================
    // 4. EXPORTS
    // =========================================================================

    window.SettlementWealthCommands = Object.freeze({
        adjustWealth: adjustWealth,
        reconcileWealth: reconcileWealth,
        establishFinancialBaseline: establishFinancialBaseline
    });

})();
