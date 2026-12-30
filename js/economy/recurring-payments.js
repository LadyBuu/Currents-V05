/* Recurring and one-off transfers between characters and households.
 * Transfers move existing balances; they are never income or profit.
 */
(function (root) {
    'use strict';
    var w = root.window || root;
    var PAYMENTS = 'recurringPayments';
    var TRANSFERS = 'financialTransfers';

    function data() {
        if (!w.masterData || !w.masterData.data) throw new Error('Master data is not loaded.');
        return w.masterData.data;
    }
    function list(key) {
        var d = data();
        if (!Array.isArray(d[key])) d[key] = [];
        return d[key];
    }
    function clone(value) { return value == null ? value : JSON.parse(JSON.stringify(value)); }
    function id(prefix) {
        if (typeof w.generateId === 'function') return w.generateId(prefix);
        return prefix + '_' + Date.now().toString(36) + '_' + Math.random().toString(36).slice(2, 9);
    }
    function ok(extra) { return Object.assign({ success: true }, extra || {}); }
    function fail(code, reason) { return { success: false, code: code || 'INVALID_INPUT', reason: reason || code }; }
    function round(value) { return Math.round((value + Number.EPSILON) * 100) / 100; }
    function currency(value) {
        return w.Currency ? w.Currency.normalize(value) : (String(value || 'G').trim().toUpperCase() === 'G' ? 'G' : null);
    }
    function validDate(value) {
        if (typeof value !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(value)) return false;
        var date = new Date(value + 'T00:00:00.000Z');
        return !isNaN(date.getTime()) && date.toISOString().slice(0, 10) === value;
    }
    function currentDate() {
        if (typeof w.getCurrentDateISO === 'function') {
            var current = w.getCurrentDateISO();
            if (validDate(current)) return current;
        }
        var year = typeof w.getCurrentYear === 'function' ? w.getCurrentYear() : new Date().getUTCFullYear();
        return String(year).padStart(4, '0') + '-01-01';
    }
    function currentYear() {
        return typeof w.getCurrentYear === 'function' ? w.getCurrentYear() : new Date().getUTCFullYear();
    }
    function addPeriod(dateString, frequency, anchorDay) {
        var date = new Date(dateString + 'T00:00:00.000Z');
        if (frequency === 'weekly') date.setUTCDate(date.getUTCDate() + 7);
        else if (frequency === 'monthly') {
            var day = anchorDay || date.getUTCDate();
            date.setUTCDate(1);
            date.setUTCMonth(date.getUTCMonth() + 1);
            var last = new Date(Date.UTC(date.getUTCFullYear(), date.getUTCMonth() + 1, 0)).getUTCDate();
            date.setUTCDate(Math.min(day, last));
        } else if (frequency === 'annual') {
            var month = date.getUTCMonth(), year = date.getUTCFullYear(), dayOfMonth = anchorDay || date.getUTCDate();
            date.setUTCDate(1);
            date.setUTCFullYear(year + 1);
            date.setUTCMonth(month);
            var lastDay = new Date(Date.UTC(year + 1, month + 1, 0)).getUTCDate();
            date.setUTCDate(Math.min(dayOfMonth, lastDay));
        } else return null;
        return date.toISOString().slice(0, 10);
    }
    function characterRecord(characterId) {
        var state = w.CharacterState;
        return state && typeof state.getLiveCharacterForMutation === 'function'
            ? state.getLiveCharacterForMutation(characterId) : null;
    }
    function householdRecord(householdId) {
        var state = w.HouseholdState;
        return state && state._internal && typeof state._internal.getHouseholdRecord === 'function'
            ? state._internal.getHouseholdRecord(householdId) : null;
    }
    function party(type, partyId) {
        if (type === 'character') {
            var c = characterRecord(partyId);
            return c ? { type: type, id: partyId, record: c } : null;
        }
        if (type === 'household') {
            var h = householdRecord(partyId);
            return h ? { type: type, id: partyId, record: h } : null;
        }
        return null;
    }
    function accounts() { return list('characterBankAccounts'); }
    function accountFor(accountId, partyRef) {
        if (!accountId) return null;
        if (!partyRef || partyRef.type !== 'character') return null;
        return accounts().filter(function (account) {
            return account && account.id === accountId &&
                account.characterId === partyRef.id && account.status !== 'closed';
        })[0] || null;
    }
    function characterCurrency(characterId) {
        var all = accounts().filter(function (a) { return a && a.characterId === characterId; });
        return 'G';
    }
    function partyCurrency(partyRef) {
        return 'G';
    }
    function balanceTarget(partyRef, accountId) {
        if (accountId) {
            var account = accountFor(accountId, partyRef);
            if (!account) return null;
            return { object: account, field: 'balance', account: account };
        }
        return { object: partyRef.record, field: 'wealth', account: null };
    }
    function transferIdExists(transferId) {
        return list(TRANSFERS).some(function (t) { return t && t.id === transferId; });
    }
    function resolveTransfer(input) {
        input = input || {};
        var payer = party(input.payerType, input.payerId);
        var recipient = party(input.recipientType, input.recipientId);
        if (!payer) return { error: fail('PAYER_NOT_FOUND', 'Payer not found or unsupported.') };
        if (!recipient) return { error: fail('RECIPIENT_NOT_FOUND', 'Recipient not found or unsupported.') };
        if (payer.type === recipient.type && payer.id === recipient.id) {
            return { error: fail('SAME_PARTY', 'A transfer must have two different parties.') };
        }
        var datePaid = input.datePaid || currentDate();
        if (!validDate(datePaid)) return { error: fail('INVALID_DATE', 'Transfer date must use YYYY-MM-DD.') };
        var dateYear = Number(datePaid.slice(0, 4));
        if (input.year !== null && input.year !== undefined && Number(input.year) !== dateYear) {
            return { error: fail('YEAR_MISMATCH', 'The transfer year must match the year in datePaid.') };
        }
        if (payer.type === 'character' && payer.record.isDeceased === true &&
            (payer.record.deathYear == null || Number(payer.record.deathYear) < Number(datePaid.slice(0, 4)))) {
            return { error: fail('DECEASED_PAYER', 'A deceased character cannot make a transfer after death.') };
        }
        if (recipient.type === 'character' && recipient.record.isDeceased === true &&
            (recipient.record.deathYear == null || Number(recipient.record.deathYear) < Number(datePaid.slice(0, 4)))) {
            return { error: fail('DECEASED_RECIPIENT', 'A deceased character cannot receive a transfer after death.') };
        }
        var source = balanceTarget(payer, input.sourceAccountId || input.fromAccountId);
        var destination = balanceTarget(recipient, input.destinationAccountId || input.toAccountId);
        if (!source) return { error: fail('INVALID_SOURCE_ACCOUNT', 'Source account does not belong to the payer or is closed.') };
        if (!destination) return { error: fail('INVALID_DESTINATION_ACCOUNT', 'Destination account does not belong to the recipient or is closed.') };
        if (source.account && destination.account && source.account.id === destination.account.id) {
            return { error: fail('SAME_ACCOUNT', 'Source and destination accounts must be different.') };
        }
        var cur = currency(input.currency || (source.account && source.account.currency) ||
            (destination.account && destination.account.currency) || partyCurrency(payer) || partyCurrency(recipient));
        if (!cur) return { error: fail('INVALID_CURRENCY', 'Only G is supported.') };
        if (partyCurrency(payer) !== cur || partyCurrency(recipient) !== cur) {
            return { error: fail('CURRENCY_MISMATCH', 'Both parties must use the transfer currency. Currency conversion is not supported.') };
        }
        if ((source.account && currency(source.account.currency) !== cur) ||
            (destination.account && currency(destination.account.currency) !== cur)) {
            return { error: fail('CURRENCY_MISMATCH', 'Selected accounts must use the transfer currency.') };
        }
        var amount = Number(input.amount);
        if (!Number.isFinite(amount) || amount <= 0) return { error: fail('INVALID_AMOUNT', 'Transfer amount must be greater than zero.') };
        amount = round(amount);
        if (amount <= 0) return { error: fail('INVALID_AMOUNT', 'Transfer amount must be at least one cent.') };
        return {
            payer: payer, recipient: recipient, source: source, destination: destination,
            amount: amount, currency: cur, datePaid: datePaid,
            year: dateYear,
            category: String(input.category || 'other').trim() || 'other',
            description: String(input.description || '').trim(),
            recurringPaymentId: input.recurringPaymentId || null,
            occurrenceKey: input.occurrenceKey || null,
            transferType: 'transfer'
        };
    }
    function publishTransfer(transfer) {
        var characterState = w.CharacterState;
        var hasCharacterParty = transfer.payerType === 'character' || transfer.recipientType === 'character';
        if (hasCharacterParty && characterState && typeof characterState._transactionFlushChanges === 'function') {
            characterState._transactionFlushChanges();
        }
        var householdIds = [];
        [transfer.payer, transfer.recipient].forEach(function (p) {
            if (p.type === 'household' && householdIds.indexOf(p.id) === -1) householdIds.push(p.id);
        });
        if (w.HouseholdCommands && typeof w.HouseholdCommands.commitTransactionUpdate === 'function') {
            householdIds.forEach(function (hid) {
                var committed = w.HouseholdCommands.commitTransactionUpdate(hid, ['wealth']);
                if (!committed || committed.success !== true) throw new Error(committed && committed.reason || 'Household transfer notification failed.');
            });
        }
        try {
            w.dispatchEvent(new CustomEvent('financialTransferChanged', { detail: { transferId: transfer.id, payer: { type: transfer.payerType, id: transfer.payerId }, recipient: { type: transfer.recipientType, id: transfer.recipientId } } }));
            w.dispatchEvent(new CustomEvent('characterEconomyChanged', { detail: { action: 'transfer', transferId: transfer.id } }));
            w.dispatchEvent(new CustomEvent('wealthChanged', { detail: { action: 'transfer', transferId: transfer.id } }));
        } catch (e) {}
    }
    function commitTransfer(resolved, options) {
        options = options || {};
        var transactionService = w.CrossDomainTransaction;
        if (!transactionService || typeof transactionService.execute !== 'function') {
            return fail('TRANSACTION_UNAVAILABLE', 'CrossDomainTransaction is required for atomic transfers.');
        }
        var sourceBalance = Number(resolved.source.object[resolved.source.field]) || 0;
        var destinationBalance = Number(resolved.destination.object[resolved.destination.field]) || 0;
        var insufficient = sourceBalance + 0.000001 < resolved.amount;
        if (insufficient && options.recordFailure !== true) {
            return fail('INSUFFICIENT_FUNDS', 'Payer has insufficient funds for this transfer.');
        }
        var transfer = {
            id: id('transfer'),
            type: 'transfer',
            recurringPaymentId: resolved.recurringPaymentId,
            occurrenceKey: resolved.occurrenceKey,
            reversalOf: options.reversalOf || null,
            payerType: resolved.payer.type,
            payerId: resolved.payer.id,
            recipientType: resolved.recipient.type,
            recipientId: resolved.recipient.id,
            amount: resolved.amount,
            currency: resolved.currency,
            datePaid: resolved.datePaid,
            year: resolved.year,
            sourceAccountId: resolved.source.account ? resolved.source.account.id : null,
            destinationAccountId: resolved.destination.account ? resolved.destination.account.id : null,
            category: resolved.category,
            description: resolved.description,
            status: insufficient ? 'failed' : 'paid',
            failureReason: insufficient ? 'Insufficient funds.' : null,
            timestamp: Date.now()
        };
        var schedule = options.schedule || null;
        var nextDate = options.nextDate || null;
        var scheduleStatus = options.scheduleStatus || null;
        var snapshot = null;
        var transaction = transactionService.execute({
            id: transfer.id,
            context: { transfer: transfer },
            participants: [{
                name: 'financial-transfer',
                prepare: function () {
                    if (transferIdExists(transfer.id)) return fail('DUPLICATE_ID', 'Transfer ID already exists.');
                    if (options.legacyTransactionId) {
                        var originalLegacy = list('characterFinancialTransactions').filter(function(t) { return t && t.id === options.legacyTransactionId; })[0];
                        if (!originalLegacy || originalLegacy.type !== 'transfer' || originalLegacy.reversedBy) return fail('INVALID_REVERSAL', 'The legacy transfer is missing or already reversed.');
                    } else if (options.reversalOf) {
                        var originalTransfer = list(TRANSFERS).filter(function(t) { return t && t.id === options.reversalOf; })[0];
                        if (!originalTransfer || originalTransfer.status !== 'paid' || originalTransfer.reversedBy) return fail('INVALID_REVERSAL', 'The original transfer is missing, failed or already reversed.');
                    }
                    if (transfer.occurrenceKey && list(TRANSFERS).some(function (t) { return t && t.occurrenceKey === transfer.occurrenceKey; })) {
                        return fail('DUPLICATE_OCCURRENCE', 'This scheduled occurrence has already been recorded.');
                    }
                    if (!insufficient && (Number(resolved.source.object[resolved.source.field]) || 0) + 0.000001 < resolved.amount) {
                        return fail('INSUFFICIENT_FUNDS', 'Payer balance changed before the transfer could commit.');
                    }
                    return { success: true };
                },
                snapshot: function () {
                    snapshot = {
                        sourceBalance: resolved.source.object[resolved.source.field],
                        destinationBalance: resolved.destination.object[resolved.destination.field],
                        sourceHadEconomy: resolved.payer.type === 'household'
                            ? Object.prototype.hasOwnProperty.call(resolved.payer.record, 'economy') : false,
                        sourceHouseholdEconomy: resolved.payer.type === 'household'
                            ? clone(resolved.payer.record.economy) : null,
                        destinationHadEconomy: resolved.recipient.type === 'household'
                            ? Object.prototype.hasOwnProperty.call(resolved.recipient.record, 'economy') : false,
                        destinationHouseholdEconomy: resolved.recipient.type === 'household'
                            ? clone(resolved.recipient.record.economy) : null,
                        transfersLength: list(TRANSFERS).length,
                        originalTransfer: options.reversalOf && !options.legacyTransactionId ? list(TRANSFERS).filter(function(t) { return t && t.id === options.reversalOf; })[0] : null,
                        originalReversedBy: options.reversalOf && !options.legacyTransactionId ? (list(TRANSFERS).filter(function(t) { return t && t.id === options.reversalOf; })[0] || {}).reversedBy : null,
                        originalLegacy: options.legacyTransactionId ? list('characterFinancialTransactions').filter(function(t) { return t && t.id === options.legacyTransactionId; })[0] : null,
                        originalLegacyReversedBy: options.legacyTransactionId ? (list('characterFinancialTransactions').filter(function(t) { return t && t.id === options.legacyTransactionId; })[0] || {}).reversedBy : null,
                        schedule: schedule ? clone(schedule) : null
                    };
                    return snapshot;
                },
                apply: function () {
                    if (!insufficient) {
                        resolved.source.object[resolved.source.field] = round(sourceBalance - resolved.amount);
                        resolved.destination.object[resolved.destination.field] = round(destinationBalance + resolved.amount);
                        var householdEconomy = w.HouseholdEconomy;
                        if (resolved.payer.type === 'household') {
                            if (!householdEconomy || typeof householdEconomy.recordExternalWealthChange !== 'function') {
                                return fail('HOUSEHOLD_LEDGER_UNAVAILABLE', 'Household wealth ledger writer is required for household transfers.');
                            }
                            var payerLedger = householdEconomy.recordExternalWealthChange(
                                resolved.payer.record, resolved.year, -resolved.amount,
                                { transferId: transfer.id, counterpartType: resolved.recipient.type,
                                    counterpartId: resolved.recipient.id, direction: 'outgoing' },
                                sourceBalance
                            );
                            if (!payerLedger || payerLedger.success !== true) return payerLedger || fail('HOUSEHOLD_LEDGER_FAILED', 'Could not record payer household ledger event.');
                        }
                        if (resolved.recipient.type === 'household') {
                            if (!householdEconomy || typeof householdEconomy.recordExternalWealthChange !== 'function') {
                                return fail('HOUSEHOLD_LEDGER_UNAVAILABLE', 'Household wealth ledger writer is required for household transfers.');
                            }
                            var recipientLedger = householdEconomy.recordExternalWealthChange(
                                resolved.recipient.record, resolved.year, resolved.amount,
                                { transferId: transfer.id, counterpartType: resolved.payer.type,
                                    counterpartId: resolved.payer.id, direction: 'incoming' },
                                destinationBalance
                            );
                            if (!recipientLedger || recipientLedger.success !== true) return recipientLedger || fail('HOUSEHOLD_LEDGER_FAILED', 'Could not record recipient household ledger event.');
                        }
                    }
                    list(TRANSFERS).push(transfer);
                    var characterIds = [];
                    if (resolved.payer.type === 'character') characterIds.push(resolved.payer.id);
                    if (resolved.recipient.type === 'character' && characterIds.indexOf(resolved.recipient.id) === -1) characterIds.push(resolved.recipient.id);
                    if (characterIds.length && w.CharacterState && typeof w.CharacterState.notifyTransactionUpdate === 'function') {
                        var notified = w.CharacterState.notifyTransactionUpdate(characterIds);
                        if (!notified || notified.success !== true) return fail('CHARACTER_NOTIFICATION_FAILED', notified && notified.reason || 'Could not stage character financial notifications.');
                    }
                    if (!insufficient && options.legacyTransactionId) {
                        var originalLegacyToReverse = list('characterFinancialTransactions').filter(function(t) { return t && t.id === options.legacyTransactionId; })[0];
                        if (originalLegacyToReverse) originalLegacyToReverse.reversedBy = transfer.id;
                    } else if (!insufficient && options.reversalOf) {
                        var originalToReverse = list(TRANSFERS).filter(function(t) { return t && t.id === options.reversalOf; })[0];
                        if (originalToReverse) originalToReverse.reversedBy = transfer.id;
                    }
                    if (schedule) {
                        schedule.lastProcessedDate = transfer.datePaid;
                        if (insufficient) {
                            schedule.status = 'failed';
                            schedule.lastFailure = transfer.failureReason;
                            schedule.failedDate = transfer.datePaid;
                        } else {
                            schedule.lastPaidDate = transfer.datePaid;
                            schedule.lastFailure = null;
                            schedule.failedDate = null;
                            if (scheduleStatus === 'completed') {
                                schedule.status = 'completed';
                                schedule.nextDueDate = null;
                            } else {
                                schedule.nextDueDate = nextDate;
                                schedule.status = 'active';
                            }
                        }
                        schedule.updatedAt = Date.now();
                    }
                    return { success: true };
                },
                rollback: function (saved) {
                    resolved.source.object[resolved.source.field] = saved.sourceBalance;
                    resolved.destination.object[resolved.destination.field] = saved.destinationBalance;
                    if (resolved.payer.type === 'household') {
                        if (!saved.sourceHadEconomy) delete resolved.payer.record.economy;
                        else resolved.payer.record.economy = clone(saved.sourceHouseholdEconomy);
                    }
                    if (resolved.recipient.type === 'household') {
                        if (!saved.destinationHadEconomy) delete resolved.recipient.record.economy;
                        else resolved.recipient.record.economy = clone(saved.destinationHouseholdEconomy);
                    }
                    list(TRANSFERS).length = saved.transfersLength;
                    if (saved.originalTransfer) saved.originalTransfer.reversedBy = saved.originalReversedBy;
                    if (saved.originalLegacy) saved.originalLegacy.reversedBy = saved.originalLegacyReversedBy;
                    if (w.CharacterState && typeof w.CharacterState._transactionDiscardChanges === 'function') {
                        w.CharacterState._transactionDiscardChanges();
                    }
                    if (schedule && saved.schedule) {
                        Object.keys(schedule).forEach(function (key) { delete schedule[key]; });
                        Object.keys(saved.schedule).forEach(function (key) { schedule[key] = saved.schedule[key]; });
                    }
                    return { success: true };
                },
                afterCommit: function () { publishTransfer(transfer); }
            }],
            persist: function () {
                if (typeof w.saveMasterData !== 'function' || w.saveMasterData() !== true) {
                    return fail('SAVE_FAILED', 'Could not persist the financial transfer.');
                }
                return true;
            }
        });
        if (!transaction || transaction.success !== true) {
            return fail(transaction && transaction.code || 'TRANSFER_FAILED',
                transaction && transaction.reason || 'The transfer could not be committed.');
        }
        return ok({ transfer: clone(transfer), transaction: transaction });
    }
    function reverseTransfer(transferId, reason) {
        var original = list(TRANSFERS).filter(function(t) { return t && t.id === transferId; })[0];
        if (!original) return fail('NOT_FOUND', 'Financial transfer not found.');
        if (original.status !== 'paid') return fail('INVALID_REVERSAL', 'Only paid transfers can be reversed.');
        if (original.reversalOf) return fail('INVALID_REVERSAL', 'A reversal entry cannot itself be reversed; create a separate correcting transfer.');
        if (original.reversedBy) return fail('ALREADY_REVERSED', 'This transfer has already been reversed.');
        var resolved = resolveTransfer({
            payerType: original.recipientType,
            payerId: original.recipientId,
            recipientType: original.payerType,
            recipientId: original.payerId,
            sourceAccountId: original.destinationAccountId,
            destinationAccountId: original.sourceAccountId,
            amount: original.amount,
            currency: original.currency,
            datePaid: currentDate(),
            category: 'reversal',
            description: String(reason || ('Reversal of ' + transferId))
        });
        if (resolved.error) return resolved.error;
        return commitTransfer(resolved, { reversalOf: transferId });
    }

    function transfer(input) {
        var resolved = resolveTransfer(input);
        if (resolved.error) return resolved.error;
        if (resolved.occurrenceKey && list(TRANSFERS).some(function (t) { return t && t.occurrenceKey === resolved.occurrenceKey; })) {
            return fail('DUPLICATE_OCCURRENCE', 'This scheduled occurrence has already been recorded.');
        }
        var result = commitTransfer(resolved, {
            recordFailure: true,
            reversalOf: input.reversalOf || null,
            legacyTransactionId: input.legacyTransactionId || null
        });
        if (result && result.success === true && result.transfer && result.transfer.status === 'failed') {
            return {
                success: false,
                code: 'INSUFFICIENT_FUNDS',
                reason: 'Payer has insufficient funds; the failed attempt was recorded in financialTransfers.',
                transfer: result.transfer
            };
        }
        return result;
    }
    function validateSchedule(input) {
        input = input || {};
        if (['character', 'household'].indexOf(input.payerType) === -1 ||
            ['character', 'household'].indexOf(input.recipientType) === -1) {
            return fail('INVALID_PARTY', 'Payer and recipient types must be character or household.');
        }
        if (!party(input.payerType, input.payerId)) return fail('PAYER_NOT_FOUND', 'Payer not found.');
        if (!party(input.recipientType, input.recipientId)) return fail('RECIPIENT_NOT_FOUND', 'Recipient not found.');
        if (input.payerType === input.recipientType && input.payerId === input.recipientId) return fail('SAME_PARTY', 'A recurring payment must have two different parties.');
        var amount = Number(input.amount);
        if (!Number.isFinite(amount) || amount <= 0 || round(amount) <= 0) return fail('INVALID_AMOUNT', 'Payment amount must be at least one cent.');
        if (currency(input.currency) !== 'G') return fail('INVALID_CURRENCY', 'Only G is supported.');
        if (['weekly', 'monthly', 'annual'].indexOf(input.frequency) === -1) return fail('INVALID_FREQUENCY', 'Frequency must be weekly, monthly or annual.');
        if (!validDate(input.startDate)) return fail('INVALID_START_DATE', 'Start date must use YYYY-MM-DD.');
        if (input.endDate != null && !validDate(input.endDate)) return fail('INVALID_END_DATE', 'End date must use YYYY-MM-DD or null.');
        var nextDueDate = input.nextDueDate || input.startDate;
        if (!validDate(nextDueDate) || nextDueDate < input.startDate) return fail('INVALID_NEXT_DUE_DATE', 'Next due date must be on or after the start date.');
        if (input.endDate && input.endDate < nextDueDate) return fail('INVALID_NEXT_DUE_DATE', 'Next due date cannot be after the end date.');
        if (input.sourceAccountId && !accountFor(input.sourceAccountId, party(input.payerType, input.payerId))) return fail('INVALID_SOURCE_ACCOUNT', 'Source account does not belong to the payer or is closed.');
        if (input.destinationAccountId && !accountFor(input.destinationAccountId, party(input.recipientType, input.recipientId))) return fail('INVALID_DESTINATION_ACCOUNT', 'Destination account does not belong to the recipient or is closed.');
        var cur = currency(input.currency);
        if (partyCurrency(party(input.payerType, input.payerId)) !== cur ||
            partyCurrency(party(input.recipientType, input.recipientId)) !== cur) return fail('CURRENCY_MISMATCH', 'Both parties must use the payment currency.');
        return ok({ nextDueDate: nextDueDate });
    }
    function createRecurringPayment(input) {
        input = input || {};
        var valid = validateSchedule(input);
        if (!valid.success) return valid;
        var schedule = {
            id: String(input.id || id('recurring_payment')),
            payerType: input.payerType,
            payerId: input.payerId,
            recipientType: input.recipientType,
            recipientId: input.recipientId,
            amount: round(Number(input.amount)),
            currency: currency(input.currency),
            frequency: input.frequency,
            startDate: input.startDate,
            endDate: input.endDate || null,
            category: String(input.category || 'support').trim() || 'support',
            description: String(input.description || '').trim(),
            sourceAccountId: input.sourceAccountId || null,
            destinationAccountId: input.destinationAccountId || null,
            status: 'active',
            nextDueDate: valid.nextDueDate,
            anchorDay: Number(valid.nextDueDate.slice(8, 10)),
            lastPaidDate: null,
            lastProcessedDate: null,
            lastFailure: null,
            failedDate: null,
            notes: String(input.notes || ''),
            createdAt: Date.now(),
            updatedAt: Date.now()
        };
        if (list(PAYMENTS).some(function (p) { return p && p.id === schedule.id; })) return fail('DUPLICATE_ID', 'Recurring payment ID already exists.');
        list(PAYMENTS).push(schedule);
        if (typeof w.saveMasterData !== 'function' || w.saveMasterData() !== true) {
            list(PAYMENTS).pop();
            return fail('SAVE_FAILED', 'Could not save the recurring payment.');
        }
        return ok({ payment: clone(schedule) });
    }
    function getRecurringPayments(filters) {
        filters = filters || {};
        return list(PAYMENTS).filter(function (p) {
            if (!p) return false;
            if (filters.status && p.status !== filters.status) return false;
            if (filters.payerType && p.payerType !== filters.payerType) return false;
            if (filters.payerId && p.payerId !== filters.payerId) return false;
            if (filters.recipientType && p.recipientType !== filters.recipientType) return false;
            if (filters.recipientId && p.recipientId !== filters.recipientId) return false;
            return true;
        }).map(clone);
    }
    function getTransfersForParty(type, partyId, filters) {
        filters = filters || {};
        return list(TRANSFERS).filter(function (t) {
            if (!t) return false;
            var involved = (t.payerType === type && t.payerId === partyId) ||
                (t.recipientType === type && t.recipientId === partyId);
            if (!involved) return false;
            if (filters.status && t.status !== filters.status) return false;
            if (filters.year != null && Number(t.year) !== Number(filters.year)) return false;
            if (filters.fromDate && t.datePaid < filters.fromDate) return false;
            if (filters.toDate && t.datePaid > filters.toDate) return false;
            return true;
        }).slice().sort(function (a, b) {
            return String(b.datePaid).localeCompare(String(a.datePaid)) ||
                Number(b.timestamp) - Number(a.timestamp);
        }).map(clone);
    }
    function updateScheduleStatus(paymentId, status) {
        var payment = list(PAYMENTS).filter(function (p) { return p && p.id === paymentId; })[0];
        if (!payment) return fail('NOT_FOUND', 'Recurring payment not found.');
        if (['paused', 'active', 'completed'].indexOf(status) === -1) return fail('INVALID_STATUS', 'Unsupported recurring payment status.');
        if (payment.status === 'completed' && status !== 'completed') return fail('INVALID_STATUS', 'A completed recurring payment cannot be reactivated.');
        var before = clone(payment);
        if (status === 'active' && payment.failedDate) {
            var next = addPeriod(payment.failedDate, payment.frequency, payment.anchorDay);
            if (!next) return fail('INVALID_FREQUENCY', 'Could not calculate the next due date.');
            if (payment.endDate && next > payment.endDate) {
                payment.status = 'completed';
                payment.nextDueDate = null;
                payment.failedDate = null;
                payment.lastFailure = null;
                payment.updatedAt = Date.now();
                if (typeof w.saveMasterData !== 'function' || w.saveMasterData() !== true) {
                    Object.keys(payment).forEach(function(key) { delete payment[key]; });
                    Object.keys(before).forEach(function(key) { payment[key] = before[key]; });
                    return fail('SAVE_FAILED', 'Could not save recurring payment status.');
                }
                return ok({ payment: clone(payment) });
            }
            payment.nextDueDate = next;
            payment.failedDate = null;
            payment.lastFailure = null;
        }
        if (status === 'completed') payment.nextDueDate = null;
        payment.status = status;
        payment.updatedAt = Date.now();
        if (typeof w.saveMasterData !== 'function' || w.saveMasterData() !== true) {
            Object.keys(payment).forEach(function(key) { delete payment[key]; });
            Object.keys(before).forEach(function(key) { payment[key] = before[key]; });
            return fail('SAVE_FAILED', 'Could not save recurring payment status.');
        }
        return ok({ payment: clone(payment) });
    }
    function updateRecurringPayment(paymentId, updates) {
        updates = updates || {};
        var payment = list(PAYMENTS).filter(function(p) { return p && p.id === paymentId; })[0];
        if (!payment) return fail('NOT_FOUND', 'Recurring payment not found.');
        if (payment.status === 'completed') return fail('INVALID_STATUS', 'Completed recurring payments cannot be edited.');
        var allowed = ['payerType', 'payerId', 'recipientType', 'recipientId', 'amount', 'currency', 'frequency', 'startDate', 'endDate', 'nextDueDate', 'category', 'description', 'sourceAccountId', 'destinationAccountId', 'notes'];
        var unsupported = Object.keys(updates).filter(function(key) { return allowed.indexOf(key) === -1; });
        if (unsupported.length) return fail('UNKNOWN_FIELD', 'Unsupported recurring payment field(s): ' + unsupported.join(', '));
        var before = clone(payment);
        var candidate = Object.assign({}, payment, updates, { id: payment.id });
        var validation = validateSchedule(candidate);
        if (!validation.success) return validation;
        Object.keys(payment).forEach(function(key) { delete payment[key]; });
        Object.keys(candidate).forEach(function(key) { payment[key] = candidate[key]; });
        payment.amount = round(Number(payment.amount));
        payment.currency = currency(payment.currency);
        payment.nextDueDate = validation.nextDueDate;
        payment.anchorDay = Number(payment.nextDueDate.slice(8, 10));
        payment.updatedAt = Date.now();
        if (typeof w.saveMasterData !== 'function' || w.saveMasterData() !== true) {
            Object.keys(payment).forEach(function(key) { delete payment[key]; });
            Object.keys(before).forEach(function(key) { payment[key] = before[key]; });
            return fail('SAVE_FAILED', 'Could not save recurring payment changes.');
        }
        return ok({ payment: clone(payment) });
    }

    function pauseRecurringPayment(idValue) { return updateScheduleStatus(idValue, 'paused'); }
    function resumeRecurringPayment(idValue) { return updateScheduleStatus(idValue, 'active'); }
    function completeRecurringPayment(idValue) { return updateScheduleStatus(idValue, 'completed'); }

    function recordFailedOccurrence(schedule, date, reason) {
        if (!w.CrossDomainTransaction || typeof w.CrossDomainTransaction.execute !== 'function') {
            return fail('TRANSACTION_UNAVAILABLE', 'CrossDomainTransaction is required to record a failed occurrence.');
        }
        var occurrenceKey = schedule.id + '|' + date;
        if (list(TRANSFERS).some(function (t) { return t && t.occurrenceKey === occurrenceKey; })) return ok({ duplicate: true });
        var failed = {
            id: id('transfer'),
            type: 'transfer',
            recurringPaymentId: schedule.id,
            occurrenceKey: occurrenceKey,
            payerType: schedule.payerType,
            payerId: schedule.payerId,
            recipientType: schedule.recipientType,
            recipientId: schedule.recipientId,
            amount: schedule.amount,
            currency: schedule.currency,
            datePaid: date,
            year: Number(date.slice(0, 4)),
            sourceAccountId: schedule.sourceAccountId,
            destinationAccountId: schedule.destinationAccountId,
            category: schedule.category,
            description: schedule.description,
            status: 'failed',
            failureReason: reason,
            timestamp: Date.now()
        };
        var before = clone(schedule);
        var result = w.CrossDomainTransaction.execute({
            context: { transfer: failed },
            participants: [{
                name: 'failed-recurring-occurrence',
                snapshot: function () { return { schedule: before, length: list(TRANSFERS).length }; },
                apply: function () {
                    list(TRANSFERS).push(failed);
                    schedule.status = 'failed';
                    schedule.failedDate = date;
                    schedule.lastProcessedDate = date;
                    schedule.lastFailure = reason;
                    schedule.updatedAt = Date.now();
                    return true;
                },
                rollback: function (saved) {
                    list(TRANSFERS).length = saved.length;
                    Object.keys(schedule).forEach(function (key) { delete schedule[key]; });
                    Object.keys(saved.schedule).forEach(function (key) { schedule[key] = saved.schedule[key]; });
                    return true;
                },
                afterCommit: function () {
                    w.dispatchEvent(new CustomEvent('financialTransferChanged', { detail: { transferId: failed.id, status: 'failed' } }));
                }
            }],
            persist: function () { return typeof w.saveMasterData === 'function' && w.saveMasterData() === true; }
        });
        return result && result.success ? ok({ transfer: clone(failed) }) : fail(result && result.code, result && result.reason);
    }
    function processDuePayments(asOfDate, options) {
        options = options || {};
        var cutoff = asOfDate || currentDate();
        if (!validDate(cutoff)) return fail('INVALID_DATE', 'Processing date must use YYYY-MM-DD.');
        var limit = Number.isInteger(options.maxOccurrences) && options.maxOccurrences > 0
            ? options.maxOccurrences : 1000;
        var processed = [], failed = [], skipped = [], count = 0;
        var schedules = list(PAYMENTS).slice();
        for (var i = 0; i < schedules.length; i++) {
            var schedule = schedules[i];
            if (!schedule || schedule.status !== 'active' || !validDate(schedule.nextDueDate)) continue;
            while (schedule.status === 'active' && schedule.nextDueDate &&
                schedule.nextDueDate <= cutoff && count < limit) {
                var due = schedule.nextDueDate;
                var occurrenceKey = schedule.id + '|' + due;
                var existing = list(TRANSFERS).filter(function (t) { return t && t.occurrenceKey === occurrenceKey; })[0];
                if (existing) {
                    skipped.push({ recurringPaymentId: schedule.id, date: due, reason: 'Occurrence already recorded.' });
                    if (existing.status === 'failed') {
                        var failedRecovery = clone(schedule);
                        schedule.status = 'failed';
                        schedule.failedDate = due;
                        schedule.lastFailure = existing.failureReason || 'Previously failed.';
                        schedule.updatedAt = Date.now();
                        if (typeof w.saveMasterData !== 'function' || w.saveMasterData() !== true) {
                            Object.keys(schedule).forEach(function(key) { delete schedule[key]; });
                            Object.keys(failedRecovery).forEach(function(key) { schedule[key] = failedRecovery[key]; });
                            return fail('SAVE_FAILED', 'Could not recover the failed recurring payment schedule.');
                        }
                        break;
                    }
                    var scheduleBeforeRecovery = clone(schedule);
                    var recoveredNext = addPeriod(due, schedule.frequency, schedule.anchorDay);
                    if (!recoveredNext || (schedule.endDate && recoveredNext > schedule.endDate)) {
                        schedule.status = 'completed';
                        schedule.nextDueDate = null;
                    } else schedule.nextDueDate = recoveredNext;
                    schedule.updatedAt = Date.now();
                    if (typeof w.saveMasterData !== 'function' || w.saveMasterData() !== true) {
                        Object.keys(schedule).forEach(function(key) { delete schedule[key]; });
                        Object.keys(scheduleBeforeRecovery).forEach(function(key) { schedule[key] = scheduleBeforeRecovery[key]; });
                        return fail('SAVE_FAILED', 'Could not recover the recurring payment schedule after an existing occurrence.');
                    }
                    continue;
                }
                var nextDate = addPeriod(due, schedule.frequency, schedule.anchorDay);
                var completes = !nextDate || (schedule.endDate && nextDate > schedule.endDate);
                var resolved = resolveTransfer({
                    payerType: schedule.payerType, payerId: schedule.payerId,
                    recipientType: schedule.recipientType, recipientId: schedule.recipientId,
                    amount: schedule.amount, currency: schedule.currency,
                    datePaid: due, category: schedule.category, description: schedule.description,
                    sourceAccountId: schedule.sourceAccountId,
                    destinationAccountId: schedule.destinationAccountId,
                    recurringPaymentId: schedule.id, occurrenceKey: occurrenceKey
                });
                if (resolved.error) {
                    var failedResult = recordFailedOccurrence(schedule, due, resolved.error.reason);
                    if (failedResult.success) failed.push(failedResult.transfer);
                    else failed.push({ recurringPaymentId: schedule.id, date: due, error: failedResult.reason });
                    count++;
                    break;
                }
                var paymentResult = commitTransfer(resolved, {
                    schedule: schedule,
                    nextDate: completes ? null : nextDate,
                    scheduleStatus: completes ? 'completed' : 'active',
                    recordFailure: true
                });
                if (!paymentResult.success) {
                    failed.push({ recurringPaymentId: schedule.id, date: due, error: paymentResult.reason });
                    break;
                }
                if (paymentResult.transfer.status === 'failed') failed.push(paymentResult.transfer);
                else processed.push(paymentResult.transfer);
                count++;
            }
            if (count >= limit) break;
        }
        return ok({ processed: processed, failed: failed, skipped: skipped, count: count, cutoff: cutoff });
    }
    function validateIntegrity() {
        var errors = [], ids = Object.create(null), transferIds = Object.create(null), occurrences = Object.create(null);
        list(PAYMENTS).forEach(function (p, i) {
            if (!p || !p.id) { errors.push('Recurring payment at index ' + i + ' has no ID.'); return; }
            if (ids[p.id]) errors.push('Duplicate recurring payment ID: ' + p.id);
            ids[p.id] = true;
            if (['active', 'paused', 'completed', 'failed'].indexOf(p.status) === -1) errors.push('Invalid status on recurring payment ' + p.id + '.');
            if (['character', 'household'].indexOf(p.payerType) === -1 || !party(p.payerType, p.payerId)) errors.push('Invalid payer on recurring payment ' + p.id + '.');
            if (['character', 'household'].indexOf(p.recipientType) === -1 || !party(p.recipientType, p.recipientId)) errors.push('Invalid recipient on recurring payment ' + p.id + '.');
            if (p.payerType === p.recipientType && p.payerId === p.recipientId) errors.push('Recurring payment ' + p.id + ' pays the same party.');
            if (!Number.isFinite(Number(p.amount)) || round(Number(p.amount)) <= 0) errors.push('Invalid amount on recurring payment ' + p.id + '.');
            if (currency(p.currency) !== 'G') errors.push('Recurring payment ' + p.id + ' must use G.');
            if (['weekly', 'monthly', 'annual'].indexOf(p.frequency) === -1) errors.push('Invalid frequency on recurring payment ' + p.id + '.');
            var nextDueIsValid = p.status === 'completed' ? p.nextDueDate == null : validDate(p.nextDueDate);
            if (!validDate(p.startDate) || !nextDueIsValid || (p.nextDueDate && p.nextDueDate < p.startDate)) errors.push('Invalid start/next due date on recurring payment ' + p.id + '.');
            if (p.endDate && (!validDate(p.endDate) || p.endDate < p.startDate || (p.nextDueDate && p.nextDueDate > p.endDate))) errors.push('Invalid end date on recurring payment ' + p.id + '.');
            if (p.sourceAccountId && !accountFor(p.sourceAccountId, party(p.payerType, p.payerId))) errors.push('Invalid source account on recurring payment ' + p.id + '.');
            if (p.destinationAccountId && !accountFor(p.destinationAccountId, party(p.recipientType, p.recipientId))) errors.push('Invalid destination account on recurring payment ' + p.id + '.');
        });
        list(TRANSFERS).forEach(function (t, i) {
            if (!t || !t.id) { errors.push('Financial transfer at index ' + i + ' has no ID.'); return; }
            if (transferIds[t.id]) errors.push('Duplicate financial transfer ID: ' + t.id);
            transferIds[t.id] = true;
            if (['paid', 'failed'].indexOf(t.status) === -1) errors.push('Invalid status on financial transfer ' + t.id + '.');
            if (!Number.isFinite(Number(t.amount)) || round(Number(t.amount)) <= 0) errors.push('Invalid amount on financial transfer ' + t.id + '.');
            if (currency(t.currency) !== 'G' || !validDate(t.datePaid)) errors.push('Invalid currency/date on financial transfer ' + t.id + '.');
            if (t.occurrenceKey) {
                if (occurrences[t.occurrenceKey]) errors.push('Duplicate occurrence key: ' + t.occurrenceKey);
                occurrences[t.occurrenceKey] = true;
            }
            if (t.recurringPaymentId && !ids[t.recurringPaymentId] && !list(PAYMENTS).some(function(p) { return p && p.id === t.recurringPaymentId; })) errors.push('Missing recurring payment for transfer ' + t.id + '.');
        });
        return { valid: errors.length === 0, errors: errors, recurringPayments: list(PAYMENTS).length, financialTransfers: list(TRANSFERS).length };
    }

    w.RecurringPayments = Object.freeze({
        createRecurringPayment: createRecurringPayment,
        getRecurringPayments: getRecurringPayments,
        updateRecurringPayment: updateRecurringPayment,
        pauseRecurringPayment: pauseRecurringPayment,
        resumeRecurringPayment: resumeRecurringPayment,
        completeRecurringPayment: completeRecurringPayment,
        transfer: transfer,
        reverseTransfer: reverseTransfer,
        processDuePayments: processDuePayments,
        getTransfersForParty: getTransfersForParty,
        validateIntegrity: validateIntegrity
    });
    if (typeof module !== 'undefined' && module.exports) module.exports = w.RecurringPayments;
})(typeof globalThis !== 'undefined' ? globalThis : this);
