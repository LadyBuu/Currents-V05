// js/households/residence-system.js
/**
 * =============================================================================
 * STILL WATERS - RESIDENCE SYSTEM (residence-system.js)
 * =============================================================================
 *
 * LOCATION: js/households/residence-system.js
 *
 * PURPOSE
 * -------
 * Residence domain: canonical storage, occupancy, units, history, name
 * history, timeline, staff positions, rental contracts, rehabilitation,
 * demolition, and household association.
 *
 * OWNERSHIP MODEL (FROZEN)
 * ------------------------
 * Canonical household↔residence association lives on units:
 *
 *     unit.householdId           ← CANONICAL occupancy
 *     residence.units[]          ← CANONICAL collection
 *     residence.isVacant         ← DERIVED
 *     residence.occupiedUnits    ← DERIVED
 *     residence.vacantUnits      ← DERIVED
 *
 *     household.residenceId          ← REVERSE INDEX (via HouseholdCommands)
 *     household.residenceUnitNumber  ← REVERSE INDEX (via HouseholdCommands)
 *
 * ResidenceSystem is the SINGLE AUTHORITY that mutates unit occupancy.
 *
 * CONVERGED PATTERN NOTES
 * -----------------------
 *   - _commit(eventName, payload) closes every mutation. It:
 *       hydrateFromMasterData (cheap; no cache to rebuild yet)
 *       markDirty
 *       invalidateAccessorCaches      <-- added (C1)
 *       dispatch CustomEvent
 *     It does NOT save.
 *   - persist() is the ONLY save call site. Callers call it once per
 *     batch, after a sequence of commands.
 *   - Cross-domain calls into HouseholdCommands mark household state
 *     dirty. The subsequent ResidenceSystem.persist() flushes both
 *     residences and households in one masterData save.
 *   - Missing HouseholdCommands is not fatal for residence-only
 *     operations; commands that require household integration return a
 *     structured failure.
 *   - Duplicate-id detection on hydrate. A corrupted residences array
 *     throws by default; _diagnostics.getIntegrityReport inspects
 *     without throwing.
 *
 * CONSTANTS OWNERSHIP
 * -------------------
 *   Every catalog this module uses — RESIDENCE_TYPES, RESIDENCE_STATUS,
 *   RENTAL_STATUS, RESIDENCE_CONDITIONS, CONDITION_MULTIPLIER — and every
 *   history-cap threshold lives in household-constants.js. This module
 *   reads them at load; it does NOT redefine them.
 *
 *   The inline copies that lived here through v6.0 are gone.
 *   household-constants.js is a HARD load-time dependency. A missing
 *   constant is a load-order bug, not a runtime condition; this module
 *   throws at load if any required catalog is absent.
 *
 * YEAR RESOLUTION
 * ---------------
 *   Every "current year" read in this module goes through
 *   window.getCurrentYear (the canonical function in time.js), NOT
 *   window.getCurrentYearSafe (the deprecated alias). The prior
 *   revision bound _getCurrentYearSafe to the deprecated alias;
 *   time.js declares the alias as @deprecated, and its eventual
 *   removal would have been a load-order break here. The migration
 *   matches the household subsystem's overall direction: only
 *   household-orchestration.js resolves getCurrentYearSafe directly
 *   (with a documented fallback to getCurrentYear); every other
 *   household file goes through the canonical function.
 *
 *   _pushHistory accepts an optional explicit year so a multi-year
 *   simulation driver can tag history entries with the simulated year
 *   rather than wall-clock now. Prior revisions always used
 *   getCurrentYearSafe() inside _pushHistory, which meant every
 *   history entry in a 20-year simulation advance was tagged with the
 *   wall-clock year. _pushTimeline already accepted an explicit year;
 *   _pushHistory now matches.
 *
 * CROSS-DOMAIN PRESENCE CHECKS (P3-3)
 * -----------------------------------
 *   HouseholdCommands and HouseholdQueries are OPTIONAL dependencies of
 *   this module. They are resolved at CALL time via
 *   _householdCommandsAvailable() and _householdQueriesAvailable(), not
 *   at load time via frozen boolean flags.
 *
 *   Prior revisions froze the flags at load:
 *
 *     var _householdCommandsPresent = typeof window.HouseholdCommands !== 'undefined' && ...
 *
 *   Under the documented HTML load order, residence-system.js loads
 *   AFTER household-commands.js and household-queries.js, so the flags
 *   freeze to true and no command fails. But the same fragility exists
 *   here as was fixed in household-commands.js (P0-3): a load-order
 *   change in either direction — or a test harness that loads
 *   residence-system.js in isolation — would freeze the flags
 *   incorrectly and break every operation that needs the optional
 *   module.
 *
 *   The fix: call-time resolution. The command's behavior now depends
 *   only on whether HouseholdCommands / HouseholdQueries are present at
 *   command time, which is the correct semantic for an optional
 *   dependency.
 *
 * ACCESSOR CACHE CONTRACT
 * -----------------------
 *   accessors.js maintains id -> record caches used by getPlaceById and
 *   getHouseholdById. Every mutation of the residence collection must
 *   invalidate those caches via window.invalidateAccessorCaches().
 *   Without this, getPlaceById returns stale residence records after a
 *   residence write, and downstream consumers (industry, settlement,
 *   modals) read the pre-mutation shape.
 *
 *   The invalidation happens at the memory-write boundary (_commit), not
 *   at persistence time, because the cache mirrors canonical memory, not
 *   storage. This mirrors the identical contract in
 *   character-state.js::_emitChange and household-commands.js::_commit.
 *
 * REVERSE-INDEX FAILURE POLICY (REVISED)
 * --------------------------------------
 *   The prior version returned reverse-index failures as
 *   `reverseIndexWarning: { ... }` on an otherwise-successful result.
 *   That field was universally ignored: no caller checked it, no
 *   bootstrap audit surfaced it, and the corruption persisted across
 *   sessions.
 *
 *   This version changes the contract:
 *
 *     - reverseIndexFailed: true is now a HARD field on the result.
 *     - The failure is recorded in the residence's damageHistory as
 *       a reverse_index_failure entry, so it survives as an audit trail
 *       even if the caller doesn't check the field.
 *     - HouseholdState._diagnostics.getIntegrityReport() now cross-checks
 *       household.residenceId against the canonical residences array.
 *       Dangling reverse indexes surface there.
 *
 *   The result of these changes: a reverse-index failure is loud (in
 *   the result), persistent (in damageHistory), and detectable (in
 *   diagnostics). Callers that ignore it are on notice that the field
 *   exists.
 *
 * UNIFIED VACANCY ACCOUNTING
 * --------------------------
 *   deleteResidence (force path), markResidenceVacant, and
 *   demolishResidence all cause every occupied unit to become vacant.
 *   Prior versions diverged in what they recorded:
 *
 *     - deleteResidence: no vacancyHistory entry.
 *     - markResidenceVacant: vacancyHistory entry.
 *     - demolishResidence: damageHistory entry, no vacancyHistory.
 *
 *   Now every transition writes a vacancyHistory entry. A reader
 *   walking vacancyHistory sees every vacancy event regardless of
 *   cause. Damage-specific fields (damageHistory) remain on
 *   demolishResidence only.
 *
 * RESULT SHAPE
 * ------------
 *   { success: true,  data: ... }
 *   { success: false, code: 'SOME_CODE', reason: 'human message',
 *     partial: true (when partial mutation occurred) }
 *
 * PERSIST CONTRACT
 * ----------------
 * A residence operation that touches HouseholdCommands (unit assignment,
 * vacancy, demolition, household deletion) leaves household state dirty
 * in memory. Call ResidenceSystem.persist() once after the batch. Do NOT
 * also call HouseholdCommands.persist() — one save flushes everything.
 *
 * DEPENDENCIES (required, verified at load):
 *   - getCurrentYear
 *   - getCharacterById
 *   - getPlaceById
 *   - generateId
 *   - saveMasterData
 *   - HouseholdConstants   (catalogs and thresholds)
 *
 * DEPENDENCIES (optional, checked at call time):
 *   - HouseholdCommands   (unit assignment, vacancy, demolition)
 *   - HouseholdQueries    (household existence checks)
 *
 * ICON POLICY: No emojis. No icons.
 *
 * =============================================================================
 * REFACTOR HISTORY:
 *   Current revision (P3-3 + C1 + year migration):
 *     - _commit now calls _invalidateAccessorCaches(), matching
 *       character-state.js::_emitChange and
 *       household-commands.js::_commit. Without this, getPlaceById
 *       (used by industry-queries._resolveOwnerName for place-owned
 *       enterprises, and by industry-state.validateIntegrity's
 *       place-owner cross-check) returned stale records after a
 *       residence write.
 *     - Migrated the load-time dependency from getCurrentYearSafe (the
 *       @deprecated alias in time.js) to getCurrentYear (the canonical
 *       function). Every call site was migrated; the local binding is
 *       renamed _getCurrentYear. No behavioral change (both functions
 *       are aliases in the current time.js). The migration makes the
 *       file self-sufficient under time.js's eventual deletion of the
 *       deprecated alias.
 *     - _pushHistory now accepts an optional `year` parameter.
 *       Prior revisions always tagged history entries with
 *       getCurrentYearSafe(), which meant every entry produced during
 *       a multi-year simulation advance was tagged with the wall-clock
 *       year rather than the simulated year. _pushTimeline already
 *       accepted an explicit year; _pushHistory now matches. Callers
 *       that have an explicit year in scope pass it; callers that
 *       don't fall back to the current year.
 *     - Header ACCESSOR CACHE CONTRACT and YEAR RESOLUTION sections
 *       added.
 *   Previous revision (P3-3):
 *     - Replaced the load-time _householdCommandsPresent and
 *       _householdQueriesPresent flags with call-time helpers
 *       _householdCommandsAvailable() and _householdQueriesAvailable().
 *       Under the documented load order the flags froze correctly
 *       (true), so there was no live bug — but the same fragility
 *       existed here as in household-commands.js (P0-3): a load-order
 *       change or a reduced test harness would freeze the flags to
 *       false and break every operation that needed the optional
 *       module. Call-time resolution matches the P0-3 fix.
 *     - Header CROSS-DOMAIN PRESENCE CHECKS (P3-3) section added.
 *   Previous revisions:
 *     - Replaced the inline residence catalogs and thresholds with
 *       reads from HouseholdConstants. HouseholdConstants is now a
 *       HARD load-time dependency.
 *     - reverseIndexFailed is now a HARD field on the result of every
 *       command that touches the household reverse index.
 *     - Reverse-index failures are recorded in the residence's
 *       damageHistory as reverse_index_failure entries.
 *     - HouseholdState._diagnostics.getIntegrityReport() now
 *       cross-checks both directions of the household↔residence
 *       association.
 *     - Unified vacancy accounting.
 *     - Duplicate-id detection on hydrate throws by default;
 *       _diagnostics.getIntegrityReport inspects without throwing.
 *     - destroyResidence was renamed demolishResidence for consistency
 *       with demolishUnit.
 * =============================================================================
 */

(function() {
    'use strict';

    // =========================================================================
    // 1. LOAD-TIME DEPENDENCY VERIFICATION
    // =========================================================================

    function _requireFunction(name, fn) {
        if (typeof fn !== 'function') {
            throw new Error('ResidenceSystem: ' + name + ' is required');
        }
        return fn;
    }

    function _requireObject(name, obj) {
        if (typeof obj === 'undefined' || obj === null) {
            throw new Error('ResidenceSystem: ' + name + ' is required');
        }
        return obj;
    }

    var _getCurrentYear = _requireFunction('getCurrentYear',
        window.getCurrentYear);
    var _getCharacterById = _requireFunction('getCharacterById',
        window.getCharacterById);
    var _getPlaceById = _requireFunction('getPlaceById',
        window.getPlaceById);
    var _generateId = _requireFunction('generateId', window.generateId);
    var _saveMasterData = _requireFunction('saveMasterData',
        window.saveMasterData);

    // Constants — required. Every catalog and threshold this module
    // uses lives in household-constants.js. A missing catalog is a
    // load-order bug, not a runtime condition.
    var C = _requireObject('HouseholdConstants', window.HouseholdConstants);

    // Sanity-check the specific sub-catalogs we consume. A missing
    // catalog means constants.js is stale (older version loaded). Fail
    // loudly rather than fall back to inline copies.
    var _REQUIRED_CONSTANTS = [
        'RESIDENCE_TYPES',
        'RESIDENCE_STATUS',
        'RENTAL_STATUS',
        'RESIDENCE_CONDITIONS',
        'CONDITION_MULTIPLIER',
        'THRESHOLDS'
    ];
    for (var _ci = 0; _ci < _REQUIRED_CONSTANTS.length; _ci++) {
        if (typeof C[_REQUIRED_CONSTANTS[_ci]] === 'undefined'
            || C[_REQUIRED_CONSTANTS[_ci]] === null) {
            throw new Error(
                'ResidenceSystem: HouseholdConstants.' +
                _REQUIRED_CONSTANTS[_ci] + ' is missing. ' +
                'The loaded household-constants.js is too old.'
            );
        }
    }

    // Aliased references. These point at the SAME frozen objects as
    // HouseholdConstants, so a consumer reading
    // window.ResidenceSystem.RESIDENCE_TYPES and a consumer reading
    // window.HouseholdConstants.RESIDENCE_TYPES see the SAME catalog.
    var RESIDENCE_TYPES = C.RESIDENCE_TYPES;
    var RESIDENCE_STATUS = C.RESIDENCE_STATUS;
    var RENTAL_STATUS = C.RENTAL_STATUS;
    var RESIDENCE_CONDITIONS = C.RESIDENCE_CONDITIONS;
    var CONDITION_MULTIPLIER = C.CONDITION_MULTIPLIER;

    // Thresholds. Same sourcing discipline: the canonical numbers live
    // in HouseholdConstants.THRESHOLDS. Missing values would silently
    // break the caps in _pushTimeline / _pushHistory / rent payment
    // tracking — so require them here.
    if (typeof C.THRESHOLDS.MAX_TIMELINE_ENTRIES !== 'number'
        || typeof C.THRESHOLDS.MAX_HISTORY_ENTRIES !== 'number'
        || typeof C.THRESHOLDS.MAX_RENTAL_HISTORY !== 'number'
        || typeof C.THRESHOLDS.MAX_RENT_PAYMENTS !== 'number') {
        throw new Error(
            'ResidenceSystem: HouseholdConstants.THRESHOLDS is missing ' +
            'one or more required caps ' +
            '(MAX_TIMELINE_ENTRIES, MAX_HISTORY_ENTRIES, ' +
            'MAX_RENTAL_HISTORY, MAX_RENT_PAYMENTS).'
        );
    }
    var MAX_TIMELINE_ENTRIES = C.THRESHOLDS.MAX_TIMELINE_ENTRIES;
    var MAX_HISTORY_ENTRIES = C.THRESHOLDS.MAX_HISTORY_ENTRIES;
    var MAX_RENTAL_HISTORY = C.THRESHOLDS.MAX_RENTAL_HISTORY;
    var MAX_RENT_PAYMENTS = C.THRESHOLDS.MAX_RENT_PAYMENTS;

    // =========================================================================
    // 1b. CROSS-DOMAIN PRESENCE CHECKS (call time)
    // =========================================================================
    //
    // HouseholdCommands and HouseholdQueries are OPTIONAL dependencies.
    // Resolve them at CALL time, not load time. See CROSS-DOMAIN PRESENCE
    // CHECKS (P3-3) in the module header for the historical fragility
    // this fixes.
    //
    // The P0-3 fix in household-commands.js established this pattern for
    // its own optional ResidenceSystem / IndustryCommands dependencies.
    // This module now uses the same pattern for its own optional
    // HouseholdCommands / HouseholdQueries dependencies. Both are
    // consistent: the answer to "is the optional dependency available?"
    // depends on state at command time, not state at load time.

    function _householdCommandsAvailable() {
        return typeof window.HouseholdCommands !== 'undefined'
            && window.HouseholdCommands !== null;
    }

    function _householdQueriesAvailable() {
        return typeof window.HouseholdQueries !== 'undefined'
            && window.HouseholdQueries !== null;
    }

    // =========================================================================
    // 2. RESULT HELPERS
    // =========================================================================

    function _ok(data) {
        return { success: true, data: data === undefined ? null : data };
    }
    function _fail(code, reason, extra) {
        var result = { success: false, code: code, reason: reason || code };
        if (extra) {
            for (var k in extra) {
                if (Object.prototype.hasOwnProperty.call(extra, k)) {
                    result[k] = extra[k];
                }
            }
        }
        return result;
    }
    function _resolveYear(value) {
        if (value === undefined || value === null) return _getCurrentYear();
        if (typeof value !== 'number' || !isFinite(value)) return null;
        return value;
    }
    function _resolveInt(value, fallback) {
        if (value === undefined || value === null) return fallback;
        if (typeof value !== 'number' || !isFinite(value)) return null;
        return Math.floor(value);
    }

    // =========================================================================
    // 3. CANONICAL STORAGE
    // =========================================================================

    function _getResidencesArray() {
        if (typeof window.masterData === 'undefined' || !window.masterData.data) {
            throw new Error('ResidenceSystem: masterData.data is required');
        }
        if (!Array.isArray(window.masterData.data.residences)) {
            window.masterData.data.residences = [];
        }
        return window.masterData.data.residences;
    }

    function _ensureResidenceShape(r) {
        if (!r || typeof r !== 'object') return;
        if (!Array.isArray(r.units))               r.units = [];
        if (!Array.isArray(r.history))             r.history = [];
        if (!Array.isArray(r.timeline))            r.timeline = [];
        if (!Array.isArray(r.nameHistory))         r.nameHistory = [];
        if (!Array.isArray(r.associationHistory))  r.associationHistory = [];
        if (!Array.isArray(r.vacancyHistory))      r.vacancyHistory = [];
        if (!Array.isArray(r.damageHistory))       r.damageHistory = [];
        if (!Array.isArray(r.ownershipHistory))    r.ownershipHistory = [];
        if (!Array.isArray(r.valueHistory))        r.valueHistory = [];
        if (!Array.isArray(r.rentalHistory))       r.rentalHistory = [];
        if (!Array.isArray(r.rentPayments))        r.rentPayments = [];
        if (!Array.isArray(r.staffPositions))      r.staffPositions = [];
        if (!Array.isArray(r.staffAssignments))    r.staffAssignments = [];
        if (!Array.isArray(r.features))            r.features = [];
    }

    function _detectDuplicates(records) {
        var seen = new Set();
        var dupes = [];
        for (var i = 0; i < records.length; i++) {
            var r = records[i];
            if (!r || typeof r !== 'object') {
                dupes.push({ index: i, id: null, reason: 'non-object' });
                continue;
            }
            if (!r.id) {
                dupes.push({ index: i, id: null, reason: 'missing id' });
                continue;
            }
            if (seen.has(r.id)) {
                dupes.push({ index: i, id: r.id, reason: 'duplicate id' });
            } else {
                seen.add(r.id);
            }
        }
        return dupes;
    }

    function hydrateFromMasterData() {
        var all = _getResidencesArray();
        for (var i = 0; i < all.length; i++) {
            _ensureResidenceShape(all[i]);
        }
        var dupes = _detectDuplicates(all);
        if (dupes.length > 0) {
            throw new Error(
                'ResidenceSystem.hydrateFromMasterData: duplicate residence ids: ' +
                JSON.stringify(dupes.slice(0, 5))
            );
        }
    }

    // =========================================================================
    // 4. COMMIT TAIL + PERSIST BOUNDARY
    // =========================================================================
    //
    // _commit runs four steps at every mutation boundary:
    //   1. hydrate   — ensures shape (cheap; no cache to rebuild)
    //   2. markDirty — schedules a debounced save via storage
    //   3. invalidateAccessorCaches — clears the accessor id-map cache so
    //                                 getPlaceById and getHouseholdById
    //                                 see the new data
    //   4. dispatch  — emits the cross-domain CustomEvent
    //
    // The accessor cache invalidation matches character-state.js and
    // household-commands.js. Without it, industry-queries._resolveOwnerName
    // returns stale residence names after a rename, and
    // industry-state.validateIntegrity's place-owner cross-check reports
    // false positives against the pre-mutation residence name.

    function _hydrateState() {
        try {
            var all = _getResidencesArray();
            for (var i = 0; i < all.length; i++) {
                _ensureResidenceShape(all[i]);
            }
        } catch (e) {
            if (typeof console !== 'undefined' && console.warn) {
                console.warn('ResidenceSystem: hydrate on commit failed', e);
            }
        }
    }

    function _markDirty() {
        if (typeof window.markDataDirty === 'function') {
            try {
                window.markDataDirty();
            } catch (e) {
                if (typeof console !== 'undefined' && console.warn) {
                    console.warn('ResidenceSystem: markDataDirty threw', e);
                }
            }
        }
    }

    /**
     * Invalidates the accessor cache (accessors.js), if present.
     *
     * Called at every mutation boundary, matching
     * character-state.js::_emitChange and household-commands.js::_commit.
     * Without this, getPlaceById returns stale residence records after a
     * residence write.
     *
     * Defensive: if accessors.js is not loaded, the call is a no-op.
     *
     * @private
     */
    function _invalidateAccessorCaches() {
        if (typeof window.invalidateAccessorCaches === 'function') {
            try {
                window.invalidateAccessorCaches();
            } catch (e) {
                if (typeof console !== 'undefined' && console.warn) {
                    console.warn(
                        'ResidenceSystem: invalidateAccessorCaches threw', e
                    );
                }
            }
        }
    }

    function _dispatch(eventName, payload) {
        if (typeof window.dispatchEvent !== 'function') return;
        if (typeof window.CustomEvent !== 'function') return;
        try {
            window.dispatchEvent(new window.CustomEvent(eventName, {
                detail: payload || {}
            }));
        } catch (e) {
            if (typeof console !== 'undefined' && console.warn) {
                console.warn('ResidenceSystem: failed to dispatch ' +
                    eventName, e);
            }
        }
    }

    function _commit(eventName, payload) {
        _hydrateState();
        _markDirty();
        _invalidateAccessorCaches();
        if (eventName) _dispatch(eventName, payload);
    }

    function persist() {
        try {
            var ok = _saveMasterData();
            if (ok === false) {
                return _fail('SAVE_FAILED', 'saveMasterData returned false');
            }
            return _ok(null);
        } catch (e) {
            return _fail('SAVE_FAILED',
                e && e.message ? e.message : 'Unknown save error');
        }
    }

    // =========================================================================
    // 5. INTERNAL RECORD ACCESS
    // =========================================================================

    function _getResidenceRecord(residenceId) {
        if (!residenceId) return null;
        var all = _getResidencesArray();
        for (var i = 0; i < all.length; i++) {
            if (all[i].id === residenceId) {
                _ensureResidenceShape(all[i]);
                return all[i];
            }
        }
        return null;
    }

    function _getAllResidenceRecords(options) {
        options = options || {};
        var all = _getResidencesArray();
        for (var i = 0; i < all.length; i++) _ensureResidenceShape(all[i]);
        if (options.includeDemolished) return all.slice();
        var result = [];
        for (var j = 0; j < all.length; j++) {
            if (all[j] && all[j].isDemolished !== true) result.push(all[j]);
        }
        return result;
    }

    // =========================================================================
    // 6. PROJECTIONS
    // =========================================================================

    function _snapshotResidence(r) {
        if (!r) return null;
        return {
            id: r.id,
            name: r.name,
            locationId: r.locationId || null,
            locationName: r.locationName || null,
            typeId: r.typeId || null,
            typeName: r.typeName || null,
            isMultiUnit: r.isMultiUnit === true,
            capacity: r.capacity !== undefined ? r.capacity : null,
            status: r.status || null,
            condition: r.condition || null,
            estimatedValue: r.estimatedValue !== undefined ? r.estimatedValue : null,
            builtYear: r.builtYear !== undefined ? r.builtYear : null,
            foundedYear: r.foundedYear !== undefined ? r.foundedYear : null,
            lastRenovated: r.lastRenovated !== undefined ? r.lastRenovated : null,
            notes: r.notes || '',
            description: r.description || '',
            features: Array.isArray(r.features) ? r.features.slice() : [],

            isDemolished: r.isDemolished === true,
            demolishedYear: r.demolishedYear !== undefined ? r.demolishedYear : null,
            demolishedReason: r.demolishedReason || null,

            unitCount: Array.isArray(r.units) ? r.units.length : 0,
            occupiedUnits: _countOccupiedUnits(r),
            vacantUnits: _countVacantUnits(r),
            isVacant: _isResidenceVacant(r),

            ownerType: r.ownerType || null,
            ownerId: r.ownerId || null,
            ownerName: r.ownerName || null,
            ownerSince: r.ownerSince !== undefined ? r.ownerSince : null,
            renterType: r.renterType || null,
            renterId: r.renterId || null,
            renterName: r.renterName || null,
            rentAmount: r.rentAmount !== undefined ? r.rentAmount : 0,
            rentStartYear: r.rentStartYear !== undefined ? r.rentStartYear : null,
            rentalStatus: r.rentalStatus || RENTAL_STATUS.VACANT
        };
    }

    function _snapshotUnit(u) {
        if (!u) return null;
        return {
            id: u.id,
            unitNumber: u.unitNumber,
            householdId: u.householdId || null,
            householdName: u.householdName || null,
            isVacant: u.isVacant === true,
            isDemolished: u.isDemolished === true,
            assignedYear: u.assignedYear !== undefined ? u.assignedYear : null,
            vacantYear: u.vacantYear !== undefined ? u.vacantYear : null,
            notes: u.notes || '',
            associationHistory: Array.isArray(u.associationHistory)
                ? JSON.parse(JSON.stringify(u.associationHistory))
                : []
        };
    }

    // =========================================================================
    // 7. DERIVED HELPERS (pure)
    // =========================================================================

    function _countOccupiedUnits(r) {
        if (!r || !Array.isArray(r.units)) return 0;
        var n = 0;
        for (var i = 0; i < r.units.length; i++) {
            var u = r.units[i];
            if (!u.isDemolished && !u.isVacant && u.householdId) n++;
        }
        return n;
    }

    function _countVacantUnits(r) {
        if (!r || !Array.isArray(r.units)) return 0;
        var n = 0;
        for (var i = 0; i < r.units.length; i++) {
            var u = r.units[i];
            if (!u.isDemolished && u.isVacant) n++;
        }
        return n;
    }

    function _countDemolishedUnits(r) {
        if (!r || !Array.isArray(r.units)) return 0;
        var n = 0;
        for (var i = 0; i < r.units.length; i++) {
            if (r.units[i].isDemolished) n++;
        }
        return n;
    }

    function _isResidenceVacant(r) {
        if (!r) return true;
        var units = Array.isArray(r.units) ? r.units : [];
        if (units.length === 0) return true;
        for (var i = 0; i < units.length; i++) {
            if (!units[i].isDemolished && !units[i].isVacant && units[i].householdId) {
                return false;
            }
        }
        return true;
    }

    // =========================================================================
    // 8. TIMELINE / HISTORY HELPERS
    // =========================================================================

    function _pushTimeline(r, event) {
        if (!Array.isArray(r.timeline)) r.timeline = [];
        r.timeline.push({
            year: event.year !== undefined ? event.year : _getCurrentYear(),
            type: event.type || 'event',
            details: event.details || '',
            householdName: event.householdName || null,
            unitNumber: event.unitNumber !== undefined ? event.unitNumber : null,
            timestamp: Date.now()
        });
        if (r.timeline.length > MAX_TIMELINE_ENTRIES) {
            r.timeline = r.timeline.slice(-MAX_TIMELINE_ENTRIES);
        }
    }

    /**
     * Records a history entry.
     *
     * The `year` parameter is optional. When omitted, the entry is
     * tagged with the current simulation year. Callers that have an
     * explicit year in scope (from a caller-supplied argument) MUST
     * pass it, so a multi-year simulation advance tags history entries
     * with the simulated year rather than wall-clock now.
     *
     * Prior revisions always used getCurrentYearSafe() here, which
     * meant every entry in a 20-year advance was tagged with the same
     * wall-clock year.
     *
     * @private
     */
    function _pushHistory(r, action, details, actorId, year) {
        if (!Array.isArray(r.history)) r.history = [];
        r.history.push({
            year: (year !== undefined && year !== null)
                ? year
                : _getCurrentYear(),
            action: action,
            details: details,
            actorId: actorId || null,
            timestamp: Date.now()
        });
        if (r.history.length > MAX_HISTORY_ENTRIES) {
            r.history = r.history.slice(-MAX_HISTORY_ENTRIES);
        }
    }

    /**
     * Records a reverse-index failure in the residence's damageHistory.
     * This is the audit trail: even if a caller ignores the
     * reverseIndexFailed field, the failure persists here.
     *
     * @private
     */
    function _recordReverseIndexFailure(r, householdId, unitNumber, reason) {
        if (!Array.isArray(r.damageHistory)) r.damageHistory = [];
        r.damageHistory.push({
            year: _getCurrentYear(),
            type: 'reverse_index_failure',
            householdId: householdId,
            unitNumber: unitNumber,
            reason: reason || 'unknown',
            timestamp: Date.now()
        });
    }

    /**
     * Records a vacancy transition in the residence's vacancyHistory.
     * Called by every path that empties the residence (or a unit):
     *   - markUnitVacant
     *   - markResidenceVacant
     *   - deleteResidence (force path)
     *   - demolishResidence
     *
     * @private
     */
    function _pushVacancyHistory(r, year, reason, affectedHouseholds) {
        if (!Array.isArray(r.vacancyHistory)) r.vacancyHistory = [];
        r.vacancyHistory.push({
            startedVacantYear: year,
            reason: reason || 'Vacated',
            endedVacantYear: null,
            endedByHouseholdId: null,
            endedByHouseholdName: null,
            affectedHouseholds: Array.isArray(affectedHouseholds)
                ? affectedHouseholds.slice()
                : []
        });
    }

    // =========================================================================
    // 9. HOUSEHOLD REVERSE INDEX (via HouseholdCommands)
    // =========================================================================
    //
    // Presence checks are CALL-TIME via _householdCommandsAvailable().
    // See CROSS-DOMAIN PRESENCE CHECKS (P3-3) in the header.

    function _associateHouseholdReverseIndex(householdId, r, unitNumber, year, notes) {
        if (!_householdCommandsAvailable()) {
            return _fail('HOUSEHOLD_COMMANDS_UNAVAILABLE',
                'HouseholdCommands not available');
        }
        var hc = window.HouseholdCommands;
        if (typeof hc.associateWithResidence !== 'function') {
            return _fail('HOUSEHOLD_METHOD_UNAVAILABLE',
                'HouseholdCommands.associateWithResidence not available');
        }
        return hc.associateWithResidence(householdId, r.id, {
            residenceName: r.name,
            residenceType: r.typeId,
            year: year,
            unitNumber: unitNumber,
            notes: notes || ''
        });
    }

    function _disassociateHouseholdReverseIndex(householdId, r, unitNumber, year, reason) {
        if (!_householdCommandsAvailable()) {
            return _fail('HOUSEHOLD_COMMANDS_UNAVAILABLE',
                'HouseholdCommands not available');
        }
        var hc = window.HouseholdCommands;
        if (typeof hc.disassociateFromResidence !== 'function') {
            return _fail('HOUSEHOLD_METHOD_UNAVAILABLE',
                'HouseholdCommands.disassociateFromResidence not available');
        }
        return hc.disassociateFromResidence(householdId, r.id, reason, year);
    }

    // =========================================================================
    // 10. RESIDENCE CRUD
    // =========================================================================

    function createResidence(name, locationId, typeId, options) {
        options = options || {};
        if (!name || typeof name !== 'string' || name.trim() === '') {
            return _fail('INVALID_NAME', 'Residence name is required');
        }
        var place = _getPlaceById(locationId);
        if (!place) return _fail('LOCATION_NOT_FOUND', 'Location not found');

        var type = RESIDENCE_TYPES[String(typeId || '').toLowerCase()];
        if (!type) return _fail('INVALID_TYPE', 'Unknown residence type');

        var year = _resolveYear(options.builtYear);
        if (year === null) return _fail('INVALID_YEAR', 'Invalid built year');

        var initialValue = options.estimatedValue !== undefined ? Number(options.estimatedValue) : 500;
        if (typeof initialValue !== 'number' || !isFinite(initialValue) || initialValue < 0) {
            return _fail('INVALID_VALUE', 'Estimated value must be a non-negative finite number');
        }
        var id = _generateId('res');
        var residence = {
            id: id,
            name: name.trim(),
            locationId: locationId,
            locationName: place.displayName || place.name || 'Unknown',
            typeId: type.id,
            typeName: type.name,
            isMultiUnit: type.isMultiUnit,
            capacity: type.capacity,
            units: [],
            foundedYear: year,
            builtYear: year,
            status: RESIDENCE_STATUS.ACTIVE,
            condition: options.condition || 'good',
            estimatedValue: initialValue,
            valueHistory: [{ year: year, value: initialValue, sequence: 0, method: 'initial' }],
            notes: options.notes || '',
            description: options.description || '',
            features: Array.isArray(options.features) ? options.features.slice() : [],
            history: [],
            timeline: [{
                year: year,
                type: 'built',
                details: 'Residence "' + name.trim() + '" was built',
                timestamp: Date.now()
            }],
            nameHistory: [{
                oldName: null,
                newName: name.trim(),
                year: year,
                reason: 'Built',
                changedBy: options.founderId || null,
                timestamp: Date.now()
            }],
            associationHistory: [],
            vacancyHistory: [],
            damageHistory: [],
            isDemolished: false,
            demolishedYear: null,
            demolishedReason: null,

            ownerType: options.ownerType || null,
            ownerId: options.ownerId || null,
            ownerName: options.ownerName || null,
            ownerSince: options.ownerSince || null,
            ownershipHistory: options.ownerType && options.ownerId ? [{
                ownerType: options.ownerType,
                ownerId: options.ownerId,
                ownerName: options.ownerName || null,
                year: typeof options.ownerSince === 'number' ? options.ownerSince : year,
                sequence: 0,
                action: 'created'
            }] : [],

            renterType: null,
            renterId: null,
            renterName: null,
            rentAmount: 0,
            rentStartYear: null,
            rentEffectiveYear: null,
            rentalStatus: RENTAL_STATUS.VACANT,
            rentalHistory: [],
            rentPayments: [],

            staffPositions: [],
            staffAssignments: [],

            maxUnits: options.maxUnits !== undefined ? options.maxUnits : 20,
            lastUpdated: year,
            createdAt: Date.now()
        };

        if (type.isMultiUnit) {
            var unitCount = _resolveInt(options.unitCount,
                Math.min(10, Math.max(1, Math.floor(type.capacity / 3))));
            if (unitCount === null || unitCount < 1) unitCount = 1;
            for (var i = 1; i <= unitCount; i++) {
                residence.units.push(_makeUnit(i));
            }
        } else {
            residence.units.push(_makeUnit(1));
        }

        _getResidencesArray().push(residence);

        _commit('residenceCreated', {
            residenceId: id,
            name: residence.name,
            typeId: type.id,
            locationId: locationId,
            year: year
        });

        if (typeof window.logEvent === 'function') {
            window.logEvent('residence', 'Residence Created',
                'Created residence: ' + residence.name + ' (' + type.name + ')', []);
        }

        return _ok({ residenceId: id });
    }

    function _makeUnit(unitNumber) {
        return {
            id: _generateId('unit'),
            unitNumber: unitNumber,
            householdId: null,
            householdName: null,
            isVacant: true,
            isDemolished: false,
            assignedYear: null,
            vacantYear: null,
            notes: '',
            associationHistory: []
        };
    }

    var _ALLOWED_RESIDENCE_UPDATE_FIELDS = {
        locationId: true,
        condition: true,
        notes: true,
        description: true,
        estimatedValue: true,
        builtYear: true,
        foundedYear: true,
        features: true,
        maxUnits: true,
        status: true,
        year: true
    };

    var _DOMAIN_OWNED_RESIDENCE_FIELDS = {
        name: 'Use ResidenceSystem.updateResidenceName.',
        ownerType: 'Use ResidenceSystem.setResidenceOwner.',
        ownerId: 'Use ResidenceSystem.setResidenceOwner.',
        ownerName: 'Use ResidenceSystem.setResidenceOwner.',
        ownerSince: 'Use ResidenceSystem.setResidenceOwner.',
        renterType: 'Use ResidenceSystem.setResidenceRenter.',
        renterId: 'Use ResidenceSystem.setResidenceRenter.',
        renterName: 'Use ResidenceSystem.setResidenceRenter.',
        rentAmount: 'Use ResidenceSystem.setResidenceRenter or updateResidenceRent.',
        rentStartYear: 'Use ResidenceSystem.setResidenceRenter.',
        rentEffectiveYear: 'Use ResidenceSystem.updateResidenceRent.',
        rentalStatus: 'Derived from setResidenceRenter / endResidenceRental.',
        units: 'Use ResidenceSystem.addUnit / removeUnit / assignHouseholdToUnit.',
        history: 'System-managed.',
        timeline: 'System-managed.',
        nameHistory: 'Use ResidenceSystem.updateResidenceName.',
        associationHistory: 'System-managed.',
        vacancyHistory: 'System-managed.',
        damageHistory: 'System-managed.',
        ownershipHistory: 'Use ResidenceSystem.setResidenceOwner.',
        rentalHistory: 'System-managed.',
        rentPayments: 'Use ResidenceSystem.recordRentPayment.',
        staffPositions: 'Use ResidenceSystem.addStaffPosition / updateStaffPosition / removeStaffPosition.',
        staffAssignments: 'Use ResidenceSystem.assignCharacterToStaffPosition / endStaffAssignment / deleteStaffAssignment.',
        isDemolished: 'Use ResidenceSystem.demolishResidence.',
        demolishedYear: 'Use ResidenceSystem.demolishResidence.',
        demolishedReason: 'Use ResidenceSystem.demolishResidence.'
    };

    function updateResidence(residenceId, updates) {
        if (!updates || typeof updates !== 'object') {
            return _fail('INVALID_INPUT', 'Updates object is required');
        }

        var r = _getResidenceRecord(residenceId);
        if (!r) return _fail('NOT_FOUND', 'Residence not found');

        for (var key in updates) {
            if (!Object.prototype.hasOwnProperty.call(updates, key)) continue;
            if (_ALLOWED_RESIDENCE_UPDATE_FIELDS[key]) continue;
            if (_DOMAIN_OWNED_RESIDENCE_FIELDS[key]) {
                return _fail('DOMAIN_OWNED_FIELD',
                    'Field "' + key + '" is owned by another command. ' +
                    _DOMAIN_OWNED_RESIDENCE_FIELDS[key]);
            }
            return _fail('UNKNOWN_FIELD',
                'Field "' + key + '" is not an allowed residence field');
        }

        if (updates.year !== undefined && updates.estimatedValue === undefined) {
            return _fail('INVALID_INPUT', 'An effective year is currently supported only for valuation updates');
        }
        var year = updates.year === undefined ? _getCurrentYear() : _resolveYear(updates.year);
        if (year === null) return _fail('INVALID_YEAR', 'A valid effective year is required');
        if (updates.estimatedValue !== undefined) {
            var nextValue = Number(updates.estimatedValue);
            if (!isFinite(nextValue) || nextValue < 0) return _fail('INVALID_VALUE', 'Estimated value must be a non-negative finite number');
            if (typeof r.builtYear === 'number' && year < r.builtYear) return _fail('INVALID_YEAR', 'Valuation year cannot precede the residence build year');
        }
        var changed = [];

        if (updates.locationId !== undefined) {
            var place = _getPlaceById(updates.locationId);
            if (!place) return _fail('LOCATION_NOT_FOUND', 'Location not found');
            r.locationId = updates.locationId;
            r.locationName = place.displayName || place.name || 'Unknown';
            changed.push('locationId');
        }

        var scalarFields = ['condition', 'notes', 'description',
            'builtYear', 'foundedYear', 'features', 'maxUnits'];
        for (var i = 0; i < scalarFields.length; i++) {
            var k = scalarFields[i];
            if (updates[k] !== undefined) {
                r[k] = updates[k];
                changed.push(k);
            }
        }

        if (updates.estimatedValue !== undefined) {
            if (!Array.isArray(r.valueHistory)) r.valueHistory = [];
            var previousValue = null;
            r.valueHistory.forEach(function (entry, index) {
                if (!entry || typeof entry.year !== 'number' || entry.year > year) return;
                var sequence = typeof entry.sequence === 'number' ? entry.sequence : index;
                if (!previousValue || entry.year > previousValue.year ||
                    (entry.year === previousValue.year && sequence >= previousValue.sequence)) {
                    previousValue = { year: entry.year, sequence: sequence, value: entry.value };
                }
            });
            if (!previousValue || Number(previousValue.value) !== nextValue) {
                r.valueHistory.push({
                    year: year,
                    sequence: r.valueHistory.length,
                    value: nextValue,
                    method: 'manual'
                });
                r.valueHistory.sort(function (a, b) {
                    return a.year - b.year || (a.sequence || 0) - (b.sequence || 0);
                });
                var latestValue = r.valueHistory[r.valueHistory.length - 1];
                r.estimatedValue = latestValue.value;
                changed.push('estimatedValue');
            }
        }

        if (updates.status !== undefined && updates.status !== r.status) {
            var oldStatus = r.status;
            r.status = updates.status;
            changed.push('status');
            _pushTimeline(r, {
                year: year,
                type: 'status_changed',
                details: 'Status: ' + oldStatus + ' -> ' + r.status
            });
        }

        if (changed.length === 0) {
            return _ok({ residenceId: residenceId, changed: false });
        }

        r.lastUpdated = typeof r.lastUpdated === 'number' ? Math.max(r.lastUpdated, year) : year;

        _commit('residenceUpdated', {
            residenceId: residenceId,
            changed: changed,
            year: year
        });

        return _ok({ residenceId: residenceId, changed: changed });
    }

    /**
     * Deletes a residence.
     *
     * Force-delete path (occupied units): disassociates every occupied
     * household, records a vacancyHistory entry (unified accounting),
     * and removes the residence from the canonical array.
     */
    function deleteResidence(residenceId, options) {
        options = options || {};
        var all = _getResidencesArray();
        var idx = -1;
        for (var i = 0; i < all.length; i++) {
            if (all[i].id === residenceId) { idx = i; break; }
        }
        if (idx === -1) return _fail('NOT_FOUND', 'Residence not found');

        var r = all[idx];
        var occupied = _countOccupiedUnits(r);
        if (occupied > 0 && options.force !== true) {
            return _fail('OCCUPIED_UNITS',
                'Cannot delete residence with occupied units');
        }

        var affectedHouseholds = [];
        var reverseIndexFailures = [];
        var reverseIndexFailed = false;

        if (occupied > 0) {
            var year = _getCurrentYear();
            for (var j = 0; j < r.units.length; j++) {
                var unit = r.units[j];
                if (!unit.isDemolished && !unit.isVacant && unit.householdId) {
                    affectedHouseholds.push({
                        householdId: unit.householdId,
                        householdName: unit.householdName,
                        unitNumber: unit.unitNumber
                    });
                    var dis = _disassociateHouseholdFromUnit(
                        r, unit, year, 'Residence deleted');
                    if (!dis.success) {
                        reverseIndexFailed = true;
                        reverseIndexFailures.push({
                            householdId: unit.householdId,
                            unitNumber: unit.unitNumber,
                            reason: dis.reason
                        });
                    }
                }
            }

            // Unified vacancy accounting — this is the path that used to
            // silently skip it.
            _pushVacancyHistory(r, year, 'Residence deleted',
                affectedHouseholds);
        }

        all.splice(idx, 1);

        _commit('residenceDeleted', {
            residenceId: residenceId,
            name: r.name,
            affectedHouseholds: affectedHouseholds,
            reverseIndexFailed: reverseIndexFailed
        });

        if (typeof window.logEvent === 'function') {
            window.logEvent('residence', 'Residence Deleted',
                'Deleted residence: ' + r.name, []);
        }

        return _ok({
            residenceId: residenceId,
            affectedHouseholds: affectedHouseholds,
            reverseIndexFailed: reverseIndexFailed,
            reverseIndexFailures: reverseIndexFailures
        });
    }

    // =========================================================================
    // 11. UNIT OPERATIONS
    // =========================================================================

    function addUnit(residenceId, options) {
        options = options || {};
        var r = _getResidenceRecord(residenceId);
        if (!r) return _fail('NOT_FOUND', 'Residence not found');
        if (!r.isMultiUnit) {
            return _fail('NOT_MULTI_UNIT',
                'Cannot add units to a single-unit residence');
        }

        var maxUnits = r.maxUnits !== undefined ? r.maxUnits : 20;
        if (r.units.length >= maxUnits) {
            return _fail('MAX_UNITS', 'Maximum units reached (' + maxUnits + ')');
        }

        var unitNumber = _resolveInt(options.unitNumber, r.units.length + 1);
        if (unitNumber === null || unitNumber < 1) {
            return _fail('INVALID_UNIT_NUMBER',
                'Unit number must be a positive integer');
        }
        for (var i = 0; i < r.units.length; i++) {
            if (r.units[i].unitNumber === unitNumber) {
                return _fail('DUPLICATE_UNIT', 'Unit number already exists');
            }
        }

        var year = _getCurrentYear();
        var unit = _makeUnit(unitNumber);
        unit.notes = options.notes || '';
        r.units.push(unit);
        r.lastUpdated = year;

        _pushHistory(r, 'unit_added', 'Added Unit ' + unitNumber, null, year);
        _pushTimeline(r, {
            year: year,
            type: 'unit_added',
            details: 'Unit ' + unitNumber + ' was added',
            unitNumber: unitNumber
        });

        _commit('residenceUnitAdded', {
            residenceId: residenceId,
            unitNumber: unitNumber
        });

        return _ok({
            residenceId: residenceId,
            unitNumber: unitNumber,
            unitId: unit.id
        });
    }

    function removeUnit(residenceId, unitNumber, options) {
        options = options || {};
        var r = _getResidenceRecord(residenceId);
        if (!r) return _fail('NOT_FOUND', 'Residence not found');

        var idx = -1;
        for (var i = 0; i < r.units.length; i++) {
            if (r.units[i].unitNumber === unitNumber) { idx = i; break; }
        }
        if (idx === -1) return _fail('UNIT_NOT_FOUND', 'Unit not found');

        var unit = r.units[idx];
        if (unit.isDemolished) {
            return _fail('UNIT_DEMOLISHED', 'Unit already demolished');
        }

        if (!unit.isVacant && options.force !== true) {
            return _fail('UNIT_OCCUPIED', 'Unit is occupied');
        }

        var year = _getCurrentYear();
        var reverseIndexFailed = false;
        var reverseIndexReason = null;

        if (!unit.isVacant && unit.householdId) {
            var dis = _disassociateHouseholdFromUnit(
                r, unit, year, options.reason || 'Unit removed'
            );
            if (!dis.success) {
                reverseIndexFailed = true;
                reverseIndexReason = dis.reason;
            }
        }

        r.units.splice(idx, 1);
        r.lastUpdated = year;

        _pushHistory(r, 'unit_removed',
            'Removed Unit ' + unitNumber +
            (options.reason ? ' (' + options.reason + ')' : ''),
            null, year);
        _pushTimeline(r, {
            year: year,
            type: 'unit_removed',
            details: 'Unit ' + unitNumber + ' was removed' +
                (options.reason ? ' (' + options.reason + ')' : ''),
            unitNumber: unitNumber
        });

        _commit('residenceUnitRemoved', {
            residenceId: residenceId,
            unitNumber: unitNumber,
            reverseIndexFailed: reverseIndexFailed
        });

        return _ok({
            residenceId: residenceId,
            unitNumber: unitNumber,
            reverseIndexFailed: reverseIndexFailed,
            reverseIndexReason: reverseIndexReason
        });
    }

    function assignHouseholdToUnit(residenceId, unitNumber, householdId,
                                   householdName, year, options) {
        options = options || {};
        var r = _getResidenceRecord(residenceId);
        if (!r) return _fail('NOT_FOUND', 'Residence not found');

        var unit = null;
        for (var i = 0; i < r.units.length; i++) {
            if (r.units[i].unitNumber === unitNumber) {
                unit = r.units[i];
                break;
            }
        }
        if (!unit) return _fail('UNIT_NOT_FOUND', 'Unit not found');
        if (unit.isDemolished) return _fail('UNIT_DEMOLISHED', 'Unit is demolished');
        if (!unit.isVacant) return _fail('UNIT_OCCUPIED', 'Unit is already occupied');
        if (unit.householdId) {
            return _fail('UNIT_OCCUPANCY_INCONSISTENT',
                'Vacant unit still contains a Household reference');
        }

        // Both sides of this relationship are required. Do not proceed with
        // an unverifiable household or a missing reverse-index writer.
        if (!_householdQueriesAvailable()
            || typeof window.HouseholdQueries.getHousehold !== 'function') {
            return _fail('HOUSEHOLD_QUERIES_UNAVAILABLE',
                'HouseholdQueries.getHousehold is required for residence assignment');
        }
        if (!_householdCommandsAvailable()
            || typeof window.HouseholdCommands.associateWithResidence !== 'function') {
            return _fail('HOUSEHOLD_COMMANDS_UNAVAILABLE',
                'HouseholdCommands.associateWithResidence is required for residence assignment');
        }

        var household = null;
        var householdRecord = null;
        try {
            household = window.HouseholdQueries.getHousehold(householdId);
            var householdState = window.HouseholdState;
            if (householdState && householdState._internal
                && typeof householdState._internal.getHouseholdRecord === 'function') {
                householdRecord = householdState._internal.getHouseholdRecord(householdId);
            }
        } catch (e) {
            return _fail('HOUSEHOLD_LOOKUP_FAILED',
                e && e.message ? e.message : 'Household lookup failed');
        }
        if (!household || !householdRecord) {
            return _fail('HOUSEHOLD_NOT_FOUND',
                'Household record could not be resolved from canonical state');
        }

        if (householdRecord.residenceId
            && householdRecord.residenceId !== residenceId) {
            return _fail('HOUSEHOLD_ALREADY_ASSIGNED',
                'Household is already associated with another residence; vacate it before reassignment');
        }
        var oldHouseholdResidence = {
            residenceId: householdRecord.residenceId,
            residenceName: householdRecord.residenceName,
            residenceType: householdRecord.residenceType,
            associatedYear: householdRecord.associatedYear,
            residenceUnitNumber: householdRecord.residenceUnitNumber,
            residenceNotes: householdRecord.residenceNotes
        };

        var y = _resolveYear(year);
        if (y === null) return _fail('INVALID_YEAR', 'Invalid assignment year');

        var resolvedHouseholdName = householdName || household.name || 'Unknown';

        // Snapshot the Residence side. The unit changes are staged first so
        // Household subscribers never observe a reverse reference to a unit
        // that is still vacant. If the Household write fails, restore these
        // exact Residence fields before returning.
        var residenceAssociationSnapshot = Array.isArray(r.associationHistory)
            ? r.associationHistory.map(function (entry) {
                if (!entry || typeof entry !== 'object') return entry;
                var copy = {};
                Object.keys(entry).forEach(function (key) { copy[key] = entry[key]; });
                return copy;
            }) : [];
        var unitSnapshots = [];
        for (var si = 0; si < r.units.length; si++) {
            var snapshotUnit = r.units[si];
            if (snapshotUnit === unit || (snapshotUnit.householdId === householdId
                && !snapshotUnit.isVacant)) {
                unitSnapshots.push({
                    unit: snapshotUnit,
                    householdId: snapshotUnit.householdId,
                    householdName: snapshotUnit.householdName,
                    isVacant: snapshotUnit.isVacant,
                    assignedYear: snapshotUnit.assignedYear,
                    vacantYear: snapshotUnit.vacantYear,
                    notes: snapshotUnit.notes,
                    associationHistory: Array.isArray(snapshotUnit.associationHistory)
                        ? snapshotUnit.associationHistory.map(function (entry) {
                            if (!entry || typeof entry !== 'object') return entry;
                            var copy = {};
                            Object.keys(entry).forEach(function (key) { copy[key] = entry[key]; });
                            return copy;
                        }) : []
                });
            }
        }

        var vacatedOthers = [];
        for (var j = 0; j < r.units.length; j++) {
            var other = r.units[j];
            if (other.unitNumber === unitNumber) continue;
            if (other.householdId === householdId && !other.isVacant) {
                // This is a same-residence unit move. The Household reverse
                // index already points to the destination, so close the old
                // unit history without clearing that newly-written index.
                if (!Array.isArray(other.associationHistory)) {
                    other.associationHistory = [];
                }
                for (var ah = other.associationHistory.length - 1; ah >= 0; ah--) {
                    var oldAssociation = other.associationHistory[ah];
                    if (oldAssociation.householdId === householdId
                        && !oldAssociation.endedYear) {
                        oldAssociation.endedYear = y;
                        oldAssociation.reason = 'Moved to Unit ' + unitNumber;
                        oldAssociation.timestamp = Date.now();
                        break;
                    }
                }
                if (Array.isArray(r.associationHistory)) {
                    for (var rh = r.associationHistory.length - 1; rh >= 0; rh--) {
                        var oldResidenceAssociation = r.associationHistory[rh];
                        if (oldResidenceAssociation.householdId === householdId
                            && oldResidenceAssociation.unitNumber === other.unitNumber
                            && !oldResidenceAssociation.endedYear) {
                            oldResidenceAssociation.endedYear = y;
                            oldResidenceAssociation.reason = 'Moved to Unit ' + unitNumber;
                            oldResidenceAssociation.timestamp = Date.now();
                            break;
                        }
                    }
                }
                other.householdId = null;
                other.householdName = null;
                other.isVacant = true;
                other.assignedYear = null;
                other.vacantYear = y;
                vacatedOthers.push({ unitNumber: other.unitNumber });
            }
        }

        if (!Array.isArray(unit.associationHistory)) unit.associationHistory = [];
        unit.householdId = householdId;
        unit.householdName = resolvedHouseholdName;
        unit.isVacant = false;
        unit.assignedYear = y;
        unit.vacantYear = null;
        unit.notes = options.notes || '';

        unit.associationHistory.push({
            householdId: householdId,
            householdName: resolvedHouseholdName,
            year: y,
            endedYear: null,
            reason: options.reason || 'Assigned',
            timestamp: Date.now()
        });

        if (!Array.isArray(r.associationHistory)) r.associationHistory = [];
        r.associationHistory.push({
            householdId: householdId,
            householdName: resolvedHouseholdName,
            unitNumber: unitNumber,
            year: y,
            endedYear: null,
            reason: options.reason || 'Assigned',
            timestamp: Date.now()
        });

        var reverseIndexResult = null;
        try {
            reverseIndexResult = _associateHouseholdReverseIndex(
                householdId, r, unitNumber, y, options.notes || ''
            );
        } catch (associationError) {
            reverseIndexResult = _fail('HOUSEHOLD_ASSOCIATION_FAILED',
                associationError && associationError.message
                    ? associationError.message : 'Household association threw');
        }
        if (!reverseIndexResult || reverseIndexResult.success !== true) {
            for (var restoreIndex = 0; restoreIndex < unitSnapshots.length; restoreIndex++) {
                var savedUnit = unitSnapshots[restoreIndex];
                savedUnit.unit.householdId = savedUnit.householdId;
                savedUnit.unit.householdName = savedUnit.householdName;
                savedUnit.unit.isVacant = savedUnit.isVacant;
                savedUnit.unit.assignedYear = savedUnit.assignedYear;
                savedUnit.unit.vacantYear = savedUnit.vacantYear;
                savedUnit.unit.notes = savedUnit.notes;
                savedUnit.unit.associationHistory = savedUnit.associationHistory;
            }
            r.associationHistory = residenceAssociationSnapshot;
            var householdRollback = null;
            try {
                if (oldHouseholdResidence.residenceId) {
                    householdRollback = window.HouseholdCommands.associateWithResidence(
                        householdId, oldHouseholdResidence.residenceId, {
                            residenceName: oldHouseholdResidence.residenceName,
                            residenceType: oldHouseholdResidence.residenceType,
                            year: oldHouseholdResidence.associatedYear,
                            unitNumber: oldHouseholdResidence.residenceUnitNumber,
                            notes: oldHouseholdResidence.residenceNotes || ''
                        }
                    );
                } else {
                    householdRollback = window.HouseholdCommands.disassociateFromResidence(
                        householdId, residenceId, 'Assignment rolled back', y
                    );
                }
            } catch (rollbackError) {
                householdRollback = null;
            }
            if (!householdRollback || householdRollback.success !== true) {
                return _fail('ROLLBACK_FAILED',
                    'Residence assignment failed and the original Household residence reference could not be restored',
                    { householdId: householdId, residenceId: residenceId });
            }
            return _fail(
                reverseIndexResult && reverseIndexResult.code
                    ? reverseIndexResult.code : 'HOUSEHOLD_ASSOCIATION_FAILED',
                reverseIndexResult && reverseIndexResult.reason
                    ? reverseIndexResult.reason
                    : 'Could not update the Household residence reference'
            );
        }

        r.lastUpdated = y;
        _pushHistory(r, 'unit_assigned',
            resolvedHouseholdName + ' assigned to Unit ' + unitNumber,
            null, y);
        _pushTimeline(r, {
            year: y,
            type: 'unit_assigned',
            details: resolvedHouseholdName + ' assigned to Unit ' + unitNumber,
            householdName: resolvedHouseholdName,
            unitNumber: unitNumber
        });

        _commit('residenceUnitAssigned', {
            residenceId: residenceId,
            unitNumber: unitNumber,
            householdId: householdId,
            year: y
        });

        return _ok({
            residenceId: residenceId,
            unitNumber: unitNumber,
            householdId: householdId,
            year: y,
            vacatedOthers: vacatedOthers,
            reverseIndexFailed: false,
            reverseIndexReason: null
        });
    }

    function markUnitVacant(residenceId, unitNumber, reason, year) {
        var r = _getResidenceRecord(residenceId);
        if (!r) return _fail('NOT_FOUND', 'Residence not found');

        var unit = null;
        for (var i = 0; i < r.units.length; i++) {
            if (r.units[i].unitNumber === unitNumber) {
                unit = r.units[i];
                break;
            }
        }
        if (!unit) return _fail('UNIT_NOT_FOUND', 'Unit not found');
        if (unit.isDemolished) return _fail('UNIT_DEMOLISHED', 'Unit is demolished');
        if (unit.isVacant) return _fail('UNIT_VACANT', 'Unit is already vacant');

        var y = _resolveYear(year);
        if (y === null) return _fail('INVALID_YEAR', 'Invalid year');

        var householdId = unit.householdId;
        var householdName = unit.householdName || 'Unknown';
        var reasonText = reason || 'Vacated';

        var dis = _disassociateHouseholdFromUnit(r, unit, y, reasonText);

        // Per-unit vacancy: also push a single-entry vacancyHistory so
        // the reader sees every vacancy transition (unified accounting).
        _pushVacancyHistory(r, y, 'Unit ' + unitNumber + ' vacated: ' + reasonText, [
            { householdId: householdId, householdName: householdName,
              unitNumber: unitNumber }
        ]);

        r.lastUpdated = y;

        _pushHistory(r, 'unit_vacated',
            'Vacated Unit ' + unitNumber + ' (' + householdName + '): ' + reasonText,
            null, y);
        _pushTimeline(r, {
            year: y,
            type: 'unit_vacated',
            details: 'Unit ' + unitNumber + ' vacated by ' + householdName +
                ' (' + reasonText + ')',
            householdName: householdName,
            unitNumber: unitNumber
        });

        _commit('residenceUnitVacated', {
            residenceId: residenceId,
            unitNumber: unitNumber,
            householdId: householdId,
            year: y
        });

        return _ok({
            residenceId: residenceId,
            unitNumber: unitNumber,
            householdId: householdId,
            year: y,
            reverseIndexFailed: !dis.success,
            reverseIndexReason: dis.success ? null : dis.reason
        });
    }

    /**
     * Disassociates a household from a unit.
     *
     * On reverse-index failure, this function:
     *   - returns the failure (caller sees success: false in the result),
     *   - records a damageHistory entry on the residence (audit trail).
     *
     * The unit's canonical occupancy (householdId, isVacant) is STILL
     * cleared — that side always succeeds. The reverse index (the
     * household's residenceId) is what may fail to clear, and that
     * failure is what gets recorded.
     */
    function _disassociateHouseholdFromUnit(r, unit, year, reason) {
        var householdId = unit.householdId;
        var unitNumber = unit.unitNumber;
        var householdState = window.HouseholdState;
        if (!householdState || !householdState._internal
            || typeof householdState._internal.getHouseholdRecord !== 'function') {
            return _fail('HOUSEHOLD_STATE_UNAVAILABLE',
                'HouseholdState canonical lookup is required to vacate an occupied unit');
        }
        var householdRecord = householdState._internal.getHouseholdRecord(householdId);
        if (!householdRecord || householdRecord.residenceId !== r.id
            || householdRecord.residenceUnitNumber !== unitNumber) {
            return _fail('HOUSEHOLD_REFERENCE_MISMATCH',
                'Household reverse reference does not match the occupied Residence unit');
        }

        // Clear the Household reverse index first. If this fails, preserve
        // canonical unit occupancy and its histories exactly as they were.
        var dis = _disassociateHouseholdReverseIndex(
            householdId, r, unitNumber, year, reason
        );
        if (!dis || dis.success !== true) {
            return _fail(
                dis && dis.code ? dis.code : 'HOUSEHOLD_DISASSOCIATION_FAILED',
                dis && dis.reason ? dis.reason :
                    'Could not clear the Household residence reference'
            );
        }

        if (!Array.isArray(unit.associationHistory)) unit.associationHistory = [];
        for (var i = unit.associationHistory.length - 1; i >= 0; i--) {
            var a = unit.associationHistory[i];
            if (a.householdId === householdId && !a.endedYear) {
                a.endedYear = year;
                a.reason = reason;
                a.timestamp = Date.now();
                break;
            }
        }

        if (Array.isArray(r.associationHistory)) {
            for (var j = r.associationHistory.length - 1; j >= 0; j--) {
                var ra = r.associationHistory[j];
                if (ra.householdId === householdId
                    && ra.unitNumber === unitNumber
                    && !ra.endedYear) {
                    ra.endedYear = year;
                    ra.reason = reason;
                    ra.timestamp = Date.now();
                    break;
                }
            }
        }

        unit.householdId = null;
        unit.householdName = null;
        unit.isVacant = true;
        unit.assignedYear = null;
        unit.vacantYear = year;
        return _ok(null);
    }

    function demolishUnit(residenceId, unitNumber, reason, year) {
        var r = _getResidenceRecord(residenceId);
        if (!r) return _fail('NOT_FOUND', 'Residence not found');

        var unit = null;
        for (var i = 0; i < r.units.length; i++) {
            if (r.units[i].unitNumber === unitNumber) {
                unit = r.units[i];
                break;
            }
        }
        if (!unit) return _fail('UNIT_NOT_FOUND', 'Unit not found');
        if (unit.isDemolished) {
            return _fail('UNIT_DEMOLISHED', 'Unit already demolished');
        }
        if (!unit.isVacant) {
            return _fail('UNIT_OCCUPIED', 'Cannot demolish occupied unit');
        }

        var y = _resolveYear(year);
        if (y === null) return _fail('INVALID_YEAR', 'Invalid year');

        unit.isDemolished = true;
        unit.isVacant = true;
        unit.notes = (unit.notes ? unit.notes + '; ' : '') +
            'Demolished in ' + y + ': ' + (reason || 'Demolished');

        r.lastUpdated = y;

        _pushHistory(r, 'unit_demolished',
            'Demolished Unit ' + unitNumber + ': ' + (reason || 'Demolished'),
            null, y);
        _pushTimeline(r, {
            year: y,
            type: 'unit_demolished',
            details: 'Unit ' + unitNumber + ' demolished' +
                (reason ? ' (' + reason + ')' : ''),
            unitNumber: unitNumber
        });

        _commit('residenceUnitDemolished', {
            residenceId: residenceId,
            unitNumber: unitNumber,
            year: y
        });

        return _ok({ residenceId: residenceId, unitNumber: unitNumber, year: y });
    }

    // =========================================================================
    // 12. RESIDENCE-LEVEL VACANCY
    // =========================================================================

    function markResidenceVacant(residenceId, reason, year) {
        var r = _getResidenceRecord(residenceId);
        if (!r) return _fail('NOT_FOUND', 'Residence not found');
        if (r.isDemolished) return _fail('DEMOLISHED', 'Residence is demolished');
        if (_isResidenceVacant(r)) {
            return _fail('ALREADY_VACANT', 'Residence is already vacant');
        }

        var y = _resolveYear(year);
        if (y === null) return _fail('INVALID_YEAR', 'Invalid year');
        var reasonText = reason || 'Marked vacant';

        if (!_householdCommandsAvailable()
            || typeof window.HouseholdCommands.disassociateFromResidence !== 'function'
            || typeof window.HouseholdCommands.associateWithResidence !== 'function') {
            return _fail('HOUSEHOLD_COMMANDS_UNAVAILABLE',
                'HouseholdCommands residence association methods are required');
        }
        if (!window.HouseholdState || !window.HouseholdState._internal
            || typeof window.HouseholdState._internal.getHouseholdRecord !== 'function') {
            return _fail('HOUSEHOLD_STATE_UNAVAILABLE',
                'HouseholdState canonical records are required');
        }

        var affectedHouseholds = [];
        var snapshots = [];
        var seenHouseholds = Object.create(null);
        for (var i = 0; i < r.units.length; i++) {
            var candidate = r.units[i];
            if (candidate.isDemolished || candidate.isVacant || !candidate.householdId) {
                continue;
            }
            var householdId = candidate.householdId;
            if (seenHouseholds[householdId]) {
                return _fail('DUPLICATE_HOUSEHOLD_OCCUPANCY',
                    'Household ' + householdId + ' occupies multiple units; repair occupancy before vacating');
            }
            seenHouseholds[householdId] = true;

            var householdRecord = window.HouseholdState._internal.getHouseholdRecord(householdId);
            if (!householdRecord || householdRecord.residenceId !== residenceId
                || (householdRecord.residenceUnitNumber !== null
                    && householdRecord.residenceUnitNumber !== undefined
                    && householdRecord.residenceUnitNumber !== candidate.unitNumber)) {
                return _fail('HOUSEHOLD_REFERENCE_MISMATCH',
                    'Household ' + householdId + ' does not point back to this Residence unit');
            }

            affectedHouseholds.push({
                householdId: householdId,
                householdName: candidate.householdName,
                unitNumber: candidate.unitNumber
            });
            snapshots.push({
                unit: candidate,
                unitState: {
                    householdId: candidate.householdId,
                    householdName: candidate.householdName,
                    isVacant: candidate.isVacant,
                    assignedYear: candidate.assignedYear,
                    vacantYear: candidate.vacantYear,
                    associationHistory: Array.isArray(candidate.associationHistory)
                        ? candidate.associationHistory.map(function (entry) {
                            if (!entry || typeof entry !== 'object') return entry;
                            var copy = {};
                            Object.keys(entry).forEach(function (key) { copy[key] = entry[key]; });
                            return copy;
                        }) : []
                },
                householdState: {
                    residenceId: householdRecord.residenceId,
                    residenceName: householdRecord.residenceName,
                    residenceType: householdRecord.residenceType,
                    associatedYear: householdRecord.associatedYear,
                    residenceUnitNumber: householdRecord.residenceUnitNumber,
                    residenceNotes: householdRecord.residenceNotes
                }
            });
        }

        var residenceAssociationHistory = Array.isArray(r.associationHistory)
            ? r.associationHistory.map(function (entry) {
                if (!entry || typeof entry !== 'object') return entry;
                var copy = {};
                Object.keys(entry).forEach(function (key) { copy[key] = entry[key]; });
                return copy;
            }) : [];

        for (var d = 0; d < snapshots.length; d++) {
            var snapshot = snapshots[d];
            var dis = _disassociateHouseholdFromUnit(
                r, snapshot.unit, y, reasonText
            );
            if (!dis || dis.success !== true) {
                var rollbackFailures = [];
                for (var rb = d - 1; rb >= 0; rb--) {
                    var previous = snapshots[rb];
                    var old = previous.householdState;
                    var restore = _associateHouseholdReverseIndex(
                        previous.unitState.householdId,
                        r,
                        previous.unit.unitNumber,
                        old.associatedYear !== null && old.associatedYear !== undefined
                            ? old.associatedYear : y,
                        old.residenceNotes || ''
                    );
                    if (!restore || restore.success !== true) {
                        rollbackFailures.push(previous.unitState.householdId);
                    }
                    previous.unit.householdId = previous.unitState.householdId;
                    previous.unit.householdName = previous.unitState.householdName;
                    previous.unit.isVacant = previous.unitState.isVacant;
                    previous.unit.assignedYear = previous.unitState.assignedYear;
                    previous.unit.vacantYear = previous.unitState.vacantYear;
                    previous.unit.associationHistory = previous.unitState.associationHistory;
                }
                r.associationHistory = residenceAssociationHistory;
                return _fail(
                    rollbackFailures.length ? 'ROLLBACK_FAILED' :
                        (dis && dis.code ? dis.code : 'HOUSEHOLD_DISASSOCIATION_FAILED'),
                    rollbackFailures.length
                        ? 'Residence vacancy failed and some Household reverse references could not be restored'
                        : (dis && dis.reason ? dis.reason : 'Could not disassociate every Household'),
                    { rollbackFailures: rollbackFailures }
                );
            }
        }

        _pushVacancyHistory(r, y, reasonText, affectedHouseholds);
        r.lastUpdated = y;
        _pushHistory(r, 'marked_vacant',
            'Marked vacant: ' + reasonText +
            ' (' + affectedHouseholds.length + ' households affected)',
            null, y);
        _pushTimeline(r, {
            year: y,
            type: 'vacant',
            details: 'Residence became vacant (' + reasonText + ')'
        });

        _commit('residenceVacated', {
            residenceId: residenceId,
            year: y,
            affectedHouseholds: affectedHouseholds,
            reverseIndexFailed: false
        });

        return _ok({
            residenceId: residenceId,
            year: y,
            affectedHouseholds: affectedHouseholds,
            reverseIndexFailed: false,
            reverseIndexFailures: []
        });
    }

    function assignHouseholdToVacantResidence(residenceId, householdId,
                                              householdName, year, options) {
        options = options || {};
        var r = _getResidenceRecord(residenceId);
        if (!r) return _fail('NOT_FOUND', 'Residence not found');
        if (r.isDemolished) return _fail('DEMOLISHED', 'Residence is demolished');

        var y = _resolveYear(year);
        if (y === null) return _fail('INVALID_YEAR', 'Invalid year');

        var assignedUnit = null;
        for (var i = 0; i < r.units.length; i++) {
            if (r.units[i].isVacant && !r.units[i].isDemolished) {
                assignedUnit = r.units[i];
                break;
            }
        }

        if (!assignedUnit) {
            return _fail('NO_VACANT_UNIT',
                'No vacant unit available in this residence');
        }

        return assignHouseholdToUnit(
            residenceId,
            assignedUnit.unitNumber,
            householdId,
            householdName,
            y,
            options
        );
    }

    // =========================================================================
    // 13. NAME HISTORY
    // =========================================================================

    function updateResidenceName(residenceId, newName, options) {
        options = options || {};
        if (!newName || String(newName).trim() === '') {
            return _fail('INVALID_NAME', 'Name cannot be empty');
        }
        var r = _getResidenceRecord(residenceId);
        if (!r) return _fail('NOT_FOUND', 'Residence not found');

        var year = _resolveYear(options.year);
        if (year === null) return _fail('INVALID_YEAR', 'Invalid year');

        var oldName = r.name;
        var trimmed = String(newName).trim();
        if (oldName === trimmed) {
            return _fail('SAME_NAME', 'New name equals current name');
        }

        r.name = trimmed;

        if (options.addToHistory !== false) {
            if (!Array.isArray(r.nameHistory)) r.nameHistory = [];
            r.nameHistory.push({
                oldName: oldName,
                newName: r.name,
                year: year,
                reason: options.reason || 'Renamed',
                changedBy: options.changedBy || null,
                timestamp: Date.now()
            });
        }

        r.lastUpdated = year;

        _pushTimeline(r, {
            year: year,
            type: 'renamed',
            details: 'Renamed from "' + oldName + '" to "' + r.name + '"' +
                (options.reason ? ' (' + options.reason + ')' : '')
        });

        _commit('residenceRenamed', {
            residenceId: residenceId,
            oldName: oldName,
            newName: r.name,
            year: year
        });

        return _ok({
            residenceId: residenceId,
            oldName: oldName,
            newName: r.name,
            year: year
        });
    }

    // =========================================================================
    // 14. RENTAL (OWNERSHIP, RENTER, RENT, PAYMENTS)
    // =========================================================================

    function _lookupOwnerName(type, id) {
        if (type === 'household') {
            if (_householdQueriesAvailable()) {
                var hq = window.HouseholdQueries;
                if (typeof hq.getHousehold === 'function') {
                    var h = hq.getHousehold(id);
                    if (h) return h.name;
                }
            }
            return 'Unknown Household';
        }
        if (type === 'character') {
            var c = _getCharacterById(id);
            if (c) return (c.name || '') + (c.surname ? ' ' + c.surname : '');
            return 'Unknown Character';
        }
        return 'Unknown';
    }

    // Older records hold a dated owner or tenancy only in the current fields.
    // Write it into history before a change overwrites that evidence.
    function _preserveLegacyOwner(r) {
        if (Array.isArray(r.ownershipHistory) && r.ownershipHistory.length) return;
        if (!r.ownerType || !r.ownerId || !Number.isInteger(r.ownerSince)) return;
        r.ownershipHistory = [{
            ownerType: r.ownerType, ownerId: r.ownerId, ownerName: r.ownerName || null,
            year: r.ownerSince, sequence: 0, action: 'legacy_owner_baseline',
            source: 'ownerSince'
        }];
    }

    function _preserveLegacyRental(r) {
        if (Array.isArray(r.rentalHistory) && r.rentalHistory.length) return;
        if (!r.renterType || !r.renterId) return;
        r.rentalHistory = [{
            renterType: r.renterType, renterId: r.renterId, renterName: r.renterName || null,
            rentAmount: r.rentAmount,
            startYear: Number.isInteger(r.rentStartYear) ? r.rentStartYear : null, endYear: null,
            action: 'rent_started', source: 'legacy_rent_baseline'
        }];
    }

    function setResidenceOwner(residenceId, ownerType, ownerId, options) {
        options = options || {};
        var r = _getResidenceRecord(residenceId);
        if (!r) return _fail('NOT_FOUND', 'Residence not found');

        if (ownerType !== 'household' && ownerType !== 'character') {
            return _fail('INVALID_OWNER_TYPE',
                'Owner type must be household or character');
        }

        if (ownerType === 'household') {
            if (_householdQueriesAvailable()) {
                var hq = window.HouseholdQueries;
                if (typeof hq.getHousehold === 'function' &&
                    !hq.getHousehold(ownerId)) {
                    return _fail('OWNER_NOT_FOUND', 'Household not found');
                }
            }
        } else {
            if (!_getCharacterById(ownerId)) {
                return _fail('OWNER_NOT_FOUND', 'Character not found');
            }
        }

        var year = _resolveYear(options.ownerSince);
        if (year === null) return _fail('INVALID_YEAR', 'Invalid owner-since year');
        if (typeof r.builtYear === 'number' && year < r.builtYear) {
            return _fail('INVALID_YEAR', 'Ownership cannot begin before the residence build year');
        }

        _preserveLegacyOwner(r);
        if (!Array.isArray(r.ownershipHistory)) r.ownershipHistory = [];
        var previousOwner = null;
        r.ownershipHistory.forEach(function (entry, index) {
            if (!entry || typeof entry.year !== 'number' || entry.year > year) return;
            var sequence = typeof entry.sequence === 'number' ? entry.sequence : index;
            if (!previousOwner || entry.year > previousOwner.year ||
                (entry.year === previousOwner.year && sequence >= previousOwner.sequence)) {
                previousOwner = {
                    year: entry.year, sequence: sequence,
                    ownerType: entry.ownerType, ownerId: entry.ownerId,
                    ownerName: entry.ownerName
                };
            }
        });
        if (previousOwner && previousOwner.ownerType === ownerType && previousOwner.ownerId === ownerId) {
            return _ok({ residenceId: residenceId, ownerType: ownerType, ownerId: ownerId, unchanged: true });
        }
        var ownerName = options.ownerName || _lookupOwnerName(ownerType, ownerId);
        r.ownershipHistory.push({
            ownerType: ownerType,
            ownerId: ownerId,
            ownerName: ownerName,
            year: year,
            sequence: r.ownershipHistory.length,
            action: 'set_owner',
            previousOwnerId: previousOwner ? previousOwner.ownerId : r.ownerId || null,
            previousOwnerType: previousOwner ? previousOwner.ownerType : r.ownerType || null,
            previousOwnerName: previousOwner ? previousOwner.ownerName : r.ownerName || null,
            timestamp: Date.now()
        });
        r.ownershipHistory.sort(function (a, b) {
            return a.year - b.year || (a.sequence || 0) - (b.sequence || 0);
        });
        var latestOwner = r.ownershipHistory[r.ownershipHistory.length - 1];
        if (latestOwner) {
            r.ownerType = latestOwner.ownerType || null;
            r.ownerId = latestOwner.ownerId || null;
            r.ownerName = latestOwner.ownerName || null;
            r.ownerSince = latestOwner.year;
        }

        if (!r.renterId) {
            r.rentalStatus = RENTAL_STATUS.VACANT;
        }

        r.lastUpdated = typeof r.lastUpdated === 'number' ? Math.max(r.lastUpdated, year) : year;

        _commit('residenceOwnerSet', {
            residenceId: residenceId,
            ownerType: ownerType,
            ownerId: ownerId,
            ownerName: r.ownerName,
            year: year
        });

        return _ok({
            residenceId: residenceId,
            ownerType: ownerType,
            ownerId: ownerId,
            ownerName: r.ownerName
        });
    }

    function getResidenceOwner(residenceId) {
        var r = _getResidenceRecord(residenceId);
        if (!r) return null;
        return {
            ownerType: r.ownerType || null,
            ownerId: r.ownerId || null,
            ownerName: r.ownerName || 'None',
            ownerSince: r.ownerSince !== undefined ? r.ownerSince : null
        };
    }

    function setResidenceRenter(residenceId, renterType, renterId,
                                rentAmount, options) {
        options = options || {};
        var r = _getResidenceRecord(residenceId);
        if (!r) return _fail('NOT_FOUND', 'Residence not found');
        if (renterType !== 'household' && renterType !== 'character') {
            return _fail('INVALID_RENTER_TYPE',
                'Renter type must be household or character');
        }
        if (renterType === 'household') {
            if (_householdQueriesAvailable()) {
                var hq = window.HouseholdQueries;
                if (typeof hq.getHousehold === 'function' &&
                    !hq.getHousehold(renterId)) {
                    return _fail('RENTER_NOT_FOUND', 'Household not found');
                }
            }
        } else {
            if (!_getCharacterById(renterId)) {
                return _fail('RENTER_NOT_FOUND', 'Character not found');
            }
        }

        if (typeof rentAmount !== 'number' || !isFinite(rentAmount) ||
            rentAmount < 0) {
            return _fail('INVALID_RENT', 'Rent must be a non-negative number');
        }

        var year = _resolveYear(options.rentStartYear);
        if (year === null) return _fail('INVALID_YEAR', 'Invalid rent start year');

        var oldRenterId = r.renterId;
        var oldRenterName = r.renterName;
        var oldRent = r.rentAmount;

        _preserveLegacyRental(r);
        if (r.renterId && Array.isArray(r.rentalHistory)) {
            for (var i = r.rentalHistory.length - 1; i >= 0; i--) {
                if (!r.rentalHistory[i].endYear) {
                    r.rentalHistory[i].endYear = year;
                    r.rentalHistory[i].reason = 'Replaced by new renter';
                    break;
                }
            }
        }

        r.renterType = renterType;
        r.renterId = renterId;
        r.renterName = options.renterName ||
            _lookupOwnerName(renterType, renterId);
        r.rentAmount = rentAmount;
        r.rentStartYear = year;
        r.rentEffectiveYear = year;
        r.rentalStatus = RENTAL_STATUS.RENTED;

        if (!Array.isArray(r.rentalHistory)) r.rentalHistory = [];
        r.rentalHistory.push({
            renterType: renterType,
            renterId: renterId,
            renterName: r.renterName,
            rentAmount: rentAmount,
            startYear: year,
            endYear: null,
            action: 'rent_started',
            previousRenterId: oldRenterId,
            previousRenterName: oldRenterName,
            previousRentAmount: oldRent,
            timestamp: Date.now()
        });
        if (r.rentalHistory.length > MAX_RENTAL_HISTORY) {
            r.rentalHistory = r.rentalHistory.slice(-MAX_RENTAL_HISTORY);
        }

        r.lastUpdated = year;

        _commit('residenceRentalStarted', {
            residenceId: residenceId,
            renterType: renterType,
            renterId: renterId,
            rentAmount: rentAmount,
            year: year
        });

        return _ok({
            residenceId: residenceId,
            renterType: renterType,
            renterId: renterId,
            rentAmount: rentAmount,
            year: year
        });
    }

    function getResidenceRenter(residenceId) {
        var r = _getResidenceRecord(residenceId);
        if (!r) return null;
        return {
            renterType: r.renterType || null,
            renterId: r.renterId || null,
            renterName: r.renterName || 'None',
            rentAmount: r.rentAmount !== undefined ? r.rentAmount : 0,
            rentStartYear: r.rentStartYear !== undefined ? r.rentStartYear : null,
            rentalStatus: r.rentalStatus || RENTAL_STATUS.VACANT
        };
    }

    function endResidenceRental(residenceId, endYear, reason) {
        var r = _getResidenceRecord(residenceId);
        if (!r) return _fail('NOT_FOUND', 'Residence not found');
        if (!r.renterId) return _fail('NO_RENTER', 'Residence has no renter');

        var y = _resolveYear(endYear);
        if (y === null) return _fail('INVALID_YEAR', 'Invalid year');

        var oldRenterId = r.renterId;
        var oldRenterName = r.renterName;

        _preserveLegacyRental(r);
        if (Array.isArray(r.rentalHistory)) {
            for (var i = r.rentalHistory.length - 1; i >= 0; i--) {
                if (r.rentalHistory[i].renterId === oldRenterId &&
                    !r.rentalHistory[i].endYear) {
                    r.rentalHistory[i].endYear = y;
                    r.rentalHistory[i].reason = reason || 'Rental ended';
                    break;
                }
            }
        }

        r.renterType = null;
        r.renterId = null;
        r.renterName = null;
        r.rentAmount = 0;
        r.rentStartYear = null;
        r.rentEffectiveYear = null;
        r.rentalStatus = RENTAL_STATUS.VACANT;

        r.lastUpdated = y;

        _pushTimeline(r, {
            year: y,
            type: 'rental_ended',
            details: 'Rental ended for ' + (oldRenterName || 'Unknown') +
                (reason ? ': ' + reason : '')
        });

        _commit('residenceRentalEnded', {
            residenceId: residenceId,
            previousRenterId: oldRenterId,
            year: y
        });

        return _ok({
            residenceId: residenceId,
            previousRenterId: oldRenterId,
            year: y
        });
    }

    function updateResidenceRent(residenceId, newRentAmount, effectiveYear, reason) {
        var r = _getResidenceRecord(residenceId);
        if (!r) return _fail('NOT_FOUND', 'Residence not found');
        if (!r.renterId) return _fail('NO_RENTER', 'Residence has no renter');

        if (typeof newRentAmount !== 'number' || !isFinite(newRentAmount) ||
            newRentAmount < 0) {
            return _fail('INVALID_RENT', 'Rent must be a non-negative number');
        }

        var y = _resolveYear(effectiveYear);
        if (y === null) return _fail('INVALID_YEAR', 'Invalid year');

        var oldRent = r.rentAmount;
        if (oldRent === newRentAmount) {
            return _fail('SAME_RENT', 'New rent equals current rent');
        }

        if (!Array.isArray(r.rentalHistory)) r.rentalHistory = [];
        // Legacy residences may have a current renter and rentStartYear but
        // no rental-history entry. Seed the last trustworthy state before
        // recording the adjustment so the selected-year projection remains
        // coherent from that point onward.
        if (!r.rentalHistory.some(function (entry) {
            return entry && typeof entry.startYear === 'number';
        })) {
            r.rentalHistory.push({
                renterType: r.renterType,
                renterId: r.renterId,
                renterName: r.renterName,
                rentAmount: oldRent,
                startYear: typeof r.rentStartYear === 'number' ? r.rentStartYear : y,
                endYear: null,
                action: 'rent_started',
                source: 'legacy_rent_baseline',
                // Undated: the tenant was there before this first known year.
                previousRenterId: typeof r.rentStartYear === 'number' ? null : r.renterId,
                timestamp: Date.now()
            });
        }

        r.rentAmount = newRentAmount;
        r.rentEffectiveYear = y;
        r.rentalHistory.push({
            renterType: r.renterType,
            renterId: r.renterId,
            renterName: r.renterName,
            oldRentAmount: oldRent,
            newRentAmount: newRentAmount,
            year: y,
            action: 'rent_adjusted',
            reason: reason || 'Rent adjustment',
            timestamp: Date.now()
        });
        if (r.rentalHistory.length > MAX_RENTAL_HISTORY) {
            r.rentalHistory = r.rentalHistory.slice(-MAX_RENTAL_HISTORY);
        }

        r.lastUpdated = y;

        _commit('residenceRentUpdated', {
            residenceId: residenceId,
            oldRent: oldRent,
            newRent: newRentAmount,
            year: y
        });

        return _ok({
            residenceId: residenceId,
            oldRent: oldRent,
            newRent: newRentAmount,
            year: y
        });
    }

    function recordRentPayment(residenceId, renterId, amount, year) {
        var r = _getResidenceRecord(residenceId);
        if (!r) return _fail('NOT_FOUND', 'Residence not found');
        if (!r.renterId) return _fail('NO_RENTER', 'Residence has no renter');
        if (renterId !== r.renterId) {
            return _fail('RENTER_MISMATCH',
                'Provided renter does not match current renter');
        }
        if (typeof amount !== 'number' || !isFinite(amount) || amount <= 0) {
            return _fail('INVALID_AMOUNT', 'Amount must be a positive number');
        }
        var y = _resolveYear(year);
        if (y === null) return _fail('INVALID_YEAR', 'Invalid year');

        if (!Array.isArray(r.rentPayments)) r.rentPayments = [];
        r.rentPayments.push({
            renterId: renterId,
            renterName: r.renterName,
            amount: amount,
            year: y,
            paid: true,
            timestamp: Date.now()
        });
        if (r.rentPayments.length > MAX_RENT_PAYMENTS) {
            r.rentPayments = r.rentPayments.slice(-MAX_RENT_PAYMENTS);
        }

        r.lastUpdated = y;

        _commit('residenceRentPaymentRecorded', {
            residenceId: residenceId,
            amount: amount,
            year: y
        });

        return _ok({ residenceId: residenceId, amount: amount, year: y });
    }

    // =========================================================================
    // 15. STAFF POSITIONS
    // =========================================================================

    function addStaffPosition(residenceId, data) {
        data = data || {};
        var r = _getResidenceRecord(residenceId);
        if (!r) return _fail('NOT_FOUND', 'Residence not found');
        if (!data.name || String(data.name).trim() === '') {
            return _fail('INVALID_NAME', 'Staff position name is required');
        }
        if (!Array.isArray(r.staffPositions)) r.staffPositions = [];

        var year = _getCurrentYear();
        var position = {
            id: _generateId('rspos'),
            name: String(data.name).trim(),
            unitNumber: data.unitNumber !== undefined ? data.unitNumber : null,
            requiredRoleId: data.requiredRoleId || null,
            minSkillLevel: data.minSkillLevel !== undefined
                ? data.minSkillLevel : 0,
            notes: data.notes || '',
            createdAt: year,
            updatedAt: year
        };
        r.staffPositions.push(position);
        r.lastUpdated = year;

        _pushHistory(r, 'staff_position_added',
            'Added staff position: ' + position.name, null, year);

        _commit('residenceStaffPositionAdded', {
            residenceId: residenceId,
            positionId: position.id,
            name: position.name
        });

        return _ok({ residenceId: residenceId, positionId: position.id });
    }

    function updateStaffPosition(residenceId, positionId, updates) {
        var r = _getResidenceRecord(residenceId);
        if (!r) return _fail('NOT_FOUND', 'Residence not found');
        if (!Array.isArray(r.staffPositions)) {
            return _fail('NO_POSITIONS', 'No staff positions');
        }

        var pos = null;
        for (var i = 0; i < r.staffPositions.length; i++) {
            if (r.staffPositions[i].id === positionId) {
                pos = r.staffPositions[i];
                break;
            }
        }
        if (!pos) return _fail('NOT_FOUND', 'Staff position not found');

        var allowed = ['name', 'unitNumber', 'requiredRoleId',
            'minSkillLevel', 'notes'];
        for (var j = 0; j < allowed.length; j++) {
            var key = allowed[j];
            if (updates[key] !== undefined) pos[key] = updates[key];
        }

        var year = _getCurrentYear();
        pos.updatedAt = year;
        r.lastUpdated = year;

        _pushHistory(r, 'staff_position_updated',
            'Updated staff position: ' + pos.name, null, year);

        _commit('residenceStaffPositionUpdated', {
            residenceId: residenceId,
            positionId: positionId
        });

        return _ok({ residenceId: residenceId, positionId: positionId });
    }

    function removeStaffPosition(residenceId, positionId, options) {
        options = options || {};
        var r = _getResidenceRecord(residenceId);
        if (!r) return _fail('NOT_FOUND', 'Residence not found');
        if (!Array.isArray(r.staffPositions)) {
            return _fail('NO_POSITIONS', 'No staff positions');
        }

        var idx = -1;
        var pos = null;
        for (var i = 0; i < r.staffPositions.length; i++) {
            if (r.staffPositions[i].id === positionId) {
                idx = i;
                pos = r.staffPositions[i];
                break;
            }
        }
        if (idx === -1) return _fail('NOT_FOUND', 'Staff position not found');

        r.staffPositions.splice(idx, 1);

        var removedAssignments = [];
        if (options.removeAssignments !== false &&
            Array.isArray(r.staffAssignments)) {
            var filtered = [];
            for (var j = 0; j < r.staffAssignments.length; j++) {
                if (r.staffAssignments[j].positionId !== positionId) {
                    filtered.push(r.staffAssignments[j]);
                } else {
                    removedAssignments.push(r.staffAssignments[j].id);
                }
            }
            r.staffAssignments = filtered;
        }

        var year = _getCurrentYear();
        r.lastUpdated = year;

        _pushHistory(r, 'staff_position_removed',
            'Removed staff position: ' + pos.name, null, year);

        _commit('residenceStaffPositionRemoved', {
            residenceId: residenceId,
            positionId: positionId,
            removedAssignments: removedAssignments
        });

        return _ok({
            residenceId: residenceId,
            positionId: positionId,
            removedAssignments: removedAssignments
        });
    }

    function assignCharacterToStaffPosition(residenceId, positionId,
                                           characterId, options) {
        options = options || {};
        var r = _getResidenceRecord(residenceId);
        if (!r) return _fail('NOT_FOUND', 'Residence not found');
        if (!Array.isArray(r.staffPositions)) {
            return _fail('NO_POSITIONS', 'No staff positions');
        }

        var pos = null;
        for (var i = 0; i < r.staffPositions.length; i++) {
            if (r.staffPositions[i].id === positionId) {
                pos = r.staffPositions[i];
                break;
            }
        }
        if (!pos) return _fail('POSITION_NOT_FOUND', 'Staff position not found');

        var character = _getCharacterById(characterId);
        if (!character) return _fail('CHARACTER_NOT_FOUND', 'Character not found');
        if (character.isDeceased) {
            return _fail('CHARACTER_DECEASED', 'Character is deceased');
        }

        if (!Array.isArray(r.staffAssignments)) r.staffAssignments = [];
        for (var j = 0; j < r.staffAssignments.length; j++) {
            var a = r.staffAssignments[j];
            if (a.positionId === positionId &&
                a.characterId === characterId &&
                !a.endYear) {
                return _fail('ALREADY_ASSIGNED',
                    'Character already assigned to this position');
            }
        }

        var startYear = _resolveYear(options.startYear);
        if (startYear === null) return _fail('INVALID_YEAR', 'Invalid start year');

        var endYear = options.endYear !== undefined ? options.endYear : null;
        if (endYear !== null && endYear <= startYear) {
            return _fail('INVALID_YEAR_RANGE',
                'End year must be after start year');
        }

        var assignment = {
            id: _generateId('rsassign'),
            positionId: positionId,
            characterId: characterId,
            characterName: (character.name || '') +
                (character.surname ? ' ' + character.surname : ''),
            startYear: startYear,
            endYear: endYear,
            endReason: null,
            title: options.title || pos.name,
            notes: options.notes || '',
            roleIdAtAssignment: pos.requiredRoleId || null,
            skillLevelAtAssignment: options.skillLevelAtAssignment !== undefined
                ? options.skillLevelAtAssignment : 0,
            unitNumber: pos.unitNumber || null
        };

        r.staffAssignments.push(assignment);
        r.lastUpdated = startYear;

        _pushHistory(r, 'staff_assigned',
            assignment.characterName + ' assigned as ' + assignment.title,
            null, startYear);

        _commit('residenceStaffAssigned', {
            residenceId: residenceId,
            assignmentId: assignment.id,
            characterId: characterId,
            positionId: positionId
        });

        return _ok({ residenceId: residenceId, assignmentId: assignment.id });
    }

    function endStaffAssignment(residenceId, assignmentId, endYear, reason) {
        var r = _getResidenceRecord(residenceId);
        if (!r) return _fail('NOT_FOUND', 'Residence not found');
        if (!Array.isArray(r.staffAssignments)) {
            return _fail('NO_ASSIGNMENTS', 'No assignments');
        }

        var a = null;
        for (var i = 0; i < r.staffAssignments.length; i++) {
            if (r.staffAssignments[i].id === assignmentId) {
                a = r.staffAssignments[i];
                break;
            }
        }
        if (!a) return _fail('NOT_FOUND', 'Assignment not found');
        if (a.endYear !== null && a.endYear !== undefined) {
            return _fail('ALREADY_ENDED', 'Assignment already ended');
        }

        var y = _resolveYear(endYear);
        if (y === null) return _fail('INVALID_YEAR', 'Invalid year');
        if (y < a.startYear) {
            return _fail('INVALID_YEAR_RANGE',
                'End year must not precede start year');
        }

        a.endYear = y;
        a.endReason = reason || 'Term ended';
        r.lastUpdated = y;

        _commit('residenceStaffAssignmentEnded', {
            residenceId: residenceId,
            assignmentId: assignmentId,
            endYear: y
        });

        return _ok({ residenceId: residenceId, assignmentId: assignmentId });
    }

    function deleteStaffAssignment(residenceId, assignmentId) {
        var r = _getResidenceRecord(residenceId);
        if (!r) return _fail('NOT_FOUND', 'Residence not found');
        if (!Array.isArray(r.staffAssignments)) {
            return _fail('NO_ASSIGNMENTS', 'No assignments');
        }

        var idx = -1;
        for (var i = 0; i < r.staffAssignments.length; i++) {
            if (r.staffAssignments[i].id === assignmentId) {
                idx = i;
                break;
            }
        }
        if (idx === -1) return _fail('NOT_FOUND', 'Assignment not found');

        r.staffAssignments.splice(idx, 1);
        r.lastUpdated = _getCurrentYear();

        _commit('residenceStaffAssignmentDeleted', {
            residenceId: residenceId,
            assignmentId: assignmentId
        });

        return _ok({ residenceId: residenceId, assignmentId: assignmentId });
    }

    // =========================================================================
    // 16. REHABILITATION & DEMOLITION
    // =========================================================================

    function calculateRepairCost(residenceId, targetCondition) {
        var r = _getResidenceRecord(residenceId);
        if (!r) return 0;
        var currentCondition = r.condition || 'good';
        var currentM = CONDITION_MULTIPLIER[currentCondition];
        var targetM = CONDITION_MULTIPLIER[targetCondition];
        if (currentM === undefined || targetM === undefined) return 0;

        var baseValue = r.estimatedValue !== undefined ? r.estimatedValue : 500;
        var repairFactor = targetM - currentM;
        if (repairFactor <= 0) return 0;
        return Math.round(baseValue * repairFactor * 0.5);
    }

    function rehabilitateResidence(residenceId, targetCondition, year) {
        var r = _getResidenceRecord(residenceId);
        if (!r) return _fail('NOT_FOUND', 'Residence not found');
        if (r.isDemolished) return _fail('DEMOLISHED', 'Residence is demolished');
        if (CONDITION_MULTIPLIER[targetCondition] === undefined) {
            return _fail('INVALID_CONDITION', 'Unknown condition');
        }

        var currentCondition = r.condition || 'good';
        if (currentCondition === targetCondition) {
            return _fail('SAME_CONDITION', 'Already at target condition');
        }

        var cost = calculateRepairCost(residenceId, targetCondition);
        if (cost <= 0) return _fail('NO_REPAIR_NEEDED', 'No repair needed');

        var y = _resolveYear(year);
        if (y === null) return _fail('INVALID_YEAR', 'Invalid year');

        var oldValue = r.estimatedValue !== undefined ? r.estimatedValue : 500;
        var newValue = Math.round(oldValue * (1 + 0.05 *
            (CONDITION_MULTIPLIER[targetCondition] -
                CONDITION_MULTIPLIER[currentCondition])));

        r.condition = targetCondition;
        r.lastRenovated = y;
        r.estimatedValue = newValue;
        r.lastUpdated = y;

        _pushHistory(r, 'rehabilitated',
            'Rehabilitated from ' + currentCondition + ' to ' + targetCondition +
            ' (Cost: ' + cost + ')',
            null, y);
        _pushTimeline(r, {
            year: y,
            type: 'rehabilitated',
            details: 'Rehabilitated from ' + currentCondition + ' to ' +
                targetCondition + ' (Cost: ' + cost + ')'
        });

        _commit('residenceRehabilitated', {
            residenceId: residenceId,
            oldCondition: currentCondition,
            newCondition: targetCondition,
            cost: cost,
            year: y
        });

        return _ok({
            residenceId: residenceId,
            oldCondition: currentCondition,
            newCondition: targetCondition,
            cost: cost,
            year: y
        });
    }

    /**
     * Demolishes a residence.
     *
     * Writes BOTH a damageHistory entry (demolition-specific) AND a
     * vacancyHistory entry (unified accounting).
     */
    function demolishResidence(residenceId, reason, year, options) {
        options = options || {};
        var r = _getResidenceRecord(residenceId);
        if (!r) return _fail('NOT_FOUND', 'Residence not found');
        if (r.isDemolished) {
            return _fail('ALREADY_DEMOLISHED', 'Residence already demolished');
        }

        var y = _resolveYear(year);
        if (y === null) return _fail('INVALID_YEAR', 'Invalid year');

        var occupied = _countOccupiedUnits(r);
        if (occupied > 0 && options.force !== true) {
            return _fail('OCCUPIED_UNITS',
                'Cannot demolish residence with ' + occupied +
                ' occupied unit(s)');
        }

        var affectedHouseholds = [];
        var reverseIndexFailures = [];

        for (var i = 0; i < r.units.length; i++) {
            var unit = r.units[i];
            if (!unit.isDemolished && !unit.isVacant && unit.householdId) {
                affectedHouseholds.push({
                    householdId: unit.householdId,
                    householdName: unit.householdName,
                    unitNumber: unit.unitNumber
                });
                var dis = _disassociateHouseholdFromUnit(r, unit, y,
                    'Residence demolished: ' + (reason || 'Demolished'));
                if (!dis.success) {
                    reverseIndexFailures.push({
                        householdId: unit.householdId,
                        unitNumber: unit.unitNumber,
                        reason: dis.reason
                    });
                }
            }
        }

        for (var j = 0; j < r.units.length; j++) {
            r.units[j].isDemolished = true;
            r.units[j].isVacant = true;
        }

        r.isDemolished = true;
        r.demolishedYear = y;
        r.demolishedReason = reason || 'Demolished';
        r.destroyedBy = options.destroyedBy || 'manual';
        r.disasterId = options.disasterId || null;
        r.status = RESIDENCE_STATUS.DEMOLISHED;
        r.lastUpdated = y;

        // Damage-specific accounting.
        if (!Array.isArray(r.damageHistory)) r.damageHistory = [];
        r.damageHistory.push({
            year: y,
            type: 'demolished',
            reason: r.demolishedReason,
            destroyedBy: r.destroyedBy,
            disasterId: r.disasterId,
            affectedHouseholds: affectedHouseholds.slice(),
            timestamp: Date.now()
        });

        // Unified vacancy accounting — this is the path that used to
        // skip it (demolishResidence wrote damageHistory but not
        // vacancyHistory).
        _pushVacancyHistory(r, y, 'Residence demolished: ' + r.demolishedReason,
            affectedHouseholds);

        _pushHistory(r, 'demolished', r.demolishedReason, null, y);
        _pushTimeline(r, {
            year: y,
            type: 'demolished',
            details: 'Residence demolished: ' + r.demolishedReason
        });

        _commit('residenceDemolished', {
            residenceId: residenceId,
            year: y,
            reason: r.demolishedReason,
            affectedHouseholds: affectedHouseholds,
            reverseIndexFailed: reverseIndexFailures.length > 0
        });

        if (typeof window.logEvent === 'function') {
            window.logEvent('residence', 'Residence Demolished',
                r.name + ' demolished: ' + r.demolishedReason, []);
        }

        return _ok({
            residenceId: residenceId,
            year: y,
            reason: r.demolishedReason,
            affectedHouseholds: affectedHouseholds,
            reverseIndexFailed: reverseIndexFailures.length > 0,
            reverseIndexFailures: reverseIndexFailures
        });
    }

    // =========================================================================
    // 17. QUERIES (defensive snapshots)
    // =========================================================================

    function getResidence(residenceId) {
        return _snapshotResidence(_getResidenceRecord(residenceId));
    }


    function _earliestBy(entries, key) {
        var earliest = null;
        entries.forEach(function (entry) {
            if (entry && typeof entry[key] === 'number'
                && (!earliest || entry[key] < earliest[key])) earliest = entry;
        });
        return earliest;
    }

    function getResidenceAtYear(residenceId, referenceYear) {
        if (typeof referenceYear !== 'number' || !isFinite(referenceYear)
            || Math.floor(referenceYear) !== referenceYear) return null;
        var record = _getResidenceRecord(residenceId);
        if (!record) return null;
        if (typeof record.builtYear === 'number' && record.builtYear > referenceYear) return null;
        var result = _snapshotResidence(record);
        result.snapshotYear = referenceYear;
        var valueHistory = Array.isArray(record.valueHistory) ? record.valueHistory : [];
        var valueEntry = null;
        valueHistory.forEach(function (entry, index) {
            if (!entry || typeof entry.year !== 'number' || entry.year > referenceYear ||
                typeof entry.value !== 'number' || !isFinite(entry.value) || entry.value < 0) return;
            var sequence = typeof entry.sequence === 'number' ? entry.sequence : index;
            if (!valueEntry || entry.year > valueEntry.year ||
                (entry.year === valueEntry.year && sequence >= valueEntry.sequence)) {
                valueEntry = { year: entry.year, sequence: sequence, value: entry.value };
            }
        });
        if (valueEntry) {
            result.estimatedValue = valueEntry.value;
            result.valueEffectiveYear = valueEntry.year;
        } else if (referenceYear !== _getCurrentYear()) {
            result.estimatedValue = null;
            result.historicalValueUnknown = true;
        }
        result.isDemolished = typeof record.demolishedYear === 'number'
            && record.demolishedYear <= referenceYear;
        result.historicalDemolitionUnknown = record.isDemolished === true
            && typeof record.demolishedYear !== 'number';
        result.status = result.isDemolished ? RESIDENCE_STATUS.DEMOLISHED
            : (result.historicalDemolitionUnknown ? 'unknown' : RESIDENCE_STATUS.ACTIVE);

        // Ownership history is a sequence of effective-year changes. The
        // latest entry at or before the snapshot determines ownership.
        var ownership = Array.isArray(record.ownershipHistory) ? record.ownershipHistory : [];
        var ownerEntry = null;
        ownership.forEach(function (entry) {
            if (!entry || typeof entry.year !== 'number' || entry.year > referenceYear) return;
            if (!ownerEntry || entry.year >= ownerEntry.year) ownerEntry = entry;
        });
        if (ownerEntry) {
            result.ownerType = ownerEntry.ownerType || null;
            result.ownerId = ownerEntry.ownerId || null;
            result.ownerName = ownerEntry.ownerName || null;
            result.ownerSince = ownerEntry.year;
        } else if (ownership.length > 0 || typeof record.ownerSince !== 'number'
            || record.ownerSince > referenceYear) {
            result.ownerType = null;
            result.ownerId = null;
            result.ownerName = null;
            result.ownerSince = null;
            // A change that replaced an undated owner leaves the earlier
            // years unknown, not unowned.
            result.historicalOwnerUnknown = ownership.length === 0
                ? !!(record.ownerType || record.ownerId)
                : !!(_earliestBy(ownership, 'year') || {}).previousOwnerId;
        }

        var rentals = Array.isArray(record.rentalHistory) ? record.rentalHistory : [];
        var rentalEntry = null;
        rentals.forEach(function (entry) {
            if (!entry || typeof entry.startYear !== 'number' || entry.startYear > referenceYear) return;
            if (typeof entry.endYear === 'number' && entry.endYear < referenceYear) return;
            if (!rentalEntry || entry.startYear >= rentalEntry.startYear) rentalEntry = entry;
        });
        if (rentalEntry) {
            result.renterType = rentalEntry.renterType || null;
            result.renterId = rentalEntry.renterId || null;
            result.renterName = rentalEntry.renterName || null;
            result.rentAmount = typeof rentalEntry.rentAmount === 'number' ? rentalEntry.rentAmount : 0;
            result.rentStartYear = rentalEntry.startYear;
            // Rent adjustments are dated events within the active tenancy.
            // Select by effective year, not array insertion order, because a
            // correction may be entered after a later-year adjustment.
            var latestRentAdjustment = null;
            rentals.forEach(function (entry) {
                if (!entry || entry.action !== 'rent_adjusted'
                    || typeof entry.year !== 'number'
                    || entry.year < rentalEntry.startYear || entry.year > referenceYear
                    || typeof entry.newRentAmount !== 'number') return;
                if (!latestRentAdjustment || entry.year >= latestRentAdjustment.year) {
                    latestRentAdjustment = entry;
                }
            });
            if (latestRentAdjustment) result.rentAmount = latestRentAdjustment.newRentAmount;
            result.rentalStatus = RENTAL_STATUS.RENTED;
        } else if (rentals.length > 0) {
            result.renterType = null;
            result.renterId = null;
            result.renterName = null;
            result.rentAmount = 0;
            result.rentStartYear = null;
            result.rentalStatus = RENTAL_STATUS.VACANT;
            var firstRental = _earliestBy(rentals, 'startYear');
            result.historicalRentalUnknown = !!(firstRental
                    && referenceYear < firstRental.startYear && firstRental.previousRenterId)
                || rentals.some(function (entry) {
                    return entry && entry.startYear === null
                        && (typeof entry.endYear !== 'number' || referenceYear <= entry.endYear);
                });
        } else if (rentals.length > 0 || typeof record.rentStartYear !== 'number'
            || record.rentStartYear > referenceYear) {
            result.renterType = null;
            result.renterId = null;
            result.renterName = null;
            result.rentAmount = 0;
            result.rentStartYear = null;
            result.rentalStatus = RENTAL_STATUS.VACANT;
            result.historicalRentalUnknown = rentals.length === 0 && !!record.renterId;
        }

        result.occupancies = getOccupantsAtResidence(residenceId, referenceYear);
        result.isVacant = result.occupancies.length === 0;
        return result;
    }

    function getHouseholdResidencesAtYear(householdId, referenceYear) {
        if (!householdId || typeof referenceYear !== 'number' || !isFinite(referenceYear)
            || Math.floor(referenceYear) !== referenceYear) return null;
        var residences = getAllResidencesAtYear(referenceYear, { includeDemolished: true });
        var result = [];
        residences.forEach(function (residence) {
            if (!residence || !Array.isArray(residence.occupancies)) return;
            residence.occupancies.forEach(function (occupancy) {
                if (!occupancy || occupancy.occupantType !== 'household'
                    || occupancy.occupantId !== householdId) return;
                var unitNumber = null;
                var units = Array.isArray(residence.units) ? residence.units : [];
                for (var i = 0; i < units.length; i++) {
                    if (occupancy.unitId && units[i].id === occupancy.unitId) {
                        unitNumber = units[i].unitNumber;
                        break;
                    }
                }
                result.push({
                    residenceId: residence.id,
                    residenceName: residence.name || '',
                    unitId: occupancy.unitId || null,
                    unitNumber: unitNumber,
                    associatedYear: occupancy.startYear,
                    snapshotYear: referenceYear,
                    occupancyId: occupancy.id
                });
            });
        });
        result.sort(function (a, b) {
            return (a.associatedYear || 0) - (b.associatedYear || 0);
        });
        return result;
    }

    function getAllResidencesAtYear(referenceYear, options) {
        options = options || {};
        if (typeof referenceYear !== 'number' || !isFinite(referenceYear)
            || Math.floor(referenceYear) !== referenceYear) return [];
        return _getAllResidenceRecords({ includeDemolished: true }).filter(function (record) {
            if (!record || (typeof record.builtYear === 'number' && record.builtYear > referenceYear)) return false;
            if (record.locationId && options.locationId && record.locationId !== options.locationId) return false;
            return options.includeDemolished === true
                || typeof record.demolishedYear !== 'number'
                || record.demolishedYear > referenceYear;
        }).map(function (record) {
            return getResidenceAtYear(record.id, referenceYear);
        }).filter(Boolean);
    }

    function getAllResidences(options) {
        options = options || {};
        var records = _getAllResidenceRecords({
            includeDemolished: options.includeDemolished === true
        });
        var result = [];
        for (var i = 0; i < records.length; i++) {
            result.push(_snapshotResidence(records[i]));
        }
        return result;
    }

    function getResidencesByLocation(locationId, options) {
        options = options || {};
        var records = _getAllResidenceRecords({
            includeDemolished: options.includeDemolished === true
        });
        var result = [];
        for (var i = 0; i < records.length; i++) {
            if (records[i].locationId === locationId) {
                result.push(_snapshotResidence(records[i]));
            }
        }
        return result;
    }

    function getResidencesByOwner(ownerId, ownerType, options) {
        options = options || {};
        var records = _getAllResidenceRecords({
            includeDemolished: options.includeDemolished === true
        });
        var result = [];
        for (var i = 0; i < records.length; i++) {
            if (records[i].ownerId === ownerId &&
                records[i].ownerType === ownerType) {
                result.push(_snapshotResidence(records[i]));
            }
        }
        return result;
    }

    function getResidencesByRenter(renterId, renterType, options) {
        options = options || {};
        var records = _getAllResidenceRecords({
            includeDemolished: options.includeDemolished === true
        });
        var result = [];
        for (var i = 0; i < records.length; i++) {
            if (records[i].renterId === renterId &&
                records[i].renterType === renterType) {
                result.push(_snapshotResidence(records[i]));
            }
        }
        return result;
    }

    function getResidencesByHousehold(householdId) {
        var records = _getAllResidenceRecords();
        var result = [];
        for (var i = 0; i < records.length; i++) {
            var r = records[i];
            if (!Array.isArray(r.units)) continue;
            for (var j = 0; j < r.units.length; j++) {
                if (r.units[j].householdId === householdId &&
                    !r.units[j].isDemolished) {
                    result.push(_snapshotResidence(r));
                    break;
                }
            }
        }
        return result;
    }

    function getUnits(residenceId) {
        var r = _getResidenceRecord(residenceId);
        if (!r) return [];
        var result = [];
        for (var i = 0; i < r.units.length; i++) {
            result.push(_snapshotUnit(r.units[i]));
        }
        return result;
    }

    function getUnit(residenceId, unitNumber) {
        var r = _getResidenceRecord(residenceId);
        if (!r) return null;
        for (var i = 0; i < r.units.length; i++) {
            if (r.units[i].unitNumber === unitNumber) {
                return _snapshotUnit(r.units[i]);
            }
        }
        return null;
    }

    function getVacantUnits(residenceId) {
        var r = _getResidenceRecord(residenceId);
        if (!r) return [];
        var result = [];
        for (var i = 0; i < r.units.length; i++) {
            var u = r.units[i];
            if (u.isVacant && !u.isDemolished) result.push(_snapshotUnit(u));
        }
        return result;
    }

    function getOccupiedUnits(residenceId) {
        var r = _getResidenceRecord(residenceId);
        if (!r) return [];
        var result = [];
        for (var i = 0; i < r.units.length; i++) {
            var u = r.units[i];
            if (!u.isVacant && !u.isDemolished) result.push(_snapshotUnit(u));
        }
        return result;
    }

    function getVacantResidences(locationId) {
        var records = locationId
            ? _getAllResidenceRecords().filter(function(r) {
                return r.locationId === locationId;
            })
            : _getAllResidenceRecords();
        var result = [];
        for (var i = 0; i < records.length; i++) {
            if (_isResidenceVacant(records[i])) {
                result.push(_snapshotResidence(records[i]));
            }
        }
        return result;
    }

    function getUnitStats(residenceId) {
        var r = _getResidenceRecord(residenceId);
        if (!r) {
            return { total: 0, usable: 0, occupied: 0, vacant: 0,
                demolished: 0, occupancyRate: 0 };
        }

        var total = r.units.length;
        var demolished = _countDemolishedUnits(r);
        var occupied = _countOccupiedUnits(r);
        var vacant = _countVacantUnits(r);
        var usable = total - demolished;

        return {
            total: total,
            usable: usable,
            occupied: occupied,
            vacant: vacant,
            demolished: demolished,
            occupancyRate: usable > 0
                ? Math.round((occupied / usable) * 100) : 0
        };
    }

    function getResidenceHistory(residenceId, limit) {
        var r = _getResidenceRecord(residenceId);
        if (!r || !Array.isArray(r.history)) return [];
        var h = r.history.slice();
        h.sort(function(a, b) { return (b.year || 0) - (a.year || 0); });
        return typeof limit === 'number' ? h.slice(0, limit) : h;
    }

    function getResidenceTimeline(residenceId, limit) {
        var r = _getResidenceRecord(residenceId);
        if (!r || !Array.isArray(r.timeline)) return [];
        var t = JSON.parse(JSON.stringify(r.timeline));
        t.sort(function(a, b) { return (a.year || 0) - (b.year || 0); });
        return typeof limit === 'number' ? t.slice(-limit) : t;
    }

    function getResidenceNameHistory(residenceId) {
        var r = _getResidenceRecord(residenceId);
        if (!r || !Array.isArray(r.nameHistory)) return [];
        return JSON.parse(JSON.stringify(r.nameHistory));
    }

    function getResidenceAssociationHistory(residenceId) {
        var r = _getResidenceRecord(residenceId);
        if (!r || !Array.isArray(r.associationHistory)) return [];
        return JSON.parse(JSON.stringify(r.associationHistory));
    }

    function getResidenceRentalHistory(residenceId, limit) {
        var r = _getResidenceRecord(residenceId);
        if (!r || !Array.isArray(r.rentalHistory)) return [];
        var h = JSON.parse(JSON.stringify(r.rentalHistory));
        h.sort(function(a, b) { return (b.year || 0) - (a.year || 0); });
        return typeof limit === 'number' ? h.slice(0, limit) : h;
    }

    function getRentPayments(residenceId, limit) {
        var r = _getResidenceRecord(residenceId);
        if (!r || !Array.isArray(r.rentPayments)) return [];
        var p = JSON.parse(JSON.stringify(r.rentPayments));
        p.sort(function(a, b) { return (b.year || 0) - (a.year || 0); });
        return typeof limit === 'number' ? p.slice(0, limit) : p;
    }

    function getTotalRentIncome(ownerId, ownerType) {
        var residences = getResidencesByOwner(ownerId, ownerType);
        var total = 0;
        for (var i = 0; i < residences.length; i++) {
            if (residences[i].renterId &&
                typeof residences[i].rentAmount === 'number') {
                total += residences[i].rentAmount;
            }
        }
        return total;
    }

    function getTotalRentExpenses(renterId, renterType) {
        var residences = getResidencesByRenter(renterId, renterType);
        var total = 0;
        for (var i = 0; i < residences.length; i++) {
            if (typeof residences[i].rentAmount === 'number') {
                total += residences[i].rentAmount;
            }
        }
        return total;
    }

    function getStaffPositions(residenceId, options) {
        options = options || {};
        var r = _getResidenceRecord(residenceId);
        if (!r || !Array.isArray(r.staffPositions)) return [];
        var positions = r.staffPositions.slice();
        if (options.unitNumber !== undefined) {
            positions = positions.filter(function(p) {
                return p.unitNumber === options.unitNumber;
            });
        }
        return JSON.parse(JSON.stringify(positions));
    }

    function getStaffAssignments(residenceId, options) {
        options = options || {};
        var r = _getResidenceRecord(residenceId);
        if (!r || !Array.isArray(r.staffAssignments)) return [];
        var list = r.staffAssignments.slice();
        if (options.activeOnly !== false) {
            list = list.filter(function(a) { return !a.endYear; });
        }
        if (options.positionId) {
            list = list.filter(function(a) {
                return a.positionId === options.positionId;
            });
        }
        if (options.unitNumber !== undefined) {
            list = list.filter(function(a) {
                return a.unitNumber === options.unitNumber;
            });
        }
        return JSON.parse(JSON.stringify(list));
    }

    function getResidenceRecommendations(residenceId) {
        var r = _getResidenceRecord(residenceId);
        if (!r) return [];
        var recs = [];
        var year = _getCurrentYear();

        if (r.isDemolished) {
            return [{ priority: 'low', code: 'DEMOLISHED',
                message: 'Residence has been demolished.', estimatedCost: 0 }];
        }

        var vacantDuration = r.vacantYear ? year - r.vacantYear : 0;
        if (_isResidenceVacant(r)) {
            recs.push({
                priority: 'high',
                code: 'VACANT',
                message: 'Residence has been vacant for ' +
                    vacantDuration + ' years.',
                estimatedCost: 0
            });
        }

        var cond = r.condition || 'good';
        if (cond === 'poor' || cond === 'ruined') {
            recs.push({
                priority: 'high',
                code: 'POOR_CONDITION',
                message: 'Residence is in ' + cond + ' condition.',
                estimatedCost: calculateRepairCost(residenceId, 'good')
            });
        } else if (cond === 'fair') {
            recs.push({
                priority: 'medium',
                code: 'FAIR_CONDITION',
                message: 'Residence is in fair condition.',
                estimatedCost: calculateRepairCost(residenceId, 'good')
            });
        }

        var stats = getUnitStats(residenceId);
        if (r.isMultiUnit && stats.usable > 0) {
            var occupancy = stats.occupancyRate;
            if (occupancy < 50) {
                recs.push({
                    priority: occupancy < 25 ? 'high' : 'medium',
                    code: 'LOW_OCCUPANCY',
                    message: stats.vacant + ' vacant units (' +
                        occupancy + '% occupied).',
                    estimatedCost: 0
                });
            }
        }

        var order = { high: 0, medium: 1, low: 2 };
        recs.sort(function(a, b) {
            return (order[a.priority] || 3) - (order[b.priority] || 3);
        });
        return recs;
    }

    function getResidenceStatistics(locationId) {
        var records = locationId
            ? _getAllResidenceRecords({ includeDemolished: true }).filter(
                function(r) { return r.locationId === locationId; })
            : _getAllResidenceRecords({ includeDemolished: true });

        var stats = {
            total: records.length,
            byType: {},
            byStatus: {},
            byCondition: {},
            totalUnits: 0,
            occupiedUnits: 0,
            vacantUnits: 0,
            demolishedUnits: 0,
            totalValue: 0
        };

        for (var i = 0; i < records.length; i++) {
            var r = records[i];
            stats.byType[r.typeId] = (stats.byType[r.typeId] || 0) + 1;
            stats.byStatus[r.status] = (stats.byStatus[r.status] || 0) + 1;
            var c = r.condition || 'unknown';
            stats.byCondition[c] = (stats.byCondition[c] || 0) + 1;
            stats.totalUnits += r.units.length;
            stats.occupiedUnits += _countOccupiedUnits(r);
            stats.vacantUnits += _countVacantUnits(r);
            stats.demolishedUnits += _countDemolishedUnits(r);
            stats.totalValue += r.estimatedValue || 0;
        }

        return stats;
    }

    function getResidenceTypes() {
        var result = {};
        var keys = Object.keys(RESIDENCE_TYPES);
        for (var k = 0; k < keys.length; k++) {
            var t = RESIDENCE_TYPES[keys[k]];
            result[keys[k]] = {
                id: t.id,
                name: t.name,
                capacity: t.capacity,
                isMultiUnit: t.isMultiUnit
            };
        }
        return result;
    }

    function getResidenceConditions() {
        var out = [];
        for (var i = 0; i < RESIDENCE_CONDITIONS.length; i++) {
            var c = RESIDENCE_CONDITIONS[i];
            out.push({
                id: c.id,
                name: c.name,
                modifier: c.modifier
            });
        }
        return out;
    }

    // =========================================================================
    // 18. INTEGRATION
    // =========================================================================

    function getHouseholdUnits(householdId) {
        var records = _getAllResidenceRecords();
        var result = [];
        for (var i = 0; i < records.length; i++) {
            var r = records[i];
            if (!Array.isArray(r.units)) continue;
            for (var j = 0; j < r.units.length; j++) {
                var u = r.units[j];
                if (u.householdId === householdId && !u.isDemolished) {
                    result.push({
                        residenceId: r.id,
                        residenceName: r.name,
                        residenceTypeId: r.typeId,
                        unitId: u.id,
                        unitNumber: u.unitNumber,
                        assignedYear: u.assignedYear
                    });
                }
            }
        }
        return result;
    }

    // =========================================================================
    // 19. DIAGNOSTICS
    // =========================================================================

    var _diagnostics = {
        getResidenceCount: function() {
            return _getResidencesArray().length;
        },
        getIntegrityReport: function() {
            try {
                var all = _getResidencesArray();
                var dupes = _detectDuplicates(all);
                var duplicateUnitIds = [];
                var duplicateUnitNumbers = [];
                var unitsWithStaleHouseholdReference = [];
                var unitsWithMissingHousehold = [];
                var householdOccupancy = new Map();
                var householdById = new Map();
                var canonicalHouseholds = window.masterData &&
                    window.masterData.data &&
                    Array.isArray(window.masterData.data.households)
                    ? window.masterData.data.households : null;

                if (canonicalHouseholds) {
                    for (var h = 0; h < canonicalHouseholds.length; h++) {
                        var household = canonicalHouseholds[h];
                        if (household && typeof household.id === 'string') {
                            householdById.set(household.id, household);
                        }
                    }
                }

                for (var r = 0; r < all.length; r++) {
                    var residence = all[r];
                    if (!residence || !Array.isArray(residence.units)) continue;
                    var seenUnitIds = new Set();
                    var seenUnitNumbers = new Set();

                    for (var u = 0; u < residence.units.length; u++) {
                        var unit = residence.units[u];
                        if (!unit) continue;

                        if (typeof unit.id === 'string' && unit.id !== '') {
                            if (seenUnitIds.has(unit.id)) {
                                duplicateUnitIds.push({
                                    residenceId: residence.id,
                                    unitId: unit.id,
                                    index: u
                                });
                            } else {
                                seenUnitIds.add(unit.id);
                            }
                        }
                        if (unit.unitNumber !== undefined &&
                            unit.unitNumber !== null) {
                            var numberKey = String(unit.unitNumber);
                            if (seenUnitNumbers.has(numberKey)) {
                                duplicateUnitNumbers.push({
                                    residenceId: residence.id,
                                    unitNumber: unit.unitNumber,
                                    index: u
                                });
                            } else {
                                seenUnitNumbers.add(numberKey);
                            }
                        }

                        var householdId = typeof unit.householdId === 'string'
                            ? unit.householdId : '';
                        var inactive = unit.isVacant === true ||
                            unit.isDemolished === true;
                        if (householdId && inactive) {
                            unitsWithStaleHouseholdReference.push({
                                residenceId: residence.id,
                                unitNumber: unit.unitNumber,
                                householdId: householdId,
                                isVacant: unit.isVacant === true,
                                isDemolished: unit.isDemolished === true
                            });
                        } else if (unit.isVacant === false && !householdId) {
                            unitsWithMissingHousehold.push({
                                residenceId: residence.id,
                                unitNumber: unit.unitNumber
                            });
                        }

                        if (householdId && !inactive) {
                            if (!householdOccupancy.has(householdId)) {
                                householdOccupancy.set(householdId, []);
                            }
                            householdOccupancy.get(householdId).push({
                                residenceId: residence.id,
                                unitNumber: unit.unitNumber
                            });
                            if (canonicalHouseholds &&
                                !householdById.has(householdId)) {
                                // HouseholdState reports this in its
                                // cross-domain integrity report too.
                                unitsWithMissingHousehold.push({
                                    residenceId: residence.id,
                                    unitNumber: unit.unitNumber,
                                    householdId: householdId,
                                    reason: 'household does not exist'
                                });
                            }
                        }
                    }
                }

                var householdsOccupyingMultipleUnits = [];
                householdOccupancy.forEach(function(units, householdId) {
                    if (units.length > 1) {
                        householdsOccupyingMultipleUnits.push({
                            householdId: householdId,
                            units: units
                        });
                    }
                });

                var householdReverseReferenceMismatches = [];
                if (canonicalHouseholds) {
                    var unitsByResidenceAndNumber = new Map();
                    for (var rr = 0; rr < all.length; rr++) {
                        var resRecord = all[rr];
                        if (!resRecord || !Array.isArray(resRecord.units)) continue;
                        for (var uu = 0; uu < resRecord.units.length; uu++) {
                            var unitRecord = resRecord.units[uu];
                            if (!unitRecord || !unitRecord.householdId ||
                                unitRecord.isVacant === true ||
                                unitRecord.isDemolished === true) continue;
                            var key = String(resRecord.id) + '|' +
                                String(unitRecord.unitNumber);
                            unitsByResidenceAndNumber.set(key, unitRecord.householdId);
                        }
                    }
                    for (var hh = 0; hh < canonicalHouseholds.length; hh++) {
                        var householdRecord = canonicalHouseholds[hh];
                        if (!householdRecord || !householdRecord.residenceId) continue;
                        var reverseKey = String(householdRecord.residenceId) + '|' +
                            String(householdRecord.residenceUnitNumber);
                        if (unitsByResidenceAndNumber.get(reverseKey) !==
                            householdRecord.id) {
                            householdReverseReferenceMismatches.push({
                                householdId: householdRecord.id,
                                residenceId: householdRecord.residenceId,
                                unitNumber: householdRecord.residenceUnitNumber
                            });
                        }
                    }
                }

                var householdIndexAvailable = canonicalHouseholds !== null;
                var ok = dupes.length === 0 &&
                    duplicateUnitIds.length === 0 &&
                    duplicateUnitNumbers.length === 0 &&
                    unitsWithStaleHouseholdReference.length === 0 &&
                    unitsWithMissingHousehold.length === 0 &&
                    householdsOccupyingMultipleUnits.length === 0 &&
                    householdIndexAvailable &&
                    householdReverseReferenceMismatches.length === 0;

                return {
                    ok: ok,
                    duplicates: dupes,
                    duplicateUnitIds: duplicateUnitIds,
                    duplicateUnitNumbers: duplicateUnitNumbers,
                    unitsWithStaleHouseholdReference: unitsWithStaleHouseholdReference,
                    unitsWithMissingHousehold: unitsWithMissingHousehold,
                    householdsOccupyingMultipleUnits: householdsOccupyingMultipleUnits,
                    householdReverseReferenceMismatches: householdReverseReferenceMismatches,
                    householdIndexAvailable: householdIndexAvailable,
                    count: all.length
                };
            } catch (e) {
                return { ok: false, reason: e.message };
            }
        },
        getVersion: function() { return 10; }
    };

    // =========================================================================
    // 20. EXPORTS
    // =========================================================================


    // ---------------------------------------------------------------------
    // Independent physical occupancy and rental agreements.
    // Household membership is deliberately NOT changed by these records.
    // ---------------------------------------------------------------------
    function _occupancyStore() {
        var d = window.masterData.data;
        if (!Array.isArray(d.residenceOccupancies)) d.residenceOccupancies = [];
        if (!Array.isArray(d.residenceRentalAgreements)) d.residenceRentalAgreements = [];
        return d;
    }
    function _migrateLegacyOccupancy() {
        var d = _occupancyStore();
        var changed = d.residenceOccupancyMigrationVersion !== 1;
        // Reconcile on every access, not only the first boot: legacy Residence
        // Manager commands may still assign/vacate units while old screens are
        // being phased out. The stable legacyUnitKey makes this idempotent.
        var residences = _getAllResidenceRecords({includeDemolished:true});
        residences.forEach(function(r) {
            (r.units || []).forEach(function(u) {
                if (!u) return;
                var key = r.id + '|' + u.id;
                var active = null;
                for (var i=0;i<d.residenceOccupancies.length;i++) {
                    var existing=d.residenceOccupancies[i];
                    if(existing&&existing.legacyUnitKey===key&&
                        (existing.endYear===null||existing.endYear===undefined)) active=existing;
                }
                var occupied = !!u.householdId && !u.isVacant && !u.isDemolished;
                if (active && (!occupied || active.occupantId !== u.householdId)) {
                    // Legacy unit association history already carries the
                    // effective vacancy/move year. Prefer that dated fact over
                    // the current simulation year, otherwise migrating a unit
                    // vacated in 1920 while the world is in 1930 would make
                    // the old household appear resident for another decade.
                    var historicalEndYear = null;
                    var associationHistory = Array.isArray(u.associationHistory)
                        ? u.associationHistory : [];
                    for (var ah = associationHistory.length - 1; ah >= 0; ah--) {
                        var association = associationHistory[ah];
                        if (!association || association.householdId !== active.occupantId) continue;
                        var associationStart = Number(association.year);
                        var associationEnd = Number(association.endedYear);
                        if (Number.isInteger(associationEnd)
                            && Number.isInteger(associationStart)
                            && associationStart <= active.startYear
                            && associationEnd >= active.startYear) {
                            historicalEndYear = associationEnd;
                            break;
                        }
                    }
                    if (historicalEndYear === null
                        && !occupied
                        && Number.isInteger(u.vacantYear)
                        && u.vacantYear >= active.startYear) {
                        historicalEndYear = u.vacantYear;
                    }
                    active.endYear = historicalEndYear !== null
                        ? historicalEndYear : _getCurrentYear();
                    active.endReason = 'Legacy unit assignment changed';
                    active = null;
                    changed = true;
                }
                // A legacy unit without assignedYear has no trustworthy
                // effective date. Do not manufacture one from the current year.
                if (occupied && !active && typeof u.assignedYear === 'number'
                    && isFinite(u.assignedYear)) {
                    d.residenceOccupancies.push({
                        id: _generateId('occupancy'),
                        residenceId: r.id, unitId: u.id,
                        occupantType: 'household', occupantId: u.householdId,
                        startYear: u.assignedYear,
                        endYear: null, legacyUnitKey: key,
                        source: 'legacy_unit_migration', createdAt: Date.now()
                    });
                    changed = true;
                }
            });
        });
        d.residenceOccupancyMigrationVersion = 1;
        if (changed) _commit('residenceOccupancyMigrated', {
            occupancyCount: d.residenceOccupancies.length
        });
    }
    function addOccupancy(input) {
        input = input || {};
        var r = _getResidenceRecord(input.residenceId);
        if (!r) return _fail('NOT_FOUND', 'Residence not found');
        if (input.occupantType !== 'character' && input.occupantType !== 'household')
            return _fail('INVALID_OCCUPANT_TYPE', 'Occupant type must be character or household');
        if (!input.occupantId) return _fail('INVALID_OCCUPANT', 'Occupant ID is required');
        if (input.occupantType === 'character' && !_getCharacterById(input.occupantId))
            return _fail('OCCUPANT_NOT_FOUND', 'Character not found');
        if (input.occupantType === 'household' && _householdQueriesAvailable() &&
            window.HouseholdQueries.getHousehold && !window.HouseholdQueries.getHousehold(input.occupantId))
            return _fail('OCCUPANT_NOT_FOUND', 'Household not found');
        var d = _occupancyStore(); _migrateLegacyOccupancy();
        var start = _resolveYear(input.startYear);
        if (start === null) return _fail('INVALID_YEAR', 'Invalid occupancy start year');
        var end = input.endYear === undefined || input.endYear === null ? null : Number(input.endYear);
        if (end !== null && (!isFinite(end) || end < start)) return _fail('INVALID_YEAR_RANGE', 'End year must be on or after start year');
        var unit = null;
        if (input.unitId) {
            for (var i=0;i<(r.units||[]).length;i++) if (r.units[i].id === input.unitId) unit=r.units[i];
            if (!unit) return _fail('UNIT_NOT_FOUND', 'Residence unit not found');
        }
        var rec = {id:_generateId('occupancy'), residenceId:r.id, unitId:input.unitId||null,
            spaceId:input.spaceId||null, occupantType:input.occupantType, occupantId:input.occupantId,
            startYear:start, endYear:end, rentalAgreementId:input.rentalAgreementId||null,
            notes:input.notes||'', createdAt:Date.now()};
        d.residenceOccupancies.push(rec);
        _commit('residenceOccupancyAdded', {occupancyId:rec.id,residenceId:r.id,occupantId:rec.occupantId});
        return _ok(JSON.parse(JSON.stringify(rec)));
    }
    function endOccupancy(occupancyId, endYear, reason, options) {
        options = options || {};
        var d = _occupancyStore();
        _migrateLegacyOccupancy();
        var rec = d.residenceOccupancies.find(function (o) {
            return o && o.id === occupancyId;
        });
        if (!rec) return _fail('NOT_FOUND', 'Occupancy record not found');
        var y = _resolveYear(endYear);
        if (y === null || !Number.isInteger(y)
            || (typeof window.isValidYear === 'function' && !window.isValidYear(y))
            || y < rec.startYear) {
            return _fail('INVALID_YEAR_RANGE', 'End year must be an integer on or after occupancy start year');
        }
        var sourceEventId = typeof options.sourceEventId === 'string'
            && options.sourceEventId.length > 0 ? options.sourceEventId : null;
        var isAlreadyEnded = rec.endYear !== null && rec.endYear !== undefined;
        if (isAlreadyEnded) {
            if (!sourceEventId || rec.endSource !== 'character_death'
                || rec.endSourceEventId !== sourceEventId) {
                return _fail('ALREADY_ENDED', 'Occupancy has already ended for a different or manual reason');
            }
            if (rec.endYear === y) {
                return _ok(Object.assign({}, JSON.parse(JSON.stringify(rec)), {
                    alreadyEnded: true
                }));
            }
            var conflictingReopen = d.residenceOccupancies.some(function (entry) {
                return entry && entry.reopensOccupancyId === rec.id
                    && typeof entry.startYear === 'number' && entry.startYear <= y;
            });
            if (conflictingReopen) {
                return _fail('OCCUPANCY_CORRECTION_CONFLICT',
                    'The corrected death year would overlap a later resurrection occupancy episode.');
            }
            rec.endYear = y;
            rec.endReason = reason || 'Occupancy ended';
            rec.correctedAt = Date.now();
            _commit('residenceOccupancyDeathEndCorrected', {
                occupancyId: occupancyId,
                endYear: y,
                sourceEventId: sourceEventId
            });
            return _ok(Object.assign({}, JSON.parse(JSON.stringify(rec)), {
                corrected: true
            }));
        }
        rec.endYear = y;
        rec.endReason = reason || 'Occupancy ended';
        if (sourceEventId) {
            rec.endSource = 'character_death';
            rec.endSourceEventId = sourceEventId;
        }
        _commit('residenceOccupancyEnded', {
            occupancyId: occupancyId,
            endYear: y,
            sourceEventId: sourceEventId
        });
        return _ok(JSON.parse(JSON.stringify(rec)));
    }

    function reopenOccupancyAfterResurrection(occupancyId, startYear,
                                               deathSourceEventId,
                                               resurrectionSourceEventId) {
        var d = _occupancyStore();
        _migrateLegacyOccupancy();
        var original = d.residenceOccupancies.find(function (entry) {
            return entry && entry.id === occupancyId;
        });
        if (!original) return _fail('NOT_FOUND', 'Original occupancy record not found');
        if (original.endSource !== 'character_death'
            || !deathSourceEventId
            || original.endSourceEventId !== deathSourceEventId) {
            return _fail('DEATH_SOURCE_MISMATCH',
                'Only an occupancy ended by the matching death event can be reopened after resurrection.');
        }
        var y = _resolveYear(startYear);
        if (y === null || !Number.isInteger(y)
            || (typeof window.isValidYear === 'function' && !window.isValidYear(y))
            || y <= original.endYear) {
            return _fail('INVALID_YEAR_RANGE',
                'Resurrection occupancy must begin after the death-ended occupancy interval.');
        }
        var resurrectionSource = typeof resurrectionSourceEventId === 'string'
            && resurrectionSourceEventId.length > 0
            ? resurrectionSourceEventId
            : 'resurrection:' + original.occupantId + ':' + y;
        var existingEpisode = d.residenceOccupancies.find(function (entry) {
            return entry && entry.reopensOccupancyId === original.id
                && entry.sourceEventId === resurrectionSource;
        });
        if (existingEpisode) {
            return _ok(Object.assign({}, JSON.parse(JSON.stringify(existingEpisode)), {
                alreadyApplied: true
            }));
        }
        var overlapping = d.residenceOccupancies.some(function (entry) {
            if (!entry || entry.id === original.id
                || entry.residenceId !== original.residenceId
                || (original.unitId && entry.unitId
                    && entry.unitId !== original.unitId)) return false;
            var endsAfterStart = entry.endYear === null || entry.endYear === undefined
                || entry.endYear >= y;
            return typeof entry.startYear === 'number'
                && entry.startYear <= y && endsAfterStart;
        });
        if (overlapping) {
            return _fail('OCCUPANCY_EPISODE_CONFLICT',
                'Another occupancy episode already covers the resurrection year.');
        }
        var reopened = {
            id: _generateId('occupancy'),
            residenceId: original.residenceId,
            unitId: original.unitId || null,
            spaceId: original.spaceId || null,
            occupantType: original.occupantType,
            occupantId: original.occupantId,
            startYear: y,
            endYear: null,
            rentalAgreementId: original.rentalAgreementId || null,
            notes: original.notes || '',
            source: 'character_resurrection',
            sourceEventId: resurrectionSource,
            reopensOccupancyId: original.id,
            createdAt: Date.now()
        };
        d.residenceOccupancies.push(reopened);
        _commit('residenceOccupancyReopenedAfterResurrection', {
            occupancyId: reopened.id,
            originalOccupancyId: original.id,
            startYear: y,
            sourceEventId: resurrectionSource
        });
        return _ok(JSON.parse(JSON.stringify(reopened)));
    }

    function createRentalAgreement(input) {
        input=input||{};
        var r=_getResidenceRecord(input.residenceId);
        if(!r) return _fail('NOT_FOUND','Residence not found');
        var amount=Number(input.rentAmount);
        if(!isFinite(amount)||amount<0) return _fail('INVALID_RENT','Rent must be a non-negative number');
        if(!Array.isArray(input.tenants)||!input.tenants.length) return _fail('TENANTS_REQUIRED','At least one tenant is required');
        var start=_resolveYear(input.startYear);
        if(start===null) return _fail('INVALID_YEAR','Invalid rental start year');
        var end=input.endYear===undefined||input.endYear===null?null:Number(input.endYear);
        if(end!==null&&(!isFinite(end)||end<start)) return _fail('INVALID_YEAR_RANGE','End year must be on or after start year');
        var tenants=[],total=0;
        for(var i=0;i<input.tenants.length;i++){
            var t=input.tenants[i]||{};
            if(t.type!=='character'&&t.type!=='household') return _fail('INVALID_TENANT_TYPE','Tenant type must be character or household');
            if(!t.id) return _fail('INVALID_TENANT','Every tenant needs an ID');
            var share=t.share===undefined?null:Number(t.share);
            if(share!==null&&(!isFinite(share)||share<0)) return _fail('INVALID_SHARE','Tenant shares must be non-negative');
            tenants.push({type:t.type,id:t.id,share:share}); if(share!==null) total+=share;
        }
        if(tenants.some(function(t){return t.share===null;})){
            tenants.forEach(function(t){if(t.share===null)t.share=1/tenants.length;});
        } else if(total<=0) return _fail('INVALID_SHARE','Tenant shares must total more than zero');
        var shareTotal=tenants.reduce(function(n,t){return n+t.share;},0);
        tenants.forEach(function(t){t.share=t.share/shareTotal;});
        var d=_occupancyStore(); _migrateLegacyOccupancy();
        var agreement={id:_generateId('rental'),residenceId:r.id,unitId:input.unitId||null,
            spaceId:input.spaceId||null,tenantParties:tenants,landlordType:input.landlordType||null,
            landlordId:input.landlordId||null,rentAmount:amount,startYear:start,endYear:end,
            status:end===null?'active':'ended',paymentHistory:[],notes:input.notes||'',createdAt:Date.now()};
        if((agreement.landlordType||agreement.landlordId) &&
            (!['character','household'].includes(agreement.landlordType)||!agreement.landlordId))
            return _fail('INVALID_LANDLORD','Landlord must have both a valid type and ID, or be omitted');
        d.residenceRentalAgreements.push(agreement);
        _commit('residenceRentalAgreementCreated',{agreementId:agreement.id,residenceId:r.id});
        return _ok(JSON.parse(JSON.stringify(agreement)));
    }
    function endRentalAgreement(agreementId,endYear,reason) {
        var d=_occupancyStore(); _migrateLegacyOccupancy();
        var a=d.residenceRentalAgreements.find(function(x){return x&&x.id===agreementId;});
        if(!a) return _fail('NOT_FOUND','Rental agreement not found');
        if(a.endYear!==null&&a.endYear!==undefined) return _fail('ALREADY_ENDED','Rental agreement already ended');
        var y=_resolveYear(endYear);
        if(y===null||y<a.startYear) return _fail('INVALID_YEAR','End year must be on or after start year');
        a.endYear=y;a.status='ended';a.endReason=reason||'Rental ended';
        _commit('residenceRentalAgreementEnded',{agreementId:agreementId,endYear:y});
        return _ok(JSON.parse(JSON.stringify(a)));
    }
    function getOccupantsAtResidence(residenceId,year) {
        var d=_occupancyStore(); _migrateLegacyOccupancy();
        var y=_resolveYear(year);
        return d.residenceOccupancies.filter(function(o){return o.residenceId===residenceId&&o.startYear<=y&&(o.endYear===null||o.endYear===undefined||o.endYear>=y);}).map(function(o){return JSON.parse(JSON.stringify(o));});
    }
    function getOccupancyHistory(residenceId) {
        var d=_occupancyStore(); _migrateLegacyOccupancy();
        return d.residenceOccupancies.filter(function(o){return !residenceId||o.residenceId===residenceId;})
            .map(function(o){return JSON.parse(JSON.stringify(o));})
            .sort(function(a,b){return Number(a.startYear)-Number(b.startYear);});
    }
    function getRentalAgreements(residenceId) {
        var d=_occupancyStore(); _migrateLegacyOccupancy();
        return d.residenceRentalAgreements.filter(function(a){return !residenceId||a.residenceId===residenceId;})
            .map(function(a){return JSON.parse(JSON.stringify(a));})
            .sort(function(a,b){return Number(a.startYear)-Number(b.startYear);});
    }
    function _financialHousehold(type,id,year) {
        if(type==='household') return id;
        var h=null;
        if (_householdQueriesAvailable()
            && typeof window.HouseholdQueries.getCharacterHouseholdAtYear === 'function') {
            h = window.HouseholdQueries.getCharacterHouseholdAtYear(id, year);
        } else if (year === _getCurrentYear()
            && typeof window.getCharacterHousehold === 'function') {
            h = window.getCharacterHousehold(id);
        } else if (year === _getCurrentYear()
            && _householdQueriesAvailable()
            && typeof window.HouseholdQueries.getCharacterHousehold === 'function') {
            h = window.HouseholdQueries.getCharacterHousehold(id);
        }
        if(Array.isArray(h)) h=h[0];
        return h&&h.id?h.id:null;
    }

    function getAnnualRentTotals(householdId,year) {
        var d=_occupancyStore(); _migrateLegacyOccupancy();
        var y=_resolveYear(year),income=0,expenses=0;
        if(y===null) return {income:0,expenses:0};
        d.residenceRentalAgreements.forEach(function(a){
            if(!a||a.startYear>y||(a.endYear!==null&&a.endYear!==undefined&&a.endYear<y))return;
            (a.tenantParties || []).forEach(function(t){
                if(_financialHousehold(t.type,t.id,y)===householdId) expenses+=a.rentAmount*t.share;
            });
            if(a.landlordId&&_financialHousehold(a.landlordType,a.landlordId,y)===householdId) income+=a.rentAmount;
        });
        // Legacy rental history is projected through the selected year.
        // Never use the current renter/owner pointers for an earlier year.
        _getAllResidenceRecords({includeDemolished:true}).forEach(function(r){
            if(d.residenceRentalAgreements.some(function(a){return a.residenceId===r.id;}))return;
            var snapshot = getResidenceAtYear(r.id, y);
            if(!snapshot || snapshot.historicalRentalUnknown || !snapshot.renterId) return;
            var rent = Number(snapshot.rentAmount || 0);
            if(_financialHousehold(snapshot.renterType,snapshot.renterId,y)===householdId) expenses+=rent;
            if(snapshot.ownerId && !snapshot.historicalOwnerUnknown
                && _financialHousehold(snapshot.ownerType,snapshot.ownerId,y)===householdId) income+=rent;
        });
        return {income:income,expenses:expenses};
    }


    var api = {
        // Constants — aliased to the SAME frozen objects as
        // HouseholdConstants. Consumers reading window.ResidenceSystem.*
        // and consumers reading window.HouseholdConstants.* see the same
        // catalog.
        RESIDENCE_TYPES: RESIDENCE_TYPES,
        RESIDENCE_STATUS: RESIDENCE_STATUS,
        RENTAL_STATUS: RENTAL_STATUS,
        getResidenceTypes: getResidenceTypes,
        getResidenceConditions: getResidenceConditions,

        // Persistence boundary
        persist: persist,
        hydrateFromMasterData: hydrateFromMasterData,

        // CRUD
        createResidence: createResidence,
        updateResidence: updateResidence,
        deleteResidence: deleteResidence,

        // Units
        addUnit: addUnit,
        removeUnit: removeUnit,
        assignHouseholdToUnit: assignHouseholdToUnit,
        markUnitVacant: markUnitVacant,
        demolishUnit: demolishUnit,

        // Residence-level vacancy
        markResidenceVacant: markResidenceVacant,
        assignHouseholdToVacantResidence: assignHouseholdToVacantResidence,

        // Name
        updateResidenceName: updateResidenceName,

        // Rental
        setResidenceOwner: setResidenceOwner,
        getResidenceOwner: getResidenceOwner,
        setResidenceRenter: setResidenceRenter,
        addOccupancy: addOccupancy,
        endOccupancy: endOccupancy,
        reopenOccupancyAfterResurrection: reopenOccupancyAfterResurrection,
        getOccupantsAtResidence: getOccupantsAtResidence,
        getOccupancyHistory: getOccupancyHistory,
        getRentalAgreements: getRentalAgreements,
        createRentalAgreement: createRentalAgreement,
        endRentalAgreement: endRentalAgreement,
        getAnnualRentTotals: getAnnualRentTotals,
        getResidenceRenter: getResidenceRenter,
        endResidenceRental: endResidenceRental,
        updateResidenceRent: updateResidenceRent,
        recordRentPayment: recordRentPayment,

        // Staff
        addStaffPosition: addStaffPosition,
        updateStaffPosition: updateStaffPosition,
        removeStaffPosition: removeStaffPosition,
        assignCharacterToStaffPosition: assignCharacterToStaffPosition,
        endStaffAssignment: endStaffAssignment,
        deleteStaffAssignment: deleteStaffAssignment,

        // Rehabilitation & demolition
        calculateRepairCost: calculateRepairCost,
        rehabilitateResidence: rehabilitateResidence,
        demolishResidence: demolishResidence,

        // Queries
        getResidence: getResidence,
        getResidenceAtYear: getResidenceAtYear,
        getAllResidencesAtYear: getAllResidencesAtYear,
        getHouseholdResidencesAtYear: getHouseholdResidencesAtYear,
        getAllResidences: getAllResidences,
        getResidencesByLocation: getResidencesByLocation,
        getResidencesByOwner: getResidencesByOwner,
        getResidencesByRenter: getResidencesByRenter,
        getResidencesByHousehold: getResidencesByHousehold,
        getUnits: getUnits,
        getUnit: getUnit,
        getVacantUnits: getVacantUnits,
        getOccupiedUnits: getOccupiedUnits,
        getVacantResidences: getVacantResidences,
        getUnitStats: getUnitStats,
        getResidenceHistory: getResidenceHistory,
        getResidenceTimeline: getResidenceTimeline,
        getResidenceNameHistory: getResidenceNameHistory,
        getResidenceAssociationHistory: getResidenceAssociationHistory,
        getResidenceRentalHistory: getResidenceRentalHistory,
        getRentPayments: getRentPayments,
        getTotalRentIncome: getTotalRentIncome,
        getTotalRentExpenses: getTotalRentExpenses,
        getStaffPositions: getStaffPositions,
        getStaffAssignments: getStaffAssignments,
        getResidenceRecommendations: getResidenceRecommendations,
        getResidenceStatistics: getResidenceStatistics,

        // Integration
        getHouseholdUnits: getHouseholdUnits,

        // Diagnostics
        _diagnostics: _diagnostics
    };

    window.ResidenceSystem = api;

    if (typeof module !== 'undefined' && module.exports) {
        module.exports = api;
    }

    // =========================================================================
    // 21. AUTO-HYDRATE
    // =========================================================================

    (function _autoHydrate() {
        try {
            hydrateFromMasterData();
        } catch (e) {
            if (typeof console !== 'undefined' && console.error) {
                console.error(
                    'ResidenceSystem: initial hydrate failed. ' +
                    'Use ResidenceSystem._diagnostics.getIntegrityReport() ' +
                    'to inspect.', e);
            }
        }
    })();

    if (typeof window !== 'undefined' && window.addEventListener) {
        window.addEventListener('masterDataUpdated', function() {
            try {
                hydrateFromMasterData();
            } catch (e) {
                if (typeof console !== 'undefined' && console.error) {
                    console.error(
                        'ResidenceSystem: hydrate on masterDataUpdated failed',
                        e);
                }
            }
        });
    }

})();
