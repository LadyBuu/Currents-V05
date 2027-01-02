// Legacy provenance recovery. Adds history only where an old record already
// carries dated evidence; everything else is reported and stays unknown.
// Today's balances, values and owners are never copied into earlier years.
(function (root) {
    'use strict';

    function list(value) { return Array.isArray(value) ? value : []; }
    function has(value) { return value !== null && value !== undefined && value !== ''; }
    function isYear(year) {
        return Number.isInteger(year) && year !== 0
            && (typeof root.isValidYear !== 'function' || root.isValidYear(year) === true);
    }
    function cents(value) { return Math.round((value + Number.EPSILON) * 100) / 100; }
    function name(record) {
        return record.name || record.displayName
            || [record.firstName, record.lastName].filter(Boolean).join(' ') || record.id;
    }

    // A dated owner or tenant that only exists in the current fields.
    function residenceItems(data) {
        var items = [];
        list(data.residences).forEach(function (r) {
            if (!r) return;
            var built = Number.isInteger(r.builtYear) ? r.builtYear : null;
            var dated = function (year) { return isYear(year) && (built === null || year >= built); };
            if (!list(r.ownershipHistory).length && r.ownerType && r.ownerId && dated(r.ownerSince)) {
                items.push({ label: name(r), detail: 'owner since ' + r.ownerSince, run: function () {
                    r.ownershipHistory = [{ ownerType: r.ownerType, ownerId: r.ownerId,
                        ownerName: r.ownerName || null, year: r.ownerSince, sequence: 0,
                        action: 'legacy_owner_baseline', source: 'ownerSince' }];
                }, record: r, key: 'ownershipHistory' });
            }
            if (!list(r.rentalHistory).length && r.renterType && r.renterId && dated(r.rentStartYear)) {
                items.push({ label: name(r), detail: 'tenant since ' + r.rentStartYear, run: function () {
                    r.rentalHistory = [{ renterType: r.renterType, renterId: r.renterId,
                        renterName: r.renterName || null, rentAmount: r.rentAmount,
                        startYear: r.rentStartYear, endYear: null, action: 'rent_started',
                        source: 'legacy_rent_baseline' }];
                }, record: r, key: 'rentalHistory' });
            }
        });
        return items;
    }

    function hasBankBaseline(account) {
        return has(account.historyCompleteFromYear) && has(account.openingBalance);
    }

    // The app has only ever opened accounts empty, and only ledger entries move
    // their balance. So a ledger that adds up from zero in the opening year to
    // today's balance is the whole history. Returns why not, or null.
    function bankBlocker(data, account) {
        if (has(account.historyCompleteFromYear) || has(account.openingBalance)) {
            return 'has a partial opening balance';
        }
        if (String(account.id).indexOf('bank_account_') !== 0) return 'was not opened by this app';
        var opened = account.openedYear;
        if (!isYear(opened)) return 'has no opening year';
        if (account.status === 'closed' && !isYear(account.closedYear)) return 'has no closing year';
        var deltas = {};
        var broken = false;
        var add = function (entry, into, outOf) {
            if (into !== account.id && outOf !== account.id) return;
            if (!isYear(entry.year) || entry.year < opened || !(entry.amount > 0)) {
                broken = true;
                return;
            }
            deltas[entry.year] = (deltas[entry.year] || 0)
                + (into === account.id ? entry.amount : -entry.amount);
        };
        list(data.characterFinancialTransactions).forEach(function (t) {
            if (t) add(t, t.toAccountId, t.fromAccountId);
        });
        list(data.financialTransfers).forEach(function (t) {
            if (t && t.status === 'paid') add(t, t.destinationAccountId, t.sourceAccountId);
        });
        if (broken) return 'has a payment with no usable year or amount';
        var running = 0;
        var negative = false;
        Object.keys(deltas).map(Number).sort(function (a, b) { return a - b; }).forEach(function (year) {
            running += deltas[year];
            if (running < -0.005) negative = true;
        });
        if (negative || cents(running) !== cents(Number(account.balance) || 0)) {
            return 'has payments that do not add up to its balance';
        }
        return null;
    }

    function bankItems(data) {
        return list(data.characterBankAccounts).filter(function (a) {
            return a && !hasBankBaseline(a) && bankBlocker(data, a) === null;
        }).map(function (a) {
            var owner = list(data.characters).filter(function (c) { return c && c.id === a.characterId; })[0];
            return {
                label: (a.name || a.id) + (owner ? ' (' + name(owner) + ')' : ''),
                detail: 'full ledger from ' + a.openedYear,
                record: a,
                key: 'historyCompleteFromYear',
                run: function () {
                    a.historyCompleteFromYear = a.openedYear;
                    a.openingBalance = 0;
                    a.baselineSource = 'recovered_from_ledger';
                }
            };
        });
    }

    // What still has no dated starting point, and so stays unknown.
    function unresolved(data) {
        var rows = [];
        var add = function (records, label, why) {
            if (records.length) rows.push({ label: label, count: records.length, why: why,
                names: records.map(name) });
        };
        var characters = list(data.characters).filter(Boolean);
        add(characters.filter(function (c) { return Number(c.wealth) && !has(c.cashHistoryStartYear); }),
            'Character cash', 'Set an opening balance in Character Manager, Economy.');
        add(characters.filter(function (c) { return Number(c.debt) && !has(c.debtHistoryStartYear); }),
            'Character debt', 'Set an opening balance in Character Manager, Economy.');
        add(list(data.characterBankAccounts).filter(function (a) {
            return a && !hasBankBaseline(a) && bankBlocker(data, a) !== null;
        }).map(function (a) {
            return { name: (a.name || a.id) + ' ' + bankBlocker(data, a) };
        }), 'Bank accounts', 'Their ledger cannot prove a starting balance.');
        add(list(data.households).filter(function (h) {
            return h && !(h.economy && has(h.economy.wealthLedgerStartYear));
        }), 'Household finances', 'Set a baseline in Household Manager, Economy.');
        add(Object.keys(data.settlementData || {}).filter(function (id) {
            return !has(data.settlementData[id].financialLedgerStartYear);
        }).map(function (id) {
            var place = list(data.locations).filter(function (l) { return l && l.id === id; })[0];
            return { name: place ? name(place) : id };
        }), 'Settlement treasuries', 'Set a baseline in Settlement Manager, Economy.');
        add(list(data.enterprises).filter(function (e) {
            return e && !list(e.history).some(function (entry) {
                return entry && /^owner_(baseline|assigned|changed)$/.test(entry.type);
            });
        }), 'Business owners', 'No dated owner was ever recorded.');
        add(list(data.enterprises).filter(function (e) { return e && !has(e.shareHistoryStartYear); }),
            'Business shareholders', 'The share register has no dated start.');
        add(list(data.residences).filter(function (r) {
            return r && r.ownerId && !list(r.ownershipHistory).length && !isYear(r.ownerSince);
        }), 'Residence owners', 'No year says when the owner took over.');
        add(list(data.residences).filter(function (r) {
            return r && Number(r.estimatedValue) && !list(r.valueHistory).length;
        }), 'Residence values', 'Only today\'s value is known.');
        add(list(data.householdAssets).filter(function (a) {
            return a && (!list(a.valueHistory).length || !list(a.ownershipHistory).length);
        }), 'Other assets', 'No dated value or owner was recorded.');
        return rows;
    }

    function audit() {
        var data = root.masterData && root.masterData.data;
        if (!data) return { recoverable: [], unresolved: [] };
        var recoverable = residenceItems(data).concat(bankItems(data));
        return {
            recoverable: recoverable.map(function (item) {
                return { label: item.label, detail: item.detail };
            }),
            unresolved: unresolved(data)
        };
    }

    // Writes the recoverable history and saves it, or changes nothing.
    function apply() {
        var data = root.masterData && root.masterData.data;
        if (!data) return { success: false, recovered: 0 };
        var items = residenceItems(data).concat(bankItems(data));
        if (!items.length) return { success: true, recovered: 0 };
        var saved = items.map(function (item) {
            var record = item.record;
            var before = {};
            [item.key, 'openingBalance', 'baselineSource'].forEach(function (key) {
                before[key] = Object.prototype.hasOwnProperty.call(record, key)
                    ? { value: record[key] } : null;
            });
            return { record: record, before: before };
        });
        items.forEach(function (item) { item.run(); });
        if (root.markDataDirty) root.markDataDirty();
        if (root.saveMasterData && root.saveMasterData() !== true) {
            saved.forEach(function (entry) {
                Object.keys(entry.before).forEach(function (key) {
                    if (entry.before[key]) entry.record[key] = entry.before[key].value;
                    else delete entry.record[key];
                });
            });
            return { success: false, recovered: 0 };
        }
        return { success: true, recovered: items.length };
    }

    root.HistoryRecovery = Object.freeze({ audit: audit, apply: apply });
})(typeof window !== 'undefined' ? window : this);
