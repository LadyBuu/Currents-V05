/**
 * STILL WATERS - EDUCATION COMMANDS
 * js/systems/education/education-commands.js
 *
 * All write operations for Education. Commands mutate institution state
 * through EducationState._* primitives and character-owned fields through
 * CharacterCommands. Return structured results; no toasts.
 *
 * Persistence is command-specific. Simple mutations leave the save boundary
 * to their caller. Cross-domain operations involving tuition, graduation,
 * settlement budgets and school finance own an explicit durable transaction
 * or compensation boundary. Annual callers pass persist options where the
 * command supports deferred persistence; school-finance commands commit
 * through their owning Household or Settlement domain.
 *
 * OWNERSHIP
 *
 *   EducationCommands owns:
 *     - institution records
 *     - curriculum, tuition, ownership, funding
 *     - teacher hire/fire
 *     - headmaster appointment
 *     - enrollment/graduation/withdrawal at the institution side
 *     - the graduation-to-role-grant side effect
 *
 *   EducationCommands does NOT own:
 *     - character.education        → CharacterCommands
 *     - character.educationHistory → CharacterCommands
 *     - character.subjectProgress  → CharacterCommands
 *     - character.isLiterate       → CharacterCommands
 *     - character.professions      → CharacterCommands
 *     - role records               → RoleState
 *     - household wealth           → HouseholdEconomy
 *     - settlement wealth          → SettlementCommands
 *
 * CHARACTER WRITES
 *
 *   Every write to a character-owned field routes through CharacterCommands:
 *
 *     enrollStudent    → recordEducationEnrollment
 *     graduateStudent  → recordEducationGraduation, appendEducationHistory
 *     withdrawStudent  → recordEducationWithdrawal
 *     advanceLearning  → ensureSubjectProgress, updateSubjectProgress,
 *                        setLiterate
 *
 *   If CharacterCommands is missing, the commands fail loudly. There is
 *   no degraded mode.
 *
 * PERSISTENCE
 *
 *   EducationState owns the sync from in-memory state into
 *   masterData.data.educationalInstitutions. Every state mutation
 *   primitive calls _syncToMasterData, which writes masterData and
 *   marks the data dirty. That is the memory-write boundary.
 *
 *   EducationCommands.persist() is the explicit FLUSH boundary. It calls
 *   saveMasterData(), which writes the current masterData to localStorage.
 *   It does NOT copy state into masterData because state already does that.
 *
 *   Commands that coordinate multiple domains may own a transaction-level
 *   persistence call and compensation. Annual learning, tuition, graduation
 *   and budget commands accept persist:false when their caller deliberately
 *   defers durability. Public funding and private school profit persist their
 *   institution record after the money movement and reverse the transfer if
 *   that record cannot be saved. The annual orchestrator performs a final
 *   flush for successful writes that do not own an earlier durable stage.
 *
 * ROLE READS
 *
 *   Two role-read intents exist in this module and are handled
 *   separately:
 *
 *     _getRoleById(id)          — LENIENT. Display-name resolution only.
 *                                 Returns null when RoleState is
 *                                 unavailable or the role is missing.
 *
 *     _requireRoleForWrite(id)  — STRICT. Write paths that must have the
 *                                 role record. Throws when the role is
 *                                 missing.
 *
 *   See the function docblocks for which is used where.
 *
 * ORPHAN CLEANUP ON DELETE
 *
 *   deleteInstitution(id, cascade) has two paths:
 *
 *     cascade=true   → withdrawStudent and fireTeacher run for each
 *                      student/teacher first, which writes the proper
 *                      character-side history. Then the institution
 *                      record is removed.
 *
 *     cascade=false  → the institution record is removed, but
 *                      character-side education records referencing it
 *                      are NOT cleaned up by the withdraw/fire path.
 *
 *   deleteInstitution now sweeps character-side records for this
 *   institution's student IDs *regardless* of the cascade flag, via
 *   CharacterCommands.removeEducationRecord. Best-effort: individual
 *   failures are logged, the delete still succeeds, and the counters on
 *   the result envelope surface what happened.
 *
 *   If CharacterCommands.removeEducationRecord is not available, the
 *   sweep is skipped with a single console.warn. The delete still
 *   succeeds; orphan records may remain.
 *
 * ENROLLMENT TRANSACTION ORDER
 *
 *   Prior revisions debited the household's wealth BEFORE the
 *   character-side enrollment write. If the character-side write
 *   failed, the household was out the G and no enrollment record
 *   existed — the "Household wealth rollback" deferral in
 *   education-doc.txt §10.
 *
 *   This revision reorders the flow:
 *
 *     1. Validate affordability (read household wealth; no writes).
 *     2. Push the student into the institution roster.
 *     3. Call CharacterCommands.recordEducationEnrollment.
 *        - On failure: roll back step 2 (splice the student back out
 *          and _updateInstitution to sync). Return failure.
 *        - On success: proceed to step 4.
 *     4. Debit the household via HouseholdEconomy.updateHouseholdWealth
 *        and trackTuitionExpense.
 *        - On failure: roll back step 3 via
 *          CharacterCommands.recordEducationWithdrawal (reason:
 *          "Enrollment rolled back: household debit failed") and
 *          roll back step 2. Return failure.
 *
 *   HouseholdEconomy.updateHouseholdWealth returning false is treated
 *   the same as throwing: the enrollment is rolled back.
 *
 *   The rollback of the character-side enrollment is best-effort. If
 *   it fails, the household still gets refunded (the debit is the last
 *   write attempted) and a console.error is logged. The roster entry
 *   may be left in place; caller must inspect the failure result.
 *
 * GRADUATION TRANSACTION
 *
 *   graduateStudent coordinates the institution roster, character
 *   education/history/progress/literacy fields, granted role and
 *   institution history/reputation under CrossDomainTransaction. It
 *   snapshots the canonical institution and character before mutation,
 *   stages domain notifications, and restores both snapshots if any
 *   required side effect or the durable save fails.
 *
 *   Curriculum proficiency caps use CharacterCommands.updateSubjectProgressBatch
 *   so every curriculum key is validated before one CharacterState write.
 *   A failed cap, literacy update, Education history event or reputation
 *   update aborts the graduation instead of leaving a partial completion.
 *   The modal uses the command's save boundary. Annual auto-graduation
 *   passes persist:false so EducationAnnual can retain its one-save batch
 *   boundary; EDU-02 owns the broader annual pipeline transaction.
 *
 * TUITION HISTORY
 *
 *   updateInstitution's tuitionPerYear branch and updateTuition's
 *   customTuition branch both append to tuitionHistory. The tuition
 *   management modal calls both in sequence for a single user save.
 *   Both branches skip the push when the current year already has an
 *   entry for this institution with the same newAmount. This makes the
 *   modal's two-call pattern produce exactly one history entry per
 *   distinct change.
 *
 * HISTORY EVENT TYPES
 *
 *   advanceLearning emits a STUDENT_BECAME_LITERATE event when a
 *   student crosses the literacy threshold while enrolled. The event
 *   type comes from window.HISTORY_EVENT_TYPES, which is loaded by
 *   education-constants.js. If HISTORY_EVENT_TYPES is missing (a
 *   load-order regression), the event is skipped with a console.warn —
 *   the literacy flag write still succeeds. Prior revisions accessed
 *   the constant inline, so a missing HISTORY_EVENT_TYPES would throw
 *   a TypeError after the skill write had already happened, aborting
 *   the rest of advanceLearning's post-write work.
 *
 * DEPENDENCIES
 *
 *   Required at load:
 *     - getCharacterById, getCharacters, getPlaceById (accessors)
 *     - getCurrentYear (time)
 *     - generateId (ids)
 *     - saveMasterData (storage)
 *
 *   Required on first use:
 *     - EducationState, EducationRules, EducationHistory, EducationLearning
 *
 *   Required for specific commands:
 *     - CharacterCommands    (student enrollment / graduation / withdrawal /
 *                             subject progress / literacy / removeEducationRecord)
 *     - RoleCommands         (graduation role grant; role skill progression)
 *     - RoleQueries          (role-teacher eligibility, hard requirement)
 *     - HouseholdEconomy     (tuition payment, hard requirement when a
 *                             household is present)
 *     - SettlementCommands   (public funding, hard requirement)
 *
 * =============================================================================
 * REFACTOR HISTORY:
 *   Current revision:
 *     - enrollStudent reorders the household debit AFTER the character-side
 *       enrollment write. If the character-side write fails, the household
 *       is never debited. If the household debit fails after the character-
 *       side write succeeds, the character-side enrollment is rolled back
 *       via recordEducationWithdrawal and the roster entry is removed. This
 *       closes the "Household wealth rollback" deferral in
 *       education-doc.txt §10. See ENROLLMENT TRANSACTION ORDER.
 *     - deleteInstitution now sweeps character-side education records for
 *       this institution's student IDs regardless of the cascade flag, via
 *       CharacterCommands.removeEducationRecord. The return envelope gains
 *       orphanSweepAttempted and orphanSweepSucceeded. See ORPHAN CLEANUP
 *       ON DELETE.
 *     - advanceLearning's STUDENT_BECAME_LITERATE history emission now
 *       guards against a missing window.HISTORY_EVENT_TYPES: the event is
 *       skipped with a console.warn rather than throwing a TypeError after
 *       the skill write. See HISTORY EVENT TYPES.
 *     - Graduation now snapshots institution and character state,
 *       batches curriculum proficiency caps, stages domain notifications,
 *       and rolls back required character, role, history and reputation
 *       effects when any stage or persistence fails. See GRADUATION
 *       TRANSACTION.
 *     - TUITION HISTORY section added (the tuition-dedup behaviour was
 *       introduced in the previous revision; this adds the header
 *       documentation).
 *     - ROLE READS section added (the _getRoleById / _requireRoleForWrite
 *       split was introduced in the previous revision; this adds the
 *       header documentation).
 *     - No behavioural change to any other command.
 * =============================================================================
 */

(function() {
    'use strict';

    // =========================================================================
    // 1. DEPENDENCY WRAPPERS
    // =========================================================================

    function _requireFn(name, getter) {
        var fn = getter();
        if (typeof fn !== 'function') {
            throw new Error('education-commands.js requires ' + name);
        }
        return fn;
    }

    function _state() {
        if (typeof window.EducationState === 'undefined') {
            throw new Error('education-commands.js requires EducationState');
        }
        return window.EducationState;
    }

    function _rules() {
        if (typeof window.EducationRules === 'undefined') {
            throw new Error('education-commands.js requires EducationRules');
        }
        return window.EducationRules;
    }

    function _history() {
        if (typeof window.EducationHistory === 'undefined') {
            throw new Error('education-commands.js requires EducationHistory');
        }
        return window.EducationHistory;
    }

    function _learning() {
        if (typeof window.EducationLearning === 'undefined') {
            throw new Error('education-commands.js requires EducationLearning');
        }
        return window.EducationLearning;
    }

    function _getCharacterById(id) {
        return _requireFn('getCharacterById',
            function() { return window.getCharacterById; })(id);
    }

    function _getCharacters() {
        return _requireFn('getCharacters',
            function() { return window.getCharacters; })();
    }

    function _getPlaceById(id) {
        return _requireFn('getPlaceById',
            function() { return window.getPlaceById; })(id);
    }

    function _getCurrentYear() {
        return _requireFn('getCurrentYear',
            function() { return window.getCurrentYear; })();
    }

    function _isValidWorldYear(value) {
        return Number.isInteger(value) &&
            (typeof window.isValidYear === 'function'
                ? window.isValidYear(value) === true
                : value >= -10000 && value <= 9999);
    }

    function _generateId(prefix) {
        return _requireFn('generateId',
            function() { return window.generateId; })(prefix);
    }

    // =========================================================================
    // 2. PERSISTENCE BOUNDARY
    // =========================================================================

    function _persist() {
        if (typeof window.saveMasterData !== 'function') {
            throw new Error('education-commands.js requires saveMasterData');
        }
        var ok = window.saveMasterData();
        if (ok === true) return true;
        if (typeof window.getLastSaveError === 'function') {
            var err = window.getLastSaveError();
            if (err) {
                if (typeof console !== 'undefined' && console.error) {
                    console.error(
                        'education-commands.js: persist failed:', err
                    );
                }
            }
        }
        return false;
    }

    // ---- CharacterCommands — the only sanctioned writer for character fields.

    function _characterCommands() {
        if (typeof window.CharacterCommands === 'undefined') {
            throw new Error(
                'education-commands.js requires CharacterCommands to write ' +
                'character-owned fields (education, educationHistory, ' +
                'subjectProgress, isLiterate).'
            );
        }
        return window.CharacterCommands;
    }

    function _cc(name) {
        var CC = _characterCommands();
        if (typeof CC[name] !== 'function') {
            throw new Error(
                'education-commands.js requires CharacterCommands.' + name
            );
        }
        return CC[name];
    }

    /**
     * Best-effort orphan cleanup. Removes this institution's education
     * record from a character. Returns true on success (or when the
     * method is not present — the sweep is best-effort). Returns false
     * only when the method exists and threw or returned a failure.
     */
    function _removeCharacterEducationRecord(characterId, institutionId) {
        if (typeof window.CharacterCommands === 'undefined') return false;
        if (typeof window.CharacterCommands.removeEducationRecord !== 'function') {
            // Method not available: sweep is skipped. Caller logs once.
            return null;
        }
        try {
            var result = window.CharacterCommands.removeEducationRecord(
                characterId, institutionId
            );
            return result === true || !!(result && result.success === true);
        } catch (e) {
            if (typeof console !== 'undefined' && console.error) {
                console.error(
                    'education-commands.js: removeEducationRecord failed for ' +
                    'character ' + characterId + ', institution ' + institutionId + ':',
                    e
                );
            }
            return false;
        }
    }

    // ---- RoleCommands — required for graduation role grant and for role
    //      skill progression on role-type curriculum items.

    function _roleCommandsOrNull() {
        if (typeof window.RoleCommands === 'undefined') return null;
        return window.RoleCommands;
    }

    function _assignRoleToCharacter(characterId, roleId, options) {
        var RC = _roleCommandsOrNull();
        if (!RC || typeof RC.assignRoleToCharacter !== 'function') {
            throw new Error(
                'education-commands.js requires RoleCommands.assignRoleToCharacter ' +
                'to grant a role on graduation.'
            );
        }
        return RC.assignRoleToCharacter(characterId, roleId, options);
    }

    // ---- RoleQueries — required for role-teacher eligibility checks.

    function _roleQueries() {
        if (typeof window.RoleQueries === 'undefined' ||
            typeof window.RoleQueries.getCharactersWithRoleDetails !== 'function') {
            throw new Error(
                'education-commands.js requires RoleQueries.getCharactersWithRoleDetails ' +
                'to validate role-type curriculum teachers.'
            );
        }
        return window.RoleQueries;
    }

    /**
     * LENIENT role read. Display-name resolution only.
     * See ROLE READS in the header.
     */
    function _getRoleById(id) {
        if (!id) return null;
        if (typeof window.RoleState !== 'undefined' &&
            typeof window.RoleState.getRole === 'function') {
            return window.RoleState.getRole(id);
        }
        if (typeof window.getRoleById === 'function') {
            return window.getRoleById(id);
        }
        return null;
    }

    /**
     * STRICT role read. Write paths that must have the role.
     * See ROLE READS in the header.
     */
    function _requireRoleForWrite(id) {
        if (!id || typeof id !== 'string') {
            throw new Error(
                'education-commands.js: role id is required for write'
            );
        }
        var role = _getRoleById(id);
        if (!role) {
            throw new Error(
                'education-commands.js: role not found for write: ' + id
            );
        }
        return role;
    }

    // ---- Religion, household, settlement.

    function _getReligionById(id) {
        if (typeof window.ReligionState !== 'undefined' &&
            typeof window.ReligionState.getReligion === 'function') {
            return window.ReligionState.getReligion(id);
        }
        return null;
    }

    function _getHousehold(id) {
        if (typeof window.HouseholdQueries !== 'undefined' &&
            typeof window.HouseholdQueries.getHousehold === 'function') {
            return window.HouseholdQueries.getHousehold(id);
        }
        return null;
    }

    function _getCharacterHousehold(characterId) {
        if (typeof window.getCharacterHousehold === 'function') {
            return window.getCharacterHousehold(characterId);
        }
        if (typeof window.HouseholdQueries !== 'undefined' &&
            typeof window.HouseholdQueries.getCharacterHousehold === 'function') {
            return window.HouseholdQueries.getCharacterHousehold(characterId);
        }
        return null;
    }

    function _getHouseholdWealth(householdId) {
        if (typeof window.HouseholdEconomy !== 'undefined' &&
            typeof window.HouseholdEconomy.getHouseholdWealth === 'function') {
            return window.HouseholdEconomy.getHouseholdWealth(householdId);
        }
        var h = _getHousehold(householdId);
        return h ? (h.wealth || 0) : 0;
    }

    function _updateHouseholdWealth(householdId, delta, reason) {
        if (typeof window.HouseholdEconomy !== 'undefined' &&
            typeof window.HouseholdEconomy.updateHouseholdWealth === 'function') {
            return window.HouseholdEconomy.updateHouseholdWealth(householdId, delta, reason);
        }
        throw new Error(
            'education-commands.js requires HouseholdEconomy.updateHouseholdWealth'
        );
    }

    function _trackTuitionExpense(householdId, tuition, institutionId, studentId, year, options) {
        if (typeof window.HouseholdEconomy !== 'undefined' &&
            typeof window.HouseholdEconomy.trackTuitionExpense === 'function') {
            return window.HouseholdEconomy.trackTuitionExpense(
                householdId, tuition, institutionId, studentId, year, options || {}
            );
        }
        return { success: false, reason: 'HouseholdEconomy.trackTuitionExpense unavailable' };
    }

    function _getSettlementProsperity(locationId) {
        if (typeof window.SettlementQueries !== 'undefined' &&
            typeof window.SettlementQueries.getSettlementSummary === 'function') {
            var summary = window.SettlementQueries.getSettlementSummary(locationId);
            return summary ? (summary.prosperity || 50) : 50;
        }
        return 50;
    }

    function _updateSettlementWealth(locationId, delta, reason, options) {
        options = options || {};
        if (window.SettlementWealthCommands &&
            typeof window.SettlementWealthCommands.reconcileWealth === 'function' &&
            options.sourceKey) {
            return window.SettlementWealthCommands.reconcileWealth(
                locationId, options.sourceKey, delta, {
                    year: options.year,
                    reason: reason,
                    legacyReasonPrefix: options.legacyReasonPrefix
                }
            );
        }
        if (window.SettlementWealthCommands &&
            typeof window.SettlementWealthCommands.adjustWealth === 'function') {
            return window.SettlementWealthCommands.adjustWealth(locationId, delta, {
                year: options.year, reason: reason, sourceKey: options.sourceKey,
                legacyReasonPrefix: options.legacyReasonPrefix
            });
        }
        if (typeof window.SettlementCommands !== 'undefined' &&
            typeof window.SettlementCommands.updateWealth === 'function') {
            return window.SettlementCommands.updateWealth(locationId,
                typeof options.fallbackDelta === 'number' ? options.fallbackDelta : delta, reason);
        }
        throw new Error(
            'education-commands.js requires SettlementWealthCommands.adjustWealth ' +
            'to debit public-school funding from the settlement.'
        );
    }

    function _ensureSettlementSchoolFeature(locationId) {
        var factory = window.SettlementFactory;
        var featureCommands = window.SettlementFeatureCommands;
        var featureQueries = window.SettlementFeatureQueries;
        if (!factory || typeof factory.ensureSettlement !== 'function' ||
            !featureCommands || typeof featureCommands.buildFeature !== 'function' ||
            !featureQueries || typeof featureQueries.getSettlementFeatures !== 'function') {
            return { success: true, skipped: true, reason: 'Settlement integration is not loaded on this page.' };
        }

        try {
            var ensured = factory.ensureSettlement(String(locationId));
            if (!ensured || ensured.success !== true) {
                return {
                    success: true,
                    skipped: true,
                    reason: 'No eligible settlement exists at this school location; the institution was saved without a settlement feature.',
                    settlementResult: ensured || null
                };
            }

            var existing = featureQueries.getSettlementFeatures(String(locationId));
            if (Array.isArray(existing) && existing.some(function(feature){ return feature && feature.id === 'school'; })) {
                return { success: true, alreadyPresent: true, settlementCreated: ensured.created === true };
            }

            var built = featureCommands.buildFeature(String(locationId), 'school');
            if (!built || built.success !== true) {
                return { success: false, reason: 'Could not add the School feature to the settlement.', featureResult: built || null };
            }
            return { success: true, built: true, featureResult: built, settlementCreated: ensured.created === true };
        } catch (error) {
            return {
                success: false,
                reason: 'Settlement school integration failed: ' +
                    (error && error.message ? error.message : String(error))
            };
        }
    }

    /**
     * Reconciles existing active education institutions with their physical
     * Settlement School feature. It is safe to run on every Settlement Manager
     * startup: one school feature is recorded per location, not per institution.
     */
    function reconcileSettlementSchools() {
        var queries = window.EducationQueries;
        if (!queries || typeof queries.getInstitutions !== 'function') {
            return { success: false, processed: 0, created: 0, failures: [{ reason: 'EducationQueries.getInstitutions is unavailable.' }] };
        }
        var institutions;
        try { institutions = queries.getInstitutions() || []; }
        catch (queryError) {
            return { success: false, processed: 0, created: 0, failures: [{ reason: queryError.message || String(queryError) }] };
        }
        var seenLocations = Object.create(null);
        var summary = { success: true, processed: 0, created: 0, existing: 0, skipped: 0, failures: [] };
        for (var i = 0; i < institutions.length; i++) {
            var institution = institutions[i];
            if (!institution || !institution.locationId || institution.status === 'demolished' || institution.status === 'deleted') {
                summary.skipped++;
                continue;
            }
            var locationId = String(institution.locationId);
            if (seenLocations[locationId]) continue;
            seenLocations[locationId] = true;
            summary.processed++;
            var result;
            try { result = _ensureSettlementSchoolFeature(locationId); }
            catch (syncError) {
                result = { success: false, reason: syncError.message || String(syncError) };
            }
            if (!result.success) {
                summary.failures.push({ locationId: locationId, institutionId: institution.id || null, reason: result.reason, result: result });
            } else if (result.built) {
                summary.created++;
            } else if (result.skipped) {
                summary.skipped++;
            } else {
                summary.existing++;
            }
        }
        summary.success = summary.failures.length === 0;
        return summary;
    }

    // =========================================================================
    // 3. RESULT HELPERS
    // =========================================================================

    function _ok(extra) {
        return Object.assign({ success: true }, extra || {});
    }

    function _fail(reason, extra) {
        return Object.assign({ success: false, reason: reason }, extra || {});
    }

    // =========================================================================
    // 4. TUITION CALCULATION
    // =========================================================================

    function _calculateTuition(institution, year) {
        var TYPES = window.INSTITUTION_TYPES;
        var TUITION = window.TUITION_DEFAULTS;
        var MULTIPLIERS = window.TUITION_TYPE_MULTIPLIERS;
        if (!TYPES || !TUITION || !MULTIPLIERS) {
            throw new Error(
                'education-commands.js requires education constants for tuition'
            );
        }

        var typeDef = TYPES[(institution.type || '').toUpperCase()] || null;
        if (!typeDef && institution.type) {
            for (var k in TYPES) {
                if (TYPES[k].id === institution.type) { typeDef = TYPES[k]; break; }
            }
        }
        var baseTuition = typeDef ? typeDef.baseTuition : TUITION.defaultTuition;

        if (institution.ownershipType === 'public') {
            return {
                success: true,
                tuition: 0,
                breakdown: {
                    ownershipType: 'public',
                    baseTuition: baseTuition,
                    reason: 'Public school - free tuition'
                },
                manualOverride: 0
            };
        }

        if (institution.customTuition !== null &&
            institution.customTuition !== undefined) {
            return {
                success: true,
                tuition: Math.max(0, institution.customTuition),
                breakdown: {
                    ownershipType: institution.ownershipType,
                    baseTuition: baseTuition,
                    customOverride: institution.customTuition,
                    reason: 'Manual override applied'
                },
                manualOverride: institution.customTuition
            };
        }

        if (institution.waiveTuition === true) {
            return {
                success: true,
                tuition: 0,
                breakdown: {
                    ownershipType: institution.ownershipType,
                    baseTuition: baseTuition,
                    reason: 'Tuition waived'
                },
                manualOverride: 0
            };
        }

        if (institution.ownershipType === 'religious') {
            var religiousTuition = Math.max(0, Math.round(baseTuition * 0.7));
            return {
                success: true,
                tuition: religiousTuition,
                breakdown: {
                    ownershipType: 'religious',
                    baseTuition: baseTuition,
                    discount: 0.7,
                    reason: 'Religious school - discounted tuition'
                },
                manualOverride: null
            };
        }

        var reputation = (institution.reputation !== undefined)
            ? institution.reputation
            : TUITION.reputationNeutral;
        var neutral = TUITION.reputationNeutral;
        var minMod = TUITION.reputationModifierMin;
        var maxMod = TUITION.reputationModifierMax;

        var repModifier;
        if (reputation <= neutral) {
            repModifier = neutral > 0
                ? minMod + (reputation / neutral) * (1.0 - minMod)
                : minMod;
        } else {
            repModifier = 1.0 +
                ((reputation - neutral) / (100 - neutral)) * (maxMod - 1.0);
        }
        repModifier = Math.min(maxMod, Math.max(minMod, repModifier));

        var typeMultiplier = MULTIPLIERS[institution.type] || 1.0;
        var tuition = Math.max(0, Math.round(baseTuition * repModifier * typeMultiplier));

        return {
            success: true,
            tuition: tuition,
            breakdown: {
                ownershipType: 'private',
                baseTuition: baseTuition,
                reputation: reputation,
                repModifier: Math.round(repModifier * 100) / 100,
                typeMultiplier: typeMultiplier,
                customOverride: null
            },
            manualOverride: null
        };
    }

    /**
     * Returns true if the institution already has a tuition-history entry
     * for the given year with the given newAmount. Used to deduplicate
     * history entries when a caller makes two tuition writes in the same
     * save. See TUITION HISTORY in the header.
     */
    function _hasTuitionHistoryEntry(institution, year, newAmount) {
        if (!institution || !Array.isArray(institution.tuitionHistory)) {
            return false;
        }
        for (var i = 0; i < institution.tuitionHistory.length; i++) {
            var h = institution.tuitionHistory[i];
            if (h && h.year === year && h.newAmount === newAmount) {
                return true;
            }
        }
        return false;
    }

    function _recordTuitionPolicyHistory(institution, patch, year) {
        if (year === undefined || year === null) return null;
        var effectiveYear = Number(year);
        if (!_isValidWorldYear(effectiveYear)) return null;
        patch = patch || {};
        var entry = {
            year: effectiveYear,
            ownershipType: patch.ownershipType !== undefined ? patch.ownershipType : institution.ownershipType,
            waiveTuition: patch.waiveTuition !== undefined ? patch.waiveTuition === true : institution.waiveTuition === true,
            customTuition: patch.customTuition !== undefined ? patch.customTuition : institution.customTuition,
            type: patch.type !== undefined ? patch.type : institution.type,
            reputation: patch.reputation !== undefined ? patch.reputation : institution.reputation,
            tuitionPerYear: patch.tuitionPerYear !== undefined ? patch.tuitionPerYear : institution.tuitionPerYear
        };
        var history = (Array.isArray(institution.tuitionPolicyHistory)
            ? institution.tuitionPolicyHistory : []).filter(function (existing) {
                return !existing || Number(existing.year) !== effectiveYear;
            });
        history.push(entry);
        history.sort(function (a, b) { return Number(a.year) - Number(b.year); });
        return history;
    }

    function _getTuitionPolicyAtYear(institution, year) {
        if (year === undefined || year === null) return null;
        var effectiveYear = Number(year);
        if (!_isValidWorldYear(effectiveYear) ||
            !Array.isArray(institution.tuitionPolicyHistory)) return null;
        var eligible = institution.tuitionPolicyHistory.filter(function (entry) {
            return entry && entry.year !== undefined && entry.year !== null &&
                _isValidWorldYear(Number(entry.year)) &&
                Number(entry.year) <= effectiveYear;
        }).sort(function (a, b) { return Number(a.year) - Number(b.year); });
        if (!eligible.length) return null;
        var selected = eligible[eligible.length - 1];
        if (['public', 'private', 'religious'].indexOf(selected.ownershipType) === -1 ||
            typeof selected.waiveTuition !== 'boolean' ||
            typeof selected.type !== 'string' || !selected.type ||
            typeof selected.reputation !== 'number' || !isFinite(selected.reputation) ||
            (selected.customTuition !== null &&
                (typeof selected.customTuition !== 'number' ||
                    !isFinite(selected.customTuition) || selected.customTuition < 0)) ||
            typeof selected.tuitionPerYear !== 'number' ||
            !isFinite(selected.tuitionPerYear) || selected.tuitionPerYear < 0) {
            return null;
        }
        return selected;
    }

    // =========================================================================
    // 5. INSTITUTION CRUD
    // =========================================================================

    function createInstitution(arg1, arg2, arg3, arg4) {
        var opts;
        if (typeof arg1 === 'object' && arg1 !== null) {
            opts = arg1;
        } else {
            opts = Object.assign({}, arg4 || {}, {
                name: arg1,
                typeId: arg2,
                locationId: arg3
            });
        }

        if (!opts.name || typeof opts.name !== 'string' || opts.name.trim() === '') {
            return _fail('Institution name is required');
        }

        var TYPES = window.INSTITUTION_TYPES;
        if (!TYPES) throw new Error('education-commands.js requires INSTITUTION_TYPES');

        var typeDef = null;
        var typeKey = (opts.typeId || '').toString().toUpperCase();
        if (TYPES[typeKey]) typeDef = TYPES[typeKey];
        else {
            for (var k in TYPES) {
                if (TYPES[k].id === opts.typeId) { typeDef = TYPES[k]; break; }
            }
        }
        if (!typeDef) return _fail('Invalid institution type: ' + opts.typeId);

        var location = _getPlaceById(opts.locationId);
        if (!location) return _fail('Location not found: ' + opts.locationId);

        var religionId = opts.religionId || null;
        var religionName = null;
        var isReligiousSchool = opts.isReligiousSchool === true;
        if (religionId) {
            var religion = _getReligionById(religionId);
            if (!religion) return _fail('Religion not found: ' + religionId);
            religionName = religion.name;
            if (opts.isReligiousSchool === undefined) isReligiousSchool = true;
        }

        var ownershipType = opts.ownershipType || 'public';
        var ownerId = opts.ownerId || null;
        var ownerType = opts.ownerType || null;
        var ownerName = opts.ownerName || null;

        if (ownershipType === 'religious' && !religionId) {
            return _fail('Religious ownership requires a religionId');
        }
        // Private institutions may be ownerless. Tuition and school finances
        // still operate; profit is retained by the institution unless an owner
        // is assigned.
        if (ownerId) {
            if (ownerType === 'character') {
                var ownerChar = _getCharacterById(ownerId);
                if (!ownerChar) return _fail('Owner character not found: ' + ownerId);
                if (!ownerName) ownerName = ownerChar.name +
                    (ownerChar.surname ? ' ' + ownerChar.surname : '');
            } else if (ownerType === 'household') {
                var ownerHousehold = _getHousehold(ownerId);
                if (!ownerHousehold) return _fail('Owner household not found: ' + ownerId);
                if (!ownerName) ownerName = ownerHousehold.name;
            } else if (ownerType === 'religion') {
                var ownerReligion = _getReligionById(ownerId);
                if (!ownerReligion) return _fail('Owner religion not found: ' + ownerId);
                if (!ownerName) ownerName = ownerReligion.name;
            } else {
                return _fail('Invalid ownerType: ' + ownerType);
            }
        }

        var currentYear = _getCurrentYear();
        var foundedYear = opts.foundedYear !== undefined && opts.foundedYear !== null
            ? Number(opts.foundedYear) : currentYear;
        if (!_isValidWorldYear(foundedYear)) return _fail('foundedYear must be a valid world year');
        var initialReputation = opts.reputation !== undefined
            ? Number(opts.reputation) : Number(typeDef.baseReputation);
        var initialTuitionPerYear = (opts.tuitionPerYear !== undefined)
            ? Number(opts.tuitionPerYear) : Number(typeDef.baseTuition);
        if (!isFinite(initialReputation) || !isFinite(initialTuitionPerYear) ||
            initialTuitionPerYear < 0) {
            return _fail('Initial tuition policy requires finite reputation and a non-negative tuition rate');
        }
        var initialWaiveTuition = opts.waiveTuition === true;
        var curriculum = opts.curriculum || [
            { type: 'subject', id: 'literacy',   name: 'Literacy',          icon: '⌇', baseLearnRate: 15 },
            { type: 'subject', id: 'basic_math', name: 'Basic Mathematics', icon: '⌇', baseLearnRate: 10 }
        ];

        var institution = {
            id: _generateId('edu'),
            name: opts.name.trim(),
            type: typeDef.id,
            typeName: typeDef.name,
            icon: typeDef.icon,
            locationId: opts.locationId,
            locationName: location.displayName,
            students: [],
            graduates: [],
            teachers: [],
            degrees: [],
            foundedYear: foundedYear,
            curriculum: curriculum,
            taughtRoles: opts.taughtRoles || [],
            isSpecialized: !!(opts.specializationCategory &&
                (opts.taughtRoles || []).length > 0),
            specializationCategory: opts.specializationCategory || null,
            reputation: initialReputation,
            maxStudents: opts.maxStudents || typeDef.maxStudents,
            description: opts.description || typeDef.description,
            requiredYears: opts.requiredYears || typeDef.requiredYears,
            skillGainPerYear: opts.skillGainPerYear || typeDef.skillGainPerYear,
            notes: opts.notes || '',
            headmaster: null,
            headmasterHistory: [],
            history: [],

            baseTuition: typeDef.baseTuition,
            tuitionPerYear: initialTuitionPerYear,
            customTuition: null,
            tuitionHistory: [],
            tuitionPolicyHistory: [{
                year: foundedYear,
                ownershipType: ownershipType,
                waiveTuition: initialWaiveTuition,
                customTuition: null,
                type: typeDef.id,
                reputation: initialReputation,
                tuitionPerYear: initialTuitionPerYear
            }],
            waiveTuition: initialWaiveTuition,

            ownershipType: ownershipType,
            ownerId: ownerId,
            ownerType: ownerType,
            ownerName: ownerName,

            governmentFunding: 0,
            governmentFundingHistory: [],
            annualIncome: 0,
            annualExpenses: 0,
            netProfit: 0,
            profitHistory: [],

            status: 'active',
            demolishedAt: null,
            demolishedReason: null,
            destroyedBy: null,
            disasterId: null,
            demolishedRecord: null,

            religionId: religionId,
            religionName: religionName,
            isReligiousSchool: isReligiousSchool,
            clergyHeadId: opts.clergyHeadId || null,
            teachesDoctrine: opts.teachesDoctrine === true,
            hasMandatoryWorship: opts.hasMandatoryWorship === true
        };

        try {
            _state()._addInstitution(institution);
        } catch (addError) {
            return _fail('Could not save institution: ' + (addError && addError.message ? addError.message : 'unknown error'));
        }

        var schoolFeatureResult = _ensureSettlementSchoolFeature(institution.locationId);
        if (!schoolFeatureResult.success) {
            try {
                var removed = _state()._removeInstitution(institution.id);
                if (removed === false) throw new Error('EducationState refused to remove the newly created institution.');
            } catch (rollbackError) {
                return _fail('School infrastructure could not be recorded and the institution could not be rolled back: ' +
                    (rollbackError && rollbackError.message ? rollbackError.message : 'unknown error'), {
                        institutionId: institution.id,
                        settlementResult: schoolFeatureResult
                    });
            }
            return _fail(schoolFeatureResult.reason || 'School infrastructure could not be recorded.', {
                settlementResult: schoolFeatureResult
            });
        }

        return _ok({
            institutionId: institution.id,
            institution: institution,
            settlementSchoolFeature: schoolFeatureResult
        });
    }

    function createReligiousSchool(religionId, name, locationId, options) {
        if (!religionId) return _fail('religionId is required');
        var religion = _getReligionById(religionId);
        if (!religion) return _fail('Religion not found: ' + religionId);

        options = options || {};

        var curriculum = options.curriculum || [
            { type: 'subject', id: 'literacy',   name: 'Literacy',          icon: '⌇', baseLearnRate: 15 },
            { type: 'subject', id: 'basic_math', name: 'Basic Mathematics', icon: '⌇', baseLearnRate: 10 },
            { type: 'subject', id: 'theology',   name: 'Theology',          icon: '⌆', baseLearnRate: 12 }
        ];

        var hasTheology = false;
        for (var i = 0; i < curriculum.length; i++) {
            if (curriculum[i].id === 'theology') { hasTheology = true; break; }
        }
        if (!hasTheology) {
            curriculum = curriculum.concat([
                { type: 'subject', id: 'theology', name: 'Theology', icon: '⌆', baseLearnRate: 12 }
            ]);
        }

        var opts = Object.assign({}, options, {
            name: name,
            typeId: options.typeId || 'town_school',
            locationId: locationId,
            curriculum: curriculum,
            religionId: religionId,
            isReligiousSchool: true,
            ownershipType: options.ownershipType || 'religious',
            ownerId: religionId,
            ownerType: 'religion',
            ownerName: religion.name
        });

        return createInstitution(opts);
    }

    function updateInstitution(institutionId, updates) {
        if (!institutionId) return _fail('institutionId is required');
        if (!updates || typeof updates !== 'object' || Array.isArray(updates)) {
            return _fail('updates object is required');
        }

        var inst = _state()._getInstitutionCanonical(institutionId);
        if (!inst) return _fail('Institution not found');

        var allowed = {
            name: true,
            description: true,
            notes: true,
            locationId: true,
            type: true,
            religionId: true,
            isReligiousSchool: true,
            ownershipType: true,
            ownerId: true,
            ownerType: true,
            ownerName: true,
            specializationCategory: true,
            taughtRoles: true,
            curriculum: true,
            maxStudents: true,
            requiredYears: true,
            skillGainPerYear: true,
            reputation: true,
            tuitionPerYear: true,
            tuitionReason: true,
            customTuition: true
        };
        var protectedFields = [
            'id', 'students', 'graduates', 'withdrawals', 'teachers', 'headmaster',
            'headmasterHistory', 'history', 'status', 'demolishedAt',
            'demolishedReason', 'demolishedRecord', 'foundedYear',
            'tuitionHistory', 'tuitionPolicyHistory', 'governmentFundingHistory', 'profitHistory'
        ];
        var keys = Object.keys(updates);
        if (keys.length === 0) return _ok({ institutionId: institutionId, unchanged: true });
        for (var i = 0; i < keys.length; i++) {
            if (protectedFields.indexOf(keys[i]) !== -1) {
                return _fail('Field "' + keys[i] + '" is lifecycle-managed and cannot be changed through updateInstitution');
            }
            if (!allowed[keys[i]]) {
                return _fail('Field "' + keys[i] + '" is not editable through updateInstitution');
            }
        }

        var patch = Object.assign({}, updates);
        var previousName = inst.name;
        var previousLocationId = inst.locationId;
        var previousLocationName = inst.locationName;
        var year = _getCurrentYear();
        if (patch.name !== undefined &&
            (typeof patch.name !== 'string' || !patch.name.trim())) {
            return _fail('Institution name must be a non-empty string');
        }
        if (patch.locationId !== undefined && patch.locationId !== inst.locationId) {
            var targetPlace = _getPlaceById(patch.locationId);
            if (!targetPlace) return _fail('New location not found: ' + patch.locationId);
            patch.locationName = targetPlace.displayName;
        }
        if (patch.type !== undefined) {
            var TYPES = window.INSTITUTION_TYPES || {};
            var typeDef = null;
            Object.keys(TYPES).some(function (key) {
                if (TYPES[key] && TYPES[key].id === patch.type) {
                    typeDef = TYPES[key];
                    return true;
                }
                return false;
            });
            if (!typeDef) return _fail('Invalid institution type: ' + patch.type);
            patch.typeName = typeDef.name;
            patch.icon = typeDef.icon;
        }
        if (patch.religionId !== undefined && patch.religionId) {
            var religion = _getReligionById(patch.religionId);
            if (!religion) return _fail('Religion not found: ' + patch.religionId);
            patch.religionName = religion.name;
            if (patch.isReligiousSchool === undefined) patch.isReligiousSchool = true;
        } else if (patch.religionId === null || patch.religionId === '') {
            patch.religionId = null;
            patch.religionName = null;
        }
        if (patch.ownershipType !== undefined) {
            if (['public', 'private', 'religious'].indexOf(patch.ownershipType) === -1) {
                return _fail('Invalid ownershipType');
            }
            if (patch.ownershipType === 'private') {
                var ownerId = patch.ownerId !== undefined ? patch.ownerId : (inst.ownerId || null);
                var ownerType = patch.ownerType !== undefined ? patch.ownerType : (inst.ownerType || null);
                var ownerName = patch.ownerName || null;
                if (ownerId) {
                    if (ownerType === 'character') {
                        var ownerCharacter = _getCharacterById(ownerId);
                        if (!ownerCharacter) return _fail('Owner character not found');
                        if (!ownerName) ownerName = ownerCharacter.name + (ownerCharacter.surname ? ' ' + ownerCharacter.surname : '');
                    } else if (ownerType === 'household') {
                        var ownerHousehold = _getHousehold(ownerId);
                        if (!ownerHousehold) return _fail('Owner household not found');
                        if (!ownerName) ownerName = ownerHousehold.name;
                    } else {
                        return _fail('Invalid ownerType for private ownership');
                    }
                } else {
                    ownerId = null;
                    ownerType = null;
                    ownerName = null;
                }
                patch.ownerId = ownerId;
                patch.ownerType = ownerType;
                patch.ownerName = ownerName;
            } else if (patch.ownershipType === 'public') {
                patch.ownerId = null;
                patch.ownerType = null;
                patch.ownerName = null;
            } else {
                var religiousId = patch.religionId || inst.religionId;
                var religiousOwner = religiousId ? _getReligionById(religiousId) : null;
                if (!religiousOwner) return _fail('Religious ownership requires a valid religionId');
                patch.religionId = religiousOwner.id;
                patch.religionName = religiousOwner.name;
                patch.ownerId = religiousOwner.id;
                patch.ownerType = 'religion';
                patch.ownerName = religiousOwner.name;
                patch.isReligiousSchool = true;
            }
        }
        if (patch.taughtRoles !== undefined && !Array.isArray(patch.taughtRoles)) {
            return _fail('taughtRoles must be an array');
        }
        if (patch.curriculum !== undefined && !Array.isArray(patch.curriculum)) {
            return _fail('curriculum must be an array');
        }
        if (patch.maxStudents !== undefined &&
            (!Number.isFinite(patch.maxStudents) || patch.maxStudents < 0)) {
            return _fail('maxStudents must be a non-negative finite number');
        }
        var numericFields = ['requiredYears', 'skillGainPerYear', 'reputation', 'tuitionPerYear'];
        for (var numericIndex = 0; numericIndex < numericFields.length; numericIndex++) {
            var numericField = numericFields[numericIndex];
            if (patch[numericField] !== undefined &&
                (!Number.isFinite(patch[numericField]) || patch[numericField] < 0)) {
                return _fail(numericField + ' must be a non-negative finite number');
            }
        }
        var ownershipFieldsChanged = patch.ownerId !== undefined ||
            patch.ownerType !== undefined || patch.ownerName !== undefined;
        if (ownershipFieldsChanged && patch.ownershipType === undefined) {
            return _fail('Owner fields can only be changed together with ownershipType');
        }
        if (inst.ownershipType === 'religious' && patch.religionId !== undefined &&
            patch.ownershipType === undefined) {
            var revisedReligion = patch.religionId ? _getReligionById(patch.religionId) : null;
            if (!revisedReligion) return _fail('Religious institutions require a valid religionId');
            patch.ownerId = revisedReligion.id;
            patch.ownerType = 'religion';
            patch.ownerName = revisedReligion.name;
        }
        if (patch.specializationCategory !== undefined || patch.taughtRoles !== undefined) {
            var category = patch.specializationCategory !== undefined
                ? patch.specializationCategory : inst.specializationCategory;
            var roles = patch.taughtRoles !== undefined ? patch.taughtRoles : (inst.taughtRoles || []);
            patch.isSpecialized = !!category && roles.length > 0;
        }
        if (patch.tuitionPerYear !== undefined &&
            patch.tuitionPerYear !== inst.tuitionPerYear) {
            var history = (inst.tuitionHistory || []).slice();
            if (!_hasTuitionHistoryEntry(inst, year, patch.tuitionPerYear)) {
                history.push({
                    year: year,
                    oldAmount: inst.tuitionPerYear,
                    newAmount: patch.tuitionPerYear,
                    reason: patch.tuitionReason || 'Updated'
                });
                patch.tuitionHistory = history;
            }
            delete patch.tuitionReason;
        }
        if (patch.customTuition !== undefined &&
            patch.customTuition !== null &&
            (!Number.isFinite(patch.customTuition) || patch.customTuition < 0)) {
            return _fail('customTuition must be null or a non-negative finite number');
        }
        var tuitionPolicyChanged = (patch.type !== undefined && patch.type !== inst.type) ||
            (patch.ownershipType !== undefined && patch.ownershipType !== inst.ownershipType) ||
            (patch.reputation !== undefined && patch.reputation !== inst.reputation) ||
            (patch.tuitionPerYear !== undefined && patch.tuitionPerYear !== inst.tuitionPerYear) ||
            (patch.customTuition !== undefined && patch.customTuition !== inst.customTuition);
        if (tuitionPolicyChanged) {
            patch.tuitionPolicyHistory = _recordTuitionPolicyHistory(inst, patch, year);
        }
        if (patch.name !== undefined) patch.name = patch.name.trim();

        var result;
        try {
            result = _state()._updateInstitution(institutionId, patch);
        } catch (error) {
            return _fail('Institution update failed: ' + (error && error.message ? error.message : error));
        }
        if (!result) return _fail('EducationState refused the institution update');

        if (updates.name !== undefined && updates.name.trim() !== previousName) {
            _history().recordInstitutionRenamed(institutionId, previousName, updates.name.trim(), year, 'Renamed');
        }
        if (updates.locationId !== undefined && updates.locationId !== previousLocationId) {
            _history().recordInstitutionMoved(
                institutionId, previousLocationName, result.locationName, year, 'Moved'
            );
        }
        return _ok({ institutionId: institutionId });
    }

    function _deleteInstitutionWithinTransaction(institutionId, cascade) {
        if (!institutionId) return _fail('institutionId is required');
        var inst = _state()._getInstitutionCanonical(institutionId);
        if (!inst) return _fail('Institution not found');

        var students = (inst.students || []).slice();
        var teachers = (inst.teachers || []).slice();
        var originalHeadmasterId = inst.headmaster && inst.headmaster.characterId
            ? inst.headmaster.characterId : null;
        if (!Array.isArray(inst.students) || !Array.isArray(inst.teachers)) {
            return _fail('Cannot delete institution: student and teacher rosters must be valid arrays.');
        }
        for (var validationIndex = 0; validationIndex < students.length; validationIndex++) {
            if (!students[validationIndex] || !students[validationIndex].studentId) {
                return _fail('Cannot delete institution: invalid student entry at index ' + validationIndex);
            }
        }
        for (var teacherValidationIndex = 0; teacherValidationIndex < teachers.length; teacherValidationIndex++) {
            if (!teachers[teacherValidationIndex] || !teachers[teacherValidationIndex].teacherId) {
                return _fail('Cannot delete institution: invalid teacher entry at index ' + teacherValidationIndex);
            }
        }
        if (inst.headmaster && !inst.headmaster.characterId) {
            return _fail('Cannot delete institution: headmaster record has no characterId.');
        }
        var studentIds = students.map(function (entry) { return entry.studentId; });
        var teacherIds = teachers.map(function (entry) { return entry.teacherId; });

        if (cascade) {
            for (var i = 0; i < students.length; i++) {
                if (!students[i] || !students[i].studentId) {
                    return _fail('Cannot cascade-delete institution: invalid student entry');
                }
                var withdrawal = withdrawStudent(
                    institutionId, students[i].studentId, 'Institution deleted'
                );
                if (!withdrawal || withdrawal.success !== true) {
                    return _fail(
                        'Institution deletion stopped while withdrawing student ' +
                        students[i].studentId + ': ' +
                        (withdrawal && (withdrawal.reason || withdrawal.error) || 'unknown failure'),
                        { institutionRetained: true, partialCleanup: true }
                    );
                }
            }

            for (var j = 0; j < teachers.length; j++) {
                if (!teachers[j] || !teachers[j].teacherId) {
                    return _fail('Cannot cascade-delete institution: invalid teacher entry');
                }
                var dismissal = fireTeacher(
                    institutionId, teachers[j].teacherId, 'Institution deleted'
                );
                if (!dismissal || dismissal.success !== true) {
                    return _fail(
                        'Institution deletion stopped while removing teacher ' +
                        teachers[j].teacherId + ': ' +
                        (dismissal && (dismissal.reason || dismissal.error) || 'unknown failure'),
                        { institutionRetained: true, partialCleanup: true }
                    );
                }
            }

            var current = _state()._getInstitutionCanonical(institutionId);
            if (current && current.headmaster) {
                var headmasterResult = endHeadmasterTerm(
                    institutionId, _getCurrentYear(), 'Institution deleted'
                );
                if (!headmasterResult || headmasterResult.success !== true) {
                    return _fail('Institution deletion stopped: headmaster term could not be ended', {
                        institutionRetained: true,
                        partialCleanup: true
                    });
                }
            }
        }

        // Do not delete the institution if orphan cleanup cannot be completed.
        var CC = window.CharacterCommands;
        if (!CC || typeof CC.removeEducationRecord !== 'function') {
            return _fail(
                'CharacterCommands.removeEducationRecord is required; institution was retained',
                { institutionRetained: true }
            );
        }

        var sweepAttempted = 0;
        var sweepSucceeded = 0;
        var idsToSweep = studentIds.concat(teacherIds);
        if (originalHeadmasterId) idsToSweep.push(originalHeadmasterId);
        idsToSweep = idsToSweep.filter(function (id, index, all) {
            return all.indexOf(id) === index;
        });
        for (var k = 0; k < idsToSweep.length; k++) {
            sweepAttempted++;
            var sweepResult = _removeCharacterEducationRecord(idsToSweep[k], institutionId);
            if (sweepResult !== true) {
                return _fail(
                    'Institution deletion stopped during character education cleanup for ' +
                    idsToSweep[k] + '; institution was retained',
                    {
                        institutionRetained: true,
                        partialCleanup: true,
                        orphanSweepAttempted: sweepAttempted,
                        orphanSweepSucceeded: sweepSucceeded
                    }
                );
            }
            sweepSucceeded++;
        }

        if (_state()._removeInstitution(institutionId) !== true) {
            return _fail('Institution record could not be removed', {
                institutionRetained: true,
                orphanSweepAttempted: sweepAttempted,
                orphanSweepSucceeded: sweepSucceeded
            });
        }
        return _ok({
            institutionId: institutionId,
            orphanSweepAttempted: sweepAttempted,
            orphanSweepSucceeded: sweepSucceeded
        });
    }

    function updateReputation(institutionId, delta) {
        if (!institutionId) return _fail('institutionId is required');
        if (typeof delta !== 'number' || !isFinite(delta)) {
            return _fail('delta must be a finite number');
        }

        var inst = _state()._getInstitutionCanonical(institutionId);
        if (!inst) return _fail('Institution not found');

        var oldRep = (inst.reputation !== undefined) ? inst.reputation : 50;
        var newRep = Math.min(100, Math.max(0, oldRep + delta));

        var updated = _state()._updateInstitution(institutionId, { reputation: newRep });
        if (!updated) {
            return _fail(
                'Failed to update institution reputation; no reputation history was recorded.',
                {
                    institutionId: institutionId,
                    previousReputation: oldRep,
                    requestedReputation: newRep
                }
            );
        }

        _history().recordReputationChanged(
            institutionId, oldRep, newRep, _getCurrentYear(), 'Adjusted by ' + delta
        );

        return _ok({ institutionId: institutionId, reputation: newRep });
    }

    // =========================================================================
    // 6. TEACHER MANAGEMENT
    // =========================================================================

    function hireTeacher(institutionId, teacherId, subjectId) {
        if (!institutionId || !teacherId || !subjectId) {
            return _fail('institutionId, teacherId, and subjectId are required');
        }

        var inst = _state()._getInstitutionCanonical(institutionId);
        if (!inst) return _fail('Institution not found');

        var teacher = _getCharacterById(teacherId);
        if (!teacher) return _fail('Teacher not found');
        if (teacher.isDeceased) return _fail('Teacher is deceased');

        if (inst.teachers && inst.teachers.some(function(t) {
            return t.teacherId === teacherId;
        })) {
            return _fail('Already a teacher at this institution');
        }

        var curriculumItem = null;
        if (inst.curriculum) {
            for (var i = 0; i < inst.curriculum.length; i++) {
                if (inst.curriculum[i].id === subjectId) {
                    curriculumItem = inst.curriculum[i];
                    break;
                }
            }
        }
        if (!curriculumItem) return _fail('Subject not found in curriculum: ' + subjectId);

        if (curriculumItem.type === 'role') {
            var roleDetails = _roleQueries().getCharactersWithRoleDetails(subjectId);
            var hasRole = false;
            if (Array.isArray(roleDetails)) {
                for (var j = 0; j < roleDetails.length; j++) {
                    var d = roleDetails[j];
                    if (d && d.character && d.character.id === teacherId) {
                        hasRole = true;
                        break;
                    }
                }
            }
            if (!hasRole) {
                var role = _getRoleById(subjectId);
                return _fail('Teacher does not have required role: ' +
                    (role ? role.name : subjectId));
            }
        }

        var year = _getCurrentYear();
        var teachers = (inst.teachers || []).slice();
        teachers.push({
            teacherId: teacherId,
            teacherName: teacher.name,
            subjectId: subjectId,
            subjectName: curriculumItem.name,
            subjectType: curriculumItem.type,
            hiredYear: year
        });

        _state()._updateInstitution(institutionId, { teachers: teachers });
        _history().recordTeacherHired(
            institutionId, teacherId, subjectId, year, null, 'Hired as teacher'
        );

        return _ok({
            institutionId: institutionId,
            teacherId: teacherId,
            subjectId: subjectId
        });
    }

    function fireTeacher(institutionId, teacherId, reason, endYear, sourceEventId) {
        if (!institutionId || !teacherId) {
            return _fail('institutionId and teacherId are required');
        }

        var departureYear = endYear === undefined || endYear === null
            ? _getCurrentYear() : Number(endYear);
        if (!_isValidWorldYear(departureYear)) {
            return _fail('Teacher departure year must be a valid world year.');
        }

        var inst = _state()._getInstitutionCanonical(institutionId);
        if (!inst || !inst.teachers) return _fail('Institution or teachers not found');

        var idx = -1;
        for (var i = 0; i < inst.teachers.length; i++) {
            if (inst.teachers[i].teacherId === teacherId) { idx = i; break; }
        }
        if (idx === -1) return _fail('Teacher not found at this institution');

        var teachers = inst.teachers.slice();
        teachers.splice(idx, 1);

        var updated = null;
        try {
            updated = _state()._updateInstitution(institutionId, { teachers: teachers });
        } catch (error) {
            return _fail('Teacher roster update failed: ' + (error.message || String(error)));
        }
        if (!updated) return _fail('Teacher roster update failed.');

        var historyEvent = null;
        try {
            historyEvent = _history().recordTeacherDeparted(
                institutionId, teacherId, departureYear, reason || 'Dismissed', '', sourceEventId
            );
        } catch (historyError) {
            return _fail('Teacher departure history failed: ' +
                (historyError.message || String(historyError)));
        }
        if (!historyEvent) return _fail('Teacher departure history could not be recorded.');

        return _ok({ institutionId: institutionId, teacherId: teacherId });
    }

    // =========================================================================
    // 7. STUDENT MANAGEMENT
    // =========================================================================

    /**
     * Enrolls a student. See ENROLLMENT TRANSACTION ORDER in the header
     * for the write ordering and rollback behaviour.
     */
    function enrollStudent(institutionId, studentId, startYear, degreeOptions) {
        degreeOptions = degreeOptions || {};
        if (!institutionId || !studentId) {
            return _fail('institutionId and studentId are required');
        }

        var inst = _state()._getInstitutionCanonical(institutionId);
        if (!inst) return _fail('Institution not found');

        var student = _getCharacterById(studentId);
        if (!student) return _fail('Student not found');

        var degree = null;
        var degreeYear = null;
        if (degreeOptions.degreeId) {
            var availableDegrees = Array.isArray(inst.degrees) ? inst.degrees : [];
            for (var degreeIndex = 0; degreeIndex < availableDegrees.length; degreeIndex++) {
                if (availableDegrees[degreeIndex].id === degreeOptions.degreeId) {
                    degree = availableDegrees[degreeIndex];
                    break;
                }
            }
            if (!degree) return _fail('Selected degree programme was not found at this institution.');
            degreeYear = degreeOptions.degreeYear === undefined ? 1 : Number(degreeOptions.degreeYear);
            if (!Number.isInteger(degreeYear) || degreeYear < 1 || degreeYear > degree.durationYears) {
                return _fail('Degree year must be between 1 and the programme duration.');
            }
        }

        var degreeRequiredCredits = 0;
        if (degree && Array.isArray(degree.years)) {
            degree.years.forEach(function (yearPlan) {
                if (yearPlan.year < degreeYear) return;
                (yearPlan.disciplines || []).forEach(function (item) {
                    if (item.classType !== 'optional') degreeRequiredCredits += Number(item.credits || 0);
                });
            });
        }

        var year = startYear !== undefined && startYear !== null
            ? Number(startYear) : _getCurrentYear();
        if (!_isValidWorldYear(year)) {
            return _fail('Enrollment year must be a valid world year.');
        }
        // Deceased characters may be enrolled for historical record-keeping,
        // but never for a year after their death.
        if (student.isDeceased &&
            (student.deathYear === null || student.deathYear === undefined ||
             Number(year) > Number(student.deathYear))) {
            return _fail('A deceased student can only be enrolled for a year on or before their death');
        }

        if (inst.students && inst.students.length >= inst.maxStudents) {
            return _fail('Institution at capacity');
        }
        if (inst.students && inst.students.some(function(s) {
            return s.studentId === studentId && !s.graduated;
        })) {
            return _fail('Student already enrolled');
        }

        // Step 1: validate affordability (read-only).
        var tuitionResult = _calculateTuition(inst, year);
        var tuitionPaid = 0;
        var household = null;
        if (tuitionResult.success && tuitionResult.tuition > 0) {
            household = _getCharacterHousehold(studentId);
            if (household) {
                var wealth = _getHouseholdWealth(household.id);
                if (wealth < tuitionResult.tuition) {
                    return _fail('Household cannot afford tuition (' +
                        tuitionResult.tuition + ' G)');
                }
            }
        }

        // Step 2: push the student into the institution roster.
        var previousStudents = (inst.students || []).slice();
        var students = previousStudents.slice();
        students.push({
            studentId: studentId,
            studentName: student.name,
            enrollmentYear: year,
            progress: {},
            graduated: false,
            graduationYear: null,
            attendance: 100,
            notes: '',
            tuitionPaid: 0,
            tuitionYear: year,
            tuitionWaived: inst.waiveTuition === true ||
                inst.ownershipType === 'public',
            degreeId: degree ? degree.id : null,
            degreeName: degree ? degree.name : null,
            degreeYear: degreeYear,
            degreeEntryYear: degreeYear,
            degreeStartYear: degree ? year : null,
            earnedCredits: 0,
            requiredCredits: degree ? degreeRequiredCredits : null,
            completedDisciplineIds: [],
            qualificationLevel: degree ? degree.qualificationLevel : null,
            qualificationTitle: degree ? degree.qualificationTitle : null
        });
        _state()._updateInstitution(institutionId, { students: students });

        // Step 3: character-side enrollment write.
        var recordResult = _cc('recordEducationEnrollment')(studentId, institutionId, {
            institutionName: inst.name,
            institutionType: inst.type,
            enrolledYear: year,
            degreeId: degree ? degree.id : null,
            degreeName: degree ? degree.name : null,
            degreeYear: degreeYear,
            degreeEntryYear: degreeYear,
            degreeStartYear: degree ? year : null,
            earnedCredits: 0,
            requiredCredits: degree ? degreeRequiredCredits : null,
            completedDisciplineIds: [],
            qualificationLevel: degree ? degree.qualificationLevel : null,
            qualificationTitle: degree ? degree.qualificationTitle : null
        });
        if (!recordResult || recordResult.success !== true) {
            // Roll back step 2.
            _state()._updateInstitution(institutionId, { students: previousStudents });
            return _fail('Failed to record enrollment on character: ' +
                (recordResult && recordResult.reason
                    ? recordResult.reason
                    : 'unknown error'));
        }

        // Step 4: record tuition through the single HouseholdEconomy
        // operation that both debits wealth and records the expense. Calling
        // updateHouseholdWealth separately would charge the household twice.
        if (tuitionResult.success && tuitionResult.tuition > 0 && household) {
            var tuitionRecordResult = null;
            try {
                tuitionRecordResult = _trackTuitionExpense(
                    household.id, tuitionResult.tuition, institutionId, studentId, year
                );
            } catch (e) {
                tuitionRecordResult = {
                    success: false,
                    reason: e && e.message ? e.message : 'Tuition recording threw'
                };
                if (typeof console !== 'undefined' && console.error) {
                    console.error(
                        'education-commands.js: tuition recording failed for ' +
                        'household ' + household.id + ' on enrollment of ' +
                        studentId + ':', e
                    );
                }
            }

            if (!tuitionRecordResult || tuitionRecordResult.success !== true) {
                // Roll back the character-side enrollment and institution roster.
                var withdrawalRollback = null;
                try {
                    withdrawalRollback = _cc('recordEducationWithdrawal')(
                        studentId, institutionId, {
                            reason: 'Enrollment rolled back: tuition payment failed',
                            year: year
                        }
                    );
                } catch (e2) {
                    withdrawalRollback = { success: false, reason: e2.message };
                }
                _state()._updateInstitution(institutionId, { students: previousStudents });
                return _fail(
                    'Tuition payment failed; enrollment rolled back',
                    {
                        tuitionError: tuitionRecordResult && tuitionRecordResult.reason
                            ? tuitionRecordResult.reason
                            : 'Unknown tuition recording failure',
                        characterRollbackSucceeded: !!(
                            withdrawalRollback && withdrawalRollback.success === true
                        )
                    }
                );
            }

            tuitionPaid = tuitionResult.tuition;
            var paidStudents = (students || []).map(function(record) {
                if (record && record.studentId === studentId && !record.graduated) {
                    return Object.assign({}, record, { tuitionPaid: tuitionPaid });
                }
                return record;
            });
            _state()._updateInstitution(institutionId, { students: paidStudents });
        }

        _history().recordStudentEnrolled(institutionId, studentId, year, 'Enrolled');

        return _ok({
            institutionId: institutionId,
            studentId: studentId,
            tuitionPaid: tuitionPaid
        });
    }

    function _graduateStudentMutation(institutionId, studentId, graduationYear, selectedRoleId) {
        if (!institutionId || !studentId) {
            return _fail('institutionId and studentId are required');
        }

        var inst = _state()._getInstitutionCanonical(institutionId);
        if (!inst || !inst.students) return _fail('Institution or students not found');

        var idx = -1;
        for (var i = 0; i < inst.students.length; i++) {
            if (inst.students[i].studentId === studentId) { idx = i; break; }
        }
        if (idx === -1) return _fail('Student not enrolled');
        if (inst.students[idx].graduated) return _fail('Student already graduated');

        var year = graduationYear !== undefined && graduationYear !== null
            ? graduationYear : _getCurrentYear();
        if (!_isValidWorldYear(year)) {
            return _fail('Graduation year must be a valid world year.');
        }

        var studentRecord = inst.students[idx];
        var degree = null;
        if (studentRecord.degreeId && Array.isArray(inst.degrees)) {
            degree = inst.degrees.filter(function (item) { return item.id === studentRecord.degreeId; })[0] || null;
            if (!degree) return _fail('The student is attached to a degree programme that no longer exists.');
        }
        var requiredCredits = null;
        var entryYear = null;
        if (degree) {
            var currentDegreeYear = Number(studentRecord.degreeYear || studentRecord.degreeEntryYear || 1);
            var rawEntryYear = Number(studentRecord.degreeEntryYear);
            entryYear = Number.isInteger(rawEntryYear) && rawEntryYear >= 1 &&
                rawEntryYear <= degree.durationYears ? rawEntryYear : 1;
            requiredCredits = degree.years.reduce(function (sum, yearPlan) {
                if (yearPlan.year < entryYear) return sum;
                return sum + (yearPlan.disciplines || []).reduce(function (credits, item) {
                    return credits + (item.classType === 'optional' ? 0 : Number(item.credits || 0));
                }, 0);
            }, 0);
            var earnedCreditsForGraduation = Number(studentRecord.earnedCredits || 0);
            var degreeEligibility = window.EducationRules.isDegreeGraduationEligible({
                degreeYear: currentDegreeYear,
                durationYears: degree.durationYears,
                earnedCredits: earnedCreditsForGraduation,
                requiredCredits: requiredCredits
            });
            if (!degreeEligibility.eligible) {
                var degreeFailure = degreeEligibility.reason === 'not_final_degree_year'
                    ? 'The student is in degree year ' + currentDegreeYear + ' of ' +
                        degree.durationYears + ' and has not reached the final year.'
                    : (degreeEligibility.reason === 'insufficient_credits'
                        ? 'Degree requirements are not yet complete: the student has earned ' +
                            earnedCreditsForGraduation + ' of ' + requiredCredits + ' required ECTS credits.'
                        : 'The student has an invalid current degree year. Correct it before graduation.');
                return _fail(degreeFailure, {
                    earnedCredits: earnedCreditsForGraduation,
                    requiredCredits: requiredCredits,
                    degreeId: degree.id
                });
            }
        }

        var taughtRoles = degree ? [] : (inst.taughtRoles || []);
        var roleToGrant = null;

        if (taughtRoles.length === 1) {
            roleToGrant = taughtRoles[0];
        } else if (taughtRoles.length > 1) {
            if (!selectedRoleId) {
                return _fail('Role selection required', {
                    availableRoles: taughtRoles.slice()
                });
            }
            if (taughtRoles.indexOf(selectedRoleId) === -1) {
                return _fail('Selected role not taught by this institution', {
                    availableRoles: taughtRoles.slice()
                });
            }
            roleToGrant = selectedRoleId;
        }

        var roleGrantError = null;
        if (roleToGrant) {
            var grantRole = null;
            try {
                grantRole = _requireRoleForWrite(roleToGrant);
            } catch (e) {
                roleGrantError = e && e.message ? e.message : String(e);
            }

            if (!roleGrantError && grantRole) {
                try {
                    var roleResult = _assignRoleToCharacter(studentId, roleToGrant, {
                        skillLevel: 100,
                        primary: false,
                        startYear: inst.students[idx].enrollmentYear,
                        notes: 'Graduated from ' + inst.name,
                        learnedVia: 'institution',
                        institutionId: institutionId
                    });
                    if (!roleResult || roleResult.success !== true) {
                        roleGrantError = (roleResult && roleResult.reason)
                            ? roleResult.reason
                            : 'Role grant did not return an explicit success result';
                    }
                } catch (err) {
                    roleGrantError = err && err.message
                        ? err.message
                        : 'Role grant threw';
                }
            }

            if (roleGrantError) {
                if (typeof console !== 'undefined' &&
                    typeof console.warn === 'function') {
                    var roleName = grantRole && grantRole.name ? grantRole.name : roleToGrant;
                    console.warn(
                        'Role grant failed during graduation: student=' + studentId +
                        ' role=' + roleName +
                        ' reason=' + roleGrantError
                    );
                }
                // Graduation promises this role. Do not graduate or remove
                // the student when that promise could not be fulfilled.
                return _fail('Role grant failed; student remains enrolled: ' +
                    roleGrantError, {
                        studentId: studentId,
                        institutionId: institutionId,
                        roleId: roleToGrant
                    });
            }
        }

        var previousStudents = inst.students.slice();
        var previousGraduates = (inst.graduates || []).slice();
        var students = previousStudents.slice();
        var record = Object.assign({}, students[idx], {
            graduated: true,
            graduationYear: year,
            grantedRole: roleToGrant
        });
        students.splice(idx, 1);

        var graduates = previousGraduates.slice();
        graduates.push({
            studentId: studentId,
            studentName: record.studentName,
            enrollmentYear: record.enrollmentYear,
            graduationYear: year,
            graduated: true,
            grantedRole: roleToGrant,
            degreeId: degree ? degree.id : null,
            degreeName: degree ? degree.name : null,
            qualificationLevel: degree ? degree.qualificationLevel : null,
            qualificationTitle: degree ? degree.qualificationTitle : null,
            qualificationAwarded: degree ? degree.qualificationTitle : null,
            qualificationAwards: degree ? (record.qualificationAwards || []).slice() : [],
            requiredCredits: degree ? requiredCredits : null,
            degreeYear: degree ? record.degreeYear : null,
            degreeEntryYear: degree ? record.degreeEntryYear : null,
            earnedCredits: degree ? (record.earnedCredits || 0) : null,
            tuitionPayments: Array.isArray(record.tuitionPayments)
                ? record.tuitionPayments.map(function (payment) {
                    return Object.assign({}, payment);
                }) : [],
            tuitionPaid: typeof record.tuitionPaid === 'number' && isFinite(record.tuitionPaid)
                ? record.tuitionPaid : 0,
            tuitionWaived: record.tuitionWaived === true,
            // Keep the dated academic ledger when the active student record
            // moves into the graduate archive. Historical progression must
            // remain queryable after graduation.
            progressionHistory: Array.isArray(record.progressionHistory)
                ? record.progressionHistory.map(function (entry) {
                    return Object.assign({}, entry, {
                        skillGains: Array.isArray(entry && entry.skillGains)
                            ? entry.skillGains.map(function (gain) { return Object.assign({}, gain); }) : [],
                        completedDisciplineIds: Array.isArray(entry && entry.completedDisciplineIds)
                            ? entry.completedDisciplineIds.slice() : [],
                        qualificationAwardsEarned: Array.isArray(entry && entry.qualificationAwardsEarned)
                            ? entry.qualificationAwardsEarned.map(function (award) { return Object.assign({}, award); }) : []
                    });
                }) : [],
            completedDisciplineIds: Array.isArray(record.completedDisciplineIds)
                ? record.completedDisciplineIds.slice() : [],
            lastAnnualProcessedYear: record.lastAnnualProcessedYear !== undefined
                ? record.lastAnnualProcessedYear : null
        });

        var institutionUpdate = null;
        try {
            institutionUpdate = _state()._updateInstitution(institutionId, {
                students: students,
                graduates: graduates
            });
        } catch (institutionError) {
            institutionUpdate = null;
        }
        if (!institutionUpdate) {
            var failedGrantRollback = null;
            if (roleToGrant) {
                var roleCommands = _roleCommandsOrNull();
                if (roleCommands && typeof roleCommands.removeRoleFromCharacter === 'function') {
                    try {
                        failedGrantRollback = roleCommands.removeRoleFromCharacter(
                            studentId, roleToGrant
                        );
                    } catch (removeError) {
                        failedGrantRollback = { success: false, reason: removeError.message };
                    }
                }
            }
            return _fail('Failed to update institution graduation records; student remains enrolled.' +
                (roleToGrant && (!failedGrantRollback || failedGrantRollback.success !== true)
                    ? ' The granted role could not be rolled back.'
                    : ''), {
                    studentId: studentId,
                    institutionId: institutionId,
                    roleGranted: !!roleToGrant,
                    roleRollback: failedGrantRollback
                });
        }

        var degreeCurriculum = [];
        if (degree && Array.isArray(degree.years)) {
            degree.years.forEach(function (yearRecord) {
                if (yearRecord && Array.isArray(yearRecord.disciplines)) {
                    degreeCurriculum = degreeCurriculum.concat(yearRecord.disciplines);
                }
            });
        }
        var historyEntry = {
            institutionId: institutionId,
            institutionName: inst.name,
            institutionType: inst.type,
            enrolledYear: record.enrollmentYear,
            graduationYear: year,
            grantedRole: roleToGrant,
            taughtRoles: (inst.taughtRoles || []).slice(),
            curriculum: (degree ? degreeCurriculum : (inst.curriculum || [])).map(function(c) { return c.name; }),
            degreeId: degree ? degree.id : null,
            degreeName: degree ? degree.name : null,
            qualificationLevel: degree ? degree.qualificationLevel : null,
            qualificationTitle: degree ? degree.qualificationTitle : null,
            qualificationAwards: degree ? (record.qualificationAwards || []).slice() : [],
            degreeDurationYears: degree ? degree.durationYears : null,
            degreeEntryYear: degree ? record.degreeEntryYear : null,
            earnedCredits: degree ? (record.earnedCredits || 0) : null,
            requiredCredits: degree ? requiredCredits : null
        };

        var completionResult = _cc('completeEducationGraduation')(
            studentId,
            institutionId,
            { graduationYear: year, grantedRole: roleToGrant,
                degreeId: degree ? degree.id : null,
                degreeName: degree ? degree.name : null,
                qualificationLevel: degree ? degree.qualificationLevel : null,
                qualificationTitle: degree ? degree.qualificationTitle : null,
                qualificationAwarded: degree ? degree.qualificationTitle : null,
                qualificationAwards: degree ? (record.qualificationAwards || []).slice() : [],
                degreeYear: degree ? record.degreeYear : null,
                degreeEntryYear: degree ? record.degreeEntryYear : null,
                earnedCredits: degree ? (record.earnedCredits || 0) : null,
                requiredCredits: degree ? requiredCredits : null },
            historyEntry
        );

        if (!completionResult || completionResult.success !== true) {
            var rollbackErrors = [];
            try {
                var restored = _state()._updateInstitution(institutionId, {
                    students: previousStudents,
                    graduates: previousGraduates
                });
                if (!restored) rollbackErrors.push('institution roster restore failed');
            } catch (restoreError) {
                rollbackErrors.push('institution roster restore threw: ' +
                    (restoreError && restoreError.message ? restoreError.message : 'unknown error'));
            }

            if (roleToGrant) {
                var rollbackRoleCommands = _roleCommandsOrNull();
                if (!rollbackRoleCommands ||
                    typeof rollbackRoleCommands.removeRoleFromCharacter !== 'function') {
                    rollbackErrors.push('RoleCommands.removeRoleFromCharacter is unavailable');
                } else {
                    try {
                        var roleRemoval = rollbackRoleCommands.removeRoleFromCharacter(
                            studentId, roleToGrant
                        );
                        if (!roleRemoval || roleRemoval.success !== true) {
                            rollbackErrors.push(
                                roleRemoval && roleRemoval.reason
                                    ? roleRemoval.reason
                                    : 'granted role removal failed'
                            );
                        }
                    } catch (roleRestoreError) {
                        rollbackErrors.push(
                            roleRestoreError && roleRestoreError.message
                                ? roleRestoreError.message
                                : 'granted role removal threw'
                        );
                    }
                }
            }

            return _fail(
                'Failed to complete graduation on character: ' +
                (completionResult && completionResult.reason
                    ? completionResult.reason
                    : 'unknown error') +
                (rollbackErrors.length
                    ? ' Rollback failed: ' + rollbackErrors.join('; ')
                    : ''),
                {
                    studentId: studentId,
                    institutionId: institutionId,
                    rollbackErrors: rollbackErrors
                }
            );
        }

        // Curriculum proficiency cap. See GRADUATION PROGRESS CAP in the
        // header: individual failures log and continue; the loop does not
        // abort mid-way.
        var graduationCurriculum = degree ? degreeCurriculum : (inst.curriculum || []);
        if (graduationCurriculum.length) {
            var progressUpdates = [];
            var progressKeys = Object.create(null);
            try {
                for (var k = 0; k < graduationCurriculum.length; k++) {
                    var key = _rules().progressKeyFor(graduationCurriculum[k]);
                    if (key && !progressKeys[key]) {
                        progressKeys[key] = true;
                        progressUpdates.push({ key: key, patch: { level: 100 } });
                    }
                }
                var capResult = _cc('updateSubjectProgressBatch')(studentId, progressUpdates);
                if (!capResult || capResult.success !== true) {
                    throw new Error(capResult && capResult.reason
                        ? capResult.reason : 'Subject progress batch was rejected.');
                }
            } catch (capErr) {
                throw new Error('Graduation proficiency cap failed for ' +
                    studentId + ': ' + (capErr && capErr.message ? capErr.message : 'unknown error'));
            }
        }

        // Literacy rises with completed schooling: 15 points per
        // graduated institution, capped at 100. Derive the target from the
        // complete education record set so repeated calls cannot double-award.
        try {
            var educationRecords = _cc('getEducationRecords')(studentId);
            var completedSchools = (educationRecords || []).filter(function (entry) {
                return entry && entry.graduated === true;
            }).length;
            var literacyTarget = Math.min(100, completedSchools * 15);
            var literacyRecord = _cc('getSubjectProgress')(studentId, 'literacy');
            var currentLiteracy = literacyRecord && typeof literacyRecord.level === 'number'
                ? literacyRecord.level : 0;
            var nextLiteracy = Math.max(currentLiteracy, literacyTarget);
            if (nextLiteracy > currentLiteracy) {
                var literacyEnsure = _cc('ensureSubjectProgress')(studentId, 'literacy', {
                    level: 0,
                    lastStudied: year,
                    source: 'institution',
                    type: 'subject'
                });
                if (!literacyEnsure || literacyEnsure.success !== true) {
                    throw new Error(literacyEnsure && literacyEnsure.reason
                        ? literacyEnsure.reason : 'Could not initialise literacy progress');
                }
                var literacyWrite = _cc('updateSubjectProgress')(studentId, 'literacy', {
                    level: nextLiteracy,
                    lastStudied: year
                });
                if (!literacyWrite || literacyWrite.success !== true) {
                    throw new Error(literacyWrite && literacyWrite.reason
                        ? literacyWrite.reason : 'Could not update literacy progress');
                }
            }
            // The existing literacy contract uses 30% as the literate threshold.
            if (nextLiteracy >= 30 && !_cc('isLiterate')(studentId)) {
                var literacyFlag = _cc('setLiterate')(studentId, true);
                if (!literacyFlag || literacyFlag.success !== true) {
                    throw new Error(literacyFlag && literacyFlag.reason
                        ? literacyFlag.reason : 'Could not update literacy status');
                }
            }
        } catch (literacyError) {
            throw new Error('Graduation literacy progression failed: ' +
                (literacyError && literacyError.message ? literacyError.message : 'unknown error'));
        }

        var grantedRoleName = '';
        if (roleToGrant) {
            var displayRole = _getRoleById(roleToGrant);
            grantedRoleName = displayRole ? (displayRole.name || '') : '';
        }
        var graduationWarnings = [];
        var graduationHistoryEvent = null;
        try {
            graduationHistoryEvent = _history().recordStudentGraduated(
                institutionId, studentId, year,
                'Graduated' + (roleToGrant ? ' as ' + grantedRoleName : '')
            );
        } catch (historyError) {
            throw new Error('Graduation Education history write failed: ' +
                (historyError && historyError.message ? historyError.message : 'unknown error'));
        }
        if (!graduationHistoryEvent) {
            throw new Error('Graduation Education history event was not recorded.');
        }

        var reputationResult = null;
        try {
            reputationResult = updateReputation(institutionId, 2);
        } catch (reputationError) {
            throw new Error('Graduation reputation update failed: ' +
                (reputationError && reputationError.message ? reputationError.message : 'unknown error'));
        }
        if (!reputationResult || reputationResult.success !== true) {
            throw new Error('Graduation reputation update failed: ' +
                (reputationResult && reputationResult.reason ? reputationResult.reason : 'unknown failure'));
        }

        return _ok({
            institutionId: institutionId,
            studentId: studentId,
            grantedRole: roleToGrant,
            graduationYear: year,
            roleGrantError: roleGrantError,
            historyRecorded: !!graduationHistoryEvent,
            literacyIncrease: nextLiteracy,
            reputationUpdate: reputationResult,
            warnings: graduationWarnings
        });
    }

    /**
     * Graduation is a cross-domain transaction. The institution roster,
     * character education/history/progress/literacy and any granted role
     * must either commit together or be restored together. Persistence is
     * owned here so callers cannot accidentally save a partial graduation.
     */
    function graduateStudent(institutionId, studentId, graduationYear, selectedRoleId, options) {
        options = options || {};
        var shouldPersist = options.persist !== false;
        var TX = window.CrossDomainTransaction;
        var ES = window.EducationState;
        var CS = window.CharacterState;
        var RC = window.RoleCommands;
        if (!TX || typeof TX.execute !== 'function' ||
            !ES || typeof ES._transactionSnapshotInstitution !== 'function' ||
            typeof ES._transactionRestoreInstitution !== 'function' ||
            typeof ES._transactionFlushNotifications !== 'function' ||
            typeof ES._transactionDiscardNotifications !== 'function' ||
            !CS || typeof CS._transactionSnapshotCharacter !== 'function' ||
            typeof CS._transactionRestoreCharacter !== 'function' ||
            typeof CS._transactionFlushChanges !== 'function' ||
            typeof CS._transactionDiscardChanges !== 'function' ||
            !RC || typeof RC._transactionFlushEvents !== 'function' ||
            typeof RC._transactionDiscardEvents !== 'function') {
            return _fail('Graduation transaction dependencies are unavailable; no changes were made.', {
                transactionCode: 'TRANSACTION_DEPENDENCIES_MISSING'
            });
        }

        var operationResult = null;
        var transaction = TX.execute({
            id: 'education-graduation-' + institutionId + '-' + studentId,
            context: {
                institutionId: institutionId,
                studentId: studentId,
                graduationYear: graduationYear
            },
            participants: [{
                name: 'education-graduation',
                prepare: function () {
                    if (TX.isActive() !== true) {
                        return { success: false, reason: 'Graduation transaction did not activate.' };
                    }
                    return { success: true };
                },
                snapshot: function () {
                    var character = CS._transactionSnapshotCharacter(studentId);
                    var institution = ES._transactionSnapshotInstitution(institutionId);
                    if (!character) throw new Error('Student character snapshot unavailable.');
                    if (!institution) throw new Error('Education institution snapshot unavailable.');
                    return { character: character, institution: institution };
                },
                apply: function () {
                    operationResult = _graduateStudentMutation(
                        institutionId, studentId, graduationYear, selectedRoleId
                    );
                    if (!operationResult || operationResult.success !== true) {
                        return {
                            success: false,
                            reason: operationResult && operationResult.reason
                                ? operationResult.reason
                                : 'Graduation mutation failed.'
                        };
                    }
                    return { success: true };
                },
                rollback: function (snapshot) {
                    var errors = [];
                    var characterRestore = CS._transactionRestoreCharacter(snapshot.character);
                    if (!characterRestore || characterRestore.success !== true) {
                        errors.push(characterRestore && characterRestore.reason ||
                            'Character graduation rollback failed.');
                    }
                    var institutionRestore = ES._transactionRestoreInstitution(snapshot.institution);
                    if (!institutionRestore || institutionRestore.success !== true) {
                        errors.push(institutionRestore && institutionRestore.reason ||
                            'Institution graduation rollback failed.');
                    }
                    ES._transactionDiscardNotifications();
                    CS._transactionDiscardChanges();
                    RC._transactionDiscardEvents();
                    return errors.length
                        ? { success: false, reason: errors.join('; ') }
                        : { success: true };
                },
                afterCommit: function () {
                    ES._transactionFlushNotifications();
                    CS._transactionFlushChanges();
                    RC._transactionFlushEvents();
                }
            }],
            persist: shouldPersist ? function () {
                return _persist();
            } : undefined
        });

        if (!transaction || transaction.success !== true) {
            return _fail(
                'Graduation transaction failed: ' +
                (transaction && transaction.reason
                    ? transaction.reason
                    : transaction && transaction.code
                        ? transaction.code : 'unknown failure'),
                {
                    transactionCode: transaction && transaction.code,
                    rolledBack: transaction && transaction.rolledBack === true,
                    rollbackErrors: transaction && transaction.rollbackErrors || []
                }
            );
        }

        return operationResult || _fail('Graduation transaction committed without a result.');
    }

    function withdrawStudent(institutionId, studentId, reason, requestedWithdrawalYear) {
        if (!institutionId || !studentId) {
            return _fail('institutionId and studentId are required');
        }

        var state = _state();
        var inst = state._getInstitutionCanonical(institutionId);
        if (!inst || !Array.isArray(inst.students)) {
            return _fail('Institution or students not found');
        }

        var idx = -1;
        for (var i = 0; i < inst.students.length; i++) {
            if (inst.students[i].studentId === studentId) {
                idx = i;
                break;
            }
        }
        if (idx === -1) return _fail('Student not enrolled');

        var characterCommands = _characterCommands();
        if (typeof characterCommands.getEducationRecord !== 'function' ||
            typeof characterCommands.restoreEducationRecord !== 'function') {
            return _fail('CharacterCommands education snapshot/restore methods are required');
        }

        var previousEducation = characterCommands.getEducationRecord(
            studentId, institutionId
        );
        if (!previousEducation) {
            return _fail('Character has no matching education record; withdrawal was not applied');
        }

        var previousStudents = inst.students.slice();
        var previousWithdrawals = Array.isArray(inst.withdrawals) ? inst.withdrawals.slice() : [];
        var previousHistory = Array.isArray(inst.history) ? inst.history.slice() : [];
        var withdrawalYear = requestedWithdrawalYear === undefined ||
            requestedWithdrawalYear === null || requestedWithdrawalYear === ''
            ? _getCurrentYear()
            : Number(requestedWithdrawalYear);
        if (!_isValidWorldYear(withdrawalYear)) {
            return _fail('A valid withdrawal year is required');
        }
        var enrolledYear = Number(previousEducation.enrolledYear);
        if (Number.isInteger(enrolledYear) && withdrawalYear < enrolledYear) {
            return _fail('Withdrawal year cannot be earlier than the enrollment year (' + enrolledYear + ')');
        }
        var withdrawalReason = reason || 'Withdrew';
        var characterWrite = null;

        try {
            characterWrite = _cc('recordEducationWithdrawal')(
                studentId, institutionId, {
                    reason: withdrawalReason,
                    year: withdrawalYear
                }
            );
        } catch (characterError) {
            return _fail('Character withdrawal write threw: ' +
                (characterError && characterError.message
                    ? characterError.message
                    : 'unknown error'));
        }

        if (!characterWrite || characterWrite.success !== true) {
            return _fail('Failed to record withdrawal on character: ' +
                (characterWrite && characterWrite.reason
                    ? characterWrite.reason
                    : 'unknown error'));
        }

        var students = previousStudents.slice();
        var withdrawnStudent = Object.assign({}, students[idx], {
            withdrawalEpisodeId: _generateId('edu-withdrawal'),
            withdrawn: true,
            withdrawalYear: withdrawalYear,
            withdrawnYear: withdrawalYear,
            withdrawalReason: withdrawalReason,
            withdrawnReason: withdrawalReason
        });
        students.splice(idx, 1);
        // Keep separate withdrawal episodes. A student may re-enrol and
        // withdraw again; replacing by studentId would erase the earlier
        // episode's tuition ledger and historical boundary.
        var withdrawals = previousWithdrawals.slice();
        withdrawals.push(withdrawnStudent);
        var institutionUpdate = null;
        try {
            institutionUpdate = state._updateInstitution(institutionId, {
                students: students,
                withdrawals: withdrawals
            });
        } catch (institutionError) {
            institutionUpdate = null;
        }

        if (!institutionUpdate) {
            var characterRestore = characterCommands.restoreEducationRecord(
                studentId, institutionId, previousEducation
            );
            return _fail('Failed to update institution roster; character withdrawal was rolled back' +
                (characterRestore && characterRestore.success === true
                    ? '.'
                    : ', but character rollback failed.'), {
                    characterRollback: characterRestore
                });
        }

        var historyEvent = null;
        try {
            historyEvent = _history().recordStudentWithdrew(
                institutionId, studentId, withdrawalYear, withdrawalReason, ''
            );
        } catch (historyError) {
            historyEvent = null;
        }

        if (!historyEvent) {
            var rollbackErrors = [];
            try {
                var rosterRestore = state._updateInstitution(institutionId, {
                    students: previousStudents,
                    withdrawals: previousWithdrawals,
                    history: previousHistory
                });
                if (!rosterRestore) rollbackErrors.push('institution roster/history restore failed');
            } catch (restoreInstitutionError) {
                rollbackErrors.push('institution restore threw: ' +
                    (restoreInstitutionError && restoreInstitutionError.message
                        ? restoreInstitutionError.message
                        : 'unknown error'));
            }

            var restoreCharacter = characterCommands.restoreEducationRecord(
                studentId, institutionId, previousEducation
            );
            if (!restoreCharacter || restoreCharacter.success !== true) {
                rollbackErrors.push(
                    restoreCharacter && restoreCharacter.reason
                        ? restoreCharacter.reason
                        : 'character education restore failed'
                );
            }

            return _fail('Failed to record withdrawal history.' +
                (rollbackErrors.length
                    ? ' Rollback failed: ' + rollbackErrors.join('; ')
                    : ' All changes were rolled back.'), {
                    rollbackErrors: rollbackErrors
                });
        }

        // Preserve the departure on the character's own education timeline.
        // Institution history alone is not enough: the Character Skills tab
        // reads character.educationHistory.
        var withdrawalHistoryEntry = {
            institutionId: institutionId,
            institutionName: inst.name,
            institutionType: inst.type,
            enrolledYear: previousEducation.enrolledYear,
            withdrawalYear: withdrawalYear,
            withdrawnYear: withdrawalYear,
            withdrawnReason: withdrawalReason,
            status: 'withdrawn'
        };
        var characterHistoryWrite = null;
        try {
            characterHistoryWrite = _cc('appendEducationHistory')(
                studentId, withdrawalHistoryEntry
            );
        } catch (characterHistoryError) {
            characterHistoryWrite = null;
        }
        if (!characterHistoryWrite || characterHistoryWrite.success !== true) {
            var historyRollbackErrors = [];
            try {
                var historyRestore = state._updateInstitution(institutionId, {
                    students: previousStudents,
                    withdrawals: previousWithdrawals,
                    history: previousHistory
                });
                if (!historyRestore) historyRollbackErrors.push('institution roster/history restore failed');
            } catch (historyRestoreError) {
                historyRollbackErrors.push('institution restore threw: ' +
                    (historyRestoreError && historyRestoreError.message
                        ? historyRestoreError.message : 'unknown error'));
            }
            var educationRestore = characterCommands.restoreEducationRecord(
                studentId, institutionId, previousEducation
            );
            if (!educationRestore || educationRestore.success !== true) {
                historyRollbackErrors.push('character education restore failed');
            }
            return _fail('Failed to record withdrawal on the character history.' +
                (historyRollbackErrors.length
                    ? ' Rollback failed: ' + historyRollbackErrors.join('; ')
                    : ' All changes were rolled back.'), {
                    rollbackErrors: historyRollbackErrors
                });
        }

        // A backdated withdrawal can invalidate tuition already paid in
        // later years. Reverse each affected year against its original household
        // source key; failures remain visible and do not erase the withdrawal.
        var warnings = [];
        var archivedPayments = Array.isArray(withdrawnStudent.tuitionPayments)
            ? withdrawnStudent.tuitionPayments.slice() : [];
        for (var paymentIndex = 0; paymentIndex < archivedPayments.length; paymentIndex++) {
            var archivedPayment = archivedPayments[paymentIndex];
            var paymentYear = Number(archivedPayment && archivedPayment.year);
            if (!archivedPayment || archivedPayment.status !== 'paid' ||
                !Number.isInteger(paymentYear) || paymentYear <= withdrawalYear) continue;
            var reversal = null;
            try {
                reversal = chargeAnnualTuition(institutionId, studentId, paymentYear, {
                    persist: true,
                    withdrawalEpisodeId: withdrawnStudent.withdrawalEpisodeId
                });
            } catch (tuitionReversalError) {
                reversal = {
                    success: false,
                    reason: tuitionReversalError && tuitionReversalError.message
                        ? tuitionReversalError.message : 'Tuition reversal threw.'
                };
            }
            if (!reversal || reversal.success !== true || reversal.reversed !== true) {
                warnings.push('Tuition for ' + paymentYear +
                    ' could not be reconciled after withdrawal: ' +
                    (reversal && reversal.reason || 'No reversal was confirmed.'));
            }
        }

        // Reputation is secondary to the withdrawal itself. Do not undo a
        // completed withdrawal if reputation bookkeeping fails.
        var reputationResult = null;
        try {
            reputationResult = updateReputation(institutionId, -1);
        } catch (reputationError) {
            reputationResult = null;
        }
        if (!reputationResult || reputationResult.success !== true) {
            warnings.push('Withdrawal succeeded, but institution reputation was not adjusted.');
        }

        return _ok({
            institutionId: institutionId,
            studentId: studentId,
            warnings: warnings
        });
    }

    // =========================================================================
    // 8. LEARNING
    // =========================================================================

    function updateStudentDegree(institutionId, studentId, degreeId, degreeYear) {
        if (!institutionId || !studentId) return _fail('Institution and student are required.');
        var state = _state(), inst = state._getInstitutionCanonical(institutionId);
        if (!inst) return _fail('Institution not found.');
        var degree = null;
        if (degreeId) (inst.degrees || []).some(function (item) { if (item.id === degreeId) { degree = item; return true; } return false; });
        if (degreeId && !degree) return _fail('Degree programme not found.');
        var students = (inst.students || []).slice(), graduates = (inst.graduates || []).slice();
        var roster = students, index = students.findIndex(function (x) { return x && x.studentId === studentId; }), alumni = false;
        if (index < 0) { roster = graduates; index = graduates.findIndex(function (x) { return x && x.studentId === studentId; }); alumni = true; }
        if (index < 0) return _fail('Student or alumnus not found at this institution.');
        var record = window.CharacterCommands.getEducationRecord(studentId, institutionId);
        if (!record) return _fail('Character education record not found.');
        var year = degree ? Number(degreeYear || 1) : null;
        if (degree && (!Number.isInteger(year) || year < 1 || year > degree.durationYears)) return _fail('Degree year must be within the programme duration.');
        var sameDegree = !!(degree && record.degreeId === degree.id);
        var rawEntryYear = sameDegree ? Number(record.degreeEntryYear) : year;
        var entryYear = degree
            ? (Number.isInteger(rawEntryYear) && rawEntryYear >= 1 &&
                rawEntryYear <= degree.durationYears ? rawEntryYear : (sameDegree ? 1 : year))
            : null;
        var required = 0;
        if (degree) (degree.years || []).forEach(function (plan) {
            if (plan.year >= entryYear) (plan.disciplines || []).forEach(function (item) {
                if (item.classType !== 'optional') required += Number(item.credits || 0);
            });
        });
        var details = { degreeId: degree ? degree.id : null, degreeName: degree ? degree.name : null, degreeYear: year,
            degreeEntryYear: entryYear, degreeStartYear: degree ? (sameDegree ? (record.degreeStartYear || record.enrolledYear) : record.enrolledYear) : null,
            qualificationLevel: degree ? degree.qualificationLevel : null, qualificationTitle: degree ? degree.qualificationTitle : null,
            earnedCredits: Number(record.earnedCredits || 0), requiredCredits: degree ? required : 0 };
        var write = window.CharacterCommands.updateEducationDegreeDetails(studentId, institutionId, details);
        if (!write || write.success !== true) return _fail(write && write.reason || 'Could not update character degree record.');
        roster[index] = Object.assign({}, roster[index], details);
        if (!state._updateInstitution(institutionId, alumni ? { graduates: graduates } : { students: students })) return _fail('Institution roster could not be updated.');
        return _ok({ institutionId: institutionId, studentId: studentId, degreeId: details.degreeId, degreeYear: year });
    }

    function updateStudentDates(institutionId, studentId, enrollmentYear, graduationYear) {
        if (!institutionId || !studentId) {
            return _fail('institutionId and studentId are required');
        }
        if (!_isValidWorldYear(enrollmentYear)) {
            return _fail('Enrollment year must be a valid world year.');
        }
        if (graduationYear !== null && graduationYear !== undefined &&
            (!_isValidWorldYear(graduationYear) || graduationYear < enrollmentYear)) {
            return _fail('Graduation year must be a whole number on or after the enrollment year.');
        }

        return _runInstitutionLifecycleTransaction('student-dates', function () {
            var state = _state();
            var inst = state._getInstitutionCanonical(institutionId);
            if (!inst) return _fail('Institution not found.');

            var characterCommands = _characterCommands();
            if (typeof characterCommands.getEducationRecord !== 'function' ||
                typeof characterCommands.updateEducationDates !== 'function') {
                return _fail('CharacterCommands education date APIs are unavailable.');
            }
            var previousEntry = characterCommands.getEducationRecord(studentId, institutionId);
            if (!previousEntry) return _fail('Character education record not found.');

            var students = Array.isArray(inst.students) ? inst.students.slice() : [];
            var graduates = Array.isArray(inst.graduates) ? inst.graduates.slice() : [];
            var studentIndex = -1;
            var graduateIndex = -1;
            for (var i = 0; i < students.length; i++) {
                if (students[i] && students[i].studentId === studentId) {
                    studentIndex = i;
                    break;
                }
            }
            if (studentIndex === -1) {
                for (var g = 0; g < graduates.length; g++) {
                    if (graduates[g] && graduates[g].studentId === studentId) {
                        graduateIndex = g;
                        break;
                    }
                }
            }
            if (studentIndex === -1 && graduateIndex === -1) {
                return _fail('Student is not on this institution roster or alumni record.');
            }

            var isGraduate = graduateIndex !== -1;
            if (isGraduate && (graduationYear === null || graduationYear === undefined)) {
                return _fail('A graduate must have a graduation year.');
            }
            if (!isGraduate && graduationYear !== null && graduationYear !== undefined) {
                return _fail('Only alumni can have a graduation year.');
            }

            if (studentIndex !== -1) {
                students[studentIndex] = Object.assign({}, students[studentIndex], {
                    enrollmentYear: enrollmentYear
                });
            } else {
                graduates[graduateIndex] = Object.assign({}, graduates[graduateIndex], {
                    enrollmentYear: enrollmentYear,
                    graduationYear: graduationYear
                });
            }

            var history = Array.isArray(inst.history) ? inst.history.slice() : [];
            var eventTypes = window.HISTORY_EVENT_TYPES || {};
            var enrolledType = eventTypes.STUDENT_ENROLLED || 'student_enrolled';
            var graduatedType = eventTypes.STUDENT_GRADUATED || 'student_graduated';
            var foundEnrollmentEvent = false;
            var foundGraduationEvent = false;
            for (var h = history.length - 1; h >= 0; h--) {
                var event = history[h];
                if (!event || event.entityId !== studentId) continue;
                if (!foundEnrollmentEvent && event.type === enrolledType) {
                    history[h] = Object.assign({}, event, { year: enrollmentYear });
                    foundEnrollmentEvent = true;
                }
                if (isGraduate && !foundGraduationEvent && event.type === graduatedType) {
                    history[h] = Object.assign({}, event, { year: graduationYear });
                    foundGraduationEvent = true;
                }
                if (foundEnrollmentEvent && (!isGraduate || foundGraduationEvent)) break;
            }

            var characterWrite = characterCommands.updateEducationDates(
                studentId, institutionId, {
                    enrolledYear: enrollmentYear,
                    graduationYear: isGraduate ? graduationYear : null
                }
            );
            if (!characterWrite || characterWrite.success !== true) {
                return _fail('Failed to update character education dates: ' +
                    (characterWrite && characterWrite.reason || 'unknown error'));
            }

            var institutionWrite = state._updateInstitution(institutionId, {
                students: students,
                graduates: graduates,
                history: history
            });
            if (!institutionWrite) {
                return _fail('Failed to update institution education dates.');
            }

            return _ok({
                institutionId: institutionId,
                studentId: studentId,
                enrollmentYear: enrollmentYear,
                graduationYear: isGraduate ? graduationYear : null
            });
        });
    }

    function advanceLearning(characterId, curriculumItem, progress, options) {
        options = options || {};
        if (!characterId) return _fail('characterId is required');
        if (!curriculumItem || !curriculumItem.id || !curriculumItem.type) {
            return _fail('curriculumItem with id and type is required');
        }
        var effectiveYear = options.year !== undefined && options.year !== null
            ? options.year : _getCurrentYear();
        if (!_isValidWorldYear(effectiveYear)) {
            return _fail('A valid year is required to record learning progression.');
        }

        var character = _getCharacterById(characterId);
        if (!character) return _fail('Character not found');
        if (character.isDeceased) return _fail('Character is deceased');

        var key = _rules().progressKeyFor(curriculumItem);

        var ensureResult = _cc('ensureSubjectProgress')(characterId, key, {
            level: 0,
            lastStudied: effectiveYear,
            source: 'institution',
            type: curriculumItem.type,
            roleId: curriculumItem.type === 'role' ? curriculumItem.id : null
        });
        if (!ensureResult || ensureResult.success !== true) {
            return _fail('Failed to ensure subject progress: ' +
                (ensureResult && ensureResult.reason
                    ? ensureResult.reason
                    : 'unknown error'));
        }

        var currentLevel = ensureResult.progress && typeof ensureResult.progress.level === 'number'
            ? ensureResult.progress.level
            : 0;

        var result;
        try {
            result = _rules().calculateLearningResult(currentLevel, progress);
        } catch (e) {
            return _fail(e.message || 'Invalid learning calculation');
        }

        var updResult = _cc('updateSubjectProgress')(characterId, key, {
            level: result.newLevel,
            lastStudied: effectiveYear
        });
        if (!updResult || updResult.success !== true) {
            return _fail('Failed to update subject progress: ' +
                (updResult && updResult.reason
                    ? updResult.reason
                    : 'unknown error'));
        }

        if (curriculumItem.type === 'role' && result.increased > 0) {
            var RC = _roleCommandsOrNull();
            if (!RC || typeof RC.recordCharacterSkillProgress !== 'function') {
                return _fail(
                    'RoleCommands.recordCharacterSkillProgress is required ' +
                    'to record role skill progression for role-type ' +
                    'curriculum item "' + curriculumItem.id + '".'
                );
            }
            var progressResult = RC.recordCharacterSkillProgress(
                characterId, curriculumItem.id, result.newLevel,
                { effectiveYear: effectiveYear }
            );
            if (!progressResult || progressResult.success !== true) {
                return _fail(
                    'Role skill progression failed after subject progress was written: ' +
                    (progressResult && progressResult.reason
                        ? progressResult.reason
                        : 'unknown reason')
                );
            }
        }

        if (curriculumItem.id === _rules().LITERACY_SUBJECT_ID) {
            var wasLiterate = _cc('isLiterate')(characterId);
            var nowLiterate = _rules().isLiterateAtLevel(result.newLevel);
            if (nowLiterate && !wasLiterate) {
                var literacyUpdate = _cc('setLiterate')(characterId, true, {
                    effectiveYear: effectiveYear
                });
                if (!literacyUpdate || literacyUpdate.success !== true) {
                    return _fail('Literacy flag update failed after subject progress was written: ' +
                        (literacyUpdate && literacyUpdate.reason
                            ? literacyUpdate.reason : 'unknown error'));
                }

                // Emit STUDENT_BECAME_LITERATE only if HISTORY_EVENT_TYPES
                // is available. See HISTORY EVENT TYPES in the header.
                var HT = window.HISTORY_EVENT_TYPES;
                if (!HT) {
                    if (typeof console !== 'undefined' && console.warn) {
                        console.warn(
                            'education-commands.js: HISTORY_EVENT_TYPES is not ' +
                            'loaded; skipping STUDENT_BECAME_LITERATE event for ' +
                            'character ' + characterId + '. The literacy flag ' +
                            'write has already succeeded.'
                        );
                    }
                } else {
                    var institutions = _state()._getAllInstitutionsCanonical();
                    for (var i = 0; i < institutions.length; i++) {
                        var inst = institutions[i];
                        if (!inst.students) continue;
                        for (var j = 0; j < inst.students.length; j++) {
                            if (inst.students[j].studentId === characterId &&
                                !inst.students[j].graduated) {
                                _history().addEvent(inst.id, {
                                    type: HT.STUDENT_BECAME_LITERATE,
                                    year: effectiveYear,
                                    entityId: characterId,
                                    entityName: character.name +
                                        (character.surname ? ' ' + character.surname : ''),
                                    details: 'Became literate at ' + inst.name
                                });
                                break;
                            }
                        }
                    }
                }
            }
        }

        return _ok({
            characterId: characterId,
            subjectId: key,
            subjectName: curriculumItem.name,
            oldLevel: result.oldLevel,
            newLevel: result.newLevel,
            increased: result.increased
        });
    }

    // =========================================================================
    // 9. HEADMASTER MANAGEMENT
    // =========================================================================

    function handleCharacterDeath(characterId, year, sourceEventId) {
        var failures = [];
        var deathYear = year === undefined || year === null
            ? _getCurrentYear() : Number(year);
        if (!_isValidWorldYear(deathYear)) {
            return _fail('A valid death year is required.');
        }
        if (sourceEventId !== undefined && sourceEventId !== null &&
            (typeof sourceEventId !== 'string' || !sourceEventId.trim())) {
            return _fail('A non-empty death sourceEventId is required when supplied.');
        }
        sourceEventId = sourceEventId || null;

        function startedByDeathYear(record, field) {
            if (!record) return false;
            if (record[field] === undefined || record[field] === null) {
                // Legacy undated appointments may be closed for a current-year
                // death, but cannot safely be projected into an earlier death.
                return deathYear === _getCurrentYear();
            }
            var startYear = Number(record[field]);
            return Number.isInteger(startYear) && startYear <= deathYear;
        }

        (window.masterData.data.educationalInstitutions || []).forEach(function (inst) {
            if (!inst) return;
            // A character may have been resurrected and appointed again.
            // Only close the appointment that existed in the recorded death
            // year; a later term must survive an earlier death replay.
            if (inst.headmaster && inst.headmaster.characterId === characterId &&
                startedByDeathYear(inst.headmaster, 'startYear')) {
                var ended = endHeadmasterTerm(inst.id, deathYear, 'Died', sourceEventId);
                if (!ended.success) failures.push(ended.reason);
            }
            var activeTeacher = (inst.teachers || []).some(function (teacher) {
                return teacher && teacher.teacherId === characterId &&
                    startedByDeathYear(teacher, 'hiredYear');
            });
            if (activeTeacher) {
                var fired = fireTeacher(inst.id, characterId, 'Died', deathYear, sourceEventId);
                if (!fired.success) failures.push(fired.reason);
            }
        });

        var correctedHistory = [];
        try {
            var history = _history();
            if (!history || typeof history.backdateDeathEventsForCharacter !== 'function') {
                failures.push('Education death-history correction is unavailable.');
            } else {
                var historyResult = history.backdateDeathEventsForCharacter(characterId, deathYear, sourceEventId);
                if (!historyResult || historyResult.success !== true) {
                    failures.push(historyResult && historyResult.reason
                        ? historyResult.reason : 'Education death history could not be corrected.');
                } else {
                    correctedHistory = Array.isArray(historyResult.corrected)
                        ? historyResult.corrected : [];
                }
            }
        } catch (historyError) {
            failures.push(historyError && historyError.message
                ? historyError.message : String(historyError));
        }

        return {
            success: failures.length === 0,
            reason: failures.join('; '),
            correctedHistory: correctedHistory
        };
    }

    function setHeadmaster(institutionId, characterId, title, startYear) {
        if (!institutionId || !characterId) {
            return _fail('institutionId and characterId are required');
        }

        var inst = _state()._getInstitutionCanonical(institutionId);
        if (!inst) return _fail('Institution not found');

        var character = _getCharacterById(characterId);
        if (!character) return _fail('Character not found');
        if (character.isDeceased) return _fail('Character is deceased');

        var year = startYear !== undefined ? startYear : _getCurrentYear();
        var displayTitle = title || 'Headmaster';

        if (inst.headmaster && inst.headmaster.characterId !== characterId) {
            _history().recordHeadmasterEnded(institutionId,
                inst.headmaster.characterId, year - 1, 'Replaced', '');
        }

        _state()._updateInstitution(institutionId, {
            headmaster: {
                characterId: characterId,
                name: character.name,
                title: displayTitle,
                startYear: year
            }
        });

        _history().recordHeadmasterAppointed(
            institutionId, characterId, displayTitle, year, ''
        );

        return _ok({ institutionId: institutionId, characterId: characterId });
    }

    function endHeadmasterTerm(institutionId, endYear, reason, sourceEventId) {
        if (!institutionId) return _fail('institutionId is required');

        var inst = _state()._getInstitutionCanonical(institutionId);
        if (!inst || !inst.headmaster) return _fail('No headmaster to remove');

        var year = endYear !== undefined ? endYear : _getCurrentYear();
        var former = inst.headmaster;

        if (!former.characterId) return _fail('Headmaster record has no characterId.');

        var updated = null;
        try {
            updated = _state()._updateInstitution(institutionId, { headmaster: null });
        } catch (error) {
            return _fail('Headmaster update failed: ' + (error.message || String(error)));
        }
        if (!updated) return _fail('Headmaster update failed.');

        var historyEvent = null;
        try {
            historyEvent = _history().recordHeadmasterEnded(
                institutionId, former.characterId, year, reason || 'Term ended', '', sourceEventId
            );
        } catch (historyError) {
            return _fail('Headmaster history failed: ' +
                (historyError.message || String(historyError)));
        }
        if (!historyEvent) return _fail('Headmaster history could not be recorded.');

        return _ok({
            institutionId: institutionId,
            formerHeadmasterId: former.characterId
        });
    }

    function removeHeadmaster(institutionId) {
        if (!institutionId) return _fail('institutionId is required');
        var inst = _state()._getInstitutionCanonical(institutionId);
        if (!inst) return _fail('Institution not found');
        if (!inst.headmaster) return _fail('No headmaster to remove');
        var formerId = inst.headmaster.characterId || null;
        try {
            var updated = _state()._updateInstitution(institutionId, { headmaster: null });
            if (!updated) return _fail('Headmaster removal failed.');
        } catch (error) {
            return _fail('Headmaster removal failed: ' + (error.message || String(error)));
        }
        return _ok({ institutionId: institutionId, removedHeadmasterId: formerId });
    }

    // =========================================================================
    // 10. TUITION
    // =========================================================================

    function calculateTuition(institutionId, year) {
        var inst = _state()._getInstitutionCanonical(institutionId);
        if (!inst) return _fail('Institution not found');
        return _calculateTuition(inst, year);
    }

    /**
     * Charge one continuing student's tuition for one academic year.
     * The enrolment year is charged by enrollStudent; this operation only
     * charges later years and is idempotent through the student payment ledger.
     */
    function _reverseAnnualTuitionPayment(institution, student, prior, year, reason, options, studentRosterKey) {
        options = options || {};
        if (!institution || !student || !prior ||
            typeof prior.amount !== 'number' || !isFinite(prior.amount) || prior.amount < 0) {
            return _fail('A valid prior tuition payment is required for reversal.');
        }
        if (prior.amount === 0) {
            return { success: true, skipped: true, alreadyReversed: true, amount: 0 };
        }
        if (typeof prior.householdId !== 'string' || !prior.householdId) {
            return _fail('The prior tuition payment has no household recipient; refusing an unsafe refund.');
        }

        var institutionId = institution.id;
        var studentId = student.studentId;
        var y = year;
        var sourceKey = prior.sourceKey ||
            ('annual-tuition:' + institutionId + ':' + studentId + ':' + y);
        var priorPayments = Array.isArray(student.tuitionPayments)
            ? student.tuitionPayments.slice() : [];
        var priorIndex = priorPayments.indexOf(prior);
        if (priorIndex < 0) {
            return _fail('The prior tuition payment could not be located for reversal.');
        }

        var TX = window.CrossDomainTransaction;
        var ES = _state();
        var HS = window.HouseholdState;
        if (!TX || typeof TX.execute !== 'function' ||
            !ES || typeof ES._transactionSnapshotInstitution !== 'function' ||
            typeof ES._transactionRestoreInstitution !== 'function' ||
            !HS || !HS._internal ||
            typeof HS._internal.transactionSnapshotHousehold !== 'function' ||
            typeof HS._internal.transactionRestoreHousehold !== 'function') {
            return _fail('Tuition reversal transaction support is unavailable; no refund was made.');
        }

        var paymentTime = Date.now();
        var transaction = TX.execute({
            id: 'education-annual-tuition-reversal-' + institutionId + '-' + studentId + '-' + y,
            context: {
                institutionId: institutionId,
                studentId: studentId,
                householdId: prior.householdId,
                year: y,
                amount: prior.amount
            },
            participants: [{
                name: 'tuition-household-refund',
                prepare: function () {
                    return { success: true };
                },
                snapshot: function () {
                    var snapshot = HS._internal.transactionSnapshotHousehold(prior.householdId);
                    if (!snapshot) throw new Error('Original tuition household snapshot unavailable.');
                    return snapshot;
                },
                apply: function (context) {
                    var refund = _trackTuitionExpense(
                        context.householdId, 0, context.institutionId,
                        context.studentId, context.year, {
                            skipPersist: true,
                            sourceKey: sourceKey,
                            expectedPriorAmount: prior.amount
                        }
                    );
                    if (!refund || refund.success !== true) {
                        return {
                            success: false,
                            reason: refund && refund.reason || 'Household tuition refund failed.'
                        };
                    }
                    return { success: true };
                },
                rollback: function (snapshot) {
                    var restored = HS._internal.transactionRestoreHousehold(snapshot);
                    if (window.HouseholdCommands &&
                        typeof window.HouseholdCommands._transactionDiscardSideEffects === 'function') {
                        window.HouseholdCommands._transactionDiscardSideEffects();
                    }
                    return restored;
                },
                afterCommit: function () {
                    if (window.HouseholdCommands &&
                        typeof window.HouseholdCommands._transactionFlushSideEffects === 'function') {
                        window.HouseholdCommands._transactionFlushSideEffects();
                    }
                }
            }, {
                name: 'tuition-institution-reversal',
                snapshot: function () {
                    var snapshot = ES._transactionSnapshotInstitution(institutionId);
                    if (!snapshot) throw new Error('Institution tuition snapshot unavailable.');
                    return snapshot;
                },
                apply: function (context) {
                    var replacementPayment = Object.assign({}, prior, {
                        year: context.year,
                        amount: 0,
                        householdId: context.householdId,
                        status: 'reversed',
                        sourceKey: sourceKey,
                        reversedAmount: context.amount,
                        reversedAt: paymentTime,
                        reversalReason: reason || 'No longer tuition-eligible in selected year'
                    });
                    var updatedPayments = priorPayments.slice();
                    updatedPayments[priorIndex] = replacementPayment;
                    var updatedStudent = Object.assign({}, student, {
                        tuitionPayments: updatedPayments,
                        tuitionPaid: Math.max(0, Number(student.tuitionPaid || 0) - context.amount)
                    });
                    var updatedStudents = Array.isArray(institution.students)
                        ? institution.students.slice() : [];
                    var updatedGraduates = Array.isArray(institution.graduates)
                        ? institution.graduates.slice() : [];
                    var updatedWithdrawals = Array.isArray(institution.withdrawals)
                        ? institution.withdrawals.slice() : [];
                    var updatedRoster = studentRosterKey === 'graduates'
                        ? updatedGraduates
                        : (studentRosterKey === 'withdrawals'
                            ? updatedWithdrawals : updatedStudents);
                    var studentIndex = updatedRoster.indexOf(student);
                    if (studentIndex < 0) {
                        var matchingStudentIndexes = [];
                        for (var i = 0; i < updatedRoster.length; i++) {
                            if (updatedRoster[i] && updatedRoster[i].studentId === studentId) {
                                matchingStudentIndexes.push(i);
                            }
                        }
                        if (matchingStudentIndexes.length === 1) {
                            studentIndex = matchingStudentIndexes[0];
                        } else {
                            return {
                                success: false,
                                reason: matchingStudentIndexes.length > 1
                                    ? 'Multiple student episodes exist; refusing to reverse tuition against an ambiguous roster record.'
                                    : 'Student roster changed before tuition reversal.'
                            };
                        }
                    }
                    updatedRoster[studentIndex] = updatedStudent;
                    var updated = ES._updateInstitution(institutionId, {
                        students: updatedStudents,
                        graduates: updatedGraduates,
                        withdrawals: updatedWithdrawals
                    });
                    if (!updated) {
                        return { success: false, reason: 'Institution tuition reversal record could not be saved.' };
                    }
                    return { success: true };
                },
                rollback: function (snapshot) {
                    var restored = ES._transactionRestoreInstitution(snapshot);
                    if (typeof ES._transactionDiscardNotifications === 'function') {
                        ES._transactionDiscardNotifications();
                    }
                    return restored;
                },
                afterCommit: function () {
                    if (typeof ES._transactionFlushNotifications === 'function') {
                        ES._transactionFlushNotifications();
                    }
                }
            }],
            persist: options.persist === false ? undefined : function () {
                return _persist();
            }
        });

        if (!transaction || transaction.success !== true) {
            return _fail(
                transaction && transaction.reason
                    ? transaction.reason : 'Annual tuition reversal failed.',
                {
                    amount: prior.amount,
                    year: y,
                    householdId: prior.householdId,
                    transactionCode: transaction && transaction.code,
                    rolledBack: transaction && transaction.rolledBack === true,
                    rollbackErrors: transaction && transaction.rollbackErrors || [],
                    partial: !!(transaction && transaction.rollbackErrors &&
                        transaction.rollbackErrors.length)
                }
            );
        }

        return {
            success: true,
            reversed: true,
            refundedAmount: prior.amount,
            amount: 0,
            householdId: prior.householdId,
            year: y,
            reason: reason || null
        };
    }

    function chargeAnnualTuition(institutionId, studentId, year, options) {
        options = options || {};
        var inst = _state()._getInstitutionCanonical(institutionId);
        if (!inst) return _fail('Institution not found');
        var y = year === undefined ? _getCurrentYear() : Number(year);
        if (!_isValidWorldYear(y)) return _fail('Invalid academic year');
        var studentRosterKey = 'students';
        var roster = [];
        var index = -1;
        var student = null;

        var archivedRoster = Array.isArray(inst.withdrawals) ? inst.withdrawals : [];
        if (options.withdrawalEpisodeId) {
            roster = archivedRoster.slice();
            studentRosterKey = 'withdrawals';
            for (var wi = 0; wi < roster.length; wi++) {
                if (roster[wi] && roster[wi].studentId === studentId &&
                    roster[wi].withdrawalEpisodeId === options.withdrawalEpisodeId) {
                    index = wi;
                    student = roster[wi];
                    break;
                }
            }
            if (!student) return _fail('The requested withdrawal episode could not be found.');
        } else if (options.graduationYear !== undefined && options.graduationYear !== null) {
            var selectedGraduationYear = Number(options.graduationYear);
            if (!_isValidWorldYear(selectedGraduationYear)) {
                return _fail('A valid graduation year is required to select the archived graduate record.');
            }
            studentRosterKey = 'graduates';
            roster = Array.isArray(inst.graduates) ? inst.graduates.slice() : [];
            var graduateMatches = [];
            for (var gi = 0; gi < roster.length; gi++) {
                if (roster[gi] && roster[gi].studentId === studentId &&
                    roster[gi].graduationYear !== undefined &&
                    roster[gi].graduationYear !== null &&
                    roster[gi].graduationYear !== '' &&
                    Number(roster[gi].graduationYear) === selectedGraduationYear) {
                    graduateMatches.push(gi);
                }
            }
            if (graduateMatches.length > 1) {
                return _fail('Multiple graduate records match this student and graduation year; reconcile the records before retrying.');
            }
            if (graduateMatches.length === 0) {
                return _fail('The requested graduate record could not be found.');
            }
            index = graduateMatches[0];
            student = roster[index];
        } else {
            // Active/re-enrolled students own their current-year outcome. The
            // annual withdrawal-retry path passes an episode ID explicitly so
            // an older archived payment cannot hijack a new enrolment's charge.
            roster = Array.isArray(inst.students) ? inst.students.slice() : [];
            for (var i = 0; i < roster.length; i++) {
                if (roster[i] && roster[i].studentId === studentId) {
                    index = i;
                    student = roster[i];
                    break;
                }
            }
            if (!student) {
                studentRosterKey = 'graduates';
                roster = Array.isArray(inst.graduates) ? inst.graduates.slice() : [];
                for (var gi = 0; gi < roster.length; gi++) {
                    if (roster[gi] && roster[gi].studentId === studentId) {
                        index = gi;
                        student = roster[gi];
                        break;
                    }
                }
            }
            if (!student) {
                var archivedMatches = [];
                for (var ai = 0; ai < archivedRoster.length; ai++) {
                    var archivedEntry = archivedRoster[ai];
                    if (!archivedEntry || archivedEntry.studentId !== studentId) continue;
                    var ownsYearPayment = (archivedEntry.tuitionPayments || []).some(function (payment) {
                        return payment && Number(payment.year) === y && payment.status === 'paid';
                    });
                    if (ownsYearPayment) archivedMatches.push({ entry: archivedEntry, index: ai });
                }
                if (archivedMatches.length > 1) {
                    return _fail('Multiple withdrawn-student tuition records exist for this student and year; reconcile the records before retrying.');
                }
                if (archivedMatches.length === 1) {
                    studentRosterKey = 'withdrawals';
                    roster = archivedRoster.slice();
                    index = archivedMatches[0].index;
                    student = roster[index];
                }
            }
        }
        if (!student) return _fail('Student or alumnus not found');

        var priorPayments = Array.isArray(student.tuitionPayments) ? student.tuitionPayments : [];
        var priorMatches = priorPayments.filter(function (payment) {
            return payment && Number(payment.year) === y && payment.status === 'paid';
        });
        if (priorMatches.length > 1) {
            return _fail('Multiple paid tuition records exist for this student and year; reconcile the records before retrying.');
        }
        var prior = priorMatches.length ? priorMatches[0] : null;
        if (prior && (typeof prior.amount !== 'number' || !isFinite(prior.amount) || prior.amount < 0)) {
            return _fail('The existing tuition payment has an invalid amount; refusing an unsafe correction.');
        }

        if (y <= Number(student.enrollmentYear)) {
            return { success: true, skipped: true, reason: 'Enrolment year tuition is charged at enrolment' };
        }

        if (student.graduated === true || studentRosterKey === 'graduates') {
            var rawGraduationYear = student.graduationYear;
            var graduationYear = Number(rawGraduationYear);
            if (rawGraduationYear === undefined || rawGraduationYear === null || rawGraduationYear === '' ||
                !_isValidWorldYear(graduationYear)) {
                if (prior) return _fail('Graduation year is unknown; refusing to reverse or retain a selected-year tuition payment by guess.');
                return { success: true, skipped: true, reason: 'Graduation year is unknown.' };
            }
            if (graduationYear < y) {
                var graduationReason = 'Student graduated before the selected tuition year';
                return prior
                    ? (options.dryRun === true
                        ? { success: true, preview: true, reversed: true,
                            refundedAmount: prior.amount, amount: 0,
                            householdId: prior.householdId, year: y, reason: graduationReason }
                        : _reverseAnnualTuitionPayment(
                            inst, student, prior, y, graduationReason, options, studentRosterKey
                        ))
                    : { success: true, skipped: true, reason: 'Student graduated before the selected year' };
            }
        }

        if (student.withdrawn === true) {
            var rawWithdrawalYear = student.withdrawalYear;
            var withdrawalYear = Number(rawWithdrawalYear);
            if (rawWithdrawalYear === undefined || rawWithdrawalYear === null || rawWithdrawalYear === '' ||
                !_isValidWorldYear(withdrawalYear)) {
                if (prior) return _fail('Withdrawal year is unknown; refusing to reverse a selected-year tuition payment by guess.');
                return { success: true, skipped: true, reason: 'Withdrawal year is unknown.' };
            }
            if (withdrawalYear < y) {
                var withdrawalReason = 'Student withdrew before the selected tuition year';
                return prior
                    ? (options.dryRun === true
                        ? { success: true, preview: true, reversed: true,
                            refundedAmount: prior.amount, amount: 0,
                            householdId: prior.householdId, year: y, reason: withdrawalReason }
                        : _reverseAnnualTuitionPayment(
                            inst, student, prior, y, withdrawalReason, options, studentRosterKey
                        ))
                    : { success: true, skipped: true, reason: 'Student withdrew before the selected year' };
            }
            if (withdrawalYear === y) {
                return { success: true, skipped: true, alreadyPaid: !!prior,
                    amount: prior ? prior.amount : 0,
                    reason: 'Withdrawal occurred in the selected year; partial-year tuition is not defined.' };
            }
        }

        var historicalCharacter = null;
        if (window.CharacterQueries &&
            typeof window.CharacterQueries.getCharacterAtYear === 'function') {
            try {
                historicalCharacter = window.CharacterQueries.getCharacterAtYear(studentId, y);
            } catch (characterQueryError) {
                historicalCharacter = null;
            }
        }
        if (!historicalCharacter) {
            return _fail('Historical student life-state projection is unavailable; annual tuition eligibility cannot be evaluated safely.', {
                year: y,
                studentId: studentId
            });
        }
        if (historicalCharacter.isDeleted === true) {
            if (prior) {
                return _fail('Student deletion year is unavailable; refusing an unsafe tuition reversal.');
            }
            return { success: true, skipped: true, reason: 'Student was deleted' };
        }
        if (historicalCharacter.isDeceased === true) {
            var rawDeathYear = historicalCharacter.deathYear;
            var deathYear = Number(rawDeathYear);
            if (rawDeathYear === undefined || rawDeathYear === null || rawDeathYear === '' ||
                !_isValidWorldYear(deathYear)) {
                if (prior) return _fail('Death year is unknown; refusing an unsafe tuition reversal.');
                return { success: true, skipped: true, reason: 'Death year is unknown' };
            }
            if (deathYear < y) {
                return prior
                    ? (options.dryRun === true
                        ? { success: true, preview: true, reversed: true,
                            refundedAmount: prior.amount, amount: 0,
                            householdId: prior.householdId, year: y,
                            reason: 'Student died before the selected tuition year' }
                        : _reverseAnnualTuitionPayment(
                            inst, student, prior, y,
                            'Student died before the selected tuition year', options, studentRosterKey
                        ))
                    : { success: true, skipped: true, reason: 'Student died before the selected year' };
            }
            if (deathYear === y) {
                return { success: true, skipped: true, alreadyPaid: !!prior,
                    amount: prior ? prior.amount : 0,
                    reason: 'Death occurred in the selected year; partial-year tuition is not defined.' };
            }
        }

        var tuitionInstitution = inst;
        if (y < Number(_getCurrentYear())) {
            var historicalPolicy = _getTuitionPolicyAtYear(inst, y);
            if (!historicalPolicy) {
                return _fail('Historical tuition policy is unavailable for the selected year; current ownership and waiver settings were not substituted.', {
                    year: y,
                    institutionId: institutionId
                });
            }
            tuitionInstitution = Object.assign({}, inst, historicalPolicy);
        }
        // student.tuitionWaived is a legacy enrollment-time snapshot
        // of institution policy, not a permanent personal waiver.
        // Annual eligibility must follow the dated institution policy
        // resolved above; otherwise a student enrolled while the school
        // was public would remain incorrectly tuition-free after it
        // becomes private.
        var tuitionWaivedInSelectedYear =
            tuitionInstitution.waiveTuition === true ||
            tuitionInstitution.ownershipType === 'public';
        if (tuitionWaivedInSelectedYear) {
            var waiverReason = 'Tuition was waived in the selected year';
            return prior
                ? (options.dryRun === true
                    ? { success: true, preview: true, reversed: true,
                        refundedAmount: prior.amount, amount: 0,
                        householdId: prior.householdId, year: y, reason: waiverReason }
                    : _reverseAnnualTuitionPayment(
                        inst, student, prior, y, waiverReason, options, studentRosterKey
                    ))
                : { success: true, skipped: true, reason: 'Tuition is waived' };
        }

        var tuition = _calculateTuition(tuitionInstitution, y);
        if (!tuition || tuition.success !== true) {
            return _fail(tuition && tuition.reason || 'Tuition calculation failed');
        }
        if (typeof tuition.tuition !== 'number' || !isFinite(tuition.tuition) || tuition.tuition < 0) {
            return _fail('Calculated annual tuition is invalid.');
        }
        if (tuition.tuition === 0) {
            if (prior) {
                var zeroTuitionReason = 'No tuition was due in the selected year';
                return options.dryRun === true
                    ? { success: true, preview: true, reversed: true,
                        refundedAmount: prior.amount, amount: 0,
                        householdId: prior.householdId, year: y, reason: zeroTuitionReason }
                    : _reverseAnnualTuitionPayment(
                        inst, student, prior, y, zeroTuitionReason, options, studentRosterKey
                    );
            }
            return { success: true, skipped: true, reason: 'No tuition due' };
        }
        var character = _getCharacterById(studentId);
        if (!character) return _fail('Student character not found', { amount: tuition.tuition, year: y });
        var historicalTuitionYear = y < Number(_getCurrentYear());
        var household = options.household && options.household.id
            ? options.household
            : ((options.requireHousehold === true || historicalTuitionYear)
                ? null : _getCharacterHousehold(studentId));
        if (!household) {
            if (prior) {
                return _fail('The prior tuition payment exists but the selected-year household recipient is unavailable.', {
                    amount: tuition.tuition, year: y
                });
            }
            if (options.requireHousehold === true || historicalTuitionYear) {
                return _fail('A historical household projection must be supplied for the selected tuition year; current household membership is not a valid substitute.', {
                    amount: tuition.tuition, year: y
                });
            }
            return { success: true, skipped: true, unpaid: true,
                reason: 'Student has no financial household', amount: tuition.tuition };
        }
        if (prior && (!prior.householdId || prior.householdId !== household.id)) {
            return _fail('The prior tuition recipient is missing or differs from the selected-year household; coordinated recipient reconciliation is required before treating this payment as complete.', {
                amount: tuition.tuition, year: y, householdId: household.id
            });
        }
        if (prior && Math.abs(prior.amount - tuition.tuition) < 0.000001) {
            return { success: true, skipped: true, alreadyPaid: true, amount: prior.amount };
        }
        var priorAmount = prior ? prior.amount : 0;
        var additionalDue = tuition.tuition - priorAmount;
        var hasProjectedWealth = typeof options.availableWealth === 'number' &&
            isFinite(options.availableWealth);
        if ((options.requireKnownWealth === true || historicalTuitionYear) && !hasProjectedWealth) {
            return _fail('Historical household wealth is unknown for the selected year; refusing an unsafe tuition affordability decision.', {
                amount: tuition.tuition, year: y, householdId: household.id
            });
        }
        var availableWealth = hasProjectedWealth
            ? options.availableWealth : _getHouseholdWealth(household.id);
        if (additionalDue > 0 && Number(availableWealth) < additionalDue) {
            return { success: true, skipped: true, unpaid: true,
                reason: 'Household cannot afford the tuition increase',
                amount: tuition.tuition, additionalDue: additionalDue,
                availableWealth: Number(availableWealth) || 0,
                householdId: household.id };
        }

        if (options.dryRun === true) {
            return {
                success: true,
                preview: true,
                amount: tuition.tuition,
                priorAmount: priorAmount,
                additionalDue: additionalDue,
                householdId: household.id,
                year: y
            };
        }

        var TX = window.CrossDomainTransaction;
        var ES = _state();
        var HS = window.HouseholdState;
        if (!TX || typeof TX.execute !== 'function' ||
            !ES || typeof ES._transactionSnapshotInstitution !== 'function' ||
            typeof ES._transactionRestoreInstitution !== 'function' ||
            !HS || !HS._internal ||
            typeof HS._internal.transactionSnapshotHousehold !== 'function' ||
            typeof HS._internal.transactionRestoreHousehold !== 'function') {
            return _fail('Tuition transaction support is unavailable; no payment was taken.');
        }

        var householdSnapshot = null;
        var institutionSnapshot = null;
        var paymentTime = Date.now();
        var transaction = TX.execute({
            id: 'education-annual-tuition-' + institutionId + '-' + studentId + '-' + y,
            context: {
                institutionId: institutionId,
                studentId: studentId,
                householdId: household.id,
                year: y,
                amount: tuition.tuition
            },
            participants: [{
                name: 'tuition-household',
                prepare: function () {
                    return { success: true };
                },
                snapshot: function () {
                    householdSnapshot = HS._internal.transactionSnapshotHousehold(household.id);
                    if (!householdSnapshot) throw new Error('Household snapshot unavailable.');
                    return householdSnapshot;
                },
                apply: function (context) {
                    var payment = _trackTuitionExpense(
                        context.householdId, context.amount, context.institutionId,
                        context.studentId, context.year, {
                            skipPersist: true,
                            sourceKey: 'annual-tuition:' + context.institutionId + ':' +
                                context.studentId + ':' + context.year,
                            expectedPriorAmount: prior ? prior.amount : 0
                        }
                    );
                    if (!payment || payment.success !== true) {
                        return { success: false,
                            reason: payment && payment.reason || 'Household tuition debit failed.' };
                    }
                    return { success: true };
                },
                rollback: function (snapshot) {
                    var restored = HS._internal.transactionRestoreHousehold(snapshot);
                    if (window.HouseholdCommands &&
                        typeof window.HouseholdCommands._transactionDiscardSideEffects === 'function') {
                        window.HouseholdCommands._transactionDiscardSideEffects();
                    }
                    return restored;
                },
                afterCommit: function () {
                    if (window.HouseholdCommands &&
                        typeof window.HouseholdCommands._transactionFlushSideEffects === 'function') {
                        window.HouseholdCommands._transactionFlushSideEffects();
                    }
                }
            }, {
                name: 'tuition-institution',
                snapshot: function () {
                    institutionSnapshot = ES._transactionSnapshotInstitution(institutionId);
                    if (!institutionSnapshot) throw new Error('Institution snapshot unavailable.');
                    return institutionSnapshot;
                },
                apply: function (context) {
                    var replacementPayment = {
                        year: context.year,
                        amount: context.amount,
                        householdId: context.householdId,
                        status: 'paid',
                        paidAt: paymentTime,
                        sourceKey: 'annual-tuition:' + context.institutionId + ':' +
                            context.studentId + ':' + context.year
                    };
                    var updatedPayments = priorPayments.slice();
                    if (prior) {
                        var priorIndex = updatedPayments.indexOf(prior);
                        if (priorIndex < 0) {
                            return { success: false, reason: 'Existing tuition payment could not be located for replacement.' };
                        }
                        updatedPayments[priorIndex] = replacementPayment;
                    } else {
                        updatedPayments.push(replacementPayment);
                    }
                    var updatedStudent = Object.assign({}, student, {
                        tuitionPayments: updatedPayments,
                        tuitionPaid: Math.max(0, Number(student.tuitionPaid || 0) -
                            (prior ? prior.amount : 0) + context.amount),
                        tuitionYear: context.year
                    });
                    var updatedRoster = roster.slice();
                    updatedRoster[index] = updatedStudent;
                    var institutionPatch = {};
                    institutionPatch[studentRosterKey] = updatedRoster;
                    var updated = ES._updateInstitution(institutionId, institutionPatch);
                    if (!updated) {
                        return { success: false,
                            reason: 'Student tuition payment record could not be saved.' };
                    }
                    return { success: true };
                },
                rollback: function (snapshot) {
                    var restored = ES._transactionRestoreInstitution(snapshot);
                    if (typeof ES._transactionDiscardNotifications === 'function') {
                        ES._transactionDiscardNotifications();
                    }
                    return restored;
                },
                afterCommit: function () {
                    if (typeof ES._transactionFlushNotifications === 'function') {
                        ES._transactionFlushNotifications();
                    }
                }
            }],
            persist: options.persist === false ? undefined : function () {
                return _persist();
            }
        });

        if (!transaction || transaction.success !== true) {
            return _fail(
                transaction && transaction.reason
                    ? transaction.reason
                    : 'Annual tuition transaction failed.',
                {
                    amount: tuition.tuition,
                    year: y,
                    householdId: household.id,
                    transactionCode: transaction && transaction.code,
                    rolledBack: transaction && transaction.rolledBack === true,
                    rollbackErrors: transaction && transaction.rollbackErrors || [],
                    partial: !!(transaction && transaction.rollbackErrors && transaction.rollbackErrors.length)
                }
            );
        }

        return {
            success: true,
            amount: tuition.tuition,
            householdId: household.id,
            year: y
        };
    }

    function updateTuition(institutionId, newTuition, reason) {
        if (!institutionId) return _fail('institutionId is required');

        var inst = _state()._getInstitutionCanonical(institutionId);
        if (!inst) return _fail('Institution not found');

        if (inst.ownershipType === 'public') {
            return _fail('Public schools have free tuition and cannot set a custom rate');
        }

        if (newTuition === null) {
            var clearedPolicy = _recordTuitionPolicyHistory(inst, { customTuition: null }, _getCurrentYear());
            _state()._updateInstitution(institutionId, { customTuition: null, tuitionPolicyHistory: clearedPolicy });
            return _ok({
                institutionId: institutionId,
                tuition: null,
                mode: 'calculated'
            });
        }

        var bounded = Math.max(0, newTuition);
        var oldAmount = inst.customTuition !== null
            ? inst.customTuition
            : inst.tuitionPerYear;

        var year = _getCurrentYear();
        if (!_hasTuitionHistoryEntry(inst, year, bounded)) {
            var history = (inst.tuitionHistory || []).slice();
            history.push({
                year: year,
                oldAmount: oldAmount,
                newAmount: bounded,
                reason: reason || 'Manual override'
            });
            _state()._updateInstitution(institutionId, {
                customTuition: bounded,
                tuitionHistory: history,
                tuitionPolicyHistory: _recordTuitionPolicyHistory(inst, { customTuition: bounded }, year)
            });
        } else {
            _state()._updateInstitution(institutionId, {
                customTuition: bounded,
                tuitionPolicyHistory: _recordTuitionPolicyHistory(inst, { customTuition: bounded }, year)
            });
        }

        return _ok({
            institutionId: institutionId,
            tuition: bounded,
            mode: 'manual'
        });
    }

    function updateTuitionWaiver(institutionId, waiveTuition, reason) {
        if (!institutionId) return _fail('institutionId is required');

        var inst = _state()._getInstitutionCanonical(institutionId);
        if (!inst) return _fail('Institution not found');

        if (inst.ownershipType === 'public') {
            return _fail('Public schools already have free tuition');
        }

        _state()._updateInstitution(institutionId, {
            waiveTuition: !!waiveTuition,
            tuitionPolicyHistory: _recordTuitionPolicyHistory(inst, { waiveTuition: !!waiveTuition }, _getCurrentYear())
        });
        return _ok({
            institutionId: institutionId,
            waiveTuition: !!waiveTuition
        });
    }

    function getTuitionHistory(institutionId, limit) {
        var inst = _state()._getInstitutionCanonical(institutionId);
        if (!inst || !inst.tuitionHistory) return [];
        var history = inst.tuitionHistory.slice();
        history.sort(function(a, b) { return (b.year || 0) - (a.year || 0); });
        if (limit && limit > 0) history = history.slice(0, limit);
        return history;
    }

    // =========================================================================
    // 11. OWNERSHIP
    // =========================================================================

    function setSchoolOwnership(institutionId, ownershipType, ownerId, ownerType) {
        if (!institutionId) return _fail('institutionId is required');
        if (!ownershipType) return _fail('ownershipType is required');

        var inst = _state()._getInstitutionCanonical(institutionId);
        if (!inst) return _fail('Institution not found');

        var patch = { ownershipType: ownershipType };

        if (ownershipType === 'public') {
            patch.ownerId = null;
            patch.ownerType = null;
            patch.ownerName = null;
            patch.waiveTuition = false;
            patch.customTuition = null;
        } else if (ownershipType === 'private') {
            // Owner is optional. When omitted, retain no owner and keep profit
            // in the institution instead of transferring it to a household.
            if (ownerId) {
                var name = null;
                if (ownerType === 'character') {
                    var c = _getCharacterById(ownerId);
                    if (!c) return _fail('Owner character not found');
                    name = c.name + (c.surname ? ' ' + c.surname : '');
                } else if (ownerType === 'household') {
                    var h = _getHousehold(ownerId);
                    if (!h) return _fail('Owner household not found');
                    name = h.name;
                } else {
                    return _fail('ownerType must be "character" or "household" for private ownership');
                }
                patch.ownerId = ownerId;
                patch.ownerType = ownerType;
                patch.ownerName = name;
            } else {
                patch.ownerId = null;
                patch.ownerType = null;
                patch.ownerName = null;
            }
        } else if (ownershipType === 'religious') {
            var religionId = ownerId || inst.religionId;
            if (!religionId) return _fail('religionId is required for religious ownership');
            var rel = _getReligionById(religionId);
            if (!rel) return _fail('Religion not found');
            patch.ownerId = rel.id;
            patch.ownerType = 'religion';
            patch.ownerName = rel.name;
            patch.religionId = rel.id;
            patch.religionName = rel.name;
            patch.isReligiousSchool = true;
        } else {
            return _fail('Unknown ownershipType: ' + ownershipType);
        }

        patch.tuitionPolicyHistory = _recordTuitionPolicyHistory(inst, patch, _getCurrentYear());
        _state()._updateInstitution(institutionId, patch);
        return _ok({ institutionId: institutionId, ownershipType: ownershipType });
    }

    function setSchoolOwner(institutionId, ownerId, ownerType) {
        if (!institutionId) return _fail('institutionId is required');

        var inst = _state()._getInstitutionCanonical(institutionId);
        if (!inst) return _fail('Institution not found');

        if (inst.ownershipType === 'public') {
            return _fail('Public schools have no owner');
        }

        if (inst.ownershipType === 'religious') {
            var rel = _getReligionById(ownerId);
            if (!rel) return _fail('Religion not found');
            _state()._updateInstitution(institutionId, {
                ownerId: rel.id,
                ownerType: 'religion',
                ownerName: rel.name,
                religionId: rel.id,
                religionName: rel.name,
                isReligiousSchool: true
            });
            return _ok({ institutionId: institutionId });
        }

        if (!ownerId) return _fail('ownerId is required');
        var ownerName = null;
        if (ownerType === 'character') {
            var c = _getCharacterById(ownerId);
            if (!c) return _fail('Owner character not found');
            ownerName = c.name + (c.surname ? ' ' + c.surname : '');
        } else if (ownerType === 'household') {
            var h = _getHousehold(ownerId);
            if (!h) return _fail('Owner household not found');
            ownerName = h.name;
        } else {
            return _fail('ownerType must be "character" or "household"');
        }

        _state()._updateInstitution(institutionId, {
            ownerId: ownerId,
            ownerType: ownerType,
            ownerName: ownerName
        });

        return _ok({ institutionId: institutionId });
    }

    // =========================================================================
    // 12. FINANCE
    // =========================================================================

    function calculatePublicSchoolFunding(institutionId, year) {
        var inst = _state()._getInstitutionCanonical(institutionId);
        if (!inst) return _fail('Institution not found');
        if (inst.ownershipType !== 'public') {
            return _fail('Only public schools receive government funding');
        }

        var y = year !== undefined ? year : _getCurrentYear();
        if (Number(y) !== Number(_getCurrentYear())) {
            return _fail('Historical public-school funding is unavailable until student counts and settlement prosperity have dated source projections.', { year: y });
        }
        var studentCount = (inst.students || []).filter(function(s) {
            return !s.graduated;
        }).length;

        var costPerStudent = 10;
        if (inst.type === 'university') costPerStudent = 20;
        else if (inst.type === 'grand_university') costPerStudent = 25;
        else if (inst.type === 'college') costPerStudent = 15;
        else if (inst.type === 'academy') costPerStudent = 12;
        else if (inst.type === 'town_school') costPerStudent = 8;
        else if (inst.type === 'small_school') costPerStudent = 5;
        else if (inst.type === 'hut_school') costPerStudent = 2;

        var prosperity = _getSettlementProsperity(inst.locationId);
        var prosperityModifier = 0.8 + (prosperity / 100) * 0.4;
        var funding = Math.round(studentCount * costPerStudent * prosperityModifier);

        return _ok({
            institutionId: institutionId,
            year: y,
            funding: funding,
            studentCount: studentCount,
            costPerStudent: costPerStudent,
            prosperityModifier: prosperityModifier
        });
    }

    function applyGovernmentFunding(institutionId, year) {
        var inst = _state()._getInstitutionCanonical(institutionId);
        if (!inst) return _fail('Institution not found');
        if (inst.ownershipType !== 'public') {
            return _fail('Only public schools receive government funding');
        }
        var calc = calculatePublicSchoolFunding(institutionId, year);
        if (!calc.success) return calc;

        var y = calc.year;
        var priorPrivateProfit = (inst.profitHistory || []).filter(function (entry) {
            return entry && Number(entry.year) === Number(y) &&
                Number(entry.profit || 0) !== 0;
        });
        if (priorPrivateProfit.length) {
            return _fail('A private-school profit outcome already exists for this year; coordinated reversal is required before public funding can be posted.', {
                year: y,
                priorProfitRecords: priorPrivateProfit.length
            });
        }
        var funding = calc.funding;
        var history = (inst.governmentFundingHistory || []).slice();
        var matches = history.filter(function(entry) {
            return entry && entry.year === y;
        });
        if (matches.length > 1) {
            return _fail('Multiple public funding records exist for this year; reconcile them before retrying.');
        }
        var prior = matches.length ? matches[0] : null;
        if (prior && prior.locationId && prior.locationId !== inst.locationId) {
            return _fail('The school location changed after public funding was paid; coordinated settlement migration is required.');
        }
        if (prior && Math.abs((Number(prior.amount) || 0) - funding) < 0.000001 &&
            Number(prior.students) === calc.studentCount) {
            return _ok({
                institutionId: institutionId, year: y, funding: prior.amount,
                studentCount: prior.students, alreadyProcessed: true
            });
        }

        var institutionSnapshot = _state()._transactionSnapshotInstitution(institutionId);
        if (!institutionSnapshot) {
            return _fail('Could not snapshot the public institution before funding.');
        }
        var sourceKey = 'annual-public-school-funding:' + institutionId + ':' + y;
        var legacyReasonPrefix = 'Education funding for ' + inst.name;
        var previousFunding = prior ? Number(prior.amount) : 0;
        if (!isFinite(previousFunding) || previousFunding < 0) {
            return _fail('Existing public funding amount is invalid; reconcile the institution history before retrying.');
        }
        var fundingDelta = funding - previousFunding;

        // Move only the difference in treasury wealth. The dated settlement
        // ledger replaces the prior source outcome when the same year is
        // corrected, including events already folded into its opening balance.
        var debitResult;
        try {
            debitResult = _updateSettlementWealth(inst.locationId, -funding,
                'Education funding for ' + inst.name + ' (' + calc.studentCount + ' students)', {
                    year: y,
                    sourceKey: sourceKey,
                    legacyReasonPrefix: legacyReasonPrefix,
                    fallbackDelta: -fundingDelta
                });
        } catch (e) {
            return _fail('Settlement funding debit failed: ' +
                (e && e.message ? e.message : 'unknown error'));
        }
        if (!debitResult || debitResult.success !== true) {
            return _fail('Settlement funding debit failed', {
                settlementResult: debitResult || null
            });
        }

        var replacement = {
            year: y, amount: funding, students: calc.studentCount,
            locationId: inst.locationId, sourceKey: sourceKey
        };
        if (prior) history[history.indexOf(prior)] = replacement;
        else history.push(replacement);
        if (history.length > 40) history = history.slice(-40);
        var updated = _state()._updateInstitution(institutionId, {
            governmentFunding: funding,
            governmentFundingYear: y,
            lastFunded: y,
            governmentFundingHistory: history
        });

        var rollbackFunding = function(reason) {
            try {
                return _updateSettlementWealth(inst.locationId, -previousFunding,
                    reason, {
                        year: y,
                        sourceKey: sourceKey,
                        legacyReasonPrefix: legacyReasonPrefix,
                        fallbackDelta: fundingDelta
                    });
            } catch (rollbackError) {
                return { success: false, reason: rollbackError.message || 'unknown rollback error' };
            }
        };
        if (!updated) {
            var rollbackResult = rollbackFunding(
                'Rollback failed education funding record for ' + inst.name
            );
            if (!rollbackResult || rollbackResult.success !== true) {
                return _fail('Funding record failed and settlement rollback was rejected or could not be confirmed.', {
                    compensationSucceeded: false,
                    compensationResult: rollbackResult || null
                });
            }
            return _fail('Funding record failed; settlement debit was successfully reversed.', {
                compensationSucceeded: true
            });
        }

        var persisted = false;
        try { persisted = _persist() === true; } catch (persistError) { persisted = false; }
        if (!persisted) {
            var institutionRestore = _state()._transactionRestoreInstitution(institutionSnapshot);
            if (!institutionRestore || institutionRestore.success !== true) {
                return _fail('Public funding record persistence failed and institution restoration could not be confirmed.', {
                    partial: true,
                    compensationSucceeded: false,
                    rollbackErrors: [{
                        participant: 'education-institution',
                        reason: institutionRestore && institutionRestore.reason
                            ? institutionRestore.reason : 'Institution restoration failed.'
                    }]
                });
            }
            var fundingCompensation = rollbackFunding(
                'Rollback unpersisted education funding for ' + inst.name
            );
            if (!fundingCompensation || fundingCompensation.success !== true) {
                return _fail('Public funding record persistence failed and settlement compensation was rejected.', {
                    partial: true,
                    compensationSucceeded: false,
                    compensationResult: fundingCompensation || null
                });
            }
            return _fail('Public funding record persistence failed; settlement debit was reversed.', {
                compensationSucceeded: true,
                partial: false
            });
        }

        return _ok({
            institutionId: institutionId, year: y, funding: funding,
            studentCount: calc.studentCount
        });
    }

    function calculatePrivateSchoolProfit(institutionId, year) {
        var inst = _state()._getInstitutionCanonical(institutionId);
        if (!inst) return _fail('Institution not found');
        if (inst.ownershipType !== 'private') {
            return _fail('Only private schools generate profit');
        }

        var y = year !== undefined ? year : _getCurrentYear();
        if (Number(y) !== Number(_getCurrentYear())) {
            return _fail('Historical private-school profit is unavailable until student, staffing, tuition and ownership inputs have dated source projections.', { year: y });
        }
        var tuitionResult = _calculateTuition(inst, y);
        var tuition = tuitionResult.success ? tuitionResult.tuition : 0;
        var students = (inst.students || []).filter(function(s) {
            return !s.graduated;
        }).length;
        var income = tuition * students;

        var teacherCount = inst.teachers ? inst.teachers.length : 0;
        var teacherCost = teacherCount * 15;
        var maintenance = Math.round(students * 2);
        var specializationCost = inst.isSpecialized ? Math.round(students * 1) : 0;
        var expenses = teacherCost + maintenance + specializationCost;
        var profit = income - expenses;

        return _ok({
            institutionId: institutionId,
            year: y,
            tuition: tuition,
            studentCount: students,
            teacherCount: teacherCount,
            income: income,
            expenses: expenses,
            profit: profit,
            breakdown: {
                teacherCost: teacherCost,
                maintenance: maintenance,
                specializationCost: specializationCost
            }
        });
    }

    function processPrivateSchoolProfit(institutionId, year) {
        var inst = _state()._getInstitutionCanonical(institutionId);
        if (!inst) return _fail('Institution not found');
        if (inst.ownershipType !== 'private') return _fail('Only private schools generate profit');
        var calc = calculatePrivateSchoolProfit(institutionId, year);
        if (!calc.success) return calc;

        var priorPublicFunding = (inst.governmentFundingHistory || []).filter(function (entry) {
            return entry && Number(entry.year) === Number(calc.year) &&
                Number(entry.amount || 0) !== 0;
        });
        if (priorPublicFunding.length) {
            return _fail('A public-school funding outcome already exists for this year; coordinated treasury reversal is required before private profit can be posted.', {
                year: calc.year,
                priorFundingRecords: priorPublicFunding.length
            });
        }

        var history = (inst.profitHistory || []).slice();
        var matches = history.filter(function(entry) {
            return entry && entry.year === calc.year;
        });
        if (matches.length > 1) {
            return _fail('Multiple private-school profit records exist for this year; reconcile them before retrying.');
        }
        var prior = matches.length ? matches[0] : null;
        if (prior && prior.householdId && inst.ownerType === 'household' &&
            prior.householdId !== inst.ownerId) {
            return _fail('The school owner household changed after profit was paid; coordinated recipient migration is required.');
        }

        var householdId = null;
        if (inst.ownerId) {
            if (inst.ownerType === 'character') {
                var owner = _getCharacterById(inst.ownerId);
                if (!owner) return _fail('Private school owner character not found');
                var ownerHousehold = _getCharacterHousehold(owner.id);
                if (!ownerHousehold) return _fail('Private school owner has no household');
                householdId = ownerHousehold.id;
            } else if (inst.ownerType === 'household') {
                householdId = inst.ownerId;
            } else {
                return _fail('Unsupported private school owner type');
            }
        }
        if (prior && prior.householdId && householdId && prior.householdId !== householdId) {
            return _fail('The school owner household changed after profit was paid; coordinated recipient migration is required.');
        }
        if (prior && Math.abs((Number(prior.profit) || 0) - calc.profit) < 0.000001 &&
            (prior.householdId || null) === (householdId || null)) {
            return _ok({
                institutionId: institutionId, year: calc.year, profit: prior.profit,
                ownerId: inst.ownerId, ownerType: inst.ownerType, alreadyProcessed: true
            });
        }

        var institutionSnapshot = _state()._transactionSnapshotInstitution(institutionId);
        if (!institutionSnapshot) return _fail('Could not snapshot the private institution before profit processing.');

        var sourceKey = 'annual-school-profit:' + institutionId + ':' + calc.year;
        // If ownership was removed, replace the previous household's annual
        // source outcome with zero instead of leaving an orphaned profit credit.
        var transferHouseholdId = householdId || (prior && prior.householdId) || null;
        var transferAmount = householdId ? calc.profit : 0;
        var previousProfitAmount = prior ? Number(prior.profit) || 0 : 0;
        var transferResult = null;
        if (transferHouseholdId) {
            try {
                if (window.HouseholdEconomy &&
                    typeof window.HouseholdEconomy.receiveSchoolProfit === 'function') {
                    transferResult = window.HouseholdEconomy.receiveSchoolProfit(
                        transferHouseholdId, transferAmount, institutionId, calc.year,
                        { sourceKey: sourceKey }
                    );
                } else {
                    transferResult = _updateHouseholdWealth(
                        transferHouseholdId, transferAmount - previousProfitAmount,
                        'Profit from ' + inst.name
                    );
                }
            } catch (e) {
                return _fail('Private school profit transfer failed: ' +
                    (e && e.message ? e.message : 'unknown error'));
            }
            if (!transferResult || transferResult.success !== true) {
                return _fail('Private school profit transfer failed', {
                    householdResult: transferResult || null
                });
            }
        }

        var replacement = {
            year: calc.year, profit: calc.profit, income: calc.income,
            expenses: calc.expenses, students: calc.studentCount,
            householdId: householdId,
            sourceKey: sourceKey
        };
        if (prior) history[history.indexOf(prior)] = replacement;
        else history.push(replacement);
        if (history.length > 40) history = history.slice(-40);

        var updated = _state()._updateInstitution(institutionId, {
            annualIncome: calc.income, annualExpenses: calc.expenses,
            netProfit: calc.profit, profitHistory: history
        });
        var rollbackOwner = function(reason) {
            if (!transferHouseholdId) return { success: true };
            try {
                if (window.HouseholdEconomy &&
                    typeof window.HouseholdEconomy.receiveSchoolProfit === 'function') {
                    return window.HouseholdEconomy.receiveSchoolProfit(
                        transferHouseholdId, previousProfitAmount, institutionId, calc.year,
                        { sourceKey: sourceKey }
                    );
                }
                return _updateHouseholdWealth(
                    transferHouseholdId, previousProfitAmount - transferAmount, reason
                );
            } catch (rollbackError) {
                return { success: false, reason: rollbackError.message || 'unknown rollback error' };
            }
        };
        if (!updated) {
            var rollbackResult = rollbackOwner('Rollback failed private school profit record for ' + inst.name);
            if (!rollbackResult || rollbackResult.success !== true) {
                return _fail('Profit record failed and household rollback was rejected or could not be confirmed.', {
                    compensationSucceeded: false, compensationResult: rollbackResult || null
                });
            }
            return _fail('Profit record failed; owner transfer was successfully reversed.', {
                compensationSucceeded: true
            });
        }

        var persisted = false;
        try { persisted = _persist() === true; } catch (persistError) { persisted = false; }
        if (!persisted) {
            var institutionRestore = _state()._transactionRestoreInstitution(institutionSnapshot);
            if (!institutionRestore || institutionRestore.success !== true) {
                return _fail('Private school profit persistence failed and institution restoration could not be confirmed.', {
                    partial: true, compensationSucceeded: false,
                    rollbackErrors: [{
                        participant: 'education-institution',
                        reason: institutionRestore && institutionRestore.reason
                            ? institutionRestore.reason : 'Institution restoration failed.'
                    }]
                });
            }
            var compensation = rollbackOwner('Rollback unpersisted private school profit for ' + inst.name);
            if (!compensation || compensation.success !== true) {
                return _fail('Private school profit persistence failed and owner compensation was rejected.', {
                    partial: true, compensationSucceeded: false,
                    compensationResult: compensation || null
                });
            }
            return _fail('Private school profit persistence failed; owner transfer was reversed.', {
                compensationSucceeded: true, partial: false
            });
        }
        return _ok({
            institutionId: institutionId, year: calc.year, profit: calc.profit,
            ownerId: inst.ownerId, ownerType: inst.ownerType
        });
    }

    function processAllSchoolFinances(year) {
        var y = year !== undefined ? year : _getCurrentYear();
        var institutions = _state()._getAllInstitutionsCanonical();

        var publicFunding = [];
        var privateProfits = [];
        var errors = [];
        var totalFunding = 0;
        var totalProfit = 0;

        for (var i = 0; i < institutions.length; i++) {
            var inst = institutions[i];
            try {
                if (inst.ownershipType === 'public') {
                    var fr = applyGovernmentFunding(inst.id, y);
                    if (fr.success) {
                        publicFunding.push({
                            institutionId: inst.id,
                            institutionName: inst.name,
                            funding: fr.funding,
                            students: fr.studentCount
                        });
                        totalFunding += fr.funding;
                    } else {
                        errors.push({
                            institutionId: inst.id,
                            institutionName: inst.name,
                            error: fr.reason,
                            partial: fr.partial === true,
                            compensationSucceeded: fr.compensationSucceeded,
                            rollbackErrors: fr.rollbackErrors || []
                        });
                    }
                } else if (inst.ownershipType === 'private') {
                    var pr = processPrivateSchoolProfit(inst.id, y);
                    if (pr.success) {
                        privateProfits.push({
                            institutionId: inst.id,
                            institutionName: inst.name,
                            profit: pr.profit,
                            ownerId: pr.ownerId,
                            ownerType: pr.ownerType
                        });
                        totalProfit += pr.profit;
                    } else {
                        errors.push({
                            institutionId: inst.id,
                            institutionName: inst.name,
                            error: pr.reason,
                            partial: pr.partial === true,
                            compensationSucceeded: pr.compensationSucceeded,
                            rollbackErrors: pr.rollbackErrors || []
                        });
                    }
                }
            } catch (e) {
                errors.push({
                    institutionId: inst.id,
                    institutionName: inst.name,
                    error: e.message || 'Unknown error',
                    partial: true,
                    compensationSucceeded: false
                });
            }
        }

        return _ok({
            year: y,
            publicFunding: publicFunding,
            privateProfits: privateProfits,
            errors: errors,
            totalFunding: totalFunding,
            totalProfit: totalProfit
        });
    }

    // =========================================================================
    // 13. SETTLEMENT BUDGET
    // =========================================================================

    function receiveSettlementBudget(locationId, amount, year, options) {
        options = options || {};
        if (!locationId) return _fail('locationId is required');

        var y = year !== undefined ? year : _getCurrentYear();
        var totalBudget = amount || 0;
        if (typeof totalBudget !== 'number' || !Number.isFinite(totalBudget) || totalBudget < 0) {
            return _fail('Settlement education budget must be a finite, non-negative number.');
        }

        var ES = _state();
        var institutions = ES.getInstitutionsByLocation(locationId);

        if (institutions.length === 0) {
            return _ok({
                locationId: locationId,
                year: y,
                institutions: 0,
                total: totalBudget,
                message: 'No institutions to fund'
            });
        }

        var TX = window.CrossDomainTransaction;
        if (!TX || typeof TX.execute !== 'function' ||
            typeof ES._transactionSnapshotInstitutionState !== 'function' ||
            typeof ES._transactionRestoreInstitutionState !== 'function' ||
            typeof ES._transactionDiscardNotifications !== 'function' ||
            typeof ES._transactionFlushNotifications !== 'function') {
            return _fail('Education transaction support is unavailable; no settlement budget was allocated.');
        }

        var perInstitution = totalBudget / institutions.length;
        var transaction = TX.execute({
            id: 'education-settlement-budget-' + locationId + '-' + y,
            context: {
                locationId: locationId,
                year: y,
                institutionIds: institutions.map(function (institution) { return institution.id; })
            },
            participants: [{
                name: 'education-settlement-budget',
                prepare: function () {
                    if (!ES.isHydrated || ES.isHydrated() !== true) {
                        return { success: false, reason: 'Education state is not hydrated.' };
                    }
                    return { success: true };
                },
                snapshot: function () {
                    return ES._transactionSnapshotInstitutionState();
                },
                apply: function (context) {
                    for (var i = 0; i < context.institutionIds.length; i++) {
                        var updated = ES._updateInstitution(context.institutionIds[i], {
                            governmentFunding: perInstitution,
                            governmentFundingYear: y,
                            lastFunded: y
                        });
                        if (!updated) {
                            return {
                                success: false,
                                reason: 'Could not allocate settlement education budget to institution ' +
                                    context.institutionIds[i] + '.'
                            };
                        }
                    }
                    return { success: true };
                },
                rollback: function (snapshot) {
                    var restored = ES._transactionRestoreInstitutionState(snapshot);
                    ES._transactionDiscardNotifications();
                    if (!restored || restored.success !== true) {
                        return {
                            success: false,
                            reason: restored && restored.reason
                                ? restored.reason
                                : 'Education institution state could not be restored.'
                        };
                    }
                    return { success: true };
                },
                afterCommit: function () {
                    ES._transactionFlushNotifications();
                }
            }],
            persist: options.persist === false ? undefined : function () {
                return _persist();
            }
        });

        if (!transaction || transaction.success !== true) {
            return _fail(
                transaction && transaction.reason
                    ? transaction.reason
                    : 'Settlement education budget transaction failed.',
                {
                    transactionCode: transaction && transaction.code,
                    rolledBack: transaction && transaction.rolledBack === true,
                    rollbackErrors: transaction && transaction.rollbackErrors || []
                }
            );
        }

        return _ok({
            locationId: locationId,
            year: y,
            institutions: institutions.length,
            total: totalBudget,
            perInstitution: perInstitution,
            transactionId: transaction.transactionId,
            notificationErrors: transaction.notificationErrors || []
        });
    }

    function getSettlementFundingSummary(locationId, year) {
        if (!locationId) return _fail('locationId is required');
        var y = year !== undefined ? year : _getCurrentYear();
        var institutions = _state().getInstitutionsByLocation(locationId);

        var total = 0;
        var details = [];
        for (var i = 0; i < institutions.length; i++) {
            var inst = institutions[i];
            var funding = inst.governmentFunding || 0;
            var fundingYear = inst.governmentFundingYear || 0;
            if (fundingYear === y || year === undefined) {
                total += funding;
                details.push({
                    institutionId: inst.id,
                    institutionName: inst.name,
                    funding: funding,
                    year: fundingYear
                });
            }
        }

        return _ok({
            locationId: locationId,
            year: y,
            total: total,
            institutions: details,
            count: details.length
        });
    }

    // =========================================================================
    // 14. DEMOLISH / REBUILD
    // =========================================================================

    function _demolishInstitutionWithinTransaction(institutionId, reason, year, options) {
        options = options || {};
        if (!institutionId) return _fail('institutionId is required');

        var inst = _state()._getInstitutionCanonical(institutionId);
        if (!inst) return _fail('Institution not found');
        if (inst.status === 'demolished') return _fail('Already demolished');

        var demolishYear = year !== undefined ? year : _getCurrentYear();
        var demolishReason = reason || 'Demolished';
        var removeStudents = options.removeStudents !== false;
        var removeTeachers = options.removeTeachers !== false;
        var original = {};
        Object.keys(inst).forEach(function (key) {
            original[key] = Array.isArray(inst[key])
                ? inst[key].map(function (entry) {
                    return entry && typeof entry === 'object'
                        ? Object.assign({}, entry) : entry;
                })
                : (inst[key] && typeof inst[key] === 'object'
                    ? Object.assign({}, inst[key]) : inst[key]);
        });

        var record = {
            institutionId: inst.id,
            institutionName: inst.name,
            type: inst.type,
            typeName: inst.typeName,
            locationId: inst.locationId,
            locationName: inst.locationName,
            demolishedYear: demolishYear,
            demolishedReason: demolishReason,
            destroyedBy: options.destroyedBy || 'manual',
            disasterId: options.disasterId || null,
            previousReputation: inst.reputation !== undefined ? inst.reputation : 50,
            previousStudents: (inst.students || []).length,
            previousTeachers: (inst.teachers || []).length,
            previousMaxStudents: inst.maxStudents || 0,
            headmasterId: inst.headmaster ? inst.headmaster.characterId : null,
            headmasterName: inst.headmaster ? inst.headmaster.name : null,
            ownershipType: inst.ownershipType,
            ownerId: inst.ownerId,
            ownerName: inst.ownerName,
            religionId: inst.religionId,
            religionName: inst.religionName,
            timestamp: Date.now()
        };

        var removedStudents = 0;
        if (removeStudents) {
            var students = (inst.students || []).slice();
            for (var i = 0; i < students.length; i++) {
                if (students[i] && !students[i].graduated) {
                    var studentResult = withdrawStudent(
                        institutionId, students[i].studentId, 'Institution demolished'
                    );
                    if (!studentResult || studentResult.success !== true) {
                        return _fail(
                            'Demolition stopped while withdrawing student ' +
                            students[i].studentId + ': ' +
                            (studentResult && (studentResult.reason || studentResult.error) || 'unknown failure'),
                            { institutionRetained: true, partialCleanup: true }
                        );
                    }
                    removedStudents++;
                }
            }
        }

        var removedTeachers = 0;
        if (removeTeachers) {
            var teachers = (inst.teachers || []).slice();
            for (var j = 0; j < teachers.length; j++) {
                if (!teachers[j] || !teachers[j].teacherId) {
                    return _fail('Demolition stopped: invalid teacher entry', {
                        institutionRetained: true, partialCleanup: true
                    });
                }
                var teacherResult = fireTeacher(
                    institutionId, teachers[j].teacherId, 'Institution demolished'
                );
                if (!teacherResult || teacherResult.success !== true) {
                    return _fail(
                        'Demolition stopped while removing teacher ' +
                        teachers[j].teacherId + ': ' +
                        (teacherResult && (teacherResult.reason || teacherResult.error) || 'unknown failure'),
                        { institutionRetained: true, partialCleanup: true }
                    );
                }
                removedTeachers++;
            }
        }

        var current = _state()._getInstitutionCanonical(institutionId);
        if (current && current.headmaster) {
            var headmasterResult = endHeadmasterTerm(
                institutionId, demolishYear, 'Institution demolished'
            );
            if (!headmasterResult || headmasterResult.success !== true) {
                return _fail('Demolition stopped: headmaster term could not be ended', {
                    institutionRetained: true, partialCleanup: true
                });
            }
        }

        var patch = {
            status: 'demolished',
            demolishedAt: demolishYear,
            demolishedReason: demolishReason,
            destroyedBy: options.destroyedBy || 'manual',
            disasterId: options.disasterId || null,
            demolishedRecord: record,
            reputation: Math.max(0, (current.reputation || 50) - 30),
            maxStudents: 0
        };
        if (removeStudents) patch.students = [];
        if (removeTeachers) patch.teachers = [];
        patch.headmaster = null;

        var updated = _state()._updateInstitution(institutionId, patch);
        if (!updated) {
            _state()._updateInstitution(institutionId, original);
            return _fail('Institution demolition state update failed; original institution fields restored', {
                partialCleanup: removedStudents > 0 || removedTeachers > 0
            });
        }

        var event = _history().addEvent(institutionId, {
            type: window.HISTORY_EVENT_TYPES.INSTITUTION_DEMOLISHED,
            year: demolishYear,
            details: 'Demolished: ' + demolishReason,
            reason: demolishReason,
            metadata: {
                destroyedBy: options.destroyedBy || 'manual',
                disasterId: options.disasterId || null
            }
        });
        if (!event) {
            _state()._updateInstitution(institutionId, original);
            return _fail('Demolition history could not be recorded; institution fields restored', {
                partialCleanup: removedStudents > 0 || removedTeachers > 0
            });
        }

        return _ok({
            institutionId: institutionId,
            demolitionRecord: record,
            removedStudents: removedStudents,
            removedTeachers: removedTeachers,
            retainedStudents: removeStudents ? 0 : (original.students || []).length,
            retainedTeachers: removeTeachers ? 0 : (original.teachers || []).length
        });
    }

    function rebuildInstitution(institutionId, rebuildYear, options) {
        options = options || {};
        if (!institutionId) return _fail('institutionId is required');

        var inst = _state()._getInstitutionCanonical(institutionId);
        if (!inst) return _fail('Institution not found');
        if (inst.status !== 'demolished') return _fail('Institution is not demolished');

        var record = inst.demolishedRecord;
        if (!record) return _fail('No demolition record');

        var y = rebuildYear !== undefined ? rebuildYear : _getCurrentYear();

        var TYPES = window.INSTITUTION_TYPES;
        var typeDef = null;
        for (var k in TYPES) {
            if (TYPES[k].id === inst.type) { typeDef = TYPES[k]; break; }
        }
        var maxStudents = options.maxStudents
            || (typeDef ? typeDef.maxStudents : 30);

        var previousReputation = record.previousReputation || 50;
        var newReputation = options.initialReputation !== undefined
            ? options.initialReputation
            : Math.max(20, Math.floor(previousReputation / 2));

        _state()._updateInstitution(institutionId, {
            status: 'active',
            demolishedAt: null,
            demolishedReason: null,
            destroyedBy: null,
            disasterId: null,
            demolishedRecord: null,
            reputation: newReputation,
            maxStudents: maxStudents,
            students: [],
            teachers: [],
            headmaster: null
        });

        _history().addEvent(institutionId, {
            type: window.HISTORY_EVENT_TYPES.INSTITUTION_REBUILT,
            year: y,
            details: 'Rebuilt',
            reason: options.reason || '',
            previousValue: previousReputation,
            newValue: newReputation,
            metadata: {
                maxStudents: maxStudents
            }
        });

        return _ok({ institutionId: institutionId, rebuiltAt: y });
    }

    function getDemolishedInstitutions(options) {
        options = options || {};
        var all = _state()._getAllInstitutionsCanonical();
        var out = [];

        for (var i = 0; i < all.length; i++) {
            var inst = all[i];
            if (inst.status !== 'demolished') continue;
            if (options.locationId && inst.locationId !== options.locationId) continue;
            if (options.destroyedBy && inst.destroyedBy !== options.destroyedBy) continue;
            if (options.type &&
                inst.type !== options.type &&
                inst.typeName !== options.type) continue;
            out.push(inst);
        }

        return out;
    }

    function getInstitutionDemolitionStats(locationId) {
        var demolished = getDemolishedInstitutions({ locationId: locationId });

        var stats = {
            totalDemolished: demolished.length,
            byDestroyedBy: {},
            byType: {},
            totalReputationLost: 0,
            totalStudentsLost: 0,
            totalTeachersLost: 0,
            recentDemolitions: []
        };

        for (var i = 0; i < demolished.length; i++) {
            var inst = demolished[i];
            var rec = inst.demolishedRecord;

            var by = inst.destroyedBy || 'unknown';
            stats.byDestroyedBy[by] = (stats.byDestroyedBy[by] || 0) + 1;

            var type = inst.typeName || inst.type || 'unknown';
            stats.byType[type] = (stats.byType[type] || 0) + 1;

            if (rec) {
                stats.totalReputationLost += rec.previousReputation || 0;
                stats.totalStudentsLost += rec.previousStudents || 0;
                stats.totalTeachersLost += rec.previousTeachers || 0;
            }

            if (stats.recentDemolitions.length < 5) {
                stats.recentDemolitions.push({
                    name: inst.name,
                    type: inst.typeName || inst.type,
                    destroyedAt: inst.demolishedAt,
                    destroyedBy: inst.destroyedBy,
                    reason: inst.demolishedReason
                });
            }
        }

        stats.recentDemolitions.sort(function(a, b) {
            return (b.destroyedAt || 0) - (a.destroyedAt || 0);
        });

        return stats;
    }

    // =========================================================================
    // 15. PERSISTENCE BOUNDARY
    // =========================================================================

    function persist() {
        return _persist();
    }

    // =========================================================================
    // 16. EXPORTS
    // =========================================================================

    function _runInstitutionLifecycleTransaction(label, operation) {
        var ES = _state();
        var CS = window.CharacterState;
        var TX = window.CrossDomainTransaction;
        if (!TX || typeof TX.execute !== 'function' ||
            typeof ES._transactionSnapshotInstitutionState !== 'function' ||
            typeof ES._transactionRestoreInstitutionState !== 'function' ||
            !CS || typeof CS._transactionSnapshotEducationFields !== 'function' ||
            typeof CS._transactionRestoreEducationFields !== 'function' ||
            typeof ES._transactionFlushNotifications !== 'function' ||
            typeof ES._transactionDiscardNotifications !== 'function' ||
            typeof CS._transactionFlushChanges !== 'function' ||
            typeof CS._transactionDiscardChanges !== 'function') {
            return _fail('Institution lifecycle transaction dependencies are unavailable; no changes were made.');
        }

        var result = null;
        var transaction = TX.execute({
            id: 'education-' + label + '-' + Date.now(),
            context: { operation: label },
            persist: function () {
                if (typeof window.saveMasterData !== 'function') {
                    return { success: false, reason: 'saveMasterData is unavailable.' };
                }
                try {
                    if (window.saveMasterData() === true) return { success: true };
                    var saveError = typeof window.getLastSaveError === 'function'
                        ? window.getLastSaveError()
                        : null;
                    return {
                        success: false,
                        reason: saveError && saveError.message
                            ? saveError.message
                            : 'saveMasterData returned false.'
                    };
                } catch (error) {
                    return { success: false, reason: error && error.message
                        ? error.message : 'saveMasterData threw.' };
                }
            },
            participants: [{
                name: 'education-institution-lifecycle',
                prepare: function () {
                    if (!ES.isHydrated || ES.isHydrated() !== true) {
                        return { success: false, reason: 'Education state is not hydrated.' };
                    }
                    return { success: true };
                },
                snapshot: function () {
                    return {
                        institutions: ES._transactionSnapshotInstitutionState(),
                        characters: CS._transactionSnapshotEducationFields()
                    };
                },
                apply: function () {
                    result = operation();
                    return result && result.success === true
                        ? { success: true }
                        : { success: false, reason: result && (result.reason || result.error)
                            ? (result.reason || result.error)
                            : 'Institution lifecycle operation failed.' };
                },
                rollback: function (snapshot) {
                    var errors = [];
                    var characterRestore = CS._transactionRestoreEducationFields(snapshot.characters);
                    if (!characterRestore || characterRestore.success !== true) {
                        errors.push(characterRestore && characterRestore.reason || 'Character education restore failed.');
                    }
                    var educationRestore = ES._transactionRestoreInstitutionState(snapshot.institutions);
                    if (!educationRestore || educationRestore.success !== true) {
                        errors.push(educationRestore && educationRestore.reason || 'Education institution restore failed.');
                    }
                    ES._transactionDiscardNotifications();
                    CS._transactionDiscardChanges();
                    return errors.length
                        ? { success: false, reason: errors.join(' | ') }
                        : { success: true };
                },
                afterCommit: function () {
                    ES._transactionFlushNotifications();
                    CS._transactionFlushChanges();
                }
            }]
        });

        if (!transaction || transaction.success !== true) {
            return _fail(
                (transaction && transaction.reason) || 'Institution lifecycle transaction failed.',
                {
                    transactionCode: transaction && transaction.code,
                    rolledBack: transaction && transaction.rolledBack === true,
                    rollbackErrors: transaction && transaction.rollbackErrors || [],
                    institutionResult: result
                }
            );
        }
        return result || _ok({ transactionId: transaction.transactionId });
    }

    function deleteInstitution(institutionId, cascade) {
        if (!institutionId) return _fail('institutionId is required');
        return _runInstitutionLifecycleTransaction('delete', function () {
            return _deleteInstitutionWithinTransaction(institutionId, cascade);
        });
    }

    function demolishInstitution(institutionId, reason, year, options) {
        if (!institutionId) return _fail('institutionId is required');
        return _runInstitutionLifecycleTransaction('demolish', function () {
            return _demolishInstitutionWithinTransaction(institutionId, reason, year, options);
        });
    }

    if (typeof window.registerDeathHandler === 'function') {
        window.registerDeathHandler(function (characterId, info) {
            return handleCharacterDeath(characterId, info && info.deathYear, info && info.sourceEventId);
        });
    }

    window.EducationCommands = {
        // Institution CRUD
        createInstitution: createInstitution,
        reconcileSettlementSchools: reconcileSettlementSchools,
        createReligiousSchool: createReligiousSchool,
        updateInstitution: updateInstitution,
        deleteInstitution: deleteInstitution,
        updateReputation: updateReputation,

        // Teachers
        hireTeacher: hireTeacher,
        fireTeacher: fireTeacher,

        // Students
        enrollStudent: enrollStudent,
        updateStudentDates: updateStudentDates,
        updateStudentDegree: updateStudentDegree,
        graduateStudent: graduateStudent,
        withdrawStudent: withdrawStudent,

        // Learning
        advanceLearning: advanceLearning,

        // Headmaster
        setHeadmaster: setHeadmaster,
        handleCharacterDeath: handleCharacterDeath,
        endHeadmasterTerm: endHeadmasterTerm,
        removeHeadmaster: removeHeadmaster,

        // Tuition
        calculateTuition: calculateTuition,
        chargeAnnualTuition: chargeAnnualTuition,
        updateTuition: updateTuition,
        updateTuitionWaiver: updateTuitionWaiver,
        getTuitionHistory: getTuitionHistory,

        // Ownership
        setSchoolOwnership: setSchoolOwnership,
        setSchoolOwner: setSchoolOwner,

        // Finance
        calculatePublicSchoolFunding: calculatePublicSchoolFunding,
        applyGovernmentFunding: applyGovernmentFunding,
        calculatePrivateSchoolProfit: calculatePrivateSchoolProfit,
        processPrivateSchoolProfit: processPrivateSchoolProfit,
        processAllSchoolFinances: processAllSchoolFinances,

        // Settlement budget
        receiveSettlementBudget: receiveSettlementBudget,
        getSettlementFundingSummary: getSettlementFundingSummary,

        // Demolish / rebuild
        demolishInstitution: demolishInstitution,
        rebuildInstitution: rebuildInstitution,
        getDemolishedInstitutions: getDemolishedInstitutions,
        getInstitutionDemolitionStats: getInstitutionDemolitionStats,

        // Persistence boundary
        persist: persist
    };

    if (typeof module !== 'undefined' && module.exports) {
        module.exports = window.EducationCommands;
    }
})();
