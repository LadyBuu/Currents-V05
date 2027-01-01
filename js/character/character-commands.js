// js/character/character-commands.js
/**
 * =============================================================================
 * STILL WATERS - CHARACTER COMMANDS (js/character/character-commands.js)
 * =============================================================================
 *
 * LOCATION: js/character/character-commands.js
 *
 * Mutation boundary for character-owned state.
 *
 * SCOPE:
 *   - Character-owned field updates
 *   - Trait array management on the character record
 *   - Profession array management on the character record
 *   - Rank assignment array management on the character record
 *   - Surname history mutations (add / revert / update-entry /
 *     delete-entry / update-birth-surname)
 *   - Religion assignment orchestration (delegates to ReligionCommands)
 *   - Religion field writers (religionId, religionHistory) — the only
 *     sanctioned writers for these character-owned fields.
 *     ReligionCommands and ReligionInheritance route through these.
 *   - Religion history entry edits and deletions (in-place correction
 *     of existing conversion events; does NOT change religionId)
 *   - Bulk character-owned field updates
 *   - Death transition (markDeceased) — the single canonical writer of
 *     isDeceased and its associated fields
 *   - Education field writers (education, educationHistory, subjectProgress,
 *     isLiterate) — the only sanctioned writers for these character-owned
 *     fields. EducationCommands and EducationLearning route through these.
 *   - Rank field writers (rankAssignments, activeRankId, activeRankNumber) —
 *     the only sanctioned writers for these character-owned fields.
 *     RankCommands and RankAssignment route through these.
 *
 * OUT OF SCOPE:
 *   - Character creation           -> character-creation-commands.js
 *   - Character deletion           -> character-deletion-commands.js
 *   - Family mutations             -> family-commands.js
 *   - Mortality policy             -> mortality-rules.js
 *   - Lifecycle orchestration      -> character-lifecycle.js
 *   - Persistence mechanics        -> character-state.js
 *   - Cross-domain events, toasts  -> caller
 *   - Education policy             -> education-rules.js
 *   - Education orchestration      -> education-commands.js
 *   - Rank policy                  -> rank-rules.js
 *   - Rank orchestration           -> rank-commands.js / rank-assignment.js
 *   - Trait vocabulary             -> constants/character-traits.js
 *   - Trait acquisition policy     -> caller (there is none)
 *   - Religion vocabulary          -> religion-constants.js
 *   - Religion law/canonical data  -> religion-commands.js
 *   - Religion rules               -> religion-rules.js
 *
 * DEATH TRANSITION AND CORRECTION:
 *   markDeceased(characterId, deathData, options) is the ONLY function
 *   that transitions isDeceased to true. It validates via
 *   MortalityRules.validateDeath, then calls CharacterState.updateCharacter
 *   once. It does not dispatch family/relationship/rank/succession
 *   consequences; the caller (CharacterLifecycle.killCharacter or a UI
 *   command) is responsible for that.
 *
 *   updateDeathRecord(characterId, patch) is the correction path for an
 *   ALREADY deceased character. It cannot change life state, murder/
 *   execution identity, or the character's killer. It validates the
 *   resulting record with MortalityRules.validateDeathRecord and validates
 *   death-year consistency when birth-year data is available.

 *   restoreLiving(characterId) is the explicit correction path for
 *   returning a deceased character to living status. It clears the current
 *   death fields but does not reverse relationship, rank, leadership,
 *   household, or enterprise consequences already recorded by other domains.
 *
 *   deathData is a plain object:
 *   {
 *     deathYear,             number, required
 *     deathCause,            string, required; stable id
 *     deathCauseDetail,      string, optional
 *     deathNotes,            string, optional
 *     isMurder,              boolean, optional
 *     killerId,              string, optional; required when isMurder
 *     murderMotive,          string, optional
 *     murderMethod,          string, optional
 *     isExecution,           boolean, optional
 *     executionReason,       string, optional; required when isExecution
 *     executionMethod,       string, optional
 *     executionLocation,     string, optional
 *   }
 *
 *   options is optional and supports:
 *   {
 *     referenceYear,         number, optional.
 *                            The year to treat as "now" for death-year
 *                            validation. Defaults to window.getCurrentYear().
 *                            This exists because CharacterLifecycle
 *                            simulates multi-year advances: a death in
 *                            year N+K is ahead of wall-clock current year,
 *                            so validating against getCurrentYear() would
 *                            reject every death after the first simulated
 *                            year. The simulation passes the simulated
 *                            year here. UI callers and direct commands
 *                            omit it and get the wall-clock behaviour.
 *
 *                            VALIDATION CONTRACT: when referenceYear is
 *                            supplied and is not a valid world year, the
 *                            command REFUSES with a structured reason.
 *                            It does NOT silently fall back to
 *                            getCurrentYear(). Silent fallback would
 *                            mask a caller bug and record the death at
 *                            the wrong year. See REFERENCE YEAR
 *                            VALIDATION in the module header.
 *   }
 *
 * REFERENCE YEAR VALIDATION:
 *   markDeceased validates options.referenceYear when supplied. The two
 *   supported states are:
 *
 *     - referenceYear omitted (undefined / null) → getCurrentYear()
 *     - referenceYear supplied and valid         → use as-is
 *
 *   A supplied-but-invalid referenceYear returns:
 *     { success: false, reason: 'referenceYear must be a valid world year.' }
 *
 *   This matches the codebase's documented "no silent fallbacks" rule
 *   (character-doc.txt §4). Prior revisions silently substituted
 *   getCurrentYear(), which hid caller bugs — a caller that passed
 *   10000 thinking it was valid got a death recorded at 1250 with no
 *   warning.
 *
 * RELIGION FIELDS:
 *   Two character-owned fields are written only by this module:
 *
 *     character.religionId        string | null.
 *     character.religionHistory   array of conversion events.
 *
 *   The generic updateCharacterFields / updateCharactersFields refuse
 *   these fields (they are in _DOMAIN_OWNED_FIELDS on the generic path).
 *   Use the dedicated writer below:
 *
 *     setReligion(characterId, religionId, options)
 *
 *   setReligion is the ONLY sanctioned write path for these fields.
 *   ReligionCommands.assignReligionToCharacter / convertCharacter /
 *   removeReligionFromCharacter all route through it, as does
 *   ReligionInheritance.inheritReligionForChild.
 *
 *   Prior to this revision, ReligionCommands wrote the fields directly on
 *   the object returned by window.getCharacterById. Under the documented
 *   load order, that object is a defensive projection (character-queries.js
 *   overrides accessors.js's live-entity version), so the writes were
 *   silently discarded and every religion assignment reported success
 *   while leaving canonical state unchanged. Routing through
 *   CharacterState.updateCharacter fixes that.
 *
 *   RELIGION HISTORY CORRECTION:
 *   setReligion APPENDS a conversion event. It does not correct or
 *   delete existing events. Two additional writers exist for that:
 *
 *     updateReligionHistoryEntry(characterId, index, patch)
 *       Edits a single existing event in place. Accepts a patch with
 *       any subset of { year, reason, notes, inherited, inheritedFrom }.
 *       Does NOT change character.religionId; changing the current
 *       religion goes through setReligion.
 *
 *     deleteReligionHistoryEntry(characterId, index)
 *       Removes a single existing event. Does NOT change
 *       character.religionId; the current religion is a separate fact
 *       from its recorded history.
 *
 *   These two writers exist because the Identity tab allows the user to
 *   fix mistakes in recorded history. Without them, a typo in a
 *   conversion year could only be "fixed" by appending a second
 *   conversion, which is worse than the original bug. They are the
 *   ONLY sanctioned in-place editors for religionHistory.
 *
 * TRAITS:
 *   The character record carries `traits` as a domain-owned array of
 *   canonical trait ids (see constants/character-traits.js). Traits are
 *   writable only through this module's trait API:
 *
 *     getTraits(characterId)            -> string[]
 *     hasTrait(characterId, traitId)    -> boolean
 *     replaceTraits(characterId, list)  -> replace-all
 *     addTrait(characterId, traitId)    -> idempotent add
 *     removeTrait(characterId, traitId) -> idempotent remove
 *
 *   Traits are NOT character-owned from the perspective of the generic
 *   updateCharacterFields path: `traits` is in _DOMAIN_OWNED_FIELDS so
 *   that path refuses it. This is the same pattern professions and
 *   rankAssignments follow. The single write mechanism is
 *   CS.applyDomainFieldPatch.
 *
 *   TRAIT VOCABULARY CONTRACT:
 *   The canonical trait vocabulary (constants/character-traits.js,
 *   window.CHARACTER_TRAIT_VALUES) is a HARD dependency of the trait
 *   write path. It is NOT soft-failed.
 *
 *   The current contract matches character-factory.js:
 *     - missing vocabulary -> trait writes REFUSE, with a clear reason
 *     - unknown trait id    -> trait writes REFUSE
 *     - valid trait id      -> trait writes proceed
 *
 *   The refusal is at the write boundary, not at load, because
 *   character-commands.js is loaded in contexts (test harnesses,
 *   diagnostic tooling) where the vocabulary may legitimately be absent
 *   and only reads are used. Refusing at the write boundary keeps those
 *   contexts functional for their purpose while closing the write-path
 *   divergence.
 *
 * EDUCATION FIELDS:
 *   Four character-owned fields are written only by this module:
 *
 *     character.education         object, keyed by institutionId.
 *     character.educationHistory  array of history entries.
 *     character.subjectProgress   object, keyed by subject key.
 *     character.isLiterate        boolean mirror of the literacy subject.
 *
 *   The generic updateCharacterFields / updateCharactersFields refuse
 *   these four fields. Use the dedicated writers below.
 *
 *   Read-side contract:
 *   - getEducationRecord(id, institutionId) returns a CLONE of the
 *     per-institution entry. Mutating the returned object does not
 *     affect canonical state.
 *   - getEducationRecords(id) returns an array of CLONED entries.
 *   - getSubjectProgress(id, key) returns a CLONE of the per-subject
 *     entry.
 *   - getAllSubjectProgress(id) returns an array of CLONED entries.
 *
 * RANK FIELDS:
 *   Three character-owned fields are written only by this module:
 *
 *     character.rankAssignments   array of assignment records.
 *     character.activeRankId      string|null.
 *     character.activeRankNumber  number|null.
 *
 *   The generic updateCharacterFields / updateCharactersFields refuse
 *   these three fields. Use the dedicated writers below.
 *
 * PROFESSION SPECIALIZATIONS:
 *   `addProfessionSpecialization(characterId, roleId, specializationName)`
 *   appends a specialization to an existing profession entry on the
 *   character record. It is the sanctioned writer for the `specs` array
 *   on a profession. It routes through updateProfession (the
 *   character-commands-owned profession writer) rather than mutating
 *   character.professions directly.
 *
 *   Added for apprenticeship-commands.js (teachSpecialization path).
 *   Before this function existed, apprenticeship-commands.js had a
 *   load-time guard on CharacterCommands.addProfessionSpecialization
 *   that threw, blocking the entire apprenticeship module from loading.
 *
 * READ CONTRACT (ALL ID-SHAPED READS):
 *   Every read function in this module returns a fresh object. None of
 *   them leak the live canonical object returned by
 *   CharacterState.getLiveCharacterForMutation. If you add a new read
 *   function, clone whatever you return from the live record.
 *
 *   The single exception is CharacterState.getLiveCharacterForMutation
 *   itself — it is the module's sanctioned back door for mutation code
 *   (this file and CharacterDeletionCommands). Public reads in this
 *   file never use it directly to return data; they use it to locate
 *   the record, then clone from it.
 *
 * BATCH UPDATE ALIAS:
 *   `updateCharacters` is a synonym for `updateCharactersFields`. Both
 *   names point at the same function. The plural form matches the
 *   location-commands.js dependency surface
 *   (`CC.updateCharacters(changes)` — used by
 *   LocationCommands.deletePlace's character-cleanup sweep) and the
 *   location-bootstrap.js cross-domain check
 *   (`CharacterCommands.updateCharacters`). The historical name
 *   (`updateCharactersFields`) is preserved for any caller that already
 *   reaches for it. Both are exported; either works.
 *
 * DEPENDENCIES (REQUIRED):
 *   - character-state.js: CharacterState (getLiveCharacterForMutation,
 *                         updateCharacter, updateCharacters,
 *                         applyDomainFieldPatch, getAllCharacters)
 *   - time.js: getCurrentYear, isValidYear
 *   - ids.js: generateId (setReligion only)
 *
 * DEPENDENCIES (REQUIRED for trait writes only):
 *   - constants/character-traits.js (CHARACTER_TRAIT_VALUES)
 *     Loaded before this file in every production bootstrap. Test
 *     harnesses that only read characters may omit it; trait writes
 *     in such a harness will fail loudly with a clear reason, matching
 *     character-factory.js's behavior.
 *
 * DEPENDENCIES (OPTIONAL, called only when the feature is used):
 *   - religion-commands.js (ReligionCommands)
 *   - mortality-rules.js (MortalityRules) — required for markDeceased only
 *
 * CONTRACT:
 *   - Every public command returns { success: boolean, reason?: string, ... }.
 *   - Input is validated before any mutation.
 *   - No recursion guards. Commands may call other commands.
 *   - No fallback dependencies.
 *   - CharacterCommands NEVER touches window.masterData directly.
 *
 * ICON POLICY: No emojis. No icons.
 *
 * =============================================================================
 * REFACTOR HISTORY:
 *   Current revision (P1-8):
 *     - Added five commands for in-place correction of recorded history:
 *
 *         updateBirthSurname(characterId, newBirthSurname)
 *         updateSurnameChangeEntry(characterId, index, patch)
 *         deleteSurnameChangeEntry(characterId, index)
 *         updateReligionHistoryEntry(characterId, index, patch)
 *         deleteReligionHistoryEntry(characterId, index)
 *
 *       These exist because the Identity tab allows users to fix
 *       mistakes in recorded history. Prior revisions exposed only
 *       record (append) and revert-last (pop); a typo in an existing
 *       entry could not be corrected at all.
 *
 *       Contract notes for each are in their function headers.
 *
 *     - Header Surname history SCOPE line updated to name all five
 *       surname-history writers.
 *     - Header RELIGION FIELDS section extended with
 *       RELIGION HISTORY CORRECTION sub-section documenting the two
 *       new religion-history writers.
 *     - No existing command changed. No existing behaviour changed.
 *       Every export from the previous revision keeps its exact
 *       signature and return shape.
 *   Previous revision (P1-7):
 *     - Added addProfessionSpecialization(characterId, roleId,
 *       specializationName). Appends a specialization to the `specs`
 *       array on an existing profession entry. Routes through
 *       updateProfession, not direct mutation.
 *       Required by apprenticeship-commands.js's teachSpecialization
 *       path, which has a load-time guard on
 *       CharacterCommands.addProfessionSpecialization. Before this
 *       function existed, apprenticeship-commands.js threw at load
 *       with "character-commands.js must load first
 *       (CharacterCommands.addProfessionSpecialization missing)",
 *       blocking the entire apprenticeship module and every consumer
 *       of it.
 *     - Header PROFESSION SPECIALIZATIONS section added.
 *     - No other behavioural change to any existing command.
 *   Previous revision (P1-6):
 *     - Added `updateCharacters` alias to the exports. It points at the
 *       same function as `updateCharactersFields`. This closes the
 *       naming mismatch with location-commands.js::_cleanupCharactersAtPlaces
 *       (which calls CC.updateCharacters(changes)) and with
 *       location-bootstrap.js::_verifyCrossDomain (which checks for
 *       CharacterCommands.updateCharacters). Both callers use the
 *       plural form; CharacterCommands previously exported only
 *       updateCharactersFields. Fixed by adding the alias — no existing
 *       caller breaks, new callers get the name they expect.
 *     - markDeceased now REFUSES when options.referenceYear is supplied
 *       but not a valid world year. Prior revisions silently fell back
 *       to getCurrentYear(), which masked a caller bug and recorded
 *       the death at the wall-clock year. See REFERENCE YEAR
 *       VALIDATION in the module header.
 *     - Header BATCH UPDATE ALIAS and REFERENCE YEAR VALIDATION
 *       sections added.
 *     - No other behavioural change. Every existing export keeps the
 *       same name and behaviour.
 *   Previous revision (P1-5):
 *     - Added setReligion(characterId, religionId, options). The ONLY
 *       sanctioned writer for character.religionId and
 *       character.religionHistory. ReligionCommands
 *       (assignReligionToCharacter / convertCharacter /
 *       removeReligionFromCharacter) and ReligionInheritance
 *       (inheritReligionForChild) route through it.
 *     - ReligionCommands previously mutated the projection returned by
 *       window.getCharacterById directly. Under the documented load
 *       order, that projection is a defensive copy; the writes were
 *       silently discarded. Every religion assignment reported success
 *       while doing nothing. Fixed at the write boundary:
 *       setReligion uses CharacterState.updateCharacter so the write
 *       goes through the character-owned field allowlist, marks data
 *       dirty, invalidates accessor caches, and dispatches
 *       characterChanged.
 *     - Added a load-time generateId guard. setReligion uses
 *       window.generateId; ids.js is now a documented dependency.
 *     - Header SCOPE updated with the new writer.
 *     - Header RELIGION FIELDS section added, explaining why the
 *       setReligion boundary exists and what it replaces.
 *     - DEPENDENCIES updated: ids.js listed under REQUIRED.
 *     - No other behavioural change.
 *   Previous revision (P1-4):
 *     - Trait vocabulary is now a HARD dependency of the trait write path.
 *       _validateTraitId refuses when window.CHARACTER_TRAIT_VALUES is
 *       not an array; it no longer falls through to "accept any
 *       non-empty string".
 *     - _vocabularyAvailable() is retained but only used for diagnostics.
 *     - Header TRAITS section rewritten to document the hard-dependency
 *       contract.
 *   Previous revisions:
 *     - Renamed every _getLiveCharacterForMutation call to
 *       getLiveCharacterForMutation.
 *     - getEducationRecord / getSubjectProgress / getProfession now
 *       return cloned entries. Header READ CONTRACT section added.
 *     - Trait API added: getTraits, hasTrait, replaceTraits, setTraits
 *       (alias), addTrait, removeTrait.
 *     - traits added to _DOMAIN_OWNED_FIELDS.
 * =============================================================================
 */

(function () {
    'use strict';

    if (!window.CharacterState) {
        throw new Error(
            'character-commands.js requires character-state.js (CharacterState) to load first.'
        );
    }

    var CS = window.CharacterState;

    var _requiredStateMethods = [
        'updateCharacter',
        'updateCharacters',
        'applyDomainFieldPatch',
        'getLiveCharacterForMutation',
        'getAllCharacters'
    ];
    for (var _m = 0; _m < _requiredStateMethods.length; _m++) {
        var _methodName = _requiredStateMethods[_m];
        if (typeof CS[_methodName] !== 'function') {
            throw new Error(
                'character-commands.js: CharacterState.' + _methodName +
                ' is required.'
            );
        }
    }

    if (typeof window.getCurrentYear !== 'function') {
        throw new Error('character-commands.js requires time.js (getCurrentYear).');
    }
    if (typeof window.isValidYear !== 'function') {
        throw new Error('character-commands.js requires time.js (isValidYear).');
    }
    if (typeof window.generateId !== 'function') {
        throw new Error('character-commands.js requires ids.js (generateId).');
    }

    // =========================================================================
    // 1. RESULT HELPERS
    // =========================================================================

    // Mutation success means the canonical in-memory state accepted the
    // change. It does NOT mean localStorage has been written yet. CharacterState
    // schedules that write through markDataDirty(); callers can use persist()
    // when they require an immediate durable-save result.
    function _ok(data) {
        var result = {
            success: true,
            persisted: false,
            persistence: 'scheduled'
        };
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
        return { success: false, persisted: false, reason: reason };
    }

    // Force the pending character/domain changes to storage now. The return
    // value distinguishes an accepted in-memory mutation from a durable save.
    function persist() {
        if (typeof window.saveMasterData !== 'function') {
            return {
                success: false,
                persisted: false,
                reason: 'Storage saveMasterData() is not available.'
            };
        }
        if (window.saveMasterData() === true) {
            return { success: true, persisted: true };
        }
        var error = typeof window.getLastSaveError === 'function'
            ? window.getLastSaveError()
            : null;
        return {
            success: false,
            persisted: false,
            reason: error && error.message
                ? error.message
                : 'The browser could not write the changes to local storage.'
        };
    }

    // =========================================================================
    // 2. VALIDATION HELPERS
    // =========================================================================

    function _isMissing(v) {
        return v === undefined || v === null;
    }

    function _hasId(v) {
        return typeof v === 'string' && v.length > 0;
    }

    function _isNonEmptyString(v) {
        return typeof v === 'string' && v.trim() !== '';
    }

    function _isPlainObject(v) {
        if (v === null || typeof v !== 'object') return false;
        var proto = Object.getPrototypeOf(v);
        return proto === Object.prototype || proto === null;
    }

    function _isValidSkillLevel(v) {
        if (typeof v !== 'number' || !Number.isFinite(v)) return false;
        if (v < 0 || v > 100) return false;
        return true;
    }

    function _isValidProficiencyLevel(v) {
        if (typeof v !== 'number' || !Number.isFinite(v)) return false;
        if (v < 0 || v > 100) return false;
        return true;
    }

    function _isValidYearOrMissing(v) {
        if (_isMissing(v)) return true;
        return window.isValidYear(v) === true;
    }

    function _isValidSalaryOrMissing(v) {
        if (_isMissing(v)) return true;
        return typeof v === 'number' && Number.isFinite(v) && v >= 0;
    }

    function _resolveYear(value) {
        if (_isMissing(value)) return window.getCurrentYear();
        return value;
    }

    function _isValidIndex(v, length) {
        if (typeof v !== 'number' || !Number.isInteger(v)) return false;
        if (v < 0) return false;
        if (v >= length) return false;
        return true;
    }

    // =========================================================================
    // 3. DOMAIN-OWNED FIELD GATE
    // =========================================================================

    var _DOMAIN_OWNED_FIELDS = {
        traits: true,
        professions: true,
        employmentHistory: true,
        rankAssignments: true,
        activeRankId: true,
        activeRankNumber: true,
        relationships: true,
        friends: true,
        apprenticeshipDetails: true,
        apprentices: true,
        isDeleted: true,
        deletedAt: true,
        education: true,
        educationHistory: true,
        subjectProgress: true,
        isLiterate: true,
        religionId: true,
        religionHistory: true
    };

    function _collectDomainOwnedKeys(updates) {
        var found = [];
        for (var key in updates) {
            if (!Object.prototype.hasOwnProperty.call(updates, key)) continue;
            if (_DOMAIN_OWNED_FIELDS[key] === true) found.push(key);
        }
        return found;
    }

    // =========================================================================
    // 4. CHARACTER-OWNED FIELD UPDATES
    // =========================================================================

    function updateCharacterFields(characterId, updates) {
        if (!_hasId(characterId)) return _fail('Character id is required.');
        if (!_isPlainObject(updates)) return _fail('Updates must be a plain object.');

        if (Object.prototype.hasOwnProperty.call(updates, 'id')) {
            return _fail('Character id cannot be changed.');
        }

        var offenders = _collectDomainOwnedKeys(updates);
        if (offenders.length > 0) {
            return _fail(
                'Field(s) owned by another domain: ' + offenders.join(', ') +
                '. Use the owning domain\'s command.'
            );
        }

        if (typeof window.validateCharacterFieldUpdates !== 'function') {
            return _fail('CharacterFactory.validateCharacterFieldUpdates is required.');
        }
        var validation = window.validateCharacterFieldUpdates(updates);
        if (!validation || validation.success !== true) {
            return _fail(validation && validation.reason
                ? validation.reason
                : 'Character field validation failed.');
        }

        var result = CS.updateCharacter(characterId, validation.updates);
        if (!result || result.success !== true) {
            return _fail(result && result.reason
                ? result.reason
                : 'CharacterState refused the update.');
        }
        return _ok();
    }

    function updateCharacter(characterId, updates) {
        return updateCharacterFields(characterId, updates);
    }

    function updateCharactersFields(changes, options) {
        if (!Array.isArray(changes)) return _fail('changes must be an array.');
        if (changes.length === 0) return _ok();
        if (typeof window.validateCharacterFieldUpdates !== 'function') {
            return _fail('CharacterFactory.validateCharacterFieldUpdates is required.');
        }

        var validatedChanges = [];
        for (var i = 0; i < changes.length; i++) {
            var change = changes[i];
            if (!change || typeof change !== 'object') {
                return _fail('Change at index ' + i + ' is not an object.');
            }
            if (!_hasId(change.id)) {
                return _fail('Change at index ' + i + ' has no id.');
            }
            if (!_isPlainObject(change.updates)) {
                return _fail('Change at index ' + i + ' has no updates object.');
            }
            if (Object.prototype.hasOwnProperty.call(change.updates, 'id')) {
                return _fail('Change at index ' + i + ' attempts to change id.');
            }
            var offenders = _collectDomainOwnedKeys(change.updates);
            if (offenders.length > 0) {
                return _fail(
                    'Change at index ' + i + ': field(s) owned by another domain: ' +
                    offenders.join(', ')
                );
            }
            var validation = window.validateCharacterFieldUpdates(change.updates);
            if (!validation || validation.success !== true) {
                return _fail(
                    'Change at index ' + i + ': ' +
                    (validation && validation.reason
                        ? validation.reason
                        : 'Character field validation failed.')
                );
            }
            validatedChanges.push({ id: change.id, updates: validation.updates });
        }

        options = options || {};
        var result = CS.updateCharacters(validatedChanges, options);
        if (!result || result.success !== true) {
            return _fail(result && result.reason
                ? result.reason
                : 'CharacterState refused the batch update.');
        }
        return _ok({ characterIds: result.characterIds || [], deferred: options.deferCommit === true });
    }

    // =========================================================================
    // 5. RELIGION FIELD WRITER
    // =========================================================================
    //
    // religionId and religionHistory are character-owned fields (they are
    // in CharacterState._CHARACTER_OWNED_FIELDS). This command is the
    // ONLY sanctioned writer for them. Every mutation goes through
    // CharacterState.updateCharacter so that:
    //
    //   - the write hits canonical state (not a projection),
    //   - _emitChange fires: markDataDirty + invalidateAccessorCaches +
    //     characterChanged event,
    //   - accessor caches are invalidated before any subsequent read.
    //
    // ReligionCommands and ReligionInheritance route through this.
    // Nothing else may write the fields.
    //
    // IDEMPOTENCY:
    //   If religionId is already the requested value, the command returns
    //   success with unchanged: true and does NOT append a history event.
    //   The history array grows only on an actual change.
    //
    // OPTIONS:
    //   year               number, optional. Year of the conversion.
    //   reason             string, optional. Conversion reason id.
    //   notes              string, optional.
    //   inherited          boolean, optional. True if inherited.
    //   inheritedFrom      string, optional. 'mother'|'father'|'both'|'location'.
    //   fromReligionName   string, optional. Snapshot of the previous
    //                      religion's display name (avoids a cross-domain
    //                      read here).
    //   toReligionName     string, optional. Snapshot of the new
    //                      religion's display name.
    //
    // The command does NOT look up religion records. Callers supply the
    // snapshot names. This keeps character-commands.js free of any
    // dependency on ReligionQueries.

    function setReligion(characterId, religionId, options) {
        if (!_hasId(characterId)) return _fail('Character id is required.');
        if (!_isMissing(religionId) && !_hasId(religionId)) {
            return _fail('religionId must be a non-empty string or null.');
        }
        if (!_isMissing(options) && !_isPlainObject(options)) {
            return _fail('options must be a plain object when provided.');
        }

        var character = CS.getLiveCharacterForMutation(characterId);
        if (!character) return _fail('Character not found.');
        if (character.isDeleted === true) {
            return _fail('Character is soft-deleted. Restore first to modify.');
        }

        var resolvedReligionId = _isMissing(religionId) ? null : religionId;
        var previousReligionId = _isMissing(character.religionId)
            ? null
            : character.religionId;

        if (previousReligionId === resolvedReligionId) {
            return _ok({
                religionId: resolvedReligionId,
                unchanged: true
            });
        }

        var opts = _isPlainObject(options) ? options : {};
        var year = _resolveYear(opts.year);

        var history = Array.isArray(character.religionHistory)
            ? character.religionHistory.slice()
            : [];

        var event = {
            id: window.generateId('conversion'),
            characterId: characterId,
            fromReligionId: previousReligionId,
            fromReligionName: _isMissing(opts.fromReligionName)
                ? null
                : String(opts.fromReligionName),
            toReligionId: resolvedReligionId,
            toReligionName: _isMissing(opts.toReligionName)
                ? null
                : String(opts.toReligionName),
            year: year,
            reason: _isMissing(opts.reason) ? 'personal' : String(opts.reason),
            notes: _isMissing(opts.notes) ? '' : String(opts.notes),
            inherited: opts.inherited === true,
            inheritedFrom: _isMissing(opts.inheritedFrom)
                ? null
                : String(opts.inheritedFrom),
            timestamp: Date.now()
        };

        history.push(event);

        var update = CS.updateCharacter(characterId, {
            religionId: resolvedReligionId,
            religionHistory: history,
            updatedAt: Date.now()
        });
        if (!update || update.success !== true) {
            return _fail(update && update.reason
                ? update.reason
                : 'CharacterState refused the religion write.');
        }

        return _ok({
            religionId: resolvedReligionId,
            previousReligionId: previousReligionId,
            conversion: event,
            unchanged: false
        });
    }

    // =========================================================================
    // 6. RELIGION HISTORY CORRECTION WRITERS
    // =========================================================================
    //
    // setReligion APPENDS a conversion event. These two writers EDIT or
    // REMOVE an existing event. They exist because a recorded conversion
    // can contain a mistake (wrong year, wrong reason, wrong note) that
    // cannot be fixed by appending another conversion.
    //
    // Neither writer changes character.religionId. The current religion
    // is a separate fact from the recorded history; changing the current
    // religion goes through setReligion.

    /**
     * Edits a single existing religion-history event in place.
     *
     * Accepts a patch with any subset of:
     *   year              number | null
     *   reason            string
     *   notes             string
     *   inherited         boolean
     *   inheritedFrom     string | null
     *
     * The fields id, characterId, fromReligionId, fromReligionName,
     * toReligionId, toReligionName, and timestamp are NOT editable.
     * Changing a conversion's endpoints or its identity is not a
     * "correction"; it is a different conversion. Use setReligion to
     * record a new conversion event.
     *
     * Does NOT change character.religionId.
     *
     * @param {string} characterId
     * @param {number} index  zero-based index into character.religionHistory
     * @param {Object} patch
     * @returns {{ success: boolean, reason?: string, entry?: Object }}
     */
    function updateReligionHistoryEntry(characterId, index, patch) {
        if (!_hasId(characterId)) return _fail('Character id is required.');
        if (typeof index !== 'number' || !Number.isInteger(index) || index < 0) {
            return _fail('index must be a non-negative integer.');
        }
        if (!_isPlainObject(patch)) {
            return _fail('patch must be a plain object.');
        }

        var character = CS.getLiveCharacterForMutation(characterId);
        if (!character) return _fail('Character not found.');
        if (character.isDeleted === true) {
            return _fail('Character is soft-deleted. Restore first to modify.');
        }

        var history = Array.isArray(character.religionHistory)
            ? character.religionHistory.slice()
            : [];
        if (!_isValidIndex(index, history.length)) {
            return _fail('Religion history entry not found at index ' + index + '.');
        }

        var current = history[index];
        if (!current || typeof current !== 'object') {
            return _fail('Religion history entry at index ' + index +
                         ' is malformed.');
        }

        var next = {
            id: current.id,
            characterId: current.characterId,
            fromReligionId: current.fromReligionId,
            fromReligionName: current.fromReligionName,
            toReligionId: current.toReligionId,
            toReligionName: current.toReligionName,
            year: current.year,
            reason: current.reason,
            notes: current.notes,
            inherited: current.inherited,
            inheritedFrom: current.inheritedFrom,
            timestamp: current.timestamp
        };

        if (Object.prototype.hasOwnProperty.call(patch, 'year')) {
            if (!_isMissing(patch.year) && !_isValidYearOrMissing(patch.year)) {
                return _fail('year must be a valid world year or null.');
            }
            next.year = _isMissing(patch.year) ? null : patch.year;
        }
        if (Object.prototype.hasOwnProperty.call(patch, 'reason')) {
            if (!_isMissing(patch.reason) && typeof patch.reason !== 'string') {
                return _fail('reason must be a string when provided.');
            }
            next.reason = _isMissing(patch.reason) ? 'personal' : String(patch.reason);
        }
        if (Object.prototype.hasOwnProperty.call(patch, 'notes')) {
            if (!_isMissing(patch.notes) && typeof patch.notes !== 'string') {
                return _fail('notes must be a string when provided.');
            }
            next.notes = _isMissing(patch.notes) ? '' : String(patch.notes);
        }
        if (Object.prototype.hasOwnProperty.call(patch, 'inherited')) {
            next.inherited = patch.inherited === true;
        }
        if (Object.prototype.hasOwnProperty.call(patch, 'inheritedFrom')) {
            if (!_isMissing(patch.inheritedFrom)
                && typeof patch.inheritedFrom !== 'string') {
                return _fail('inheritedFrom must be a string or null.');
            }
            next.inheritedFrom = _isMissing(patch.inheritedFrom)
                ? null
                : String(patch.inheritedFrom);
        }

        history[index] = next;

        var update = CS.updateCharacter(characterId, {
            religionHistory: history,
            updatedAt: Date.now()
        });
        if (!update || update.success !== true) {
            return _fail(update && update.reason
                ? update.reason
                : 'CharacterState refused the religion-history write.');
        }

        return _ok({ entry: next, index: index });
    }

    /**
     * Removes a single existing religion-history event.
     *
     * Does NOT change character.religionId. If the current religion was
     * set by the event being removed, the character's current religion
     * remains what it is; the deleted event is simply no longer part of
     * the recorded history.
     *
     * @param {string} characterId
     * @param {number} index
     * @returns {{ success: boolean, reason?: string, removed?: Object }}
     */
    function deleteReligionHistoryEntry(characterId, index) {
        if (!_hasId(characterId)) return _fail('Character id is required.');
        if (typeof index !== 'number' || !Number.isInteger(index) || index < 0) {
            return _fail('index must be a non-negative integer.');
        }

        var character = CS.getLiveCharacterForMutation(characterId);
        if (!character) return _fail('Character not found.');
        if (character.isDeleted === true) {
            return _fail('Character is soft-deleted. Restore first to modify.');
        }

        var history = Array.isArray(character.religionHistory)
            ? character.religionHistory.slice()
            : [];
        if (!_isValidIndex(index, history.length)) {
            return _fail('Religion history entry not found at index ' + index + '.');
        }

        var removed = history.splice(index, 1)[0];

        var update = CS.updateCharacter(characterId, {
            religionHistory: history,
            updatedAt: Date.now()
        });
        if (!update || update.success !== true) {
            return _fail(update && update.reason
                ? update.reason
                : 'CharacterState refused the religion-history write.');
        }

        return _ok({ removed: removed, index: index });
    }

    // =========================================================================
    // 7. TRAIT NORMALISATION AND WRITE
    // =========================================================================
    //
    // Traits are canonical trait ids (see constants/character-traits.js).
    // The write path uses CS.applyDomainFieldPatch — the same mechanism
    // professions and rankAssignments use.
    //
    // TRAIT VOCABULARY CONTRACT (see header):
    //   The vocabulary (window.CHARACTER_TRAIT_VALUES) is REQUIRED for
    //   every trait write. This matches character-factory.js's contract.
    //   A write that cannot resolve the vocabulary refuses with a clear
    //   reason rather than accepting arbitrary strings.
    //
    // _vocabularyAvailable() is retained for diagnostics only. It does
    // NOT gate the write path — the write path's _validateTraitId
    // refuses without the vocabulary regardless of what
    // _vocabularyAvailable returns.

    function _vocabularyAvailable() {
        return Array.isArray(window.CHARACTER_TRAIT_VALUES);
    }

    function _validateTraitId(traitId) {
        if (typeof traitId !== 'string' || traitId.length === 0) {
            return { ok: false, reason: 'Trait id must be a non-empty string.' };
        }

        if (!_vocabularyAvailable()) {
            return {
                ok: false,
                reason: 'character-traits.js is not loaded; cannot validate ' +
                    'trait id. Load js/core/constants/character-traits.js ' +
                    'before writing traits.'
            };
        }

        if (window.CHARACTER_TRAIT_VALUES.indexOf(traitId) === -1) {
            return { ok: false, reason: 'Unknown trait: "' + traitId + '".' };
        }

        return { ok: true };
    }

    /**
     * Normalises a caller-supplied trait array.
     *
     * - Rejects non-arrays.
     * - Rejects non-string entries.
     * - Rejects duplicates.
     * - Rejects unknown ids (the vocabulary is required).
     * - Returns a fresh array.
     */
    function _normaliseTraits(traits) {
        if (!Array.isArray(traits)) {
            return { ok: false, reason: 'traits must be an array.' };
        }
        var seen = {};
        var out = [];
        for (var i = 0; i < traits.length; i++) {
            var entry = traits[i];
            var check = _validateTraitId(entry);
            if (!check.ok) {
                return {
                    ok: false,
                    reason: 'traits[' + i + ']: ' + check.reason
                };
            }
            if (seen[entry] === true) {
                return {
                    ok: false,
                    reason: 'traits[' + i + '] is a duplicate: "' + entry + '".'
                };
            }
            seen[entry] = true;
            out.push(entry);
        }
        return { ok: true, traits: out };
    }

    function _normaliseTraitHistory(history) {
        if (!Array.isArray(history)) return [];
        var result = [];
        for (var i = 0; i < history.length; i++) {
            var entry = history[i];
            if (!entry || typeof entry.year !== 'number' ||
                !_isValidYearOrMissing(entry.year) || !Array.isArray(entry.traits)) continue;
            var normalised = _normaliseTraits(entry.traits);
            if (!normalised.ok) continue;
            result.push({
                year: entry.year,
                traits: normalised.traits,
                sequence: typeof entry.sequence === 'number' && isFinite(entry.sequence)
                    ? entry.sequence : i,
                source: typeof entry.source === 'string' ? entry.source : 'recorded'
            });
        }
        return result.sort(function (a, b) { return a.year - b.year || a.sequence - b.sequence; });
    }

    function getTraitsAtYear(characterId, year) {
        if (!_hasId(characterId) || typeof year !== 'number' ||
            !_isValidYearOrMissing(year)) return null;
        var character = CS.getLiveCharacterForMutation(characterId);
        if (!character || character.isDeleted === true) return null;
        var history = _normaliseTraitHistory(character.traitHistory);
        var selected = null;
        for (var i = 0; i < history.length; i++) {
            if (history[i].year > year) break;
            selected = history[i];
        }
        if (selected) {
            return {
                characterId: characterId,
                year: year,
                traits: selected.traits.slice(),
                historicalUnknown: false
            };
        }
        var currentYear = _professionCurrentYear();
        if (currentYear === year) {
            return {
                characterId: characterId,
                year: year,
                traits: Array.isArray(character.traits) ? character.traits.slice() : [],
                historicalUnknown: false
            };
        }
        return {
            characterId: characterId,
            year: year,
            traits: null,
            historicalUnknown: true
        };
    }

    function _writeTraits(characterId, nextTraits, nextHistory) {
        var result = CS.applyDomainFieldPatch(characterId, {
            traits: nextTraits,
            traitHistory: nextHistory
        });
        if (!result || result.success !== true) {
            return _fail(result && result.reason
                ? result.reason
                : 'CharacterState refused the trait write.');
        }
        return _ok();
    }

    function _saveTraitSnapshot(characterId, character, nextTraits, effectiveYear) {
        var projection = getTraitsAtYear(characterId, effectiveYear);
        if (projection && projection.historicalUnknown !== true &&
            JSON.stringify(projection.traits) === JSON.stringify(nextTraits)) {
            return _ok({ traits: nextTraits.slice(), effectiveYear: effectiveYear, unchanged: true });
        }
        var history = _normaliseTraitHistory(character.traitHistory);
        if (history.length === 0) {
            history.push({
                year: effectiveYear,
                traits: Array.isArray(character.traits) ? character.traits.slice() : [],
                sequence: 0,
                source: 'legacy-baseline'
            });
        }
        var sequence = history.reduce(function (max, entry) {
            return Math.max(max, entry.sequence);
        }, 0) + 1;
        history.push({
            year: effectiveYear,
            traits: nextTraits.slice(),
            sequence: sequence,
            source: 'traits-updated'
        });
        history.sort(function (a, b) { return a.year - b.year || a.sequence - b.sequence; });
        var writeResult = _writeTraits(characterId, nextTraits, history);
        if (!writeResult.success) return writeResult;
        return _ok({ traits: nextTraits.slice(), effectiveYear: effectiveYear, unchanged: false });
    }

    function _traitEffectiveYear(options) {
        var year = options && options.effectiveYear !== undefined
            ? options.effectiveYear : _professionCurrentYear();
        return typeof year === 'number' && isFinite(year) &&
            Math.floor(year) === year && year >= 1 ? year : null;
    }

    // =========================================================================
    // 8. TRAIT API
    // =========================================================================

    /**
     * Returns the character's traits as a fresh array. Missing character
     * or missing/absent traits yields [].
     */
    function getTraits(characterId) {
        if (!_hasId(characterId)) return [];
        var character = CS.getLiveCharacterForMutation(characterId);
        if (!character || !Array.isArray(character.traits)) return [];
        return character.traits.slice();
    }

    /**
     * True iff the character currently has the given trait.
     */
    function hasTrait(characterId, traitId) {
        if (!_hasId(characterId)) return false;
        if (typeof traitId !== 'string' || traitId.length === 0) return false;
        var character = CS.getLiveCharacterForMutation(characterId);
        if (!character || !Array.isArray(character.traits)) return false;
        return character.traits.indexOf(traitId) !== -1;
    }

    /**
     * Replaces the character's entire trait array.
     */
    function replaceTraits(characterId, traits, options) {
        options = options || {};
        if (!_hasId(characterId)) return _fail('Character id is required.');
        if (!Array.isArray(traits)) return _fail('traits must be an array.');

        var character = CS.getLiveCharacterForMutation(characterId);
        if (!character) return _fail('Character not found.');
        if (character.isDeleted === true) {
            return _fail('Character is soft-deleted. Restore first to modify.');
        }
        var effectiveYear = _traitEffectiveYear(options);
        if (effectiveYear === null) return _fail('A valid effectiveYear is required to record trait history.');
        var normalised = _normaliseTraits(traits);
        if (!normalised.ok) return _fail(normalised.reason);
        return _saveTraitSnapshot(characterId, character, normalised.traits, effectiveYear);
    }

    function setTraits(characterId, traits, options) {
        return replaceTraits(characterId, traits, options);
    }

    function addTrait(characterId, traitId, options) {
        options = options || {};
        if (!_hasId(characterId)) return _fail('Character id is required.');
        var check = _validateTraitId(traitId);
        if (!check.ok) return _fail(check.reason);
        var character = CS.getLiveCharacterForMutation(characterId);
        if (!character) return _fail('Character not found.');
        if (character.isDeleted === true) {
            return _fail('Character is soft-deleted. Restore first to modify.');
        }
        var effectiveYear = _traitEffectiveYear(options);
        if (effectiveYear === null) return _fail('A valid effectiveYear is required to record trait history.');
        var projection = getTraitsAtYear(characterId, effectiveYear);
        var existing = projection && projection.historicalUnknown !== true
            ? projection.traits.slice()
            : (Array.isArray(character.traits) ? character.traits.slice() : []);
        if (existing.indexOf(traitId) !== -1) {
            return _ok({ traits: existing, effectiveYear: effectiveYear, unchanged: true });
        }
        existing.push(traitId);
        return _saveTraitSnapshot(characterId, character, existing, effectiveYear);
    }

    function removeTrait(characterId, traitId, options) {
        options = options || {};
        if (!_hasId(characterId)) return _fail('Character id is required.');
        if (typeof traitId !== 'string' || traitId.length === 0) {
            return _fail('Trait id must be a non-empty string.');
        }
        var character = CS.getLiveCharacterForMutation(characterId);
        if (!character) return _fail('Character not found.');
        if (character.isDeleted === true) {
            return _fail('Character is soft-deleted. Restore first to modify.');
        }
        var effectiveYear = _traitEffectiveYear(options);
        if (effectiveYear === null) return _fail('A valid effectiveYear is required to record trait history.');
        var projection = getTraitsAtYear(characterId, effectiveYear);
        var existing = projection && projection.historicalUnknown !== true
            ? projection.traits.slice()
            : (Array.isArray(character.traits) ? character.traits.slice() : []);
        var idx = existing.indexOf(traitId);
        if (idx === -1) {
            return _ok({ traits: existing, effectiveYear: effectiveYear, unchanged: true });
        }
        existing.splice(idx, 1);
        return _saveTraitSnapshot(characterId, character, existing, effectiveYear);
    }


    // =========================================================================
    // 9. DEATH TRANSITION (markDeceased)
    // =========================================================================

    function _requireMortalityRules() {
        if (typeof window.MortalityRules === 'undefined') {
            return { ok: false, reason: 'mortality-rules.js is not loaded.' };
        }
        if (typeof window.MortalityRules.validateDeath !== 'function') {
            return { ok: false, reason: 'MortalityRules.validateDeath is required.' };
        }
        return { ok: true };
    }

    /**
     * Marks a character as deceased. The single canonical death writer.
     *
     * @param {string} characterId
     * @param {Object} deathData
     * @param {Object} [options]
     * @param {number} [options.referenceYear]
     * @returns { success, reason?, deathRecord? }
     */
    function markDeceased(characterId, deathData, options) {
        if (!_hasId(characterId)) return _fail('Character id is required.');
        if (!_isPlainObject(deathData)) {
            return _fail('deathData must be a plain object.');
        }
        if (!_isMissing(options) && !_isPlainObject(options)) {
            return _fail('options must be a plain object when provided.');
        }

        var character = CS.getLiveCharacterForMutation(characterId);
        if (!character) return _fail('Character not found.');
        if (character.isDeceased === true) {
            return _fail('Character is already deceased.');
        }

        var deps = _requireMortalityRules();
        if (!deps.ok) return _fail(deps.reason);

        // referenceYear handling. See REFERENCE YEAR VALIDATION in the
        // module header. A supplied-but-invalid referenceYear is a
        // caller bug and is refused. It is NOT silently replaced with
        // getCurrentYear().
        var referenceYear;
        if (_isPlainObject(options) && !_isMissing(options.referenceYear)) {
            if (window.isValidYear(options.referenceYear) !== true) {
                return _fail('referenceYear must be a valid world year.');
            }
            referenceYear = options.referenceYear;
        } else {
            referenceYear = window.getCurrentYear();
        }

        var validationFacts = {
            characterId: characterId,
            isDeceased: character.isDeceased === true,
            birthYear: character.birthYear,
            deathYear: deathData.deathYear,
            currentYear: referenceYear,
            deathCause: deathData.deathCause,
            isMurder: deathData.isMurder === true,
            killerId: _isMissing(deathData.killerId) ? null : deathData.killerId,
            isExecution: deathData.isExecution === true,
            executionReason: _isMissing(deathData.executionReason)
                ? null
                : deathData.executionReason
        };

        var validation = window.MortalityRules.validateDeath(validationFacts);
        if (!validation.valid) {
            return _fail(validation.errors.join('; '));
        }

        var deathCount = (Array.isArray(character.lifeEvents) ? character.lifeEvents : [])
            .filter(function (event) { return event && event.type === 'death'; }).length;
        var sourceEventId = typeof deathData.sourceEventId === 'string'
            && deathData.sourceEventId.trim()
            ? deathData.sourceEventId
            : 'death:' + characterId + ':life-' + (deathCount + 1);
        var deathEvent = {
            type: 'death',
            sourceEventId: sourceEventId,
            year: deathData.deathYear,
            deathCause: deathData.deathCause,
            deathCauseDetail: _isMissing(deathData.deathCauseDetail) ? '' : String(deathData.deathCauseDetail),
            deathNotes: _isMissing(deathData.deathNotes) ? '' : String(deathData.deathNotes),
            isMurder: deathData.isMurder === true,
            killerId: _isMissing(deathData.killerId) ? null : deathData.killerId,
            murderMotive: _isMissing(deathData.murderMotive) ? null : String(deathData.murderMotive),
            murderMethod: _isMissing(deathData.murderMethod) ? null : String(deathData.murderMethod),
            isExecution: deathData.isExecution === true,
            executionReason: _isMissing(deathData.executionReason) ? null : String(deathData.executionReason),
            executionMethod: _isMissing(deathData.executionMethod) ? null : String(deathData.executionMethod),
            executionLocation: _isMissing(deathData.executionLocation) ? null : String(deathData.executionLocation)
        };
        if (typeof deathData.mortalityOperationId === 'string'
            && deathData.mortalityOperationId.trim().length > 0) {
            deathEvent.mortalityOperationId = deathData.mortalityOperationId;
        }

        var patch = {
            isDeceased: true,
            deathYear: deathData.deathYear,
            deathCause: deathData.deathCause,
            deathCauseDetail: _isMissing(deathData.deathCauseDetail)
                ? ''
                : String(deathData.deathCauseDetail),
            deathNotes: _isMissing(deathData.deathNotes)
                ? ''
                : String(deathData.deathNotes),
            isMurder: deathData.isMurder === true,
            killerId: _isMissing(deathData.killerId) ? null : deathData.killerId,
            murderMotive: _isMissing(deathData.murderMotive)
                ? null
                : String(deathData.murderMotive),
            murderMethod: _isMissing(deathData.murderMethod)
                ? null
                : String(deathData.murderMethod),
            isExecution: deathData.isExecution === true,
            executionReason: _isMissing(deathData.executionReason)
                ? null
                : String(deathData.executionReason),
            executionMethod: _isMissing(deathData.executionMethod)
                ? null
                : String(deathData.executionMethod),
            executionLocation: _isMissing(deathData.executionLocation)
                ? null
                : String(deathData.executionLocation),
            lifeEvents: (Array.isArray(character.lifeEvents) ? character.lifeEvents.slice() : [])
                .concat([deathEvent]),
            updatedAt: Date.now()
        };

        var writeResult = CS.updateCharacter(characterId, patch);
        if (!writeResult || writeResult.success !== true) {
            return _fail(writeResult && writeResult.reason
                ? writeResult.reason
                : 'CharacterState refused the death write.');
        }

        return _ok({
            characterId: characterId,
            deathYear: deathData.deathYear,
            deathCause: deathData.deathCause,
            sourceEventId: sourceEventId
        });
    }

    /**
     * Corrects editable details on an existing death record.
     *
     * This is deliberately separate from updateCharacterFields: death
     * details are governed by MortalityRules and must remain internally
     * consistent. It cannot change life state or murder/execution identity.
     */
    function updateDeathRecord(characterId, patch) {
        if (!_hasId(characterId)) return _fail('Character id is required.');
        if (!_isPlainObject(patch)) return _fail('Death record patch must be a plain object.');

        var allowed = {
            deathYear: true,
            deathCause: true,
            deathCauseDetail: true,
            deathNotes: true
        };
        var keys = Object.keys(patch);
        if (keys.length === 0) return _ok({ unchanged: true });
        for (var i = 0; i < keys.length; i++) {
            if (allowed[keys[i]] !== true) {
                return _fail('Death record field is not editable here: ' + keys[i]);
            }
        }

        var character = CS.getLiveCharacterForMutation(characterId);
        if (!character) return _fail('Character not found.');
        if (character.isDeleted === true) {
            return _fail('Character is soft-deleted. Restore first to modify.');
        }
        if (character.isDeceased !== true) {
            return _fail('Character is not deceased.');
        }

        var deps = _requireMortalityRules();
        if (!deps.ok) return _fail(deps.reason);
        if (typeof window.MortalityRules.validateDeathRecord !== 'function') {
            return _fail('MortalityRules.validateDeathRecord is required.');
        }

        var previousDeathYear = character.deathYear;
        var next = {
            characterId: characterId,
            deathYear: character.deathYear,
            deathCause: character.deathCause,
            isMurder: character.isMurder === true,
            killerId: character.killerId || null,
            isExecution: character.isExecution === true,
            executionReason: character.executionReason || null
        };

        if (Object.prototype.hasOwnProperty.call(patch, 'deathYear')) {
            if (!_isValidYearOrMissing(patch.deathYear) || _isMissing(patch.deathYear)) {
                return _fail('deathYear must be a valid world year.');
            }
            next.deathYear = patch.deathYear;
        }
        if (Object.prototype.hasOwnProperty.call(patch, 'deathCause')) {
            if (typeof patch.deathCause !== 'string') {
                return _fail('deathCause must be a string.');
            }
            next.deathCause = patch.deathCause;
        }
        if (Object.prototype.hasOwnProperty.call(patch, 'deathCauseDetail')
            && typeof patch.deathCauseDetail !== 'string') {
            return _fail('deathCauseDetail must be a string.');
        }
        if (Object.prototype.hasOwnProperty.call(patch, 'deathNotes')
            && typeof patch.deathNotes !== 'string') {
            return _fail('deathNotes must be a string.');
        }

        var recordValidation = window.MortalityRules.validateDeathRecord(next);
        if (!recordValidation || recordValidation.valid !== true) {
            return _fail(recordValidation && Array.isArray(recordValidation.errors)
                ? recordValidation.errors.join('; ')
                : 'Death record validation failed.');
        }

        var currentYear = window.getCurrentYear();
        if (typeof character.birthYear === 'number'
            && typeof window.MortalityRules.validateDeathYear === 'function') {
            var yearValidation = window.MortalityRules.validateDeathYear({
                birthYear: character.birthYear,
                deathYear: next.deathYear,
                currentYear: currentYear
            });
            if (!yearValidation || yearValidation.valid !== true) {
                return _fail(yearValidation && Array.isArray(yearValidation.errors)
                    ? yearValidation.errors.join('; ')
                    : 'Death year validation failed.');
            }
        } else if (window.isValidYear(currentYear) === true
            && next.deathYear > currentYear) {
            return _fail('death_after_current_year');
        }

        var update = {};
        for (var j = 0; j < keys.length; j++) update[keys[j]] = patch[keys[j]];

        // The top-level death fields are the editable current-death summary;
        // lifeEvents is the dated historical source. Keep both in sync so a
        // corrected death year/cause cannot leave the historical projection
        // reading the stale event forever.
        var lifeEvents = Array.isArray(character.lifeEvents)
            ? character.lifeEvents.map(function (event) {
                return event && typeof event === 'object'
                    ? Object.assign({}, event) : event;
            })
            : [];
        var deathEventIndex = -1;
        var latestLifeEvent = null;
        var latestLifeEventIndex = -1;
        for (var li = 0; li < lifeEvents.length; li++) {
            var lifeEvent = lifeEvents[li];
            if (!lifeEvent || typeof lifeEvent !== 'object'
                || (lifeEvent.type !== 'death' && lifeEvent.type !== 'resurrection')
                || !_isValidYearOrMissing(lifeEvent.year) || _isMissing(lifeEvent.year)) continue;
            if (!latestLifeEvent || lifeEvent.year > latestLifeEvent.year
                || (lifeEvent.year === latestLifeEvent.year && li > latestLifeEventIndex)) {
                latestLifeEvent = lifeEvent;
                latestLifeEventIndex = li;
            }
        }
        // Match the historical resolver: effective year orders events first,
        // with array order breaking ties within a year. Imported arrays need
        // not already be sorted chronologically.
        if (latestLifeEvent && latestLifeEvent.type === 'death') {
            deathEventIndex = latestLifeEventIndex;
        }
        var latestResurrectionYear = null;
        var latestResurrectionIndex = -1;
        for (var resurrectionIndex = 0; resurrectionIndex < lifeEvents.length; resurrectionIndex++) {
            var resurrectionEvent = lifeEvents[resurrectionIndex];
            if (!resurrectionEvent || resurrectionEvent.type !== 'resurrection'
                || !_isValidYearOrMissing(resurrectionEvent.year) || _isMissing(resurrectionEvent.year)) continue;
            if (latestResurrectionYear === null || resurrectionEvent.year > latestResurrectionYear
                || (resurrectionEvent.year === latestResurrectionYear && resurrectionIndex > latestResurrectionIndex)) {
                latestResurrectionYear = resurrectionEvent.year;
                latestResurrectionIndex = resurrectionIndex;
            }
        }
        if (latestResurrectionYear !== null &&
            (next.deathYear < latestResurrectionYear ||
                (next.deathYear === latestResurrectionYear &&
                    deathEventIndex >= 0 && deathEventIndex < latestResurrectionIndex))) {
            return _fail('Corrected death year would place the current death before a later resurrection event.');
        }
        var correctedDeathEvent = deathEventIndex >= 0
            ? Object.assign({}, lifeEvents[deathEventIndex])
            : {
                type: 'death',
                isMurder: character.isMurder === true,
                killerId: _isMissing(character.killerId) ? null : character.killerId,
                murderMotive: _isMissing(character.murderMotive) ? null : character.murderMotive,
                murderMethod: _isMissing(character.murderMethod) ? null : character.murderMethod,
                isExecution: character.isExecution === true,
                executionReason: _isMissing(character.executionReason) ? null : character.executionReason,
                executionMethod: _isMissing(character.executionMethod) ? null : character.executionMethod,
                executionLocation: _isMissing(character.executionLocation) ? null : character.executionLocation
            };
        // Older dated death events predate the full metadata shape. Preserve
        // values already stored on the event and fill only absent properties
        // from the canonical top-level death record.
        [
            'murderMotive',
            'murderMethod',
            'executionReason',
            'executionMethod',
            'executionLocation'
        ].forEach(function (field) {
            if (typeof correctedDeathEvent[field] === 'undefined') {
                correctedDeathEvent[field] = _isMissing(character[field])
                    ? null
                    : character[field];
            }
        });
        correctedDeathEvent.type = 'death';
        correctedDeathEvent.year = next.deathYear;
        correctedDeathEvent.deathCause = next.deathCause;
        if (Object.prototype.hasOwnProperty.call(patch, 'deathCauseDetail')) {
            correctedDeathEvent.deathCauseDetail = patch.deathCauseDetail;
        } else if (!_isMissing(character.deathCauseDetail)) {
            correctedDeathEvent.deathCauseDetail = String(character.deathCauseDetail);
        } else if (_isMissing(correctedDeathEvent.deathCauseDetail)) {
            correctedDeathEvent.deathCauseDetail = '';
        }
        if (Object.prototype.hasOwnProperty.call(patch, 'deathNotes')) {
            correctedDeathEvent.deathNotes = patch.deathNotes;
        } else if (!_isMissing(character.deathNotes)) {
            correctedDeathEvent.deathNotes = String(character.deathNotes);
        } else if (_isMissing(correctedDeathEvent.deathNotes)) {
            correctedDeathEvent.deathNotes = '';
        }
        if (deathEventIndex >= 0) lifeEvents[deathEventIndex] = correctedDeathEvent;
        else lifeEvents.push(correctedDeathEvent);
        update.lifeEvents = lifeEvents;
        update.updatedAt = Date.now();

        var result = CS.updateCharacter(characterId, update);
        if (!result || result.success !== true) {
            return _fail(result && result.reason
                ? result.reason
                : 'CharacterState refused the death record correction.');
        }

        // A corrected death year changes the effective interval for every
        // death-triggered domain fact. Re-run only the idempotent death
        // cascade; handlers now distinguish death-ended intervals from
        // independent later endings and preserve unrelated history.
        var cascadeReconciliation = null;
        if (next.deathYear !== previousDeathYear &&
            window.CharacterLifecycle &&
            typeof window.CharacterLifecycle.retryDeathCascade === 'function') {
            try {
                cascadeReconciliation = window.CharacterLifecycle.retryDeathCascade(characterId);
            } catch (cascadeError) {
                cascadeReconciliation = {
                    success: false,
                    code: 'DEATH_CASCADE_RECONCILIATION_FAILED',
                    reason: cascadeError && cascadeError.message
                        ? cascadeError.message : String(cascadeError)
                };
            }
        }
        return _ok({
            characterId: characterId,
            deathYear: next.deathYear,
            deathCause: next.deathCause,
            cascadeReconciliation: cascadeReconciliation
        });
    }

    /**
     * Restores a deceased character to living status.
     *
     * This reverses only the character-owned death state. It deliberately
     * does not attempt to reopen relationships, restore offices/ranks, or
     * reverse household/enterprise succession already handled by the death
     * cascade. Those are separate domain histories and cannot safely be
     * inferred from the current character record.
     */
    function restoreLiving(characterId) {
        if (!_hasId(characterId)) return _fail('Character id is required.');

        var character = CS.getLiveCharacterForMutation(characterId);
        if (!character) return _fail('Character not found.');
        if (character.isDeleted === true) {
            return _fail('Character is deleted. Restore the character record first.');
        }
        if (character.isDeceased !== true) {
            return _fail('Character is not deceased.');
        }

        var previousDeathRecord = {
            deathYear: _isMissing(character.deathYear) ? null : character.deathYear,
            deathCause: _isMissing(character.deathCause) ? null : character.deathCause,
            deathCauseDetail: _isMissing(character.deathCauseDetail) ? null : character.deathCauseDetail,
            deathNotes: _isMissing(character.deathNotes) ? '' : character.deathNotes,
            isMurder: character.isMurder === true,
            killerId: _isMissing(character.killerId) ? null : character.killerId,
            murderMotive: _isMissing(character.murderMotive) ? null : character.murderMotive,
            murderMethod: _isMissing(character.murderMethod) ? null : character.murderMethod,
            isExecution: character.isExecution === true,
            executionReason: _isMissing(character.executionReason) ? null : character.executionReason,
            executionMethod: _isMissing(character.executionMethod) ? null : character.executionMethod,
            executionLocation: _isMissing(character.executionLocation) ? null : character.executionLocation
        };
        var resurrectionYear = window.getCurrentYear();
        if (typeof window.isValidYear === 'function' && window.isValidYear(resurrectionYear) !== true) {
            return _fail('The current world year is invalid; resurrection was not recorded.');
        }

        // Preserve legacy death facts before appending the resurrection event.
        // Never erase the previous death record: later historical snapshots
        // still need to resolve the interval during which the character died.
        var lifeEvents = Array.isArray(character.lifeEvents) ? character.lifeEvents.slice() : [];
        var latestLifeEvent = null;
        var latestLifeEventIndex = -1;
        for (var eventIndex = 0; eventIndex < lifeEvents.length; eventIndex++) {
            var lifeEvent = lifeEvents[eventIndex];
            if (!lifeEvent || (lifeEvent.type !== 'death' && lifeEvent.type !== 'resurrection')
                || !_isValidYearOrMissing(lifeEvent.year) || _isMissing(lifeEvent.year)) continue;
            if (!latestLifeEvent || lifeEvent.year > latestLifeEvent.year
                || (lifeEvent.year === latestLifeEvent.year && eventIndex > latestLifeEventIndex)) {
                latestLifeEvent = lifeEvent;
                latestLifeEventIndex = eventIndex;
            }
        }

        // A missing legacy death cannot be inserted before a later
        // resurrection while the character is marked currently deceased.
        // That would leave the top-level summary and dated life-state history
        // in direct conflict, so refuse before writing anything.
        if (latestLifeEvent && latestLifeEvent.type === 'resurrection' &&
            typeof previousDeathRecord.deathYear === 'number' &&
            previousDeathRecord.deathYear < latestLifeEvent.year) {
            return _fail('The legacy death year is earlier than the latest resurrection event.');
        }

        // A legacy record can have unrelated or partial lifeEvents without
        // containing the current death. Preserve those events, but seed the
        // missing canonical death before appending the resurrection.
        var currentDeathAlreadyRecorded = latestLifeEvent
            && latestLifeEvent.type === 'death'
            && latestLifeEvent.year === previousDeathRecord.deathYear;
        if (!currentDeathAlreadyRecorded && typeof previousDeathRecord.deathYear === 'number') {
            lifeEvents.push(Object.assign(
                { type: 'death', year: previousDeathRecord.deathYear },
                previousDeathRecord
            ));
        }
        lifeEvents.push({ type: 'resurrection', year: resurrectionYear });

        var result = CS.updateCharacter(characterId, {
            isDeceased: false,
            lifeEvents: lifeEvents,
            updatedAt: Date.now()
        });
        if (!result || result.success !== true) {
            return _fail(result && result.reason
                ? result.reason
                : 'CharacterState refused the living-status restoration.');
        }

        return _ok({
            characterId: characterId,
            resurrectionYear: resurrectionYear,
            previousDeathRecord: previousDeathRecord
        });
    }

    // Reconcile the canonical life-state flag to a selected historical year.
    // Death details remain intact: this is a snapshot projection write, not
    // restoreLiving() and not a replay of death consequences.
    function reconcileLifeStateAtYear(year, options) {
        options = options || {};
        var valid = typeof window.isValidYear === 'function'
            ? window.isValidYear(year) === true
            : typeof year === 'number' && isFinite(year) && Math.floor(year) === year;
        if (!valid) return _fail('A valid selected year is required.');

        var characters = CS.getAllCharacters();
        var changes = [];
        for (var i = 0; i < characters.length; i++) {
            var character = characters[i];
            if (!character || character.isDeleted === true) continue;
            var lifeState = typeof window.getCharacterLifeStateAtYear === 'function'
                ? window.getCharacterLifeStateAtYear(character, year)
                : null;
            if (!lifeState || lifeState.exists !== true) continue;
            var shouldBeDeceased = lifeState.deceased === true;
            if (character.isDeceased === shouldBeDeceased) continue;
            changes.push({
                id: character.id,
                updates: { isDeceased: shouldBeDeceased }
            });
        }

        if (options.dryRun === true) {
            return _ok({
                year: year,
                changedCount: changes.length,
                characterIds: changes.map(function (change) { return change.id; }),
                dryRun: true
            });
        }
        if (changes.length === 0) {
            return _ok({ year: year, changedCount: 0, persisted: false });
        }

        var write = CS.updateCharacters(changes, { reason: 'year-reconciliation' });
        if (!write || write.success !== true) {
            return _fail(write && write.reason
                ? write.reason : 'CharacterState refused the historical life-state update.');
        }
        var saved = persist();
        if (!saved || saved.success !== true) {
            // Keep canonical memory aligned with storage if the snapshot write
            // cannot be saved. updateCharacters validates the whole rollback
            // batch before applying any of it.
            var rollback = changes.map(function (change) {
                return {
                    id: change.id,
                    updates: { isDeceased: !change.updates.isDeceased }
                };
            });
            var restored = CS.updateCharacters(rollback, {
                reason: 'year-reconciliation-rollback'
            });
            return _fail(
                (saved && saved.reason
                    ? saved.reason
                    : 'Could not persist the historical life-state update.')
                + (restored && restored.success === true
                    ? ' In-memory life state was restored.'
                    : ' In-memory rollback failed.')
            );
        }
        return _ok({
            year: year,
            changedCount: changes.length,
            characterIds: changes.map(function (change) { return change.id; }),
            persisted: true
        });
    }

    // =========================================================================
    // 9B. EMPLOYMENT HISTORY
    // =========================================================================

    function _isISOEmploymentDate(value) {
        if (typeof value !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(value)) return false;
        var date = new Date(value + 'T00:00:00.000Z');
        return !isNaN(date.getTime()) && date.toISOString().slice(0, 10) === value;
    }

    function _normaliseEmploymentRecord(input) {
        var employmentType = String(input.employmentType || 'unspecified');
        var salary = input.salary === null || input.salary === undefined || input.salary === ''
            ? null : Number(input.salary);
        var frequency = input.paymentFrequency ? String(input.paymentFrequency) : null;
        var hours = input.hoursPerWeek === null || input.hoursPerWeek === undefined || input.hoursPerWeek === ''
            ? null : Number(input.hoursPerWeek);
        var endDate = input.endDate || null;
        var cur = String(input.currency || (salary === null ? 'G' : '')).trim().toUpperCase();
        if (!input.id || typeof input.id !== 'string') return { error: 'Employment record ID is required.' };
        if (!_isISOEmploymentDate(input.startDate)) return { error: 'Employment startDate must use YYYY-MM-DD.' };
        if (input.endReasonSourceEventId != null && (typeof input.endReasonSourceEventId !== 'string' || !input.endReasonSourceEventId.trim())) return { error: 'Employment end sourceEventId must be a non-empty string or null.' };
        if (endDate !== null && (!_isISOEmploymentDate(endDate) || endDate < input.startDate)) {
            return { error: 'Employment endDate must be a valid date on or after startDate, or null.' };
        }
        if (['unspecified', 'full_time', 'part_time', 'casual', 'seasonal', 'contract', 'self_employed', 'internship', 'apprenticeship'].indexOf(employmentType) === -1) {
            return { error: 'Unsupported employmentType.' };
        }
        if (frequency !== null && ['hourly', 'weekly', 'monthly', 'annual'].indexOf(frequency) === -1) return { error: 'paymentFrequency must be hourly, weekly, monthly or annual.' };
        // New salary values are annual G amounts. paymentFrequency and
        // hoursPerWeek are accepted only to preserve/edit legacy records.
        
        if (salary !== null && (!Number.isFinite(salary) || salary < 0)) return { error: 'Employment salary must be a non-negative number or null.' };
        if (hours !== null && (!Number.isFinite(hours) || hours <= 0 || hours > 168)) return { error: 'hoursPerWeek must be greater than zero and no more than 168.' };
        if (salary !== null && frequency === 'hourly' && hours === null) return { error: 'Legacy hourly employment requires hoursPerWeek to calculate annual income.' };
        if (cur !== 'G') return { error: 'Only G is supported for employment salary.' };
        var employerId = input.employerId ? String(input.employerId) : null;
        var employerName = String(input.employerName || '').trim();
        var workLocationId = input.workLocationId ? String(input.workLocationId) : null;
        if (employmentType === 'self_employed') {
            if (employerId || employerName) return { error: 'Self-employed records cannot have an employer; use a work location instead.' };
            if (!workLocationId) return { error: 'Self-employed employment requires a workLocationId.' };
        } else if (!employerId && !employerName) {
            return { error: 'Provide an employerId or employerName.' };
        }
        return { record: {
            id: input.id,
            characterId: input.characterId || null,
            employerId: employerId,
            employerName: employerName || null,
            workLocationId: workLocationId,
            roleId: input.roleId ? String(input.roleId) : null,
            roleName: String(input.roleName || '').trim() || null,
            startDate: input.startDate,
            endDate: endDate,
            employmentType: employmentType,
            salary: salary,
            currency: cur,
            paymentFrequency: frequency,
            hoursPerWeek: hours,
            status: endDate ? 'ended' : 'active',
            notes: String(input.notes || ''),
            endReasonSourceEventId: typeof input.endReasonSourceEventId === 'string' && input.endReasonSourceEventId ? input.endReasonSourceEventId : null,
            createdAt: input.createdAt || Date.now(),
            updatedAt: Date.now()
        } };
    }

    function _employmentCharacter(characterId) {
        if (!CS || typeof CS.getLiveCharacterForMutation !== 'function') return null;
        return CS.getLiveCharacterForMutation(characterId);
    }

    function getEmploymentHistory(characterId) {
        var character = _employmentCharacter(characterId);
        if (!character) return [];
        return (Array.isArray(character.employmentHistory) ? character.employmentHistory : [])
            .map(function(record) { return Object.assign({}, record); })
            .sort(function(a, b) { return String(b.startDate).localeCompare(String(a.startDate)); });
    }

    function addEmploymentRecord(characterId, input) {
        if (!_hasId(characterId) || !_employmentCharacter(characterId)) return _fail('Character not found.');
        if (!_isPlainObject(input)) return _fail('Employment record input is required.');
        var candidate = Object.assign({}, input, { characterId: characterId });
        var normalized = _normaliseEmploymentRecord(candidate);
        if (normalized.error) return _fail(normalized.error);
        var character = _employmentCharacter(characterId);
        var history = Array.isArray(character.employmentHistory) ? character.employmentHistory.slice() : [];
        if (history.some(function(record) { return record && record.id === normalized.record.id; })) return _fail('Employment record ID already exists.');
        history.push(normalized.record);
        var result = CS.applyDomainFieldPatch(characterId, { employmentHistory: history });
        if (!result || result.success !== true) return _fail(result && result.reason || 'Could not add employment record.');
        return _ok({ employment: Object.assign({}, normalized.record) });
    }

    function updateEmploymentRecord(characterId, employmentId, updates) {
        if (!_hasId(characterId) || !_hasId(employmentId)) return _fail('Character and employment IDs are required.');
        if (!_isPlainObject(updates)) return _fail('Employment updates must be an object.');
        var character = _employmentCharacter(characterId);
        if (!character) return _fail('Character not found.');
        var history = Array.isArray(character.employmentHistory) ? character.employmentHistory.slice() : [];
        var index = history.findIndex(function(record) { return record && record.id === employmentId; });
        if (index === -1) return _fail('Employment record not found.');
        var allowed = ['employerId', 'employerName', 'workLocationId', 'roleId', 'roleName', 'startDate', 'endDate', 'employmentType', 'salary', 'currency', 'paymentFrequency', 'hoursPerWeek', 'notes', 'endReasonSourceEventId'];
        var unsupported = Object.keys(updates).filter(function(key) { return allowed.indexOf(key) === -1; });
        if (unsupported.length) return _fail('Unsupported employment field(s): ' + unsupported.join(', '));
        var candidate = Object.assign({}, history[index], updates, { id: employmentId, characterId: characterId, createdAt: history[index].createdAt });
        var normalized = _normaliseEmploymentRecord(candidate);
        if (normalized.error) return _fail(normalized.error);
        history[index] = normalized.record;
        var result = CS.applyDomainFieldPatch(characterId, { employmentHistory: history });
        if (!result || result.success !== true) return _fail(result && result.reason || 'Could not update employment record.');
        return _ok({ employment: Object.assign({}, normalized.record) });
    }

    function endEmploymentRecord(characterId, employmentId, endDate, notes, sourceEventId) {
        if (!_isISOEmploymentDate(endDate)) return _fail('Employment end date must use YYYY-MM-DD.');
        if (sourceEventId !== undefined && sourceEventId !== null &&
            (typeof sourceEventId !== 'string' || !sourceEventId.trim())) {
            return _fail('Employment end sourceEventId must be a non-empty string when supplied.');
        }
        var updates = { endDate: endDate };
        if (notes !== undefined) updates.notes = String(notes);
        if (sourceEventId !== undefined && sourceEventId !== null) updates.endReasonSourceEventId = sourceEventId;
        return updateEmploymentRecord(characterId, employmentId, updates);
    }

    function removeEmploymentRecord(characterId, employmentId) {
        var character = _employmentCharacter(characterId);
        if (!character) return _fail('Character not found.');
        var history = Array.isArray(character.employmentHistory) ? character.employmentHistory.slice() : [];
        var next = history.filter(function(record) { return record && record.id !== employmentId; });
        if (next.length === history.length) return _fail('Employment record not found.');
        var result = CS.applyDomainFieldPatch(characterId, { employmentHistory: next });
        return result && result.success === true ? _ok({ removed: employmentId }) : _fail(result && result.reason || 'Could not remove employment record.');
    }

    function replaceEmploymentHistory(characterId, records) {
        if (!_employmentCharacter(characterId)) return _fail('Character not found.');
        if (!Array.isArray(records)) return _fail('Employment history must be an array.');
        var ids = Object.create(null), normalized = [];
        for (var i = 0; i < records.length; i++) {
            var candidate = Object.assign({}, records[i], { characterId: characterId });
            var result = _normaliseEmploymentRecord(candidate);
            if (result.error) return _fail('Employment record ' + i + ': ' + result.error);
            if (ids[result.record.id]) return _fail('Duplicate employment record ID: ' + result.record.id);
            ids[result.record.id] = true;
            normalized.push(result.record);
        }
        var applied = CS.applyDomainFieldPatch(characterId, { employmentHistory: normalized });
        return applied && applied.success === true ? _ok({ employmentHistory: normalized.map(function(r) { return Object.assign({}, r); }) }) : _fail(applied && applied.reason || 'Could not replace employment history.');
    }

    // =========================================================================
    // 10. PROFESSION NORMALISATION
    // =========================================================================

    function _normaliseNewProfession(data) {
        return {
            id: data.id,
            name: data.name,
            skillLevel: data.skillLevel,
            startYear: _isMissing(data.startYear) ? null : data.startYear,
            endYear: _isMissing(data.endYear) ? null : data.endYear,
            skillHistory: Array.isArray(data.skillHistory) ? data.skillHistory.map(function (entry) { return Object.assign({}, entry); }) : [],
            primaryHistory: Array.isArray(data.primaryHistory) ? data.primaryHistory.filter(function (entry) {
                return entry && typeof entry.year === 'number' && isFinite(entry.year) && Math.floor(entry.year) === entry.year;
            }).map(function (entry) {
                return { year: entry.year, value: entry.value === true, sequence: entry.sequence || 0, source: entry.source || 'recorded' };
            }) : [],
            primary: data.primary === true,
            notes: typeof data.notes === 'string' ? data.notes : '',
            specHistory: Array.isArray(data.specHistory) ? data.specHistory.filter(function (entry) {
                return entry && typeof entry.year === 'number' && isFinite(entry.year) &&
                    Math.floor(entry.year) === entry.year && Array.isArray(entry.value);
            }).map(function (entry) {
                return { year: entry.year, value: entry.value.slice(), sequence: entry.sequence || 0, source: entry.source || 'recorded' };
            }) : [],
            specs: Array.isArray(data.specs) ? data.specs.slice() : [],
            paysSalaryHistory: Array.isArray(data.paysSalaryHistory) ? data.paysSalaryHistory.filter(function (entry) {
                return entry && typeof entry.year === 'number' && isFinite(entry.year) &&
                    Math.floor(entry.year) === entry.year && typeof entry.value === 'boolean';
            }).map(function (entry) {
                return { year: entry.year, value: entry.value, sequence: entry.sequence || 0, source: entry.source || 'recorded' };
            }) : [],
            baseSalary: typeof data.baseSalary === 'number' ? data.baseSalary : 0,
            customSalary: _isMissing(data.customSalary) ? null : data.customSalary,
            salaryHistory: Array.isArray(data.salaryHistory)
                ? data.salaryHistory.slice()
                : [],
            compensationHistory: _normaliseProfessionCompensationHistory(data.compensationHistory),
            salaryLastCalculated: _isMissing(data.salaryLastCalculated)
                ? null
                : data.salaryLastCalculated,
            paysSalary: data.paysSalary === undefined ? true : data.paysSalary === true
        };
    }

    function _professionCurrentYear() {
        return typeof window.getCurrentYear === 'function' ? window.getCurrentYear() : null;
    }

    function _normaliseProfessionFieldHistory(history, isSpecs) {
        if (!Array.isArray(history)) return [];
        return history.filter(function (entry) {
            return entry && typeof entry.year === 'number' && isFinite(entry.year) &&
                Math.floor(entry.year) === entry.year &&
                (isSpecs ? Array.isArray(entry.value) : typeof entry.value === 'boolean');
        }).map(function (entry, index) {
            return {
                year: entry.year,
                value: isSpecs ? entry.value.slice() : entry.value,
                sequence: typeof entry.sequence === 'number' && isFinite(entry.sequence)
                    ? entry.sequence : index,
                source: typeof entry.source === 'string' ? entry.source : 'recorded'
            };
        }).sort(function (a, b) { return a.year - b.year || a.sequence - b.sequence; });
    }

    function _appendProfessionFieldHistory(profession, field, year, value, source) {
        var historyField = field === 'primary' ? 'primaryHistory'
            : (field === 'paysSalary' ? 'paysSalaryHistory' : 'specHistory');
        var isSpecs = field === 'specs';
        var history = _normaliseProfessionFieldHistory(profession[historyField], isSpecs);
        if (history.length === 0) {
            var baselineValue = isSpecs
                ? profession.specs.slice()
                : (field === 'paysSalary' ? profession.paysSalary !== false : profession.primary === true);
            history.push({
                year: year,
                value: baselineValue,
                sequence: 0,
                source: 'legacy-baseline'
            });
        }
        var sequence = history.reduce(function (max, entry) {
            return Math.max(max, entry.sequence);
        }, 0) + 1;
        history.push({
            year: year,
            value: isSpecs ? value.slice() : value === true,
            sequence: sequence,
            source: source || 'profession-updated'
        });
        profession[historyField] = history;
    }

    function _resolveProfessionFieldHistory(history, year, isSpecs) {
        var entries = _normaliseProfessionFieldHistory(history, isSpecs);
        var selected = null;
        for (var i = 0; i < entries.length; i++) {
            if (entries[i].year > year) break;
            selected = entries[i];
        }
        return selected ? {
            known: true,
            value: isSpecs ? selected.value.slice() : selected.value
        } : { known: false, value: null };
    }

    function _normaliseProfessionCompensationHistory(history) {
        if (!Array.isArray(history)) return [];
        return history.filter(function (entry) {
            return entry && typeof entry.year === 'number' && isFinite(entry.year) &&
                Math.floor(entry.year) === entry.year &&
                typeof entry.baseSalary === 'number' && isFinite(entry.baseSalary) &&
                entry.baseSalary >= 0 &&
                (entry.customSalary === null ||
                    (typeof entry.customSalary === 'number' && isFinite(entry.customSalary) &&
                        entry.customSalary >= 0));
        }).map(function (entry, index) {
            return {
                year: entry.year,
                baseSalary: entry.baseSalary,
                customSalary: entry.customSalary,
                sequence: typeof entry.sequence === 'number' && isFinite(entry.sequence)
                    ? entry.sequence : index,
                source: typeof entry.source === 'string' ? entry.source : 'recorded'
            };
        }).sort(function (a, b) { return a.year - b.year || a.sequence - b.sequence; });
    }

    function _resolveProfessionCompensationHistory(history, year) {
        var entries = _normaliseProfessionCompensationHistory(history);
        var selected = null;
        for (var i = 0; i < entries.length; i++) {
            if (entries[i].year > year) break;
            selected = entries[i];
        }
        return selected ? {
            known: true,
            baseSalary: selected.baseSalary,
            customSalary: selected.customSalary
        } : { known: false, baseSalary: null, customSalary: null };
    }

    function _appendProfessionCompensationHistory(profession, year, baseSalary, customSalary, source) {
        var history = _normaliseProfessionCompensationHistory(profession.compensationHistory);
        if (history.length === 0) {
            history.push({
                year: year,
                baseSalary: profession.baseSalary,
                customSalary: profession.customSalary,
                sequence: 0,
                source: 'legacy-baseline'
            });
        }
        var sequence = history.reduce(function (max, entry) {
            return Math.max(max, entry.sequence);
        }, 0) + 1;
        history.push({
            year: year,
            baseSalary: baseSalary,
            customSalary: customSalary,
            sequence: sequence,
            source: source || 'compensation-updated'
        });
        profession.compensationHistory = history;
    }

    function _normaliseSkillHistory(history) {
        if (!Array.isArray(history)) return [];
        return history.filter(function (entry) {
            return entry && typeof entry.year === 'number' && isFinite(entry.year) &&
                Math.floor(entry.year) === entry.year &&
                typeof entry.skillLevel === 'number' && isFinite(entry.skillLevel) &&
                entry.skillLevel >= 0 && entry.skillLevel <= 100;
        }).map(function (entry, index) {
            return { year: entry.year, skillLevel: entry.skillLevel,
                sequence: typeof entry.sequence === 'number' ? entry.sequence : index,
                source: typeof entry.source === 'string' ? entry.source : 'recorded',
                operationId: typeof entry.operationId === 'string' ? entry.operationId : null };
        }).sort(function (a, b) { return a.year - b.year || a.sequence - b.sequence; });
    }

    function getProfessionAtYear(characterId, professionId, year) {
        if (!_hasId(characterId) || !_hasId(professionId) ||
            typeof year !== 'number' || !isFinite(year) || Math.floor(year) !== year) return null;
        var profession = getProfession(characterId, professionId);
        if (!profession) return null;
        if (typeof profession.startYear === 'number' && profession.startYear > year) return null;
        if (typeof profession.endYear === 'number' && year > profession.endYear) return null;

        var currentYear = _professionCurrentYear();
        var skillHistory = _normaliseSkillHistory(profession.skillHistory);
        var selectedSkill = null;
        for (var i = 0; i < skillHistory.length; i++) {
            if (skillHistory[i].year > year) break;
            selectedSkill = skillHistory[i];
        }
        var primaryAtYear = _resolveProfessionFieldHistory(profession.primaryHistory, year, false);
        var specsAtYear = _resolveProfessionFieldHistory(profession.specHistory, year, true);
        var paysSalaryAtYear = _resolveProfessionFieldHistory(profession.paysSalaryHistory, year, false);
        var compensationAtYear = _resolveProfessionCompensationHistory(
            profession.compensationHistory, year
        );
        var projectedProfession = _normaliseNewProfession(profession);
        projectedProfession.primary = primaryAtYear.known
            ? primaryAtYear.value
            : (currentYear === year ? profession.primary === true : false);
        projectedProfession.specs = specsAtYear.known
            ? specsAtYear.value
            : (currentYear === year ? projectedProfession.specs.slice() : []);
        projectedProfession.paysSalary = paysSalaryAtYear.known
            ? paysSalaryAtYear.value
            : (currentYear === year ? projectedProfession.paysSalary : false);
        projectedProfession.baseSalary = compensationAtYear.known
            ? compensationAtYear.baseSalary
            : (currentYear === year ? projectedProfession.baseSalary : 0);
        projectedProfession.customSalary = compensationAtYear.known
            ? compensationAtYear.customSalary
            : (currentYear === year ? projectedProfession.customSalary : null);
        projectedProfession.historicalSalaryTermsUnknown = !compensationAtYear.known && currentYear !== year;
        projectedProfession.historicalPrimaryUnknown = !primaryAtYear.known && currentYear !== year;
        projectedProfession.historicalSpecializationsUnknown = !specsAtYear.known && currentYear !== year;
        projectedProfession.historicalPaysSalaryUnknown = !paysSalaryAtYear.known && currentYear !== year;

        return {
            profession: projectedProfession,
            skillLevel: selectedSkill
                ? selectedSkill.skillLevel
                : (currentYear === year && skillHistory.length === 0 ? profession.skillLevel : null),
            historicalSkillUnknown: !selectedSkill && !(currentYear === year && skillHistory.length === 0),
            historicalPrimaryUnknown: !primaryAtYear.known && currentYear !== year,
            historicalSpecializationsUnknown: !specsAtYear.known && currentYear !== year,
            historicalPaysSalaryUnknown: !paysSalaryAtYear.known && currentYear !== year,
            snapshotYear: year
        };
    }

    function _findProfessionIndex(professions, professionId) {
        if (!Array.isArray(professions)) return -1;
        for (var i = 0; i < professions.length; i++) {
            var p = professions[i];
            if (p && p.id === professionId) return i;
        }
        return -1;
    }

    function _writeProfessions(characterId, nextProfessions) {
        var result = CS.applyDomainFieldPatch(characterId, {
            professions: nextProfessions
        });
        if (!result || result.success !== true) {
            return _fail(result && result.reason
                ? result.reason
                : 'CharacterState refused the profession write.');
        }
        return _ok();
    }

    // =========================================================================
    // 11. PROFESSION API
    // =========================================================================

    function getProfession(characterId, professionId) {
        if (!_hasId(characterId)) return null;
        if (!_hasId(professionId)) return null;

        var character = CS.getLiveCharacterForMutation(characterId);
        if (!character) return null;

        var idx = _findProfessionIndex(character.professions, professionId);
        if (idx === -1) return null;
        return _normaliseNewProfession(character.professions[idx]);
    }

    function getProfessions(characterId, year) {
        if (!_hasId(characterId)) return [];
        var character = CS.getLiveCharacterForMutation(characterId);
        if (!character || !Array.isArray(character.professions)) return [];

        var explicitYear = year !== undefined;
        var referenceYear = explicitYear ? year : _professionCurrentYear();
        if (referenceYear !== null && referenceYear !== undefined &&
            (typeof referenceYear !== 'number' || !isFinite(referenceYear) ||
                Math.floor(referenceYear) !== referenceYear)) return [];

        var out = [];
        for (var i = 0; i < character.professions.length; i++) {
            var p = character.professions[i];
            if (!p) continue;
            if (typeof p.startYear === 'number' &&
                referenceYear !== null && referenceYear !== undefined &&
                p.startYear > referenceYear) continue;
            if (typeof p.endYear === 'number' &&
                ((explicitYear && referenceYear !== null && referenceYear !== undefined &&
                    referenceYear > p.endYear) ||
                    (!explicitYear && referenceYear !== null && referenceYear !== undefined &&
                        referenceYear >= p.endYear))) continue;
            if (explicitYear) {
                var projection = getProfessionAtYear(characterId, p.id, referenceYear);
                if (projection && projection.profession) out.push(projection.profession);
            } else {
                out.push(_normaliseNewProfession(p));
            }
        }
        return out;
    }

    function addProfession(characterId, professionData) {
        if (!_hasId(characterId)) return _fail('Character id is required.');
        if (!_isPlainObject(professionData)) {
            return _fail('Profession data must be a plain object.');
        }
        if (!_hasId(professionData.id)) return _fail('Profession id is required.');
        if (!_isNonEmptyString(professionData.name)) {
            return _fail('Profession name is required.');
        }
        if (!_isValidSkillLevel(professionData.skillLevel)) {
            return _fail('Skill level must be a number between 0 and 100.');
        }
        if (!_isValidYearOrMissing(professionData.startYear)) {
            return _fail('startYear must be a valid world year or omitted.');
        }
        if (!_isValidYearOrMissing(professionData.endYear)) {
            return _fail('endYear must be a valid world year or omitted.');
        }
        if (!_isMissing(professionData.startYear) && !_isMissing(professionData.endYear) &&
            professionData.endYear < professionData.startYear) {
            return _fail('endYear cannot be earlier than startYear.');
        }
        if (!_isValidSalaryOrMissing(professionData.baseSalary)) {
            return _fail('baseSalary must be a non-negative number or omitted.');
        }
        if (!_isValidSalaryOrMissing(professionData.customSalary)) {
            return _fail('customSalary must be a non-negative number or null.');
        }

        var character = CS.getLiveCharacterForMutation(characterId);
        if (!character) return _fail('Character not found.');
        if (character.isDeleted === true) {
            return _fail('Character is soft-deleted. Restore first to modify.');
        }

        var existing = Array.isArray(character.professions)
            ? character.professions
            : [];

        if (_findProfessionIndex(existing, professionData.id) !== -1) {
            return _fail(
                'Character already has a profession with id "' +
                professionData.id + '".'
            );
        }

        var next = existing.slice();
        var newProfession = _normaliseNewProfession(professionData);
        var initialSkillYear = typeof newProfession.startYear === 'number'
            ? newProfession.startYear : _professionCurrentYear();
        if (newProfession.skillHistory.length === 0 &&
            typeof initialSkillYear === 'number' && isFinite(initialSkillYear)) {
            newProfession.skillHistory.push({
                year: initialSkillYear, skillLevel: newProfession.skillLevel,
                sequence: 0, source: 'profession-created'
            });
        }
        if (newProfession.primaryHistory.length === 0 &&
            typeof initialSkillYear === 'number' && isFinite(initialSkillYear)) {
            newProfession.primaryHistory.push({
                year: initialSkillYear, value: newProfession.primary,
                sequence: 0, source: 'profession-created'
            });
        }
        if (newProfession.specHistory.length === 0 &&
            typeof initialSkillYear === 'number' && isFinite(initialSkillYear)) {
            newProfession.specHistory.push({
                year: initialSkillYear, value: newProfession.specs.slice(),
                sequence: 0, source: 'profession-created'
            });
        }
        if (newProfession.paysSalaryHistory.length === 0 &&
            typeof initialSkillYear === 'number' && isFinite(initialSkillYear)) {
            newProfession.paysSalaryHistory.push({
                year: initialSkillYear, value: newProfession.paysSalary,
                sequence: 0, source: 'profession-created'
            });
        }
        if (newProfession.compensationHistory.length === 0 &&
            typeof initialSkillYear === 'number' && isFinite(initialSkillYear)) {
            newProfession.compensationHistory.push({
                year: initialSkillYear,
                baseSalary: newProfession.baseSalary,
                customSalary: newProfession.customSalary,
                sequence: 0,
                source: 'profession-created'
            });
        }
        next.push(newProfession);

        var writeResult = _writeProfessions(characterId, next);
        if (!writeResult.success) return writeResult;

        return _ok({ profession: newProfession });
    }

    function updateProfession(characterId, professionId, updates, options) {
        options = options || {};
        if (!_hasId(characterId)) return _fail('Character id is required.');
        if (!_hasId(professionId)) return _fail('Profession id is required.');
        if (!_isPlainObject(updates)) return _fail('Updates must be a plain object.');

        var character = CS.getLiveCharacterForMutation(characterId);
        if (!character) return _fail('Character not found.');
        if (character.isDeleted === true) {
            return _fail('Character is soft-deleted. Restore first to modify.');
        }

        var existing = Array.isArray(character.professions)
            ? character.professions
            : [];
        var idx = _findProfessionIndex(existing, professionId);
        if (idx === -1) return _fail('Character does not have this profession.');

        var current = existing[idx];
        var next = _normaliseNewProfession(current);

        if (updates.name !== undefined) {
            if (!_isNonEmptyString(updates.name)) {
                return _fail('Profession name cannot be empty.');
            }
            next.name = updates.name.trim();
        }
        if (updates.skillLevel !== undefined) {
            if (!_isValidSkillLevel(updates.skillLevel)) {
                return _fail('Skill level must be a number between 0 and 100.');
            }
            if (updates.skillLevel !== current.skillLevel) {
                var skillYear = options.effectiveYear !== undefined
                    ? options.effectiveYear : _professionCurrentYear();
                if (typeof skillYear !== 'number' || !isFinite(skillYear) || Math.floor(skillYear) !== skillYear) {
                    return _fail('A valid current world year is required to record skill history.');
                }
                next.skillHistory = _normaliseSkillHistory(current.skillHistory);
                if (next.skillHistory.length === 0) {
                    next.skillHistory.push({
                        year: skillYear, skillLevel: current.skillLevel,
                        sequence: 0, source: 'legacy-baseline'
                    });
                }
                var lastSequence = next.skillHistory.reduce(function (max, entry) {
                    return Math.max(max, entry.sequence || 0);
                }, 0);
                next.skillHistory.push({
                    year: skillYear, skillLevel: updates.skillLevel,
                    sequence: lastSequence + 1, source: options.source || 'skill-updated',
                    operationId: typeof options.operationId === 'string' && options.operationId.trim()
                        ? options.operationId.trim() : null
                });
            }
            next.skillLevel = updates.skillLevel;
        }
        if (updates.startYear !== undefined) {
            if (!_isValidYearOrMissing(updates.startYear)) {
                return _fail('startYear must be a valid world year or null.');
            }
            if (!_isMissing(next.endYear) && !_isMissing(updates.startYear) &&
                next.endYear < updates.startYear) {
                return _fail('startYear cannot be later than the existing endYear.');
            }
            next.startYear = updates.startYear;
        }
        if (updates.endYear !== undefined) {
            if (!_isValidYearOrMissing(updates.endYear)) {
                return _fail('endYear must be a valid world year or null.');
            }
            var effectiveStartYear = updates.startYear !== undefined
                ? updates.startYear : next.startYear;
            if (!_isMissing(effectiveStartYear) && !_isMissing(updates.endYear) &&
                updates.endYear < effectiveStartYear) {
                return _fail('endYear cannot be earlier than startYear.');
            }
            next.endYear = updates.endYear;
        }
        if (updates.primary !== undefined) {
            next.primary = updates.primary === true;
        }
        if (updates.notes !== undefined) {
            next.notes = typeof updates.notes === 'string' ? updates.notes : '';
        }
        if (updates.specs !== undefined) {
            if (!Array.isArray(updates.specs)) {
                return _fail('specs must be an array.');
            }
            var specsYear = options.effectiveYear !== undefined
                ? options.effectiveYear : _professionCurrentYear();
            if (typeof specsYear !== 'number' || !isFinite(specsYear) || Math.floor(specsYear) !== specsYear) {
                return _fail('A valid effectiveYear is required to record specialization history.');
            }
            if ((typeof next.startYear === 'number' && specsYear < next.startYear) ||
                (typeof next.endYear === 'number' && specsYear > next.endYear)) {
                return _fail('Specializations can only change while the profession is active.');
            }
            var specsProjection = getProfessionAtYear(characterId, professionId, specsYear);
            var existingSpecsAtYear = specsProjection &&
                specsProjection.historicalSpecializationsUnknown !== true
                ? specsProjection.profession.specs : (current.specs || []);
            if (JSON.stringify(updates.specs) !== JSON.stringify(existingSpecsAtYear)) {
                _appendProfessionFieldHistory(next, 'specs', specsYear, updates.specs, 'specializations-updated');
            }
            next.specs = updates.specs.slice();
        }
        if (updates.baseSalary !== undefined && !_isValidSalaryOrMissing(updates.baseSalary)) {
            return _fail('baseSalary must be a non-negative number.');
        }
        if (updates.customSalary !== undefined && !_isValidSalaryOrMissing(updates.customSalary)) {
            return _fail('customSalary must be a non-negative number or null.');
        }
        if (updates.baseSalary !== undefined || updates.customSalary !== undefined) {
            var nextBaseSalary = updates.baseSalary !== undefined
                ? updates.baseSalary : next.baseSalary;
            var nextCustomSalary = updates.customSalary !== undefined
                ? updates.customSalary : next.customSalary;
            if (nextBaseSalary !== next.baseSalary || nextCustomSalary !== next.customSalary) {
                var compensationYear = options.effectiveYear !== undefined
                    ? options.effectiveYear : _professionCurrentYear();
                if (typeof compensationYear !== 'number' || !isFinite(compensationYear) ||
                    Math.floor(compensationYear) !== compensationYear) {
                    return _fail('A valid effectiveYear is required to record profession compensation history.');
                }
                if ((typeof next.startYear === 'number' && compensationYear < next.startYear) ||
                    (typeof next.endYear === 'number' && compensationYear > next.endYear)) {
                    return _fail('Compensation can only change while the profession is active.');
                }
                _appendProfessionCompensationHistory(
                    next, compensationYear, nextBaseSalary, nextCustomSalary,
                    'profession-compensation-updated'
                );
            }
            next.baseSalary = nextBaseSalary;
            next.customSalary = nextCustomSalary;
        }
        if (updates.salaryHistory !== undefined) {
            if (!Array.isArray(updates.salaryHistory)) {
                return _fail('salaryHistory must be an array.');
            }
            next.salaryHistory = updates.salaryHistory.slice();
        }
        if (updates.salaryLastCalculated !== undefined) {
            if (!_isValidYearOrMissing(updates.salaryLastCalculated)) {
                return _fail('salaryLastCalculated must be a valid world year or null.');
            }
            next.salaryLastCalculated = updates.salaryLastCalculated;
        }
        if (updates.paysSalary !== undefined) {
            if (typeof updates.paysSalary !== 'boolean') {
                return _fail('paysSalary must be a boolean.');
            }
            var paysSalaryYear = options.effectiveYear !== undefined
                ? options.effectiveYear : _professionCurrentYear();
            if (typeof paysSalaryYear !== 'number' || !isFinite(paysSalaryYear) ||
                Math.floor(paysSalaryYear) !== paysSalaryYear) {
                return _fail('A valid effectiveYear is required to record salary eligibility history.');
            }
            if ((typeof next.startYear === 'number' && paysSalaryYear < next.startYear) ||
                (typeof next.endYear === 'number' && paysSalaryYear > next.endYear)) {
                return _fail('Salary eligibility can only change while the profession is active.');
            }
            var paysSalaryProjection = getProfessionAtYear(characterId, professionId, paysSalaryYear);
            var existingPaysSalaryAtYear = paysSalaryProjection &&
                paysSalaryProjection.historicalPaysSalaryUnknown !== true
                ? paysSalaryProjection.profession.paysSalary : null;
            if (existingPaysSalaryAtYear !== updates.paysSalary) {
                _appendProfessionFieldHistory(
                    next, 'paysSalary', paysSalaryYear, updates.paysSalary, 'salary-eligibility-updated'
                );
            }
            next.paysSalary = updates.paysSalary;
        }

        var nextProfessions = existing.slice();
        nextProfessions[idx] = next;

        var writeResult = _writeProfessions(characterId, nextProfessions);
        if (!writeResult.success) return writeResult;

        return _ok({ profession: next });
    }

    function removeProfession(characterId, professionId, options) {
        options = options || {};
        if (!_hasId(characterId)) return _fail('Character id is required.');
        if (!_hasId(professionId)) return _fail('Profession id is required.');

        var character = CS.getLiveCharacterForMutation(characterId);
        if (!character) return _fail('Character not found.');
        if (character.isDeleted === true) {
            return _fail('Character is soft-deleted. Restore first to modify.');
        }

        var effectiveYear = options.effectiveYear !== undefined
            ? options.effectiveYear : _professionCurrentYear();
        if (options.sourceEventId !== undefined && options.sourceEventId !== null &&
            (typeof options.sourceEventId !== 'string' || !options.sourceEventId.trim())) {
            return _fail('A non-empty sourceEventId is required when supplied.');
        }
        if (!_isValidYearOrMissing(effectiveYear) || _isMissing(effectiveYear)) {
            return _fail('A valid effectiveYear is required to end a profession.');
        }

        var existing = Array.isArray(character.professions)
            ? character.professions
            : [];
        var idx = _findProfessionIndex(existing, professionId);
        if (idx === -1) return _fail('Character does not have this profession.');

        var nextProfessions = existing.slice();
        var ended = _normaliseNewProfession(existing[idx]);
        if (typeof ended.endYear === 'number' && ended.endYear <= effectiveYear) {
            return _ok({ characterId: characterId, professionId: professionId, endYear: ended.endYear, unchanged: true });
        }
        if (typeof ended.startYear === 'number' && effectiveYear < ended.startYear) {
            return _fail('Profession cannot end before its startYear.');
        }
        ended.endYear = effectiveYear;
        nextProfessions[idx] = ended;

        var writeResult = _writeProfessions(characterId, nextProfessions);
        if (!writeResult.success) return writeResult;

        return _ok({
            characterId: characterId,
            professionId: professionId,
            endYear: effectiveYear
        });
    }

    function removeProfessionFromAll(professionId, options) {
        options = options || {};
        if (!_hasId(professionId)) return _fail('Profession id is required.');
        if (typeof CS.applyDomainFieldPatches !== 'function') {
            return _fail('CharacterState.applyDomainFieldPatches is required for atomic profession removal.');
        }
        var effectiveYear = options.effectiveYear !== undefined
            ? options.effectiveYear : _professionCurrentYear();
        if (!_isValidYearOrMissing(effectiveYear) || _isMissing(effectiveYear)) {
            return _fail('A valid effectiveYear is required to end a profession.');
        }

        var projections = CS.getAllCharacters();
        var changes = [];
        for (var i = 0; i < projections.length; i++) {
            var live = CS.getLiveCharacterForMutation(projections[i].id);
            if (!live || !Array.isArray(live.professions)) continue;
            if (_findProfessionIndex(live.professions, professionId) === -1) continue;

            var next = live.professions.slice();
            for (var j = 0; j < next.length; j++) {
                if (!next[j] || next[j].id !== professionId) continue;
                var ended = _normaliseNewProfession(next[j]);
                if (typeof ended.endYear === 'number' && ended.endYear <= effectiveYear) continue;
                if (typeof ended.startYear === 'number' && effectiveYear < ended.startYear) {
                    return _fail('Profession ' + professionId + ' cannot end before its startYear for character ' + live.id + '.');
                }
                ended.endYear = effectiveYear;
                next[j] = ended;
            }
            changes.push({ id: live.id, updates: { professions: next } });
        }

        if (changes.length === 0) {
            return _ok({ removedCount: 0, characterIds: [] });
        }

        var result = CS.applyDomainFieldPatches(changes);
        if (!result || result.success !== true) {
            return _fail(result && result.reason
                ? result.reason
                : 'CharacterState refused the atomic profession removal batch.');
        }

        return _ok({
            removedCount: result.characterIds.length,
            characterIds: result.characterIds,
            endYear: effectiveYear
        });
    }

    function replaceProfessions(characterId, professions) {
        if (!_hasId(characterId)) return _fail('Character id is required.');
        if (!Array.isArray(professions)) {
            return _fail('professions must be an array.');
        }

        var character = CS.getLiveCharacterForMutation(characterId);
        if (!character) return _fail('Character not found.');

        var seen = {};
        var normalised = [];
        for (var i = 0; i < professions.length; i++) {
            var p = professions[i];
            if (!_isPlainObject(p)) {
                return _fail('Profession at index ' + i + ' is not an object.');
            }
            if (!_hasId(p.id)) {
                return _fail('Profession at index ' + i + ' has no id.');
            }
            if (!_isNonEmptyString(p.name)) {
                return _fail('Profession at index ' + i + ' has no name.');
            }
            if (!_isValidSkillLevel(p.skillLevel)) {
                return _fail('Profession at index ' + i + ' has invalid skillLevel.');
            }
            if (seen[p.id]) {
                return _fail('Duplicate profession id "' + p.id + '" in array.');
            }
            seen[p.id] = true;
            normalised.push(_normaliseNewProfession(p));
        }

        var writeResult = _writeProfessions(characterId, normalised);
        if (!writeResult.success) return writeResult;

        return _ok({ professions: normalised });
    }

    /**
     * Appends a specialization to an existing profession entry.
     *
     * This is the sanctioned writer for `profession.specs`. It routes
     * through updateProfession (the character-commands-owned profession
     * writer) rather than mutating character.professions directly.
     *
     * Added for apprenticeship-commands.js's teachSpecialization path,
     * which load-time requires this method on CharacterCommands. See
     * PROFESSION SPECIALIZATIONS in the module header.
     *
     * Idempotency: if the specialization is already present on the
     * profession, returns { success: true, unchanged: true } without
     * writing.
     *
     * @param {string} characterId
     * @param {string} roleId            profession entry id
     * @param {string} specializationName
     * @returns {{ success: boolean, reason?: string, unchanged?: boolean, specs?: string[] }}
     */
    function addProfessionSpecialization(characterId, roleId, specializationName, options) {
        options = options || {};
        if (!_hasId(characterId)) return _fail('Character id is required.');
        if (!_hasId(roleId)) return _fail('roleId is required.');
        if (typeof specializationName !== 'string'
            || specializationName.trim() === '') {
            return _fail('specializationName is required.');
        }

        var character = CS.getLiveCharacterForMutation(characterId);
        if (!character) return _fail('Character not found.');
        if (character.isDeleted === true) {
            return _fail('Character is soft-deleted. Restore first to modify.');
        }

        var idx = _findProfessionIndex(character.professions, roleId);
        if (idx === -1) {
            return _fail('Character does not hold this role.');
        }

        var current = _normaliseNewProfession(character.professions[idx]);
        var specs = current.specs.slice();

        if (specs.indexOf(specializationName) !== -1) {
            return _ok({ unchanged: true, specs: specs });
        }

        specs.push(specializationName);

        var updateResult = updateProfession(characterId, roleId, { specs: specs }, options);
        if (!updateResult || updateResult.success !== true) {
            return _fail(updateResult && updateResult.reason
                ? updateResult.reason
                : 'Failed to update profession specializations.');
        }

        return _ok({ unchanged: false, specs: specs });
    }

    // =========================================================================
    // 12. PROFESSION PRIMACY
    // =========================================================================

    function setPrimaryProfession(characterId, professionId, options) {
        options = options || {};
        if (!_hasId(characterId)) return _fail('Character id is required.');
        if (!_hasId(professionId)) return _fail('Profession id is required.');

        var character = CS.getLiveCharacterForMutation(characterId);
        if (!character) return _fail('Character not found.');
        if (character.isDeleted === true) {
            return _fail('Character is soft-deleted. Restore first to modify.');
        }

        var existing = Array.isArray(character.professions)
            ? character.professions
            : [];
        var targetProfessionIndex = _findProfessionIndex(existing, professionId);
        if (targetProfessionIndex === -1) {
            return _fail('Character does not have this profession.');
        }
        var effectiveYear = options.effectiveYear !== undefined
            ? options.effectiveYear : _professionCurrentYear();
        if (typeof effectiveYear !== 'number' || !isFinite(effectiveYear) || Math.floor(effectiveYear) !== effectiveYear) {
            return _fail('A valid effectiveYear is required to record primary profession history.');
        }
        var targetProfession = existing[targetProfessionIndex];
        if ((typeof targetProfession.startYear === 'number' && effectiveYear < targetProfession.startYear) ||
            (typeof targetProfession.endYear === 'number' && effectiveYear > targetProfession.endYear)) {
            return _fail('The selected primary profession must be active in the effective year.');
        }
        var nextProfessions = [];
        for (var i = 0; i < existing.length; i++) {
            var copy = _normaliseNewProfession(existing[i]);
            var isPrimary = existing[i].id === professionId;
            var primaryProjection = getProfessionAtYear(characterId, existing[i].id, effectiveYear);
            var wasPrimary = primaryProjection && primaryProjection.historicalPrimaryUnknown !== true
                ? primaryProjection.profession.primary === true : copy.primary === true;
            if (wasPrimary !== isPrimary) {
                _appendProfessionFieldHistory(copy, 'primary', effectiveYear, isPrimary, 'primary-profession-updated');
            }
            copy.primary = isPrimary;
            nextProfessions.push(copy);
        }

        var writeResult = _writeProfessions(characterId, nextProfessions);
        if (!writeResult.success) return writeResult;

        return _ok();
    }

    function clearPrimaryProfession(characterId, options) {
        options = options || {};
        if (!_hasId(characterId)) return _fail('Character id is required.');

        var character = CS.getLiveCharacterForMutation(characterId);
        if (!character) return _fail('Character not found.');

        var existing = Array.isArray(character.professions)
            ? character.professions
            : [];
        if (existing.length === 0) return _ok();

        var effectiveYear = options.effectiveYear !== undefined
            ? options.effectiveYear : _professionCurrentYear();
        if (typeof effectiveYear !== 'number' || !isFinite(effectiveYear) || Math.floor(effectiveYear) !== effectiveYear) {
            return _fail('A valid effectiveYear is required to record primary profession history.');
        }
        var nextProfessions = [];
        for (var i = 0; i < existing.length; i++) {
            var copy = _normaliseNewProfession(existing[i]);
            var primaryProjection = getProfessionAtYear(characterId, existing[i].id, effectiveYear);
            var wasPrimary = primaryProjection && primaryProjection.historicalPrimaryUnknown !== true
                ? primaryProjection.profession.primary === true : copy.primary === true;
            if (wasPrimary) {
                _appendProfessionFieldHistory(copy, 'primary', effectiveYear, false, 'primary-profession-cleared');
            }
            copy.primary = false;
            nextProfessions.push(copy);
        }

        var writeResult = _writeProfessions(characterId, nextProfessions);
        if (!writeResult.success) return writeResult;

        return _ok();
    }

    // =========================================================================
    // 13. SURNAME HISTORY
    // =========================================================================
    //
    // Four writers touch character.surnameHistory and the paired
    // character.surname field:
    //
    //   recordCharacterSurnameChange   APPENDS a new entry and sets the
    //                                  character.surname to the new value.
    //                                  This is the "make a change" command.
    //
    //   revertCharacterSurnameChange   POPS the last entry and restores
    //                                  character.surname to the previous
    //                                  entry's surname (or birthSurname).
    //                                  This is the "undo the last change"
    //                                  command.
    //
    //   updateSurnameChangeEntry       EDITS an existing entry in place.
    //                                  Does NOT change character.surname.
    //                                  This is the "fix a mistake in a
    //                                  recorded entry" command.
    //
    //   deleteSurnameChangeEntry       REMOVES an existing entry. If the
    //                                  removed entry was the last one and
    //                                  its surname matched the character's
    //                                  current surname, also reverts
    //                                  character.surname. This is the
    //                                  "remove a bad entry" command.
    //
    //   updateBirthSurname             EDITS the anchor birthSurname.
    //                                  Does NOT change character.surname.
    //
    // All five route through CharacterState.updateCharacter. None of
    // them write to the live record directly.
    //
    // The tab is expected to reason about which of these to call based
    // on user intent. For example, editing the last entry's surname may
    // be accompanied by a recordCharacterSurnameChange call if the user
    // also wants the character's current surname to change. The commands
    // remain single-purpose: each does exactly one thing.

    function _readSurnameHistory(character) {
        if (!_isPlainObject(character.surnameHistory)) {
            return {
                birthSurname: typeof character.surname === 'string'
                    ? character.surname
                    : '',
                entries: [],
                lastUpdated: _isMissing(character.birthYear)
                    ? window.getCurrentYear()
                    : character.birthYear
            };
        }
        return {
            birthSurname: typeof character.surnameHistory.birthSurname === 'string'
                ? character.surnameHistory.birthSurname
                : (typeof character.surname === 'string' ? character.surname : ''),
            entries: Array.isArray(character.surnameHistory.entries)
                ? character.surnameHistory.entries.slice()
                : [],
            lastUpdated: _isMissing(character.surnameHistory.lastUpdated)
                ? window.getCurrentYear()
                : character.surnameHistory.lastUpdated
        };
    }

    function recordCharacterSurnameChange(id, newSurname, year, reason, options) {
        if (!_hasId(id)) return _fail('Character id is required.');
        if (typeof newSurname !== 'string') {
            return _fail('New surname must be a string.');
        }
        if (_isMissing(options)) options = {};
        if (!_isPlainObject(options)) {
            return _fail('Options must be a plain object.');
        }

        var character = CS.getLiveCharacterForMutation(id);
        if (!character) return _fail('Character not found.');
        if (character.isDeleted === true) {
            return _fail('Character is soft-deleted. Restore first to modify.');
        }

        if (!_isValidYearOrMissing(year)) {
            return _fail('year must be a valid world year or omitted.');
        }
        var changeYear = _resolveYear(year);

        var history = _readSurnameHistory(character);
        // Copy the entries array into a fresh array so the update is
        // clean (CS.updateCharacter replaces the field, but we want a
        // fresh array regardless so the caller's history object is not
        // mutated if the write fails).
        history.entries = history.entries.slice();

        var previousSurname = _isMissing(options.previousSurname)
            ? (typeof character.surname === 'string' ? character.surname : '')
            : options.previousSurname;

        var change = {
            surname: newSurname,
            year: changeYear,
            reason: typeof reason === 'string' ? reason : 'custom',
            previousSurname: previousSurname,
            spouseId: _isMissing(options.spouseId) ? null : options.spouseId,
            notes: _isMissing(options.notes) ? '' : options.notes
        };

        history.entries.push(change);
        history.lastUpdated = changeYear;

        var update = CS.updateCharacter(id, {
            surname: newSurname,
            surnameHistory: history
        });
        if (!update || update.success !== true) {
            return _fail(update && update.reason
                ? update.reason
                : 'CharacterState refused the update.');
        }

        return _ok({ change: change });
    }

    function revertCharacterSurnameChange(id) {
        if (!_hasId(id)) return _fail('Character id is required.');

        var character = CS.getLiveCharacterForMutation(id);
        if (!character) return _fail('Character not found.');
        if (character.isDeleted === true) {
            return _fail('Character is soft-deleted. Restore first to modify.');
        }

        var history = character.surnameHistory;
        if (!_isPlainObject(history)
            || !Array.isArray(history.entries)
            || history.entries.length === 0) {
            return _fail('No surname changes to revert.');
        }

        var entries = history.entries.slice();
        var lastChange = entries.pop();

        var restoredSurname = lastChange.previousSurname
            || history.birthSurname
            || '';

        var nextHistory = {
            birthSurname: typeof history.birthSurname === 'string' ? history.birthSurname : '',
            entries: entries,
            lastUpdated: entries.length > 0
                ? entries[entries.length - 1].year
                : _resolveYear(character.birthYear)
        };

        var update = CS.updateCharacter(id, {
            surname: restoredSurname,
            surnameHistory: nextHistory
        });
        if (!update || update.success !== true) {
            return _fail(update && update.reason
                ? update.reason
                : 'CharacterState refused the update.');
        }

        return _ok({ reverted: lastChange });
    }

    /**
     * Edits a single existing surname-change entry in place.
     *
     * Accepts a patch with any subset of:
     *   surname           string (non-empty)
     *   year              number | null
     *   reason            string
     *   notes             string
     *   spouseId          string | null
     *   previousSurname   string | null
     *
     * Does NOT change character.surname. If the user edits the last
     * entry's surname and wants the current surname to follow, they
     * must also call recordCharacterSurnameChange (creating a new
     * entry) or updateCharacter (character-owned surname field). This
     * command stays single-purpose.
     *
     * @param {string} characterId
     * @param {number} index  zero-based index into surnameHistory.entries
     * @param {Object} patch
     * @returns {{ success: boolean, reason?: string, entry?: Object }}
     */
    function updateSurnameChangeEntry(characterId, index, patch) {
        if (!_hasId(characterId)) return _fail('Character id is required.');
        if (typeof index !== 'number' || !Number.isInteger(index) || index < 0) {
            return _fail('index must be a non-negative integer.');
        }
        if (!_isPlainObject(patch)) {
            return _fail('patch must be a plain object.');
        }

        var character = CS.getLiveCharacterForMutation(characterId);
        if (!character) return _fail('Character not found.');
        if (character.isDeleted === true) {
            return _fail('Character is soft-deleted. Restore first to modify.');
        }

        var history = _readSurnameHistory(character);
        if (!_isValidIndex(index, history.entries.length)) {
            return _fail('Surname history entry not found at index ' + index + '.');
        }

        var current = history.entries[index];
        if (!current || typeof current !== 'object') {
            return _fail('Surname history entry at index ' + index +
                         ' is malformed.');
        }

        var next = {
            surname: current.surname,
            year: current.year,
            reason: current.reason,
            previousSurname: current.previousSurname,
            spouseId: current.spouseId,
            notes: current.notes
        };

        if (Object.prototype.hasOwnProperty.call(patch, 'surname')) {
            if (typeof patch.surname !== 'string' || patch.surname.trim() === '') {
                return _fail('surname must be a non-empty string.');
            }
            next.surname = patch.surname;
        }
        if (Object.prototype.hasOwnProperty.call(patch, 'year')) {
            if (!_isMissing(patch.year) && !_isValidYearOrMissing(patch.year)) {
                return _fail('year must be a valid world year or null.');
            }
            next.year = _isMissing(patch.year) ? null : patch.year;
        }
        if (Object.prototype.hasOwnProperty.call(patch, 'reason')) {
            if (!_isMissing(patch.reason) && typeof patch.reason !== 'string') {
                return _fail('reason must be a string when provided.');
            }
            next.reason = _isMissing(patch.reason) ? 'custom' : String(patch.reason);
        }
        if (Object.prototype.hasOwnProperty.call(patch, 'notes')) {
            if (!_isMissing(patch.notes) && typeof patch.notes !== 'string') {
                return _fail('notes must be a string when provided.');
            }
            next.notes = _isMissing(patch.notes) ? '' : String(patch.notes);
        }
        if (Object.prototype.hasOwnProperty.call(patch, 'spouseId')) {
            if (!_isMissing(patch.spouseId) && typeof patch.spouseId !== 'string') {
                return _fail('spouseId must be a string or null.');
            }
            next.spouseId = _isMissing(patch.spouseId) ? null : patch.spouseId;
        }
        if (Object.prototype.hasOwnProperty.call(patch, 'previousSurname')) {
            if (!_isMissing(patch.previousSurname)
                && typeof patch.previousSurname !== 'string') {
                return _fail('previousSurname must be a string or null.');
            }
            next.previousSurname = _isMissing(patch.previousSurname)
                ? null
                : patch.previousSurname;
        }

        var nextEntries = history.entries.slice();
        nextEntries[index] = next;

        // lastUpdated reflects the most recent entry's year (or the
        // birth year when no entries remain).
        var nextLastUpdated = nextEntries.length > 0
            ? (typeof nextEntries[nextEntries.length - 1].year === 'number'
                ? nextEntries[nextEntries.length - 1].year
                : _resolveYear(character.birthYear))
            : _resolveYear(character.birthYear);

        var nextHistory = {
            birthSurname: history.birthSurname,
            entries: nextEntries,
            lastUpdated: nextLastUpdated
        };
        var patch = { surnameHistory: nextHistory };

        // If this is the latest history entry and it still explains the
        // character's current surname, editing the entry must update that
        // current value too. Otherwise deleting the edited entry cannot
        // correctly restore its previous surname.
        if (index === history.entries.length - 1
            && typeof current.surname === 'string'
            && current.surname === (typeof character.surname === 'string' ? character.surname : '')) {
            patch.surname = next.surname;
        }

        var update = CS.updateCharacter(characterId, patch);
        if (!update || update.success !== true) {
            return _fail(update && update.reason
                ? update.reason
                : 'CharacterState refused the surname-history write.');
        }

        return _ok({ entry: next, index: index });
    }

    /**
     * Removes a single existing surname-change entry.
     *
     * If the removed entry was the LAST entry, and its surname matched
     * the character's current surname, the command also reverts
     * character.surname to the previous entry's surname (or the birth
     * surname when no entries remain). This prevents a character whose
     * current surname has no recorded justification.
     *
     * If the removed entry was NOT the last one, character.surname is
     * not touched. The entries that follow the removed one remain
     * unchanged; this is deliberate — the user asked to remove one
     * entry, not to re-derive the entire surname chain.
     *
     * @param {string} characterId
     * @param {number} index
     * @returns {{ success: boolean, reason?: string, removed?: Object,
     *             surnameReverted?: boolean, newSurname?: string }}
     */
    function deleteSurnameChangeEntry(characterId, index) {
        if (!_hasId(characterId)) return _fail('Character id is required.');
        if (typeof index !== 'number' || !Number.isInteger(index) || index < 0) {
            return _fail('index must be a non-negative integer.');
        }

        var character = CS.getLiveCharacterForMutation(characterId);
        if (!character) return _fail('Character not found.');
        if (character.isDeleted === true) {
            return _fail('Character is soft-deleted. Restore first to modify.');
        }

        var history = _readSurnameHistory(character);
        if (!_isValidIndex(index, history.entries.length)) {
            return _fail('Surname history entry not found at index ' + index + '.');
        }

        var wasLast = (index === history.entries.length - 1);
        var currentSurname = typeof character.surname === 'string'
            ? character.surname
            : '';

        var nextEntries = history.entries.slice();
        var removed = nextEntries.splice(index, 1)[0];

        var nextSurname = currentSurname;
        var surnameReverted = false;

        if (wasLast
            && removed
            && typeof removed.surname === 'string'
            && removed.surname === currentSurname) {
            // The removed entry was the current surname's justification.
            // Revert character.surname to the previous anchor.
            if (nextEntries.length > 0) {
                nextSurname = nextEntries[nextEntries.length - 1].surname
                    || history.birthSurname
                    || '';
            } else {
                nextSurname = history.birthSurname || '';
            }
            surnameReverted = true;
        }

        var nextLastUpdated = nextEntries.length > 0
            ? (typeof nextEntries[nextEntries.length - 1].year === 'number'
                ? nextEntries[nextEntries.length - 1].year
                : _resolveYear(character.birthYear))
            : _resolveYear(character.birthYear);

        var nextHistory = {
            birthSurname: history.birthSurname,
            entries: nextEntries,
            lastUpdated: nextLastUpdated
        };

        var patch = { surnameHistory: nextHistory };
        if (surnameReverted) patch.surname = nextSurname;

        var update = CS.updateCharacter(characterId, patch);
        if (!update || update.success !== true) {
            return _fail(update && update.reason
                ? update.reason
                : 'CharacterState refused the surname-history write.');
        }

        return _ok({
            removed: removed,
            index: index,
            surnameReverted: surnameReverted,
            newSurname: nextSurname
        });
    }

    /**
     * Edits the birth surname (the anchor of the surname history).
     *
     * Does NOT change character.surname. The birth surname is a
     * historical fact ("what surname was this character born with"),
     * independent of the current surname.
     *
     * @param {string} characterId
     * @param {string} newBirthSurname
     * @returns {{ success: boolean, reason?: string, birthSurname?: string }}
     */
    function updateBirthSurname(characterId, newBirthSurname) {
        if (!_hasId(characterId)) return _fail('Character id is required.');
        if (typeof newBirthSurname !== 'string') {
            return _fail('newBirthSurname must be a string.');
        }

        var character = CS.getLiveCharacterForMutation(characterId);
        if (!character) return _fail('Character not found.');
        if (character.isDeleted === true) {
            return _fail('Character is soft-deleted. Restore first to modify.');
        }

        var history = _readSurnameHistory(character);
        var nextHistory = {
            birthSurname: newBirthSurname,
            entries: history.entries.slice(),
            lastUpdated: _isMissing(history.lastUpdated)
                ? _resolveYear(character.birthYear)
                : history.lastUpdated
        };

        var update = CS.updateCharacter(characterId, {
            surnameHistory: nextHistory
        });
        if (!update || update.success !== true) {
            return _fail(update && update.reason
                ? update.reason
                : 'CharacterState refused the surname-history write.');
        }

        return _ok({ birthSurname: newBirthSurname });
    }

    // =========================================================================
    // 14. RELIGION ORCHESTRATION (delegates to ReligionCommands)
    // =========================================================================
    //
    // These three commands delegate to ReligionCommands, which in turn
    // routes through setReligion (the sanctioned writer). They exist on
    // CharacterCommands because callers that already hold a reference to
    // CharacterCommands should not need to know about the religion
    // domain's module structure.
    //
    // CharacterCommands does NOT re-implement any religion logic here.
    // The conversion reason, eligibility rules, and default handling all
    // live in ReligionCommands / ReligionRules / ReligionConstants.

    function _requireReligionCommands() {
        if (typeof window.ReligionCommands === 'undefined') {
            return { ok: false, reason: 'ReligionCommands module is not loaded.' };
        }
        if (typeof window.ReligionCommands.assignReligionToCharacter !== 'function') {
            return { ok: false, reason: 'ReligionCommands.assignReligionToCharacter is required.' };
        }
        if (typeof window.ReligionCommands.convertCharacter !== 'function') {
            return { ok: false, reason: 'ReligionCommands.convertCharacter is required.' };
        }
        if (typeof window.ReligionCommands.removeReligionFromCharacter !== 'function') {
            return { ok: false, reason: 'ReligionCommands.removeReligionFromCharacter is required.' };
        }
        return { ok: true };
    }

    function assignCharacterReligion(characterId, religionId, options) {
        if (!_hasId(characterId)) return _fail('Character id is required.');
        if (!_hasId(religionId)) return _fail('Religion id is required.');

        var character = CS.getLiveCharacterForMutation(characterId);
        if (!character) return _fail('Character not found.');
        if (character.isDeleted === true) {
            return _fail('Character is soft-deleted. Restore first to modify.');
        }

        if (character.religionId === religionId) {
            return _ok({ unchanged: true });
        }

        if (_isMissing(options)) options = {};
        if (!_isPlainObject(options)) {
            return _fail('Options must be a plain object.');
        }

        var deps = _requireReligionCommands();
        if (!deps.ok) return _fail(deps.reason);

        if (!_isValidYearOrMissing(options.year)) {
            return _fail('year must be a valid world year or omitted.');
        }

        var resolvedYear = _resolveYear(options.year);
        var result;

        if (_hasId(character.religionId)) {
            result = window.ReligionCommands.convertCharacter(characterId, religionId, {
                year: resolvedYear,
                reason: _isMissing(options.reason) ? 'personal' : options.reason,
                notes: _isMissing(options.notes) ? '' : options.notes
            });
        } else {
            result = window.ReligionCommands.assignReligionToCharacter(characterId, religionId, {
                year: resolvedYear,
                reason: _isMissing(options.reason) ? 'assignment' : options.reason,
                notes: _isMissing(options.notes) ? '' : options.notes
            });
        }

        if (!result || result.success !== true) {
            return _fail(result && result.reason
                ? result.reason
                : 'Religion mutation failed.');
        }
        return _ok(result);
    }

    function removeCharacterReligion(characterId) {
        if (!_hasId(characterId)) return _fail('Character id is required.');

        var character = CS.getLiveCharacterForMutation(characterId);
        if (!character) return _fail('Character not found.');
        if (character.isDeleted === true) {
            return _fail('Character is soft-deleted. Restore first to modify.');
        }

        if (!_hasId(character.religionId)) {
            return _fail('Character has no religion.');
        }

        var deps = _requireReligionCommands();
        if (!deps.ok) return _fail(deps.reason);

        var result = window.ReligionCommands.removeReligionFromCharacter(characterId);
        if (!result || result.success !== true) {
            return _fail(result && result.reason
                ? result.reason
                : 'Religion removal failed.');
        }
        return _ok(result);
    }

    // =========================================================================
    // 15. EDUCATION CONTAINER INITIALISATION
    // =========================================================================

    function initializeEducationContainers(characterId) {
        if (!_hasId(characterId)) return _fail('Character id is required.');

        var character = CS.getLiveCharacterForMutation(characterId);
        if (!character) return _fail('Character not found.');

        var patch = {};
        var changed = false;

        if (!_isPlainObject(character.subjectProgress)) {
            patch.subjectProgress = {};
            changed = true;
        }
        if (character.isLiterate === undefined) {
            patch.isLiterate = false;
            changed = true;
        }
        var educationNeedsInit = !_isPlainObject(character.education);
        if (!Array.isArray(character.educationHistory)) {
            patch.educationHistory = [];
            changed = true;
        }

        if (!changed) {
            return _ok({ initialized: false });
        }

        patch.updatedAt = Date.now();

        if (changed) {
            var update = CS.applyDomainFieldPatch(characterId, patch);
            if (!update || update.success !== true) {
                return _fail(update && update.reason
                    ? update.reason
                    : 'CharacterState refused the education container write.');
            }
        }

        if (educationNeedsInit) {
            var educationUpdate = CS.applyDomainFieldPatch(characterId, {
                education: {}
            });
            if (!educationUpdate || educationUpdate.success !== true) {
                return _fail(educationUpdate && educationUpdate.reason
                    ? educationUpdate.reason
                    : 'CharacterState refused the education-domain container write.');
            }
        }

        return _ok({ initialized: changed || educationNeedsInit });
    }

    // =========================================================================
    // 16. EDUCATION RECORD (character.education)
    // =========================================================================

    function _normaliseEducationEntry(current, incoming) {
        var base = _isPlainObject(current) ? current : {};
        return {
            institutionName: _isMissing(incoming.institutionName)
                ? (typeof base.institutionName === 'string' ? base.institutionName : '')
                : String(incoming.institutionName),
            institutionType: _isMissing(incoming.institutionType)
                ? (typeof base.institutionType === 'string' ? base.institutionType : '')
                : String(incoming.institutionType),
            enrolledYear: _isMissing(incoming.enrolledYear)
                ? (_isMissing(base.enrolledYear) ? null : base.enrolledYear)
                : incoming.enrolledYear,
            graduated: incoming.graduated !== undefined
                ? incoming.graduated === true
                : (base.graduated === true),
            graduationYear: incoming.graduationYear !== undefined
                ? incoming.graduationYear
                : (_isMissing(base.graduationYear) ? null : base.graduationYear),
            grantedRole: incoming.grantedRole !== undefined
                ? incoming.grantedRole
                : (_isMissing(base.grantedRole) ? null : base.grantedRole),
            withdrawn: incoming.withdrawn !== undefined
                ? incoming.withdrawn === true
                : (base.withdrawn === true),
            withdrawnReason: _isMissing(incoming.withdrawnReason)
                ? (typeof base.withdrawnReason === 'string' ? base.withdrawnReason : '')
                : String(incoming.withdrawnReason),
            withdrawnYear: incoming.withdrawnYear !== undefined
                ? incoming.withdrawnYear
                : (_isMissing(base.withdrawnYear) ? null : base.withdrawnYear),
            degreeId: incoming.degreeId !== undefined ? incoming.degreeId : (base.degreeId || null),
            degreeName: incoming.degreeName !== undefined ? incoming.degreeName : (base.degreeName || null),
            degreeYear: incoming.degreeYear !== undefined ? incoming.degreeYear : (base.degreeYear || null),
            degreeEntryYear: incoming.degreeEntryYear !== undefined ? incoming.degreeEntryYear : (base.degreeEntryYear || null),
            earnedCredits: incoming.earnedCredits !== undefined ? incoming.earnedCredits : (base.earnedCredits || 0),
            requiredCredits: incoming.requiredCredits !== undefined ? incoming.requiredCredits : (base.requiredCredits || null),
            degreeStartYear: incoming.degreeStartYear !== undefined ? incoming.degreeStartYear : (base.degreeStartYear || null),
            qualificationLevel: incoming.qualificationLevel !== undefined ? incoming.qualificationLevel : (base.qualificationLevel || null),
            qualificationTitle: incoming.qualificationTitle !== undefined ? incoming.qualificationTitle : (base.qualificationTitle || null),
            qualificationAwarded: incoming.qualificationAwarded !== undefined ? incoming.qualificationAwarded : (base.qualificationAwarded || null),
            qualificationAwards: Array.isArray(incoming.qualificationAwards)
                ? incoming.qualificationAwards.map(function (award) { return Object.assign({}, award); })
                : (Array.isArray(base.qualificationAwards) ? base.qualificationAwards.map(function (award) { return Object.assign({}, award); }) : []),
            statusHistory: Array.isArray(incoming.statusHistory)
                ? incoming.statusHistory.map(function (event) { return Object.assign({}, event); })
                : (Array.isArray(base.statusHistory) ? base.statusHistory.map(function (event) { return Object.assign({}, event); }) : [])
        };
    }

    function _writeEducationEntry(characterId, institutionId, entry) {
        var character = CS.getLiveCharacterForMutation(characterId);
        if (!character) return _fail('Character not found.');

        var education = _isPlainObject(character.education)
            ? Object.assign({}, character.education)
            : {};
        education[institutionId] = entry;

        var update = CS.applyDomainFieldPatch(characterId, {
            education: education,
            updatedAt: Date.now()
        });
        if (!update || update.success !== true) {
            return _fail(update && update.reason
                ? update.reason
                : 'CharacterState refused the education write.');
        }
        return _ok();
    }

    function getEducationRecord(characterId, institutionId) {
        if (!_hasId(characterId)) return null;
        if (!_hasId(institutionId)) return null;

        var character = CS.getLiveCharacterForMutation(characterId);
        if (!character) return null;
        if (!_isPlainObject(character.education)) return null;

        var entry = character.education[institutionId];
        if (!_isPlainObject(entry)) return null;
        return _normaliseEducationEntry(entry, {});
    }

    function getEducationRecords(characterId) {
        if (!_hasId(characterId)) return [];
        var character = CS.getLiveCharacterForMutation(characterId);
        if (!character || !_isPlainObject(character.education)) return [];

        var out = [];
        for (var institutionId in character.education) {
            if (!Object.prototype.hasOwnProperty.call(character.education, institutionId)) continue;
            var entry = character.education[institutionId];
            if (!_isPlainObject(entry)) continue;
            var cloned = _normaliseEducationEntry(entry, {});
            cloned.institutionId = institutionId;
            out.push(cloned);
        }
        return out;
    }

    function removeEducationRecord(characterId, institutionId) {
        if (!_hasId(characterId)) return _fail('Character id is required.');
        if (!_hasId(institutionId)) return _fail('Institution id is required.');

        var character = CS.getLiveCharacterForMutation(characterId);
        if (!character) return _fail('Character not found.');
        if (character.isDeleted === true) {
            return _fail('Character is soft-deleted. Restore first to modify.');
        }

        var education = _isPlainObject(character.education)
            ? Object.assign({}, character.education)
            : {};
        if (!Object.prototype.hasOwnProperty.call(education, institutionId)) {
            return _ok({ characterId: characterId, institutionId: institutionId, alreadyAbsent: true });
        }

        delete education[institutionId];
        var update = CS.applyDomainFieldPatch(characterId, {
            education: education,
            updatedAt: Date.now()
        });
        if (!update || update.success !== true) {
            return _fail(update && update.reason
                ? update.reason
                : 'CharacterState refused the education record removal.');
        }
        return _ok({ characterId: characterId, institutionId: institutionId });
    }

    function recordEducationEnrollment(characterId, institutionId, data) {
        if (!_hasId(characterId)) return _fail('Character id is required.');
        if (!_hasId(institutionId)) return _fail('Institution id is required.');
        if (!_isPlainObject(data)) return _fail('Enrollment data must be a plain object.');

        var character = CS.getLiveCharacterForMutation(characterId);
        if (!character) return _fail('Character not found.');
        if (character.isDeleted === true) {
            return _fail('Character is soft-deleted. Restore first to modify.');
        }

        var current = _isPlainObject(character.education)
            ? character.education[institutionId]
            : null;

        if (_isPlainObject(current) && current.graduated === true &&
            (!data.degreeId || data.degreeId === current.degreeId)) {
            return _fail('Character has already completed this education programme.');
        }

        var enrollmentYear = _isMissing(data.enrolledYear)
            ? window.getCurrentYear() : Number(data.enrolledYear);
        if (!_isValidYearOrMissing(enrollmentYear)) {
            return _fail('Enrollment year must be a valid world year.');
        }
        var statusHistory = Array.isArray(current && current.statusHistory)
            ? current.statusHistory.map(function (event) { return Object.assign({}, event); }) : [];
        statusHistory.push({
            year: enrollmentYear,
            status: 'enrolled',
            degreeId: data.degreeId || null,
            reason: 'enrollment'
        });
        statusHistory.sort(function (a, b) { return Number(a.year) - Number(b.year); });
        var entry = _normaliseEducationEntry(current, {
            statusHistory: statusHistory,
            institutionName: data.institutionName,
            institutionType: data.institutionType,
            enrolledYear: enrollmentYear,
            graduated: false,
            graduationYear: null,
            grantedRole: null,
            withdrawn: false,
            withdrawnReason: '',
            withdrawnYear: null,
            qualificationAwarded: null,
            degreeId: data.degreeId,
            degreeName: data.degreeName,
            degreeYear: data.degreeYear,
            degreeEntryYear: data.degreeEntryYear,
            earnedCredits: data.earnedCredits || 0,
            requiredCredits: data.requiredCredits || null,
            degreeStartYear: data.degreeStartYear,
            qualificationLevel: data.qualificationLevel,
            qualificationTitle: data.qualificationTitle,
            qualificationAwarded: null
        });

        var write = _writeEducationEntry(characterId, institutionId, entry);
        if (!write.success) return write;

        return _ok({ institutionId: institutionId, entry: entry });
    }


    function updateEducationDegreeProgress(characterId, institutionId, data) {
        if (!_hasId(characterId)) return _fail('Character id is required.');
        if (!_hasId(institutionId)) return _fail('Institution id is required.');
        if (!_isPlainObject(data) || !_hasId(data.degreeId)) {
            return _fail('Degree progress data and degree id are required.');
        }
        var character = CS.getLiveCharacterForMutation(characterId);
        if (!character) return _fail('Character not found.');
        if (character.isDeleted === true) return _fail('Character is soft-deleted.');
        var current = _isPlainObject(character.education)
            ? character.education[institutionId] : null;
        if (!_isPlainObject(current) || current.degreeId !== data.degreeId || current.graduated === true) {
            return _fail('Character is not actively enrolled in this degree.');
        }
        var degreeYear = Number(data.degreeYear);
        var earnedCredits = Number(data.earnedCredits);
        var requiredCredits = Number(data.requiredCredits);
        if (!Number.isInteger(degreeYear) || degreeYear < 1 ||
            !Number.isFinite(earnedCredits) || earnedCredits < 0 ||
            !Number.isFinite(requiredCredits) || requiredCredits < 0) {
            return _fail('Degree year and credit totals are invalid.');
        }
        var updates = { degreeYear: degreeYear, earnedCredits: earnedCredits, requiredCredits: requiredCredits };
        if (Array.isArray(data.qualificationAwards)) updates.qualificationAwards = data.qualificationAwards.map(function (award) { return Object.assign({}, award); });
        var entry = _normaliseEducationEntry(current, updates);
        var write = _writeEducationEntry(characterId, institutionId, entry);
        if (!write.success) return write;
        return _ok({ institutionId: institutionId, degreeId: data.degreeId, entry: entry });
    }

    function updateEducationDegreeDetails(characterId, institutionId, data) {
        if (!_hasId(characterId) || !_hasId(institutionId) || !_isPlainObject(data)) return _fail('Character, institution and degree details are required.');
        var character = CS.getLiveCharacterForMutation(characterId);
        if (!character || character.isDeleted === true) return _fail('Character not found or deleted.');
        var current = _isPlainObject(character.education) ? character.education[institutionId] : null;
        if (!_isPlainObject(current)) return _fail('Character education record not found.');
        var allowed = ['degreeId','degreeName','degreeYear','degreeEntryYear','degreeStartYear','qualificationLevel','qualificationTitle','earnedCredits','requiredCredits','qualificationAwarded'];
        var updates = {};
        allowed.forEach(function (key) { if (data[key] !== undefined) updates[key] = data[key]; });
        var entry = _normaliseEducationEntry(current, updates);
        var write = _writeEducationEntry(characterId, institutionId, entry);
        if (!write.success) return write;
        return _ok({ institutionId: institutionId, entry: entry });
    }

    function updateEducationDates(characterId, institutionId, data) {
        if (!_hasId(characterId)) return _fail('Character id is required.');
        if (!_hasId(institutionId)) return _fail('Institution id is required.');
        if (!_isPlainObject(data)) return _fail('Education date data must be a plain object.');

        var character = CS.getLiveCharacterForMutation(characterId);
        if (!character) return _fail('Character not found.');
        if (character.isDeleted === true) {
            return _fail('Character is soft-deleted. Restore first to modify.');
        }

        var current = _isPlainObject(character.education)
            ? character.education[institutionId]
            : null;
        if (!_isPlainObject(current)) {
            return _fail('Character has no education record for this institution.');
        }

        var incoming = {};
        if (data.enrolledYear !== undefined) incoming.enrolledYear = data.enrolledYear;
        if (data.graduationYear !== undefined) incoming.graduationYear = data.graduationYear;
        if (data.withdrawnYear !== undefined) incoming.withdrawnYear = data.withdrawnYear;

        var entry = _normaliseEducationEntry(current, incoming);
        var write = _writeEducationEntry(characterId, institutionId, entry);
        if (!write.success) return write;

        return _ok({ institutionId: institutionId, entry: entry });
    }

    function recordEducationGraduation(characterId, institutionId, data) {
        if (!_hasId(characterId)) return _fail('Character id is required.');
        if (!_hasId(institutionId)) return _fail('Institution id is required.');
        if (!_isPlainObject(data)) return _fail('Graduation data must be a plain object.');

        var character = CS.getLiveCharacterForMutation(characterId);
        if (!character) return _fail('Character not found.');
        if (character.isDeleted === true) {
            return _fail('Character is soft-deleted. Restore first to modify.');
        }

        var current = _isPlainObject(character.education)
            ? character.education[institutionId]
            : null;
        if (!_isPlainObject(current)) {
            return _fail('Character is not enrolled at this institution.');
        }
        if (current.graduated === true) {
            return _fail('Character has already graduated from this institution.');
        }

        var graduationYear = _isMissing(data.graduationYear)
            ? window.getCurrentYear() : Number(data.graduationYear);
        if (!_isValidYearOrMissing(graduationYear)) {
            return _fail('Graduation year must be a valid world year.');
        }
        var statusHistory = Array.isArray(current.statusHistory)
            ? current.statusHistory.map(function (event) { return Object.assign({}, event); }) : [];
        statusHistory.push({
            year: graduationYear,
            status: 'graduated',
            reason: 'graduation'
        });
        statusHistory.sort(function (a, b) { return Number(a.year) - Number(b.year); });
        var entry = _normaliseEducationEntry(current, {
            statusHistory: statusHistory,
            graduated: true,
            graduationYear: graduationYear,
            grantedRole: _isMissing(data.grantedRole) ? null : data.grantedRole,
            degreeId: data.degreeId,
            degreeName: data.degreeName,
            qualificationLevel: data.qualificationLevel,
            qualificationTitle: data.qualificationTitle,
            qualificationAwarded: data.qualificationAwarded,
            degreeYear: data.degreeYear,
            degreeEntryYear: data.degreeEntryYear,
            earnedCredits: data.earnedCredits
        });

        var write = _writeEducationEntry(characterId, institutionId, entry);
        if (!write.success) return write;

        return _ok({ institutionId: institutionId, entry: entry });
    }

    /**
     * Compensating restore for an education command that failed after a
     * withdrawal write. A null previousEntry removes the institution record.
     */
    function restoreEducationRecord(characterId, institutionId, previousEntry) {
        if (!_hasId(characterId)) return _fail('Character id is required.');
        if (!_hasId(institutionId)) return _fail('Institution id is required.');

        var character = CS.getLiveCharacterForMutation(characterId);
        if (!character) return _fail('Character not found.');
        if (character.isDeleted === true) {
            return _fail('Character is soft-deleted. Restore first to modify.');
        }

        var education = _isPlainObject(character.education)
            ? Object.assign({}, character.education)
            : {};
        if (previousEntry === null || previousEntry === undefined) {
            delete education[institutionId];
        } else if (_isPlainObject(previousEntry)) {
            education[institutionId] = Object.assign({}, previousEntry);
        } else {
            return _fail('previousEntry must be a plain object or null.');
        }

        var update = CS.applyDomainFieldPatch(characterId, {
            education: education,
            updatedAt: Date.now()
        });
        if (!update || update.success !== true) {
            return _fail(update && update.reason
                ? update.reason
                : 'CharacterState refused the education restore.');
        }
        return _ok();
    }

    function recordEducationWithdrawal(characterId, institutionId, data) {
        if (!_hasId(characterId)) return _fail('Character id is required.');
        if (!_hasId(institutionId)) return _fail('Institution id is required.');
        if (!_isPlainObject(data)) return _fail('Withdrawal data must be a plain object.');

        var character = CS.getLiveCharacterForMutation(characterId);
        if (!character) return _fail('Character not found.');
        if (character.isDeleted === true) {
            return _fail('Character is soft-deleted. Restore first to modify.');
        }

        var current = _isPlainObject(character.education)
            ? character.education[institutionId]
            : null;
        if (!_isPlainObject(current)) {
            return _fail('Character is not enrolled at this institution.');
        }
        if (current.graduated === true) {
            return _fail('Character has already graduated from this institution.');
        }

        var withdrawalYear = _isMissing(data.year) ? window.getCurrentYear() : Number(data.year);
        if (!_isValidYearOrMissing(withdrawalYear)) {
            return _fail('Withdrawal year must be a valid world year.');
        }
        var statusHistory = Array.isArray(current.statusHistory)
            ? current.statusHistory.map(function (event) { return Object.assign({}, event); }) : [];
        statusHistory.push({
            year: withdrawalYear,
            status: 'withdrawn',
            reason: _isMissing(data.reason) ? 'Withdrew' : String(data.reason)
        });
        statusHistory.sort(function (a, b) { return Number(a.year) - Number(b.year); });
        var entry = _normaliseEducationEntry(current, {
            statusHistory: statusHistory,
            withdrawn: true,
            withdrawnReason: _isMissing(data.reason) ? 'Withdrew' : data.reason,
            withdrawnYear: withdrawalYear
        });

        var write = _writeEducationEntry(characterId, institutionId, entry);
        if (!write.success) return write;

        return _ok({ institutionId: institutionId, entry: entry });
    }

    // =========================================================================
    // 17. EDUCATION HISTORY (character.educationHistory)
    // =========================================================================

    function getEducationHistory(characterId) {
        if (!_hasId(characterId)) return [];
        var character = CS.getLiveCharacterForMutation(characterId);
        if (!character || !Array.isArray(character.educationHistory)) return [];
        return character.educationHistory.slice();
    }

    /**
     * Completes graduation in one CharacterState write so the education
     * record and its history entry cannot diverge on a partial command failure.
     */
    function completeEducationGraduation(characterId, institutionId, data, historyEntry) {
        if (!_hasId(characterId)) return _fail('Character id is required.');
        if (!_hasId(institutionId)) return _fail('Institution id is required.');
        if (!_isPlainObject(data) || !_isPlainObject(historyEntry)) {
            return _fail('Graduation data and history entry must be plain objects.');
        }

        var character = CS.getLiveCharacterForMutation(characterId);
        if (!character) return _fail('Character not found.');
        if (character.isDeleted === true) {
            return _fail('Character is soft-deleted. Restore first to modify.');
        }

        var current = _isPlainObject(character.education)
            ? character.education[institutionId]
            : null;
        if (!_isPlainObject(current)) {
            return _fail('Character is not enrolled at this institution.');
        }
        if (current.graduated === true) {
            return _fail('Character has already graduated from this institution.');
        }

        var graduationYear = _isMissing(data.graduationYear)
            ? window.getCurrentYear() : Number(data.graduationYear);
        if (!_isValidYearOrMissing(graduationYear)) {
            return _fail('Graduation year must be a valid world year.');
        }
        var statusHistory = Array.isArray(current.statusHistory)
            ? current.statusHistory.map(function (event) { return Object.assign({}, event); }) : [];
        statusHistory.push({
            year: graduationYear,
            status: 'graduated',
            reason: 'graduation'
        });
        statusHistory.sort(function (a, b) { return Number(a.year) - Number(b.year); });
        var entry = _normaliseEducationEntry(current, {
            statusHistory: statusHistory,
            graduated: true,
            graduationYear: graduationYear,
            grantedRole: _isMissing(data.grantedRole) ? null : data.grantedRole,
            degreeId: data.degreeId,
            degreeName: data.degreeName,
            degreeYear: data.degreeYear,
            degreeEntryYear: data.degreeEntryYear,
            earnedCredits: data.earnedCredits,
            requiredCredits: data.requiredCredits,
            qualificationLevel: data.qualificationLevel,
            qualificationTitle: data.qualificationTitle,
            qualificationAwarded: data.qualificationAwarded,
            qualificationAwards: data.qualificationAwards
        });
        var education = Object.assign({}, character.education);
        education[institutionId] = entry;
        var history = Array.isArray(character.educationHistory)
            ? character.educationHistory.slice()
            : [];
        history.push(Object.assign({}, historyEntry));

        var update = CS.applyDomainFieldPatch(characterId, {
            education: education,
            educationHistory: history,
            updatedAt: Date.now()
        });
        if (!update || update.success !== true) {
            return _fail(update && update.reason
                ? update.reason
                : 'CharacterState refused the combined graduation write.');
        }
        return _ok({ institutionId: institutionId, entry: entry, historyCount: history.length });
    }

    function appendEducationHistory(characterId, entry) {
        if (!_hasId(characterId)) return _fail('Character id is required.');
        if (!_isPlainObject(entry)) {
            return _fail('History entry must be a plain object.');
        }

        var character = CS.getLiveCharacterForMutation(characterId);
        if (!character) return _fail('Character not found.');
        if (character.isDeleted === true) {
            return _fail('Character is soft-deleted. Restore first to modify.');
        }

        var history = Array.isArray(character.educationHistory)
            ? character.educationHistory.slice()
            : [];

        var stored = Object.assign({}, entry);
        history.push(stored);

        var update = CS.applyDomainFieldPatch(characterId, {
            educationHistory: history,
            updatedAt: Date.now()
        });
        if (!update || update.success !== true) {
            return _fail(update && update.reason
                ? update.reason
                : 'CharacterState refused the education history write.');
        }

        return _ok({ entry: stored, count: history.length });
    }

    // =========================================================================
    // 18. SUBJECT PROGRESS (character.subjectProgress)
    // =========================================================================

    function _normaliseSubjectProgressEntry(current) {
        if (!_isPlainObject(current)) return null;
        return {
            level: _isValidProficiencyLevel(current.level) ? current.level : 0,
            lastStudied: _isMissing(current.lastStudied) ? null : current.lastStudied,
            source: _isMissing(current.source) ? null : String(current.source),
            type: current.type === 'role' ? 'role' : 'subject',
            roleId: current.type === 'role' && _hasId(current.roleId)
                ? current.roleId
                : null
        };
    }

    function getSubjectProgress(characterId, key) {
        if (!_hasId(characterId)) return null;
        if (!_hasId(key)) return null;

        var character = CS.getLiveCharacterForMutation(characterId);
        if (!character) return null;
        if (!_isPlainObject(character.subjectProgress)) return null;

        var entry = character.subjectProgress[key];
        if (!_isPlainObject(entry)) return null;
        return _normaliseSubjectProgressEntry(entry);
    }

    function getAllSubjectProgress(characterId) {
        if (!_hasId(characterId)) return [];
        var character = CS.getLiveCharacterForMutation(characterId);
        if (!character || !_isPlainObject(character.subjectProgress)) return [];

        var out = [];
        for (var key in character.subjectProgress) {
            if (!Object.prototype.hasOwnProperty.call(character.subjectProgress, key)) continue;
            var entry = character.subjectProgress[key];
            if (!_isPlainObject(entry)) continue;
            var cloned = _normaliseSubjectProgressEntry(entry);
            cloned.key = key;
            out.push(cloned);
        }
        return out;
    }

    function ensureSubjectProgress(characterId, key, initial) {
        if (!_hasId(characterId)) return _fail('Character id is required.');
        if (!_hasId(key)) return _fail('Subject key is required.');
        if (!_isPlainObject(initial)) {
            return _fail('Initial progress must be a plain object.');
        }

        var character = CS.getLiveCharacterForMutation(characterId);
        if (!character) return _fail('Character not found.');
        if (character.isDeleted === true) {
            return _fail('Character is soft-deleted. Restore first to modify.');
        }

        var progress = _isPlainObject(character.subjectProgress)
            ? character.subjectProgress
            : {};

        var existing = progress[key];
        if (_isPlainObject(existing)) {
            return _ok({
                created: false,
                progress: _normaliseSubjectProgressEntry(existing)
            });
        }

        var level = _isValidProficiencyLevel(initial.level) ? initial.level : 0;
        var entry = {
            level: level,
            lastStudied: _isMissing(initial.lastStudied)
                ? null
                : initial.lastStudied,
            source: _isMissing(initial.source) ? null : String(initial.source),
            type: initial.type === 'role' ? 'role' : 'subject',
            roleId: initial.type === 'role' && _hasId(initial.roleId)
                ? initial.roleId
                : null
        };

        var next = Object.assign({}, progress);
        next[key] = entry;

        var update = CS.applyDomainFieldPatch(characterId, {
            subjectProgress: next,
            updatedAt: Date.now()
        });
        if (!update || update.success !== true) {
            return _fail(update && update.reason
                ? update.reason
                : 'CharacterState refused the subject progress write.');
        }

        return _ok({ created: true, progress: entry });
    }

    function updateSubjectProgress(characterId, key, patch) {
        if (!_hasId(characterId)) return _fail('Character id is required.');
        if (!_hasId(key)) return _fail('Subject key is required.');
        if (!_isPlainObject(patch)) {
            return _fail('Progress patch must be a plain object.');
        }

        var character = CS.getLiveCharacterForMutation(characterId);
        if (!character) return _fail('Character not found.');
        if (character.isDeleted === true) {
            return _fail('Character is soft-deleted. Restore first to modify.');
        }

        var progress = _isPlainObject(character.subjectProgress)
            ? character.subjectProgress
            : {};
        var existing = progress[key];
        if (!_isPlainObject(existing)) {
            return _fail('Subject progress entry does not exist for key: ' + key);
        }

        var nextEntry = {
            level: _isValidProficiencyLevel(patch.level)
                ? patch.level
                : (_isValidProficiencyLevel(existing.level) ? existing.level : 0),
            lastStudied: patch.lastStudied !== undefined
                ? patch.lastStudied
                : (_isMissing(existing.lastStudied) ? null : existing.lastStudied),
            source: patch.source !== undefined
                ? (patch.source === null ? null : String(patch.source))
                : (_isMissing(existing.source) ? null : String(existing.source)),
            type: existing.type === 'role' ? 'role' : 'subject',
            roleId: existing.roleId || null
        };

        var next = Object.assign({}, progress);
        next[key] = nextEntry;

        var update = CS.applyDomainFieldPatch(characterId, {
            subjectProgress: next,
            updatedAt: Date.now()
        });
        if (!update || update.success !== true) {
            return _fail(update && update.reason
                ? update.reason
                : 'CharacterState refused the subject progress write.');
        }

        return _ok({ progress: nextEntry });
    }

    /**
     * Applies multiple subject-progress patches with one CharacterState write.
     * Graduation uses this to cap an entire curriculum without leaving a
     * partially updated set of subjects if one item is invalid.
     */
    function updateSubjectProgressBatch(characterId, updates) {
        if (!_hasId(characterId)) return _fail('Character id is required.');
        if (!Array.isArray(updates)) return _fail('Progress updates must be an array.');

        var character = CS.getLiveCharacterForMutation(characterId);
        if (!character) return _fail('Character not found.');
        if (character.isDeleted === true) {
            return _fail('Character is soft-deleted. Restore first to modify.');
        }

        var progress = _isPlainObject(character.subjectProgress)
            ? character.subjectProgress : {};
        var next = Object.assign({}, progress);
        var seen = Object.create(null);
        var changed = 0;

        for (var i = 0; i < updates.length; i++) {
            var update = updates[i];
            if (!_isPlainObject(update) || !_hasId(update.key) ||
                !_isPlainObject(update.patch)) {
                return _fail('Each progress update requires a key and patch object.');
            }
            if (seen[update.key]) {
                return _fail('Duplicate subject progress key: ' + update.key);
            }
            seen[update.key] = true;

            var existing = progress[update.key];
            if (!_isPlainObject(existing)) {
                return _fail('Subject progress entry does not exist for key: ' + update.key);
            }
            var patch = update.patch;
            next[update.key] = {
                level: _isValidProficiencyLevel(patch.level)
                    ? patch.level
                    : (_isValidProficiencyLevel(existing.level) ? existing.level : 0),
                lastStudied: patch.lastStudied !== undefined
                    ? patch.lastStudied
                    : (_isMissing(existing.lastStudied) ? null : existing.lastStudied),
                source: patch.source !== undefined
                    ? (patch.source === null ? null : String(patch.source))
                    : (_isMissing(existing.source) ? null : String(existing.source)),
                type: existing.type === 'role' ? 'role' : 'subject',
                roleId: existing.roleId || null
            };
            changed++;
        }

        if (changed === 0) return _ok({ updated: 0 });
        var result = CS.applyDomainFieldPatch(characterId, {
            subjectProgress: next,
            updatedAt: Date.now()
        });
        if (!result || result.success !== true) {
            return _fail(result && result.reason
                ? result.reason
                : 'CharacterState refused the subject progress batch.');
        }
        return _ok({ updated: changed, subjectProgress: next });
    }

    // =========================================================================
    // 19. LITERACY (character.isLiterate)
    // =========================================================================

    function isLiterate(characterId) {
        if (!_hasId(characterId)) return false;
        var character = CS.getLiveCharacterForMutation(characterId);
        if (!character) return false;
        return character.isLiterate === true;
    }

    function _normaliseLiteracyHistory(history) {
        if (!Array.isArray(history)) return [];
        return history.filter(function (entry) {
            return entry && typeof entry.year === 'number' && isFinite(entry.year) &&
                Math.floor(entry.year) === entry.year && typeof entry.value === 'boolean';
        }).map(function (entry, index) {
            return {
                year: entry.year,
                value: entry.value,
                sequence: typeof entry.sequence === 'number' && isFinite(entry.sequence)
                    ? entry.sequence : index,
                source: typeof entry.source === 'string' ? entry.source : 'recorded'
            };
        }).sort(function (a, b) { return a.year - b.year || a.sequence - b.sequence; });
    }

    function getLiteracyAtYear(characterId, year) {
        if (!_hasId(characterId) || typeof year !== 'number' ||
            !_isValidYearOrMissing(year)) return null;
        var character = CS.getLiveCharacterForMutation(characterId);
        if (!character || character.isDeleted === true) return null;
        var history = _normaliseLiteracyHistory(character.literacyHistory);
        var selected = null;
        for (var i = 0; i < history.length; i++) {
            if (history[i].year > year) break;
            selected = history[i];
        }
        if (selected) {
            return {
                characterId: characterId,
                year: year,
                isLiterate: selected.value,
                historicalUnknown: false
            };
        }
        var currentYear = _professionCurrentYear();
        if (currentYear === year && history.length === 0) {
            return {
                characterId: characterId,
                year: year,
                isLiterate: character.isLiterate === true,
                historicalUnknown: false
            };
        }
        return {
            characterId: characterId,
            year: year,
            isLiterate: null,
            historicalUnknown: true
        };
    }

    function setLiterate(characterId, value, options) {
        options = options || {};
        if (!_hasId(characterId)) return _fail('Character id is required.');
        if (typeof value !== 'boolean') {
            return _fail('value must be a boolean.');
        }

        var character = CS.getLiveCharacterForMutation(characterId);
        if (!character) return _fail('Character not found.');
        if (character.isDeleted === true) {
            return _fail('Character is soft-deleted. Restore first to modify.');
        }

        var effectiveYear = options.effectiveYear !== undefined
            ? options.effectiveYear : _professionCurrentYear();
        if (typeof effectiveYear !== 'number' || !isFinite(effectiveYear) ||
            Math.floor(effectiveYear) !== effectiveYear || effectiveYear < 1) {
            return _fail('A valid effectiveYear is required to record literacy history.');
        }

        var projection = getLiteracyAtYear(characterId, effectiveYear);
        if (projection && projection.historicalUnknown !== true &&
            projection.isLiterate === value) {
            return _ok({ isLiterate: value, effectiveYear: effectiveYear, unchanged: true });
        }

        var history = _normaliseLiteracyHistory(character.literacyHistory);
        if (history.length === 0) {
            history.push({
                year: effectiveYear,
                value: character.isLiterate === true,
                sequence: 0,
                source: 'legacy-baseline'
            });
        }
        var sequence = history.reduce(function (max, entry) {
            return Math.max(max, entry.sequence);
        }, 0) + 1;
        history.push({
            year: effectiveYear,
            value: value,
            sequence: sequence,
            source: 'literacy-updated'
        });
        history.sort(function (a, b) { return a.year - b.year || a.sequence - b.sequence; });

        var update = CS.applyDomainFieldPatch(characterId, {
            isLiterate: value,
            literacyHistory: history,
            updatedAt: Date.now()
        });
        if (!update || update.success !== true) {
            return _fail(update && update.reason
                ? update.reason
                : 'CharacterState refused the literacy write.');
        }

        return _ok({ isLiterate: value, effectiveYear: effectiveYear, unchanged: false });
    }

    // =========================================================================
    // 20. RANK API - NORMALISATION
    // =========================================================================

    function _normaliseNumberInfo(raw) {
        if (_isMissing(raw)) return null;
        if (!_isPlainObject(raw)) return null;

        var rawNumber = raw.rawNumber;
        if (typeof rawNumber !== 'number' || !Number.isFinite(rawNumber)) return null;

        var display = typeof raw.display === 'string' && raw.display.length > 0
            ? raw.display
            : String(rawNumber);

        var type = raw.type;
        if (type !== 'ordinal' && type !== 'roman' && type !== 'custom') {
            type = 'custom';
        }

        var groupId = _hasId(raw.groupId) ? raw.groupId : null;
        var holdersInGroup = (typeof raw.holdersInGroup === 'number'
            && Number.isFinite(raw.holdersInGroup))
            ? raw.holdersInGroup
            : null;

        return {
            rawNumber: rawNumber,
            display: display,
            type: type,
            groupId: groupId,
            holdersInGroup: holdersInGroup
        };
    }

    function _normaliseRankAssignment(input) {
        var order = input.order;
        if (typeof order !== 'number' || !Number.isFinite(order)) {
            order = 10;
        }

        return {
            rankId: input.rankId,
            customTitle: _hasId(input.customTitle) ? input.customTitle : null,
            address: _hasId(input.address) ? input.address : null,
            number: _normaliseNumberInfo(input.number),
            order: order,
            isActive: input.isActive === true,
            isDeprecated: input.isDeprecated === true,
            assignedYear: _isMissing(input.assignedYear) ? null : input.assignedYear,
            deprecatedYear: _isMissing(input.deprecatedYear) ? null : input.deprecatedYear,
            deprecatedReason: typeof input.deprecatedReason === 'string' ? input.deprecatedReason : null,
            deprecatedSourceEventId: typeof input.deprecatedSourceEventId === 'string' ? input.deprecatedSourceEventId : null,
            notes: typeof input.notes === 'string' ? input.notes : '',
            inheritedFrom: _hasId(input.inheritedFrom) ? input.inheritedFrom : null
        };
    }

    function _findRankAssignmentIndex(assignments, rankId) {
        if (!Array.isArray(assignments)) return -1;
        for (var i = 0; i < assignments.length; i++) {
            var a = assignments[i];
            if (a && a.rankId === rankId) return i;
        }
        return -1;
    }

    function _findActiveRankAssignmentIndex(assignments) {
        if (!Array.isArray(assignments)) return -1;
        for (var i = 0; i < assignments.length; i++) {
            var a = assignments[i];
            if (a && a.rankId && a.isDeprecated !== true && a.isActive === true) return i;
        }
        return -1;
    }

    function _reconcileRankActives(assignments, preferredActiveRankId) {
        var next = [];
        for (var i = 0; i < assignments.length; i++) {
            var copy = _normaliseRankAssignment(assignments[i]);
            copy.isActive = false;
            next.push(copy);
        }

        var activeIdx = -1;

        if (_hasId(preferredActiveRankId)) {
            for (var j = 0; j < next.length; j++) {
                if (next[j].rankId === preferredActiveRankId
                    && next[j].isDeprecated !== true) {
                    activeIdx = j;
                    break;
                }
            }
        }

        if (activeIdx === -1) {
            var sortedIndexes = [];
            for (var k = 0; k < next.length; k++) {
                if (next[k].isDeprecated !== true) sortedIndexes.push(k);
            }
            sortedIndexes.sort(function (a, b) {
                return (next[a].order || 0) - (next[b].order || 0);
            });
            if (sortedIndexes.length > 0) activeIdx = sortedIndexes[0];
        }

        if (activeIdx !== -1) {
            next[activeIdx].isActive = true;
        }

        var activeRankId = activeIdx !== -1 ? next[activeIdx].rankId : null;
        var activeRankNumber = null;
        if (activeIdx !== -1 && next[activeIdx].number) {
            var raw = next[activeIdx].number.rawNumber;
            if (typeof raw === 'number' && Number.isFinite(raw)) {
                activeRankNumber = raw;
            }
        }

        return {
            assignments: next,
            activeRankId: activeRankId,
            activeRankNumber: activeRankNumber
        };
    }

    function _writeRankAssignments(characterId, assignments, preferredActiveRankId) {
        var reconciled = _reconcileRankActives(assignments, preferredActiveRankId);

        var patch = {
            rankAssignments: reconciled.assignments,
            activeRankId: reconciled.activeRankId,
            activeRankNumber: reconciled.activeRankNumber,
            updatedAt: Date.now()
        };

        var result = CS.applyDomainFieldPatch(characterId, patch);
        if (!result || result.success !== true) {
            return _fail(result && result.reason
                ? result.reason
                : 'CharacterState refused the rank assignment write.');
        }

        return _ok({
            assignments: reconciled.assignments,
            activeRankId: reconciled.activeRankId,
            activeRankNumber: reconciled.activeRankNumber
        });
    }

    // =========================================================================
    // 21. RANK API - CONTAINER INITIALISATION
    // =========================================================================

    function initializeRankContainers(characterId) {
        if (!_hasId(characterId)) return _fail('Character id is required.');

        var character = CS.getLiveCharacterForMutation(characterId);
        if (!character) return _fail('Character not found.');

        var needsAssignments = !Array.isArray(character.rankAssignments);
        var needsActiveRankId = character.activeRankId === undefined;
        var needsActiveRankNumber = character.activeRankNumber === undefined;

        if (!needsAssignments && !needsActiveRankId && !needsActiveRankNumber) {
            return _ok({ initialized: false });
        }

        var patch = { updatedAt: Date.now() };
        if (needsAssignments) patch.rankAssignments = [];
        if (needsActiveRankId) patch.activeRankId = null;
        if (needsActiveRankNumber) patch.activeRankNumber = null;

        var write = CS.applyDomainFieldPatch(characterId, patch);
        if (!write || write.success !== true) {
            return _fail(write && write.reason
                ? write.reason
                : 'CharacterState refused the rank container write.');
        }

        return _ok({ initialized: true });
    }

    // =========================================================================
    // 22. RANK API - READS
    // =========================================================================

    function getRankAssignments(characterId) {
        if (!_hasId(characterId)) return [];
        var character = CS.getLiveCharacterForMutation(characterId);
        if (!character || !Array.isArray(character.rankAssignments)) return [];

        var out = [];
        for (var i = 0; i < character.rankAssignments.length; i++) {
            var a = character.rankAssignments[i];
            if (!a) continue;
            out.push(_normaliseRankAssignment(a));
        }
        return out;
    }

    function getRankAssignment(characterId, rankId) {
        if (!_hasId(characterId)) return null;
        if (!_hasId(rankId)) return null;

        var character = CS.getLiveCharacterForMutation(characterId);
        if (!character || !Array.isArray(character.rankAssignments)) return null;

        var idx = _findRankAssignmentIndex(character.rankAssignments, rankId);
        if (idx === -1) return null;
        return _normaliseRankAssignment(character.rankAssignments[idx]);
    }

    function getActiveRank(characterId) {
        if (!_hasId(characterId)) return null;
        var character = CS.getLiveCharacterForMutation(characterId);
        if (!character || !Array.isArray(character.rankAssignments)) return null;

        var idx = _findActiveRankAssignmentIndex(character.rankAssignments);
        if (idx === -1) return null;
        return _normaliseRankAssignment(character.rankAssignments[idx]);
    }

    function hasRankAssignment(characterId, rankId, includeDeprecated) {
        if (!_hasId(characterId)) return false;
        if (!_hasId(rankId)) return false;

        var character = CS.getLiveCharacterForMutation(characterId);
        if (!character || !Array.isArray(character.rankAssignments)) return false;

        for (var i = 0; i < character.rankAssignments.length; i++) {
            var a = character.rankAssignments[i];
            if (!a || a.rankId !== rankId) continue;
            if (includeDeprecated === true) return true;
            if (a.isDeprecated !== true) return true;
        }
        return false;
    }

    // =========================================================================
    // 23. RANK API - WRITES
    // =========================================================================

    function addRankAssignment(characterId, assignmentData) {
        if (!_hasId(characterId)) return _fail('Character id is required.');
        if (!_isPlainObject(assignmentData)) {
            return _fail('Assignment data must be a plain object.');
        }
        if (!_hasId(assignmentData.rankId)) {
            return _fail('rankId is required.');
        }

        var character = CS.getLiveCharacterForMutation(characterId);
        if (!character) return _fail('Character not found.');
        if (character.isDeleted === true) {
            return _fail('Character is soft-deleted. Restore first to modify.');
        }

        var existing = Array.isArray(character.rankAssignments)
            ? character.rankAssignments.slice()
            : [];

        for (var i = 0; i < existing.length; i++) {
            var a = existing[i];
            if (a && a.rankId === assignmentData.rankId && a.isDeprecated !== true) {
                return _fail('Character already has this rank.');
            }
        }

        var normalised = _normaliseRankAssignment(assignmentData);

        var reactivated = false;
        for (var j = 0; j < existing.length; j++) {
            if (existing[j] && existing[j].rankId === assignmentData.rankId
                && existing[j].isDeprecated === true) {
                existing[j] = Object.assign({}, existing[j], normalised, {
                    isDeprecated: false,
                    isActive: false
                });
                reactivated = true;
                break;
            }
        }

        if (!reactivated) {
            existing.push(normalised);
        }

        var preferredActive = null;
        if (!_hasId(character.activeRankId)) {
            preferredActive = assignmentData.rankId;
        }

        var write = _writeRankAssignments(characterId, existing, preferredActive);
        if (!write.success) return write;

        var stored = null;
        for (var k = 0; k < write.assignments.length; k++) {
            if (write.assignments[k].rankId === assignmentData.rankId) {
                stored = write.assignments[k];
                break;
            }
        }

        return _ok({
            assignment: stored,
            activeRankId: write.activeRankId,
            activeRankNumber: write.activeRankNumber,
            reactivated: reactivated
        });
    }

    function updateRankAssignment(characterId, rankId, patch) {
        if (!_hasId(characterId)) return _fail('Character id is required.');
        if (!_hasId(rankId)) return _fail('rankId is required.');
        if (!_isPlainObject(patch)) return _fail('Patch must be a plain object.');

        var character = CS.getLiveCharacterForMutation(characterId);
        if (!character) return _fail('Character not found.');
        if (character.isDeleted === true) {
            return _fail('Character is soft-deleted. Restore first to modify.');
        }

        var existing = Array.isArray(character.rankAssignments)
            ? character.rankAssignments.slice()
            : [];
        var idx = _findRankAssignmentIndex(existing, rankId);
        if (idx === -1) return _fail('Character does not have this rank.');

        var current = _normaliseRankAssignment(existing[idx]);
        var candidate = Object.assign({}, current);

        if (Object.prototype.hasOwnProperty.call(patch, 'customTitle')) {
            candidate.customTitle = _hasId(patch.customTitle) ? patch.customTitle : null;
        }
        if (Object.prototype.hasOwnProperty.call(patch, 'address')) {
            candidate.address = _hasId(patch.address) ? patch.address : null;
        }
        if (Object.prototype.hasOwnProperty.call(patch, 'number')) {
            candidate.number = _normaliseNumberInfo(patch.number);
        }
        if (Object.prototype.hasOwnProperty.call(patch, 'order')) {
            if (typeof patch.order === 'number' && Number.isFinite(patch.order)) {
                candidate.order = patch.order;
            }
        }
        if (Object.prototype.hasOwnProperty.call(patch, 'assignedYear')) {
            candidate.assignedYear = _isMissing(patch.assignedYear)
                ? null
                : patch.assignedYear;
        }
        if (Object.prototype.hasOwnProperty.call(patch, 'notes')) {
            candidate.notes = typeof patch.notes === 'string' ? patch.notes : '';
        }
        if (Object.prototype.hasOwnProperty.call(patch, 'inheritedFrom')) {
            candidate.inheritedFrom = _hasId(patch.inheritedFrom)
                ? patch.inheritedFrom
                : null;
        }
        if (Object.prototype.hasOwnProperty.call(patch, 'isDeprecated')) {
            candidate.isDeprecated = patch.isDeprecated === true;
        }
        if (Object.prototype.hasOwnProperty.call(patch, 'isActive')) {
            candidate.isActive = patch.isActive === true;
        }

        existing[idx] = candidate;

        var preferredActive = null;
        if (candidate.isActive === true && candidate.isDeprecated !== true) {
            preferredActive = rankId;
        } else if (character.activeRankId === rankId
            && candidate.isDeprecated === true) {
            preferredActive = null;
        } else {
            preferredActive = character.activeRankId || null;
        }

        var write = _writeRankAssignments(characterId, existing, preferredActive);
        if (!write.success) return write;

        var stored = null;
        for (var m = 0; m < write.assignments.length; m++) {
            if (write.assignments[m].rankId === rankId) {
                stored = write.assignments[m];
                break;
            }
        }

        return _ok({
            assignment: stored,
            activeRankId: write.activeRankId,
            activeRankNumber: write.activeRankNumber
        });
    }

    function deprecateRankAssignment(characterId, rankId, options) {
        options = options || {};
        if (!_hasId(characterId)) return _fail('Character id is required.');
        if (!_hasId(rankId)) return _fail('rankId is required.');

        var effectiveYear = options.effectiveYear !== undefined
            ? options.effectiveYear : _professionCurrentYear();
        if (!_isValidYearOrMissing(effectiveYear) || _isMissing(effectiveYear)) {
            return _fail('A valid effectiveYear is required to deprecate a rank assignment.');
        }

        var character = CS.getLiveCharacterForMutation(characterId);
        if (!character) return _fail('Character not found.');
        if (character.isDeleted === true) {
            return _fail('Character is soft-deleted. Restore first to modify.');
        }

        var existing = Array.isArray(character.rankAssignments)
            ? character.rankAssignments.slice()
            : [];
        var idx = _findRankAssignmentIndex(existing, rankId);
        if (idx === -1) return _fail('Character does not have this rank.');

        var current = _normaliseRankAssignment(existing[idx]);
        if (typeof current.assignedYear === 'number' && current.assignedYear > effectiveYear) {
            return _fail('Rank assignment cannot be deprecated before its assignedYear.');
        }
        if (current.isDeprecated === true) {
            var priorDeprecatedYear = Number(current.deprecatedYear);
            var isDeathCorrection = options.reason === 'death' &&
                current.deprecatedReason === 'death' &&
                current.deprecatedYear !== null && current.deprecatedYear !== undefined &&
                Number.isInteger(priorDeprecatedYear) &&
                effectiveYear < priorDeprecatedYear &&
                (options.sourceEventId == null
                    ? current.deprecatedSourceEventId == null
                    : current.deprecatedSourceEventId === options.sourceEventId);
            if (!isDeathCorrection) {
                return _ok({
                    unchanged: true,
                    deprecatedYear: current.deprecatedYear !== null ? current.deprecatedYear : null
                });
            }

            // Only a deprecation explicitly created by the death cascade may
            // be backdated. A manual/legacy deprecation is not evidence that
            // this death ended the assignment.
            current.deprecatedYear = effectiveYear;
            if (options.sourceEventId != null) current.deprecatedSourceEventId = options.sourceEventId;
            existing[idx] = current;
            var correctionWrite = _writeRankAssignments(
                characterId,
                existing,
                character.activeRankId || null
            );
            if (!correctionWrite.success) return correctionWrite;
            return _ok({
                unchanged: false,
                corrected: true,
                deprecatedYear: effectiveYear,
                activeRankId: correctionWrite.activeRankId,
                activeRankNumber: correctionWrite.activeRankNumber
            });
        }

        current.isDeprecated = true;
        current.isActive = false;
        current.deprecatedYear = effectiveYear;
        current.deprecatedReason = typeof options.reason === 'string' ? options.reason : null;
        current.deprecatedSourceEventId = options.sourceEventId == null ? null : options.sourceEventId;
        existing[idx] = current;

        var preferredActive = character.activeRankId === rankId
            ? null
            : (character.activeRankId || null);

        var write = _writeRankAssignments(characterId, existing, preferredActive);
        if (!write.success) return write;

        return _ok({
            unchanged: false,
            activeRankId: write.activeRankId,
            activeRankNumber: write.activeRankNumber
        });
    }

    function removeRankAssignment(characterId, rankId) {
        if (!_hasId(characterId)) return _fail('Character id is required.');
        if (!_hasId(rankId)) return _fail('rankId is required.');

        var character = CS.getLiveCharacterForMutation(characterId);
        if (!character) return _fail('Character not found.');
        if (character.isDeleted === true) {
            return _fail('Character is soft-deleted. Restore first to modify.');
        }

        var existing = Array.isArray(character.rankAssignments)
            ? character.rankAssignments.slice()
            : [];
        var idx = _findRankAssignmentIndex(existing, rankId);
        if (idx === -1) return _fail('Character does not have this rank.');

        existing.splice(idx, 1);

        var preferredActive = character.activeRankId === rankId
            ? null
            : (character.activeRankId || null);

        var write = _writeRankAssignments(characterId, existing, preferredActive);
        if (!write.success) return write;

        return _ok({
            activeRankId: write.activeRankId,
            activeRankNumber: write.activeRankNumber
        });
    }

    function setActiveRank(characterId, rankId) {
        if (!_hasId(characterId)) return _fail('Character id is required.');
        if (!_hasId(rankId)) return _fail('rankId is required.');

        var character = CS.getLiveCharacterForMutation(characterId);
        if (!character) return _fail('Character not found.');
        if (character.isDeleted === true) {
            return _fail('Character is soft-deleted. Restore first to modify.');
        }

        var existing = Array.isArray(character.rankAssignments)
            ? character.rankAssignments.slice()
            : [];
        var idx = _findRankAssignmentIndex(existing, rankId);
        if (idx === -1) {
            return _fail('Character does not hold this rank.');
        }

        var normalised = _normaliseRankAssignment(existing[idx]);
        if (normalised.isDeprecated === true) {
            return _fail('Cannot activate a deprecated rank assignment.');
        }

        if (character.activeRankId === rankId) {
            return _ok({ unchanged: true, activeRankId: rankId });
        }

        var write = _writeRankAssignments(characterId, existing, rankId);
        if (!write.success) return write;

        return _ok({
            unchanged: false,
            activeRankId: write.activeRankId,
            activeRankNumber: write.activeRankNumber
        });
    }

    function clearActiveRank(characterId) {
        if (!_hasId(characterId)) return _fail('Character id is required.');

        var character = CS.getLiveCharacterForMutation(characterId);
        if (!character) return _fail('Character not found.');

        if (!_hasId(character.activeRankId)) {
            return _ok({ unchanged: true });
        }

        var existing = Array.isArray(character.rankAssignments)
            ? character.rankAssignments.slice()
            : [];

        var write = _writeRankAssignments(characterId, existing, null);
        if (!write.success) return write;

        return _ok({
            unchanged: false,
            activeRankId: write.activeRankId,
            activeRankNumber: write.activeRankNumber
        });
    }

    // =========================================================================
    // 24. EXPORTS
    // =========================================================================

    // DataManager loads YearReconciliation before CharacterCommands. Register
    // the first domain stage there so changing the selected year restores the
    // correct alive/deceased flag without firing mortality side effects.
    if (window.YearReconciliation
        && typeof window.YearReconciliation.registerStage === 'function') {
        window.YearReconciliation.registerStage(
            'character-life-state',
            function (year, context) {
                return reconcileLifeStateAtYear(year, context || {});
            },
            { priority: 10 }
        );
    }

    window.CharacterCommands = {
        persist: persist,
        updateCharacterFields: updateCharacterFields,
        updateCharactersFields: updateCharactersFields,
        // BATCH UPDATE ALIAS. See BATCH UPDATE ALIAS in the module
        // header. Points at the same function as updateCharactersFields.
        updateCharacters: updateCharactersFields,
        updateCharacter: updateCharacter,

        markDeceased: markDeceased,
        updateDeathRecord: updateDeathRecord,
        restoreLiving: restoreLiving,
        reconcileLifeStateAtYear: reconcileLifeStateAtYear,

        setReligion: setReligion,
        updateReligionHistoryEntry: updateReligionHistoryEntry,
        deleteReligionHistoryEntry: deleteReligionHistoryEntry,

        getTraits: getTraits,
        getTraitsAtYear: getTraitsAtYear,
        hasTrait: hasTrait,
        replaceTraits: replaceTraits,
        setTraits: setTraits,
        addTrait: addTrait,
        removeTrait: removeTrait,

        getEmploymentHistory: getEmploymentHistory,
        addEmploymentRecord: addEmploymentRecord,
        updateEmploymentRecord: updateEmploymentRecord,
        endEmploymentRecord: endEmploymentRecord,
        removeEmploymentRecord: removeEmploymentRecord,
        replaceEmploymentHistory: replaceEmploymentHistory,

        getProfession: getProfession,
        getProfessionAtYear: getProfessionAtYear,
        getProfessions: getProfessions,
        addProfession: addProfession,
        updateProfession: updateProfession,
        removeProfession: removeProfession,
        removeProfessionFromAll: removeProfessionFromAll,
        replaceProfessions: replaceProfessions,
        setPrimaryProfession: setPrimaryProfession,
        clearPrimaryProfession: clearPrimaryProfession,
        // Profession specialization writer. See PROFESSION
        // SPECIALIZATIONS in the module header. Required by
        // apprenticeship-commands.js's teachSpecialization path.
        addProfessionSpecialization: addProfessionSpecialization,

        recordCharacterSurnameChange: recordCharacterSurnameChange,
        revertCharacterSurnameChange: revertCharacterSurnameChange,
        updateSurnameChangeEntry: updateSurnameChangeEntry,
        deleteSurnameChangeEntry: deleteSurnameChangeEntry,
        updateBirthSurname: updateBirthSurname,

        assignCharacterReligion: assignCharacterReligion,
        removeCharacterReligion: removeCharacterReligion,

        initializeEducationContainers: initializeEducationContainers,

        getEducationRecord: getEducationRecord,
        getEducationRecords: getEducationRecords,
        removeEducationRecord: removeEducationRecord,
        recordEducationEnrollment: recordEducationEnrollment,
        updateEducationDegreeProgress: updateEducationDegreeProgress,
        updateEducationDates: updateEducationDates,
        updateEducationDegreeDetails: updateEducationDegreeDetails,
        recordEducationGraduation: recordEducationGraduation,
        completeEducationGraduation: completeEducationGraduation,
        recordEducationWithdrawal: recordEducationWithdrawal,
        restoreEducationRecord: restoreEducationRecord,

        getEducationHistory: getEducationHistory,
        appendEducationHistory: appendEducationHistory,

        getSubjectProgress: getSubjectProgress,
        getAllSubjectProgress: getAllSubjectProgress,
        ensureSubjectProgress: ensureSubjectProgress,
        updateSubjectProgress: updateSubjectProgress,
        updateSubjectProgressBatch: updateSubjectProgressBatch,

        isLiterate: isLiterate,
        getLiteracyAtYear: getLiteracyAtYear,
        setLiterate: setLiterate,

        initializeRankContainers: initializeRankContainers,

        getRankAssignments: getRankAssignments,
        getRankAssignment: getRankAssignment,
        getActiveRank: getActiveRank,
        hasRankAssignment: hasRankAssignment,

        addRankAssignment: addRankAssignment,
        updateRankAssignment: updateRankAssignment,
        deprecateRankAssignment: deprecateRankAssignment,
        removeRankAssignment: removeRankAssignment,
        setActiveRank: setActiveRank,
        clearActiveRank: clearActiveRank
    };

    if (typeof module !== 'undefined' && module.exports) {
        module.exports = window.CharacterCommands;
    }
})();
