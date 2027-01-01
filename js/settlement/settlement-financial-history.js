/**
 * Dated settlement treasury and debt ledger.
 *
 * The opening balance is established at the start of the first tracked
 * year. Earlier years remain unknown; later backdated events adjust the
 * opening balance once and are marked as incorporated.
 */
(function () {
    'use strict';

    function finite(value) {
        return typeof value === 'number' && isFinite(value);
    }

    function record(settlement, year, wealthDelta, debtDelta, metadata, opening) {
        if (!settlement || typeof settlement !== 'object'
            || !finite(year) || Math.floor(year) !== year
            || !finite(wealthDelta) || !finite(debtDelta)) {
            return { success: false, code: 'INVALID_FINANCIAL_EVENT' };
        }
        opening = opening || {};
        if (!finite(settlement.financialLedgerStartYear)
            || !finite(settlement.financialLedgerOpeningWealth)
            || !finite(settlement.financialLedgerOpeningDebt)) {
            if (!finite(opening.wealth) || !finite(opening.debt)) {
                return { success: false, code: 'INVALID_OPENING_BALANCE' };
            }
            settlement.financialLedgerStartYear = year;
            settlement.financialLedgerOpeningWealth = opening.wealth;
            settlement.financialLedgerOpeningDebt = opening.debt;
        }
        if (!Array.isArray(settlement.financialLedger)) settlement.financialLedger = [];
        var sourceKey = metadata && typeof metadata.sourceKey === 'string' && metadata.sourceKey
            ? metadata.sourceKey : null;
        if (sourceKey) {
            var keyed = settlement.financialLedger.filter(function (event) {
                return event && event.sourceKey === sourceKey;
            });
            if (keyed.length > 1) {
                return { success: false, code: 'AMBIGUOUS_SOURCE_KEY',
                    reason: 'Multiple settlement financial events use the same source key.' };
            }
            if (keyed.length === 1) {
                var existing = keyed[0];
                if (existing.year !== year) {
                    return { success: false, code: 'SOURCE_KEY_YEAR_MISMATCH',
                        reason: 'A settlement financial source key cannot be moved to another year.' };
                }
                var targetDelta = metadata && finite(metadata.reconciledWealthDelta)
                    ? metadata.reconciledWealthDelta : wealthDelta;
                var targetDebtDelta = metadata && finite(metadata.reconciledDebtDelta)
                    ? metadata.reconciledDebtDelta : debtDelta;
                var previousDelta = finite(existing.reconciledWealthDelta)
                    ? existing.reconciledWealthDelta : existing.wealthDelta;
                var previousDebtDelta = finite(existing.reconciledDebtDelta)
                    ? existing.reconciledDebtDelta : existing.debtDelta;
                var correction = targetDelta - previousDelta;
                var debtCorrection = targetDebtDelta - previousDebtDelta;
                if (existing.includedInOpeningBalance === true) {
                    settlement.financialLedgerOpeningWealth += correction;
                    settlement.financialLedgerOpeningDebt += debtCorrection;
                }
                existing.wealthDelta = targetDelta;
                existing.reconciledWealthDelta = targetDelta;
                existing.debtDelta = targetDebtDelta;
                existing.reconciledDebtDelta = targetDebtDelta;
                if (metadata && typeof metadata === 'object') {
                    Object.keys(metadata).forEach(function (key) {
                        if (key !== 'sourceKey' && key !== 'reconciledWealthDelta' && key !== 'reconciledDebtDelta') {
                            existing[key] = metadata[key];
                        }
                    });
                }
                return { success: true, event: existing, reconciled: true, correction: correction };
            }
        }
        var incorporated = year < settlement.financialLedgerStartYear;
        if (incorporated) {
            settlement.financialLedgerOpeningWealth += wealthDelta;
            settlement.financialLedgerOpeningDebt += debtDelta;
        }
        var sequence = finite(settlement.financialLedgerNextSequence)
            ? settlement.financialLedgerNextSequence : 0;
        if (!finite(settlement.financialLedgerNextSequence)) {
            settlement.financialLedger.forEach(function (event) {
                if (event && finite(event.sequence)) sequence = Math.max(sequence, event.sequence + 1);
            });
        }
        settlement.financialLedgerNextSequence = sequence + 1;
        var event = {
            id: 'settlement-finance-' + sequence,
            sequence: sequence,
            year: year,
            wealthDelta: wealthDelta,
            debtDelta: debtDelta,
            includedInOpeningBalance: incorporated,
            timestamp: Date.now()
        };
        if (metadata && typeof metadata === 'object') {
            Object.keys(metadata).forEach(function (key) {
                if (key !== 'id' && key !== 'sequence' && key !== 'year'
                    && key !== 'wealthDelta' && key !== 'debtDelta'
                    && key !== 'includedInOpeningBalance') event[key] = metadata[key];
            });
            if (sourceKey && !finite(event.reconciledWealthDelta)) {
                event.reconciledWealthDelta = finite(metadata.reconciledWealthDelta)
                    ? metadata.reconciledWealthDelta : wealthDelta;
            }
        }
        settlement.financialLedger.push(event);
        return { success: true, event: event };
    }

    function establishBaseline(settlement, year, balances) {
        if (!settlement || typeof settlement !== 'object' || !finite(year)
            || Math.floor(year) !== year || !balances
            || !finite(balances.wealth) || !finite(balances.debt)) {
            return { success: false, code: 'INVALID_FINANCIAL_BASELINE' };
        }
        if (finite(settlement.financialLedgerStartYear)
            || finite(settlement.financialLedgerOpeningWealth)
            || finite(settlement.financialLedgerOpeningDebt)
            || (Array.isArray(settlement.financialLedger) && settlement.financialLedger.length)) {
            return { success: false, code: 'BASELINE_ALREADY_EXISTS' };
        }
        settlement.financialLedgerStartYear = year;
        settlement.financialLedgerOpeningWealth = balances.wealth;
        settlement.financialLedgerOpeningDebt = balances.debt;
        settlement.financialLedgerNextSequence = 0;
        settlement.financialLedger = [];
        return { success: true, year: year, wealth: balances.wealth, debt: balances.debt };
    }

    function getAtYear(settlement, year) {
        if (!settlement || !finite(year) || Math.floor(year) !== year
            || !finite(settlement.financialLedgerStartYear)
            || !finite(settlement.financialLedgerOpeningWealth)
            || !finite(settlement.financialLedgerOpeningDebt)
            || !Array.isArray(settlement.financialLedger)) {
            return { known: false, year: year, wealth: null, debt: null, reason: 'No dated settlement financial baseline exists' };
        }
        if (year < settlement.financialLedgerStartYear) {
            return {
                known: false, year: year, wealth: null, debt: null,
                baselineYear: settlement.financialLedgerStartYear,
                reason: 'The settlement ledger does not establish balances before its baseline year'
            };
        }
        var wealth = settlement.financialLedgerOpeningWealth;
        var debt = settlement.financialLedgerOpeningDebt;
        var events = settlement.financialLedger.slice().sort(function (a, b) {
            return a.year - b.year || (a.sequence || 0) - (b.sequence || 0);
        });
        events.forEach(function (event) {
            if (!event || event.includedInOpeningBalance === true || event.year > year) return;

            // Dependent debt operations are replayed from the opening balance,
            // not treated as frozen deltas calculated against a later balance.
            if (event.type === 'debt_repayment' && finite(event.requestedAmount)) {
                var repayment = Math.min(Math.max(0, debt), Math.max(0, event.requestedAmount));
                debt -= repayment;
                wealth -= repayment;
                return;
            }
            if (event.type === 'debt_adjustment' && finite(event.requestedDelta)) {
                var adjustedDebt = Math.max(0, debt + event.requestedDelta);
                debt = adjustedDebt;
                return;
            }
            if (event.type === 'debt_interest' && finite(event.interestRate)) {
                // Match SettlementFinanceDefinitions.calculateAnnualInterest:
                // annual interest is floored to whole currency units.
                var interest = Math.floor(
                    Math.max(0, debt) * Math.max(0, event.interestRate)
                );
                debt += interest;
                wealth -= interest;
                return;
            }

            // Legacy events without replay inputs retain their recorded result.
            if (finite(event.wealthDelta)) wealth += event.wealthDelta;
            if (finite(event.debtDelta)) debt += event.debtDelta;
        });
        return {
            known: true, year: year, wealth: wealth, debt: debt,
            baselineYear: settlement.financialLedgerStartYear
        };
    }

    window.SettlementFinancialHistory = Object.freeze({
        record: record,
        establishBaseline: establishBaseline,
        getAtYear: getAtYear
    });
})();
