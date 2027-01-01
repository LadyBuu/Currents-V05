/**
 * =============================================================================
 * STILL WATERS - CHARACTER LIFECYCLE (js/character/character-lifecycle.js)
 * =============================================================================
 *
 * LOCATION: js/character/character-lifecycle.js
 *
 * Time progression, mortality orchestration, age classification, and
 * lifespan estimation for the character domain.
 *
 * SCOPE:
 *   - Advance mortality evaluation by N years
 *   - Evaluate mortality per year per character
 *   - Choose a death cause (from a caller-supplied selector, or the
 *     MortalityRules catalogue)
 *   - Build a canonical death transition
 *   - Delegate the mutation to CharacterCommands.markDeceased
 *   - Dispatch cross-domain consequences:
 *       - family consequences via FamilyCommands.handleCharacterDeath
 *       - relationship consequences via
 *         RelationshipIntegrations.handleCharacterDeath
 *       - rank consequences via RankIssues.handleCharacterDeath
 *       - location leader-term cleanup via LocationCommands.handleCharacterDeath
 *         (registered by location-commands.js via registerDeathHandler)
 *       - any other registered death handler (see DEATH HANDLER HOOK)
 *   - Life stage classification
 *   - Age group classification
 *   - Elderly check
 *   - Group characters by age band
 *   - Death wrappers (natural, accidental, random-cause)
 *   - Lifespan estimation (deterministic)
 *
 * OUT OF SCOPE:
 *   - Mortality policy                 -> mortality-rules.js
 *   - Canonical character mutation     -> character-commands.js
 *   - Death reads                      -> mortality-queries.js
 *   - Aggregate statistics             -> mortality-statistics.js
 *   - Childbirth orchestration         -> children-commands.js
 *   - Succession / inheritance         -> future succession domain
 *   - Relationship termination logic   -> relationship-integrations.js
 *   - Rank deprecation logic           -> rank-issues.js
 *   - Location leader-term cleanup     -> location-commands.js
 *                                         (LocationCommands.handleCharacterDeath,
 *                                          registered via registerDeathHandler)
 *   - Settlement financial effects     -> settlement-annual-processor.js
 *   - CURRENT YEAR OWNERSHIP           -> time.js (getCurrentYear)
 *   - CLOCK ADVANCEMENT                -> the caller (see CLOCK below)
 *
 * CLOCK CONTRACT
 * --------------
 *   This module does NOT advance the simulation clock. It evaluates
 *   mortality against explicit years. Two functions take an explicit
 *   "now" year:
 *
 *     advanceMortality(yearsAdvanced, options) -> Promise<result>
 *       options.startYear   required when deterministic simulation is
 *                           desired; defaults to getCurrentYear() for
 *                           convenience.
 *       result.finalYear    the last simulated year.
 *
 *     killCharacter(characterId, deathData)
 *       deathData.deathYear used as both the death year AND the reference
 *                           year for validation. Falls back to
 *                           getCurrentYear() when omitted.
 *
 *   After advanceMortality returns, if the caller wants the clock to
 *   reflect the passage of time, the caller sets
 *   masterData.data.currentYear = result.finalYear and persists. This
 *   module deliberately does not touch masterData.data.currentYear —
 *   time progression is the caller's concern (a UI "Advance Time"
 *   button, a simulation driver, or a bootstrap).
 *
 * RANDOMNESS
 * ----------
 *   Every random draw routes through window.random from randomness.js.
 *   randomness.js is a HARD load-time dependency: character-lifecycle.js
 *   throws at load if window.random is not a function.
 *
 *   options.random is an override for previews and non-persisted test
 *   harnesses. Persisted forward mortality requires a replayable seed;
 *   custom random, mortality-rate and cause callbacks are rejected because their
 *   behaviour cannot be reconstructed after reload. The rest of the module uses window.random.
 *
 *   Math.random is never called directly.
 *
 * CROSS-DOMAIN DEATH DISPATCH:
 *   After CharacterCommands.markDeceased succeeds, required cleanup
 *   handlers are invoked and their results are inspected:
 *
 *     1. FamilyCommands.handleCharacterDeath (named dispatch)
 *     2. RankIssues.handleCharacterDeath (named dispatch)
 *     3. Registered handlers, including RelationshipIntegrations and
 *        LocationCommands.
 *
 *   RelationshipIntegrations is intentionally NOT in the named list:
 *   it registers through registerDeathHandler. This prevents the prior
 *   double invocation when both the namespace and registration were
 *   available at dispatch time.
 *
 *   Every handler must return an object with success:true. Missing,
 *   malformed, unsuccessful, or throwing results are collected. The
 *   remaining handlers still run so the caller receives a complete
 *   failure report rather than an arbitrary first failure.
 *
 *   IMPORTANT LIMITATION:
 *   This dispatch is not yet atomic across domains. The character's
 *   deceased flag and any successful domain cleanup may already be
 *   committed when another handler fails. In that case _die and
 *   killCharacter return DEATH_CASCADE_PARTIAL_FAILURE with
 *   deathRecorded:true and per-handler details. They do not claim the
 *   death was rolled back. A later transaction phase must add snapshots
 *   and rollback support for every participating domain before this
 *   workflow can be described as atomic.
 *
 *   The dispatch is centralised in _dispatchDeathEffects, shared by
 *   _die (simulation path) and killCharacter (command path).
 *
 *   LEADER-TERM CLEANUP:
 *     Location leader assignments are stored on place records. A dead
 *     active leader must have those assignments ended. LocationCommands
 *     registers through registerDeathHandler and its registration
 *     wrapper returns the actual command result so failures propagate.
 *
 * DEATH HANDLER HOOK:
 *   Any module loaded after character-lifecycle.js may register a
 *   handler. Each registered handler runs once for every death.
 *
 *   Handler contract:
 *     fn(characterId, { deathYear }) -> { success: true, ... }
 *   A handler that returns nothing is a failure, not an implicit
 *   success. Exceptions are captured and reported; they do not prevent
 *   subsequent handlers from running.
 *
 *   Registration returns an unregister function for tests and hot
 *   reload. Normal browser sessions retain handlers for page lifetime.
 *
 * PER-CHARACTER DEATH FAILURES (advanceMortality):
 *   When a death evaluation produces a result, the mutation is
 *   delegated to CharacterCommands.markDeceased. That call can fail
 *   for per-character reasons (invalid year, already-deceased race,
 *   invalid cause id) that are NOT load-order bugs and do NOT indicate
 *   that the simulation should stop.
 *
 *   advanceMortality therefore catches per-character death failures,
 *   records them in result.skipped, and CONTINUES evaluating the
 *   remaining characters and years. This is a change from the previous
 *   behaviour, which threw and aborted the entire multi-year loop on
 *   the first such failure.
 *
 *   The throw contract is preserved for the failure modes that ARE
 *   load-order bugs: missing CharacterLifecycle dependency, missing
 *   randomness.js, and — via the dependency guards — anything else the
 *   module cannot proceed without. Only per-character death validation
 *   failures are absorbed into the result.
 *
 *   killCharacter retains the throw-through contract: it is a single
 *   explicit death command, and a caller asking it to kill one
 *   character wants to know if that character could not be killed.
 *   advanceMortality is a simulation driver, and a single bad character
 *   should not stop the simulation.
 *
 * AGE CLASSIFICATION:
 *   LIFE_STAGES comes from constants/age-constants.js. It maps stage
 *   keys to { min, max, name, group }. AGE_GROUPS is an ordered array
 *   of band keys such as '0-10', '11-20', ..., '91+'. Both are read
 *   from global scope at call time; if either is missing, the
 *   corresponding helper returns null rather than fabricating.
 *
 * LIFESPAN ESTIMATION:
 *   predictLifespan computes a deterministic estimate from the
 *   character's identity hash and rank priority. It does not use
 *   MortalityRules bands, because the bands describe annual risk and
 *   the estimate is a policy-light heuristic. If you want a
 *   mortality-model-driven estimate, iterate simulateRemainingYears.
 *
 * DEPENDENCIES (REQUIRED, verified at load):
 *   - character-state.js:        CharacterState
 *   - character-commands.js:     CharacterCommands (markDeceased)
 *   - mortality-rules.js:        MortalityRules
 *   - time.js:                   getCurrentYear, isValidYear
 *   - randomness.js:             random
 *
 * DEPENDENCIES (OPTIONAL, called only if loaded):
 *   - family-commands.js:              FamilyCommands.handleCharacterDeath
 *   - relationships/relationship-integrations.js:
 *                                       RelationshipIntegrations.handleCharacterDeath
 *   - ranks/rank-issues.js:            RankIssues.handleCharacterDeath
 *   - location/location-commands.js:   LocationCommands.handleCharacterDeath
 *                                      (registered via registerDeathHandler)
 *   - event-log.js:                    logEvent
 *
 * FLAT-GLOBAL ALIASES:
 *   This module's public functions are exposed on the
 *   window.CharacterLifecycle namespace AND as flat globals
 *   (window.killCharacter, window.killCharacterRandomCause,
 *   window.triggerNaturalDeath, window.triggerAccidentalDeath,
 *   window.advanceMortality). The flat globals exist because several
 *   consumers read them directly at load time:
 *
 *     - crime-commands.js:189     window.killCharacter
 *     - crime-bootstrap.js        window.killCharacter
 *
 *   The namespace form remains authoritative; the flat globals are
 *   one-way compatibility aliases. Callers that need the namespace
 *   (registerDeathHandler, age classification, lifespan estimation)
 *   continue to use window.CharacterLifecycle.*.
 *
 *   Note: createRelationship is NOT exported here. It belongs to the
 *   relationship domain (RelationshipCommands.createRelationship);
 *   household-servant.js reads it from that namespace.
 *
 * ICON POLICY: No emojis. No icons.
 *
 * =============================================================================
 * REFACTOR HISTORY:
 *   Current revision:
 *     - Flat-global aliases added (window.killCharacter,
 *       window.killCharacterRandomCause, window.triggerNaturalDeath,
 *       window.triggerAccidentalDeath, window.advanceMortality) so
 *       load-time consumers that read those names directly — notably
 *       crime-commands.js:189 and crime-bootstrap.js — resolve.
 *       Prior revisions exposed only the CharacterLifecycle namespace,
 *       which crime-commands.js does not consult. See FLAT-GLOBAL
 *       ALIASES in the header.
 *     - No other behavioural change. The namespace export is
 *       unchanged; the aliases are additive.
 *   Previous revision:
 *     - Header CROSS-DOMAIN DEATH DISPATCH gains a LEADER-TERM CLEANUP
 *       subsection.
 *     - SCOPE and OUT OF SCOPE updated to name the leader-term cleanup
 *       and its owner.
 *     - Header DEATH HANDLER HOOK updated to name location-commands.js
 *       as one of the modules that registers a handler.
 *     - No behavioural change. Header documentation only.
 *   Earlier revisions:
 *     - advanceMortality now runs the settlement domain's annual
 *       financial effects once per simulated year via
 *       SettlementAnnualProcessor.processAllSettlementsAnnual({ year }).
 *       Settlement failures collected in result.settlementFailures.
 *     - advanceMortality catches per-character death failures into
 *       result.skipped instead of throwing.
 *     - registerDeathHandler(fn) added (Phase 3.13).
 *     - randomness.js (window.random) is a HARD load-time dependency.
 * =============================================================================
 */

(function () {
    'use strict';

    // =========================================================================
    // 0. HARD DEPENDENCY CHECKS
    // =========================================================================

    if (!window.CharacterState) {
        throw new Error(
            'character-lifecycle.js: character-state.js must load first.'
        );
    }
    if (!window.CharacterCommands) {
        throw new Error(
            'character-lifecycle.js: character-commands.js must load first.'
        );
    }
    if (!window.MortalityRules) {
        throw new Error(
            'character-lifecycle.js: mortality-rules.js must load first.'
        );
    }
    if (typeof window.getCurrentYear !== 'function') {
        throw new Error(
            'character-lifecycle.js: time.js (getCurrentYear) must load first.'
        );
    }
    if (typeof window.isValidYear !== 'function') {
        throw new Error(
            'character-lifecycle.js: time.js (isValidYear) must load first.'
        );
    }
    if (typeof window.random !== 'function') {
        throw new Error(
            'character-lifecycle.js: randomness.js must load first ' +
            '(window.random missing). If you need a test-only override, ' +
            'pass options.random to the specific call — but randomness.js ' +
            'must still be loaded.'
        );
    }

    var CS = window.CharacterState;
    var CC = window.CharacterCommands;
    var MR = window.MortalityRules;

    if (typeof CC.markDeceased !== 'function') {
        throw new Error(
            'character-lifecycle.js: CharacterCommands.markDeceased is required.'
        );
    }

    // =========================================================================
    // 0b. DEATH HANDLER REGISTRY (Phase 3.13)
    // =========================================================================
    //
    // See DEATH HANDLER HOOK in the module header. Handlers registered
    // here run after the named cross-domain dispatch, on every
    // successful death.

    var _deathHandlers = [];

    /**
     * Registers a function to be called on every successful death.
     *
     * @param {Function} fn - called as fn(characterId, { deathYear })
     * @returns {Function} unregister function
     * @throws {Error} if fn is not a function
     */
    function registerDeathHandler(fn) {
        if (typeof fn !== 'function') {
            throw new Error(
                'character-lifecycle.js: registerDeathHandler requires a function.'
            );
        }
        _deathHandlers.push(fn);
        return function unregister() {
            var idx = _deathHandlers.indexOf(fn);
            if (idx !== -1) _deathHandlers.splice(idx, 1);
        };
    }

    /**
     * Invokes every registered death handler with (characterId,
     * { deathYear }). Handler exceptions are caught and logged. A
     * throwing handler does not prevent subsequent handlers from
     * running.
     *
     * @private
     */
    function _invokeDeathHandlers(characterId, year, sourceEventId) {
        var outcomes = [];
        var snapshot = _deathHandlers.slice();
        for (var i = 0; i < snapshot.length; i++) {
            try {
                var result = snapshot[i](characterId, { deathYear: year, sourceEventId: sourceEventId });
                if (!result || result.success !== true) {
                    outcomes.push({
                        handlerIndex: i,
                        success: false,
                        reason: result && result.reason
                            ? result.reason
                            : 'Death handler returned no explicit success result.',
                        code: result && result.code ? result.code : 'INVALID_HANDLER_RESULT'
                    });
                } else {
                    outcomes.push({ handlerIndex: i, success: true, result: result });
                }
            } catch (e) {
                outcomes.push({
                    handlerIndex: i,
                    success: false,
                    code: 'HANDLER_THROWN',
                    reason: e && e.message ? e.message : String(e)
                });
            }
        }
        return outcomes;
    }

    // =========================================================================
    // 1. HELPERS
    // =========================================================================

    function _isPlainObject(v) {
        if (v === null || typeof v !== 'object') return false;
        var proto = Object.getPrototypeOf(v);
        return proto === Object.prototype || proto === null;
    }

    function _hasId(v) {
        return typeof v === 'string' && v.length > 0;
    }

    function _isValidAge(v) {
        return typeof v === 'number' && Number.isFinite(v) && v >= 0;
    }

    function _isValidYear(v) {
        return window.isValidYear(v) === true;
    }

    /**
     * Returns the random function to use for a specific call.
     *
     * Precedence:
     *   1. options.random (caller-supplied override)
     *   2. window.random (from randomness.js)
     *
     * The second branch's throw is unreachable at runtime because the
     * module load guard guarantees window.random exists. It is kept as
     * defense in depth against a runtime that deletes window.random
     * after load (which would be a bug, not a load condition).
     *
     * Do not use Math.random as a fallback here: it would silently
     * break seeded simulations.
     */
    function _getRandomFn(options) {
        if (options && typeof options.random === 'function') {
            return options.random;
        }
        if (typeof window.random === 'function') {
            return window.random;
        }
        throw new Error(
            'character-lifecycle.js: no random source available. ' +
            'This should be unreachable — randomness.js is a required ' +
            'load-time dependency. Check that nothing deleted window.random.'
        );
    }

    // A seeded roll is derived independently for each character/year pair.
    // Replaying a partially completed annual run with the same seed therefore
    // produces the same mortality and cause rolls regardless of iteration
    // order or which characters were already marked deceased.
    function _createSeededMortalityRandom(seed, characterId, year) {
        var input = String(seed) + '|' + String(characterId) + '|' + String(year);
        var state = 2166136261;
        for (var i = 0; i < input.length; i++) {
            state = Math.imul(state ^ input.charCodeAt(i), 16777619) >>> 0;
        }
        if (state === 0) state = 2654435769;
        return function() {
            state = (state + 1831565813) >>> 0;
            var value = state;
            value = Math.imul(value ^ (value >>> 15), value | 1);
            value ^= value + Math.imul(value ^ (value >>> 7), value | 61);
            return ((value ^ (value >>> 14)) >>> 0) / 4294967296;
        };
    }

    function _logEvent(category, type, message, subjects) {
        if (typeof window.logEvent === 'function') {
            window.logEvent(category, type, message, subjects);
        }
    }

    /**
     * Resolves an age from a character projection, a character id, or a
     * numeric age. Returns null for anything else.
     */
    function _resolveAge(input, year) {
        if (input === null || input === undefined) return null;

        if (typeof input === 'number') {
            return _isValidAge(input) ? input : null;
        }

        if (typeof input === 'string') {
            var projection = CS.getCharacter(input);
            if (!projection) return null;
            return year !== undefined ? getAgeAtYear(projection, year) : _ageOfProjection(projection);
        }

        if (typeof input === 'object') {
            return year !== undefined ? getAgeAtYear(input, year) : _ageOfProjection(input);
        }

        return null;
    }

    function _ageOfProjection(character) {
        if (!character) return null;
        if (typeof character.birthYear !== 'number') return null;
        if (character.isDeceased === true && typeof character.deathYear === 'number') {
            return character.deathYear - character.birthYear;
        }
        var currentYear = window.getCurrentYear();
        var age = currentYear - character.birthYear;
        return age >= 0 ? age : null;
    }

    /**
     * Historical age read. Unlike _ageOfProjection, this resolves mortality
     * against the requested year and never mutates the canonical character.
     */
    function getAgeAtYear(characterOrId, year) {
        if (!window.isValidYear || !window.isValidYear(year)) return null;
        var character = typeof characterOrId === 'string'
            ? CS.getCharacter(characterOrId)
            : characterOrId;
        if (!character || typeof window.getCharacterLifeStateAtYear !== 'function') return null;

        var lifeState = window.getCharacterLifeStateAtYear(character, year);
        if (!lifeState || lifeState.exists !== true) return null;

        return window.calculateAge(
            character.birthYear,
            lifeState.deceased,
            lifeState.deathYear !== undefined ? lifeState.deathYear : character.deathYear,
            year
        );
    }

    function getLifeStageAtYear(characterOrId, year) {
        var age = getAgeAtYear(characterOrId, year);
        return age === null ? null : getLifeStage(age);
    }

    function getAgeGroupAtYear(characterOrId, year) {
        var age = getAgeAtYear(characterOrId, year);
        return age === null ? null : getAgeGroup(age);
    }

    function isElderlyAtYear(characterOrId, year) {
        var age = getAgeAtYear(characterOrId, year);
        return age === null ? null : age >= 60;
    }

    function groupCharactersByAgeGroupAtYear(characters, year, includeDeceased) {
        if (!Array.isArray(characters) || !window.isValidYear || !window.isValidYear(year)) {
            return {};
        }
        if (includeDeceased === undefined) includeDeceased = false;

        var groups = {};
        var ageGroups = window.AGE_GROUPS;
        if (Array.isArray(ageGroups)) {
            for (var i = 0; i < ageGroups.length; i++) groups[ageGroups[i]] = [];
        }

        for (var j = 0; j < characters.length; j++) {
            var character = characters[j];
            if (!character) continue;
            var lifeState = window.getCharacterLifeStateAtYear(character, year);
            if (!lifeState || !lifeState.exists) continue;
            if (!includeDeceased && lifeState.deceased) continue;

            var age = getAgeAtYear(character, year);
            if (age === null) continue;
            var group = getAgeGroup(age);
            if (!group) continue;
            if (!groups[group]) groups[group] = [];
            groups[group].push(Object.assign({}, character, {
                snapshotYear: year,
                lifeState: lifeState.status,
                isDeceased: lifeState.deceased,
                age: age
            }));
        }

        Object.keys(groups).forEach(function (key) {
            groups[key].sort(function (a, b) { return a.age - b.age; });
        });
        return groups;
    }

    // =========================================================================
    // 2. CROSS-DOMAIN DEATH DISPATCH
    // =========================================================================
    //
    // Called exactly once per successful death, from _die and
    // killCharacter. Family is notified first, then relationship, then
    // rank. Each call is guarded: if the module or method is absent, that
    // subsystem is skipped.
    //
    // Failures inside a sub-dispatch are swallowed. Each subsystem owns
    // its own state; a failure in one must not prevent the others from
    // running.
    //
    // LOAD ORDER NOTE:
    //   This module loads before relationship-integrations.js in the
    //   documented load order, so the RelationshipIntegrations branch
    //   below is a no-op on any page that follows the documented load
    //   order. It remains as a defensive dispatch in case the load
    //   order is ever changed to put relationship-integrations.js
    //   first. The Phase 3.13 registerDeathHandler hook is the
    //   load-order-independent path; relationship-integrations.js
    //   registers itself there.
    //
    //   LocationCommands.handleCharacterDeath is NOT in the named
    //   dispatch below. location-commands.js registers itself via
    //   registerDeathHandler at load. See LEADER-TERM CLEANUP in the
    //   module header for the rationale (no load-time dependency from
    //   character-lifecycle to location-commands).

    function _notifyCrossDomainDeath(characterId, year, sourceEventId) {
        var outcomes = [];
        if (!_hasId(characterId)) {
            return { success: false, failures: [{ handler: 'validation', reason: 'Invalid character id.' }] };
        }
        if (typeof year !== 'number' || !isFinite(year)) year = window.getCurrentYear();

        var dispatches = [
            ['family', window.FamilyCommands, 'handleCharacterDeath', [characterId, year]],
            ['ranks', window.RankIssues, 'handleCharacterDeath', [characterId, { deathYear: year, sourceEventId: sourceEventId }]],
            ['employment', window.EmploymentHistory, 'handleCharacterDeath', [characterId, { deathYear: year, sourceEventId: sourceEventId }]],
            ['householdInheritance', window.HouseholdAssignment, 'processHouseholdInheritanceOnDeath',
                [characterId, { deathYear: year, sourceEventId: sourceEventId }]],
            ['households', window.HouseholdCommands, 'handleCharacterDeath', [characterId, year, sourceEventId]]
        ];
        for (var i = 0; i < dispatches.length; i++) {
            var item = dispatches[i];
            if (!item[1] || typeof item[1][item[2]] !== 'function') continue;
            try {
                var result = item[1][item[2]].apply(item[1], item[3]);
                if (!result || result.success !== true) {
                    outcomes.push({
                        handler: item[0],
                        success: false,
                        code: result && result.code ? result.code : 'INVALID_HANDLER_RESULT',
                        reason: result && (result.reason || result.message)
                            ? (result.reason || result.message)
                            : 'Handler did not return success:true.'
                    });
                } else {
                    outcomes.push({ handler: item[0], success: true });
                }
            } catch (e) {
                outcomes.push({
                    handler: item[0],
                    success: false,
                    code: 'HANDLER_THROWN',
                    reason: e && e.message ? e.message : String(e)
                });
            }
        }
        return {
            success: outcomes.every(function (o) { return o.success === true; }),
            outcomes: outcomes,
            failures: outcomes.filter(function (o) { return o.success !== true; })
        };
    }

    /**
     * Logs the death event and dispatches cross-domain consequences.
     * Shared by the simulation path (_die) and the command path
     * (killCharacter).
     *
     * The death itself must already have been written via markDeceased
     * before this is called.
     */
    function _dispatchDeathEffects(character, year, cause, causeDetail, sourceEventId) {
        if (!character) return;
        if (typeof year !== 'number' || !isFinite(year)) {
            year = window.getCurrentYear();
        }

        var name = typeof character.name === 'string' ? character.name : '';
        var causeStr = typeof cause === 'string' && cause.length > 0
            ? cause
            : 'unknown';
        var detailStr = typeof causeDetail === 'string' && causeDetail.length > 0
            ? ' (' + causeDetail + ')'
            : '';

        _logEvent('death', 'Death',
            name + ' died of ' + causeStr + detailStr + ' in ' + year,
            [character]);

        var named = _notifyCrossDomainDeath(character.id, year, sourceEventId);
        var registered = _invokeDeathHandlers(character.id, year, sourceEventId);
        var failures = (named.failures || []).slice();
        for (var i = 0; i < registered.length; i++) {
            if (registered[i].success !== true) {
                failures.push({
                    handler: 'registered:' + registered[i].handlerIndex,
                    code: registered[i].code,
                    reason: registered[i].reason
                });
            }
        }
        return {
            success: failures.length === 0,
            failures: failures,
            namedOutcomes: named.outcomes || [],
            registeredOutcomes: registered
        };
    }

    /**
     * Calls CharacterCommands.markDeceased with the referenceYear option
     * set to the simulated (or explicit) death year. This is the ONLY
     * path from this module to markDeceased; it exists so we cannot
     * accidentally omit referenceYear and re-introduce the multi-year
     * validation bug.
     */
    function _markDeceasedWithReferenceYear(characterId, deathData, referenceYear) {
        return CC.markDeceased(characterId, deathData, {
            referenceYear: referenceYear
        });
    }

    // =========================================================================
    // 3. LIFE STAGE CLASSIFICATION
    // =========================================================================

    function getLifeStage(charOrAge, year) {
        var age = _resolveAge(charOrAge, year);
        if (age === null) return null;

        var stages = window.LIFE_STAGES;
        if (!stages || typeof stages !== 'object') return null;

        var keys = Object.keys(stages);
        for (var i = 0; i < keys.length; i++) {
            var key = keys[i];
            var stage = stages[key];
            if (!stage || typeof stage !== 'object') continue;
            if (typeof stage.min !== 'number') continue;
            // ANCIENT has max: null — treat as open-ended.
            var max = stage.max === null ? Infinity : stage.max;
            if (typeof max !== 'number') continue;
            if (age >= stage.min && age <= max) {
                return {
                    key: key,
                    name: stage.name || key,
                    min: stage.min,
                    max: stage.max,
                    group: stage.group || null
                };
            }
        }
        return null;
    }

    function getLifeStageName(charOrAge, year) {
        var stage = getLifeStage(charOrAge, year);
        return stage ? stage.name : null;
    }

    // =========================================================================
    // 4. AGE GROUP CLASSIFICATION
    // =========================================================================

    function getAgeGroup(charOrAge, year) {
        var age = _resolveAge(charOrAge, year);
        if (age === null) return null;

        var groups = window.AGE_GROUPS;
        if (!Array.isArray(groups)) return null;

        for (var i = 0; i < groups.length; i++) {
            var group = groups[i];
            if (typeof group !== 'string') continue;
            var parts = group.split('-');
            if (parts.length !== 2) continue;

            var min = parseInt(parts[0], 10);
            var maxPart = parts[1];
            var max = maxPart === '+' ? Infinity : parseInt(maxPart, 10);

            if (isNaN(min)) continue;
            if (maxPart !== '+' && isNaN(max)) continue;

            if (age >= min && age <= max) return group;
        }
        return null;
    }

    function getAllAgeGroups() {
        if (!Array.isArray(window.AGE_GROUPS)) return [];
        return window.AGE_GROUPS.slice();
    }

    function getAgeGroupIndex(group) {
        if (typeof group !== 'string') return -1;
        if (!Array.isArray(window.AGE_GROUPS)) return -1;
        return window.AGE_GROUPS.indexOf(group);
    }

    function isElderly(charOrAge, year) {
        var age = _resolveAge(charOrAge, year);
        if (age === null) return null;
        return age >= 60;
    }

    function groupCharactersByAgeGroup(characters, excludeDeceased, year) {
        if (!Array.isArray(characters)) return {};
        if (excludeDeceased === undefined) excludeDeceased = true;

        // Supplying a year opts into the historical read model. Preserve the
        // legacy two-argument behaviour for existing current-state callers.
        if (year !== undefined) {
            if (!window.isValidYear || !window.isValidYear(year)) return {};
            return groupCharactersByAgeGroupAtYear(characters, year, !excludeDeceased);
        }

        var groups = {};
        var ageGroups = window.AGE_GROUPS;
        if (Array.isArray(ageGroups)) {
            for (var i = 0; i < ageGroups.length; i++) {
                groups[ageGroups[i]] = [];
            }
        }

        for (var j = 0; j < characters.length; j++) {
            var character = characters[j];
            if (!character) continue;
            if (excludeDeceased === true && character.isDeceased === true) continue;

            var age = _ageOfProjection(character);
            if (age === null) continue;

            var group = getAgeGroup(age);
            if (!group) continue;
            if (!groups[group]) groups[group] = [];
            groups[group].push(character);
        }

        var keys = Object.keys(groups);
        for (var k = 0; k < keys.length; k++) {
            groups[keys[k]].sort(function (a, b) {
                var aAge = _ageOfProjection(a);
                var bAge = _ageOfProjection(b);
                if (aAge === null && bAge === null) return 0;
                if (aAge === null) return 1;
                if (bAge === null) return -1;
                return aAge - bAge;
            });
        }

        return groups;
    }

    // =========================================================================
    // 5. DEATH CAUSE SELECTION
    // =========================================================================

    function _chooseDeathCause(character, age, year, options) {
        if (typeof options.chooseDeathCause === 'function') {
            var custom = options.chooseDeathCause(character, age, year);
            if (custom && MR.isValidDeathCause(custom.deathCause)) {
                return {
                    cause: custom.deathCause,
                    detail: typeof custom.deathCauseDetail === 'string'
                        ? custom.deathCauseDetail
                        : ''
                };
            }
        }

        var random = _getRandomFn(options);
        var roll = random();
        var picked = MR.pickRandomCause(
            { age: age, gender: character.gender },
            roll
        );
        if (picked) {
            return { cause: picked.cause, detail: picked.detail };
        }
        return { cause: MR.DEATH_CAUSE.UNKNOWN, detail: 'Cause not recorded' };
    }

    // =========================================================================
    // 6. MORTALITY RATE
    // =========================================================================

    function _getRateForCharacter(character, age, year, options) {
        if (typeof options.getMortalityRate === 'function') {
            var custom = options.getMortalityRate(character, age, year);
            if (typeof custom === 'number'
                && isFinite(custom)
                && custom >= 0
                && custom <= 1) {
                return custom;
            }
        }
        return MR.getDefaultMortalityRate(age);
    }

    // =========================================================================
    // 7. PER-CHARACTER MORTALITY EVALUATION
    // =========================================================================

    function _evaluateCharacterForYear(character, year, options) {
        var age = MR.calculateAgeAtYear(character.birthYear, year);
        if (age === null) {
            return { died: false, reason: 'invalid_birth_year' };
        }

        var rate = _getRateForCharacter(character, age, year, options);
        if (typeof rate !== 'number') {
            return { died: false, reason: 'no_rate' };
        }

        var random = _getRandomFn(options);
        var roll = random();

        var result = MR.evaluateMortalityRoll(
            { age: age, mortalityRate: rate },
            roll
        );
        if (!result.valid) {
            return { died: false, reason: 'invalid_evaluation' };
        }
        if (!result.dies) {
            return { died: false };
        }

        var choice = _chooseDeathCause(character, age, year, options);

        return {
            died: true,
            cause: choice.cause,
            causeDetail: choice.detail,
            ageAtDeath: age
        };
    }

    // =========================================================================
    // 8. DEATH TRANSITION (INTERNAL PRIMITIVE)
    // =========================================================================
    //
    // _die returns a structured result and never throws for a refused
    // character write. Persisted advanceMortality stops and journals any
    // failure so the same operation can resume; non-persisted harnesses
    // retain the legacy skipped-entry behaviour. The explicit killCharacter
    // command has its own throw-through contract.

    async function _die(character, year, evaluation, operationId, operation) {
        var deathData = {
            deathYear: year,
            deathCause: evaluation.cause,
            deathCauseDetail: evaluation.causeDetail,
            deathNotes: '',
            isMurder: evaluation.cause === MR.DEATH_CAUSE.MURDER,
            killerId: null,
            murderMotive: null,
            murderMethod: null,
            isExecution: evaluation.cause === MR.DEATH_CAUSE.EXECUTION,
            executionReason: null,
            executionMethod: null,
            executionLocation: null,
            mortalityOperationId: operationId
        };

        var deathResult = _markDeceasedWithReferenceYear(character.id, deathData, year);
        if (!deathResult || deathResult.success !== true) {
            return {
                ok: false,
                reason: deathResult && deathResult.reason
                    ? deathResult.reason : 'markDeceased failed with no reason'
            };
        }

        if (operation) {
            operation.pendingCascadeCharacterIds.push(character.id);
            var summary = {
                characterId: character.id,
                name: character.name || '',
                surname: character.surname || '',
                deathYear: year,
                deathCause: evaluation.cause,
                deathCauseDetail: evaluation.causeDetail,
                ageAtDeath: evaluation.ageAtDeath
            };
            if (!operation.deaths.some(function(item) { return item.characterId === character.id; })) {
                operation.deaths.push(summary);
            }
            operation.updatedAt = new Date().toISOString();
            if (!await _persistMortalityOperation()) {
                return {
                    ok: true,
                    cascadeFailure: {
                        code: 'MORTALITY_JOURNAL_SAVE_FAILED',
                        reason: 'Death was recorded in memory, but the operation journal could not be saved before consequences ran.',
                        deathRecorded: true
                    },
                    deathResult: deathResult
                };
            }
        }

        var cascadeResult = _dispatchDeathEffects(
            character, year, evaluation.cause, evaluation.causeDetail,
            deathResult.sourceEventId
        );
        if (!cascadeResult || cascadeResult.success !== true) {
            return {
                ok: true,
                cascadeFailure: {
                    code: 'DEATH_CASCADE_PARTIAL_FAILURE',
                    reason: 'Character was marked deceased, but one or more death consequences failed.',
                    deathRecorded: true,
                    cascade: cascadeResult
                },
                deathResult: deathResult,
                cascade: cascadeResult
            };
        }

        if (operation) {
            operation.completedCascadeCharacterIds.push(character.id);
            operation.pendingCascadeCharacterIds = _removeIdFromList(
                operation.pendingCascadeCharacterIds, character.id
            );
            operation.updatedAt = new Date().toISOString();
            if (!await _persistMortalityOperation()) {
                return {
                    ok: true,
                    cascadeFailure: {
                        code: 'MORTALITY_JOURNAL_SAVE_FAILED',
                        reason: 'Death consequences ran, but their completion marker could not be saved. Retry the same operationId.',
                        deathRecorded: true,
                        cascade: cascadeResult
                    },
                    deathResult: deathResult,
                    cascade: cascadeResult
                };
            }
        }

        return { ok: true, deathResult: deathResult, cascade: cascadeResult };
    }

    // =========================================================================
    // 10.1 DURABLE MORTALITY OPERATION JOURNAL
    // =========================================================================

    function _mortalityOperationCollection() {
        var data = window.masterData && window.masterData.data;
        return data && Array.isArray(data.mortalityOperations)
            ? data.mortalityOperations
            : null;
    }

    function _mortalityLifeEventSignature(character) {
        var events = Array.isArray(character && character.lifeEvents) ? character.lifeEvents : [];
        var relevant = [];
        for (var i = 0; i < events.length; i++) {
            var event = events[i];
            if (!event || (event.type !== 'death' && event.type !== 'resurrection')) continue;
            relevant.push([event.type, event.year === undefined ? null : event.year]);
        }
        return JSON.stringify(relevant);
    }

    function _snapshotMortalitySubjects() {
        if (typeof CS.getLivingCharacters !== 'function'
            || typeof CS.getLiveCharacterForMutation !== 'function') {
            return { success: false, reason: 'CharacterState cannot provide a stable mortality cohort.' };
        }
        var projections = CS.getLivingCharacters();
        if (!Array.isArray(projections)) {
            return { success: false, reason: 'CharacterState returned an invalid living-character cohort.' };
        }
        var subjects = [];
        for (var i = 0; i < projections.length; i++) {
            var projection = projections[i];
            if (!projection || !_hasId(projection.id)) {
                return { success: false, reason: 'A living character has no stable id.' };
            }
            var live = CS.getLiveCharacterForMutation(projection.id);
            if (!live || live.isDeleted === true || live.isDeceased === true) {
                return { success: false, reason: 'A living character could not be snapshotted: ' + projection.id };
            }
            subjects.push({
                characterId: projection.id,
                birthYear: live.birthYear === undefined ? null : live.birthYear,
                gender: live.gender === undefined ? null : live.gender,
                lifeEventSignature: _mortalityLifeEventSignature(live)
            });
        }
        return { success: true, subjects: subjects };
    }

    function _validateMortalitySubject(operation, subject) {
        if (operation.deaths.some(function(item) {
            return item && item.characterId === subject.characterId;
        })) {
            return { success: true, skip: true };
        }
        var live = CS.getLiveCharacterForMutation(subject.characterId);
        if (!live || live.isDeleted === true) {
            return {
                success: false,
                reason: 'Mortality subject is missing or deleted: ' + subject.characterId
            };
        }
        if (live.isDeceased === true) {
            return {
                success: false,
                reason: 'Mortality subject died outside this operation: ' + subject.characterId
            };
        }
        var birthYear = live.birthYear === undefined ? null : live.birthYear;
        var gender = live.gender === undefined ? null : live.gender;
        if (birthYear !== subject.birthYear || gender !== subject.gender
            || _mortalityLifeEventSignature(live) !== subject.lifeEventSignature) {
            return {
                success: false,
                reason: 'Mortality inputs or life-state history changed during the operation for ' + subject.characterId
            };
        }
        return { success: true, character: live, skip: false };
    }

    function _mortalityOperationSignature(startYear, yearsAdvanced, seed, maxDeaths) {
        return JSON.stringify({
            startYear: startYear,
            yearsAdvanced: yearsAdvanced,
            seed: seed,
            maxDeaths: maxDeaths === Infinity ? null : maxDeaths,
            policyVersion: 'currents-mortality-policy-v1'
        });
    }

    function _mortalityOperationIdFor(signature) {
        var hash = 2166136261;
        for (var i = 0; i < signature.length; i++) {
            hash ^= signature.charCodeAt(i);
            hash = Math.imul(hash, 16777619);
        }
        return 'mortality-' + (hash >>> 0).toString(16);
    }

    async function _persistMortalityOperation() {
        if (typeof window.markDataDirty === 'function') window.markDataDirty();
        if (typeof window.saveMasterData !== 'function') return false;
        if (window.saveMasterData() !== true) return false;
        // WorldStore.setItem queues an IndexedDB transaction. saveMasterData()
        // only confirms that the write was issued; flush() confirms that the
        // transaction has committed before this mortality checkpoint proceeds.
        if (window.WorldStore && typeof window.WorldStore.active === 'function'
            && window.WorldStore.active() === true) {
            if (typeof window.WorldStore.flush !== 'function') return false;
            return await window.WorldStore.flush() === true;
        }
        return true;
    }

    function _mortalityOperationCharacters() {
        if (typeof CS.getAllCharacters === 'function') return CS.getAllCharacters();
        return typeof CS.getLivingCharacters === 'function' ? CS.getLivingCharacters() : [];
    }

    function _mortalityOperationDeathEvents(operationId) {
        var characters = _mortalityOperationCharacters();
        var found = [];
        for (var i = 0; i < characters.length; i++) {
            var character = characters[i];
            if (!character || !_hasId(character.id) || !Array.isArray(character.lifeEvents)) continue;
            for (var j = 0; j < character.lifeEvents.length; j++) {
                var event = character.lifeEvents[j];
                if (event && event.type === 'death' && event.mortalityOperationId === operationId) {
                    found.push({
                        characterId: character.id,
                        name: character.name || '',
                        surname: character.surname || '',
                        deathYear: event.year,
                        deathCause: event.deathCause || character.deathCause || 'unknown',
                        deathCauseDetail: event.deathCauseDetail || '',
                        ageAtDeath: typeof character.birthYear === 'number'
                            && typeof event.year === 'number'
                            ? event.year - character.birthYear : null
                    });
                    break;
                }
            }
        }
        return found;
    }

    function _hasIdInList(list, id) {
        return Array.isArray(list) && list.indexOf(id) !== -1;
    }

    function _removeIdFromList(list, id) {
        if (!Array.isArray(list)) return [];
        return list.filter(function(item) { return item !== id; });
    }

    function _mortalityOperationResult(operation, replayed) {
        return {
            success: operation.status === 'completed',
            partial: operation.status !== 'completed',
            operationId: operation.id,
            status: operation.status,
            replayed: replayed === true,
            startYear: operation.startYear,
            finalYear: operation.completedThroughYear,
            yearsAdvanced: operation.yearsAdvanced,
            seed: operation.seed,
            deterministic: true,
            deaths: operation.deaths.slice(),
            deathCount: operation.deaths.length,
            skipped: operation.skipped.slice(),
            cascadeFailures: operation.cascadeFailures.slice(),
            pendingCascadeCharacterIds: operation.pendingCascadeCharacterIds.slice(),
            subjectCount: operation.subjects.length,
            settlementsSkipped: true
        };
    }

    async function _recoverMortalityOperationCascades(operation) {
        var events = _mortalityOperationDeathEvents(operation.id);
        var eventCharacterIds = events.map(function(item) { return item.characterId; });
        for (var pendingIndex = 0; pendingIndex < operation.pendingCascadeCharacterIds.length; pendingIndex++) {
            if (eventCharacterIds.indexOf(operation.pendingCascadeCharacterIds[pendingIndex]) === -1) {
                return {
                    success: false,
                    reason: 'A pending mortality cascade has no matching dated death fact; refusing to guess or recreate it.'
                };
            }
        }
        for (var recordedIndex = 0; recordedIndex < operation.deaths.length; recordedIndex++) {
            var recordedDeath = operation.deaths[recordedIndex];
            var matchingEvent = events.find(function(item) {
                return item.characterId === recordedDeath.characterId
                    && item.deathYear === recordedDeath.deathYear;
            });
            if (!matchingEvent) {
                return {
                    success: false,
                    reason: 'A recorded mortality death fact was changed or removed; historical correction must be handled separately.'
                };
            }
        }
        for (var i = 0; i < events.length; i++) {
            var event = events[i];
            var existing = operation.deaths.find(function(item) {
                return item.characterId === event.characterId;
            });
            if (existing && existing.deathYear !== event.deathYear) {
                return {
                    success: false,
                    reason: 'A mortality death year changed while its operation was incomplete; refusing to apply conflicting death history.'
                };
            }
            if (!existing) operation.deaths.push(event);

            if (_hasIdInList(operation.completedCascadeCharacterIds, event.characterId)) continue;
            if (!_hasIdInList(operation.pendingCascadeCharacterIds, event.characterId)) {
                operation.pendingCascadeCharacterIds.push(event.characterId);
            }
            if (!await _persistMortalityOperation()) {
                return {
                    success: false,
                    reason: 'Could not persist the pending death-cascade recovery marker.'
                };
            }

            var retry = retryDeathCascade(event.characterId, event.deathYear, operation.id);
            if (!retry || retry.success !== true) {
                operation.status = 'partial';
                operation.updatedAt = new Date().toISOString();
                operation.cascadeFailures.push({
                    characterId: event.characterId,
                    year: event.deathYear,
                    code: retry && retry.code ? retry.code : 'DEATH_CASCADE_PARTIAL_FAILURE',
                    reason: retry && retry.reason ? retry.reason : 'Death consequence recovery failed.'
                });
                await _persistMortalityOperation();
                return { success: false, reason: 'A previously recorded death still has incomplete consequences.' };
            }
            operation.completedCascadeCharacterIds.push(event.characterId);
            operation.pendingCascadeCharacterIds = _removeIdFromList(
                operation.pendingCascadeCharacterIds, event.characterId
            );
            operation.updatedAt = new Date().toISOString();
            if (!await _persistMortalityOperation()) {
                return {
                    success: false,
                    reason: 'Death consequences were retried, but their completion marker could not be persisted.'
                };
            }
        }
        operation.cascadeFailures = [];
        return { success: true };
    }

    // =========================================================================
    // 10. TIME PROGRESSION (MORTALITY EVALUATION)
    // =========================================================================
    //
    // This is a MORTALITY evaluator, not a clock. It does not mutate
    // masterData.data.currentYear. It evaluates N future years, using
    // those years' ages and rates, and returns the final simulated year.
    //
    // The caller decides whether to advance the world clock. See the
    // CLOCK CONTRACT in the module header for the rationale.
    //
    // FAILURE AND RECOVERY:
    //   Persisted runs stop at the first death-write or cascade failure.
    //   The operation journal retains the exact year and pending consequence
    //   so retrying the same operationId resumes without skipping later
    //   characters or years. Non-persisted harnesses retain the legacy
    //   per-character skip behaviour.
    //
    /**
     * Previews mortality over an explicit future year range without writing
     * character state or dispatching death consequences. Use advanceMortality
     * for a persisted forward simulation, or an explicit death command for
     * a manually authored death.
     *
     * options.startYear is required so a preview can never silently depend
     * on whichever year happens to be selected in the UI.
     */
    function previewMortality(yearsAdvanced, options) {
        if (typeof yearsAdvanced !== 'number' || !Number.isInteger(yearsAdvanced) ||
            !Number.isFinite(yearsAdvanced) || yearsAdvanced < 0) {
            return { success: false, reason: 'yearsAdvanced must be a non-negative integer.' };
        }
        if (options === undefined || options === null) options = {};
        if (!_isPlainObject(options)) {
            return { success: false, reason: 'options must be a plain object.' };
        }
        if (!_isValidYear(options.startYear)) {
            return { success: false, reason: 'options.startYear must be an explicit valid world year.' };
        }
        if (options.seed !== undefined && options.seed !== null &&
            typeof options.seed !== 'string' &&
            !(typeof options.seed === 'number' && Number.isFinite(options.seed))) {
            return { success: false, reason: 'options.seed must be a string or finite number.' };
        }
        if (options.maxDeaths !== undefined && options.maxDeaths !== null &&
            (typeof options.maxDeaths !== 'number' || !Number.isFinite(options.maxDeaths) ||
                !Number.isInteger(options.maxDeaths) || options.maxDeaths < 0)) {
            return { success: false, reason: 'options.maxDeaths must be a non-negative integer.' };
        }

        var characters;
        try {
            characters = typeof window.getCharacters === 'function'
                ? window.getCharacters()
                : (window.masterData && window.masterData.data &&
                    Array.isArray(window.masterData.data.characters)
                    ? window.masterData.data.characters : null);
        } catch (enumerationError) {
            return {
                success: false,
                reason: 'Character records could not be enumerated: ' +
                    (enumerationError && enumerationError.message
                        ? enumerationError.message : String(enumerationError))
            };
        }
        if (!Array.isArray(characters)) {
            return { success: false, reason: 'Character records are unavailable; mortality preview could not enumerate candidates.' };
        }
        if (typeof window.getCharacterLifeStateAtYear !== 'function') {
            return { success: false, reason: 'Historical character life-state resolver is unavailable.' };
        }

        // Preview and commitment share the same default seed. Repeating a
        // preview or retrying the same forward interval therefore reuses
        // each character/year roll instead of silently re-rolling mortality.
        var deterministicSeed = typeof options.random === 'function'
            ? null
            : (options.seed !== undefined && options.seed !== null
                ? options.seed : 'currents-mortality-v1');

        var predictions = [];
        var skipped = [];
        var evaluatedYears = [];
        var simulatedDeaths = Object.create(null);
        var maxDeaths = options.maxDeaths === undefined || options.maxDeaths === null
            ? Infinity : options.maxDeaths;
        var finalYear = options.startYear;
        var truncated = false;

        for (var offset = 1; offset <= yearsAdvanced; offset++) {
            if (predictions.length >= maxDeaths) {
                truncated = offset <= yearsAdvanced;
                break;
            }
            var year = options.startYear + offset;
            if (!_isValidYear(year)) {
                return {
                    success: false,
                    reason: 'Mortality preview range exceeds valid world years.',
                    startYear: options.startYear,
                    finalYear: finalYear,
                    predictions: predictions,
                    skipped: skipped,
                    evaluatedYears: evaluatedYears,
                    truncated: false
                };
            }
            finalYear = year;
            evaluatedYears.push(year);
            var seenCharacterIds = Object.create(null);

            for (var i = 0; i < characters.length; i++) {
                var character = characters[i];
                if (!character || typeof character.id !== 'string' || !character.id) continue;
                if (seenCharacterIds[character.id]) {
                    skipped.push({
                        characterId: character.id,
                        year: year,
                        reason: 'Duplicate character id encountered during mortality preview.'
                    });
                    continue;
                }
                seenCharacterIds[character.id] = true;
                if (simulatedDeaths[character.id]) continue;

                var lifeState;
                try {
                    lifeState = window.getCharacterLifeStateAtYear(character, year);
                } catch (lifeStateError) {
                    skipped.push({
                        characterId: character.id,
                        name: character.name,
                        year: year,
                        reason: lifeStateError && lifeStateError.message
                            ? lifeStateError.message : String(lifeStateError)
                    });
                    continue;
                }
                if (!lifeState) {
                    skipped.push({
                        characterId: character.id,
                        year: year,
                        reason: 'Historical life state could not be resolved.'
                    });
                    continue;
                }
                if (lifeState.exists !== true || lifeState.alive !== true) continue;

                var evaluationOptions = options;
                if (deterministicSeed !== null) {
                    evaluationOptions = Object.assign({}, options, {
                        random: _createSeededMortalityRandom(deterministicSeed, character.id, year)
                    });
                }

                var evaluation;
                try {
                    evaluation = _evaluateCharacterForYear(character, year, evaluationOptions);
                } catch (e) {
                    skipped.push({
                        characterId: character.id,
                        name: character.name,
                        year: year,
                        reason: e && e.message ? e.message : String(e)
                    });
                    continue;
                }
                if (!evaluation || evaluation.died !== true) continue;

                predictions.push({
                    characterId: character.id,
                    name: character.name,
                    surname: character.surname || '',
                    deathYear: year,
                    deathCause: evaluation.cause,
                    deathCauseDetail: evaluation.causeDetail,
                    ageAtDeath: evaluation.ageAtDeath
                });
                simulatedDeaths[character.id] = true;
                if (predictions.length >= maxDeaths) {
                    truncated = offset < yearsAdvanced || i < characters.length - 1;
                    break;
                }
            }
        }

        return {
            success: true,
            previewOnly: true,
            startYear: options.startYear,
            finalYear: finalYear,
            seed: deterministicSeed,
            deterministic: deterministicSeed !== null,
            yearsAdvanced: evaluatedYears.length,
            evaluatedYears: evaluatedYears,
            predictions: predictions,
            predictionCount: predictions.length,
            skipped: skipped,
            truncated: truncated
        };
    }

    /**
     * Evaluates mortality for N years ahead of startYear. This is async so
     * IndexedDB-backed worlds can await each durable operation checkpoint.
     *
     * options:
     * {
     *   startYear:       number | undefined
     *                    Defaults to getCurrentYear() and anchors the
     *                    deterministic default random sequence.
     *   getMortalityRate(character, age, year)  ->  number | null
     *   chooseDeathCause(character, age, year)  ->  { deathCause, deathCauseDetail? }
     *   seed                                    ->  string | finite number; derives stable
     *                                               random rolls per character and year
     *   operationId                             ->  string | undefined; explicit
     *                                               identity for a distinct run
     *   maxDeaths                               ->  number | undefined
     *
     *   Persisted forward runs reject custom random/rate/cause callbacks
     *   because functions cannot be replayed after reload. The same operationId and parameters
     *   resume an interrupted run; a completed run replays as a no-op.
     *   A different operationId is required for an intentional new run with
     *   otherwise identical parameters. Settlement finance is never run here.
     * }
     *
     * @returns {Promise<{
     *   success: boolean,
     *   reason?: string,
     *   startYear?: number,
     *   finalYear?: number,
     *   yearsAdvanced?: number,
     *   seed?: string | number | null,
     *   deterministic?: boolean,
     *   deaths?: Array,
     *   deathCount?: number,
     *   skipped?: Array<{ characterId, name, year, reason }>,
     *   operationId?: string,
     *   status?: 'running' | 'partial' | 'completed',
     *   pendingCascadeCharacterIds?: string[],
     *   settlementsSkipped: true
     * }>}
     */
    async function advanceMortality(yearsAdvanced, options) {
        if (typeof yearsAdvanced !== 'number' || !Number.isFinite(yearsAdvanced)
            || !Number.isInteger(yearsAdvanced) || yearsAdvanced < 0) {
            return { success: false, reason: 'yearsAdvanced must be a non-negative integer.' };
        }
        if (options === undefined || options === null) options = {};
        if (!_isPlainObject(options)) return { success: false, reason: 'options must be a plain object.' };
        if (options.seed !== undefined && options.seed !== null
            && typeof options.seed !== 'string'
            && !(typeof options.seed === 'number' && Number.isFinite(options.seed))) {
            return { success: false, reason: 'options.seed must be a string or finite number.' };
        }
        if (options.processSettlements === true) {
            return {
                success: false,
                code: 'MORTALITY_SETTLEMENT_OWNERSHIP',
                reason: 'Mortality never processes settlement finances. Run the independent annual settlement stage.'
            };
        }

        var startYear = options.startYear === undefined || options.startYear === null
            ? window.getCurrentYear() : options.startYear;
        if (!_isValidYear(startYear)) {
            return { success: false, reason: 'options.startYear must be a valid world year.' };
        }

        var maxDeaths = Infinity;
        if (options.maxDeaths !== undefined && options.maxDeaths !== null) {
            if (typeof options.maxDeaths !== 'number' || !Number.isFinite(options.maxDeaths)
                || !Number.isInteger(options.maxDeaths) || options.maxDeaths < 0) {
                return { success: false, reason: 'options.maxDeaths must be a non-negative integer.' };
            }
            maxDeaths = options.maxDeaths;
        }

        var persistent = !!(window.masterData && window.masterData.data);
        var deterministicSeed = typeof options.random === 'function' ? null
            : (options.seed !== undefined && options.seed !== null
                ? options.seed : 'currents-mortality-v1');
        if (persistent && (deterministicSeed === null
            || typeof options.getMortalityRate === 'function'
            || typeof options.chooseDeathCause === 'function')) {
            return {
                success: false,
                code: 'NON_REPLAYABLE_MORTALITY_CALLBACK',
                reason: 'Persisted forward mortality requires replayable built-in policy and a seed; custom random, rate, or cause callbacks cannot be resumed after reload.'
            };
        }

        var signature = _mortalityOperationSignature(
            startYear, yearsAdvanced, deterministicSeed, maxDeaths
        );
        var operationId = options.operationId;
        if (operationId !== undefined && operationId !== null
            && (typeof operationId !== 'string' || operationId.trim().length === 0
                || operationId.length > 160)) {
            return { success: false, reason: 'options.operationId must be a non-empty string of at most 160 characters.' };
        }
        if (typeof operationId !== 'string' || operationId.trim().length === 0) {
            operationId = _mortalityOperationIdFor(signature);
        }

        var operation = null;
        if (persistent) {
            var collection = _mortalityOperationCollection();
            if (!collection) {
                return {
                    success: false,
                    code: 'MORTALITY_JOURNAL_UNAVAILABLE',
                    reason: 'The saved world has no valid mortalityOperations collection. Refusing an unjournaled death run.'
                };
            }
            operation = collection.find(function(item) { return item && item.id === operationId; }) || null;
            if (!operation && _isValidYear(window.getCurrentYear())
                && startYear < window.getCurrentYear()) {
                return {
                    success: false,
                    code: 'MORTALITY_START_YEAR_IN_PAST',
                    reason: 'Forward mortality cannot create a death in a year before the current world year. Use the historical correction workflow for backdated changes.'
                };
            }
            if (operation && (!Array.isArray(operation.deaths)
                || !Array.isArray(operation.skipped)
                || !Array.isArray(operation.cascadeFailures)
                || !Array.isArray(operation.pendingCascadeCharacterIds)
                || !Array.isArray(operation.completedCascadeCharacterIds)
                || !Array.isArray(operation.subjects)
                || operation.policyVersion !== 'currents-mortality-policy-v1'
                || operation.subjects.some(function(subject) {
                    return !subject || !_hasId(subject.characterId)
                        || typeof subject.lifeEventSignature !== 'string';
                })
                || (operation.status !== 'running' && operation.status !== 'partial'
                    && operation.status !== 'completed')
                || !_isValidYear(operation.completedThroughYear))) {
                return {
                    success: false,
                    code: 'MORTALITY_JOURNAL_CORRUPT',
                    reason: 'The existing mortality operation journal entry is malformed. Refusing to resume it.'
                };
            }
            if (operation && operation.signature !== signature) {
                return {
                    success: false,
                    code: 'MORTALITY_OPERATION_ID_CONFLICT',
                    reason: 'This operationId is already associated with different mortality parameters.'
                };
            }
            if (operation && operation.status === 'completed') {
                return _mortalityOperationResult(operation, true);
            }
            if (!operation) {
                var subjectSnapshot = _snapshotMortalitySubjects();
                if (!subjectSnapshot.success) {
                    return {
                        success: false,
                        code: 'MORTALITY_SUBJECT_SNAPSHOT_FAILED',
                        reason: subjectSnapshot.reason
                    };
                }
                operation = {
                    id: operationId,
                    signature: signature,
                    startYear: startYear,
                    yearsAdvanced: yearsAdvanced,
                    seed: deterministicSeed,
                    maxDeaths: maxDeaths === Infinity ? null : maxDeaths,
                    policyVersion: 'currents-mortality-policy-v1',
                    subjects: subjectSnapshot.subjects,
                    status: 'running',
                    completedThroughYear: startYear,
                    deaths: [],
                    skipped: [],
                    cascadeFailures: [],
                    pendingCascadeCharacterIds: [],
                    completedCascadeCharacterIds: [],
                    createdAt: new Date().toISOString(),
                    updatedAt: new Date().toISOString()
                };
                collection.push(operation);
            } else {
                operation.status = 'running';
                operation.skipped = [];
                operation.cascadeFailures = [];
                operation.updatedAt = new Date().toISOString();
            }
            if (!await _persistMortalityOperation()) {
                operation.status = 'partial';
                return {
                    success: false,
                    code: 'MORTALITY_JOURNAL_SAVE_FAILED',
                    operationId: operationId,
                    reason: 'Could not persist the mortality operation before making any death changes.'
                };
            }

            var recovered = await _recoverMortalityOperationCascades(operation);
            if (!recovered.success) {
                operation.status = 'partial';
                operation.updatedAt = new Date().toISOString();
                await _persistMortalityOperation();
                var recoveryResult = _mortalityOperationResult(operation, false);
                recoveryResult.success = false;
                recoveryResult.code = 'MORTALITY_RECOVERY_REQUIRED';
                recoveryResult.reason = recovered.reason;
                return recoveryResult;
            }
        }

        var localDeaths = [];
        var localSkipped = [];
        var localCascadeFailures = [];
        var finalYear = operation ? operation.completedThroughYear : startYear;
        var firstYear = operation ? operation.completedThroughYear + 1 : startYear + 1;
        var lastYear = startYear + yearsAdvanced;

        for (var year = firstYear; year <= lastYear; year++) {
            if (!_isValidYear(year)) break;
            finalYear = year;
            var living = operation ? operation.subjects : CS.getLivingCharacters();
            for (var i = 0; i < living.length; i++) {
                var priorDeathCount = operation ? operation.deaths.length : localDeaths.length;
                if (priorDeathCount >= maxDeaths) break;

                var projection = living[i];
                var live;
                if (operation) {
                    var subjectCheck = _validateMortalitySubject(operation, projection);
                    if (!subjectCheck.success) {
                        var changedSubject = {
                            characterId: projection.characterId,
                            name: '',
                            year: year,
                            reason: subjectCheck.reason
                        };
                        operation.skipped.push(changedSubject);
                        operation.status = 'partial';
                        operation.updatedAt = new Date().toISOString();
                        await _persistMortalityOperation();
                        var changedResult = _mortalityOperationResult(operation, false);
                        changedResult.success = false;
                        changedResult.code = 'MORTALITY_SUBJECT_CHANGED';
                        changedResult.reason = subjectCheck.reason;
                        return changedResult;
                    }
                    if (subjectCheck.skip) continue;
                    live = subjectCheck.character;
                } else {
                    live = CS.getLiveCharacterForMutation(projection.id);
                    if (!live || live.isDeceased === true) continue;
                }

                var evaluationOptions = Object.assign({}, options);
                if (deterministicSeed !== null) {
                    evaluationOptions.random = _createSeededMortalityRandom(
                        deterministicSeed, live.id, year
                    );
                }
                var evaluation = _evaluateCharacterForYear(live, year, evaluationOptions);
                if (!evaluation.died) continue;

                var dieResult = await _die(live, year, evaluation, operationId, operation);
                if (!dieResult.ok) {
                    var skippedEntry = {
                        characterId: live.id, name: live.name, year: year,
                        reason: dieResult.reason
                    };
                    if (operation) {
                        operation.skipped.push(skippedEntry);
                        operation.status = 'partial';
                        operation.updatedAt = new Date().toISOString();
                        await _persistMortalityOperation();
                        var failedWrite = _mortalityOperationResult(operation, false);
                        failedWrite.success = false;
                        failedWrite.code = 'MORTALITY_DEATH_WRITE_FAILED';
                        failedWrite.reason = dieResult.reason;
                        return failedWrite;
                    }
                    localSkipped.push(skippedEntry);
                    continue;
                }

                var deathEntry = {
                    characterId: live.id,
                    name: live.name,
                    surname: live.surname || '',
                    deathYear: year,
                    deathCause: evaluation.cause,
                    deathCauseDetail: evaluation.causeDetail,
                    ageAtDeath: evaluation.ageAtDeath
                };
                if (!operation) localDeaths.push(deathEntry);
                if (dieResult.cascadeFailure) {
                    var cascadeEntry = {
                        characterId: live.id,
                        name: live.name,
                        year: year,
                        code: dieResult.cascadeFailure.code,
                        reason: dieResult.cascadeFailure.reason,
                        cascade: dieResult.cascadeFailure.cascade
                    };
                    if (operation) {
                        operation.cascadeFailures.push(cascadeEntry);
                        operation.status = 'partial';
                        operation.updatedAt = new Date().toISOString();
                        await _persistMortalityOperation();
                        var failedCascade = _mortalityOperationResult(operation, false);
                        failedCascade.success = false;
                        failedCascade.code = 'MORTALITY_CASCADE_INCOMPLETE';
                        failedCascade.reason = dieResult.cascadeFailure.reason;
                        return failedCascade;
                    }
                    localCascadeFailures.push(cascadeEntry);
                }
            }

            if (operation) {
                for (var subjectIndex = 0; subjectIndex < operation.subjects.length; subjectIndex++) {
                    var finalSubjectCheck = _validateMortalitySubject(operation, operation.subjects[subjectIndex]);
                    if (!finalSubjectCheck.success) {
                        operation.skipped.push({
                            characterId: operation.subjects[subjectIndex].characterId,
                            year: year,
                            reason: finalSubjectCheck.reason
                        });
                        operation.status = 'partial';
                        operation.updatedAt = new Date().toISOString();
                        await _persistMortalityOperation();
                        var changedAtClose = _mortalityOperationResult(operation, false);
                        changedAtClose.success = false;
                        changedAtClose.code = 'MORTALITY_SUBJECT_CHANGED';
                        changedAtClose.reason = finalSubjectCheck.reason;
                        return changedAtClose;
                    }
                }
                operation.completedThroughYear = year;
                operation.status = 'running';
                operation.updatedAt = new Date().toISOString();
                if (!await _persistMortalityOperation()) {
                    operation.completedThroughYear = year - 1;
                    operation.status = 'partial';
                    var failedSave = _mortalityOperationResult(operation, false);
                    failedSave.success = false;
                    failedSave.code = 'MORTALITY_PROGRESS_SAVE_FAILED';
                    failedSave.reason = 'Mortality changes were made, but year progress could not be persisted. Retry this same operationId.';
                    return failedSave;
                }
            }
        }

        if (operation) {
            operation.status = 'completed';
            operation.updatedAt = new Date().toISOString();
            if (!await _persistMortalityOperation()) {
                operation.status = 'partial';
                var completionSave = _mortalityOperationResult(operation, false);
                completionSave.success = false;
                completionSave.code = 'MORTALITY_COMPLETION_SAVE_FAILED';
                completionSave.reason = 'The mortality work completed, but its completion marker could not be saved. Retry this same operationId.';
                return completionSave;
            }
            return _mortalityOperationResult(operation, false);
        }

        return {
            success: true,
            startYear: startYear,
            finalYear: finalYear,
            seed: deterministicSeed,
            deterministic: deterministicSeed !== null,
            yearsAdvanced: yearsAdvanced,
            deaths: localDeaths,
            deathCount: localDeaths.length,
            skipped: localSkipped,
            cascadeFailures: localCascadeFailures,
            settlementFailures: [],
            settlementsSkipped: true
        };
    }

    // =========================================================================
    // 11. PUBLIC DEATH COMMANDS
    // =========================================================================

    /**
     * Kills a specific character with explicit death data.
     *
     * Thin wrapper around CharacterCommands.markDeceased that:
     *   - passes the death year as referenceYear (so simulation-driven
     *     deaths from children-commands work correctly),
     *   - dispatches cross-domain consequences (family + relationship
     *     + rank + registered handlers, including the location domain's
     *     leader-term cleanup registered by location-commands.js),
     *   - logs the death event.
     *
     * THROW CONTRACT:
     *   A per-character failure (markDeceased returns
     *   { success: false }) is converted into a thrown Error. This is
     *   the opposite of advanceMortality, which absorbs the same
     *   failure into result.skipped. Rationale: killCharacter is an
     *   explicit "kill this one character" command; a caller asking
     *   it wants to know the outcome. advanceMortality is a simulation
     *   driver; a single bad character should not stop it.
     */
    function killCharacter(characterId, deathData) {
        if (!_hasId(characterId)) {
            return { success: false, reason: 'characterId is required.' };
        }
        if (!_isPlainObject(deathData)) {
            return { success: false, reason: 'deathData must be a plain object.' };
        }

        var character = CS.getLiveCharacterForMutation(characterId);
        if (!character) {
            return { success: false, reason: 'Character not found.' };
        }
        if (character.isDeceased === true) {
            return { success: false, reason: 'Character is already deceased.' };
        }

        var year = typeof deathData.deathYear === 'number'
            ? deathData.deathYear
            : window.getCurrentYear();

        var result = _markDeceasedWithReferenceYear(characterId, deathData, year);
        if (!result || result.success !== true) {
            return {
                success: false,
                reason: result && result.reason ? result.reason : 'markDeceased failed.'
            };
        }

        var cascadeResult = _dispatchDeathEffects(
            character,
            year,
            deathData.deathCause,
            deathData.deathCauseDetail,
            result.sourceEventId
        );
        if (!cascadeResult || cascadeResult.success !== true) {
            return {
                success: false,
                code: 'DEATH_CASCADE_PARTIAL_FAILURE',
                reason: 'Character was marked deceased, but one or more death consequences failed.',
                deathRecorded: true,
                deathResult: result,
                cascade: cascadeResult
            };
        }

        result.cascade = cascadeResult;
        return result;
    }

    function killCharacterRandomCause(characterId, options) {
        if (!_hasId(characterId)) {
            return { success: false, reason: 'characterId is required.' };
        }
        if (options === undefined || options === null) options = {};
        if (!_isPlainObject(options)) {
            return { success: false, reason: 'options must be a plain object.' };
        }

        var character = CS.getLiveCharacterForMutation(characterId);
        if (!character) {
            return { success: false, reason: 'Character not found.' };
        }
        if (character.isDeceased === true) {
            return { success: false, reason: 'Character is already deceased.' };
        }

        var year = typeof options.year === 'number'
            ? options.year
            : window.getCurrentYear();

        var age = MR.calculateAgeAtYear(character.birthYear, year);
        if (age === null) {
            return { success: false, reason: 'Character has no determinable age.' };
        }

        var random = _getRandomFn(options);
        var picked = MR.pickRandomCause(
            { age: age, gender: character.gender },
            random(),
            options.catalogue
        );
        if (!picked) {
            return { success: false, reason: 'No eligible death cause.' };
        }

        return killCharacter(characterId, {
            deathYear: year,
            deathCause: picked.cause,
            deathCauseDetail: picked.detail,
            deathNotes: typeof options.notes === 'string' ? options.notes : ''
        });
    }

    /**
     * Retries domain cleanup for a recorded death whose first cascade
     * returned partial failure. The legacy one-argument form targets the
     * character's current death. The operation-aware form accepts a dated
     * death year and operationId, so a failed historical cascade can still
     * be repaired after the character has subsequently resurrected.
     *
     * Cleanup handlers are required to be idempotent. This method does
     * not rewrite the death fact or emit a second death log entry.
     */
    function retryDeathCascade(characterId, deathYearOrOptions, operationId) {
        if (!_hasId(characterId)) {
            return { success: false, code: 'INVALID_CHARACTER_ID', reason: 'characterId is required.' };
        }
        var requestedDeathYear;
        var requestedSourceEventId = null;
        if (deathYearOrOptions && typeof deathYearOrOptions === 'object') {
            requestedDeathYear = deathYearOrOptions.deathYear;
            operationId = deathYearOrOptions.operationId;
            if (deathYearOrOptions.sourceEventId !== undefined
                && deathYearOrOptions.sourceEventId !== null
                && !_hasId(deathYearOrOptions.sourceEventId)) {
                return {
                    success: false,
                    code: 'INVALID_DEATH_SOURCE_EVENT_ID',
                    reason: 'sourceEventId must be a non-empty string when supplied.'
                };
            }
            requestedSourceEventId = deathYearOrOptions.sourceEventId || null;
        } else {
            requestedDeathYear = deathYearOrOptions;
        }
        if (requestedDeathYear !== undefined && requestedDeathYear !== null
            && (typeof requestedDeathYear !== 'number' || !Number.isFinite(requestedDeathYear)
                || !_isValidYear(requestedDeathYear))) {
            return { success: false, code: 'INVALID_DEATH_YEAR', reason: 'Requested deathYear must be a valid world year.' };
        }
        var character = CS.getLiveCharacterForMutation(characterId);
        if (!character) {
            return { success: false, code: 'CHARACTER_NOT_FOUND', reason: 'Character not found.' };
        }

        var deathYear = requestedDeathYear;
        var historicalOperationRetry = typeof operationId === 'string' && operationId.length > 0;
        var historicalSourceRetry = _hasId(requestedSourceEventId);
        if (historicalOperationRetry || historicalSourceRetry) {
            var events = Array.isArray(character.lifeEvents) ? character.lifeEvents : [];
            var matchingEvent = events.find(function(event) {
                if (!event || event.type !== 'death') return false;
                if (historicalOperationRetry && event.mortalityOperationId !== operationId) return false;
                if (historicalSourceRetry && event.sourceEventId !== requestedSourceEventId) return false;
                return deathYear === undefined || event.year === deathYear;
            });
            if (!matchingEvent) {
                return {
                    success: false,
                    code: historicalOperationRetry
                        ? 'DEATH_OPERATION_EVENT_NOT_FOUND'
                        : 'DEATH_SOURCE_EVENT_NOT_FOUND',
                    reason: historicalOperationRetry
                        ? 'No dated death fact matches this mortality operation.'
                        : 'No dated death fact matches this source event ID.'
                };
            }
            deathYear = matchingEvent.year;
        } else {
            if (character.isDeceased !== true) {
                return { success: false, code: 'CHARACTER_NOT_DECEASED', reason: 'Character must already be deceased.' };
            }
            deathYear = character.deathYear;
        }

        if (typeof deathYear !== 'number' || !Number.isFinite(deathYear)
            || !_isValidYear(deathYear)) {
            return { success: false, code: 'INVALID_DEATH_YEAR', reason: 'Death event has no valid deathYear.' };
        }

        var deathSourceEvent = null;
        if (Array.isArray(character.lifeEvents)) {
            for (var deathIndex = character.lifeEvents.length - 1; deathIndex >= 0; deathIndex--) {
                var candidateDeathEvent = character.lifeEvents[deathIndex];
                if (candidateDeathEvent && candidateDeathEvent.type === 'death'
                    && (historicalSourceRetry
                        ? candidateDeathEvent.sourceEventId === requestedSourceEventId
                        : (historicalOperationRetry
                            ? candidateDeathEvent.mortalityOperationId === operationId
                            : candidateDeathEvent.year === deathYear))) {
                    deathSourceEvent = candidateDeathEvent;
                    break;
                }
            }
        }
        var deathSourceEventId = deathSourceEvent && deathSourceEvent.sourceEventId
            ? deathSourceEvent.sourceEventId
            : 'death:' + characterId + ':legacy-' +
                (deathSourceEvent ? character.lifeEvents.indexOf(deathSourceEvent) : deathYear);
        var named = _notifyCrossDomainDeath(characterId, deathYear, deathSourceEventId);
        var registered = _invokeDeathHandlers(characterId, deathYear,
            deathSourceEvent && deathSourceEvent.sourceEventId ? deathSourceEvent.sourceEventId : null);
        var failures = (named.failures || []).slice();
        for (var i = 0; i < registered.length; i++) {
            if (registered[i].success !== true) {
                failures.push({
                    handler: 'registered:' + registered[i].handlerIndex,
                    code: registered[i].code,
                    reason: registered[i].reason
                });
            }
        }
        return {
            success: failures.length === 0,
            code: failures.length ? 'DEATH_CASCADE_PARTIAL_FAILURE' : 'DEATH_CASCADE_REPAIRED',
            characterId: characterId,
            deathYear: deathYear,
            operationId: historicalOperationRetry ? operationId : null,
            sourceEventId: deathSourceEventId,
            failures: failures,
            namedOutcomes: named.outcomes || [],
            registeredOutcomes: registered
        };
    }

    function triggerNaturalDeath(characterId, options) {
        if (!_hasId(characterId)) {
            return { success: false, reason: 'characterId is required.' };
        }
        if (options === undefined || options === null) options = {};

        var character = CS.getLiveCharacterForMutation(characterId);
        if (!character) {
            return { success: false, reason: 'Character not found.' };
        }

        var year = typeof options.year === 'number'
            ? options.year
            : window.getCurrentYear();

        var age = MR.calculateAgeAtYear(character.birthYear, year);
        if (age === null) {
            return { success: false, reason: 'Character has no determinable age.' };
        }

        var detail = age >= 60 ? 'Old age' : 'Natural causes';

        return killCharacter(characterId, {
            deathYear: year,
            deathCause: MR.DEATH_CAUSE.NATURAL,
            deathCauseDetail: detail,
            deathNotes: typeof options.notes === 'string' ? options.notes : ''
        });
    }

    function triggerAccidentalDeath(characterId, options) {
        if (!_hasId(characterId)) {
            return { success: false, reason: 'characterId is required.' };
        }
        if (options === undefined || options === null) options = {};
        if (!_isPlainObject(options)) {
            return { success: false, reason: 'options must be a plain object.' };
        }

        var defaults = [
            'Fell from a height',
            'Drowning',
            'Fire',
            'Hunting accident',
            'Crushed by falling object',
            'Animal attack',
            'Cart accident',
            'Building collapse'
        ];

        var year = typeof options.year === 'number'
            ? options.year
            : window.getCurrentYear();

        var detail;
        if (typeof options.accidentType === 'string' && options.accidentType.length > 0) {
            detail = options.accidentType;
        } else {
            var random = _getRandomFn(options);
            var idx = Math.floor(random() * defaults.length);
            if (idx < 0) idx = 0;
            if (idx >= defaults.length) idx = defaults.length - 1;
            detail = defaults[idx];
        }

        return killCharacter(characterId, {
            deathYear: year,
            deathCause: MR.DEATH_CAUSE.ACCIDENT,
            deathCauseDetail: detail,
            deathNotes: typeof options.notes === 'string' ? options.notes : ''
        });
    }

    // =========================================================================
    // 12. LIFESPAN ESTIMATION (DETERMINISTIC)
    // =========================================================================

    function predictLifespan(character) {
        if (!character || typeof character !== 'object') return null;

        var base = character.gender === 'female' ? 45 : 40;

        if (_hasId(character.activeRankId)
            && typeof window.getRankById === 'function') {
            var rank = window.getRankById(character.activeRankId);
            if (rank && typeof rank.priority === 'number') {
                if (rank.priority <= 2) base += 10;
                else if (rank.priority <= 3) base += 5;
            }
        }

        if (_hasId(character.id)) {
            var hash = 0;
            for (var i = 0; i < character.id.length; i++) {
                hash = (hash * 31 + character.id.charCodeAt(i)) | 0;
            }
            var offset = (hash % 21) - 10;
            base += offset;
        }

        if (base < 1) base = 1;
        if (base > 95) base = 95;
        return base;
    }

    function getExpectedRemainingYears(character) {
        if (!character || character.isDeceased === true) return null;
        var age = _ageOfProjection(character);
        if (age === null) return null;
        var predicted = predictLifespan(character);
        if (predicted === null) return null;
        return Math.max(0, predicted - age);
    }

    // =========================================================================
    // 13. EXPORTS
    // =========================================================================

    window.CharacterLifecycle = {
        getAgeAtYear: getAgeAtYear,
        getLifeStageAtYear: getLifeStageAtYear,
        getAgeGroupAtYear: getAgeGroupAtYear,
        isElderlyAtYear: isElderlyAtYear,
        groupCharactersByAgeGroupAtYear: groupCharactersByAgeGroupAtYear,
        getLifeStage: getLifeStage,
        getLifeStageName: getLifeStageName,
        getAgeGroup: getAgeGroup,
        getAllAgeGroups: getAllAgeGroups,
        getAgeGroupIndex: getAgeGroupIndex,
        isElderly: isElderly,
        groupCharactersByAgeGroup: groupCharactersByAgeGroup,

        advanceMortality: advanceMortality,
        previewMortality: previewMortality,

        killCharacter: killCharacter,
        retryDeathCascade: retryDeathCascade,
        killCharacterRandomCause: killCharacterRandomCause,
        triggerNaturalDeath: triggerNaturalDeath,
        triggerAccidentalDeath: triggerAccidentalDeath,

        predictLifespan: predictLifespan,
        getExpectedRemainingYears: getExpectedRemainingYears,

        // Phase 3.13: register a death handler. Exposed on the
        // CharacterLifecycle namespace AND on window (below) so a
        // caller can reach it either way.
        registerDeathHandler: registerDeathHandler
    };

    // Phase 3.13: expose registerDeathHandler on window so that
    // modules that load after this file (notably
    // relationship-integrations.js and location-commands.js) can
    // register without assuming the CharacterLifecycle namespace is
    // populated. Both paths are equivalent; the window global is the
    // one the registration blocks check for.
    window.registerDeathHandler = registerDeathHandler;

    // -------------------------------------------------------------------------
    // Flat-global aliases.
    //
    // Load-time consumers that read these names directly:
    //   - crime-commands.js:189     window.killCharacter
    //   - crime-bootstrap.js        window.killCharacter (via _verifyGlobals)
    //
    // The CharacterLifecycle namespace remains authoritative; these are
    // one-way compatibility aliases. See FLAT-GLOBAL ALIASES in the
    // header.
    // -------------------------------------------------------------------------
    window.killCharacter = killCharacter;
    window.killCharacterRandomCause = killCharacterRandomCause;
    window.triggerNaturalDeath = triggerNaturalDeath;
    window.triggerAccidentalDeath = triggerAccidentalDeath;
    window.advanceMortality = advanceMortality;

    if (typeof module !== 'undefined' && module.exports) {
        module.exports = window.CharacterLifecycle;
    }
})();
