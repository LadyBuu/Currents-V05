/**
 * =============================================================================
 * STILL WATERS - RELIGION COMMANDS (religion-commands.js)
 * =============================================================================
 *
 * LOCATION: js/religion/religion-commands.js
 *
 * All write operations for religion management.
 *
 * Every command follows the same shape:
 *
 *     validate (ReligionValidation)
 *       → check rule (ReligionRules)
 *       → clone candidate
 *       → mutate via ReligionState primitives
 *       → _commit (markDirty → publish → dispatch)
 *
 * Persistence is NOT part of that shape. Commands do not call saveMasterData
 * directly. The modal (or the caller) calls ReligionCommands.persist() once
 * per batch. persist() is the single save site in this module.
 *
 * CHARACTER-RELIGION WRITES:
 *   Three character fields are owned by the character domain:
 *
 *     character.religionId
 *     character.religionHistory
 *
 *   This module does NOT write them directly. It routes through
 *   CharacterCommands.setReligion, which is the ONLY sanctioned writer
 *   for these fields. See CharacterCommands::setReligion and the
 *   RELIGION FIELDS section in character-commands.js.
 *
 * RETURN SHAPE:
 *   Every command returns { success, data?, reason? }. On success, `data`
 *   is a DETACHED CLONE of the record that was written. Callers may
 *   mutate `data` freely without affecting canonical state. On failure,
 *   `reason` is a human-readable string; no `data` field is present.
 *
 *   Prior revisions returned the same object reference that was pushed
 *   into masterData.data.religions, so a caller mutating `result.data`
 *   corrupted canonical state silently.
 *
 * LAW ENUM SOURCE:
 *   Law vocabulary is split across two modules, with different shapes
 *   and different field names. _readLawEnums() below normalizes both
 *   into the plain-object shape the rest of this module expects:
 *
 *     SettlementLawDefinitions (js/settlement/settlement-law-definitions.js)
 *       LAW_TYPES      array of { id, name, ... }
 *       LAW_DOMAINS    array of { id, name }
 *       LAW_SEVERITIES array of { id, name }
 *       (no LAW_CATEGORIES — categories are not a settlement concept)
 *
 *     CrimeConstants (js/crime/crime-constants.js)
 *       CRIME_TYPES    object { KEY: 'string' }
 *       LAW_CATEGORIES object { KEY: 'string' }
 *       LAW_SEVERITY   object { KEY: 'string' }   ← SINGULAR
 *
 *   Prior revisions read SettlementLawDefinitions.LAW_CATEGORIES and
 *   .LAW_SEVERITIES directly. Neither field exists upstream: LAW_CATEGORIES
 *   is undefined on SettlementLawDefinitions, and the severity enum lives
 *   on CrimeConstants as LAW_SEVERITY (singular). Both were null, so
 *   validation reported "enum not loaded" for both, and law creation
 *   failed. See the REFACTOR HISTORY entry below.
 *
 * PERSISTENCE TRUTH:
 *   _save() inspects the boolean return of saveMasterData() and throws
 *   on false, using getLastSaveError() to surface the underlying reason.
 *   This is Pattern A from storage.js's DOMAIN PERSIST CONTRACT; the
 *   prior revision used Pattern C (discard the boolean, report success
 *   unconditionally). Pattern C is prohibited by storage.js and was
 *   already fixed in settlement-command-commit.js.
 *
 * TIME CONTRACT:
 *   Uses window.getCurrentYear from js/core/time.js. The deprecated
 *   window.getCurrentYearSafe alias is NOT used.
 *
 * DEPENDENCIES:
 *   - religion-state.js       (primitives, publish)
 *   - religion-queries.js     (reads)
 *   - religion-validation.js  (structural rules)
 *   - religion-rules.js       (eligibility rules)
 *   - character-commands.js   (setReligion — the ONLY sanctioned writer
 *                              for character.religionId / religionHistory)
 *   - accessors.js            (getCharacterById, getPlaceById)
 *   - ids.js                  (generateId)
 *   - time.js                 (getCurrentYear)
 *   - storage.js              (saveMasterData, getLastSaveError — via
 *                              persist only)
 *
 * ICON POLICY: No emojis. No icons in confirm/cancel buttons.
 *
 * =============================================================================
 * REFACTOR HISTORY:
 *   Current revision:
 *     - _readLawEnums() now normalizes upstream shapes. The settlement
 *       and crime bundles export law vocabulary in two different shapes
 *       (arrays of objects vs. plain objects), under two different sets
 *       of field names, on two different modules. Prior revisions read
 *       the wrong module for categories and the wrong field name for
 *       severities, producing null enums for both and failing every
 *       law create/update with "Law category enum not loaded" /
 *       "Law severity enum not loaded".
 *
 *       The fix introduces _normalizeEnum(raw, valueKey), which accepts
 *       either shape and returns a plain object { value: value, ... }.
 *       Sources:
 *         types      → SettlementLawDefinitions.LAW_TYPES   (array)
 *         domains    → SettlementLawDefinitions.LAW_DOMAINS (array)
 *         categories → CrimeConstants.LAW_CATEGORIES        (object)
 *         severities → CrimeConstants.LAW_SEVERITY          (object, SINGULAR)
 *                      fallback: SettlementLawDefinitions.LAW_SEVERITIES (array)
 *         crimeTypes → CrimeConstants.CRIME_TYPES           (object)
 *
 *       The downstream shape (plain object of string→string) is unchanged,
 *       so _enumValues / _pickDefault / _isValidEnumAgainst all keep
 *       working without modification.
 *     - _save() inspects saveMasterData()'s boolean return and throws
 *       on false, using getLastSaveError() for the underlying reason.
 *       See PERSISTENCE TRUTH.
 *     - createReligion, updateReligion, addGod, updateGod, addLaw,
 *       updateLaw return a DETACHED CLONE of the record as `data`.
 *     - _commit no longer calls hydrateFromMasterData(); the State
 *       primitive already re-hydrates after each write.
 *   Previous revisions:
 *     - R1: character-religion writes routed through
 *       CharacterCommands.setReligion.
 *     - Phase 7: _commit no longer saves; persist() is the single save
 *       site. Mutations route through ReligionState primitives.
 *     - Law mutations absorbed from religion-laws.js.
 * =============================================================================
 */

(function() {
    'use strict';

    // =========================================================================
    // 1. FIELD ALLOWLIST
    // =========================================================================

    var _ALLOWED_UPDATE_FIELDS = {
        name: true,
        displayName: true,
        icon: true,
        description: true,
        trait: true,
        isOrganized: true,
        allowsConversion: true,
        proselytizes: true,
        inheritanceRule: true,
        notes: true
    };

    // =========================================================================
    // 2. DEPENDENCY RESOLUTION
    // =========================================================================

    function _state() {
        if (typeof window.ReligionState === 'undefined') {
            throw new Error('ReligionCommands requires ReligionState.');
        }
        return window.ReligionState;
    }

    function _queries() {
        if (typeof window.ReligionQueries === 'undefined') {
            throw new Error('ReligionCommands requires ReligionQueries.');
        }
        return window.ReligionQueries;
    }

    function _validation() {
        if (typeof window.ReligionValidation === 'undefined') {
            throw new Error('ReligionCommands requires ReligionValidation.');
        }
        return window.ReligionValidation;
    }

    function _rules() {
        if (typeof window.ReligionRules === 'undefined') {
            throw new Error('ReligionCommands requires ReligionRules.');
        }
        return window.ReligionRules;
    }

    function _characterCommands() {
        if (typeof window.CharacterCommands === 'undefined') {
            throw new Error('ReligionCommands requires CharacterCommands.');
        }
        if (typeof window.CharacterCommands.setReligion !== 'function') {
            throw new Error(
                'ReligionCommands requires CharacterCommands.setReligion. ' +
                'This is the only sanctioned writer for character.religionId / ' +
                'character.religionHistory.'
            );
        }
        return window.CharacterCommands;
    }

    function _getCharacterById(id) {
        if (typeof window.getCharacterById !== 'function') {
            throw new Error('ReligionCommands requires accessors.getCharacterById.');
        }
        return window.getCharacterById(id);
    }

    function _getPlaceById(id) {
        if (typeof window.getPlaceById !== 'function') {
            throw new Error('ReligionCommands requires accessors.getPlaceById.');
        }
        return window.getPlaceById(id);
    }

    function _generateId(prefix) {
        if (typeof window.generateId !== 'function') {
            throw new Error('ReligionCommands requires ids.generateId.');
        }
        return window.generateId(prefix);
    }

    function _getCurrentYear() {
        if (typeof window.getCurrentYear !== 'function') {
            throw new Error(
                'religion-commands.js requires time.js (getCurrentYear).'
            );
        }
        return window.getCurrentYear();
    }

    // =========================================================================
    // 3. LAW ENUM SOURCE
    // =========================================================================
    //
    // Law vocabulary is split across two modules with two different
    // shapes:
    //
    //   SettlementLawDefinitions (js/settlement/settlement-law-definitions.js)
    //     LAW_TYPES      array of { id, name, ... }  ← not a plain object
    //     LAW_DOMAINS    array of { id, name }
    //     LAW_SEVERITIES array of { id, name }
    //     (no LAW_CATEGORIES — categories are not a settlement concept)
    //
    //   CrimeConstants (js/crime/crime-constants.js)
    //     CRIME_TYPES    object of { KEY: 'string' }   ← plain object
    //     LAW_CATEGORIES object of { KEY: 'string' }
    //     LAW_SEVERITY   object of { KEY: 'string' }   ← SINGULAR, not SEVERITIES
    //
    // The rest of this module (and religion-validation.js) expects every
    // enum to be a PLAIN OBJECT whose values are the canonical strings.
    // That is what _enumValues / _pickDefault / _isValidEnumAgainst
    // all assume. Two of the five enums are arrays-of-objects upstream,
    // and two live on a different module under different names. This
    // helper normalizes all five into the shape the consumers expect,
    // so nothing downstream has to know about the upstream shape.
    //
    // Prior revisions read SettlementLawDefinitions.LAW_CATEGORIES and
    // .LAW_SEVERITIES directly — neither field exists upstream. Both
    // were undefined, so validation reported "enum not loaded" for
    // both, and law creation failed.
    //
    // Each returned enum is either a plain object (populated) or null
    // (source not loaded / malformed). A null enum is caught by
    // validation, which fails loudly rather than silently treating
    // every value as invalid.

    function _normalizeEnum(raw, valueKey) {
        // Accepts either an object of { KEY: 'string' } or an array of
        // objects with a value field (default 'id'). Returns a plain
        // object whose values are the canonical strings, or null if the
        // input cannot be normalized.
        if (!raw) return null;

        // Case A: plain object { KEY: 'string', ... }
        if (!Array.isArray(raw) && typeof raw === 'object') {
            var out = {};
            for (var k in raw) {
                if (!Object.prototype.hasOwnProperty.call(raw, k)) continue;
                var v = raw[k];
                if (typeof v === 'string' && v.length > 0) {
                    out[v] = v;
                }
            }
            return Object.keys(out).length > 0 ? out : null;
        }

        // Case B: array of objects [{ id: 'law', name: 'Law' }, ...]
        if (Array.isArray(raw)) {
            var outArr = {};
            for (var i = 0; i < raw.length; i++) {
                var entry = raw[i];
                if (!entry || typeof entry !== 'object') continue;
                var id = entry[valueKey];
                if (typeof id !== 'string' || id.length === 0) continue;
                outArr[id] = id;
            }
            return Object.keys(outArr).length > 0 ? outArr : null;
        }

        return null;
    }

    function _readLawEnums() {
        var out = {
            types: null,
            categories: null,
            domains: null,
            severities: null,
            crimeTypes: null
        };

        var sld = (typeof window.SettlementLawDefinitions !== 'undefined')
            ? window.SettlementLawDefinitions
            : null;
        var cc = (typeof window.CrimeConstants !== 'undefined')
            ? window.CrimeConstants
            : null;

        // ---- Types: SettlementLawDefinitions.LAW_TYPES (array of objects) ----
        if (sld && sld.LAW_TYPES) {
            out.types = _normalizeEnum(sld.LAW_TYPES, 'id');
        }

        // ---- Domains: SettlementLawDefinitions.LAW_DOMAINS (array of objects) ----
        if (sld && sld.LAW_DOMAINS) {
            out.domains = _normalizeEnum(sld.LAW_DOMAINS, 'id');
        }

        // ---- Categories: CrimeConstants.LAW_CATEGORIES (plain object) ----
        // Settlement law definitions do not carry categories; the
        // category vocabulary is a crime-domain concept.
        if (cc && cc.LAW_CATEGORIES) {
            out.categories = _normalizeEnum(cc.LAW_CATEGORIES, 'id');
        }

        // ---- Severities: CrimeConstants.LAW_SEVERITY (singular, plain object) ----
        // Note: CrimeConstants exports LAW_SEVERITY (singular). The
        // SettlementLawDefinitions module has LAW_SEVERITIES (plural,
        // array of objects) — either works. Prefer CrimeConstants
        // because that is where the crime domain reads from, so both
        // sides agree on the canonical set.
        if (cc && cc.LAW_SEVERITY) {
            out.severities = _normalizeEnum(cc.LAW_SEVERITY, 'id');
        } else if (sld && sld.LAW_SEVERITIES) {
            out.severities = _normalizeEnum(sld.LAW_SEVERITIES, 'id');
        }

        // ---- Crime types: CrimeConstants.CRIME_TYPES (plain object) ----
        if (cc && cc.CRIME_TYPES) {
            out.crimeTypes = _normalizeEnum(cc.CRIME_TYPES, 'id');
        }

        return out;
    }

    function _enumValues(enumObj) {
        if (!enumObj || typeof enumObj !== 'object') return null;
        var vals = [];
        for (var k in enumObj) {
            if (!Object.prototype.hasOwnProperty.call(enumObj, k)) continue;
            var v = enumObj[k];
            if (typeof v === 'string' && v.length > 0) {
                vals.push(v);
            }
        }
        return vals;
    }

    function _pickDefault(enumObj, preferredKey, fallbackLiteral) {
        if (enumObj && typeof enumObj === 'object') {
            var v = enumObj[preferredKey];
            if (typeof v === 'string' && v.length > 0) return v;
        }
        return fallbackLiteral;
    }

    // =========================================================================
    // 4. TRANSACTION BOUNDARY
    // =========================================================================
    //
    // Called after the State primitive has already written the canonical
    // change AND re-hydrated indexes. This function does NOT re-hydrate;
    // doing so was a duplicate scan per mutation. Behavioural change: none.

    var _transactionEvents = [];

    function _commit(eventName, payload) {
        if (window.CrossDomainTransaction && window.CrossDomainTransaction.isActive()) {
            _transactionEvents.push({ eventName: eventName, payload: payload });
            return;
        }
        if (typeof window.markDataDirty === 'function') {
            try { window.markDataDirty(); } catch (e) { /* non-fatal */ }
        }

        _state().publish(eventName, payload);
        _dispatch(eventName, payload);
    }

    function _transactionFlushEvents() {
        var pending = _transactionEvents.slice();
        _transactionEvents.length = 0;
        for (var i = 0; i < pending.length; i++) _commit(pending[i].eventName, pending[i].payload);
    }

    function _transactionDiscardEvents() {
        _transactionEvents.length = 0;
    }

    function _dispatch(eventName, payload) {
        try {
            window.dispatchEvent(new CustomEvent(eventName, {
                detail: { religion: payload }
            }));
        } catch (e) {
            // CustomEvent unavailable or dispatch failed. Non-fatal.
        }
    }

    // =========================================================================
    // 5. PERSIST (truthful)
    // =========================================================================
    //
    // The ONLY place in this module that calls saveMasterData. Inspects
    // the boolean return (Pattern A from storage.js). On false, reads
    // getLastSaveError() and throws with the underlying reason.
    //
    // Prior revisions used Pattern C: discarded the boolean, reported
    // success unconditionally. storage.js explicitly prohibits Pattern C.
    //
    // persist() catches the throw and converts it into a structured
    // failure so callers (modals) can toast without throwing.

    function persist() {
        try {
            if (typeof window.saveMasterData !== 'function') {
                throw new Error('saveMasterData is not available');
            }

            var ok = window.saveMasterData();
            if (ok === true) {
                return { success: true };
            }

            var reason = 'saveMasterData returned false';
            if (typeof window.getLastSaveError === 'function') {
                var lastError = window.getLastSaveError();
                if (lastError && lastError.message) {
                    reason = lastError.message;
                }
            }
            return { success: false, reason: reason };
        } catch (e) {
            return {
                success: false,
                reason: e && e.message ? e.message : 'saveMasterData threw'
            };
        }
    }

    // =========================================================================
    // 6. RESULT HELPERS
    // =========================================================================

    function _deny(reason) {
        return { success: false, reason: reason };
    }

    function _denyFromValidation(errors) {
        return _deny(errors.join(', '));
    }

    function _denyFromRule(verdict) {
        return _deny(verdict.reason || 'Operation not allowed');
    }

    // =========================================================================
    // 7. RELIGION CRUD
    // =========================================================================
    //
    // Every success path returns { success: true, data: <clone>, reason }.
    // `data` is always detached from canonical state.

    function createReligion(data) {
        var validation = _validation().validateReligionCreate(data);
        if (!validation.valid) {
            return _denyFromValidation(validation.errors);
        }

        var requestedLocations = Array.isArray(data.locations) ? data.locations : [];
        var seenLocations = Object.create(null);
        for (var locationIndex = 0; locationIndex < requestedLocations.length; locationIndex++) {
            var requestedLocationId = requestedLocations[locationIndex];
            if (!requestedLocationId || typeof requestedLocationId !== 'string') {
                return _deny('Every religion location must have a valid location id');
            }
            if (seenLocations[requestedLocationId]) {
                return _deny('Religion contains a duplicate location association: ' + requestedLocationId);
            }
            if (!_getPlaceById(requestedLocationId)) {
                return _deny('Religion location not found: ' + requestedLocationId);
            }
            seenLocations[requestedLocationId] = true;
        }

        var now = Date.now();

        var religion = {
            id: _generateId('religion'),
            name: data.name.trim(),
            displayName: data.displayName || data.name.trim(),
            icon: data.icon !== undefined ? data.icon : '',
            description: data.description || '',
            trait: data.trait || 'polytheistic',
            isOrganized: data.isOrganized || false,
            allowsConversion: data.allowsConversion !== undefined ? data.allowsConversion : true,
            proselytizes: data.proselytizes || false,
            inheritanceRule: {
                type: data.inheritanceRule && data.inheritanceRule.type
                    ? data.inheritanceRule.type
                    : 'mother',
                priority: data.inheritanceRule && data.inheritanceRule.priority !== undefined
                    ? data.inheritanceRule.priority
                    : 'mother',
                notes: data.inheritanceRule && data.inheritanceRule.notes
                    ? data.inheritanceRule.notes
                    : ''
            },
            gods: [],
            laws: [],
            leader: null,
            leaderHistory: [],
            locations: requestedLocations.slice(),
            schools: [],
            placesOfWorship: [],
            isDeprecated: false,
            deprecatedYear: null,
            createdAt: now,
            updatedAt: now,
            notes: data.notes || ''
        };

        try {
            _state()._addReligion(religion);
        } catch (e) {
            return _deny(e.message);
        }

        _commit('religionCreated', religion);

        return {
            success: true,
            data: _clone(religion),
            reason: 'Religion created successfully'
        };
    }

    function updateReligion(religionId, updates) {
        if (!religionId) return _deny('Religion id is required');
        updates = updates || {};

        // Reject unknown fields up front.
        for (var field in updates) {
            if (!Object.prototype.hasOwnProperty.call(updates, field)) continue;
            if (!_ALLOWED_UPDATE_FIELDS[field]) {
                return _deny(
                    'Field "' + field + '" is not updatable via updateReligion. ' +
                    'Use deprecateReligion / reactivateReligion for lifecycle changes.'
                );
            }
        }

        var canonical = _state()._getReligionCanonical(religionId);
        if (!canonical) {
            return _deny('Religion not found');
        }

        var validation = _validation().validateReligionUpdate(updates);
        if (!validation.valid) {
            return _denyFromValidation(validation.errors);
        }

        var candidate = _clone(canonical);

        if (updates.name !== undefined) candidate.name = updates.name.trim();
        if (updates.displayName !== undefined) candidate.displayName = updates.displayName;
        if (updates.icon !== undefined) candidate.icon = updates.icon;
        if (updates.description !== undefined) candidate.description = updates.description;
        if (updates.trait !== undefined) candidate.trait = updates.trait;
        if (updates.isOrganized !== undefined) candidate.isOrganized = updates.isOrganized;
        if (updates.allowsConversion !== undefined) candidate.allowsConversion = updates.allowsConversion;
        if (updates.proselytizes !== undefined) candidate.proselytizes = updates.proselytizes;
        if (updates.notes !== undefined) candidate.notes = updates.notes;

        if (updates.inheritanceRule !== undefined) {
            candidate.inheritanceRule = {
                type: updates.inheritanceRule.type || candidate.inheritanceRule.type,
                priority: updates.inheritanceRule.priority !== undefined
                    ? updates.inheritanceRule.priority
                    : candidate.inheritanceRule.priority,
                notes: updates.inheritanceRule.notes || ''
            };
        }

        candidate.updatedAt = Date.now();

        try {
            _state()._updateReligion(religionId, candidate);
        } catch (e) {
            return _deny(e.message);
        }

        _commit('religionUpdated', candidate);

        return {
            success: true,
            data: _clone(candidate),
            reason: 'Religion updated successfully'
        };
    }

    function deleteReligion(religionId) {
        var canonical = _state()._getReligionCanonical(religionId);
        if (!canonical) {
            return _deny('Religion not found');
        }

        var verdict = _rules().canDelete(religionId);
        if (!verdict.allowed) {
            return _denyFromRule(verdict);
        }

        var snapshot = _clone(canonical);

        try {
            _state()._removeReligion(religionId);
        } catch (e) {
            return _deny(e.message);
        }

        _commit('religionDeleted', snapshot);

        return {
            success: true,
            data: snapshot,
            reason: 'Religion deleted successfully'
        };
    }

    function deprecateReligion(religionId, year) {
        var canonical = _state()._getReligionCanonical(religionId);
        if (!canonical) {
            return _deny('Religion not found');
        }

        var verdict = _rules().canDeprecate(religionId);
        if (!verdict.allowed) {
            return _denyFromRule(verdict);
        }

        var deprecationYear = _resolveYear(year, _getCurrentYear());

        var candidate = _clone(canonical);
        candidate.isDeprecated = true;
        candidate.deprecatedYear = deprecationYear;
        candidate.updatedAt = Date.now();

        try {
            _state()._updateReligion(religionId, candidate);
        } catch (e) {
            return _deny(e.message);
        }

        _commit('religionDeprecated', candidate);

        return {
            success: true,
            data: _clone(candidate),
            reason: 'Religion deprecated successfully'
        };
    }

    function reactivateReligion(religionId) {
        var canonical = _state()._getReligionCanonical(religionId);
        if (!canonical) {
            return _deny('Religion not found');
        }

        var verdict = _rules().canReactivate(religionId);
        if (!verdict.allowed) {
            return _denyFromRule(verdict);
        }

        var candidate = _clone(canonical);
        candidate.isDeprecated = false;
        candidate.deprecatedYear = null;
        candidate.updatedAt = Date.now();

        try {
            _state()._updateReligion(religionId, candidate);
        } catch (e) {
            return _deny(e.message);
        }

        _commit('religionReactivated', candidate);

        return {
            success: true,
            data: _clone(candidate),
            reason: 'Religion reactivated successfully'
        };
    }

    // =========================================================================
    // 8. LEADERSHIP
    // =========================================================================

    function setReligionLeader(religionId, characterId, options) {
        var canonical = _state()._getReligionCanonical(religionId);
        if (!canonical) {
            return _deny('Religion not found');
        }

        var optionsObj = options || {};
        var startYear = _resolveYear(optionsObj.startYear, _getCurrentYear());

        var verdict = _rules().canSetLeader(religionId, characterId, { startYear: startYear });
        if (!verdict.allowed) {
            return _denyFromRule(verdict);
        }

        var character = _getCharacterById(characterId);
        if (!character) {
            return _deny('Character not found');
        }

        var title = optionsObj.title || 'Religious Leader';

        var candidate = _clone(canonical);

        var leaderHistory = Array.isArray(candidate.leaderHistory)
            ? candidate.leaderHistory.slice()
            : [];

        if (candidate.leader && candidate.leader.characterId) {
            leaderHistory.push({
                characterId: candidate.leader.characterId,
                characterName: candidate.leader.characterName,
                title: candidate.leader.title,
                startYear: candidate.leader.startYear,
                endYear: startYear,
                isActive: false,
                notes: 'Term ended by new leader appointment',
                timestamp: Date.now()
            });
        }

        var newLeader = {
            characterId: characterId,
            characterName: character.name + (character.surname ? ' ' + character.surname : ''),
            title: title,
            startYear: startYear,
            endYear: null,
            isActive: true,
            notes: optionsObj.notes || '',
            timestamp: Date.now()
        };

        candidate.leader = newLeader;
        candidate.leaderHistory = leaderHistory;
        candidate.updatedAt = Date.now();

        try {
            _state()._updateReligion(religionId, candidate);
        } catch (e) {
            return _deny(e.message);
        }

        _commit('religionLeaderSet', {
            religionId: religionId,
            leader: newLeader
        });

        return {
            success: true,
            data: {
                religion: _clone(candidate),
                leader: _clone(newLeader)
            },
            reason: 'Religious leader appointed successfully'
        };
    }

    function handleCharacterDeath(characterId, year) {
        var failures = [];
        var correctedHistory = [];
        var deathYear = year === undefined || year === null
            ? _getCurrentYear() : Number(year);
        if (!Number.isInteger(deathYear) ||
            (typeof window.isValidYear === 'function'
                ? window.isValidYear(deathYear) !== true
                : deathYear < 1)) {
            return _deny('A valid death year is required.');
        }

        (window.masterData.data.religions || []).forEach(function (religion) {
            if (!religion || !religion.id) return;
            var canonical = _state()._getReligionCanonical(religion.id);
            if (!canonical) return;

            // Correct only a historical leader term that was explicitly
            // ended because this character died. A voluntary removal or an
            // older ambiguous legacy note is not enough evidence.
            var history = Array.isArray(canonical.leaderHistory)
                ? canonical.leaderHistory.map(function (entry) {
                    return entry ? Object.assign({}, entry) : entry;
                }) : [];
            var historyChanged = false;
            var religionCorrections = [];
            for (var i = 0; i < history.length; i++) {
                var ended = history[i];
                if (!ended || ended.characterId !== characterId ||
                    ended.notes !== 'Leader died' ||
                    ended.startYear === undefined || ended.startYear === null ||
                    ended.endYear === undefined || ended.endYear === null) continue;
                var startYear = Number(ended.startYear);
                var existingEndYear = Number(ended.endYear);
                if (!Number.isInteger(startYear) || !Number.isInteger(existingEndYear) ||
                    startYear > deathYear || existingEndYear <= deathYear) continue;

                ended.endYear = deathYear;
                historyChanged = true;
                religionCorrections.push({
                    religionId: canonical.id,
                    previousEndYear: existingEndYear,
                    endYear: deathYear
                });
            }

            if (historyChanged) {
                var candidate = _clone(canonical);
                candidate.leaderHistory = history;
                candidate.updatedAt = Date.now();
                try {
                    _state()._updateReligion(canonical.id, candidate);
                    _commit('religionLeaderDeathBackdated', candidate);
                    correctedHistory = correctedHistory.concat(religionCorrections);
                } catch (historyError) {
                    failures.push(historyError && historyError.message
                        ? historyError.message : String(historyError));
                }
            }

            if (!canonical.leader || canonical.leader.characterId !== characterId) return;
            if (canonical.leader.startYear !== undefined &&
                canonical.leader.startYear !== null) {
                var activeStartYear = Number(canonical.leader.startYear);
                if (!Number.isInteger(activeStartYear) || activeStartYear > deathYear) return;
            } else if (deathYear !== _getCurrentYear()) {
                // An undated legacy leader term cannot safely be assumed to
                // have existed during an earlier historical death.
                return;
            }
            var result = endReligionLeaderTerm(canonical.id, characterId, deathYear, 'Leader died');
            if (!result.success) failures.push(result.reason);
        });

        return {
            success: failures.length === 0,
            reason: failures.join('; '),
            correctedHistory: correctedHistory
        };
    }

    function endReligionLeaderTerm(religionId, characterId, endYear, reason) {
        var canonical = _state()._getReligionCanonical(religionId);
        if (!canonical) {
            return _deny('Religion not found');
        }

        var endYearValue = _resolveYear(endYear, _getCurrentYear());

        var verdict = _rules().canEndLeaderTerm(religionId, characterId, endYearValue);
        if (!verdict.allowed) {
            return _denyFromRule(verdict);
        }

        var reasonText = reason || 'Term ended';

        var candidate = _clone(canonical);

        var leaderHistory = Array.isArray(candidate.leaderHistory)
            ? candidate.leaderHistory.slice()
            : [];

        leaderHistory.push({
            characterId: candidate.leader.characterId,
            characterName: candidate.leader.characterName,
            title: candidate.leader.title,
            startYear: candidate.leader.startYear,
            endYear: endYearValue,
            isActive: false,
            notes: reasonText,
            timestamp: Date.now()
        });

        candidate.leader = null;
        candidate.leaderHistory = leaderHistory;
        candidate.updatedAt = Date.now();

        try {
            _state()._updateReligion(religionId, candidate);
        } catch (e) {
            return _deny(e.message);
        }

        _commit('religionLeaderEnded', candidate);

        return {
            success: true,
            data: _clone(candidate),
            reason: 'Religious leader term ended successfully'
        };
    }

    // =========================================================================
    // 9. GODS
    // =========================================================================

    function addGod(religionId, godData) {
        var canonical = _state()._getReligionCanonical(religionId);
        if (!canonical) {
            return _deny('Religion not found');
        }

        if (!godData || !godData.name || godData.name.trim() === '') {
            return _deny('God name is required');
        }

        var god = {
            id: _generateId('god'),
            name: godData.name.trim(),
            displayName: godData.displayName || godData.name.trim(),
            domain: godData.domain || 'war',
            symbol: godData.symbol !== undefined ? godData.symbol : '',
            description: godData.description || '',
            gender: godData.gender || 'neuter',
            alignment: godData.alignment || 'neutral',
            parentGodId: godData.parentGodId || null,
            createdAt: Date.now()
        };

        var candidate = _clone(canonical);
        var gods = Array.isArray(candidate.gods) ? candidate.gods.slice() : [];
        gods.push(god);
        candidate.gods = gods;
        candidate.updatedAt = Date.now();

        try {
            _state()._updateReligion(religionId, candidate);
        } catch (e) {
            return _deny(e.message);
        }

        _commit('religionGodAdded', { religionId: religionId, god: god });

        return {
            success: true,
            data: _clone(god),
            reason: 'God added successfully'
        };
    }

    function updateGod(godId, updates) {
        var canonical = _state()._getGodCanonical(godId);
        if (!canonical) {
            return _deny('God not found');
        }

        var owner = _findOwnerReligionByGodId(godId);
        if (!owner) {
            return _deny('God not found in any religion');
        }

        var candidate = _clone(owner);
        var godIndex = -1;
        for (var i = 0; i < candidate.gods.length; i++) {
            if (candidate.gods[i].id === godId) {
                godIndex = i;
                break;
            }
        }
        if (godIndex === -1) {
            return _deny('God not found in religion');
        }

        var original = candidate.gods[godIndex];
        var updated = {
            id: original.id,
            name: updates.name !== undefined ? updates.name.trim() : original.name,
            displayName: updates.displayName !== undefined ? updates.displayName : original.displayName,
            domain: updates.domain !== undefined ? updates.domain : original.domain,
            symbol: updates.symbol !== undefined ? updates.symbol : original.symbol,
            description: updates.description !== undefined ? updates.description : original.description,
            gender: updates.gender !== undefined ? updates.gender : original.gender,
            alignment: updates.alignment !== undefined ? updates.alignment : original.alignment,
            parentGodId: updates.parentGodId !== undefined ? updates.parentGodId : original.parentGodId,
            createdAt: original.createdAt
        };

        candidate.gods[godIndex] = updated;
        candidate.updatedAt = Date.now();

        try {
            _state()._updateReligion(owner.id, candidate);
        } catch (e) {
            return _deny(e.message);
        }

        _commit('religionGodUpdated', { religionId: owner.id, god: updated });

        return {
            success: true,
            data: _clone(updated),
            reason: 'God updated successfully'
        };
    }

    function removeGod(religionId, godId) {
        var canonical = _state()._getReligionCanonical(religionId);
        if (!canonical) {
            return _deny('Religion not found');
        }

        if (!Array.isArray(canonical.gods) || canonical.gods.length === 0) {
            return _deny('Religion has no gods');
        }

        var godIndex = -1;
        for (var i = 0; i < canonical.gods.length; i++) {
            if (canonical.gods[i].id === godId) {
                godIndex = i;
                break;
            }
        }
        if (godIndex === -1) {
            return _deny('God not found in religion');
        }

        var candidate = _clone(canonical);
        candidate.gods.splice(godIndex, 1);
        candidate.updatedAt = Date.now();

        try {
            _state()._updateReligion(religionId, candidate);
        } catch (e) {
            return _deny(e.message);
        }

        _commit('religionGodRemoved', { religionId: religionId, godId: godId });

        return {
            success: true,
            reason: 'God removed successfully'
        };
    }

    function _findOwnerReligionByGodId(godId) {
        if (!godId) return null;
        var religions = _getCanonicalReligionsArray();
        for (var i = 0; i < religions.length; i++) {
            var r = religions[i];
            if (Array.isArray(r.gods)) {
                for (var j = 0; j < r.gods.length; j++) {
                    if (r.gods[j].id === godId) return r;
                }
            }
        }
        return null;
    }

    // =========================================================================
    // 10. LAWS
    // =========================================================================
    //
    // Law enum sources are resolved via _readLawEnums(). When the
    // canonical source is missing, the enum is null and validation
    // fails loudly. When present, defaults come from the canonical
    // enum (not from a hardcoded literal), so a reorder or rename in
    // the canonical source is respected.

    function addLaw(religionId, lawData) {
        var canonical = _state()._getReligionCanonical(religionId);
        if (!canonical) {
            return _deny('Religion not found');
        }

        var enums = _readLawEnums();
        var lawValidationContext = {
            enums: enums
        };

        var validation = _validation().validateLawInput(lawData, {
            requireName: true,
            enums: enums
        });
        if (!validation.valid) {
            return _denyFromValidation(validation.errors);
        }

        var law = {
            id: _generateId('law'),
            name: lawData.name.trim(),
            type: lawData.type || _pickDefault(enums.types, 'LAW', 'law'),
            lawCategory: lawData.lawCategory || _pickDefault(enums.categories, 'RELIGIOUS', 'religious'),
            domain: lawData.domain || _pickDefault(enums.domains, 'BEHAVIOR', 'behavior'),
            description: lawData.description || '',
            severity: lawData.severity || _pickDefault(enums.severities, 'MINOR', 'minor'),
            crimeMapping: {
                crimeType: lawData.crimeType || null,
                crimeSeverity: lawData.crimeSeverity || null,
                isEnforced: lawData.isEnforced === true,
                punishment: lawData.punishment || null,
                notes: lawData.crimeNotes || ''
            },
            createdAt: Date.now(),
            updatedAt: Date.now(),
            notes: lawData.notes || ''
        };

        var candidate = _clone(canonical);
        var laws = Array.isArray(candidate.laws) ? candidate.laws.slice() : [];
        laws.push(law);
        candidate.laws = laws;
        candidate.updatedAt = Date.now();

        try {
            _state()._updateReligion(religionId, candidate);
        } catch (e) {
            return _deny(e.message);
        }

        _commit('religionLawAdded', { religionId: religionId, law: law });

        return {
            success: true,
            data: _clone(law),
            reason: 'Law added successfully'
        };
    }

    function updateLaw(lawId, updates) {
        var canonical = _state()._getLawCanonical(lawId);
        if (!canonical) {
            return _deny('Law not found');
        }

        var owner = _findOwnerReligionByLawId(lawId);
        if (!owner) {
            return _deny('Law not found in any religion');
        }

        var enums = _readLawEnums();

        var validation = _validation().validateLawInput(updates, {
            requireName: false,
            enums: enums
        });
        if (!validation.valid) {
            return _denyFromValidation(validation.errors);
        }

        var candidate = _clone(owner);
        var lawIndex = -1;
        for (var i = 0; i < candidate.laws.length; i++) {
            if (candidate.laws[i].id === lawId) {
                lawIndex = i;
                break;
            }
        }
        if (lawIndex === -1) {
            return _deny('Law not found in religion');
        }

        var original = candidate.laws[lawIndex];
        var updated = {
            id: original.id,
            name: updates.name !== undefined ? updates.name.trim() : original.name,
            type: updates.type !== undefined ? updates.type : original.type,
            lawCategory: updates.lawCategory !== undefined ? updates.lawCategory : original.lawCategory,
            domain: updates.domain !== undefined ? updates.domain : original.domain,
            description: updates.description !== undefined ? updates.description : original.description,
            severity: updates.severity !== undefined ? updates.severity : original.severity,
            crimeMapping: _mergeCrimeMapping(original.crimeMapping, updates.crimeMapping),
            createdAt: original.createdAt,
            updatedAt: Date.now(),
            notes: updates.notes !== undefined ? updates.notes : original.notes
        };

        candidate.laws[lawIndex] = updated;
        candidate.updatedAt = Date.now();

        try {
            _state()._updateReligion(owner.id, candidate);
        } catch (e) {
            return _deny(e.message);
        }

        _commit('religionLawUpdated', { religionId: owner.id, law: updated });

        return {
            success: true,
            data: _clone(updated),
            reason: 'Law updated successfully'
        };
    }

    function removeLaw(religionId, lawId) {
        var canonical = _state()._getReligionCanonical(religionId);
        if (!canonical) {
            return _deny('Religion not found');
        }

        if (!Array.isArray(canonical.laws) || canonical.laws.length === 0) {
            return _deny('No laws found in this religion');
        }

        var lawIndex = -1;
        for (var i = 0; i < canonical.laws.length; i++) {
            if (canonical.laws[i].id === lawId) {
                lawIndex = i;
                break;
            }
        }
        if (lawIndex === -1) {
            return _deny('Law not found in this religion');
        }

        var candidate = _clone(canonical);
        candidate.laws.splice(lawIndex, 1);
        candidate.updatedAt = Date.now();

        try {
            _state()._updateReligion(religionId, candidate);
        } catch (e) {
            return _deny(e.message);
        }

        _commit('religionLawRemoved', { religionId: religionId, lawId: lawId });

        return {
            success: true,
            reason: 'Law removed successfully'
        };
    }

    function _mergeCrimeMapping(original, updates) {
        var base = original || {
            crimeType: null,
            crimeSeverity: null,
            isEnforced: false,
            punishment: null,
            notes: ''
        };

        if (!updates) {
            return {
                crimeType: base.crimeType,
                crimeSeverity: base.crimeSeverity,
                isEnforced: base.isEnforced,
                punishment: base.punishment,
                notes: base.notes
            };
        }

        return {
            crimeType: updates.crimeType !== undefined ? updates.crimeType : base.crimeType,
            crimeSeverity: updates.crimeSeverity !== undefined ? updates.crimeSeverity : base.crimeSeverity,
            isEnforced: updates.isEnforced !== undefined ? updates.isEnforced : base.isEnforced,
            punishment: updates.punishment !== undefined ? updates.punishment : base.punishment,
            notes: updates.notes !== undefined ? updates.notes : base.notes
        };
    }

    function _findOwnerReligionByLawId(lawId) {
        if (!lawId) return null;
        var religions = _getCanonicalReligionsArray();
        for (var i = 0; i < religions.length; i++) {
            var r = religions[i];
            if (Array.isArray(r.laws)) {
                for (var j = 0; j < r.laws.length; j++) {
                    if (r.laws[j].id === lawId) return r;
                }
            }
        }
        return null;
    }

    // =========================================================================
    // 11. LOCATIONS
    // =========================================================================

    /**
     * Remove deleted location associations while preserving religion history.
     * Called by LocationCommands before the location records are removed.
     */
    function reconcileDeletedLocations(locationIds, options) {
        options = options || {};
        if (!Array.isArray(locationIds) || locationIds.length === 0) {
            return { success: true, data: { updatedReligionIds: [], removedAssociations: 0, worshipPlacesUnassigned: 0 } };
        }

        try {
            var result = _state()._reconcileDeletedLocations(locationIds, options);
            if (options.dryRun === true) {
                return { success: true, data: result, dryRun: true };
            }
            if (options.deferCommit !== true &&
                (result.updatedReligionIds.length > 0 || result.worshipPlacesUnassigned > 0)) {
                _commit('religionLocationsReconciled', {
                    locationIds: locationIds.slice(),
                    religionIds: result.updatedReligionIds,
                    removedAssociations: result.removedAssociations,
                    worshipPlacesUnassigned: result.worshipPlacesUnassigned
                });
            }
            return { success: true, data: result };
        } catch (e) {
            return _deny(
                'Religion location reconciliation failed: ' +
                (e && e.message ? e.message : String(e)) +
                (e && e.rollbackError
                    ? '; rollback also failed: ' + e.rollbackError.message
                    : '')
            );
        }
    }

    function addReligionLocation(religionId, locationId) {
        var canonical = _state()._getReligionCanonical(religionId);
        if (!canonical) return _deny('Religion not found');
        if (!_getPlaceById(locationId)) return _deny('Location not found');
        var locationQueries = window.LocationQueries;
        if (!locationQueries || typeof locationQueries.getAllSubLocationIds !== 'function') {
            return _deny('Location hierarchy is unavailable; cannot safely propagate this association');
        }
        var subtreeIds;
        try { subtreeIds = locationQueries.getAllSubLocationIds(locationId); }
        catch (error) { return _deny('Could not read child locations: ' + (error.message || String(error))); }
        if (!Array.isArray(subtreeIds) || subtreeIds.indexOf(locationId) === -1) {
            return _deny('Location hierarchy returned an invalid descendant list');
        }
        var candidate = _clone(canonical);
        var locations = Array.isArray(candidate.locations) ? candidate.locations.slice() : [];
        var seen = Object.create(null);
        for (var i = 0; i < locations.length; i++) seen[locations[i]] = true;
        var addedIds = [];
        for (var j = 0; j < subtreeIds.length; j++) {
            var descendantId = subtreeIds[j];
            if (typeof descendantId !== 'string' || !descendantId || seen[descendantId]) continue;
            if (!_getPlaceById(descendantId)) return _deny('A child location no longer exists: ' + descendantId);
            seen[descendantId] = true;
            locations.push(descendantId);
            addedIds.push(descendantId);
        }
        if (addedIds.length === 0) return _deny('This location and all its descendants are already associated with this religion');
        var rootWasAdded = addedIds.indexOf(locationId) !== -1;
        var descendantAddedCount = addedIds.length - (rootWasAdded ? 1 : 0);
        candidate.locations = locations;
        candidate.updatedAt = Date.now();
        try { _state()._updateReligion(religionId, candidate); }
        catch (e) { return _deny(e.message); }
        _commit('religionLocationAdded', {
            religionId: religionId, locationId: locationId,
            propagatedLocationIds: addedIds.slice(), propagatedCount: addedIds.length
        });
        return {
            success: true, data: _clone(candidate),
            reason: (rootWasAdded ? 'Location' : 'Missing descendant locations') + ' and ' + descendantAddedCount + ' descendant location(s) associated successfully',
            addedLocationIds: addedIds
        };
    }

    function removeReligionLocation(religionId, locationId) {
        var canonical = _state()._getReligionCanonical(religionId);
        if (!canonical) return _deny('Religion not found');
        if (!_getPlaceById(locationId)) return _deny('Location not found');
        var locationQueries = window.LocationQueries;
        if (!locationQueries || typeof locationQueries.getAllSubLocationIds !== 'function') {
            return _deny('Location hierarchy is unavailable; cannot safely remove propagated associations');
        }
        var subtreeIds;
        try { subtreeIds = locationQueries.getAllSubLocationIds(locationId); }
        catch (error) { return _deny('Could not read child locations: ' + (error.message || String(error))); }
        if (!Array.isArray(subtreeIds) || subtreeIds.indexOf(locationId) === -1) {
            return _deny('Location hierarchy returned an invalid descendant list');
        }
        var removeSet = Object.create(null);
        for (var i = 0; i < subtreeIds.length; i++) removeSet[subtreeIds[i]] = true;
        var candidate = _clone(canonical);
        var current = Array.isArray(candidate.locations) ? candidate.locations : [];
        var next = [];
        var removedIds = [];
        for (var j = 0; j < current.length; j++) {
            if (removeSet[current[j]]) removedIds.push(current[j]);
            else next.push(current[j]);
        }
        if (removedIds.length === 0) return _deny('Location is not associated with this religion');
        var rootWasRemoved = removedIds.indexOf(locationId) !== -1;
        var descendantRemovedCount = removedIds.length - (rootWasRemoved ? 1 : 0);
        candidate.locations = next;
        candidate.updatedAt = Date.now();
        try { _state()._updateReligion(religionId, candidate); }
        catch (e) { return _deny(e.message); }
        _commit('religionLocationRemoved', {
            religionId: religionId, locationId: locationId,
            removedLocationIds: removedIds.slice(), removedCount: removedIds.length
        });
        return {
            success: true, data: _clone(candidate),
            reason: (rootWasRemoved ? 'Location' : 'Descendant associations') + ' and ' + descendantRemovedCount + ' descendant association(s) removed successfully',
            removedLocationIds: removedIds
        };
    }

    // =========================================================================
    // 12. CHARACTER ASSIGNMENT (cross-domain)
    // =========================================================================
    //
    // All three functions route through CharacterCommands.setReligion,
    // which is the ONLY sanctioned writer for character.religionId /
    // religionHistory. The write goes through CharacterState.updateCharacter,
    // firing markDataDirty + invalidateAccessorCaches + characterChanged.
    // This module's _commit fires afterward to publish the cross-domain
    // CustomEvent.

    function assignReligionToCharacter(characterId, religionId, options) {
        var existing = _getCharacterById(characterId);
        if (!existing) {
            return _deny('Character not found');
        }

        // Assignment is idempotent for a character who already follows
        // the requested religion. Character creation can persist religionId
        // as part of the initial record before the bulk-create edge pass runs;
        // treating that as a conversion attempts to convert a character to
        // their current religion and incorrectly rejects the whole batch.
        if (existing.religionId === religionId) {
            return {
                success: true,
                data: {
                    character: existing,
                    unchanged: true
                },
                reason: 'Character already follows this religion'
            };
        }

        if (existing.religionId) {
            return convertCharacter(characterId, religionId, options);
        }

        var verdict = _rules().canAssignReligion(characterId, religionId, options);
        if (!verdict.allowed) {
            return _denyFromRule(verdict);
        }

        var religion = _queries().getReligion(religionId);
        if (!religion) {
            return _deny('Religion not found');
        }

        var optionsObj = options || {};
        var year = _resolveYear(optionsObj.year, _getCurrentYear());

        var writeResult = _characterCommands().setReligion(characterId, religionId, {
            year: year,
            reason: optionsObj.reason || (optionsObj.inherited ? 'inheritance' : 'personal'),
            notes: optionsObj.notes || '',
            inherited: optionsObj.inherited === true,
            inheritedFrom: optionsObj.inheritedFrom || null,
            fromReligionName: 'None',
            toReligionName: religion.name
        });

        if (!writeResult || writeResult.success !== true) {
            return _deny(writeResult && writeResult.reason
                ? writeResult.reason
                : 'CharacterState refused the religion assignment.');
        }

        _state().invalidateFollowerIndex();

        _commit('characterReligionAssigned', {
            characterId: characterId,
            religionId: religionId
        });

        return {
            success: true,
            data: {
                character: _getCharacterById(characterId),
                conversion: writeResult.conversion
            },
            reason: 'Religion assigned to character successfully'
        };
    }

    function removeReligionFromCharacter(characterId) {
        var verdict = _rules().canRemoveReligion(characterId);
        if (!verdict.allowed) {
            return _denyFromRule(verdict);
        }

        var character = _getCharacterById(characterId);
        if (!character) {
            return _deny('Character not found');
        }

        var oldReligion = character.religionId
            ? _queries().getReligion(character.religionId)
            : null;
        var oldReligionName = oldReligion ? oldReligion.name : 'Unknown';

        var writeResult = _characterCommands().setReligion(characterId, null, {
            year: _getCurrentYear(),
            reason: 'removal',
            notes: 'Religion removed from character',
            fromReligionName: oldReligionName,
            toReligionName: 'None'
        });

        if (!writeResult || writeResult.success !== true) {
            return _deny(writeResult && writeResult.reason
                ? writeResult.reason
                : 'CharacterState refused the religion removal.');
        }

        _state().invalidateFollowerIndex();

        _commit('characterReligionRemoved', { characterId: characterId });

        return {
            success: true,
            data: _getCharacterById(characterId),
            reason: 'Religion removed from character successfully'
        };
    }

    function convertCharacter(characterId, newReligionId, options) {
        var verdict = _rules().canConvert(characterId, newReligionId, options);
        if (!verdict.allowed) {
            return _denyFromRule(verdict);
        }

        var character = _getCharacterById(characterId);
        if (!character) {
            return _deny('Character not found');
        }

        var newReligion = _queries().getReligion(newReligionId);
        if (!newReligion) {
            return _deny('Target religion not found');
        }

        var optionsObj = options || {};
        var year = _resolveYear(optionsObj.year, _getCurrentYear());
        var reason = optionsObj.reason || 'personal';

        var oldReligion = character.religionId
            ? _queries().getReligion(character.religionId)
            : null;
        var oldReligionName = oldReligion ? oldReligion.name : 'None';
        var oldReligionId = character.religionId || null;

        var writeResult = _characterCommands().setReligion(characterId, newReligionId, {
            year: year,
            reason: reason,
            notes: optionsObj.notes || '',
            inherited: false,
            inheritedFrom: null,
            fromReligionName: oldReligionName,
            toReligionName: newReligion.name
        });

        if (!writeResult || writeResult.success !== true) {
            return _deny(writeResult && writeResult.reason
                ? writeResult.reason
                : 'CharacterState refused the religion conversion.');
        }

        _state().invalidateFollowerIndex();

        _commit('characterReligionConverted', {
            characterId: characterId,
            fromReligionId: oldReligionId,
            toReligionId: newReligionId
        });

        return {
            success: true,
            data: {
                character: _getCharacterById(characterId),
                conversion: writeResult.conversion,
                fromReligion: oldReligionName,
                toReligion: newReligion.name
            },
            reason: 'Character converted successfully'
        };
    }

    // =========================================================================
    // 13. PLACES OF WORSHIP
    // =========================================================================
    // Full records are stored in masterData.data.placesOfWorship.
    // ReligionState owns the collection and keeps religion ID links in sync.

    /**
     * Ownership contract is intentionally narrow until owner domains
     * expose stable lookup and deletion lifecycle APIs. A state-owned
     * worship place has no entity owner ID. Do not accept opaque IDs that
     * cannot be validated or reconciled when their owner is deleted.
     */
    function _validateWorshipPlaceOwner(ownerType, ownerId) {
        if (typeof ownerType !== 'string' || ownerType.trim() === '') {
            return 'Owner type is required';
        }
        if (ownerType !== 'state') {
            return 'Unsupported worship-place owner type: ' + ownerType + '. Only state ownership is currently supported.';
        }
        if (ownerId !== undefined && ownerId !== null && ownerId !== '') {
            return 'State-owned worship places must not reference an owner ID';
        }
        return null;
    }

    function createPlaceOfWorship(data) {
        if (!data || typeof data !== 'object' ||
            typeof data.name !== 'string' || data.name.trim() === '') {
            return _deny('Place name is required');
        }

        var religion = _state()._getReligionCanonical(data.religionId);
        if (!religion) return _deny('Religion not found');

        if (data.locationId !== undefined && data.locationId !== null &&
            (typeof data.locationId !== 'string' || !_getPlaceById(data.locationId))) {
            return _deny('Place of worship location not found');
        }
        if (data.headClergyId !== undefined && data.headClergyId !== null &&
            (typeof data.headClergyId !== 'string' || !_getCharacterById(data.headClergyId))) {
            return _deny('Head clergy character not found');
        }
        if (data.type !== undefined && typeof data.type !== 'string') {
            return _deny('Place type must be a string');
        }
        if (data.locationName !== undefined && typeof data.locationName !== 'string') {
            return _deny('Location name must be a string');
        }
        if (data.ownerName !== undefined && typeof data.ownerName !== 'string') {
            return _deny('Owner name must be a string');
        }
        if (data.notes !== undefined && typeof data.notes !== 'string') {
            return _deny('Notes must be a string');
        }
        if (data.producesIncome !== undefined && typeof data.producesIncome !== 'boolean') {
            return _deny('producesIncome must be a boolean');
        }
        if (data.isActive !== undefined && typeof data.isActive !== 'boolean') {
            return _deny('isActive must be a boolean');
        }
        if (data.foundedYear !== undefined &&
            (typeof data.foundedYear !== 'number' ||
             !Number.isFinite(data.foundedYear) ||
             !Number.isInteger(data.foundedYear))) {
            return _deny('Founded year must be a finite integer');
        }
        if (data.features !== undefined && !Array.isArray(data.features)) {
            return _deny('Features must be an array');
        }
        if (data.history !== undefined && !Array.isArray(data.history)) {
            return _deny('History must be an array');
        }
        var ownerError = _validateWorshipPlaceOwner(
            data.ownerType !== undefined ? data.ownerType : 'state',
            data.ownerId
        );
        if (ownerError) return _deny(ownerError);
        if (data.clergy !== undefined && !Array.isArray(data.clergy)) {
            return _deny('Clergy must be an array');
        }

        var clergy = Array.isArray(data.clergy) ? _clone(data.clergy) : [];
        for (var clergyIndex = 0; clergyIndex < clergy.length; clergyIndex++) {
            var clergyEntry = clergy[clergyIndex];
            var clergyId = typeof clergyEntry === 'string'
                ? clergyEntry
                : (clergyEntry && (clergyEntry.characterId || clergyEntry.id));
            if (clergyId && !_getCharacterById(clergyId)) {
                return _deny('Clergy character not found: ' + clergyId);
            }
        }

        var baseTithe = data.baseTithe !== undefined ? Number(data.baseTithe) : 1;
        var wealth = data.wealth !== undefined ? Number(data.wealth) : 0;
        if (!Number.isFinite(baseTithe) || baseTithe < 0) {
            return _deny('Base tithe must be a finite non-negative number');
        }
        if (!Number.isFinite(wealth) || wealth < 0) {
            return _deny('Wealth must be a finite non-negative number');
        }

        var now = Date.now();
        var location = data.locationId ? _getPlaceById(data.locationId) : null;
        var place = {
            id: _generateId('temple'),
            name: data.name.trim(),
            religionId: religion.id,
            religionName: religion.name,
            locationId: data.locationId || null,
            locationName: data.locationName ||
                (location ? (location.displayName || location.name || '') : ''),
            ownerType: data.ownerType || 'state',
            ownerId: data.ownerId || null,
            ownerName: data.ownerName || '',
            type: data.type || 'temple',
            isActive: data.isActive !== false,
            foundedYear: _resolveYear(data.foundedYear, _getCurrentYear()),
            headClergyId: data.headClergyId || null,
            clergy: clergy,
            producesIncome: data.producesIncome !== false,
            baseTithe: baseTithe,
            currentFollowers: 0,
            annualIncome: 0,
            wealth: wealth,
            collectedThisYear: 0,
            features: Array.isArray(data.features) ? _clone(data.features) : [],
            history: Array.isArray(data.history) ? _clone(data.history) : [],
            notes: typeof data.notes === 'string' ? data.notes : '',
            legacyUnresolved: false,
            createdAt: now,
            updatedAt: now
        };

        try {
            _state()._addPlaceOfWorship(religion.id, place);
        } catch (e) {
            return _deny(e && e.message ? e.message : String(e));
        }

        _commit('religionPlaceOfWorshipCreated', {
            religionId: religion.id,
            placeId: place.id,
            place: _clone(place)
        });

        return {
            success: true,
            data: _clone(place),
            reason: 'Place of worship created successfully'
        };
    }

    function updatePlaceOfWorship(placeId, updates) {
        if (!updates || typeof updates !== 'object' || Array.isArray(updates)) {
            return _deny('Place updates are required');
        }

        var current = _state()._getPlaceOfWorshipCanonical(placeId);
        if (!current) return _deny('Place of worship not found');

        var candidate = _clone(current);
        var stringFields = [
            'name', 'type', 'locationName', 'ownerType', 'ownerName', 'notes'
        ];
        for (var i = 0; i < stringFields.length; i++) {
            var field = stringFields[i];
            if (updates[field] === undefined) continue;
            if (typeof updates[field] !== 'string' ||
                (field === 'name' && updates[field].trim() === '')) {
                return _deny(field + ' must be a valid string');
            }
            candidate[field] = field === 'name' ? updates[field].trim() : updates[field];
        }

        if (updates.locationId !== undefined) {
            if (updates.locationId !== null &&
                (typeof updates.locationId !== 'string' || !_getPlaceById(updates.locationId))) {
                return _deny('Place of worship location not found');
            }
            candidate.locationId = updates.locationId || null;
            if (updates.locationName === undefined) {
                var location = candidate.locationId ? _getPlaceById(candidate.locationId) : null;
                candidate.locationName = location
                    ? (location.displayName || location.name || '')
                    : '';
            }
        }

        if (updates.ownerId !== undefined) {
            candidate.ownerId = updates.ownerId;
        }

        // Validate the final pair, not each field in isolation. This also
        // prevents changing ownerType while silently retaining a stale ID.
        var ownerError = _validateWorshipPlaceOwner(
            candidate.ownerType,
            candidate.ownerId
        );
        if (ownerError && candidate.legacyUnresolved !== true) {
            return _deny(ownerError);
        }

        if (updates.headClergyId !== undefined) {
            if (updates.headClergyId !== null &&
                (typeof updates.headClergyId !== 'string' || !_getCharacterById(updates.headClergyId))) {
                return _deny('Head clergy character not found');
            }
            candidate.headClergyId = updates.headClergyId || null;
        }

        if (updates.clergy !== undefined) {
            if (!Array.isArray(updates.clergy)) return _deny('Clergy must be an array');
            var clergy = _clone(updates.clergy);
            for (var c = 0; c < clergy.length; c++) {
                var entry = clergy[c];
                var characterId = typeof entry === 'string'
                    ? entry
                    : (entry && (entry.characterId || entry.id));
                if (characterId && !_getCharacterById(characterId)) {
                    return _deny('Clergy character not found: ' + characterId);
                }
            }
            candidate.clergy = clergy;
        }

        var numericFields = ['baseTithe', 'wealth', 'currentFollowers', 'annualIncome', 'collectedThisYear'];
        for (var n = 0; n < numericFields.length; n++) {
            var numericField = numericFields[n];
            if (updates[numericField] === undefined) continue;
            var numericValue = Number(updates[numericField]);
            if (!Number.isFinite(numericValue) || numericValue < 0) {
                return _deny(numericField + ' must be a finite non-negative number');
            }
            candidate[numericField] = numericValue;
        }

        if (updates.foundedYear !== undefined) {
            if (typeof updates.foundedYear !== 'number' ||
                !Number.isFinite(updates.foundedYear) ||
                !Number.isInteger(updates.foundedYear)) {
                return _deny('Founded year must be a finite integer');
            }
            candidate.foundedYear = updates.foundedYear;
        }

        if (updates.isActive !== undefined) {
            if (typeof updates.isActive !== 'boolean') return _deny('isActive must be a boolean');
            candidate.isActive = updates.isActive;
        }
        if (updates.producesIncome !== undefined) {
            if (typeof updates.producesIncome !== 'boolean') return _deny('producesIncome must be a boolean');
            candidate.producesIncome = updates.producesIncome;
        }
        if (updates.features !== undefined) {
            if (!Array.isArray(updates.features)) return _deny('Features must be an array');
            candidate.features = _clone(updates.features);
        }

        if (current.legacyUnresolved === true) {
            // An ID-only legacy record is only considered reconstructed
            // when the user explicitly supplies its name, type and
            // location field (including an intentional null location).
            candidate.legacyUnresolved = !(
                updates.name !== undefined &&
                updates.type !== undefined &&
                updates.locationId !== undefined
            );
        } else {
            candidate.legacyUnresolved = false;
        }
        candidate.updatedAt = Date.now();

        try {
            _state()._updatePlaceOfWorship(placeId, candidate);
        } catch (e) {
            return _deny(e && e.message ? e.message : String(e));
        }

        _commit('religionPlaceOfWorshipUpdated', {
            religionId: candidate.religionId,
            placeId: placeId,
            place: _clone(candidate)
        });

        return {
            success: true,
            data: _clone(candidate),
            reason: 'Place of worship updated successfully'
        };
    }

    function deletePlaceOfWorship(placeId, expectedReligionId) {
        var current = _state()._getPlaceOfWorshipCanonical(placeId);
        if (!current) return _deny('Place of worship not found');
        if (expectedReligionId && current.religionId !== expectedReligionId) {
            return _deny('Place of worship does not belong to the specified religion');
        }

        var removed;
        try {
            removed = _state()._removePlaceOfWorship(placeId);
        } catch (e) {
            return _deny(e && e.message ? e.message : String(e));
        }

        _commit('religionPlaceOfWorshipDeleted', {
            religionId: current.religionId,
            placeId: placeId
        });

        return {
            success: true,
            data: _clone(removed),
            reason: 'Place of worship deleted successfully'
        };
    }

    function calculateTitheIncome(placeId) {
        var place = _state().getPlaceOfWorshipById(placeId);
        if (!place || place.isActive === false || place.producesIncome === false) return 0;

        var followers = _queries().getFollowerCount(place.religionId);
        var tithe = typeof place.baseTithe === 'number' ? place.baseTithe : 0;
        return followers * tithe;
    }

    function collectTithes(placeId, year) {
        var place = _state().getPlaceOfWorshipById(placeId);
        if (!place) return _deny('Place of worship not found');

        var resolvedYear = _resolveYear(year, _getCurrentYear());
        if (typeof resolvedYear !== 'number' ||
            !Number.isFinite(resolvedYear) ||
            !Number.isInteger(resolvedYear)) {
            return _deny('Collection year must be a finite integer');
        }
        if (place.isActive === false) {
            return _deny('Cannot collect tithes from an inactive place of worship');
        }
        if (place.producesIncome === false) {
            return _deny('This place of worship is not configured to produce income');
        }

        var income = calculateTitheIncome(placeId);
        if (!Number.isFinite(income) || income < 0) {
            return _deny('Calculated tithe income is invalid');
        }

        var canonical = _state()._getPlaceOfWorshipCanonical(placeId);
        if (!canonical) return _deny('Place of worship not found');

        // Collection is a real ledger operation, not a toast-producing
        // calculator. Annual counters reset when the collection year changes;
        // lifetime wealth and the collection history remain cumulative.
        var candidate = _clone(canonical);
        var sameYear = candidate.lastCollectionYear === resolvedYear;
        var previousAnnualIncome = sameYear && Number.isFinite(candidate.annualIncome)
            ? candidate.annualIncome : 0;
        var previousCollected = sameYear && Number.isFinite(candidate.collectedThisYear)
            ? candidate.collectedThisYear : 0;
        var previousWealth = Number.isFinite(candidate.wealth) ? candidate.wealth : 0;

        candidate.annualIncome = previousAnnualIncome + income;
        candidate.collectedThisYear = previousCollected + income;
        candidate.wealth = previousWealth + income;
        candidate.currentFollowers = _queries().getFollowerCount(candidate.religionId);
        candidate.lastCollectionYear = resolvedYear;
        candidate.history = Array.isArray(candidate.history) ? candidate.history.slice() : [];
        candidate.history.push({
            type: 'tithe_collection',
            year: resolvedYear,
            amount: income,
            followerCount: candidate.currentFollowers,
            collectedAt: Date.now()
        });
        candidate.updatedAt = Date.now();

        try {
            _state()._updatePlaceOfWorship(placeId, candidate);
        } catch (e) {
            return _deny(e && e.message ? e.message : String(e));
        }

        _commit('religionTithesCollected', {
            religionId: candidate.religionId,
            placeId: placeId,
            year: resolvedYear,
            amount: income,
            place: _clone(candidate)
        });

        return {
            success: true,
            data: {
                placeId: placeId,
                year: resolvedYear,
                amount: income,
                annualIncome: candidate.annualIncome,
                collectedThisYear: candidate.collectedThisYear,
                wealth: candidate.wealth,
                place: _clone(candidate)
            },
            reason: 'Tithes collected successfully'
        };
    }

    // =========================================================================
    // 14. HELPERS
    // =========================================================================

    function _clone(value) {
        if (value === null || typeof value !== 'object') return value;
        if (Array.isArray(value)) {
            var arr = new Array(value.length);
            for (var i = 0; i < value.length; i++) arr[i] = _clone(value[i]);
            return arr;
        }
        var out = {};
        for (var k in value) {
            if (Object.prototype.hasOwnProperty.call(value, k)) {
                out[k] = _clone(value[k]);
            }
        }
        return out;
    }

    function _resolveYear(value, fallback) {
        if (value === undefined || value === null || Number.isNaN(value)) {
            return fallback;
        }
        return value;
    }

    function _getCanonicalReligionsArray() {
        if (!window.masterData || !window.masterData.data) {
            return [];
        }
        var religions = window.masterData.data.religions;
        return Array.isArray(religions) ? religions : [];
    }

    // =========================================================================
    // 15. LOAD-TIME VERIFICATION
    // =========================================================================

    (function _verifyLoadTimeDependencies() {
        if (!window.ReligionState) {
            throw new Error(
                'religion-commands.js loaded but window.ReligionState is missing. ' +
                'Check script tag order.'
            );
        }
        if (!window.ReligionQueries) {
            throw new Error(
                'religion-commands.js loaded but window.ReligionQueries is missing. ' +
                'Check script tag order.'
            );
        }
        if (!window.ReligionValidation) {
            throw new Error(
                'religion-commands.js loaded but window.ReligionValidation is missing. ' +
                'Check script tag order.'
            );
        }
        if (!window.ReligionRules) {
            throw new Error(
                'religion-commands.js loaded but window.ReligionRules is missing. ' +
                'Check script tag order.'
            );
        }
        if (!window.CharacterCommands) {
            throw new Error(
                'religion-commands.js loaded but window.CharacterCommands is missing. ' +
                'Check script tag order (character-commands.js must load first).'
            );
        }
        if (typeof window.CharacterCommands.setReligion !== 'function') {
            throw new Error(
                'religion-commands.js loaded but CharacterCommands.setReligion ' +
                'is missing. This is the ONLY sanctioned writer for ' +
                'character.religionId / religionHistory. See ' +
                'character-commands.js::setReligion.'
            );
        }
        if (typeof window.generateId !== 'function') {
            throw new Error(
                'religion-commands.js loaded but window.generateId is missing. ' +
                'Check script tag order.'
            );
        }
        if (typeof window.getCharacterById !== 'function') {
            throw new Error(
                'religion-commands.js loaded but window.getCharacterById is missing. ' +
                'Check script tag order (accessors.js must load first).'
            );
        }
        if (typeof window.getPlaceById !== 'function') {
            throw new Error(
                'religion-commands.js loaded but window.getPlaceById is missing. ' +
                'Check script tag order (accessors.js must load first).'
            );
        }
        if (typeof window.getCurrentYear !== 'function') {
            throw new Error(
                'religion-commands.js loaded but window.getCurrentYear is missing. ' +
                'Check script tag order (time.js must load first).'
            );
        }
    })();

    // =========================================================================
    // 16. PUBLIC API
    // =========================================================================

    if (typeof window.registerDeathHandler === 'function') {
        window.registerDeathHandler(function (characterId, info) {
            return handleCharacterDeath(characterId, info && info.deathYear);
        });
    }

    window.ReligionCommands = {
        // Religion CRUD
        createReligion: createReligion,
        updateReligion: updateReligion,
        deleteReligion: deleteReligion,
        deprecateReligion: deprecateReligion,
        reactivateReligion: reactivateReligion,

        // Leadership
        setReligionLeader: setReligionLeader,
        handleCharacterDeath: handleCharacterDeath,
        endReligionLeaderTerm: endReligionLeaderTerm,

        // Gods
        addGod: addGod,
        updateGod: updateGod,
        removeGod: removeGod,

        // Laws
        addLaw: addLaw,
        updateLaw: updateLaw,
        removeLaw: removeLaw,

        // Locations
        addReligionLocation: addReligionLocation,
        reconcileDeletedLocations: reconcileDeletedLocations,
        removeReligionLocation: removeReligionLocation,

        // Character assignment
        assignReligionToCharacter: assignReligionToCharacter,
        _transactionFlushEvents: _transactionFlushEvents,
        _transactionDiscardEvents: _transactionDiscardEvents,
        removeReligionFromCharacter: removeReligionFromCharacter,
        convertCharacter: convertCharacter,

        // Places of worship
        createPlaceOfWorship: createPlaceOfWorship,
        updatePlaceOfWorship: updatePlaceOfWorship,
        deletePlaceOfWorship: deletePlaceOfWorship,
        calculateTitheIncome: calculateTitheIncome,
        collectTithes: collectTithes,

        // Persistence
        persist: persist,

        // Law enum introspection (for callers that need to know which
        // enums are currently resolvable, e.g. modals that build dropdowns)
        getLawEnums: _readLawEnums
    };

    if (typeof module !== 'undefined' && module.exports) {
        module.exports = { ReligionCommands: window.ReligionCommands };
    }

})();
