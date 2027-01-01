/**
 * =============================================================================
 * STILL WATERS - RELATIONSHIP INTEGRATIONS (relationship-integrations.js)
 * =============================================================================
 *
 * LOCATION: js/relationships/relationship-integrations.js
 *
 * Cross-domain wiring owned by the relationship domain.
 *
 * The relationship domain is composed of many pieces; this file is the
 * single place where it exposes lifecycle hooks that other domains
 * call. It contains no policy of its own: every function delegates to
 * the appropriate domain command or query.
 *
 * DISPATCH MODEL
 *
 *   This module registers death and hard-delete handlers through
 *   window.registerDeathHandler and window.registerDeleteHandler.
 *   CharacterLifecycle and CharacterDeletionCommands invoke those
 *   registered handlers. The former direct-dispatch path was removed
 *   from CharacterLifecycle to prevent duplicate execution.
 *
 *   Registration is therefore the active integration path. If either
 *   registration function is absent, this module logs a warning and
 *   that lifecycle cleanup is not wired.

 * Owns:
 *   - death termination: end every active relationship for a deceased
 *     character, across romance, friendship, rivalry, and professional
 *   - hard-delete cleanup: remove every relationship record that
 *     references a deleted character
 *   - partnership projections available for cross-domain consumers
 *     (see PARTNERSHIP PROJECTIONS below)
 *   - annual affair discovery pass over the whole population, for
 *     callers that want a single entry point
 *   - annual lifecycle aggregate covering jealousy and affair discovery
 *   - registration of the death and delete handlers with the
 *     character subsystem (Phase 3.13)
 *
 * Does NOT own:
 *   - state access (goes through commands and queries)
 *   - policy
 *   - persistence (markDataDirty happens in RelationshipState)
 *   - randomness (the annual affair pass uses window.Random)
 *
 * APPRENTICESHIP CLEANUP
 *
 *   Apprenticeship lifecycle — creation, progression, completion,
 *   termination — is owned by ApprenticeshipCommands, not
 *   ProfessionalCommands. ProfessionalCommands owns the professional
 *   EDGE primitive; it uses createEdge / endEdge internally, but does
 *   not expose createApprenticeship / endApprenticeship /
 *   progressApprenticeship / completeApprenticeship.
 *
 *   ApprenticeshipCommands exposes terminateApprenticeship(masterId,
 *   apprenticeId, roleId, reason, endYear?) as its terminal method. The
 *   optional endYear lets lifecycle callers preserve historical event dates.
 *   There is no
 *   `endApprenticeship` — that name was a bug in earlier revisions of
 *   this module's dispatch. This revision calls the correct method.
 *
 *   Prior revisions called ProfessionalCommands.endApprenticeship
 *   (which does not exist) and then, after a partial fix, guarded on
 *   ApprenticeshipCommands.endApprenticeship (which also does not
 *   exist). In both cases the death cascade fell through to a
 *   structured failure code and never actually ended the
 *   apprenticeship — a silent data-integrity problem on every death
 *   with an active apprenticeship.
 *
 *   This revision:
 *     - guards on terminateApprenticeship (the real method)
 *     - resolves roleId from the relationship record's metadata, since
 *       the professional projection from getProfessionalRelationships
 *       does not expose roleId
 *     - passes the resolved roleId to terminateApprenticeship
 *     - reports { code: 'APPRENTICESHIP_COMMANDS_UNAVAILABLE' } when
 *       ApprenticeshipCommands is not loaded (unchanged — the guard is
 *       still honest about absence)
 *
 *   See ROLEID RESOLUTION below for why the integration must read the
 *   relationship record instead of using the projection.
 *
 * ROLEID RESOLUTION
 *
 *   ProfessionalQueries.getProfessionalRelationships returns a
 *   projection with { relationshipId, type, status, participantA,
 *   participantB, otherId, startYear, endYear } — deliberately WITHOUT
 *   metadata. roleId lives on the underlying record's metadata and is
 *   not exposed by that projection.
 *
 *   terminateApprenticeship requires roleId. So the death cascade for
 *   an apprenticeship edge:
 *
 *     1. Reads the record via RelationshipQueries.getById(relationshipId).
 *     2. Extracts metadata.roleId.
 *     3. Calls ApprenticeshipCommands.terminateApprenticeship(
 *            participantA, participantB, roleId, 'death_of_participant',
 *            deathYear).
 *
 *   If the record is missing (shouldn't happen — the projection just
 *   came from the same store) or metadata.roleId is absent (a
 *   malformed record, or an apprenticeship created outside the
 *   sanctioned path), the cascade reports
 *   { code: 'APPRENTICESHIP_MISSING_ROLE' } for that edge instead of
 *   guessing. This is the same policy as every other failure in the
 *   cascade: record what happened, never fabricate.
 *
 * PARTNERSHIP PROJECTIONS
 *
 *   getPartnershipProjection(characterId) and
 *   getAllPartnershipProjections() expose a character's current
 *   institutional partnership state without requiring the caller to
 *   reach into relationship attributes directly. The projection answers:
 *
 *       "What institutional markers does this character's current
 *        committed relationship carry, if any?"
 *
 *   It does NOT answer:
 *
 *       "Is this character married?"
 *
 *   Marriage is culture-dependent; a caller that needs legal weight
 *   must consult CultureRules in addition to the projection. The
 *   projection returns institution ids (e.g. 'married', 'handfasted'),
 *   not legal-status answers.
 *
 *   These functions are AVAILABLE FOR CONSUMPTION, not currently
 *   consumed by any module in the tree. The intended consumers are
 *   MortalityQueries (for widow status on death records) and
 *   CharacterQueries (for a partnership block in getCharacterSummary).
 *   Neither consumes the projection today because:
 *
 *     - character-queries.js loads before the relationship domain; a
 *       direct call from getCharacterSummary would invert the load
 *       order. Wiring it in requires either lazy dispatch through
 *       window.RelationshipIntegrations (weakens the fail-loud
 *       contract) or a new character-ui module that composes both
 *       domains after load. That is a design decision deferred to the
 *       UI layer.
 *
 *     - mortality-queries.js does not currently have a use case for
 *       the projection beyond what it already derives from the
 *       character record. Widow-state queries, if added, would
 *       consume it.
 *
 *   Until a consumer exists, the doc says "available for consumption"
 *   rather than "consumed by". If you wire a consumer in, update this
 *   section to name it.
 *
 * CONTRACT
 *
 *   Every hook returns { success: true, ... } or
 *   { success: false, code, message }. Never throws for domain errors.
 *   Missing subordinate modules are a load-time failure: this file
 *   requires everything it delegates to, except ApprenticeshipCommands
 *   (see APPRENTICESHIP CLEANUP).
 *
 * Load order: after every other relationships/*.js file. Before
 * relationships-bootstrap.js.
 *
 * =============================================================================
 * REFACTOR HISTORY:
 *   Current revision:
 *     - Death cleanup now returns success:false with
 *       PARTIAL_RELATIONSHIP_DEATH_CLEANUP when any domain operation
 *       fails, retaining the complete per-domain summary for retry.
 *     - Dispatch documentation now reflects registered handlers as the
 *       sole active path after Character Phase 2 removed direct dispatch.
 *     - handleCharacterDeath's apprenticeship branch now calls
 *       ApprenticeshipCommands.terminateApprenticeship (the real
 *       terminal method) instead of
 *       ApprenticeshipCommands.endApprenticeship (which never existed
 *       on the module). The prior guard admitted defeat silently; the
 *       new guard actually dispatches. See APPRENTICESHIP CLEANUP.
 *     - The apprenticeship branch now resolves roleId from the
 *       relationship record via RelationshipQueries.getById, because
 *       the professional projection does not expose metadata.roleId.
 *       Malformed records (missing record or missing roleId) produce
 *       { code: 'APPRENTICESHIP_MISSING_ROLE' } instead of a thrown
 *       error or a silent skip. See ROLEID RESOLUTION.
 *     - Header ROLEID RESOLUTION section added.
 *     - APPRENTICESHIP CLEANUP section rewritten to name the real
 *       method and to document both prior failure modes.
 *   Prior revision (Phase 3.9 + Phase 3.13):
 *     - Fixed the first incarnation of the same bug (which called
 *       ProfessionalCommands.endApprenticeship, also nonexistent).
 *       The fix was partial: it swapped one nonexistent method for
 *       another. This revision completes it.
 *     - Added Phase 3.13 registration hooks: at load time, this module
 *       registers a death handler with window.registerDeathHandler and
 *       a delete handler with window.registerDeleteHandler (both
 *       exposed by the character subsystem). Registration is a no-op
 *       when the register function is absent; a warning is printed.
 *     - Header DISPATCH MODEL section added, documenting the two
 *       dispatch paths (direct + hook) and why they coexist.
 * =============================================================================
 */

(function() {
    'use strict';

    var RC   = window.RelationshipCommands;
    var RoC  = window.RomanceCommands;
    var RoQ  = window.RomanceQueries;
    var FrC  = window.FriendshipCommands;
    var FQ   = window.FriendshipQueries;
    var RvC  = window.RivalryCommands;
    var RvQ  = window.RivalryQueries;
    var PrC  = window.ProfessionalCommands;
    var PQ   = window.ProfessionalQueries;
    var AQ   = window.AffairQueries;
    var AC   = window.AffairCommands;

    var A = window.RELATIONSHIP_ARCHETYPES;
    var STATUS = window.RELATIONSHIP_STATUS;

    if (!RC || !RoC || !RoQ || !FrC || !FQ || !RvC || !RvQ ||
        !PrC || !PQ || !AQ || !AC || !A || !STATUS) {
        throw new Error(
            'relationship-integrations.js: all relationship domain ' +
            'modules must load first'
        );
    }

    var ROMANTIC_ARCHETYPES = {};
    ROMANTIC_ARCHETYPES[A.CASUAL_DATING]   = true;
    ROMANTIC_ARCHETYPES[A.ONE_NIGHT_STAND] = true;
    ROMANTIC_ARCHETYPES[A.COMMITTED]       = true;

    // =========================================================================
    // 1. DEPENDENCY WRAPPERS
    // =========================================================================

    function _isValidWorldYear(year) {
        if (typeof window !== 'undefined' && typeof window.isValidYear === 'function') {
            return window.isValidYear(year) === true;
        }
        // Isolated Node harnesses may not load time.js. Keep their fallback
        // aligned with TIME_CONSTANTS.MIN_YEAR/MAX_YEAR; browser execution
        // always delegates to the canonical validator above.
        return typeof year === 'number' && Number.isInteger(year)
            && year >= -10000 && year <= 9999;
    }

    function _getCurrentYear() {
        if (typeof window.getCurrentYear !== 'function') {
            throw new Error('relationship-integrations.js: getCurrentYear required');
        }
        return window.getCurrentYear();
    }

    function _getCharacter(id) {
        if (typeof window.getCharacterById !== 'function') {
            throw new Error('relationship-integrations.js: getCharacterById required');
        }
        return window.getCharacterById(id);
    }

    function _getCharacters() {
        if (typeof window.getCharacters !== 'function') {
            throw new Error('relationship-integrations.js: getCharacters required');
        }
        return window.getCharacters();
    }

    function _roll() {
        if (window.Random && typeof window.Random.next === 'function') {
            return window.Random.next();
        }
        if (typeof window.randomNext === 'function') {
            return window.randomNext();
        }
        throw new Error('relationship-integrations.js: Random.next or randomNext required');
    }

    function _logEvent(category, type, message, subjects) {
        if (typeof window.logEvent === 'function') {
            window.logEvent(category, type, message, subjects);
        }
    }

    function _fail(code, message) {
        return { success: false, code: code, message: message };
    }

    function _ok(data) {
        return Object.assign({ success: true }, data || {});
    }

    // A death recorded in an earlier year must not terminate relationships
    // that only began later (for example, after a subsequent resurrection).
    // Missing start years are legacy records and retain the existing cleanup
    // behaviour. Present but malformed dates fail closed rather than being
    // treated as legacy, and numeric year strings are accepted for imported
    // records.
    function _startedByYear(record, year) {
        if (!record || record.startYear === undefined || record.startYear === null) {
            return true;
        }
        var startYear = Number(record.startYear);
        return Number.isInteger(startYear) && startYear <= year;
    }

    // =========================================================================
    // 2. APPRENTICESHIP COMMANDS ACCESSOR
    // =========================================================================
    //
    // ApprenticeshipCommands is not a hard dependency of this module
    // (see APPRENTICESHIP CLEANUP in the header). It is loaded
    // conditionally by the character subsystem's bootstrap. When
    // present, the death cascade calls it to end the dead character's
    // apprenticeships. When absent, the cascade records a structured
    // failure for each apprenticeship edge instead of throwing.
    //
    // The accessor guards on terminateApprenticeship — the actual
    // terminal method — not on endApprenticeship, which does not exist
    // on the module. See APPRENTICESHIP CLEANUP.

    function _getApprenticeshipCommands() {
        if (window.ApprenticeshipCommands
            && typeof window.ApprenticeshipCommands.terminateApprenticeship === 'function') {
            return window.ApprenticeshipCommands;
        }
        return null;
    }

    // =========================================================================
    // 3. DEATH TERMINATION
    //
    // Called by CharacterLifecycle.killCharacter (via
    // CharacterLifecycle._notifyCrossDomainDeath, or via the death
    // handler registered at load time — see section 11). Ends every
    // active relationship the deceased character participates in,
    // across every archetype.
    //
    // ROMANCE
    //   Delegates the whole loop to RomanceCommands.endAllRomanticForCharacter
    //   with widowedInstead: true. That command ends every active
    //   romantic relationship the character participates in, using
    //   widowed for committed and ended for casual/one-night. The
    //   aggregate report is then reshaped from that command's
    //   { ended, failed, count, failedCount, mode } into this module's
    //   per-domain { widowed, ended, failed } shape.
    //
    // FRIENDSHIP / RIVALRY / PROFESSIONAL
    //   Each ends its active records individually. These domains do
    //   not expose a batch command for death, and their
    //   per-archetype end functions are already the natural unit of
    //   work.
    //
    // APPRENTICESHIP
    //   Routed through ApprenticeshipCommands.terminateApprenticeship
    //   (the real terminal method), with roleId resolved from the
    //   relationship record. See APPRENTICESHIP CLEANUP and ROLEID
    //   RESOLUTION in the header.
    //
    // ONE COMMIT PER DOMAIN
    //   The whole operation is not atomic across domains because each
    //   domain command owns its own state. This matches the project's
    //   rule that a single logical mutation is one command, and
    //   life-death is a multi-domain event.
    //
    // options: { deathYear? }
    // =========================================================================

    // Correct a relationship interval only when its existing terminal
    // reason proves that the death cascade ended it. A later user-authored
    // breakup, resignation or other ending must never be rewritten merely
    // because a death date was corrected backwards.
    function backdateDeathEndedRelationship(record, deathYear, sourceEventId) {
        if (!record || record.status === STATUS.ONGOING) {
            return { success: false, code: 'EDGE_NOT_ENDED', message: 'A terminal relationship is required.' };
        }
        var metadata = Object.assign({}, record.metadata || {});
        if (sourceEventId !== undefined && sourceEventId !== null &&
            (typeof sourceEventId !== 'string' || !sourceEventId.trim())) {
            return { success: false, code: 'INVALID_SOURCE_EVENT_ID', message: 'A non-empty death sourceEventId is required.' };
        }
        if (sourceEventId !== undefined && sourceEventId !== null
            ? metadata.endSourceEventId !== sourceEventId
            : metadata.endSourceEventId !== undefined && metadata.endSourceEventId !== null) {
            return { success: false, code: 'EDGE_NOT_DEATH_ENDED', message: 'Relationship was not ended by this death event.' };
        }
        if (metadata.endReason !== 'death_of_participant' && metadata.endReason !== 'death_of_partner') {
            return { success: false, code: 'EDGE_NOT_DEATH_ENDED', message: 'Relationship was not ended by the death cascade.' };
        }
        var startYear = record.startYear === undefined || record.startYear === null
            ? null : Number(record.startYear);
        var endYear = record.endYear === undefined || record.endYear === null
            ? null : Number(record.endYear);
        var validDeathYear = Number.isInteger(deathYear)
            && deathYear >= -10000 && deathYear <= 9999;
        if (typeof window !== 'undefined' && typeof window.isValidYear === 'function') {
            validDeathYear = window.isValidYear(deathYear) === true;
        }
        if (!validDeathYear ||
            startYear === null || !Number.isInteger(startYear) || startYear > deathYear ||
            endYear === null || !Number.isInteger(endYear) || endYear <= deathYear) {
            return { success: false, code: 'EDGE_NOT_BACKDATEABLE', message: 'Relationship chronology does not prove that it was active in the corrected death year.' };
        }
        return RC.update(record.id, { endYear: deathYear, metadata: metadata });
    }

    function handleCharacterDeath(characterId, options) {
        options = options || {};

        if (typeof characterId !== 'string' || characterId.length === 0) {
            return _fail('MISSING_ID', 'characterId required');
        }

        var deathYear = options.deathYear !== undefined
            ? options.deathYear
            : _getCurrentYear();

        if (!_isValidWorldYear(deathYear)) {
            return _fail('INVALID_DEATH_YEAR', 'A valid world deathYear is required.');
        }
        var sourceEventId = options.sourceEventId == null ? null : options.sourceEventId;
        if (sourceEventId !== null && (typeof sourceEventId !== 'string' || !sourceEventId.trim())) {
            return _fail('INVALID_SOURCE_EVENT_ID', 'A non-empty sourceEventId is required when supplied.');
        }

        var summary = {
            characterId: characterId,
            deathYear: deathYear,
            romance: { widowed: [], ended: [], failed: [] },
            friendship: { ended: [], failed: [] },
            rivalry: { ended: [], failed: [] },
            professional: { ended: [], failed: [] }
        };

        // ---- ROMANCE ----
        //
        // Delegate the whole romantic-cascade to the domain command.
        // Reshape the result. The command distinguishes committed
        // (widowed) from non-committed (ended) internally; the split
        // is not exposed on its return value, so we re-derive it by
        // projecting each ended id's record type. That is a cheap
        // projection: getById on the relationship query.
        try {
        var romanceActive = RoQ.getRomanticRelationships(characterId, { includeEnded: true });
        for (var i = 0; i < romanceActive.length; i++) {
            var romance = romanceActive[i];
            if (!_startedByYear(romance, deathYear)) continue;
            var romanceRecord = window.RelationshipQueries.getById(romance.relationshipId);
            if (romance.status && romance.status !== STATUS.ONGOING) {
                if (Number(romance.endYear) > deathYear && romanceRecord) {
                    var correctedRomance = backdateDeathEndedRelationship(romanceRecord, deathYear, sourceEventId);
                    if (correctedRomance.success) {
                        if (romance.status === STATUS.WIDOWED) summary.romance.widowed.push(romance.relationshipId);
                        else summary.romance.ended.push(romance.relationshipId);
                    }
                    else if (correctedRomance.code !== 'EDGE_NOT_DEATH_ENDED') summary.romance.failed.push({
                        id: romance.relationshipId, code: correctedRomance.code, message: correctedRomance.message
                    });
                }
                continue;
            }
            var romanceResult = romanceRecord && romanceRecord.type === A.COMMITTED
                ? RC.setWidowed(romance.relationshipId, deathYear, sourceEventId)
                : RC.end(romance.relationshipId, deathYear, 'death_of_participant', sourceEventId);
            if (romanceResult && romanceResult.success === true) {
                if (romanceRecord && romanceRecord.type === A.COMMITTED) {
                    summary.romance.widowed.push(romance.relationshipId);
                } else {
                    summary.romance.ended.push(romance.relationshipId);
                }
            } else {
                summary.romance.failed.push({
                    id: romance.relationshipId,
                    code: romanceResult && romanceResult.code ? romanceResult.code : 'ROMANCE_END_FAILED',
                    message: romanceResult && (romanceResult.message || romanceResult.reason)
                        ? (romanceResult.message || romanceResult.reason)
                        : 'Romantic relationship could not be ended.'
                });
            }
        }

        } catch (e) {
            summary.romance.failed.push({ id: null, code: 'ROMANCE_CLEANUP_THROWN', message: e && e.message ? e.message : String(e) });
        }

        // ---- FRIENDSHIP ----
        try {
        var friends = FQ.getFriendshipsForCharacter(characterId, { includeEnded: true });
        for (var j = 0; j < friends.length; j++) {
            var fr = friends[j];
            if (!_startedByYear(fr, deathYear)) continue;
            if (fr.status && fr.status !== STATUS.ONGOING) {
                if (Number(fr.endYear) > deathYear) {
                    var friendRecord = window.RelationshipQueries.getById(fr.relationshipId);
                    var correctedFriend = backdateDeathEndedRelationship(friendRecord, deathYear, sourceEventId);
                    if (correctedFriend.success) summary.friendship.ended.push(fr.relationshipId);
                    else if (correctedFriend.code !== 'EDGE_NOT_DEATH_ENDED') summary.friendship.failed.push({
                        id: fr.relationshipId, code: correctedFriend.code, message: correctedFriend.message
                    });
                }
                continue;
            }
            var otherId = fr.friendId;
            if (!otherId) continue;
            var fResult;
            try {
                fResult = FrC.removeFriendship(characterId, otherId, {
                    endYear: deathYear,
                    reason: 'death_of_participant',
                    sourceEventId: sourceEventId
                });
            } catch (e) {
                fResult = { success: false, code: 'FRIENDSHIP_COMMAND_THROWN', message: e && e.message ? e.message : String(e) };
            }
            if (fResult.success) summary.friendship.ended.push(fr.relationshipId);
            else summary.friendship.failed.push({
                id: fr.relationshipId,
                code: fResult.code,
                message: fResult.message
            });
        }

        } catch (e) {
            summary.friendship.failed.push({ id: null, code: 'FRIENDSHIP_CLEANUP_THROWN', message: e && e.message ? e.message : String(e) });
        }

        // ---- RIVALRY / ENMITY ----
        try {
        var rivals = RvQ.getRivalries(characterId, { includeEnded: true });
        for (var k = 0; k < rivals.length; k++) {
            var rv = rivals[k];
            if (!_startedByYear(rv, deathYear)) continue;
            if (rv.status && rv.status !== STATUS.ONGOING) {
                if (Number(rv.endYear) > deathYear) {
                    var rivalryRecord = window.RelationshipQueries.getById(rv.relationshipId);
                    var correctedRivalry = backdateDeathEndedRelationship(rivalryRecord, deathYear, sourceEventId);
                    if (correctedRivalry.success) summary.rivalry.ended.push(rv.relationshipId);
                    else if (correctedRivalry.code !== 'EDGE_NOT_DEATH_ENDED') summary.rivalry.failed.push({
                        id: rv.relationshipId, code: correctedRivalry.code, message: correctedRivalry.message
                    });
                }
                continue;
            }
            if (!rv.otherId) continue;
            var rvResult;
            try {
                rvResult = RvC.endRivalry(characterId, rv.otherId, {
                    endYear: deathYear,
                    reason: 'death_of_participant',
                sourceEventId: sourceEventId
                });
            } catch (e) {
                rvResult = { success: false, code: 'RIVALRY_COMMAND_THROWN', message: e && e.message ? e.message : String(e) };
            }
            if (rvResult.success) summary.rivalry.ended.push(rv.relationshipId);
            else summary.rivalry.failed.push({
                id: rv.relationshipId,
                code: rvResult.code,
                message: rvResult.message
            });
        }

        var enemies = RvQ.getEnmities(characterId, { includeEnded: true });
        for (var m = 0; m < enemies.length; m++) {
            var en = enemies[m];
            if (!_startedByYear(en, deathYear)) continue;
            if (en.status && en.status !== STATUS.ONGOING) {
                if (Number(en.endYear) > deathYear) {
                    var enmityRecord = window.RelationshipQueries.getById(en.relationshipId);
                    var correctedEnmity = backdateDeathEndedRelationship(enmityRecord, deathYear, sourceEventId);
                    if (correctedEnmity.success) summary.rivalry.ended.push(en.relationshipId);
                    else if (correctedEnmity.code !== 'EDGE_NOT_DEATH_ENDED') summary.rivalry.failed.push({
                        id: en.relationshipId, code: correctedEnmity.code, message: correctedEnmity.message
                    });
                }
                continue;
            }
            if (!en.otherId) continue;
            var enResult;
            try {
                enResult = RvC.endEnmity(characterId, en.otherId, {
                    endYear: deathYear,
                    reason: 'death_of_participant',
                sourceEventId: sourceEventId
                });
            } catch (e) {
                enResult = { success: false, code: 'ENMITY_COMMAND_THROWN', message: e && e.message ? e.message : String(e) };
            }
            if (enResult.success) summary.rivalry.ended.push(en.relationshipId);
            else summary.rivalry.failed.push({
                id: en.relationshipId,
                code: enResult.code,
                message: enResult.message
            });
        }

        } catch (e) {
            summary.rivalry.failed.push({ id: null, code: 'RIVALRY_CLEANUP_THROWN', message: e && e.message ? e.message : String(e) });
        }

        // ---- PROFESSIONAL ----
        try {
        var apprenticeshipCommands = _getApprenticeshipCommands();
        // Include ended edges: a later correction to an earlier death
        // must backdate a professional interval that was incorrectly allowed
        // to continue after the death. The domain terminal commands only
        // accept active edges, so ended-later records use the guarded
        // correction primitive above.
        var professional = PQ.getProfessionalRelationships(characterId, { includeEnded: true });
        for (var n = 0; n < professional.length; n++) {
            var p = professional[n];
            if (!_startedByYear(p, deathYear)) continue;
            if (p.status !== STATUS.ONGOING) {
                if (p.endYear !== undefined && p.endYear !== null &&
                    Number.isInteger(Number(p.endYear)) && Number(p.endYear) > deathYear) {
                    var terminalRecord = window.RelationshipQueries.getById(p.relationshipId);
                    var backdated = backdateDeathEndedRelationship(terminalRecord, deathYear, sourceEventId);
                    if (backdated && backdated.success) {
                        summary.professional.ended.push(p.relationshipId);
                    } else if (!backdated || backdated.code !== 'EDGE_NOT_DEATH_ENDED') {
                        summary.professional.failed.push({
                            id: p.relationshipId,
                            code: backdated && backdated.code ? backdated.code : 'PROFESSIONAL_BACKDATE_FAILED',
                            message: backdated && backdated.message ? backdated.message : 'Professional edge could not be backdated to death.'
                        });
                    }
                }
                // An edge already ended on/before death, or with unknown
                // chronology, is not rewritten.
                continue;
            }
            var endResult;

            if (p.type === A.APPRENTICESHIP) {
                // Apprenticeship lifecycle lives on ApprenticeshipCommands,
                // not ProfessionalCommands. See APPRENTICESHIP CLEANUP in
                // the header.
                //
                // terminateApprenticeship requires roleId, which the
                // professional projection does not expose. Read the
                // record to reach metadata.roleId. See ROLEID RESOLUTION.
                if (!apprenticeshipCommands) {
                    endResult = {
                        success: false,
                        code: 'APPRENTICESHIP_COMMANDS_UNAVAILABLE',
                        message: 'ApprenticeshipCommands.terminateApprenticeship required to end apprenticeships on death'
                    };
                } else {
                    var rec = window.RelationshipQueries.getById(p.relationshipId);
                    var roleId = rec && rec.metadata
                        ? rec.metadata.roleId
                        : null;

                    if (!rec || typeof roleId !== 'string' || roleId.length === 0) {
                        endResult = {
                            success: false,
                            code: 'APPRENTICESHIP_MISSING_ROLE',
                            message: 'apprenticeship record has no metadata.roleId; cannot terminate'
                        };
                    } else {
                        try {
                            endResult = apprenticeshipCommands.terminateApprenticeship(
                                p.participantA,
                                p.participantB,
                                roleId,
                                'death_of_participant',
                                deathYear,
                                sourceEventId
                            );
                        } catch (e) {
                            endResult = { success: false, code: 'APPRENTICESHIP_COMMAND_THROWN', message: e && e.message ? e.message : String(e) };
                        }
                    }
                }
            } else if (p.type === A.MASTERSHIP) {
                try {
                    endResult = PrC.endMastership(p.participantA, p.participantB, {
                        endYear: deathYear,
                        reason: 'death_of_participant',
                    sourceEventId: sourceEventId
                    });
                } catch (e) {
                    endResult = { success: false, code: 'MASTERSHIP_COMMAND_THROWN', message: e && e.message ? e.message : String(e) };
                }
            } else if (p.type === A.EMPLOYMENT) {
                try {
                    endResult = PrC.endEmployment(p.participantA, p.participantB, {
                        endYear: deathYear,
                        reason: 'death_of_participant',
                    sourceEventId: sourceEventId
                    });
                } catch (e) {
                    endResult = { success: false, code: 'EMPLOYMENT_COMMAND_THROWN', message: e && e.message ? e.message : String(e) };
                }
            } else if (p.type === A.GUILD_MEMBERSHIP) {
                try {
                    endResult = PrC.removeGuildMembership(p.participantA, p.participantB, {
                        endYear: deathYear,
                        reason: 'death_of_participant',
                    sourceEventId: sourceEventId
                    });
                } catch (e) {
                    endResult = { success: false, code: 'GUILD_MEMBERSHIP_COMMAND_THROWN', message: e && e.message ? e.message : String(e) };
                }
            } else {
                endResult = {
                    success: false,
                    code: 'UNSUPPORTED_TYPE',
                    message: 'unsupported professional type'
                };
            }
            if (endResult.success) summary.professional.ended.push(p.relationshipId);
            else summary.professional.failed.push({
                id: p.relationshipId,
                code: endResult.code,
                message: endResult.message
            });
        }

        } catch (e) {
            summary.professional.failed.push({ id: null, code: 'PROFESSIONAL_CLEANUP_THROWN', message: e && e.message ? e.message : String(e) });
        }

        var totalEnded =
            summary.romance.widowed.length +
            summary.romance.ended.length +
            summary.friendship.ended.length +
            summary.rivalry.ended.length +
            summary.professional.ended.length;

        if (totalEnded > 0) {
            // Cache the character projection once. The prior revision
            // called _getCharacter twice (once for the name, once for
            // the subjects array). Each call returns a defensive
            // projection from CharacterState._project, which is a deep
            // clone of the character record. One call is enough.
            var deceasedChar = _getCharacter(characterId);
            _logEvent('relationship', 'Death Cascade',
                totalEnded + ' relationship(s) ended by death of ' +
                (deceasedChar && deceasedChar.name ? deceasedChar.name : characterId),
                [deceasedChar]);
        }

        var failureCount =
            summary.romance.failed.length +
            summary.friendship.failed.length +
            summary.rivalry.failed.length +
            summary.professional.failed.length;

        summary.failureCount = failureCount;
        summary.successCount = totalEnded;
        summary.complete = failureCount === 0;

        if (failureCount > 0) {
            return {
                success: false,
                code: 'PARTIAL_RELATIONSHIP_DEATH_CLEANUP',
                message: failureCount + ' relationship cleanup operation(s) failed',
                summary: summary
            };
        }

        return _ok(summary);
    }

    // =========================================================================
    // 4. HARD-DELETE CLEANUP
    //
    // Called by CharacterDeletionCommands.deleteCharacter and by
    // CharacterDeletionCommands.purgeSoftDeletedCharacters, either
    // directly or through the delete handler registered at load time
    // (see section 11). Removes every relationship record referencing
    // the character. This is a hard remove, not an end; the record
    // ceases to exist.
    //
    // One State batch, one markDataDirty, one subscriber notification.
    // =========================================================================

    function removeAllReferencesTo(characterId) {
        if (typeof characterId !== 'string' || characterId.length === 0) {
            return _fail('MISSING_ID', 'characterId required');
        }
        var result = RC.removeAllReferencesTo(characterId);
        if (!result.success) return result;
        return _ok({
            removed: result.removed,
            count: result.count
        });
    }

    // =========================================================================
    // 5. PARTNERSHIP PROJECTIONS
    //
    // See PARTNERSHIP PROJECTIONS in the module header for the current
    // consumption status and the load-order constraint that prevents
    // CharacterQueries from consuming this projection directly.
    // =========================================================================

    function getPartnershipProjection(characterId) {
        if (typeof characterId !== 'string' || characterId.length === 0) {
            return {
                characterId: null,
                primaryInstitution: null,
                institutions: [],
                committedPartnerIds: [],
                hasActiveAffair: false
            };
        }

        var committed = RoQ.getActiveCommittedPartners(characterId);
        var institutions = [];
        var partnerIds = [];

        for (var i = 0; i < committed.length; i++) {
            if (committed[i].institution) {
                institutions.push(committed[i].institution);
            }
            if (committed[i].partnerId) {
                partnerIds.push(committed[i].partnerId);
            }
        }

        var primary = RoQ.getPrimaryInstitution(characterId);

        return {
            characterId: characterId,
            primaryInstitution: primary,
            institutions: institutions,
            committedPartnerIds: partnerIds,
            hasActiveAffair: AQ.isHavingAffair(characterId)
        };
    }

    /**
     * Bulk variant for every character. Used by mortality statistics
     * and any aggregate that needs the whole population.
     */
    function getAllPartnershipProjections() {
        var all = _getCharacters();
        var out = [];
        for (var i = 0; i < all.length; i++) {
            if (!all[i] || !all[i].id) continue;
            out.push(getPartnershipProjection(all[i].id));
        }
        return out;
    }

    // =========================================================================
    // 6. ANNUAL AFFAIR DISCOVERY PASS
    // =========================================================================

    function processAnnualAffairDiscovery(options) {
        options = options || {};

        var year = options.year !== undefined ? options.year : _getCurrentYear();
        var rollFn = (typeof options.rollProvider === 'function')
            ? options.rollProvider
            : _roll;
        var requestedMax = (typeof options.maxDiscoveries === 'number')
            ? options.maxDiscoveries
            : 50;
        var maxDiscoveries = isFinite(requestedMax)
            ? Math.max(0, Math.floor(requestedMax))
            : 50;

        var all = _getCharacters();
        var discoveries = [];
        var attempts = [];
        // Each affair appears in both participants' character projections.
        // Track relationship ids so one affair receives exactly one
        // discovery roll per annual pass, regardless of participant order.
        var processedRelationshipIds = Object.create(null);

        if (maxDiscoveries === 0) {
            return _ok({
                year: year,
                discoveries: discoveries,
                attempts: attempts,
                discoveryCount: 0,
                attemptCount: 0
            });
        }

        for (var i = 0; i < all.length; i++) {
            var char = all[i];
            if (!char || char.isDeceased || !char.id) continue;

            var affairs = AQ.getActiveAffairs(char.id);
            for (var j = 0; j < affairs.length; j++) {
                var affair = affairs[j];
                if (!affair || typeof affair.relationshipId !== 'string' ||
                    affair.relationshipId.length === 0) continue;
                if (affair.discovered || processedRelationshipIds[affair.relationshipId]) continue;
                processedRelationshipIds[affair.relationshipId] = true;

                var roll = rollFn();
                var result = AC.rollDiscovery(affair.relationshipId, {
                    roll: roll,
                    year: year
                });

                if (result.success && result.discovered) {
                    discoveries.push(result);
                } else if (result.success) {
                    attempts.push({
                        relationshipId: affair.relationshipId,
                        roll: roll,
                        chance: result.chance
                    });
                }

                if (discoveries.length >= maxDiscoveries) break;
            }
            if (discoveries.length >= maxDiscoveries) break;
        }

        if (discoveries.length > 0) {
            _logEvent('affair', 'Annual Discovery',
                discoveries.length + ' affair(s) discovered in ' + year,
                []);
        }

        return _ok({
            year: year,
            discoveries: discoveries,
            attempts: attempts,
            discoveryCount: discoveries.length,
            attemptCount: attempts.length
        });
    }

    // =========================================================================
    // 7. ANNUAL LIFECYCLE AGGREGATE
    // =========================================================================

    function processAnnualLifecycle(options) {
        options = options || {};

        var year = options.year !== undefined ? options.year : _getCurrentYear();
        var rollFn = (typeof options.rollProvider === 'function')
            ? options.rollProvider
            : _roll;

        var jealousy = {
            success: false,
            code: 'JEALOUSY_COMMANDS_UNAVAILABLE',
            message: 'JealousyCommands.processAnnualJealousy is not available',
            confrontations: [],
            skipped: [],
            confrontationCount: 0,
            skippedCount: 0
        };

        if (window.JealousyCommands &&
            typeof window.JealousyCommands.processAnnualJealousy === 'function') {
            try {
                var j = window.JealousyCommands.processAnnualJealousy({
                    year: year,
                    rollProvider: rollFn,
                    maxConfrontations: options.maxConfrontations
                });

                if (j && j.success) {
                    jealousy = {
                        success: true,
                        confrontations: j.confrontations || [],
                        skipped: j.skipped || [],
                        confrontationCount: j.confrontationCount || 0,
                        skippedCount: j.skippedCount || 0
                    };
                } else {
                    jealousy = {
                        success: false,
                        code: j && j.code ? j.code : 'JEALOUSY_PROCESSING_FAILED',
                        message: j && j.message ? j.message : 'Jealousy annual processing failed',
                        confrontations: j && j.confrontations ? j.confrontations : [],
                        skipped: j && j.skipped ? j.skipped : [],
                        confrontationCount: j && j.confrontationCount ? j.confrontationCount : 0,
                        skippedCount: j && j.skippedCount ? j.skippedCount : 0
                    };
                }
            } catch (e) {
                jealousy = {
                    success: false,
                    code: 'JEALOUSY_PROCESSING_THROWN',
                    message: e && e.message ? e.message : String(e),
                    confrontations: [],
                    skipped: [],
                    confrontationCount: 0,
                    skippedCount: 0
                };
            }
        }

        var affairs;
        try {
            affairs = processAnnualAffairDiscovery({
                year: year,
                rollProvider: rollFn,
                maxDiscoveries: options.maxDiscoveries
            });
            if (!affairs || affairs.success !== true) {
                affairs = {
                    success: false,
                    code: affairs && affairs.code ? affairs.code : 'AFFAIR_DISCOVERY_FAILED',
                    message: affairs && affairs.message ? affairs.message : 'Affair annual discovery failed',
                    year: year,
                    discoveries: affairs && affairs.discoveries ? affairs.discoveries : [],
                    attempts: affairs && affairs.attempts ? affairs.attempts : [],
                    discoveryCount: affairs && affairs.discoveryCount ? affairs.discoveryCount : 0,
                    attemptCount: affairs && affairs.attemptCount ? affairs.attemptCount : 0
                };
            }
        } catch (e) {
            affairs = {
                success: false,
                code: 'AFFAIR_DISCOVERY_THROWN',
                message: e && e.message ? e.message : String(e),
                year: year,
                discoveries: [],
                attempts: [],
                discoveryCount: 0,
                attemptCount: 0
            };
        }

        var failures = [];
        if (!jealousy.success) {
            failures.push({
                system: 'jealousy',
                code: jealousy.code,
                message: jealousy.message
            });
        }
        if (!affairs.success) {
            failures.push({
                system: 'affairs',
                code: affairs.code,
                message: affairs.message
            });
        }

        var result = {
            year: year,
            jealousy: jealousy,
            affairs: affairs,
            failures: failures,
            failureCount: failures.length,
            complete: failures.length === 0
        };

        if (failures.length > 0) {
            return {
                success: false,
                code: 'PARTIAL_ANNUAL_RELATIONSHIP_PROCESSING',
                message: failures.length + ' relationship annual process(es) failed',
                ...result
            };
        }

        return _ok(result);
    }

    // =========================================================================
    // 8. EXPORTS
    // =========================================================================

    function validateCharacterReferences() {
        var errors = [];
        if (!window.RelationshipState || typeof window.RelationshipState.all !== 'function') {
            return { valid: false, errors: ['relationship_state_unavailable'] };
        }
        if (!window.CharacterState || typeof window.CharacterState.hasCharacter !== 'function') {
            return { valid: false, errors: ['character_state_unavailable'] };
        }
        var records = window.RelationshipState.all();
        for (var i = 0; i < records.length; i++) {
            var record = records[i];
            if (!window.CharacterState.hasCharacter(record.participantA)) {
                errors.push('missing_character:' + record.id + ':' + record.participantA);
            }
            if (!window.CharacterState.hasCharacter(record.participantB)) {
                errors.push('missing_character:' + record.id + ':' + record.participantB);
            }
        }
        return { valid: errors.length === 0, errors: errors, checked: records.length };
    }

    window.RelationshipIntegrations = {
        validateCharacterReferences: validateCharacterReferences,
        handleCharacterDeath: handleCharacterDeath,
        removeAllReferencesTo: removeAllReferencesTo,

        getPartnershipProjection: getPartnershipProjection,
        getAllPartnershipProjections: getAllPartnershipProjections,

        processAnnualAffairDiscovery: processAnnualAffairDiscovery,
        processAnnualLifecycle: processAnnualLifecycle
    };

    // =========================================================================
    // 9. REGISTRATION HOOKS (Phase 3.13)
    // =========================================================================
    //
    // The character subsystem loads before this file. Its direct
    // dispatch to RelationshipIntegrations.handleCharacterDeath (in
    // character-lifecycle.js) and to
    // RelationshipIntegrations.removeAllReferencesTo (in
    // character-deletion-commands.js) is therefore a no-op under the
    // documented load order: the module isn't loaded yet when the
    // caller tries to reach it.
    //
    // Phase 3.13 adds registerDeathHandler and registerDeleteHandler
    // to the character subsystem. Calling them here, at load time,
    // installs the hooks that make the dispatch reach this module on
    // every death and every hard-delete, regardless of load order.
    //
    // Registration is a no-op when the register function is absent.
    // The character subsystem's direct dispatch remains in place, so
    // a deployment that hasn't yet applied Phase 3.13 still functions
    // for the domains that load first, just not for this one.

    if (typeof window.registerDeathHandler === 'function') {
        try {
            window.registerDeathHandler(function (characterId, options) {
                try {
                    return handleCharacterDeath(characterId, options);
                } catch (e) {
                    return _fail(
                        'RELATIONSHIP_DEATH_HANDLER_THROWN',
                        e && e.message ? e.message : String(e)
                    );
                }
            });
        } catch (e) {
            if (typeof console !== 'undefined' && console.warn) {
                console.warn(
                    'relationship-integrations.js: registerDeathHandler threw', e
                );
            }
        }
    } else {
        if (typeof console !== 'undefined' && console.warn) {
            console.warn(
                'relationship-integrations.js: registerDeathHandler is not ' +
                'available; the death cascade will not reach this module ' +
                'under the documented load order. Apply Phase 3.13 to ' +
                'character-lifecycle.js to enable it.'
            );
        }
    }

    if (typeof window.registerDeleteHandler === 'function') {
        try {
            window.registerDeleteHandler(function (characterId) {
                try {
                    return removeAllReferencesTo(characterId);
                } catch (e) {
                    return _fail(
                        'RELATIONSHIP_DELETE_HANDLER_THROWN',
                        e && e.message ? e.message : String(e)
                    );
                }
            });
        } catch (e) {
            if (typeof console !== 'undefined' && console.warn) {
                console.warn(
                    'relationship-integrations.js: registerDeleteHandler threw', e
                );
            }
        }
    } else {
        if (typeof console !== 'undefined' && console.warn) {
            console.warn(
                'relationship-integrations.js: registerDeleteHandler is not ' +
                'available; the hard-delete cleanup will not reach this module ' +
                'under the documented load order. Apply Phase 3.13 to ' +
                'character-deletion-commands.js to enable it.'
            );
        }
    }

    // =========================================================================
    // 10. DISPATCH MODEL
    //
    // Registered handlers are the sole active path. Character lifecycle
    // code invokes them after recording death or during hard deletion.
    // The old direct-dispatch path was removed to prevent duplicate calls.
    // =========================================================================

    if (typeof module !== 'undefined' && module.exports) {
        module.exports = window.RelationshipIntegrations;
    }

})();
