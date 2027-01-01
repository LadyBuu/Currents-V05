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
    function end(characterId, employmentId, endDate, notes, sourceEventId) {
        var c = commands();
        return c && typeof c.endEmploymentRecord === 'function'
            ? c.endEmploymentRecord(characterId, employmentId, endDate, notes, sourceEventId) : fail('COMMANDS_UNAVAILABLE', 'CharacterCommands employment APIs are unavailable.');
    }

    function remove(characterId, employmentId) {
        var c = commands();
        return c && typeof c.removeEmploymentRecord === 'function'
            ? c.removeEmploymentRecord(characterId, employmentId) : fail('COMMANDS_UNAVAILABLE', 'CharacterCommands employment APIs are unavailable.');
    }

    /**
     * Ends employment contracts that were active at the recorded death year.
     * Year precision means the final active day is the end of that year.
     * Later employment records are left untouched so a retry of an earlier
     * death cannot terminate work acquired after a resurrection.
     */
    function handleCharacterDeath(characterId, options) {
        options = options || {};
        if (typeof characterId !== 'string' || !characterId) {
            return fail('MISSING_ID', 'characterId is required.');
        }
        var deathYear = options.deathYear;
        var sourceEventId = options.sourceEventId == null ? null : options.sourceEventId;
        if (sourceEventId !== null && (typeof sourceEventId !== 'string' || !sourceEventId.trim())) {
            return fail('INVALID_SOURCE_EVENT_ID', 'A non-empty sourceEventId is required when supplied.');
        }
        if (!Number.isInteger(deathYear)) {
            return fail('INVALID_YEAR', 'A valid deathYear is required.');
        }

        var history = getHistory(characterId);
        if (!Array.isArray(history)) {
            return fail('EMPLOYMENT_HISTORY_UNAVAILABLE', 'Employment history could not be read.');
        }
        // Employment intervals are stored as four-digit CE date strings.
        // Such a valid record cannot begin before a negative world year, so
        // every representable interval is future to a BCE death. Do not try
        // to manufacture a negative ISO date or fail the entire death cascade.
        if (deathYear < 0) {
            var bceSkipped = [];
            var bceErrors = [];
            for (var b = 0; b < history.length; b++) {
                var bceRecord = history[b];
                if (!bceRecord || typeof bceRecord.id !== 'string' || !bceRecord.id) continue;
                if (!validDate(bceRecord.startDate)) {
                    bceErrors.push({
                        employmentId: bceRecord.id,
                        reason: 'Employment start date is missing or invalid; BCE death-year overlap cannot be determined.'
                    });
                    continue;
                }
                bceSkipped.push(bceRecord.id);
            }
            return {
                success: bceErrors.length === 0,
                code: bceErrors.length ? 'EMPLOYMENT_DEATH_CASCADE_PARTIAL_FAILURE' : null,
                characterId: characterId,
                deathYear: deathYear,
                ended: [],
                skipped: bceSkipped,
                errors: bceErrors,
                calendarLimited: true
            };
        }
        var deathDate = isoYearEnd(deathYear);
        var ended = [];
        var skipped = [];
        var errors = [];

        for (var i = 0; i < history.length; i++) {
            var record = history[i];
            if (!record || typeof record.id !== 'string' || !record.id) continue;
            if (!validDate(record.startDate)) {
                errors.push({
                    employmentId: record.id,
                    reason: 'Employment start date is missing or invalid; death-year overlap cannot be determined.'
                });
                continue;
            }
            if (record.startDate > deathDate) {
                skipped.push(record.id);
                continue;
            }
            if (record.endDate !== null && record.endDate !== undefined) {
                if (!validDate(record.endDate)) {
                    errors.push({
                        employmentId: record.id,
                        reason: 'Employment end date is invalid; death-year overlap cannot be determined.'
                    });
                    continue;
                }
                if (record.endDate <= deathDate) {
                    skipped.push(record.id);
                    continue;
                }

                // New death effects are matched by stable source event identity.
                // Legacy records retain the old reason/year compatibility check,
                // but a source-keyed retry never guesses from notes.
                if (sourceEventId !== null) {
                    if (record.endReasonSourceEventId !== sourceEventId) {
                        skipped.push(record.id);
                        continue;
                    }
                } else {
                    if (record.endReasonSourceEventId !== undefined && record.endReasonSourceEventId !== null) {
                        skipped.push(record.id);
                        continue;
                    }
                    var deathReason = typeof record.notes === 'string'
                        ? /^Employment ended due to death in (-?\d+)$/.exec(record.notes)
                        : null;
                    var reasonYear = deathReason ? Number(deathReason[1]) : NaN;
                    if (!deathReason || !Number.isInteger(reasonYear) ||
                        isoYearEnd(reasonYear) !== record.endDate) {
                        skipped.push(record.id);
                        continue;
                    }
                }
            }

            var result = end(
                characterId,
                record.id,
                deathDate,
                'Employment ended due to death in ' + deathYear,
                sourceEventId
            );
            if (result && result.success === true) {
                ended.push(record.id);
            } else {
                errors.push({
                    employmentId: record.id,
                    reason: result && result.reason
                        ? result.reason : 'Employment record could not be ended.'
                });
            }
        }

        return {
            success: errors.length === 0,
            code: errors.length ? 'EMPLOYMENT_DEATH_CASCADE_PARTIAL_FAILURE' : null,
            characterId: characterId,
            deathYear: deathYear,
            ended: ended,
            skipped: skipped,
            errors: errors
        };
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
        handleCharacterDeath: handleCharacterDeath,
        getAtYear: getAtYear,
        calculateAnnualIncome: calculateAnnualIncome,
        calculateHouseholdAnnualIncome: calculateHouseholdAnnualIncome,
        validateIntegrity: validateIntegrity
    });
    if (typeof module !== 'undefined' && module.exports) module.exports = w.EmploymentHistory;
})(typeof globalThis !== 'undefined' ? globalThis : this);
