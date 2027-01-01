/**
 * government-office-release.js
 *
 * Ends or removes a character's government department posts when they die or
 * are hard-deleted. Works on the canonical records so that pages which do not
 * load the Government runtime (Character Manager, Events...) stay correct.
 *
 * Load after character-lifecycle.js.
 */
(function () {
    'use strict';

    function _departments() {
        var d = window.masterData && window.masterData.data;
        return d && Array.isArray(d.governmentDepartments) ? d.governmentDepartments : [];
    }

    function _rehydrate() {
        var state = window.GovernmentState;
        if (state && typeof state.hydrateFromMasterData === 'function') {
            state.hydrateFromMasterData();
        }
    }

    function handleCharacterDeath(characterId, year) {
        var deathYear = Number(year);
        if (!Number.isInteger(deathYear) ||
            (typeof window.isValidYear === 'function'
                ? window.isValidYear(deathYear) !== true
                : deathYear < 1)) {
            return { success: false, reason: 'A valid death year is required.' };
        }
        var changed = 0;
        _departments().forEach(function (dept) {
            (dept.assignments || []).forEach(function (a) {
                if (!a || a.characterId !== characterId) return;
                // A later appointment may belong to a post-resurrection life
                // interval. An earlier death cascade must not terminate it.
                var startYear = null;
                var hasKnownStartYear = a.startYear !== undefined && a.startYear !== null;
                if (hasKnownStartYear) {
                    startYear = Number(a.startYear);
                    if (!Number.isInteger(startYear) || startYear > deathYear) return;
                } else if (deathYear !== window.getCurrentYear()) {
                    // An undated legacy appointment cannot safely be assumed
                    // to have existed during an earlier historical death.
                    return;
                }
                // Preserve appointments already ended by this year, but
                // backdate only a death-ended appointment with known start
                // chronology. Unknown starts and voluntary endings are not
                // silently assigned an earlier end date.
                if (a.endYear !== undefined && a.endYear !== null) {
                    var existingEndYear = Number(a.endYear);
                    if (!Number.isInteger(existingEndYear) || existingEndYear <= deathYear) return;
                    if (a.endReason !== 'death' || !hasKnownStartYear) return;
                }
                a.endYear = startYear === null ? deathYear : Math.max(deathYear, startYear);
                a.endReason = 'death';
                changed++;
            });
        });
        if (changed) _rehydrate();
        return { success: true, ended: changed };
    }

    function handleCharacterDelete(characterId) {
        var removed = 0;
        _departments().forEach(function (dept) {
            if (!Array.isArray(dept.assignments)) return;
            var before = dept.assignments.length;
            dept.assignments = dept.assignments.filter(function (a) {
                return a.characterId !== characterId;
            });
            removed += before - dept.assignments.length;
        });
        if (removed) _rehydrate();
        return { success: true, removed: removed };
    }

    window.GovernmentOfficeRelease = {
        handleCharacterDeath: handleCharacterDeath,
        handleCharacterDelete: handleCharacterDelete
    };

    if (typeof window.registerDeathHandler === 'function') {
        window.registerDeathHandler(function (characterId, info) {
            var year = info && typeof info.deathYear === 'number'
                ? info.deathYear : window.getCurrentYear();
            return handleCharacterDeath(characterId, year);
        });
    }
})();
