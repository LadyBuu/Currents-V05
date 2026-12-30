/**
 * =============================================================================
 * STILL WATERS - DISASTER COMMANDS (disaster-commands.js)
 * =============================================================================
 *
 * LOCATION: js/core/disaster/disaster-commands.js
 *
 * PURPOSE:
 *   Orchestration layer for disaster workflows. Each command:
 *     1. validates inputs
 *     2. resolves context
 *     3. generates the disaster record
 *     4. records it via DisasterState
 *     5. applies effects (prosperity, crime, deaths, structural damage)
 *        through the owning domain's public command boundary
 *     6. commits the transaction
 *     7. returns a structured result
 *
 * RESULT CONTRACT:
 *   { success: true, data: {...} }
 *   { success: false, reason: string, code?: string }
 *
 *   Codes come from DisasterConstants.CODES. Foreign command failures
 *   propagate their own codes — this module does not invent a code for a
 *   domain it does not own.
 *
 * COMMIT TAIL (_commit):
 *   1. DisasterState.hydrateFromMasterData()  — rebuild indexes
 *   2. markDataDirty()                        — flag for next save
 *   3. DisasterState mutation methods         — in-process subscribers
 *   4. dispatchEvent(CustomEvent)             — cross-domain consumers
 *
 *   No saveMasterData inside a command. Persistence is
 *   DisasterCommands.persist(), called by the UI once per modal action.
 *
 * OWNERSHIP:
 *   - generateDisaster, triggerPlague, triggerFamine, triggerDisaster,
 *     simulateRandomDisaster
 *   - applyDisasterEffects orchestration
 *   - the persist boundary
 *
 * WHAT THIS MODULE DOES NOT DO:
 *   - It does not own disaster records. (DisasterState)
 *   - It does not apply structural damage directly. (DisasterDamage)
 *   - It does not compute statistics. (DisasterQueries)
 *   - It does not reach into another domain's private state. All cross-
 *     domain effects go through that domain's public command API.
 *   - It does not use a module-wide recursion guard.
 *
 * DEPENDENCIES (required, verified at load):
 *   - DisasterConstants, DisasterState, DisasterDamage
 *   - getCurrentYearSafe, generateId, markDataDirty
 *   - killCharacter, logEvent
 *   - getCharacterById, getCharacters
 *   - getPlaceById, getPlaces, getLocationPopulationCount
 *   - getAllSubLocationIds, getCurrentLocationId
 *   - chance, randomInt, pickRandom, pickWeighted
 *   - SettlementGovernmentCommands.recordDisasterImpact
 *   - SettlementFeatureCommands.demolishFeature
 *   - SettlementQueries.getSettlementData
 *
 * DEPENDENCIES (optional, shape-checked at load):
 *   - EducationCommands.demolishInstitution
 *   - IndustryCommands.demolishEnterprise
 *   - ResidenceSystem.demolishResidence
 *
 * ICON POLICY: No emojis. No icons.
 * =============================================================================
 */

(function() {
    'use strict';

    // =========================================================================
    // 0. LOAD-TIME DEPENDENCY RESOLUTION
    // =========================================================================

    var C = window.DisasterConstants;
    var State = window.DisasterState;
    var Damage = window.DisasterDamage;

    if (!C)     throw new Error('disaster-commands.js requires DisasterConstants');
    if (!State) throw new Error('disaster-commands.js requires DisasterState');
    if (!Damage) throw new Error('disaster-commands.js requires DisasterDamage');

    if (!C.CODES || !C.EVENTS) {
        throw new Error('disaster-commands.js requires DisasterConstants.CODES and .EVENTS');
    }

    if (typeof window.getCurrentYearSafe !== 'function') {
        throw new Error('disaster-commands.js requires getCurrentYearSafe');
    }
    if (typeof window.generateId !== 'function') {
        throw new Error('disaster-commands.js requires generateId');
    }
    if (typeof window.markDataDirty !== 'function') {
        throw new Error('disaster-commands.js requires markDataDirty');
    }
    if (typeof window.killCharacter !== 'function') {
        throw new Error('disaster-commands.js requires killCharacter');
    }
    if (typeof window.logEvent !== 'function') {
        throw new Error('disaster-commands.js requires logEvent');
    }
    if (typeof window.getCharacterById !== 'function') {
        throw new Error('disaster-commands.js requires getCharacterById');
    }
    if (typeof window.getCharacters !== 'function') {
        throw new Error('disaster-commands.js requires getCharacters');
    }
    if (typeof window.getPlaceById !== 'function') {
        throw new Error('disaster-commands.js requires getPlaceById');
    }
    if (typeof window.getPlaces !== 'function') {
        throw new Error('disaster-commands.js requires getPlaces');
    }
    if (typeof window.getLocationPopulationCount !== 'function') {
        throw new Error('disaster-commands.js requires getLocationPopulationCount');
    }
    if (typeof window.getAllSubLocationIds !== 'function') {
        throw new Error('disaster-commands.js requires getAllSubLocationIds');
    }
    if (typeof window.getCurrentLocationId !== 'function') {
        throw new Error('disaster-commands.js requires getCurrentLocationId');
    }
    if (typeof window.chance !== 'function') {
        throw new Error('disaster-commands.js requires chance');
    }
    if (typeof window.randomInt !== 'function') {
        throw new Error('disaster-commands.js requires randomInt');
    }
    if (typeof window.pickRandom !== 'function') {
        throw new Error('disaster-commands.js requires pickRandom');
    }
    if (typeof window.pickWeighted !== 'function') {
        throw new Error('disaster-commands.js requires pickWeighted');
    }
    // Legacy settlement mutators are optional. The current Settlement
    // domain exposes derived prosperity/crime queries but no equivalent
    // mutation commands. Missing effects are reported as partial failures
    // at runtime instead of preventing the entire Disaster module from booting.
    if (typeof window.SettlementQueries === 'undefined' ||
        typeof window.SettlementQueries.getSettlementData !== 'function') {
        throw new Error('disaster-commands.js requires SettlementQueries.getSettlementData');
    }
    if (typeof window.SettlementFeatureCommands === 'undefined' ||
        typeof window.SettlementFeatureCommands.demolishFeature !== 'function') {
        throw new Error('disaster-commands.js requires SettlementFeatureCommands.demolishFeature');
    }

    // =========================================================================
    // 1. HELPERS
    // =========================================================================

    function _now() { return window.getCurrentYearSafe(); }
    function _ok(data) { return { success: true, data: data }; }
    function _fail(reason, code) {
        return { success: false, reason: reason, code: code || null };
    }

    function _log(category, type, message, subjects, locationName) {
        window.logEvent(category, type, message, subjects || [], locationName);
    }

    // =========================================================================
    // 2. COMMIT TAIL
    // =========================================================================

    function _commit(eventName, payload) {
        State.hydrateFromMasterData(true);
        window.markDataDirty();
        // DisasterState mutation methods already publish through subscribe().
        // The command layer only emits the DOM event for cross-domain UI listeners.
        _dispatch(eventName, payload);
    }

    function _dispatch(eventName, detail) {
        if (typeof window.dispatchEvent !== 'function') return;
        if (typeof CustomEvent !== 'function') return;
        try {
            window.dispatchEvent(new CustomEvent(eventName, { detail: detail || null }));
        } catch (e) {
            if (typeof console !== 'undefined' && console.error) {
                console.error('disaster-commands.js: dispatch failed', eventName, e);
            }
        }
    }

    // =========================================================================
    // 3. PERSISTENCE BOUNDARY
    // =========================================================================

    function persist() {
        if (typeof window.saveMasterData !== 'function') {
            return _fail('saveMasterData unavailable', C.CODES.DAMAGE_FAILED);
        }
        try {
            var saved = window.saveMasterData();
            if (saved !== true) {
                var saveError = (typeof window.getLastSaveError === 'function')
                    ? window.getLastSaveError()
                    : null;
                var message = saveError && saveError.message
                    ? saveError.message
                    : (saved === false
                        ? 'saveMasterData returned false (save failed or another save is in progress).'
                        : 'saveMasterData did not confirm a successful save.');
                return _fail(message, C.CODES.DAMAGE_FAILED);
            }
            if (typeof window.invalidateAccessorCaches === 'function') {
                window.invalidateAccessorCaches();
            }
            return _ok(null);
        } catch (e) {
            return _fail(e.message || String(e), C.CODES.DAMAGE_FAILED);
        }
    }

    // =========================================================================
    // 4. LOCATION MODIFIER
    // =========================================================================

    function _matchesLocationKeywords(locationName, keywords) {
        if (!locationName || !Array.isArray(keywords)) return false;
        var lower = String(locationName).toLowerCase();
        for (var i = 0; i < keywords.length; i++) {
            if (lower.indexOf(keywords[i]) !== -1) return true;
        }
        return false;
    }

    function getDisasterLocationModifier(location, disasterType) {
        if (!location || !disasterType || !disasterType.locationModifiers) return 1.0;

        var modifier = 1.0;
        var locationName = location.displayName || '';

        for (var terrain in disasterType.locationModifiers) {
            if (!Object.prototype.hasOwnProperty.call(disasterType.locationModifiers, terrain)) continue;
            var mod = disasterType.locationModifiers[terrain];
            var keywords = C.getLocationKeywords(terrain);
            if (_matchesLocationKeywords(locationName, keywords)) {
                modifier *= mod;
            }
        }

        var bounds = C.LOCATION_MODIFIER_BOUNDS;
        return Math.min(bounds.max, Math.max(bounds.min, modifier));
    }

    // =========================================================================
    // 5. DESCRIPTION
    // =========================================================================

    function generateDisasterDescription(disasterType, location, severity, deaths) {
        if (!disasterType || !location) {
            return 'A disaster occurred.';
        }

        var severityText = 'moderate';
        var band = C.classifySeverity(severity);
        if (band === C.SEVERITY_BANDS.CRITICAL)     severityText = 'catastrophic';
        else if (band === C.SEVERITY_BANDS.HIGH)    severityText = 'severe';
        else if (band === C.SEVERITY_BANDS.MEDIUM)  severityText = 'major';
        else if (band === C.SEVERITY_BANDS.LOW)     severityText = 'minor';

        var baseDesc = disasterType.desc || 'A disaster struck';
        var locationName = location.displayName || 'Unknown Location';

        return baseDesc + ' in ' + locationName +
            '. A ' + severityText + ' event (severity: ' + severity + ') claiming ' + deaths + ' lives.';
    }

    // =========================================================================
    // 6. GENERATE DISASTER
    // =========================================================================
    //
    // Pure generation. Does not persist, does not apply effects. The
    // caller decides whether to record it (triggerDisaster / triggerPlague /
    // triggerFamine / simulateRandomDisaster all do).

    function generateDisaster(locationId, year, forcedType) {
        var location = window.getPlaceById(locationId);
        if (!location) {
            return _fail('Location not found', C.CODES.LOCATION_NOT_FOUND);
        }

        var disasterTypes = C.DISASTER_TYPES;
        if (!disasterTypes || disasterTypes.length === 0) {
            return _fail('No disaster types available', C.CODES.NO_DISASTER_TYPES);
        }

        var disasterType;

        if (forcedType) {
            disasterType = C.getDisasterTypeById(forcedType);
            if (!disasterType) {
                return _fail(
                    'Disaster type not found: ' + forcedType,
                    C.CODES.DISASTER_TYPE_NOT_FOUND
                );
            }
        } else {
            var weightedTypes = [];
            for (var i = 0; i < disasterTypes.length; i++) {
                var t = disasterTypes[i];
                var modifier = getDisasterLocationModifier(location, t);
                weightedTypes.push({
                    type: t,
                    weight: Math.floor(t.weight * modifier)
                });
            }
            var picked = window.pickWeighted(weightedTypes, function(item) { return item.weight; });
            disasterType = picked ? picked.type : disasterTypes[0];
        }

        var severity = window.randomInt(
            disasterType.severityRange[0],
            disasterType.severityRange[1]
        );
        var locationModifier = getDisasterLocationModifier(location, disasterType);
        severity = Math.min(
            disasterType.severityRange[1],
            Math.floor(severity * locationModifier)
        );

        // Everyone alive and living there in the disaster year.
        var disasterYear = (typeof year === 'number') ? year : _now();
        var population = _getCharactersAtLocation(locationId, disasterYear).filter(function(c) {
            return !(c.birthYear > disasterYear);
        }).length;

        var deathPercentage = severity / 100;
        if (disasterType.id === 'plague') {
            deathPercentage = Math.min(0.7, severity / 70);
        } else if (disasterType.id === 'famine') {
            deathPercentage = Math.min(0.5, severity / 50);
        } else if (disasterType.id === 'earthquake') {
            deathPercentage = Math.min(0.4, severity / 40);
        }
        var deaths = Math.floor(population * deathPercentage);

        var description = generateDisasterDescription(disasterType, location, severity, deaths);

        var severityBand = C.classifySeverity(severity);

        var record = {
            year: (typeof year === 'number') ? year : _now(),
            disasterType: disasterType.name,
            disasterId: disasterType.id,
            locationId: locationId,
            locationName: location.displayName,
            severity: severity,
            deaths: deaths,
            population: population,
            prosperityLoss: Math.floor(severity / 4),
            crimeIncrease: severity / 200,
            schoolsDestroyed: 0,
            description: description,
            actualDeaths: 0,
            metadata: {
                severityText: severityBand,
                locationModifier: locationModifier,
                forced: !!forcedType
            },
            structuralDamage: {
                featuresDestroyed: 0,
                schoolsDestroyed: 0,
                enterprisesDestroyed: 0,
                residencesDemolished: 0,
                householdsDestroyed: 0,
                totalLoss: 0,
                destructionList: {
                    features: [],
                    schools: [],
                    enterprises: [],
                    residences: [],
                    households: []
                }
            },
            featuresDestroyed: 0,
            enterprisesDestroyed: 0,
            residencesDemolished: 0,
            householdsDestroyed: 0,
            totalLoss: 0
        };

        return _ok(record);
    }

    // =========================================================================
    // 7. VICTIM COLLECTION
    // =========================================================================

    // Where a character lived in a given year: the latest move up to that
    // year, otherwise the birthplace (the same rules as current location).
    function _residenceIn(character, year) {
        return window.getCurrentLocationId({
            birthplaceId: character.birthplaceId,
            moves: (character.moves || []).filter(function(move) {
                return move && move.year <= year;
            })
        });
    }

    // A dated event after the disaster year proves the character survived
    // that year. Check every independently dated history source, not only
    // moves and biological births: a later marriage or job is equally strong
    // evidence and must not be retroactively exposed to an earlier disaster.
    function _survivedPast(character, year) {
        var moved = (character.moves || []).some(function(move) {
            return move && window.isValidYear(move.year) && move.year > year;
        });
        if (moved) return true;

        var employment = Array.isArray(character.employmentHistory)
            ? character.employmentHistory : [];
        for (var e = 0; e < employment.length; e++) {
            var startDate = employment[e] && employment[e].startDate;
            var employmentMatch = typeof startDate === 'string'
                ? /^(-?\d{4,})/.exec(startDate) : null;
            if (employmentMatch) {
                var employmentYear = parseInt(employmentMatch[1], 10);
                if (isFinite(employmentYear) && employmentYear > year) return true;
            }
        }

        if (window.RelationshipState && typeof window.RelationshipState.all === 'function') {
            var relationships = window.RelationshipState.all() || [];
            for (var r = 0; r < relationships.length; r++) {
                var relationship = relationships[r];
                if (!relationship || typeof relationship.startYear !== 'number' || !isFinite(relationship.startYear) || relationship.startYear <= year) continue;
                if (relationship.participantA === character.id ||
                    relationship.participantB === character.id) return true;
            }
        }

        if (!window.FamilyQueries) return false;
        return window.FamilyQueries.getChildren(character.id, {
            parentType: 'biological',
            includeEnded: true
        }).some(function(edge) {
            var child = window.getCharacterById(edge.childId);
            // Anyone but the mother may have died before a posthumous birth.
            var grace = edge.parentRole === 'mother' ? 0 : 1;
            return !!child && child.birthYear > year + grace;
        });
    }

    // Residents in that year. Includes people who have died since, and
    // people born later (callers report and exclude those).
    function _getCharactersAtLocation(locationId, year) {
        var allLocationIds = window.getAllSubLocationIds(locationId);
        if (!Array.isArray(allLocationIds) || allLocationIds.length === 0) {
            allLocationIds = [locationId];
        }
        var allSet = {};
        for (var i = 0; i < allLocationIds.length; i++) allSet[allLocationIds[i]] = true;

        var characters = window.getCharacters();
        var affected = [];
        for (var c = 0; c < characters.length; c++) {
            var char = characters[c];
            if (!char) continue;
            // Already dead before this year.
            if (char.isDeceased && !(char.deathYear >= year)) continue;
            // Match by ID: place names are not unique across the hierarchy.
            var charLocationId = _residenceIn(char, year);
            if (charLocationId && allSet[charLocationId]) {
                affected.push(char);
            }
        }
        return affected;
    }

    function _killVictims(victims, disaster) {
        var killed = 0;
        var subjects = [];
        var failures = [];
        var cascadeFailures = [];
        var skippedFutureBirths = [];
        var skippedUnknownBirthYear = [];
        var skippedLaterHistory = [];
        var eligible = [];

        // Never attempt to kill someone who has not yet been born in the
        // disaster year, or whose birth year cannot be verified.
        for (var vi = 0; vi < victims.length; vi++) {
            var candidate = victims[vi];
            if (!candidate || candidate.isDeceased) continue;
            if (typeof candidate.birthYear !== 'number' || !isFinite(candidate.birthYear)) {
                skippedUnknownBirthYear.push(candidate.id || null);
                continue;
            }
            if (candidate.birthYear > disaster.year) {
                skippedFutureBirths.push(candidate.id || null);
                continue;
            }
            if (_survivedPast(candidate, disaster.year)) {
                skippedLaterHistory.push(candidate.id || null);
                continue;
            }
            eligible.push(candidate);
        }

        // disaster.deaths is a population-level estimate. Convert it to
        // the corresponding share of character records at this location;
        // it must not mean "kill every character in the location".
        var population = typeof disaster.population === 'number' && disaster.population > 0
            ? disaster.population
            : 0;
        var estimatedDeaths = typeof disaster.deaths === 'number'
            ? Math.max(0, disaster.deaths)
            : 0;
        var targetCount = population > 0
            ? Math.round(eligible.length * Math.min(1, estimatedDeaths / population))
            : 0;
        targetCount = Math.min(eligible.length, Math.max(0, targetCount));

        // Randomly select only the estimated number of victims.
        var pool = eligible.slice();
        var selected = [];
        while (selected.length < targetCount && pool.length) {
            var picked = window.pickRandom(pool);
            var pickedIndex = pool.indexOf(picked);
            if (pickedIndex < 0) break;
            selected.push(picked);
            pool.splice(pickedIndex, 1);
        }

        for (var i = 0; i < selected.length; i++) {
            var char = selected[i];
            if (!char || char.isDeceased) continue;

            // CharacterLifecycle.killCharacter accepts (characterId, deathData).
            // Its cause vocabulary is closed: plague/famine are disease;
            // other disasters are accidental deaths with the disaster named
            // in the free-text detail.
            var deathCause = (disaster.disasterId === 'plague' ||
                disaster.disasterId === 'famine') ? 'disease' : 'accident';
            var detail = String(disaster.disasterType || 'Disaster');
            var deathData = {
                deathYear: disaster.year,
                deathCause: deathCause,
                deathCauseDetail: detail,
                deathNotes: 'Disaster ID: ' + (disaster.id || 'unrecorded') +
                    '; disaster type: ' + detail
            };

            var result;
            try {
                result = window.killCharacter(char.id, deathData);
            } catch (e) {
                failures.push({
                    characterId: char.id || null,
                    reason: e && e.message ? e.message : String(e)
                });
                if (typeof console !== 'undefined' && console.error) {
                    console.error(
                        'disaster-commands.js: killCharacter threw for ' +
                        (char.id || '?') + ': ' +
                        (e && e.message ? e.message : String(e))
                    );
                }
                continue;
            }

            // A failed death cascade does not undo the death record.
            // Count the victim as dead when CharacterLifecycle explicitly
            // confirms deathRecorded, while preserving the cleanup failure.
            if (result && result.success === true) {
                killed++;
                subjects.push(char);
            } else if (result && result.deathRecorded === true) {
                killed++;
                subjects.push(char);
                cascadeFailures.push({
                    characterId: char.id || null,
                    code: result.code || 'DEATH_CASCADE_PARTIAL_FAILURE',
                    reason: result.reason || 'Death was recorded but cleanup was incomplete.',
                    cascade: result.cascade || null
                });
            } else {
                failures.push({
                    characterId: char.id || null,
                    code: result && result.code ? result.code : null,
                    reason: (result && (result.reason || result.error)) ||
                        'Character death was not recorded.'
                });
                if (typeof console !== 'undefined' && console.error) {
                    console.error(
                        'disaster-commands.js: killCharacter failed for ' +
                        (char.id || '?') + ': ' +
                        ((result && (result.reason || result.error)) || 'unknown')
                    );
                }
            }
        }
        return {
            killed: killed,
            subjects: subjects,
            failures: failures,
            cascadeFailures: cascadeFailures,
            skippedFutureBirths: skippedFutureBirths,
            skippedLaterHistory: skippedLaterHistory,
            skippedUnknownBirthYear: skippedUnknownBirthYear,
            eligibleVictims: eligible.length,
            targetVictims: targetCount
        };
    }

    // =========================================================================
    // 8. EFFECTS: SETTLEMENT
    // =========================================================================

    function applyDisasterSettlementEffects(locationId, disaster) {
        var prosperityLoss = (typeof disaster.prosperityLoss === 'number') ? disaster.prosperityLoss : 0;
        var crimeIncrease = (typeof disaster.crimeIncrease === 'number') ? disaster.crimeIncrease : 0;
        var commands = window.SettlementGovernmentCommands;
        if (!commands || typeof commands.recordDisasterImpact !== 'function') {
            return { prosperityLoss: 0, crimeIncrease: 0, failure: {
                system: 'settlement-disaster-impact',
                reason: 'SettlementGovernmentCommands.recordDisasterImpact is unavailable.'
            }};
        }

        var result;
        try {
            result = commands.recordDisasterImpact(locationId, {
                disasterId: disaster.id,
                year: disaster.year,
                disasterType: disaster.disasterType,
                prosperityLoss: prosperityLoss,
                crimeIncrease: crimeIncrease
            });
        } catch (e) {
            return { prosperityLoss: 0, crimeIncrease: 0, failure: {
                system: 'settlement-disaster-impact',
                reason: e && e.message ? e.message : String(e)
            }};
        }
        if (!result || result.success !== true) {
            return { prosperityLoss: 0, crimeIncrease: 0, failure: {
                system: 'settlement-disaster-impact',
                reason: (result && (result.reason || result.details && result.details.reason)) ||
                    'Settlement rejected the disaster impact.',
                code: result && result.code || null
            }};
        }

        _log('disaster', 'Settlement Impact',
            disaster.locationName + ' prosperity decreased by ' + prosperityLoss +
            ' and crime increased by ' + Math.round(crimeIncrease * 100) +
            '% due to ' + disaster.disasterType,
            [], disaster.locationName);
        return { prosperityLoss: prosperityLoss, crimeIncrease: crimeIncrease, failure: null };
    }

    // =========================================================================
    // 9. EFFECTS: ORCHESTRATION
    // =========================================================================

    function applyDisasterEffects(locationId, disaster, options) {
        options = options || {};
        var location = window.getPlaceById(locationId);
        if (!location) {
            return _fail('Location not found', C.CODES.LOCATION_NOT_FOUND);
        }

        var results = {
            success: true,
            locationId: locationId,
            disasterId: disaster.id || null,
            year: disaster.year,
            prosperityLoss: 0,
            crimeIncrease: 0,
            victimsKilled: 0,
            victimDeathFailures: [],
            deathCascadeFailures: [],
            skippedFutureBirths: [],
            skippedLaterHistory: [],
            skippedUnknownBirthYear: [],
            eligibleVictims: 0,
            targetVictims: 0,
            structuralDamage: null,
            failures: []
        };

        // 1. Settlement prosperity + crime. Independent effects continue
        // even if another subsystem reports a failure.
        var settlementImpact = applyDisasterSettlementEffects(locationId, disaster);
        results.prosperityLoss = settlementImpact.prosperityLoss;
        results.crimeIncrease = settlementImpact.crimeIncrease;
        if (settlementImpact.failure) results.failures.push(settlementImpact.failure);

        // 2. Character deaths.
        try {
            var victims = _getCharactersAtLocation(locationId, disaster.year);
            var killResult = _killVictims(victims, disaster);
            results.victimsKilled = killResult.killed;
            if (disaster.id) {
                var countUpdate = State.updateDisaster(disaster.id, {
                    actualDeaths: killResult.killed
                });
                if (!countUpdate || countUpdate.success !== true) {
                    results.failures.push({
                        system: 'disaster-state',
                        reason: 'Could not record the character death count.'
                    });
                }
            }
            results.victimDeathFailures = killResult.failures;
            results.deathCascadeFailures = killResult.cascadeFailures;
            results.skippedFutureBirths = killResult.skippedFutureBirths;
            results.skippedLaterHistory = killResult.skippedLaterHistory;
            results.skippedUnknownBirthYear = killResult.skippedUnknownBirthYear;
            results.eligibleVictims = killResult.eligibleVictims;
            results.targetVictims = killResult.targetVictims;
            for (var vf = 0; vf < killResult.failures.length; vf++) {
                results.failures.push({
                    system: 'character-death',
                    characterId: killResult.failures[vf].characterId,
                    reason: killResult.failures[vf].reason
                });
            }
            for (var cf = 0; cf < killResult.cascadeFailures.length; cf++) {
                results.failures.push({
                    system: 'character-death-cascade',
                    characterId: killResult.cascadeFailures[cf].characterId,
                    reason: killResult.cascadeFailures[cf].reason,
                    code: killResult.cascadeFailures[cf].code
                });
            }
            if (killResult.killed > 0) {
                _log('disaster', 'Death Impact',
                    killResult.killed + ' character(s) died in ' +
                    disaster.locationName + ' due to ' + disaster.disasterType,
                    killResult.subjects, disaster.locationName);
            }
        } catch (e) {
            results.failures.push({
                system: 'character-death',
                reason: e && e.message ? e.message : String(e)
            });
            if (typeof console !== 'undefined' && console.error) {
                console.error('disaster-commands.js: victim collection threw', e);
            }
        }

        // 3. Structural damage via the coordinator.
        if (options.applyStructuralDamage === false) {
            results.structuralDamage = {
                skipped: true,
                reason: 'Structural damage disabled by the disaster configuration.'
            };
        } else if (typeof window.DisasterDamage !== 'undefined' &&
            typeof window.DisasterDamage.applyStructuralDamage === 'function') {
            try {
                var damageResult = window.DisasterDamage.applyStructuralDamage(
                    locationId,
                    disaster,
                    {}
                );
                if (damageResult && damageResult.success === true &&
                    damageResult.data && typeof damageResult.data === 'object') {
                    // DisasterDamage follows the standard command contract:
                    // its report is nested under data, not on the wrapper.
                    var damageReport = damageResult.data;
                    results.structuralDamage = damageReport;
                    if (Array.isArray(damageReport.errors)) {
                        for (var de = 0; de < damageReport.errors.length; de++) {
                            var damageError = damageReport.errors[de];
                            results.failures.push({
                                system: damageError.system || 'structural-damage',
                                reason: damageError.reason || 'Structural damage operation failed.',
                                subject: damageError.feature || damageError.school ||
                                    damageError.enterprise || damageError.residence ||
                                    damageError.household || null
                            });
                        }
                    }

                    var updates = {
                        structuralDamage: {
                            featuresDestroyed:    (damageReport.featuresDestroyed    || []).length,
                            schoolsDestroyed:     (damageReport.schoolsDestroyed     || []).length,
                            enterprisesDestroyed: (damageReport.enterprisesDestroyed || []).length,
                            residencesDemolished: (damageReport.residencesDemolished || []).length,
                            householdsDestroyed:  (damageReport.householdsDestroyed  || []).length,
                            totalLoss: (damageReport.totalLoss || 0),
                            destructionList: {
                                features:    damageReport.featuresDestroyed    || [],
                                schools:     damageReport.schoolsDestroyed     || [],
                                enterprises: damageReport.enterprisesDestroyed || [],
                                residences:  damageReport.residencesDemolished || [],
                                households:  damageReport.householdsDestroyed  || []
                            }
                        }
                    };
                    if (disaster.id) {
                        var updateResult = State.updateDisaster(disaster.id, updates);
                        if (!updateResult || updateResult.success !== true) {
                            throw new Error(
                                'Failed to update disaster structural-damage summary: ' +
                                ((updateResult && updateResult.reason) || 'unknown')
                            );
                        }
                    }
                } else if (damageResult && damageResult.success === true) {
                    throw new Error('Structural-damage command returned success without a report.');
                } else {
                    results.structuralDamage = damageResult || null;
                    results.failures.push({
                        system: 'structural-damage',
                        reason: (damageResult && (damageResult.reason || damageResult.error)) ||
                            'Structural-damage command did not confirm success.'
                    });
                }
            } catch (e) {
                results.failures.push({
                    system: 'structural-damage',
                    reason: e && e.message ? e.message : String(e)
                });
                if (typeof console !== 'undefined' && console.error) {
                    console.error('disaster-commands.js: applyStructuralDamage threw', e);
                }
            }
        } else {
            results.failures.push({
                system: 'structural-damage',
                reason: 'DisasterDamage.applyStructuralDamage is unavailable.'
            });
        }

        results.success = results.failures.length === 0;
        if (!results.success) {
            return {
                success: false,
                reason: 'Disaster effects were only partially applied.',
                code: C.CODES.DAMAGE_FAILED,
                data: results
            };
        }
        return _ok(results);
    }

    // =========================================================================
    // 10. CONVENIENCE WRAPPERS
    // =========================================================================
    //
    // Each wrapper: generate → record → apply effects (optional) → commit
    // → return. If generation or recording fails, we return early without
    // applying effects. If applying effects fails partway, we return a
    // structured failure with the code from the failing step.

    function _triggerInternal(locationId, disasterTypeId, year, options) {
        options = options || {};
        var resolvedYear = (typeof year === 'number') ? year : _now();

        var genResult;
        if (options.generatedRecord && options.generatedRecord.locationId === locationId
            && options.generatedRecord.year === resolvedYear) {
            genResult = _ok(options.generatedRecord);
        } else {
            genResult = generateDisaster(locationId, resolvedYear, disasterTypeId);
        }
        if (!genResult.success) return genResult;
        var record = genResult.data;

        // Explicit custom consequences override generated estimates before
        // the record is stored and before any effects are applied.
        if (options.customEffects && typeof options.customEffects === 'object') {
            var custom = options.customEffects;
            ['deaths', 'prosperityLoss', 'crimeIncrease'].forEach(function(key) {
                if (typeof custom[key] === 'number' && isFinite(custom[key]) && custom[key] >= 0) {
                    record[key] = custom[key];
                }
            });
            if (typeof custom.applyStructuralDamage === 'boolean') {
                record.applyStructuralDamage = custom.applyStructuralDamage;
            }
            record.metadata = record.metadata || {};
            record.metadata.effectsMode = 'custom';

            // The narrative must quote the same toll as the record.
            record.description = generateDisasterDescription(
                C.getDisasterTypeById(record.disasterId),
                window.getPlaceById(locationId),
                record.severity,
                record.deaths
            );
        }

        var addResult = State.addDisaster(record);
        if (!addResult.success) {
            return _fail(
                'Failed to record disaster: ' + addResult.reason,
                addResult.code || C.CODES.VALIDATION
            );
        }
        var stored = addResult.data;

        var applyResult = null;
        if (options.applyEffects !== false) {
            applyResult = applyDisasterEffects(locationId, stored, {
                applyStructuralDamage: options.customEffects &&
                    options.customEffects.applyStructuralDamage === false ? false : true
            });
            if (!applyResult.success) {
                // The disaster itself is already recorded and some effects may
                // already have happened. Preserve the record in the failure
                // payload so the UI can persist it and explain the partial result.
                applyResult.data = applyResult.data || {};
                applyResult.data.disaster = stored;
                applyResult.data.effectsApplied = true;
                var failureUpdate = State.updateDisaster(stored.id, {
                    effectsStatus: 'partial',
                    effectFailures: (applyResult.data.failures || []).slice()
                });
                if (!failureUpdate || failureUpdate.success !== true) {
                    applyResult.data.failures = applyResult.data.failures || [];
                    applyResult.data.failures.push({
                        system: 'disaster-state',
                        reason: 'Could not save the partial-effects status to the disaster record: ' +
                            ((failureUpdate && failureUpdate.reason) || 'unknown')
                    });
                } else {
                    applyResult.data.disaster = failureUpdate.data;
                }
                _commit(C.EVENTS.DISASTER_ADDED, {
                    disasterId: stored.id,
                    locationId: locationId,
                    effectsFailed: true,
                    failureCount: (applyResult.data.failures || []).length
                });
                return applyResult;
            }
        }

        _commit(C.EVENTS.DISASTER_ADDED, {
            disasterId: stored.id,
            locationId: locationId,
            disasterType: stored.disasterType,
            severity: stored.severity
        });

        return _ok({
            disaster: stored,
            prosperityLoss: applyResult ? applyResult.data.prosperityLoss : 0,
            crimeIncrease: applyResult ? applyResult.data.crimeIncrease : 0,
            victimsKilled: applyResult ? applyResult.data.victimsKilled : 0,
            structuralDamage: applyResult ? applyResult.data.structuralDamage : null
        });
    }

    function previewDisaster(locationId, disasterTypeId, year) {
        var generated = generateDisaster(locationId, year, disasterTypeId);
        if (!generated.success) return generated;
        var disaster = generated.data;
        var residents = _getCharactersAtLocation(locationId, disaster.year);
        var eligible = 0;
        var futureBorn = 0;
        var unknownBirthYear = 0;
        var laterHistory = 0;
        residents.forEach(function(character) {
            if (!character || character.isDeceased) return;
            if (typeof character.birthYear !== 'number' || !isFinite(character.birthYear)) {
                unknownBirthYear++;
            } else if (character.birthYear > disaster.year) {
                futureBorn++;
            } else if (_survivedPast(character, disaster.year)) {
                laterHistory++;
            } else {
                eligible++;
            }
        });
        var population = disaster.population > 0 ? disaster.population : 0;
        var expectedVictims = population > 0
            ? Math.round(eligible * Math.min(1, Math.max(0, disaster.deaths) / population))
            : 0;
        return _ok({
            disaster: disaster,
            residentCount: residents.length,
            eligibleVictims: eligible,
            expectedCharacterDeaths: expectedVictims,
            futureBornExcluded: futureBorn,
            unknownBirthYearExcluded: unknownBirthYear,
            laterHistoryExcluded: laterHistory,
            structuralDamageChance: window.DisasterDamage &&
                typeof window.DisasterDamage._calculateDestructionChance === 'function'
                ? window.DisasterDamage._calculateDestructionChance(disaster.severity)
                : null
        });
    }

    function triggerPlague(locationId, year, options) {
        return _triggerInternal(locationId, 'plague', year, options);
    }

    function triggerFamine(locationId, year, options) {
        return _triggerInternal(locationId, 'famine', year, options);
    }

    function triggerDisaster(locationId, disasterType, year, options) {
        return _triggerInternal(locationId, disasterType, year, options);
    }

    // =========================================================================
    // 11. RANDOM SIMULATION
    // =========================================================================

    function simulateRandomDisaster(year, baseChance) {
        var resolvedYear = (typeof year === 'number') ? year : _now();
        var chanceRate = (typeof baseChance === 'number' && baseChance >= 0)
            ? baseChance
            : C.DEFAULT_RANDOM_DISASTER_CHANCE;

        if (!window.chance(chanceRate)) {
            return _ok({ disaster: null, reason: 'no-disaster' });
        }

        var places = window.getPlaces();
        var populated = [];
        for (var i = 0; i < places.length; i++) {
            if (!places[i] || !places[i].id) continue;
            var pop = window.getLocationPopulationCount(places[i].id);
            if (typeof pop === 'number' && pop > 0) {
                populated.push({ place: places[i], population: pop });
            }
        }

        if (populated.length === 0) {
            return _fail('No populated locations available', C.CODES.NO_POPULATED_LOCATIONS);
        }

        var selected = window.pickWeighted(populated, function(item) {
            return item.population;
        });
        if (!selected) {
            return _fail('No populated locations available', C.CODES.NO_POPULATED_LOCATIONS);
        }

        return triggerDisaster(selected.place.id, null, resolvedYear, { applyEffects: true });
    }

    // =========================================================================
    // 12. EXPORTS
    // =========================================================================

    window.DisasterCommands = {
        // Generation (does not persist, does not apply effects)
        generateDisaster: generateDisaster,
        previewDisaster: previewDisaster,
        generateDisasterDescription: generateDisasterDescription,
        getDisasterLocationModifier: getDisasterLocationModifier,

        // Effect application (public so callers can re-apply or inspect)
        applyDisasterEffects: applyDisasterEffects,
        applyDisasterSettlementEffects: applyDisasterSettlementEffects,

        // Workflows (generate + record + apply + commit)
        triggerPlague: triggerPlague,
        triggerFamine: triggerFamine,
        triggerDisaster: triggerDisaster,

        // Random simulation
        simulateRandomDisaster: simulateRandomDisaster,

        // Persistence
        persist: persist
    };

    window._disasterCommands = window.DisasterCommands;

    if (typeof module !== 'undefined' && module.exports) {
        module.exports = window.DisasterCommands;
    }

})();
