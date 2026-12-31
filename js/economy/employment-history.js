/* Employment history queries and dated salary calculations.
 * CharacterCommands owns writes to the embedded character.employmentHistory.
 */
(function (root) {
    'use strict';
    var w = root.window || root;
    function fail(code, reason) { return { success: false, code: code, reason: reason || code }; }
    function ok(extra) { return Object.assign({ success: true }, extra || {}); }
    function round(value) { return Math.round((value + Number.EPSILON) * 100) / 100; }
    function validYear(year) { return Number.isInteger(Number(year)) && Number.isFinite(Number(year)); }
    function isoYearStart(year) { return String(year).padStart(4, '0') + '-01-01'; }
    function isoYearEnd(year) { return String(year).padStart(4, '0') + '-12-31'; }
    function validDate(value) {
        if (typeof value !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(value)) return false;
        var date = new Date(value + 'T00:00:00.000Z');
        return !isNaN(date.getTime()) && date.toISOString().slice(0, 10) === value;
    }
    function daysBetweenInclusive(start, end) {
        return Math.floor((Date.parse(end + 'T00:00:00.000Z') - Date.parse(start + 'T00:00:00.000Z')) / 86400000) + 1;
    }
    function daysInYear(year) { return daysBetweenInclusive(isoYearStart(year), isoYearEnd(year)); }
    function commands() { return w.CharacterCommands || null; }
    function queries() { return w.HouseholdQueries || null; }
    function getHistory(characterId) {
        var c = commands();
        return c && typeof c.getEmploymentHistory === 'function' ? c.getEmploymentHistory(characterId) : [];
    }
    function add(characterId, input) {
        var c = commands();
        return c && typeof c.addEmploymentRecord === 'function'
            ? c.addEmploymentRecord(characterId, input) : fail('COMMANDS_UNAVAILABLE', 'CharacterCommands employment APIs are unavailable.');
    }
    function update(characterId, employmentId, updates) {
        var c = commands();
        return c && typeof c.updateEmploymentRecord === 'function'
            ? c.updateEmploymentRecord(characterId, employmentId, updates) : fail('COMMANDS_UNAVAILABLE', 'CharacterCommands employment APIs are unavailable.');
    }
    function end(characterId, employmentId, endDate, notes) {
        var c = commands();
        return c && typeof c.endEmploymentRecord === 'function'
            ? c.endEmploymentRecord(characterId, employmentId, endDate, notes) : fail('COMMANDS_UNAVAILABLE', 'CharacterCommands employment APIs are unavailable.');
    }
    function remove(characterId, employmentId) {
        var c = commands();
        return c && typeof c.removeEmploymentRecord === 'function'
            ? c.removeEmploymentRecord(characterId, employmentId) : fail('COMMANDS_UNAVAILABLE', 'CharacterCommands employment APIs are unavailable.');
    }
    function annualizedSalary(record) {
        var salary = Number(record.salary);
        if (!Number.isFinite(salary) || salary < 0) return null;
        if (record.paymentFrequency === 'hourly') {
            var hours = Number(record.hoursPerWeek);
            return Number.isFinite(hours) && hours > 0 ? salary * hours * 52 : null;
        }
        if (record.paymentFrequency === 'weekly') return salary * 52;
        if (record.paymentFrequency === 'monthly') return salary * 12;
        if (record.paymentFrequency === 'annual') return salary;
        // New records store annual G directly and therefore have no
        // paymentFrequency. Frequency-bearing records are legacy data and
        // retain their historical annualisation behaviour.
        if (record.paymentFrequency == null || record.paymentFrequency === '') return salary;
        return null;
    }
    /**
     * Read-only employment projection for one simulation year. Records that
     * overlap any part of the year are returned with the exact overlap and
     * active-day count; source records are never mutated.
     */
    function getAtYear(characterId, year) {
        if (!validYear(year) || year === null || year === undefined) {
            return fail('INVALID_YEAR', 'A valid simulation year is required.');
        }
        if (!commands() || typeof commands().getEmploymentHistory !== 'function') {
            return fail('COMMANDS_UNAVAILABLE', 'CharacterCommands employment APIs are unavailable.');
        }
        var numericYear = Number(year);
        var start = isoYearStart(numericYear);
        var end = isoYearEnd(numericYear);
        var records = getHistory(characterId);
        var result = [];
        records.forEach(function(record) {
            if (!record || !validDate(record.startDate) ||
                (record.endDate && !validDate(record.endDate))) return;
            var recordEnd = record.endDate || end;
            var overlapStart = record.startDate > start ? record.startDate : start;
            var overlapEnd = recordEnd < end ? recordEnd : end;
            if (overlapStart > overlapEnd) return;
            result.push({
                employment: Object.assign({}, record),
                overlapStart: overlapStart,
                overlapEnd: overlapEnd,
                activeDays: daysBetweenInclusive(overlapStart, overlapEnd),
                snapshotYear: numericYear
            });
        });
        return ok({ characterId: characterId, year: numericYear, records: result });
    }

    function calculateAnnualIncome(characterId, year, options) {
        options = options || {};
        if (!validYear(year) || year === null || year === undefined) return fail('INVALID_YEAR', 'A valid simulation year is required.');
        var targetCurrency = String(options.currency || 'G').trim().toUpperCase();
        if (targetCurrency !== 'G') return fail('INVALID_CURRENCY', 'Only G is supported.');
        var employmentAtYear = getAtYear(characterId, Number(year));
        if (!employmentAtYear.success) return employmentAtYear;
        var yearDays = daysInYear(Number(year));
        var total = 0, included = [], excluded = [];
        employmentAtYear.records.forEach(function(projection) {
            var record = projection.employment;
            if (record.salary === null || record.salary === undefined) return;
            if (options.requireEndDate === true &&
                (!record.endDate || Number(record.endDate.slice(0, 4)) > Number(year))) return;
            if (record.currency !== targetCurrency) {
                excluded.push({ employmentId: record.id, currency: record.currency, salary: record.salary });
                return;
            }
            var annualSalary = annualizedSalary(record);
            if (annualSalary === null) return;
            var amount = annualSalary * projection.activeDays / yearDays;
            total += amount;
            included.push({
                employmentId: record.id,
                employerId: record.employerId || null,
                employerName: record.employerName || null,
                workLocationId: record.workLocationId || null,
                employmentType: record.employmentType || 'unspecified',
                roleId: record.roleId,
                amount: round(amount),
                activeDays: projection.activeDays,
                annualizedSalary: round(annualSalary)
            });
        });
        return ok({ characterId: characterId, year: Number(year), currency: targetCurrency, amount: round(total), employmentCount: included.length, included: included, excludedOtherCurrencies: excluded });
    }
    function calculateHouseholdAnnualIncome(householdId, year, options) {
        options = options || {};
        var q = queries();
        if (!q || typeof q.getHouseholdMembers !== 'function') return fail('HOUSEHOLD_QUERIES_UNAVAILABLE', 'HouseholdQueries is unavailable.');
        if (!validYear(year) || year === null || year === undefined) return fail('INVALID_YEAR', 'A valid simulation year is required.');
        var currency = String(options.currency || 'G').trim().toUpperCase();
        if (currency !== 'G') return fail('INVALID_CURRENCY', 'Only G is supported.');
        var members = q.getHouseholdMembers(householdId, { referenceYear: Number(year) }) || [];
        var total = 0, byCharacter = [], excluded = [];
        members.forEach(function(member) {
            if (!member || !member.characterId || member.type === 'staff' || member.isMissing) return;
            var deathYear = member.character && Number(member.character.deathYear);
            if (member.isDeceased === true && !Number.isFinite(deathYear)) return;
            if (member.isDeceased === true && deathYear < Number(year)) return;
            var diedDuringYear = member.isDeceased === true && deathYear === Number(year);
            var result = calculateAnnualIncome(member.characterId, Number(year), {
                currency: currency,
                requireEndDate: diedDuringYear
            });
            if (!result.success) return;
            total += result.amount;
            if (result.amount !== 0) byCharacter.push({ characterId: member.characterId, amount: result.amount, employment: result.included });
            if (result.excludedOtherCurrencies.length) excluded = excluded.concat(result.excludedOtherCurrencies.map(function(item) {
                return Object.assign({ characterId: member.characterId }, item);
            }));
        });
        return ok({ householdId: householdId, year: Number(year), currency: currency, amount: round(total), byCharacter: byCharacter, excludedOtherCurrencies: excluded });
    }
    function validateIntegrity() {
        var errors = [];
        var state = w.CharacterState;
        if (!state || typeof state.getAllCharacters !== 'function' || typeof state.getLiveCharacterForMutation !== 'function') {
            return { valid: false, errors: ['CharacterState employment access is unavailable.'] };
        }
        state.getAllCharacters().forEach(function(projected) {
            var character = projected && state.getLiveCharacterForMutation(projected.id);
            var seen = Object.create(null);
            (character && Array.isArray(character.employmentHistory) ? character.employmentHistory : []).forEach(function(record, index) {
                if (!record || !record.id) errors.push('Character ' + projected.id + ' employment record ' + index + ' has no ID.');
                else if (seen[record.id]) errors.push('Character ' + projected.id + ' has duplicate employment ID ' + record.id + '.');
                else seen[record.id] = true;
                if (!record || !validDate(record.startDate)) errors.push('Character ' + projected.id + ' has an invalid employment startDate.');
                if (record && record.endDate && (!validDate(record.endDate) || record.endDate < record.startDate)) errors.push('Character ' + projected.id + ' employment ' + record.id + ' has an invalid endDate.');
                if (record && ['unspecified', 'full_time', 'part_time', 'casual', 'seasonal', 'contract', 'self_employed', 'internship', 'apprenticeship'].indexOf(record.employmentType) === -1) errors.push('Character ' + projected.id + ' employment ' + record.id + ' has an invalid employmentType.');
                if (record && record.paymentFrequency != null && ['hourly', 'weekly', 'monthly', 'annual'].indexOf(record.paymentFrequency) === -1) errors.push('Character ' + projected.id + ' employment ' + record.id + ' has an invalid paymentFrequency.');
                if (record && record.salary !== null && record.salary !== undefined && record.paymentFrequency != null && ['hourly', 'weekly', 'monthly', 'annual'].indexOf(record.paymentFrequency) === -1) errors.push('Character ' + projected.id + ' employment ' + record.id + ' has an invalid legacy paymentFrequency.');
                if (record && record.salary !== null && record.salary !== undefined && (!Number.isFinite(Number(record.salary)) || Number(record.salary) < 0)) errors.push('Character ' + projected.id + ' employment ' + record.id + ' has an invalid salary.');
                if (record && record.salary !== null && record.salary !== undefined && String(record.currency || '').trim().toUpperCase() !== 'G') errors.push('Character ' + projected.id + ' employment ' + record.id + ' must use G.');
                
                if (record && record.salary !== null && record.salary !== undefined && record.paymentFrequency === 'hourly' && !(Number(record.hoursPerWeek) > 0)) errors.push('Character ' + projected.id + ' employment ' + record.id + ' needs hoursPerWeek for legacy hourly pay.');
                if (record && record.employmentType === 'self_employed') {
                    if (record.employerId || String(record.employerName || '').trim()) errors.push('Character ' + projected.id + ' self-employed record ' + record.id + ' must not specify an employer.');
                    if (!record.workLocationId || !String(record.workLocationId).trim()) errors.push('Character ' + projected.id + ' self-employed record ' + record.id + ' needs a workLocationId.');
                } else if (record && !record.employerId && !String(record.employerName || '').trim()) {
                    errors.push('Character ' + projected.id + ' employment ' + record.id + ' needs an employer ID or name.');
                }
                if (record && record.status !== (record.endDate ? 'ended' : 'active')) errors.push('Character ' + projected.id + ' employment ' + record.id + ' has a status that does not match its endDate.');
            });
        });
        return { valid: errors.length === 0, errors: errors };
    }
    w.EmploymentHistory = Object.freeze({
        getHistory: getHistory,
        add: add,
        update: update,
        end: end,
        remove: remove,
        getAtYear: getAtYear,
        calculateAnnualIncome: calculateAnnualIncome,
        calculateHouseholdAnnualIncome: calculateHouseholdAnnualIncome,
        validateIntegrity: validateIntegrity
    });
    if (typeof module !== 'undefined' && module.exports) module.exports = w.EmploymentHistory;
})(typeof globalThis !== 'undefined' ? globalThis : this);
