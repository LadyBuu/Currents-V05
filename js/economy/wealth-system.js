/* Consolidated Wealth System
 * Canonical asset registry and derived character/household/family net worth.
 * This module never copies residence or enterprise ownership records.
 */
(function (root) {
    'use strict';
    var w = root.window || root;
    var ASSETS = 'householdAssets';
    var TYPES = [
        'investment_portfolio', 'private_company_shares', 'listed_shares',
        'fund', 'bond', 'deposit', 'agricultural_land', 'other_property',
        'valuable_possession', 'other'
    ];
    function data() {
        if (!w.masterData || !w.masterData.data) throw new Error('Master data is not loaded.');
        return w.masterData.data;
    }
    function list(key) {
        var d = data();
        if (!Array.isArray(d[key])) d[key] = [];
        return d[key];
    }
    function clone(v) { return v == null ? v : JSON.parse(JSON.stringify(v)); }
    function id(prefix) { return prefix + '_' + Date.now().toString(36) + '_' + Math.random().toString(36).slice(2, 9); }
    function year(v) {
        var n = Number(v);
        if (!Number.isInteger(n)) return null;
        if (w.TIME_CONSTANTS && (n < w.TIME_CONSTANTS.MIN_YEAR || n > w.TIME_CONSTANTS.MAX_YEAR)) return null;
        return n;
    }
    function currentYear() {
        try { return typeof w.getCurrentYear === 'function' ? w.getCurrentYear() : new Date().getFullYear(); }
        catch (e) { return new Date().getFullYear(); }
    }
    function currency(v) {
        return w.Currency ? w.Currency.normalize(v) : (String(v || 'G').trim().toUpperCase() === 'G' ? 'G' : null);
    }
    function finite(v) { return typeof v === 'number' && Number.isFinite(v); }
    function round(v) { return Math.round((v + Number.EPSILON) * 100) / 100; }
    function fail(reason, code) { return { success: false, code: code || 'INVALID_INPUT', reason: reason }; }
    function ok(extra) { return Object.assign({ success: true }, extra || {}); }
    function notify(action, payload) {
        if (typeof w.markDataDirty === 'function') w.markDataDirty();
        try { w.dispatchEvent(new CustomEvent('wealthChanged', { detail: Object.assign({ action: action }, payload || {}) })); } catch (e) {}
    }
    function character(cid) {
        if (!cid) return null;
        if (w.CharacterState && typeof w.CharacterState.getCharacter === 'function') return w.CharacterState.getCharacter(cid);
        return (data().characters || []).find(function (c) { return c && c.id === cid; }) || null;
    }
    function household(hid) {
        if (!hid) return null;
        if (w.HouseholdQueries && typeof w.HouseholdQueries.getHousehold === 'function') return w.HouseholdQueries.getHousehold(hid);
        return (data().households || []).find(function (h) { return h && h.id === hid; }) || null;
    }
    function enterprise(eid) {
        if (!eid) return null;
        if (w.IndustryQueries && typeof w.IndustryQueries.getEnterprise === 'function') return w.IndustryQueries.getEnterprise(eid);
        return (data().enterprises || []).find(function (e) { return e && e.id === eid; }) || null;
    }
    function findAsset(aid) { return list(ASSETS).find(function (a) { return a && a.id === aid; }) || null; }
    function ownerValid(type, ownerId, ownerName) {
        if (type === 'character') return !!character(ownerId);
        if (type === 'household') return !!household(ownerId);
        if (type === 'enterprise') return !!enterprise(ownerId);
        if (type === 'legal_entity') return !!String(ownerId || '').trim() && !!String(ownerName || '').trim();
        return false;
    }
    function assetSnapshot(a) { return clone(a); }
    function getAsset(aid) { var a = findAsset(aid); return a ? assetSnapshot(a) : null; }
    function getAssets(filters) {
        filters = filters || {};
        return list(ASSETS).filter(function (a) {
            if (!a) return false;
            if (filters.includeDisposed !== true && a.status === 'disposed') return false;
            if (filters.ownerType && a.ownerType !== filters.ownerType) return false;
            if (filters.ownerId && a.ownerId !== filters.ownerId) return false;
            if (filters.type && a.type !== filters.type) return false;
            return true;
        }).map(assetSnapshot);
    }
    function _latestDatedEntry(entries, referenceYear) {
        if (!Array.isArray(entries)) return null;
        var best = null, bestYear = -Infinity, bestSequence = -Infinity;
        entries.forEach(function (entry, index) {
            if (!entry || !Number.isInteger(entry.year) || entry.year > referenceYear) return;
            var sequence = Number.isInteger(entry.sequence) ? entry.sequence : index;
            if (entry.year > bestYear || (entry.year === bestYear && sequence >= bestSequence)) {
                best = entry; bestYear = entry.year; bestSequence = sequence;
            }
        });
        return best;
    }
    function _nextHistorySequence(entries) {
        return (Array.isArray(entries) ? entries : []).reduce(function (max, entry) {
            return Math.max(max, entry && Number.isInteger(entry.sequence) ? entry.sequence : -1);
        }, -1) + 1;
    }
    function _assetAtYear(asset, referenceYear, includeDisposed) {
        if (!asset || !Number.isInteger(asset.acquiredYear) || asset.acquiredYear > referenceYear) return null;
        if (!Array.isArray(asset.ownershipHistory) || !asset.ownershipHistory.length ||
            !Array.isArray(asset.valueHistory) || !asset.valueHistory.length) return null;
        var owner = _latestDatedEntry(asset.ownershipHistory, referenceYear);
        var valuation = _latestDatedEntry(asset.valueHistory, referenceYear);
        if (!owner || !valuation || typeof owner.ownerType !== 'string' ||
            typeof owner.ownerId !== 'string' || !finite(Number(valuation.value)) ||
            Number(valuation.value) < 0) return null;
        var disposal = _latestDatedEntry(asset.disposalHistory, referenceYear);
        var disposed = !!disposal;
        if (disposed && includeDisposed !== true) return null;
        var projected = assetSnapshot(asset);
        projected.ownerType = owner.ownerType;
        projected.ownerId = owner.ownerId;
        projected.ownerName = owner.ownerName || null;
        projected.estimatedValue = round(Number(valuation.value));
        projected.status = disposed ? 'disposed' : 'active';
        projected.disposedYear = disposed ? disposal.year : null;
        projected.disposalValue = disposed ? disposal.value : null;
        projected.snapshotYear = referenceYear;
        projected.historicalProjection = true;
        return projected;
    }
    function getAssetAtYear(assetId, referenceYear, options) {
        var y = year(referenceYear);
        if (y === null) return null;
        var asset = findAsset(assetId);
        return asset ? _assetAtYear(asset, y, options && options.includeDisposed === true) : null;
    }
    function getAssetsAtYear(referenceYear, filters) {
        filters = filters || {};
        var y = year(referenceYear);
        if (y === null) return [];
        return list(ASSETS).map(function (asset) {
            return _assetAtYear(asset, y, filters.includeDisposed === true);
        }).filter(function (asset) {
            if (!asset) return false;
            if (filters.ownerType && asset.ownerType !== filters.ownerType) return false;
            if (filters.ownerId && asset.ownerId !== filters.ownerId) return false;
            if (filters.type && asset.type !== filters.type) return false;
            return true;
        });
    }
    function createAsset(input) {
        input = input || {};
        var name = String(input.name || '').trim();
        var type = String(input.type || 'other');
        var ownerType = String(input.ownerType || '');
        var ownerId = String(input.ownerId || '');
        var ownerName = String(input.ownerName || '').trim();
        var value = Number(input.estimatedValue);
        var income = input.incomeAnnual == null || input.incomeAnnual === '' ? 0 : Number(input.incomeAnnual);
        var cur = currency(input.currency);
        var acquiredYear = year(input.acquiredYear == null ? currentYear() : input.acquiredYear);
        if (!name) return fail('Asset name is required.');
        if (TYPES.indexOf(type) === -1) return fail('Unsupported asset type.');
        if (!ownerValid(ownerType, ownerId, ownerName)) return fail('The asset owner reference is invalid.');
        if (!finite(value) || value < 0) return fail('Estimated value must be a non-negative finite number.');
        if (!finite(income) || income < 0) return fail('Annual income must be a non-negative finite number.');
        if (!cur) return fail('Only G is supported.');
        if (acquiredYear === null) return fail('Acquisition year must be a valid integer year.');
        var records = list(ASSETS);
        var assetId = String(input.id || id('asset'));
        if (records.some(function (a) { return a && a.id === assetId; })) return fail('Asset ID already exists.', 'DUPLICATE_ID');
        var a = {
            id: assetId, name: name, type: type, ownerType: ownerType, ownerId: ownerId,
            ownerName: ownerName || null, estimatedValue: round(value), currency: cur,
            incomeAnnual: round(income), acquiredYear: acquiredYear,
            acquisitionHistory: [{ year: acquiredYear, value: round(value), ownerType: ownerType, ownerId: ownerId, notes: String(input.notes || '') }],
            valueHistory: [{ year: acquiredYear, value: round(value), method: String(input.valuationMethod || 'initial'), notes: '' }],
            ownershipHistory: [{ year: acquiredYear, action: 'acquired', ownerType: ownerType, ownerId: ownerId, ownerName: ownerName || null }],
            disposalHistory: [], status: 'active', disposedYear: null, disposalValue: null,
            valuationMethod: String(input.valuationMethod || 'initial'), notes: String(input.notes || ''),
            createdAt: Date.now(), updatedAt: Date.now()
        };
        records.push(a);
        notify('assetCreated', { assetId: assetId });
        return ok({ asset: assetSnapshot(a) });
    }
    function updateAsset(assetId, updates) {
        updates = updates || {};
        var a = findAsset(assetId);
        if (!a) return fail('Asset not found.', 'NOT_FOUND');
        if (a.status === 'disposed') return fail('A disposed asset cannot be edited.');
        var valuationYear = null;
        if (updates.estimatedValue !== undefined) {
            valuationYear = updates.year === undefined ? currentYear() : year(updates.year);
            if (valuationYear === null) return fail('Valuation year must be a valid integer year.');
            if (Number.isInteger(a.acquiredYear) && valuationYear < a.acquiredYear) return fail('Valuation year cannot precede asset acquisition.');
        }
        var allowed = ['name', 'type', 'estimatedValue', 'currency', 'incomeAnnual', 'valuationMethod', 'valuationNotes', 'year', 'notes'];
        Object.keys(updates).forEach(function (k) { if (allowed.indexOf(k) === -1) throw new Error('Unsupported asset field: ' + k); });
        if (updates.name !== undefined) {
            var name = String(updates.name || '').trim();
            if (!name) return fail('Asset name cannot be empty.');
            a.name = name;
        }
        if (updates.type !== undefined) {
            if (TYPES.indexOf(updates.type) === -1) return fail('Unsupported asset type.');
            a.type = updates.type;
        }
        if (updates.currency !== undefined) {
            var cur = currency(updates.currency);
            if (!cur) return fail('Only G is supported.');
            a.currency = cur;
        }
        if (updates.incomeAnnual !== undefined) {
            var inc = Number(updates.incomeAnnual);
            if (!finite(inc) || inc < 0) return fail('Annual income must be a non-negative finite number.');
            a.incomeAnnual = round(inc);
        }
        if (updates.estimatedValue !== undefined) {
            var val = Number(updates.estimatedValue);
            if (!finite(val) || val < 0) return fail('Estimated value must be a non-negative finite number.');
            val = round(val);
            var priorValuation = _latestDatedEntry(a.valueHistory, valuationYear);
            if (!priorValuation || val !== Number(priorValuation.value)) {
                if (!Array.isArray(a.valueHistory)) a.valueHistory = [];
                a.valueHistory.push({ year: valuationYear, sequence: _nextHistorySequence(a.valueHistory), value: val, method: String(updates.valuationMethod || a.valuationMethod || 'manual'), notes: String(updates.valuationNotes || '') });
                a.valueHistory.sort(function (x, y) { return x.year - y.year || (x.sequence || 0) - (y.sequence || 0); });
                var latestValuation = _latestDatedEntry(a.valueHistory, Number.MAX_SAFE_INTEGER);
                a.estimatedValue = latestValuation ? Number(latestValuation.value) : val;
            }
        }
        if (updates.valuationMethod !== undefined) a.valuationMethod = String(updates.valuationMethod || '');
        if (updates.notes !== undefined) a.notes = String(updates.notes || '');
        a.updatedAt = Date.now();
        notify('assetUpdated', { assetId: assetId });
        return ok({ asset: assetSnapshot(a) });
    }
    function transferAsset(assetId, ownerType, ownerId, options) {
        options = options || {};
        var a = findAsset(assetId);
        if (!a) return fail('Asset not found.', 'NOT_FOUND');
        if (a.status === 'disposed') return fail('A disposed asset cannot be transferred.');
        var nextId = String(ownerId || ''), nextName = String(options.ownerName || '').trim();
        if (!ownerValid(ownerType, nextId, nextName)) return fail('The new asset owner reference is invalid.');
        var y = year(options.year == null ? currentYear() : options.year);
        if (y === null) return fail('Transfer year must be a valid integer year.');
        if (Number.isInteger(a.acquiredYear) && y < a.acquiredYear) return fail('Transfer year cannot precede asset acquisition.');
        if (!Array.isArray(a.ownershipHistory)) a.ownershipHistory = [];
        var priorOwner = _latestDatedEntry(a.ownershipHistory, y);
        if (priorOwner && priorOwner.ownerType === ownerType && priorOwner.ownerId === nextId) {
            return ok({ asset: assetSnapshot(a), unchanged: true });
        }
        if (!priorOwner && a.ownerType === ownerType && a.ownerId === nextId) {
            return ok({ asset: assetSnapshot(a), unchanged: true });
        }
        a.ownershipHistory.push({ year: y, sequence: _nextHistorySequence(a.ownershipHistory), action: 'transferred', previousOwnerType: priorOwner && priorOwner.ownerType || null, previousOwnerId: priorOwner && priorOwner.ownerId || null, ownerType: ownerType, ownerId: nextId, ownerName: nextName || null, reason: String(options.reason || '') });
        a.ownershipHistory.sort(function (x, y) { return x.year - y.year || (x.sequence || 0) - (y.sequence || 0); });
        var latestOwner = _latestDatedEntry(a.ownershipHistory, Number.MAX_SAFE_INTEGER);
        if (latestOwner) { a.ownerType = latestOwner.ownerType; a.ownerId = latestOwner.ownerId; a.ownerName = latestOwner.ownerName || null; }
        a.updatedAt = Date.now();
        notify('assetTransferred', { assetId: assetId });
        return ok({ asset: assetSnapshot(a) });
    }
    function disposeAsset(assetId, options) {
        options = options || {};
        var a = findAsset(assetId);
        if (!a) return fail('Asset not found.', 'NOT_FOUND');
        if (a.status === 'disposed') return fail('Asset is already disposed.');
        var y = year(options.year == null ? currentYear() : options.year);
        var value = options.disposalValue == null || options.disposalValue === '' ? null : Number(options.disposalValue);
        if (y === null) return fail('Disposal year must be a valid integer year.');
        if (y < a.acquiredYear) return fail('Disposal year cannot precede asset acquisition.');
        if (value !== null && (!finite(value) || value < 0)) return fail('Disposal value must be a non-negative finite number.');
        if (!Array.isArray(a.disposalHistory)) a.disposalHistory = [];
        var entry = { year: y, value: value === null ? null : round(value), reason: String(options.reason || '') };
        a.disposalHistory.push(entry);
        a.status = 'disposed'; a.disposedYear = y; a.disposalValue = entry.value; a.updatedAt = Date.now();
        notify('assetDisposed', { assetId: assetId });
        return ok({ asset: assetSnapshot(a) });
    }
    function _memberIds(householdIds, referenceYear) {
        var ids = Object.create(null);
        var q = w.HouseholdQueries;
        if (!q || typeof q.getHouseholdMembers !== 'function') return ids;
        householdIds.forEach(function (hid) {
            (q.getHouseholdMembers(hid, { referenceYear: referenceYear }) || []).forEach(function (m) {
                if (!m || !m.characterId || m.isMissing || m.type === 'staff') return;
                var deathYear = m.character && Number(m.character.deathYear);
                var diedByReferenceYear = m.isDeceased === true &&
                    (!Number.isFinite(deathYear) || deathYear <= referenceYear);
                if (diedByReferenceYear) return;
                ids[m.characterId] = true;
            });
        });
        return ids;
    }
    function _bankTotal(cid, cur) {
        var accounts = list('characterBankAccounts');
        var seen = Object.create(null);
        return accounts.reduce(function (sum, a) {
            if (!a || !a.id || seen[a.id]) return sum;
            if (a.characterId !== cid || a.status === 'closed' || currency(a.currency) !== cur) return sum;
            seen[a.id] = true;
            return sum + (Number(a.balance) || 0);
        }, 0);
    }
    function _residences() {
        if (w.ResidenceSystem && typeof w.ResidenceSystem.getAllResidences === 'function') return w.ResidenceSystem.getAllResidences() || [];
        return Array.isArray(data().residences) ? data().residences : [];
    }
    function _enterprises() {
        if (w.IndustryQueries && typeof w.IndustryQueries.getAllEnterprises === 'function') return w.IndustryQueries.getAllEnterprises() || [];
        return Array.isArray(data().enterprises) ? data().enterprises : [];
    }
    function calculateNetWorth(scope, options) {
        options = options || {};
        var type = scope && scope.type || scope && scope.ownerType;
        var idValue = scope && scope.id || scope && scope.ownerId;
        var householdIds = type === 'household' ? [idValue] : (type === 'family' ? (scope.householdIds || []) : []);
        var uniqueHouseholds = Object.create(null);
        householdIds = householdIds.filter(function (hid) { if (!hid || uniqueHouseholds[hid]) return false; uniqueHouseholds[hid] = true; return true; });
        if (type === 'family' && !householdIds.length) return fail('A family calculation requires one or more household IDs.');
        if (type !== 'character' && type !== 'household' && type !== 'family') return fail('Scope must be character, household or family.');
        if (type === 'character' && !character(idValue)) return fail('Character not found.', 'NOT_FOUND');
        for (var hi = 0; hi < householdIds.length; hi++) if (!household(householdIds[hi])) return fail('Household not found: ' + householdIds[hi], 'NOT_FOUND');
        var cur = currency(options.currency || 'G');
        if (!cur) return fail('Only G is supported.');
        var referenceYear = year(options.year == null ? currentYear() : options.year);
        if (referenceYear === null) return fail('Calculation year must be a valid integer year.');
        var householdSet = Object.create(null), characterSet = Object.create(null);
        householdIds.forEach(function (hid) { householdSet[hid] = true; });
        if (type === 'character') characterSet[idValue] = true;
        else {
            var members = _memberIds(householdIds, referenceYear);
            Object.keys(members).forEach(function (cid) { characterSet[cid] = true; });
        }
        var result = {
            scope: type, ownerId: idValue || null, householdIds: householdIds.slice(), currency: cur,
            referenceYear: referenceYear,
            householdCash: 0, memberCash: 0, memberBankBalances: 0,
            personalLiquidWealth: 0, householdDebt: 0, memberDebt: 0,
            householdOwnedAssetValue: 0, memberOwnedAssetValue: 0,
            householdOwnedPropertyValue: 0, memberOwnedPropertyValue: 0,
            householdEnterpriseEquity: 0, memberEnterpriseEquity: 0,
            liquidWealth: 0, propertyWealth: 0, investmentWealth: 0, businessHoldings: 0,
            otherAssets: 0, totalAssets: 0, totalLiabilities: 0, netWorth: 0,
            assets: [], properties: [], businessInterests: [], liabilities: [],
            excludedOtherCurrencies: [],
            historical: referenceYear !== currentYear(),
            historicalComplete: referenceYear === currentYear(),
            unknownSources: []
        };
        var seenChars = Object.keys(characterSet);
        var historical = referenceYear !== currentYear();
        var householdCashKnown = true, householdDebtKnown = true, memberBankKnown = true, memberCashKnown = true, memberDebtKnown = true;
        if (type === 'household' || type === 'family') {
            householdIds.forEach(function (hid) {
                var h = household(hid);
                if (!h) return;
                var householdCash, debt;
                if (historical) {
                    var householdEconomy = w.HouseholdEconomy;
                    var cashSnapshot = householdEconomy && typeof householdEconomy.getHouseholdWealthAtYear === 'function'
                        ? householdEconomy.getHouseholdWealthAtYear(hid, referenceYear) : null;
                    var debtSnapshot = householdEconomy && typeof householdEconomy.getHouseholdDebtAtYear === 'function'
                        ? householdEconomy.getHouseholdDebtAtYear(hid, referenceYear) : null;
                    if (cashSnapshot && cashSnapshot.known === true && finite(cashSnapshot.wealth)) {
                        householdCash = cashSnapshot.wealth;
                        result.householdCash += householdCash;
                        result.liquidWealth += householdCash;
                    } else {
                        householdCashKnown = false;
                        result.unknownSources.push('Household cash: ' + hid);
                    }
                    if (debtSnapshot && debtSnapshot.known === true && finite(debtSnapshot.value)) {
                        debt = Math.max(0, debtSnapshot.value);
                        result.householdDebt += debt;
                        result.totalLiabilities += debt;
                        if (debt) result.liabilities.push({ ownerType: 'household', ownerId: hid, amount: debt, label: (h.name || hid) + ' debt' });
                    } else {
                        householdDebtKnown = false;
                        result.unknownSources.push('Household debt: ' + hid);
                    }
                } else {
                    householdCash = Number(h.wealth) || 0;
                    result.householdCash += householdCash;
                    result.liquidWealth += householdCash;
                    debt = Math.max(0, Number(h.debt) || 0);
                    result.householdDebt += debt;
                    result.totalLiabilities += debt;
                    if (debt) result.liabilities.push({ ownerType: 'household', ownerId: hid, amount: debt, label: (h.name || hid) + ' debt' });
                }
            });
        }
        if (historical) {
            seenChars.forEach(function (cid) {
                var finance = w.CharacterEconomy && typeof w.CharacterEconomy.getFinanceAtYear === 'function'
                    ? w.CharacterEconomy.getFinanceAtYear(cid, referenceYear) : null;
                if (finance && finance.bankKnown === true && finite(finance.bankBalance)) {
                    result.memberBankBalances += finance.bankBalance;
                    result.liquidWealth += finance.bankBalance;
                } else {
                    memberBankKnown = false;
                    result.unknownSources.push('Member bank balances: ' + cid);
                }
                if (finance && finance.cashKnown === true && finite(finance.cashOnHand)) {
                    result.memberCash += finance.cashOnHand;
                    result.liquidWealth += finance.cashOnHand;
                } else {
                    memberCashKnown = false;
                    result.unknownSources.push('Member cash: ' + cid);
                }
                if (finance && finance.debtKnown === true && finite(finance.debt)) {
                    var personalDebt = Math.max(0, finance.debt);
                    result.memberDebt += personalDebt;
                    result.totalLiabilities += personalDebt;
                    if (personalDebt) result.liabilities.push({ ownerType: 'character', ownerId: cid, amount: personalDebt, label: 'Personal debt' });
                } else {
                    memberDebtKnown = false;
                    result.unknownSources.push('Personal debt: ' + cid);
                }
            });
        } else {
            seenChars.forEach(function (cid) {
                var c = character(cid);
                if (!c) return;
                var personalCash = Number(c.wealth) || 0;
                var personalBank = _bankTotal(cid, cur);
                result.memberCash += personalCash;
                result.memberBankBalances += personalBank;
                result.liquidWealth += personalCash + personalBank;
                var personalDebt = Math.max(0, Number(c.debt) || 0);
                if (personalDebt > 0) {
                    result.memberDebt += personalDebt;
                    result.totalLiabilities += personalDebt;
                    result.liabilities.push({ ownerType: 'character', ownerId: cid, amount: personalDebt, label: 'Personal debt' });
                }
            });
        }
        var owners = Object.create(null);
        householdIds.forEach(function (hid) { owners['household|' + hid] = true; });
        seenChars.forEach(function (cid) { owners['character|' + cid] = true; });
        var seenAssets = Object.create(null);
        if (historical) {
            list(ASSETS).forEach(function (rawAsset) {
                if (!rawAsset || (Number.isInteger(rawAsset.acquiredYear) && rawAsset.acquiredYear > referenceYear)) return;
                if (!_assetAtYear(rawAsset, referenceYear, true)) {
                    result.unknownSources.push('Asset ownership or valuation history: ' + (rawAsset.id || 'unknown asset'));
                }
            });
        }
        (historical ? getAssetsAtYear(referenceYear) : getAssets({ includeDisposed: false })).forEach(function (a) {
            if (!a || !a.id || seenAssets[a.id]) return;
            if (!owners[a.ownerType + '|' + a.ownerId]) return;
            seenAssets[a.id] = true;
            if (a.currency !== cur) { result.excludedOtherCurrencies.push({ id: a.id, name: a.name, currency: a.currency, value: a.estimatedValue }); return; }
            var value = Number(a.estimatedValue) || 0;
            if (a.ownerType === 'household') result.householdOwnedAssetValue += value;
            else if (a.ownerType === 'character') result.memberOwnedAssetValue += value;
            result.assets.push(a);
            if (a.type === 'agricultural_land' || a.type === 'other_property') result.propertyWealth += value;
            else if (['investment_portfolio', 'private_company_shares', 'listed_shares', 'fund', 'bond', 'deposit'].indexOf(a.type) !== -1) result.investmentWealth += value;
            else result.otherAssets += value;
        });
        var seenResidences = Object.create(null);
        var hasDatedResidenceQuery = w.ResidenceSystem &&
            typeof w.ResidenceSystem.getAllResidencesAtYear === 'function';
        var residenceRows = historical
            ? (hasDatedResidenceQuery
                ? w.ResidenceSystem.getAllResidencesAtYear(referenceYear, { includeDemolished: false })
                : [])
            : _residences();
        if (historical && _residences().length &&
            (!w.ResidenceSystem || typeof w.ResidenceSystem.getAllResidencesAtYear !== 'function')) {
            result.unknownSources.push('Residence ownership and valuations are not fully year-addressable');
        }
        residenceRows.forEach(function (r) {
            if (!r || !r.id || r.isDemolished === true || r.status === 'demolished') return;
            if (historical && r.historicalOwnerUnknown === true) {
                result.unknownSources.push('Residence ownership history: ' + r.id);
                return;
            }
            var owned = (r.ownerType === 'household' && householdSet[r.ownerId]) || (r.ownerType === 'character' && characterSet[r.ownerId]);
            if (!owned || seenResidences[r.id]) return;
            seenResidences[r.id] = true;
            if (historical && (r.historicalOwnerUnknown === true || r.historicalValueUnknown === true)) {
                result.unknownSources.push('Residence ownership or valuation history: ' + r.id);
                return;
            }
            var value = Number(r.estimatedValue);
            if (!finite(value) || value < 0) {
                if (historical) result.unknownSources.push('Residence valuation: ' + r.id);
                return;
            }
            result.propertyWealth += value;
            if (r.ownerType === 'household') result.householdOwnedPropertyValue += value;
            else if (r.ownerType === 'character') result.memberOwnedPropertyValue += value;
            result.properties.push({ id: r.id, name: r.name || r.id, ownerType: r.ownerType, ownerId: r.ownerId, estimatedValue: value, currency: cur });
        });
        var seenEnterprises = Object.create(null);
        var enterpriseRows = _enterprises();
        if (historical) {
            var industryQueries = w.IndustryQueries;
            enterpriseRows.forEach(function (e) {
                if (!e || !e.id || seenEnterprises[e.id]) return;
                if (Number.isInteger(Number(e.foundedYear)) && Number(e.foundedYear) > referenceYear) return;
                if (!industryQueries ||
                    typeof industryQueries.getEnterpriseOwnershipAtYear !== 'function' ||
                    typeof industryQueries.getEnterpriseShareholdersAtYear !== 'function' ||
                    typeof industryQueries.getEnterpriseValuationAtYear !== 'function') {
                    result.unknownSources.push('Enterprise ownership and equity history: ' + e.id);
                    return;
                }
                var ownership = industryQueries.getEnterpriseOwnershipAtYear(e.id, referenceYear);
                if (!ownership || ownership.known !== true) {
                    result.unknownSources.push('Enterprise ownership history: ' + e.id);
                    return;
                }
                if (ownership.exists === false) return;
                var shareSnapshot = industryQueries.getEnterpriseShareholdersAtYear(e.id, referenceYear);
                if (!shareSnapshot || shareSnapshot.known !== true) {
                    result.unknownSources.push('Enterprise shareholding history: ' + e.id);
                    return;
                }
                var totalShares = Number(shareSnapshot.totalShares) || 0;
                var heldShares = 0, holdings = [];
                (Array.isArray(shareSnapshot.shareholders) ? shareSnapshot.shareholders : []).forEach(function (holder) {
                    if (!holder || !(Number(holder.shares) > 0)) return;
                    if ((holder.holderType === 'household' && householdSet[holder.holderId]) ||
                        (holder.holderType === 'character' && characterSet[holder.holderId])) {
                        heldShares += Number(holder.shares);
                        holdings.push({ holderType: holder.holderType, holderId: holder.holderId, shares: Number(holder.shares) });
                    }
                });
                var directlyOwned = (ownership.ownerType === 'household' && householdSet[ownership.ownerId]) ||
                    (ownership.ownerType === 'character' && characterSet[ownership.ownerId]);
                var relevantInterest = totalShares > 0 ? heldShares > 0 : directlyOwned;
                if (!relevantInterest) return;
                var valuation = industryQueries.getEnterpriseValuationAtYear(e.id, referenceYear);
                if (!valuation || valuation.known !== true || !finite(Number(valuation.value)) || Number(valuation.value) < 0) {
                    result.unknownSources.push('Enterprise equity valuation history: ' + e.id);
                    return;
                }
                var equity = Number(valuation.value);
                var enterpriseCurrency = currency(valuation.currency || e.valuationCurrency || 'G');
                if (enterpriseCurrency !== cur) {
                    result.excludedOtherCurrencies.push({ id: e.id, name: e.name, currency: enterpriseCurrency || 'UNKNOWN', value: equity, kind: 'enterprise_equity' });
                    return;
                }
                if (totalShares > 0 && heldShares > 0) {
                    var shareValue = round(equity * heldShares / totalShares);
                    var householdShares = holdings.filter(function (h) { return h.holderType === 'household'; })
                        .reduce(function (sum, h) { return sum + h.shares; }, 0);
                    var memberShares = holdings.filter(function (h) { return h.holderType === 'character'; })
                        .reduce(function (sum, h) { return sum + h.shares; }, 0);
                    result.businessHoldings += shareValue;
                    result.householdEnterpriseEquity += round(equity * householdShares / totalShares);
                    result.memberEnterpriseEquity += round(equity * memberShares / totalShares);
                    result.businessInterests.push({
                        enterpriseId: e.id, name: e.name, shares: heldShares,
                        totalShares: totalShares, ownershipPercent: heldShares / totalShares * 100,
                        equityValue: equity, value: shareValue, holders: holdings
                    });
                    seenEnterprises[e.id] = true;
                } else if (totalShares === 0 && directlyOwned) {
                    result.businessHoldings += equity;
                    if (ownership.ownerType === 'household') result.householdEnterpriseEquity += equity;
                    else if (ownership.ownerType === 'character') result.memberEnterpriseEquity += equity;
                    result.businessInterests.push({
                        enterpriseId: e.id, name: e.name, shares: null, totalShares: null,
                        ownershipPercent: 100, equityValue: equity, value: equity,
                        holders: [{ holderType: ownership.ownerType, holderId: ownership.ownerId }]
                    });
                    seenEnterprises[e.id] = true;
                }
            });
        } else {
            enterpriseRows.forEach(function (e) {
                if (!e || !e.id || seenEnterprises[e.id]) return;
                var equity = Number(e.estimatedValue);
                if (!finite(equity) || equity < 0) return;
                var heldShares = 0, totalShares = 0, holdings = [];
                (Array.isArray(e.shareholders) ? e.shareholders : []).forEach(function (holder) {
                    var shares = Number(holder && holder.shares) || 0;
                    if (shares <= 0) return;
                    totalShares += shares;
                    if ((holder.holderType === 'household' && householdSet[holder.holderId]) ||
                        (holder.holderType === 'character' && characterSet[holder.holderId])) {
                        heldShares += shares;
                        holdings.push({ holderType: holder.holderType, holderId: holder.holderId, shares: shares });
                    }
                });
                var directlyOwned = (e.ownerType === 'household' && householdSet[e.ownerId]) ||
                    (e.ownerType === 'character' && characterSet[e.ownerId]);
                var relevantInterest = totalShares > 0 ? heldShares > 0 : directlyOwned;
                if (!relevantInterest) return;
                var enterpriseCurrency = currency(e.valuationCurrency || 'G');
                if (enterpriseCurrency !== cur) {
                    result.excludedOtherCurrencies.push({ id: e.id, name: e.name, currency: enterpriseCurrency || 'UNKNOWN', value: equity, kind: 'enterprise_equity' });
                    return;
                }
                if (totalShares > 0 && heldShares > 0) {
                    var shareValue = round(equity * heldShares / totalShares);
                    var householdShares = holdings.filter(function (h) { return h.holderType === 'household'; })
                        .reduce(function (sum, h) { return sum + h.shares; }, 0);
                    var memberShares = holdings.filter(function (h) { return h.holderType === 'character'; })
                        .reduce(function (sum, h) { return sum + h.shares; }, 0);
                    result.businessHoldings += shareValue;
                    result.householdEnterpriseEquity += round(equity * householdShares / totalShares);
                    result.memberEnterpriseEquity += round(equity * memberShares / totalShares);
                    result.businessInterests.push({ enterpriseId: e.id, name: e.name, shares: heldShares, totalShares: totalShares, ownershipPercent: heldShares / totalShares * 100, equityValue: equity, value: shareValue, holders: holdings });
                    seenEnterprises[e.id] = true;
                } else if (totalShares === 0 && directlyOwned) {
                    result.businessHoldings += equity;
                    if (e.ownerType === 'household') result.householdEnterpriseEquity += equity;
                    else if (e.ownerType === 'character') result.memberEnterpriseEquity += equity;
                    result.businessInterests.push({ enterpriseId: e.id, name: e.name, shares: null, totalShares: null, ownershipPercent: 100, equityValue: equity, value: equity, holders: [{ holderType: e.ownerType, holderId: e.ownerId }] });
                    seenEnterprises[e.id] = true;
                }
            });
        }
        result.householdCash = householdCashKnown ? round(result.householdCash) : null;
        result.memberCash = historical && seenChars.length && !memberCashKnown ? null : round(result.memberCash);
        result.memberBankBalances = historical && seenChars.length && !memberBankKnown ? null : round(result.memberBankBalances);
        result.personalLiquidWealth = historical && seenChars.length && (!memberCashKnown || !memberBankKnown) ? null : round(result.memberCash + result.memberBankBalances);
        result.householdDebt = householdDebtKnown ? round(result.householdDebt) : null;
        result.memberDebt = historical && seenChars.length && !memberDebtKnown ? null : round(result.memberDebt);
        result.householdCashKnown = householdCashKnown;
        result.householdDebtKnown = householdDebtKnown;
        result.memberBankBalancesKnown = memberBankKnown;
        result.memberCashKnown = memberCashKnown;
        result.memberDebtKnown = memberDebtKnown;
        result.historicalComplete = result.unknownSources.length === 0;
        if (historical && result.unknownSources.length) {
            result.memberCash = historical && seenChars.length && !memberCashKnown ? null : result.memberCash;
            result.memberBankBalances = historical && seenChars.length && !memberBankKnown ? null : result.memberBankBalances;
        }
        result.householdOwnedAssetValue = round(result.householdOwnedAssetValue);
        result.memberOwnedAssetValue = round(result.memberOwnedAssetValue);
        result.householdOwnedPropertyValue = round(result.householdOwnedPropertyValue);
        result.memberOwnedPropertyValue = round(result.memberOwnedPropertyValue);
        result.householdEnterpriseEquity = round(result.householdEnterpriseEquity);
        result.memberEnterpriseEquity = round(result.memberEnterpriseEquity);
        result.liquidWealth = round(result.liquidWealth);
        result.propertyWealth = round(result.propertyWealth);
        result.investmentWealth = round(result.investmentWealth);
        result.businessHoldings = round(result.businessHoldings);
        result.otherAssets = round(result.otherAssets);
        result.totalAssets = round(result.liquidWealth + result.propertyWealth + result.investmentWealth + result.businessHoldings + result.otherAssets);
        result.totalLiabilities = round(result.totalLiabilities);
        result.netWorth = historical && !result.historicalComplete
            ? null : round(result.totalAssets - result.totalLiabilities);
        return ok({ summary: result });
    }
    function getCharacterNetWorth(characterId, options) { return calculateNetWorth({ type: 'character', id: characterId }, options); }
    function getHouseholdNetWorth(householdId, options) { return calculateNetWorth({ type: 'household', id: householdId }, options); }
    function getFamilyNetWorth(householdIds, options) { return calculateNetWorth({ type: 'family', householdIds: householdIds }, options); }
    function validateIntegrity() {
        var errors = [], seen = Object.create(null);
        list(ASSETS).forEach(function (a, i) {
            if (!a || !a.id) { errors.push('Asset at index ' + i + ' has no ID.'); return; }
            if (seen[a.id]) errors.push('Duplicate asset ID: ' + a.id);
            seen[a.id] = true;
            if (!ownerValid(a.ownerType, a.ownerId, a.ownerName)) errors.push('Asset ' + a.id + ' has an invalid owner reference.');
            if (!finite(Number(a.estimatedValue)) || Number(a.estimatedValue) < 0) errors.push('Asset ' + a.id + ' has an invalid estimated value.');
            if (!Array.isArray(a.valueHistory) || !Array.isArray(a.ownershipHistory) || !Array.isArray(a.acquisitionHistory)) errors.push('Asset ' + a.id + ' is missing required history arrays.');
        });
        return { valid: errors.length === 0, errors: errors, count: list(ASSETS).length };
    }
    w.WealthSystem = Object.freeze({
        ASSET_TYPES: TYPES.slice(), getAsset: getAsset, getAssets: getAssets, getAssetAtYear: getAssetAtYear, getAssetsAtYear: getAssetsAtYear,
        createAsset: createAsset, updateAsset: updateAsset, transferAsset: transferAsset,
        disposeAsset: disposeAsset, calculateNetWorth: calculateNetWorth,
        getCharacterNetWorth: getCharacterNetWorth, getHouseholdNetWorth: getHouseholdNetWorth,
        getFamilyNetWorth: getFamilyNetWorth, validateIntegrity: validateIntegrity
    });
    if (typeof module !== 'undefined' && module.exports) module.exports = w.WealthSystem;
})(typeof globalThis !== 'undefined' ? globalThis : this);
