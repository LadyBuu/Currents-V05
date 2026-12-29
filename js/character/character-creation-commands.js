/**
 * =============================================================================
 * STILL WATERS - CHARACTER CREATION COMMANDS
 * (js/character/character-creation-commands.js)
 * =============================================================================
 *
 * LOCATION: js/character/character-creation-commands.js
 *
 * Creation boundary for the character domain.
 *
 * SCOPE:
 *   - createCharacter(data, options)           single explicit creation
 *   - createRandomCharacter(options)           random generation + creation
 *   - bulkCreateCharacters(dataArray, options) batch creation
 *   - createCharacterFromData(builtCharacter)  insert a pre-built character
 *
 * OUT OF SCOPE:
 *   - Field updates        -> character-commands.js
 *   - Deletion             -> character-deletion-commands.js
 *   - Family establishment -> family-commands.js (called here for parent ids)
 *   - Persistence          -> character-state.js
 *   - Events / toasts      -> caller
 *
 * COMPOSITION:
 *   All creation paths funnel through _createCharacterInternal:
 *       1. buildCharacter(data, { currentYear })
 *       2. CharacterState.addCharacter(built)
 *       3. FamilyCommands.setParent for each parent in options
 *       4. ReligionCommands.assignReligionToCharacter if applicable
 *
 *   createCharacterFromData is the EXCEPTION: it skips buildCharacter
 *   and inserts a pre-built record directly. It therefore validates the
 *   record's shape first (see PRE-BUILT VALIDATION below).
 *
 * FAMILY EDGES:
 *   The character record no longer stores motherId / fatherId. Parent
 *   edges are created through FamilyCommands.setParent using the
 *   options-based signature:
 *
 *       FamilyCommands.setParent(childId, parentId, {
 *           parentType: 'biological',
 *           parentRole: 'mother' | 'father' | 'parent',
 *           startYear: <birthYear>,
 *           notes: ''
 *       })
 *
 *   Parent ids are supplied via options.parents, an array of
 *   { parentId, parentRole, parentType } entries. This replaces the
 *   deprecated data.motherId / data.fatherId fields.
 *
 * PRE-BUILT VALIDATION:
 *   createCharacterFromData does NOT regenerate the character id (the
 *   caller owns it) and does NOT call buildCharacter. Instead it calls
 *   window.validateBuiltCharacter (from character-factory.js), which
 *   checks:
 *     - the object is a plain object
 *     - id is a non-empty string
 *     - name is a non-empty string
 *     - every domain-owned embedded container is present and has the
 *       correct shape (arrays for professions / rankAssignments /
 *       relationships / friends / apprentices)
 *     - createdAt and updatedAt are present and numeric
 *
 *   If validation fails, this command refuses the insert. The caller
 *   gets a structured failure and can retry with a properly-shaped
 *   record. The old behaviour — inserting whatever the caller supplied
 *   and letting downstream projections observe undefined fields — is
 *   deliberately removed.
 *
 * CREATE-WITH-ROLLBACK (OBSERVABLE EVENT SEQUENCE):
 *   _createCharacterInternal inserts the character (via
 *   CharacterState.addCharacter, which fires characterChanged), then
 *   establishes family and religion edges. If any edge establishment
 *   fails, the character is soft-deleted via
 *   CharacterState.removeCharacter, which fires another
 *   characterChanged event.
 *
 *   Subscribers therefore see TWO characterChanged events for a failed
 *   creation:
 *
 *     Event 1: action === 'create', characterIds === [<id>]
 *     Event 2: action === 'delete', characterIds === [<id>]
 *
 *   The character never existed in a "successfully created" state from
 *   the caller's perspective; the caller receives a structured failure
 *   and does not consider the character created. But subscribers that
 *   react to characterChanged events (UI refreshers, index rebuilders,
 *   cross-domain caches) will have observed both events. If a
 *   subscriber caches per-character data, it should treat the second
 *   event as authoritative — the character no longer exists.
 *
 *   This is a documented design property, not a bug. The alternative —
 *   deferring the initial _emitChange until after edges are established
 *   — would require a two-phase commit inside CharacterState, which is
 *   outside CharacterState's contract (it owns single-write
 *   transactions, not multi-step orchestration). Composing
 *   multi-step transactions belongs to the caller — this module —
 *   and the caller's only tools are CS.addCharacter / removeCharacter.
 *
 *   bulkCreateCharacters has the same property: a partially failed
 *   batch (some characters created, some failed at edge establishment
 *   and rolled back) produces an interleaved stream of create and
 *   delete events. The batch returns `partial: true` and per-entry
 *   `errors` for the caller to inspect.
 *
 *   A subscriber that needs atomic batch semantics must compose its
 *   own transaction boundary around the batch — not currently
 *   supported by CharacterState; documented debt.
 *
 * CONTRACT:
 *   - Every public command returns { success: boolean, reason?, ... }.
 *   - All validation happens before any mutation.
 *   - No lock. Commands are synchronous.
 *   - No fallbacks. Missing dependencies throw at load.
 *
 * DEPENDENCIES (REQUIRED):
 *   - character-state.js      (CharacterState.addCharacter,
 *                              CharacterState.addCharacters)
 *   - character-factory.js    (buildCharacter, validateBuiltCharacter)
 *   - time.js                 (getCurrentYear)
 *
 * DEPENDENCIES (OPTIONAL, called only when the feature is used):
 *   - character-generator.js  (generateRandomCharacterData)
 *   - family-commands.js      (FamilyCommands.setParent)
 *   - religion-commands.js    (ReligionCommands.assignReligionToCharacter)
 *
 * ICON POLICY: No emojis. No icons.
 *
 * =============================================================================
 * REFACTOR HISTORY:
 *   Current revision:
 *     - Header CREATE-WITH-ROLLBACK section added. Documents the
 *       observable create-then-delete event sequence that subscribers
 *       see when _createCharacterInternal or bulkCreateCharacters
 *       rolls back a partially created character. Not a code change;
 *       the property existed and is now documented as deliberate.
 *     - No behavioural change to any command. Every function's return
 *       value is unchanged.
 *   Previous revisions:
 *     - createCharacterFromData validation routed through
 *       validateBuiltCharacter (previously less strict).
 *     - Family edges established through FamilyCommands.setParent.
 *     - Religion edge established via ReligionCommands (non-fatal).
 * =============================================================================
 */

(function () {
    'use strict';

    if (!window.CharacterState) {
        throw new Error(
            'character-creation-commands.js requires character-state.js (CharacterState).'
        );
    }
    if (typeof window.buildCharacter !== 'function') {
        throw new Error(
            'character-creation-commands.js requires character-factory.js (buildCharacter).'
        );
    }
    if (typeof window.validateBuiltCharacter !== 'function') {
        throw new Error(
            'character-creation-commands.js requires character-factory.js ' +
            '(validateBuiltCharacter).'
        );
    }
    if (typeof window.getCurrentYear !== 'function') {
        throw new Error(
            'character-creation-commands.js requires time.js (getCurrentYear).'
        );
    }

    var CS = window.CharacterState;

    if (typeof CS.addCharacter !== 'function') {
        throw new Error(
            'character-creation-commands.js: CharacterState.addCharacter is required.'
        );
    }
    if (typeof CS.addCharacters !== 'function') {
        throw new Error(
            'character-creation-commands.js: CharacterState.addCharacters is required.'
        );
    }
    if (typeof CS.removeCharacter !== 'function') {
        throw new Error(
            'character-creation-commands.js: CharacterState.removeCharacter is required.'
        );
    }

    // =========================================================================
    // 1. RESULT HELPERS
    // =========================================================================

    function _ok(data) {
        var result = { success: true };
        if (data && typeof data === 'object') {
            for (var key in data) {
                if (Object.prototype.hasOwnProperty.call(data, key)) {
                    result[key] = data[key];
                }
            }
        }
        return result;
    }

    function _fail(reason) {
        return { success: false, reason: reason };
    }

    // =========================================================================
    // 2. HELPERS
    // =========================================================================

    function _isMissing(v) {
        return v === undefined || v === null;
    }

    function _hasId(v) {
        return typeof v === 'string' && v.length > 0;
    }

    function _isPlainObject(v) {
        if (v === null || typeof v !== 'object') return false;
        var proto = Object.getPrototypeOf(v);
        return proto === Object.prototype || proto === null;
    }

    // =========================================================================
    // 3. FAMILY EDGES
    // =========================================================================

    /**
     * Establishes family edges for a freshly created character.
     * The character must already be in CharacterState.
     *
     * options.parents is an array of:
     *     { parentId, parentRole?, parentType? }
     *
     * Defaults:
     *     parentRole  inferred by FamilyRules.normalizeParentRole
     *     parentType  'biological'
     *
     * Returns { ok: boolean, reason?: string }.
     */
    function _establishFamilyEdges(characterId, options, birthYear) {
        if (_isMissing(options)) return { ok: true };
        var parents = options.parents;
        if (_isMissing(parents)) return { ok: true };
        if (!Array.isArray(parents)) {
            return { ok: false, reason: 'options.parents must be an array.' };
        }
        if (parents.length === 0) return { ok: true };

        if (typeof window.FamilyCommands === 'undefined') {
            return {
                ok: false,
                reason: 'FamilyCommands is required to set parent references.'
            };
        }
        if (typeof window.FamilyCommands.setParent !== 'function') {
            return {
                ok: false,
                reason: 'FamilyCommands.setParent is required to set parent references.'
            };
        }

        var startYear = _isMissing(birthYear) ? window.getCurrentYear() : birthYear;

        var createdEdgeIds = [];
        for (var i = 0; i < parents.length; i++) {
            var p = parents[i];
            if (!_isPlainObject(p) || !_hasId(p.parentId)) {
                return {
                    ok: false,
                    reason: 'options.parents[' + i + '] must have a parentId.',
                    createdEdgeIds: createdEdgeIds
                };
            }

            var parentType = _isMissing(p.parentType) ? 'biological' : p.parentType;
            var callOptions = {
                parentType: parentType,
                startYear: startYear
            };
            if (!_isMissing(p.parentRole)) callOptions.parentRole = p.parentRole;

            var result;
            try {
                result = window.FamilyCommands.setParent(
                    characterId,
                    p.parentId,
                    callOptions
                );
            } catch (error) {
                return {
                    ok: false,
                    reason: 'Failed to set parent ' + p.parentId + ': ' +
                        (error && error.message ? error.message : String(error)),
                    createdEdgeIds: createdEdgeIds
                };
            }
            if (!result || result.success !== true) {
                return {
                    ok: false,
                    reason: 'Failed to set parent ' + p.parentId + ': ' +
                        (result && result.reason ? result.reason : 'unknown'),
                    createdEdgeIds: createdEdgeIds
                };
            }
            if (result.unchanged !== true && _hasId(result.edgeId)) {
                createdEdgeIds.push(result.edgeId);
            }
        }

        return { ok: true, createdEdgeIds: createdEdgeIds };
    }

    /**
     * Establishes the religion edge for a freshly created character.
     * Only runs when ReligionCommands is loaded and religionId is set.
     */
    function _establishReligionEdge(characterId, data) {
        if (!data || !_hasId(data.religionId)) return { ok: true };
        if (typeof window.ReligionCommands === 'undefined') return { ok: true };
        if (typeof window.ReligionCommands.assignReligionToCharacter !== 'function') {
            return { ok: true };
        }

        // buildCharacter may already have copied religionId onto the new
        // character record. In that case the affiliation is established by
        // insertion itself; asking ReligionCommands to assign it again is
        // rejected as a duplicate and would roll back an otherwise valid
        // population batch. Only create a religion edge when the inserted
        // record does not already carry the requested affiliation.
        var existing = CS.getLiveCharacterForMutation(characterId);
        if (existing && existing.religionId === data.religionId) {
            return { ok: true, unchanged: true };
        }

        var result;
        try {
            result = window.ReligionCommands.assignReligionToCharacter(
                characterId,
                data.religionId,
                {
                    // Generated characters already exist in the current
                    // simulation year. Their selected faith is a current
                    // affiliation, not necessarily one that existed at birth.
                    year: window.getCurrentYear(),
                    reason: 'personal',
                    notes: ''
                }
            );
        } catch (error) {
            return {
                ok: false,
                reason: 'Failed to record religion: ' +
                    (error && error.message ? error.message : String(error))
            };
        }

        if (!result || result.success !== true) {
            return {
                ok: false,
                reason: 'Failed to record religion: ' +
                    (result && result.reason ? result.reason : 'unknown')
            };
        }
        return { ok: true };
    }

    /**
     * Compensates side effects created for a character that cannot complete
     * creation. Only edges created by this invocation are ended; idempotently
     * reused pre-existing edges are never touched.
     */
    function _rollbackCreatedCharacter(characterId, createdEdgeIds) {
        var failures = [];
        var ids = Array.isArray(createdEdgeIds) ? createdEdgeIds : [];

        for (var i = ids.length - 1; i >= 0; i--) {
            if (!window.FamilyCommands ||
                typeof window.FamilyCommands.removeParent !== 'function') {
                failures.push({
                    step: 'removeFamilyEdge',
                    edgeId: ids[i],
                    reason: 'FamilyCommands.removeParent is unavailable.'
                });
                continue;
            }
            var edgeResult = window.FamilyCommands.removeParent(ids[i], {
                reason: 'Character creation rollback'
            });
            if (!edgeResult || edgeResult.success !== true) {
                failures.push({
                    step: 'removeFamilyEdge',
                    edgeId: ids[i],
                    reason: edgeResult && edgeResult.reason
                        ? edgeResult.reason
                        : 'Family edge rollback failed.'
                });
            }
        }

        var removal = CS.removeCharacter(characterId);
        if (!removal || removal.success !== true) {
            failures.push({
                step: 'removeCharacter',
                characterId: characterId,
                reason: removal && removal.reason
                    ? removal.reason
                    : 'CharacterState refused rollback.'
            });
        }

        return {
            success: failures.length === 0,
            failures: failures
        };
    }

    // =========================================================================
    // 4. INTERNAL CREATION PRIMITIVE
    // =========================================================================

    function _createCharacterInternal(data, options) {
        if (_isMissing(options)) options = {};
        var currentYear = _isMissing(options.currentYear)
            ? window.getCurrentYear()
            : options.currentYear;

        var built = window.buildCharacter(data, { currentYear: currentYear });
        if (!built.success) return _fail(built.reason);
        var character = built.data;

        // Creation spans canonical character records and family edges. Snapshot
        // both stores before any write so a failed edge/religion step restores
        // the exact pre-creation state rather than compensating with more writes.
        var transaction = window.CrossDomainTransaction;
        if (!transaction || typeof transaction.execute !== 'function') {
            return _fail('CrossDomainTransaction is required for atomic character creation.');
        }
        var characterSnapshot = function () {
            if (!window.masterData || !window.masterData.data ||
                !Array.isArray(window.masterData.data.characters)) {
                throw new Error('Canonical character collection is unavailable.');
            }
            return JSON.parse(JSON.stringify(window.masterData.data.characters));
        };
        var familySnapshot = function () {
            return window.FamilyState && typeof window.FamilyState.snapshot === 'function'
                ? window.FamilyState.snapshot()
                : [];
        };
        var result = transaction.execute({
            context: { character: character, data: data, options: options },
            persist: function () {
                return typeof window.saveMasterData === 'function'
                    && window.saveMasterData() === true;
            },
            participants: [
                {
                    name: 'characters',
                    snapshot: characterSnapshot,
                    apply: function (ctx) {
                        var inserted = CS.addCharacter(ctx.character);
                        return inserted && inserted.success
                            ? { success: true }
                            : { success: false, reason: inserted && inserted.reason || 'CharacterState refused insertion.' };
                    },
                    rollback: function (snapshot) {
                        if (!window.masterData || !window.masterData.data) return { success: false, reason: 'Canonical character collection unavailable during rollback.' };
                        window.masterData.data.characters = JSON.parse(JSON.stringify(snapshot));
                        if (typeof CS.refresh === 'function') CS.refresh();
                        if (typeof CS._transactionDiscardChanges === 'function') CS._transactionDiscardChanges();
                        return { success: true };
                    },
                    afterCommit: function () {
                        if (typeof CS._transactionFlushChanges === 'function') CS._transactionFlushChanges();
                    }
                },
                {
                    name: 'family',
                    snapshot: familySnapshot,
                    apply: function (ctx) {
                        var familyResult = _establishFamilyEdges(ctx.character.id, ctx.options, ctx.character.birthYear);
                        if (!familyResult.ok) return { success: false, reason: familyResult.reason };
                        var religionResult = _establishReligionEdge(ctx.character.id, ctx.data);
                        return religionResult.ok
                            ? { success: true }
                            : { success: false, reason: religionResult.reason };
                    },
                    rollback: function (snapshot) {
                        if (!window.FamilyState || typeof window.FamilyState.replaceAll !== 'function') return { success: false, reason: 'FamilyState.replaceAll unavailable.' };
                        var restored = window.FamilyState.replaceAll(snapshot);
                        if (!restored) return { success: false, reason: 'Family edges could not be restored.' };
                        window.masterData.data.parentChildEdges = window.FamilyState.snapshot();
                        if (window.FamilyState._transactionDiscardNotifications) window.FamilyState._transactionDiscardNotifications();
                        if (window.FamilyCommands && window.FamilyCommands._transactionDiscardSideEffects) window.FamilyCommands._transactionDiscardSideEffects();
                        if (window.ReligionCommands && window.ReligionCommands._transactionDiscardEvents) window.ReligionCommands._transactionDiscardEvents();
                        if (window.ReligionState && window.ReligionState.invalidateFollowerIndex) window.ReligionState.invalidateFollowerIndex();
                        return { success: true };
                    },
                    afterCommit: function () {
                        if (window.FamilyState && window.FamilyState._transactionFlushNotifications) window.FamilyState._transactionFlushNotifications();
                        if (window.FamilyCommands && window.FamilyCommands._transactionFlushSideEffects) window.FamilyCommands._transactionFlushSideEffects();
                        if (window.ReligionCommands && window.ReligionCommands._transactionFlushEvents) window.ReligionCommands._transactionFlushEvents();
                    }
                }
            ]
        });
        if (!result.success) {
            return {
                success: false,
                code: result.code || 'CHARACTER_CREATION_FAILED',
                reason: result.reason || 'Character creation transaction failed.',
                characterId: character.id,
                rollback: { success: result.rolledBack === true, failures: result.rollbackErrors || [] }
            };
        }
        return _ok({ data: character });
    }

    // =========================================================================
    // 5. PUBLIC - SINGLE CREATION
    // =========================================================================

    function createCharacter(data, options) {
        if (_isMissing(data)) data = {};
        if (!_isPlainObject(data)) {
            return _fail('Character data must be a plain object.');
        }
        if (!_isMissing(options) && !_isPlainObject(options)) {
            return _fail('Options must be a plain object.');
        }

        return _createCharacterInternal(data, options);
    }

    /**
     * Inserts a character that the caller has already built via
     * buildCharacter (or an equivalent factory). Skips buildCharacter
     * but validates the record shape first.
     *
     * Idempotency: if a character with the same id already exists,
     * CharacterState.addCharacter refuses the insert and this command
     * surfaces that failure unchanged.
     */
    function createCharacterFromData(builtCharacter) {
        var validation = window.validateBuiltCharacter(builtCharacter);
        if (!validation.ok) {
            return _fail(validation.reason);
        }

        var inserted = CS.addCharacter(builtCharacter);
        if (!inserted.success) {
            return _fail(inserted.reason || 'CharacterState refused insertion.');
        }
        return _ok({ data: builtCharacter });
    }

    // =========================================================================
    // 6. PUBLIC - RANDOM CREATION
    // =========================================================================

    function createRandomCharacter(options) {
        if (_isMissing(options)) options = {};
        if (!_isPlainObject(options)) {
            return _fail('Options must be a plain object.');
        }

        if (typeof window.generateRandomCharacterData !== 'function') {
            return _fail('character-generator.js is not loaded; random generation is unavailable.');
        }

        var generated = window.generateRandomCharacterData(options);
        if (!generated || generated.success !== true) {
            return _fail(generated && generated.reason
                ? generated.reason
                : 'Random generation failed.');
        }

        return _createCharacterInternal(generated.data, options);
    }

    // =========================================================================
    // 7. PUBLIC - BULK CREATION
    // =========================================================================

    function bulkCreateCharacters(dataArray, options) {
        if (!Array.isArray(dataArray)) {
            return {
                success: false,
                reason: 'Expected an array of character data.',
                count: 0,
                data: [],
                errors: []
            };
        }
        if (dataArray.length === 0) {
            return { success: true, count: 0, data: [], errors: [] };
        }
        if (!_isMissing(options) && !_isPlainObject(options)) {
            return {
                success: false,
                reason: 'Options must be a plain object.',
                count: 0,
                data: [],
                errors: []
            };
        }

        var currentYear = _isMissing(options) || _isMissing(options.currentYear)
            ? window.getCurrentYear()
            : options.currentYear;

        var built = [];
        for (var i = 0; i < dataArray.length; i++) {
            var data = dataArray[i];
            if (_isMissing(data)) data = {};
            if (!_isPlainObject(data)) {
                return {
                    success: false,
                    reason: 'Entry at index ' + i + ' is not a plain object.',
                    count: 0,
                    data: [],
                    errors: []
                };
            }

            var result = window.buildCharacter(data, { currentYear: currentYear });
            if (!result.success) {
                return {
                    success: false,
                    reason: 'Entry at index ' + i + ' failed: ' + result.reason,
                    count: 0,
                    data: [],
                    errors: []
                };
            }
            built.push({ data: data, character: result.data });
        }

        var characters = [];
        for (var j = 0; j < built.length; j++) {
            characters.push(built[j].character);
        }

        var transaction = window.CrossDomainTransaction;
        if (!transaction || typeof transaction.execute !== 'function') {
            return { success: false, reason: 'CrossDomainTransaction is required for atomic character creation.', count: 0, data: [], errors: [] };
        }
        var result = transaction.execute({
            context: { entries: built, characters: characters, options: options },
            persist: function () {
                return typeof window.saveMasterData === 'function'
                    && window.saveMasterData() === true;
            },
            participants: [
                {
                    name: 'characters',
                    snapshot: function () {
                        if (!window.masterData || !window.masterData.data || !Array.isArray(window.masterData.data.characters)) throw new Error('Canonical character collection is unavailable.');
                        return JSON.parse(JSON.stringify(window.masterData.data.characters));
                    },
                    apply: function (ctx) {
                        var inserted = CS.addCharacters(ctx.characters);
                        return inserted && inserted.success ? { success: true } : { success: false, reason: inserted && inserted.reason || 'CharacterState refused batch insertion.' };
                    },
                    rollback: function (snapshot) {
                        if (!window.masterData || !window.masterData.data) return { success: false, reason: 'Canonical character collection unavailable during rollback.' };
                        window.masterData.data.characters = JSON.parse(JSON.stringify(snapshot));
                        if (typeof CS.refresh === 'function') CS.refresh();
                        if (typeof CS._transactionDiscardChanges === 'function') CS._transactionDiscardChanges();
                        return { success: true };
                    },
                    afterCommit: function () {
                        if (typeof CS._transactionFlushChanges === 'function') CS._transactionFlushChanges();
                    }
                },
                {
                    name: 'family',
                    snapshot: function () {
                        return window.FamilyState && typeof window.FamilyState.snapshot === 'function' ? window.FamilyState.snapshot() : [];
                    },
                    apply: function (ctx) {
                        for (var k = 0; k < ctx.entries.length; k++) {
                            var entry = ctx.entries[k];
                            var familyResult = _establishFamilyEdges(entry.character.id, ctx.options, entry.character.birthYear);
                            if (!familyResult.ok) return { success: false, reason: 'Entry ' + k + ': ' + familyResult.reason };
                            var religionResult = _establishReligionEdge(entry.character.id, entry.data);
                            if (!religionResult.ok) return { success: false, reason: 'Entry ' + k + ': ' + religionResult.reason };
                        }
                        return { success: true };
                    },
                    rollback: function (snapshot) {
                        if (!window.FamilyState || typeof window.FamilyState.replaceAll !== 'function') return { success: false, reason: 'FamilyState.replaceAll unavailable.' };
                        if (!window.FamilyState.replaceAll(snapshot)) return { success: false, reason: 'Family edges could not be restored.' };
                        window.masterData.data.parentChildEdges = window.FamilyState.snapshot();
                        if (window.FamilyState._transactionDiscardNotifications) window.FamilyState._transactionDiscardNotifications();
                        if (window.FamilyCommands && window.FamilyCommands._transactionDiscardSideEffects) window.FamilyCommands._transactionDiscardSideEffects();
                        if (window.ReligionCommands && window.ReligionCommands._transactionDiscardEvents) window.ReligionCommands._transactionDiscardEvents();
                        if (window.ReligionState && window.ReligionState.invalidateFollowerIndex) window.ReligionState.invalidateFollowerIndex();
                        return { success: true };
                    },
                    afterCommit: function () {
                        if (window.FamilyState && window.FamilyState._transactionFlushNotifications) window.FamilyState._transactionFlushNotifications();
                        if (window.FamilyCommands && window.FamilyCommands._transactionFlushSideEffects) window.FamilyCommands._transactionFlushSideEffects();
                        if (window.ReligionCommands && window.ReligionCommands._transactionFlushEvents) window.ReligionCommands._transactionFlushEvents();
                    }
                }
            ]
        });
        if (!result.success) {
            return {
                success: false,
                reason: result.reason || 'Atomic batch creation failed.',
                code: result.code,
                rollbackFailed: result.rolledBack !== true,
                count: 0,
                data: [],
                errors: [{ reason: result.reason || 'Atomic batch creation failed.', rollback: result.rollbackErrors || [] }]
            };
        }
        return { success: true, partial: false, rollbackFailed: false, count: characters.length, data: characters, errors: [] };
    }

    // =========================================================================
    // 8. EXPORTS
    // =========================================================================

    window.CharacterCreationCommands = {
        createCharacter: createCharacter,
        createCharacterFromData: createCharacterFromData,
        createRandomCharacter: createRandomCharacter,
        bulkCreateCharacters: bulkCreateCharacters
    };

    if (typeof module !== 'undefined' && module.exports) {
        module.exports = window.CharacterCreationCommands;
    }
})();
