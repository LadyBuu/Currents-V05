/**
 * =============================================================================
 * STILL WATERS - HOUSEHOLD QUERIES (js/households/household-queries.js)
 * =============================================================================
 *
 * LOCATION: js/households/household-queries.js
 *
 * PURPOSE
 * -------
 * Semantic read API for household data. Returns defensive snapshots.
 *
 * CONVERGED PATTERN NOTES
 * -----------------------
 *   - No mutations. No _processing guard.
 *   - Required dependencies fail loudly (throw at load).
 *   - Optional dependencies are checked at call time; if a query
 *     fundamentally cannot be answered without an optional dep (e.g.
 *     enterprise summaries without IndustryQueries), and the household
 *     actually has enterprises, we throw. If the household has no
 *     enterprises, we return [] — because empty is legitimate.
 *   - Public reads never expose live canonical records.
 *   - Historical queries accept explicit referenceYear.
 *
 * DELEGATION
 * ----------
 *   Status computation          → HouseholdRules.calculateHouseholdStatus
 *   Demographic aggregation     → HouseholdRules.calculateDemographics
 *   Heir filtering              → HouseholdRules.filterEligibleHeirs
 *
 *   These rules are pure and tested independently. This module projects
 *   household records into the fact shape the rules take, then returns
 *   the rules' output. It does NOT reimplement the rules.
 *
 * WHAT IS SNAPSHOTTED
 * -------------------
 *   getHousehold               → flat projection (no members array)
 *   getAllHouseholds            → [flat projection]
 *   getHouseholdMembers         → [{member, character snapshot, age, ...}]
 *   getHouseholdDetails         → composite { household, status, members,
 *                                              head, demographics,
 *                                              departments, residence,
 *                                              enterprises, enterpriseStats }
 *   getHouseholdSnapshot        → temporal projection at referenceYear
 *   getCharacterHouseholdSnapshot → temporal projection for a character
 *
 * DEPENDENCIES (required)
 * -----------------------
 *   - household-state.js:   HouseholdState
 *   - household-rules.js:   HouseholdRules
 *   - accessors.js:         getCharacterById, getCharacters
 *   - time.js:              getCurrentYear, calculateAge
 *   - family-queries.js:    FamilyQueries (heir discovery, edge reads)
 *
 * DEPENDENCIES (optional)
 * -----------------------
 *   - IndustryState            (getHouseholdEnterprises)
 *   - IndustryQueries          (getHouseholdEnterpriseSummaries)
 *
 * ICON POLICY: No emojis. No icons.
 *
 * =============================================================================
 */

(function() {
    'use strict';

    // =========================================================================
    // 1. LOAD-TIME DEPENDENCY VERIFICATION
    // =========================================================================

    function _requireFunction(name, fn) {
        if (typeof fn !== 'function') {
            throw new Error('HouseholdQueries: ' + name + ' is required');
        }
        return fn;
    }

    function _requireObject(name, obj) {
        if (typeof obj === 'undefined' || obj === null) {
            throw new Error('HouseholdQueries: ' + name + ' is required');
        }
        return obj;
    }

    var _state = _requireObject('HouseholdState', window.HouseholdState);
    if (!_state._internal ||
        typeof _state._internal.getHouseholdRecord !== 'function' ||
        typeof _state._internal.getAllHouseholdRecords !== 'function' ||
        typeof _state._internal.getPositionRecord !== 'function' ||
        typeof _state._internal.getAllPositionRecords !== 'function' ||
        typeof _state._internal.getAssignmentRecord !== 'function' ||
        typeof _state._internal.getAllAssignmentRecords !== 'function') {
        throw new Error(
            'HouseholdQueries: HouseholdState._internal is missing required methods'
        );
    }
    var _internal = _state._internal;

    var _rules = _requireObject('HouseholdRules', window.HouseholdRules);
    _requireFunction('HouseholdRules.calculateHouseholdStatus',
        _rules.calculateHouseholdStatus);
    _requireFunction('HouseholdRules.calculateDemographics',
        _rules.calculateDemographics);
    _requireFunction('HouseholdRules.filterEligibleHeirs',
        _rules.filterEligibleHeirs);

    var _getCharacterById = _requireFunction('getCharacterById',
        window.getCharacterById);
    var _getCharacters = _requireFunction('getCharacters',
        window.getCharacters);
    var _getCurrentYear = _requireFunction('getCurrentYear',
        window.getCurrentYear);
    var _calculateAge = _requireFunction('calculateAge',
        window.calculateAge);

    var _fq = _requireObject('FamilyQueries', window.FamilyQueries);
    _requireFunction('FamilyQueries.getChildIds', _fq.getChildIds);
    _requireFunction('FamilyQueries.getBiologicalChildIds',
        _fq.getBiologicalChildIds);
    _requireFunction('FamilyQueries.getParents', _fq.getParents);
    _requireFunction('FamilyQueries.getParentsByRole', _fq.getParentsByRole);
    _requireFunction('FamilyQueries.getBiologicalParentIds',
        _fq.getBiologicalParentIds);

    // Optional deps — checked at call time.
    function _industryState() {
        return typeof window.IndustryState !== 'undefined'
            ? window.IndustryState
            : null;
    }
    function _industryQueries() {
        return typeof window.IndustryQueries !== 'undefined'
            ? window.IndustryQueries
            : null;
    }

    // =========================================================================
    // 2. CHARACTER SNAPSHOT HELPERS
    // =========================================================================

    function _snapshotCharacter(character) {
        if (!character) return null;
        return {
            id: character.id,
            name: character.name || '',
            surname: character.surname || '',
            displayName: (character.name || '') +
                (character.surname ? ' ' + character.surname : ''),
            gender: character.gender || null,
            birthYear: character.birthYear !== undefined
                ? character.birthYear : null,
            deathYear: character.deathYear !== undefined
                ? character.deathYear : null,
            isDeceased: character.isDeceased === true,
            professions: Array.isArray(character.professions)
                ? character.professions.map(function(p) {
                    return {
                        id: p.id,
                        name: p.name || null,
                        skillLevel: p.skillLevel !== undefined
                            ? p.skillLevel : null
                    };
                })
                : []
        };
    }

    function _membershipValueAtYear(events, referenceYear, valueKey, fallback) {
        if (!Array.isArray(events) || events.length === 0) return fallback;
        var latest = null;
        events.forEach(function (event) {
            if (!event || typeof event.year !== 'number' || event.year > referenceYear) return;
            if (!latest || event.year > latest.year
                || (event.year === latest.year
                    && (Number(event.sequence) || 0) >= (Number(latest.sequence) || 0))) {
                latest = event;
            }
        });
        return latest ? latest[valueKey] : null;
    }

    function _ageAt(character, referenceYear) {
        if (!character) return null;
        if (character.birthYear === undefined || character.birthYear === null) {
            return null;
        }
        var year = (referenceYear !== null && referenceYear !== undefined)
            ? referenceYear
            : _getCurrentYear();
        var age = _calculateAge(
            character.birthYear,
            character.isDeceased === true,
            character.deathYear,
            year
        );
        return age;
    }

    function _resolveReferenceYear(options) {
        options = options || {};
        if (options.referenceYear === undefined
            || options.referenceYear === null) {
            return null;
        }
        return options.referenceYear;
    }

    function _lookupCharacter(id) {
        if (!id) return null;
        try {
            return _getCharacterById(id);
        } catch (e) {
            return null;
        }
    }

    // =========================================================================
    // 3. HOUSEHOLD STATUS PROJECTION
    // =========================================================================
    //
    // Computes status via HouseholdRules.calculateHouseholdStatus. The
    // per-household member walk happens here because the rules take
    // pre-counted facts; they do not read state.

    function _computeStatusFacts(household) {
        var persisted = household.status || null;
        var livingCount = 0;
        var deceasedCount = 0;
        var missingCount = 0;
        var totalMembers = Array.isArray(household.members)
            ? household.members.length
            : 0;

        if (Array.isArray(household.members)) {
            for (var i = 0; i < household.members.length; i++) {
                var member = household.members[i];
                var character = _lookupCharacter(member.characterId);
                if (!character) {
                    missingCount++;
                } else if (character.isDeceased) {
                    deceasedCount++;
                } else {
                    livingCount++;
                }
            }
        }

        var status = _rules.calculateHouseholdStatus(
            {
                livingCount: livingCount,
                deceasedCount: deceasedCount,
                missingCount: missingCount,
                totalMembers: totalMembers
            },
            persisted
        );

        return {
            status: status,
            persistedStatus: persisted,
            livingCount: livingCount,
            deceasedCount: deceasedCount,
            missingCount: missingCount,
            totalMembers: totalMembers,
            isEmpty: totalMembers === 0,
            isVacant: livingCount === 0 && totalMembers > 0,
            isDeclining: livingCount > 0 && totalMembers > 3
                && (livingCount / totalMembers) <= 0.5
        };
    }

    function _emptyStatus() {
        return {
            exists: false,
            status: 'unknown',
            livingCount: 0,
            deceasedCount: 0,
            missingCount: 0,
            totalMembers: 0,
            isEmpty: true,
            isVacant: false,
            isDeclining: false,
            persistedStatus: null
        };
    }


    function getHouseholdStatusAtYear(householdId, referenceYear) {
        var household = _internal.getHouseholdRecord(householdId);
        if (!household || typeof referenceYear !== 'number' || !isFinite(referenceYear)
            || Math.floor(referenceYear) !== referenceYear) return _emptyStatus();
        var members = getHouseholdMembersAtYear(householdId, referenceYear);
        var livingCount = 0, deceasedCount = 0, missingCount = 0;
        members.forEach(function (member) {
            if (member.isMissing) missingCount++;
            else if (member.isDeceased) deceasedCount++;
            else livingCount++;
        });
        var totalMembers = members.length;
        var status = _rules.calculateHouseholdStatus({
            livingCount: livingCount,
            deceasedCount: deceasedCount,
            missingCount: missingCount,
            totalMembers: totalMembers
        }, null);
        return {
            exists: true,
            status: status,
            persistedStatus: null,
            livingCount: livingCount,
            deceasedCount: deceasedCount,
            missingCount: missingCount,
            totalMembers: totalMembers,
            isEmpty: totalMembers === 0,
            isVacant: livingCount === 0 && totalMembers > 0,
            isDeclining: livingCount > 0 && totalMembers > 3 && (livingCount / totalMembers) <= 0.5,
            snapshotYear: referenceYear
        };
    }

    function getHouseholdHeadAtYear(householdId, referenceYear) {
        var members = getHouseholdMembersAtYear(householdId, referenceYear);
        for (var i = 0; i < members.length; i++) {
            if (members[i].isHead) return members[i];
        }
        return null;
    }

    function getHouseholdStatus(householdId) {
        var household = _internal.getHouseholdRecord(householdId);
        if (!household) return _emptyStatus();

        var facts = _computeStatusFacts(household);
        facts.exists = true;
        return facts;
    }

    /**
     * Batch status lookup. Returns a Map keyed by household id.
     * Used by household-ui-list.js to avoid O(n²) status recomputation.
     *
     * @param {Array<string>} [householdIds] - when omitted, computes for
     *   every household in the collection.
     * @returns {Map<string, Object>}
     */
    function getHouseholdStatuses(householdIds) {
        var map = new Map();
        var records;
        if (Array.isArray(householdIds)) {
            records = [];
            for (var i = 0; i < householdIds.length; i++) {
                var r = _internal.getHouseholdRecord(householdIds[i]);
                if (r) records.push(r);
            }
        } else {
            records = _internal.getAllHouseholdRecords({
                includeDeprecated: true
            });
        }
        for (var j = 0; j < records.length; j++) {
            var household = records[j];
            if (!household || !household.id) continue;
            var facts = _computeStatusFacts(household);
            facts.exists = true;
            map.set(household.id, facts);
        }
        return map;
    }

    // =========================================================================
    // 4. HOUSEHOLD LOOKUPS
    // =========================================================================

    function _snapshotTerminalWealth(household, referenceYear) {
        var economy = household && household.economy;
        if (!economy || typeof economy !== 'object') return null;
        var snapshot = null;
        var history = Array.isArray(economy.terminalWealthHistory)
            ? economy.terminalWealthHistory : [];
        if (history.length > 0) {
            for (var i = 0; i < history.length; i++) {
                var candidate = history[i];
                if (!candidate || typeof candidate.year !== 'number') continue;
                if (typeof referenceYear === 'number' && candidate.year > referenceYear) continue;
                if (!snapshot || candidate.year > snapshot.year ||
                    (candidate.year === snapshot.year &&
                     (candidate.sequence || 0) >= (snapshot.sequence || 0))) {
                    snapshot = candidate;
                }
            }
        }
        var legacySnapshot = economy.terminalWealthSnapshot;
        if (legacySnapshot && typeof legacySnapshot === 'object' &&
            (typeof referenceYear !== 'number' || legacySnapshot.year <= referenceYear) &&
            (!snapshot || legacySnapshot.year > snapshot.year)) {
            snapshot = legacySnapshot;
        }
        if (!snapshot) return null;
        var copy = Object.assign({}, snapshot);
        copy.resources = snapshot.resources && typeof snapshot.resources === 'object'
            ? Object.assign({}, snapshot.resources) : {};
        return copy;
    }

    function _snapshotHousehold(household) {
        if (!household) return null;
        return {
            id: household.id,
            name: household.name || '',
            locationId: household.locationId || null,
            locationName: household.locationName || null,
            status: household.status || null,
            reputation: household.reputation !== undefined
                ? household.reputation : null,
            wealth: household.wealth !== undefined
                ? household.wealth : null,
            debt: household.debt !== undefined
                ? household.debt : null,
            terminalWealthSnapshot: _snapshotTerminalWealth(household),
            powerScore: household.powerScore !== undefined
                ? household.powerScore : null,
            foundedYear: household.foundedYear !== undefined
                ? household.foundedYear : null,
            notes: household.notes || '',
            currentNameSince: household.currentNameSince !== undefined
                ? household.currentNameSince : null,
            memberCount: Array.isArray(household.members)
                ? household.members.length : 0,
            departmentCount: Array.isArray(household.departments)
                ? household.departments.length : 0,
            residenceId: household.residenceId || null,
            residenceName: household.residenceName || null,
            residenceUnitNumber: household.residenceUnitNumber || null,
            associatedYear: household.associatedYear !== undefined
                ? household.associatedYear : null
        };
    }

    function getHousehold(householdId) {
        return _snapshotHousehold(_internal.getHouseholdRecord(householdId));
    }

    function getAllHouseholds(options) {
        options = options || {};
        var records = _internal.getAllHouseholdRecords({
            includeDeprecated: options.includeDeprecated === true
        });
        var result = [];
        for (var i = 0; i < records.length; i++) {
            result.push(_snapshotHousehold(records[i]));
        }
        return result;
    }

    function getHouseholdsByLocation(locationId, options) {
        options = options || {};
        var records = _internal.getAllHouseholdRecords({
            includeDeprecated: options.includeDeprecated === true
        });
        var result = [];
        for (var i = 0; i < records.length; i++) {
            if (records[i].locationId === locationId) {
                result.push(_snapshotHousehold(records[i]));
            }
        }
        return result;
    }

    function getHouseholdsByStatus(status, options) {
        options = options || {};
        var records = _internal.getAllHouseholdRecords({
            includeDeprecated: options.includeDeprecated === true
        });
        var result = [];
        for (var i = 0; i < records.length; i++) {
            if (records[i].status === status) {
                result.push(_snapshotHousehold(records[i]));
            }
        }
        return result;
    }

    /**
     * Households containing the character as a member.
     *
     * By default excludes deprecated/destroyed households — a character
     * should not be considered "living in" a household that has been
     * deprecated by a merge or destroyed. Pass includeDeprecated:true to
     * see all historical membership.
     */
    function getHouseholdsByMember(characterId, options) {
        options = options || {};
        if (!characterId) return [];

        var all = _internal.getAllHouseholdRecords({
            includeDeprecated: options.includeDeprecated === true
        });
        var result = [];
        for (var i = 0; i < all.length; i++) {
            var members = all[i].members;
            if (!Array.isArray(members)) continue;
            for (var j = 0; j < members.length; j++) {
                if (members[j].characterId === characterId) {
                    result.push(_snapshotHousehold(all[i]));
                    break;
                }
            }
        }
        return result;
    }

    /**
     * Households headed by the character.
     *
     * By default excludes deprecated/destroyed. Pass includeDeprecated:true
     * to include them.
     *
     * Deduplicates by household id, so a household with a corrupt duplicate
     * head entry (same character twice) still appears exactly once. This
     * matters for repair tooling and for repairMemberships() callers that
     * walk the result — duplicate rows would cause double processing.
     */
    function getHouseholdsHeadedBy(characterId, options) {
        options = options || {};
        if (!characterId) return [];

        var all = _internal.getAllHouseholdRecords({
            includeDeprecated: options.includeDeprecated === true
        });
        var seen = {};
        var result = [];
        var referenceYear = options.referenceYear;
        var hasHistoricalYear = typeof referenceYear === 'number'
            && Number.isInteger(referenceYear);
        for (var i = 0; i < all.length; i++) {
            var household = all[i];
            if (!household || !household.id || seen[household.id]) continue;
            if (hasHistoricalYear) {
                var historicalHead = getHouseholdHeadAtYear(household.id, referenceYear);
                if (historicalHead && historicalHead.characterId === characterId) {
                    seen[household.id] = true;
                    result.push(_snapshotHousehold(household));
                }
                continue;
            }
            var members = household.members;
            if (!Array.isArray(members)) continue;
            for (var j = 0; j < members.length; j++) {
                var m = members[j];
                if (m && m.characterId === characterId && m.isHead) {
                    seen[household.id] = true;
                    result.push(_snapshotHousehold(household));
                    break;
                }
            }
        }
        return result;
    }

    /**
     * The character's CURRENT household.
     *
     * By default excludes deprecated/destroyed — a character is not
     * "currently in" a household that's been merged away. Use
     * getHouseholdsByMember(id, {includeDeprecated: true}) for the full
     * membership history.
     */
    function getCharacterHousehold(characterId, options) {
        if (!characterId) return null;
        var candidates = getHouseholdsByMember(characterId, options);
        if (candidates.length === 0) return null;
        return candidates[0];
    }

    function getCharacterHouseholdAtYear(characterId, referenceYear) {
        if (!characterId || typeof referenceYear !== 'number'
            || !isFinite(referenceYear) || Math.floor(referenceYear) !== referenceYear) return null;
        var all = _internal.getAllHouseholdRecords({ includeDeprecated: true });
        for (var i = 0; i < all.length; i++) {
            var household = all[i];
            if (!household || !household.id) continue;
            var members = getHouseholdMembersAtYear(household.id, referenceYear);
            for (var j = 0; j < members.length; j++) {
                if (members[j] && members[j].characterId === characterId) {
                    return getHouseholdSnapshot(household.id, referenceYear);
                }
            }
        }
        return null;
    }

    // =========================================================================
    // 5. MEMBER PROJECTIONS
    // =========================================================================


    function _characterAtYear(characterId, year) {
        var queries = window.CharacterQueries;
        if (queries && typeof queries.getCharacterAtYear === 'function') {
            try { return queries.getCharacterAtYear(characterId, year); }
            catch (e) { return null; }
        }
        var character = _lookupCharacter(characterId);
        if (!character) return null;
        if (typeof character.birthYear === 'number' && character.birthYear > year) return null;
        var copy = _snapshotCharacter(character);
        if (typeof copy.deathYear === 'number') copy.isDeceased = copy.deathYear <= year;
        return copy;
    }

    function getHouseholdMembersAtYear(householdId, referenceYear) {
        if (typeof referenceYear !== 'number' || !isFinite(referenceYear)
            || Math.floor(referenceYear) !== referenceYear) return [];
        var household = _internal.getHouseholdRecord(householdId);
        if (!household) return [];
        var currentMembers = Array.isArray(household.members) ? household.members : [];
        var currentById = Object.create(null);
        currentMembers.forEach(function (member) {
            if (member && member.characterId) currentById[member.characterId] = member;
        });
        var characters = _getCharacters() || [];
        var result = [];
        var seen = Object.create(null);

        characters.forEach(function (character) {
            if (!character || !character.id || seen[character.id]) return;
            var history = Array.isArray(character.householdHistory) ? character.householdHistory : [];
            var matching = [];
            history.forEach(function (entry) {
                if (!entry || entry.householdId !== householdId) return;
                var joined = typeof entry.joinedYear === 'number' ? entry.joinedYear : null;
                if (joined !== null && joined > referenceYear) return;
                var left = typeof entry.leftYear === 'number' ? entry.leftYear : null;
                if (left !== null && left <= referenceYear) return;
                matching.push(entry);
            });
            var member = currentById[character.id] || null;
            if (matching.length === 0) {
                // Legacy fallback: current member rows without a matching
                // character history entry can still be placed if joinedYear
                // is known and not later than the selected year.
                if (!member) return;
                if (typeof member.joinedYear === 'number' && member.joinedYear > referenceYear) return;
                if (history.some(function (entry) { return entry && entry.householdId === householdId; })) return;
            } else {
                // Multiple active stints can exist in legacy or partially
                // corrected histories. The most recently joined active stint
                // is authoritative; choosing the oldest silently resurrects
                // stale role/type/department details from an earlier episode.
                matching.sort(function (a, b) {
                    return (typeof b.joinedYear === 'number' ? b.joinedYear : -Infinity)
                        - (typeof a.joinedYear === 'number' ? a.joinedYear : -Infinity);
                });
                var historical = matching[0];
                member = Object.assign({}, member || {}, {
                    characterId: character.id,
                    type: _membershipValueAtYear(
                        historical.typeHistory, referenceYear, 'type',
                        Array.isArray(historical.typeHistory)
                            ? null
                            : (historical.type || (member && member.type) || 'family')
                    ),
                    role: _membershipValueAtYear(
                        historical.roleHistory, referenceYear, 'role',
                        Array.isArray(historical.roleHistory)
                            ? null
                            : (historical.role || (member && member.role) || null)
                    ),
                    departmentId: _membershipValueAtYear(
                        historical.departmentHistory, referenceYear, 'departmentId',
                        Array.isArray(historical.departmentHistory)
                            ? null
                            : (historical.departmentId || (member && member.departmentId) || null)
                    ),
                    isHead: historical.isHead === true,
                    joinedYear: historical.joinedYear !== undefined ? historical.joinedYear : null,
                    headSince: historical.headSince !== undefined ? historical.headSince : null,
                    notes: historical.notes || (member && member.notes) || ''
                });
            }
            var projectedCharacter = _characterAtYear(character.id, referenceYear);
            if (!projectedCharacter) return;
            seen[character.id] = true;
            result.push({
                characterId: character.id,
                character: _snapshotCharacter(projectedCharacter),
                characterName: (projectedCharacter.name || '') +
                    (projectedCharacter.surname ? ' ' + projectedCharacter.surname : ''),
                type: member && member.type || null,
                role: member && member.role || null,
                departmentId: member && member.departmentId || null,
                isHead: !!(member && member.isHead),
                joinedYear: member && member.joinedYear !== undefined ? member.joinedYear : null,
                headSince: member && member.headSince !== undefined ? member.headSince : null,
                notes: member && member.notes || '',
                age: _ageAt(projectedCharacter, referenceYear),
                isDeceased: projectedCharacter.isDeceased === true,
                isMissing: false,
                snapshotYear: referenceYear
            });
        });

        // Once headHistory exists, it is authoritative for the selected
        // year. The legacy member flag remains the fallback for households
        // that predate dated headship records.
        var headHistory = Array.isArray(household.headHistory) ? household.headHistory : [];
        if (headHistory.length > 0) {
            var headEvent = null;
            headHistory.forEach(function (entry) {
                if (!entry || typeof entry.year !== 'number' || entry.year > referenceYear) return;
                if (!headEvent || entry.year > headEvent.year
                    || (entry.year === headEvent.year
                        && (Number(entry.sequence) || 0) >= (Number(headEvent.sequence) || 0))) {
                    headEvent = entry;
                }
            });
            var headId = headEvent ? headEvent.characterId : null;
            result.forEach(function (member) {
                member.isHead = !!headId && member.characterId === headId;
                if (member.isHead && headEvent) member.headSince = headEvent.year;
            });
        }
        return result;
    }

    function getHouseholdMembers(householdId, options) {
        options = options || {};
        var referenceYear = _resolveReferenceYear(options);
        if (referenceYear !== null) return getHouseholdMembersAtYear(householdId, referenceYear);
        var household = _internal.getHouseholdRecord(householdId);
        if (!household || !Array.isArray(household.members)) return [];

        var result = [];
        for (var i = 0; i < household.members.length; i++) {
            var member = household.members[i];
            // A present-day membership record must not leak into a
            // calculation for a year before the person joined.
            if (referenceYear !== null && member.joinedYear !== null &&
                member.joinedYear !== undefined && Number(member.joinedYear) > Number(referenceYear)) continue;
            var character = _lookupCharacter(member.characterId);

            result.push({
                characterId: member.characterId,
                character: _snapshotCharacter(character),
                characterName: character
                    ? (character.name || '') +
                        (character.surname ? ' ' + character.surname : '')
                    : 'Unknown',
                type: member.type || null,
                role: member.role || null,
                departmentId: member.departmentId || null,
                isHead: member.isHead === true,
                joinedYear: member.joinedYear !== undefined
                    ? member.joinedYear : null,
                headSince: member.headSince !== undefined
                    ? member.headSince : null,
                notes: member.notes || '',
                age: _ageAt(character, referenceYear),
                isDeceased: character ? character.isDeceased === true : null,
                isMissing: character === null
            });
        }
        return result;
    }

    /**
     * Returns completed membership stints for this household. Unlike
     * getHouseholdMembers(), this reads character householdHistory so a
     * person remains visible after removeMember/transferMember removes
     * them from the household's current members array.
     */
    function getFormerHouseholdMembersAtYear(householdId, referenceYear) {
        if (!householdId || typeof referenceYear !== 'number' || !isFinite(referenceYear)
            || Math.floor(referenceYear) !== referenceYear) return [];
        var characters = _getCharacters() || [];
        var result = [];
        characters.forEach(function (character) {
            if (!character || !character.id || !Array.isArray(character.householdHistory)) return;
            var active = false;
            var latestDeparture = null;
            character.householdHistory.forEach(function (entry) {
                if (!entry || entry.householdId !== householdId) return;
                var joined = typeof entry.joinedYear === 'number' ? entry.joinedYear : null;
                if (joined !== null && joined > referenceYear) return;
                var left = typeof entry.leftYear === 'number' ? entry.leftYear : null;
                if (left === null || left > referenceYear) {
                    active = true;
                    return;
                }
                if (!latestDeparture || left > latestDeparture.leftYear) {
                    latestDeparture = Object.assign({}, entry, { leftYear: left });
                }
            });
            if (active || !latestDeparture) return;
            var projectedCharacter = _characterAtYear(character.id, referenceYear);
            if (!projectedCharacter) return;
            result.push({
                characterId: character.id,
                character: _snapshotCharacter(projectedCharacter),
                characterName: (projectedCharacter.name || '') +
                    (projectedCharacter.surname ? ' ' + projectedCharacter.surname : ''),
                type: latestDeparture.type || 'family',
                role: latestDeparture.role || null,
                departmentId: latestDeparture.departmentId || null,
                isHead: false,
                joinedYear: latestDeparture.joinedYear !== undefined ? latestDeparture.joinedYear : null,
                leftYear: latestDeparture.leftYear,
                leftReason: latestDeparture.leftReason || null,
                notes: latestDeparture.notes || '',
                age: _ageAt(projectedCharacter, referenceYear),
                isDeceased: projectedCharacter.isDeceased === true,
                isFormer: true,
                isMissing: false,
                snapshotYear: referenceYear
            });
        });
        result.sort(function (a, b) {
            return Number(b.leftYear) - Number(a.leftYear)
                || String(a.characterName).localeCompare(String(b.characterName));
        });
        return result;
    }

    function getFormerHouseholdMembers(householdId) {
        if (!householdId) return [];
        var household = _internal.getHouseholdRecord(householdId);
        var activeIds = Object.create(null);
        if (household && Array.isArray(household.members)) {
            household.members.forEach(function(member) {
                if (member && member.characterId) activeIds[member.characterId] = true;
            });
        }
        var characters = _getCharacters() || [];
        var formerByCharacter = Object.create(null);
        for (var i = 0; i < characters.length; i++) {
            var character = characters[i];
            if (!character || !character.id || activeIds[character.id] ||
                !Array.isArray(character.householdHistory)) continue;
            for (var j = 0; j < character.householdHistory.length; j++) {
                var entry = character.householdHistory[j];
                if (!entry || entry.householdId !== householdId ||
                    entry.leftYear === null || entry.leftYear === undefined) continue;
                var previous = formerByCharacter[character.id];
                if (previous && Number(previous.leftYear) >= Number(entry.leftYear)) continue;
                formerByCharacter[character.id] = {
                    characterId: character.id,
                    character: _snapshotCharacter(character),
                    characterName: (character.name || '') +
                        (character.surname ? ' ' + character.surname : ''),
                    type: entry.type || 'family',
                    role: entry.role || null,
                    departmentId: entry.departmentId || null,
                    isHead: entry.isHead === true,
                    joinedYear: entry.joinedYear !== undefined ? entry.joinedYear : null,
                    leftYear: entry.leftYear,
                    leftReason: entry.leftReason || null,
                    notes: entry.notes || '',
                    age: _ageAt(character, entry.leftYear),
                    isDeceased: character.isDeceased === true,
                    isFormer: true,
                    isMissing: false
                };
            }
        }
        var result = Object.keys(formerByCharacter).map(function(id) {
            return formerByCharacter[id];
        });
        result.sort(function(a, b) {
            return Number(b.leftYear) - Number(a.leftYear) ||
                String(a.characterName).localeCompare(String(b.characterName));
        });
        return result;
    }

    function getHouseholdHead(householdId) {
        var members = getHouseholdMembers(householdId);
        for (var i = 0; i < members.length; i++) {
            if (members[i].isHead) return members[i];
        }
        return null;
    }

    // =========================================================================
    // 6. DEPARTMENT PROJECTIONS
    // =========================================================================

    function _snapshotDepartment(d) {
        if (!d) return null;
        return {
            id: d.id,
            name: d.name || '',
            headId: d.headId || null,
            headName: d.headName || null,
            createdAt: d.createdAt !== undefined ? d.createdAt : null
        };
    }

    function getHouseholdDepartmentsAtYear(householdId, referenceYear) {
        if (typeof referenceYear !== 'number' || !isFinite(referenceYear)
            || Math.floor(referenceYear) !== referenceYear) return null;
        var household = _internal.getHouseholdRecord(householdId);
        if (!household) return null;
        var departments = Array.isArray(household.departments) ? household.departments : [];
        var result = [];
        departments.forEach(function (department) {
            if (!department || typeof department.createdYear !== 'number'
                || department.createdYear > referenceYear
                || !Array.isArray(department.history) || !department.history.length) return;
            var latest = null;
            department.history.forEach(function (event) {
                if (!event || typeof event.year !== 'number' || event.year > referenceYear) return;
                if (!latest || event.year >= latest.year) latest = event;
            });
            if (!latest || latest.action === 'removed') return;
            result.push({
                id: department.id, name: latest.name || '',
                headId: latest.headId || null, headName: latest.headName || null,
                createdYear: department.createdYear, snapshotYear: referenceYear,
                historyKnown: true
            });
        });
        return result;
    }

    function getHouseholdDepartments(householdId) {
        var household = _internal.getHouseholdRecord(householdId);
        if (!household) return null;
        if (!Array.isArray(household.departments)) return [];
        var result = [];
        for (var i = 0; i < household.departments.length; i++) {
            if (household.departments[i] && household.departments[i].removedYear !== undefined
                && household.departments[i].removedYear !== null) continue;
            var s = _snapshotDepartment(household.departments[i]);
            if (s) result.push(s);
        }
        return result;
    }

    function getHouseholdDepartment(householdId, departmentId) {
        var household = _internal.getHouseholdRecord(householdId);
        if (!household || !Array.isArray(household.departments)) return null;
        for (var i = 0; i < household.departments.length; i++) {
            if (household.departments[i].id === departmentId
                && (household.departments[i].removedYear === undefined || household.departments[i].removedYear === null)) {
                return _snapshotDepartment(household.departments[i]);
            }
        }
        return null;
    }

    function getHouseholdMembersByDepartment(householdId, departmentId) {
        var members = getHouseholdMembers(householdId);
        var result = [];
        for (var i = 0; i < members.length; i++) {
            if (members[i].departmentId === departmentId) {
                result.push(members[i]);
            }
        }
        return result;
    }

    // =========================================================================
    // 7. DEMOGRAPHIC PROJECTIONS
    // =========================================================================
    //
    // Delegates to HouseholdRules.calculateDemographics. This module's
    // only job is to project members into the fact shape the rules take.

    function getDemographics(householdId, options) {
        options = options || {};
        var referenceYear = _resolveReferenceYear(options);
        var members = getHouseholdMembers(householdId, {
            referenceYear: referenceYear
        });
        return _rules.calculateDemographics(members);
    }

    // =========================================================================
    // 8. NAME PERIODS
    // =========================================================================

    function getHouseholdNamePeriods(householdId) {
        var household = _internal.getHouseholdRecord(householdId);
        if (!household) return [];
        if (!Array.isArray(household.nameHistory)) return [];

        var result = [];
        var history = household.nameHistory;
        for (var i = 0; i < history.length; i++) {
            var entry = history[i];
            var isCurrent = i === history.length - 1;
            result.push({
                index: i,
                oldName: entry.oldName || null,
                newName: entry.newName || '',
                year: entry.year !== undefined ? entry.year : null,
                periodEnd: isCurrent ? null :
                    (history[i + 1].year !== undefined
                        ? history[i + 1].year : null),
                reason: entry.reason || null,
                changedBy: entry.changedBy || null,
                timestamp: entry.timestamp !== undefined
                    ? entry.timestamp : null,
                isCurrent: isCurrent
            });
        }
        return result;
    }

    // =========================================================================
    // 9. TEMPORAL SNAPSHOTS
    // =========================================================================

    function getHouseholdSnapshot(householdId, referenceYear, viewMode) {
        var household = _internal.getHouseholdRecord(householdId);
        if (!household) return null;

        var year = (referenceYear !== undefined && referenceYear !== null)
            ? referenceYear
            : _getCurrentYear();

        var nameAtTime = household.name || '';
        var periodAtTime = null;
        if (Array.isArray(household.nameHistory)) {
            var history = household.nameHistory;
            for (var i = history.length - 1; i >= 0; i--) {
                if (history[i].year !== undefined && history[i].year <= year) {
                    nameAtTime = history[i].newName || nameAtTime;
                    periodAtTime = {
                        index: i,
                        oldName: history[i].oldName || null,
                        newName: history[i].newName || '',
                        year: history[i].year,
                        endYear: (i === history.length - 1)
                            ? null
                            : (history[i + 1].year || null),
                        reason: history[i].reason || null
                    };
                    break;
                }
            }
        }

        var projectedMembers = getHouseholdMembersAtYear(householdId, year);
        var members = projectedMembers.map(function (member) {
            var character = member.character;
            var aliveAtSnapshot = !!character && member.isDeceased !== true;
            return {
                characterId: member.characterId,
                name: character ? character.name || '' : '',
                surname: character ? character.surname || '' : '',
                displayName: character
                    ? (character.name || '') + (character.surname ? ' ' + character.surname : '')
                    : 'Unknown',
                role: member.role || null,
                type: member.type || null,
                isHead: member.isHead === true,
                departmentId: member.departmentId || null,
                joinedYear: member.joinedYear,
                leftYear: null,
                ageAtSnapshot: member.age,
                aliveAtSnapshot: aliveAtSnapshot,
                currentlyDeceased: character ? character.isDeceased === true : null,
                isMissing: member.isMissing === true
            };
        });
        var livingCount = members.filter(function (member) { return member.aliveAtSnapshot; }).length;
        var totalMembers = members.length;

        if (Array.isArray(household.nameHistory) && household.nameHistory.length > 0
            && !periodAtTime && household.nameHistory[0].oldName) {
            nameAtTime = household.nameHistory[0].oldName;
        }

        var terminalWealthSnapshot = _snapshotTerminalWealth(household, year);
        var wealthAtSnapshot = null;
        if (Number(year) === Number(_getCurrentYear())) {
            wealthAtSnapshot = household.wealth !== undefined ? household.wealth : null;
        } else {
            var householdEconomy = window.HouseholdEconomy;
            if (householdEconomy && typeof householdEconomy.getHouseholdWealthAtYear === 'function') {
                try {
                    var datedWealth = householdEconomy.getHouseholdWealthAtYear(householdId, year);
                    if (datedWealth && datedWealth.known === true &&
                        typeof datedWealth.wealth === 'number' && isFinite(datedWealth.wealth)) {
                        wealthAtSnapshot = datedWealth.wealth;
                    }
                } catch (wealthError) {
                    wealthAtSnapshot = null;
                }
            }
        }
        if (terminalWealthSnapshot && Number(year) === Number(terminalWealthSnapshot.year) &&
            terminalWealthSnapshot.wealthKnown !== false &&
            typeof terminalWealthSnapshot.wealth === 'number') {
            wealthAtSnapshot = terminalWealthSnapshot.wealth;
        }

        return {
            householdId: householdId,
            householdName: nameAtTime,
            nameAtTime: nameAtTime,
            periodName: nameAtTime,
            period: periodAtTime,
            snapshotYear: year,
            viewMode: viewMode || 'all',
            members: members,
            totalMembers: totalMembers,
            livingCount: livingCount,
            wealth: wealthAtSnapshot,
            terminalWealthSnapshot: terminalWealthSnapshot,
            wealthAtClosure: terminalWealthSnapshot ? terminalWealthSnapshot.wealth : null
        };
    }

    function getCharacterHouseholdSnapshot(characterId, viewMode) {
        var character = _lookupCharacter(characterId);
        if (!character) return null;

        var mode = viewMode || 'at_death';
        var year = _getCurrentYear();

        if (mode === 'at_death') {
            if (character.deathYear !== undefined &&
                character.deathYear !== null) {
                year = character.deathYear;
            }
        } else if (mode === 'at_join') {
            if (Array.isArray(character.householdHistory) &&
                character.householdHistory.length > 0) {
                var earliest = null;
                for (var i = 0; i < character.householdHistory.length; i++) {
                    var jy = character.householdHistory[i].joinedYear;
                    if (jy !== undefined && jy !== null) {
                        if (earliest === null || jy < earliest) earliest = jy;
                    }
                }
                if (earliest !== null) year = earliest;
            }
        }

        var householdId = null;
        if (Array.isArray(character.householdHistory)) {
            for (var hh = character.householdHistory.length - 1; hh >= 0; hh--) {
                var entry = character.householdHistory[hh];
                var jy2 = entry.joinedYear;
                var ly = entry.leftYear;
                if (jy2 === null || jy2 === undefined) continue;
                if (jy2 > year) continue;
                if (ly !== null && ly !== undefined && ly <= year) continue;
                householdId = entry.householdId;
                break;
            }
        }

        if (!householdId) {
            var current = getCharacterHousehold(characterId);
            if (!current) return null;
            householdId = current.id;
        }

        var snapshot = getHouseholdSnapshot(householdId, year, mode);
        if (snapshot) snapshot.targetCharacterId = characterId;
        return snapshot;
    }

    // =========================================================================
    // 10. POSITION PROJECTIONS
    // =========================================================================

    function _snapshotPosition(position) {
        if (!position) return null;
        return {
            id: position.id,
            name: position.name || '',
            householdId: position.householdId || null,
            departmentId: position.departmentId || null,
            requiredRoleId: position.requiredRoleId || null,
            minSkillLevel: position.minSkillLevel !== undefined
                ? position.minSkillLevel : 0,
            description: position.description || '',
            priority: position.priority !== undefined
                ? position.priority : null,
            createdAt: position.createdAt !== undefined
                ? position.createdAt : null,
            updatedAt: position.updatedAt !== undefined
                ? position.updatedAt : null
        };
    }

    function getHouseholdPositionsAtYear(options, referenceYear) {
        options = options || {};
        if (typeof referenceYear !== 'number' || !isFinite(referenceYear)
            || Math.floor(referenceYear) !== referenceYear) return null;
        var all = _internal.getAllPositionRecords();
        var result = [];
        all.forEach(function (position) {
            if (!position || (options.householdId && position.householdId !== options.householdId)
                || typeof position.createdYear !== 'number' || position.createdYear > referenceYear
                || !Array.isArray(position.history) || !position.history.length) return;
            var latest = null;
            position.history.forEach(function (event) {
                if (!event || typeof event.year !== 'number' || event.year > referenceYear) return;
                if (!latest || event.year >= latest.year) latest = event;
            });
            if (!latest || latest.action === 'deleted') return;
            if (options.departmentId && latest.departmentId !== options.departmentId) return;
            result.push({
                id: position.id, name: latest.name || '',
                householdId: position.householdId || null,
                departmentId: latest.departmentId || null,
                requiredRoleId: latest.requiredRoleId || null,
                minSkillLevel: latest.minSkillLevel !== undefined ? latest.minSkillLevel : 0,
                description: latest.description || '',
                priority: latest.priority !== undefined ? latest.priority : null,
                createdYear: position.createdYear, snapshotYear: referenceYear,
                historyKnown: true
            });
        });
        return result;
    }

    function getHouseholdPosition(positionId) {
        var position = _internal.getPositionRecord(positionId);
        if (!position || (position.deletedYear !== undefined && position.deletedYear !== null)) {
            return null;
        }
        return _snapshotPosition(position);
    }

    function getHouseholdPositions(options) {
        options = options || {};
        var all = _internal.getAllPositionRecords();
        var result = [];
        for (var i = 0; i < all.length; i++) {
            var p = all[i];
            if (p && p.deletedYear !== undefined && p.deletedYear !== null) continue;
            if (options.householdId && p.householdId !== options.householdId) {
                continue;
            }
            if (options.departmentId && p.departmentId !== options.departmentId) {
                continue;
            }
            if (options.requiredRoleId
                && p.requiredRoleId !== options.requiredRoleId) {
                continue;
            }
            result.push(_snapshotPosition(p));
        }
        return result;
    }

    // =========================================================================
    // 11. ASSIGNMENT PROJECTIONS
    // =========================================================================

    function _snapshotAssignment(a) {
        if (!a) return null;
        return {
            id: a.id,
            positionId: a.positionId || null,
            characterId: a.characterId || null,
            householdId: a.householdId || null,
            title: a.title || null,
            notes: a.notes || '',
            startYear: a.startYear !== undefined ? a.startYear : null,
            endYear: a.endYear !== undefined ? a.endYear : null,
            endReason: a.endReason || null,
            roleIdAtAssignment: a.roleIdAtAssignment || null,
            skillLevelAtAssignment: a.skillLevelAtAssignment !== undefined
                ? a.skillLevelAtAssignment : null,
            isActive: a.endYear === null || a.endYear === undefined
        };
    }

    function getHouseholdAssignment(assignmentId) {
        return _snapshotAssignment(_internal.getAssignmentRecord(assignmentId));
    }

    function getAssignmentsForPosition(positionId, activeOnly) {
        var all = _internal.getAllAssignmentRecords();
        var result = [];
        for (var i = 0; i < all.length; i++) {
            if (all[i].positionId !== positionId) continue;
            var snap = _snapshotAssignment(all[i]);
            if (activeOnly && !snap.isActive) continue;
            result.push(snap);
        }
        return result;
    }

    function getAssignmentsForCharacter(characterId, activeOnly) {
        var all = _internal.getAllAssignmentRecords();
        var result = [];
        for (var i = 0; i < all.length; i++) {
            if (all[i].characterId !== characterId) continue;
            var snap = _snapshotAssignment(all[i]);
            if (activeOnly && !snap.isActive) continue;
            result.push(snap);
        }
        return result;
    }

    function getAssignmentsForHousehold(householdId, activeOnly) {
        var all = _internal.getAllAssignmentRecords();
        var result = [];
        for (var i = 0; i < all.length; i++) {
            if (all[i].householdId !== householdId) continue;
            var snap = _snapshotAssignment(all[i]);
            if (activeOnly && !snap.isActive) continue;
            result.push(snap);
        }
        return result;
    }

    // Assignment end years are inclusive, matching Government appointment
    // intervals. Historical reads must not use the present-day endYear-derived
    // isActive flag because a future ending is still active in an earlier year.
    function _isAssignmentActiveAtYear(assignment, referenceYear) {
        if (!assignment) return false;
        if (typeof assignment.startYear === 'number'
            && assignment.startYear > referenceYear) return false;
        if (typeof assignment.endYear === 'number'
            && assignment.endYear < referenceYear) return false;
        return true;
    }

    function _snapshotAssignmentAtYear(assignment, referenceYear) {
        var snapshot = _snapshotAssignment(assignment);
        if (!snapshot) return null;
        snapshot.isActive = true;
        if (typeof assignment.endYear === 'number'
            && assignment.endYear > referenceYear) {
            snapshot.endYear = null;
        }
        snapshot.snapshotYear = referenceYear;
        return snapshot;
    }

    function _validAssignmentSnapshotYear(year) {
        return typeof year === 'number' && isFinite(year)
            && Math.floor(year) === year;
    }

    function _getAssignmentsAtYear(predicate, referenceYear) {
        if (!_validAssignmentSnapshotYear(referenceYear)) return [];
        var all = _internal.getAllAssignmentRecords();
        var result = [];
        for (var i = 0; i < all.length; i++) {
            var assignment = all[i];
            if (!predicate(assignment)) continue;
            if (!_isAssignmentActiveAtYear(assignment, referenceYear)) continue;
            var snapshot = _snapshotAssignmentAtYear(assignment, referenceYear);
            if (snapshot) result.push(snapshot);
        }
        return result;
    }

    function getAssignmentsForPositionAtYear(positionId, referenceYear) {
        return _getAssignmentsAtYear(function(assignment) {
            return assignment.positionId === positionId;
        }, referenceYear);
    }

    function getAssignmentsForCharacterAtYear(characterId, referenceYear) {
        return _getAssignmentsAtYear(function(assignment) {
            return assignment.characterId === characterId;
        }, referenceYear);
    }

    function getAssignmentsForHouseholdAtYear(householdId, referenceYear) {
        return _getAssignmentsAtYear(function(assignment) {
            return assignment.householdId === householdId;
        }, referenceYear);
    }

    // =========================================================================
    // 12. ENTERPRISE PROJECTIONS
    // =========================================================================

    function getHouseholdEnterprises(householdId) {
        var household = _internal.getHouseholdRecord(householdId);
        if (!household || !Array.isArray(household.enterprises)) return [];
        if (household.enterprises.length === 0) return [];

        var industryState = _industryState();
        if (!industryState) {
            throw new Error(
                'HouseholdQueries.getHouseholdEnterprises: household ' +
                householdId + ' has ' + household.enterprises.length +
                ' enterprise(s) but IndustryState is not loaded'
            );
        }
        if (typeof industryState.getEnterprise !== 'function') {
            throw new Error(
                'HouseholdQueries.getHouseholdEnterprises: ' +
                'IndustryState.getEnterprise is not available'
            );
        }

        var result = [];
        for (var i = 0; i < household.enterprises.length; i++) {
            var id = household.enterprises[i];
            var enterprise = null;
            try {
                enterprise = industryState.getEnterprise(id);
            } catch (e) {
                enterprise = null;
            }
            if (enterprise) result.push(enterprise);
        }
        return result;
    }

    function getHouseholdEnterpriseSummaries(householdId) {
        var enterprises = getHouseholdEnterprises(householdId);
        if (enterprises.length === 0) return [];

        var iq = _industryQueries();
        if (!iq) {
            throw new Error(
                'HouseholdQueries.getHouseholdEnterpriseSummaries: household ' +
                householdId + ' has ' + enterprises.length +
                ' enterprise(s) but IndustryQueries is not loaded'
            );
        }
        if (typeof iq.getEnterpriseSummary !== 'function') {
            throw new Error(
                'HouseholdQueries.getHouseholdEnterpriseSummaries: ' +
                'IndustryQueries.getEnterpriseSummary is not available'
            );
        }

        var result = [];
        for (var i = 0; i < enterprises.length; i++) {
            var s = iq.getEnterpriseSummary(enterprises[i].id);
            if (s) result.push(s);
        }
        return result;
    }

    function getHouseholdEnterpriseStats(householdId) {
        var summaries = getHouseholdEnterpriseSummaries(householdId);
        var stats = {
            total: summaries.length, profitable: 0, unprofitable: 0,
            totalProfit: 0, totalWealth: 0, totalDebt: 0, totalWorkers: 0,
            publicCount: 0, privateCount: 0,
            byStatus: {}, byCategory: {}
        };

        for (var i = 0; i < summaries.length; i++) {
            var s = summaries[i];
            var profit = s.annualProfit || 0;

            if (profit > 0) stats.profitable++;
            else if (profit < 0) stats.unprofitable++;

            stats.totalProfit += profit;
            stats.totalWealth += s.wealth || 0;
            stats.totalDebt += s.debt || 0;
            stats.totalWorkers += s.workerCount || 0;

            if (s.ownershipType === 'public') stats.publicCount++;
            else stats.privateCount++;

            var status = s.status || 'unknown';
            stats.byStatus[status] = (stats.byStatus[status] || 0) + 1;
            var cat = s.category || 'other';
            stats.byCategory[cat] = (stats.byCategory[cat] || 0) + 1;
        }
        return stats;
    }

    function getHouseholdEnterpriseValue(householdId, options) {
        options = options || {};
        var reportingCurrency = String(options.currency || 'G').trim().toUpperCase();
        if (!/^[A-Z]{3}$/.test(reportingCurrency)) return 0;
        if (!_internal.getHouseholdRecord(householdId)) return 0;
        var industry = _industryQueries();
        if (!industry || typeof industry.getAllEnterprises !== 'function') return 0;
        var enterprises = industry.getAllEnterprises() || [];
        var total = 0;
        for (var i = 0; i < enterprises.length; i++) {
            var enterprise = enterprises[i];
            if (!enterprise) continue;
            var equityValue = Number(enterprise.estimatedValue);
            if (!Number.isFinite(equityValue) || equityValue < 0) continue;
            if (String(enterprise.valuationCurrency || 'G').toUpperCase() !== reportingCurrency) continue;
            var shareholders = Array.isArray(enterprise.shareholders) ? enterprise.shareholders : [];
            var issuedShares = 0;
            var householdShares = 0;
            for (var j = 0; j < shareholders.length; j++) {
                var holding = shareholders[j];
                var shares = Number(holding && holding.shares);
                if (!Number.isFinite(shares) || shares <= 0) continue;
                issuedShares += shares;
                if (holding.holderType === 'household' && holding.holderId === householdId) {
                    householdShares += shares;
                }
            }
            if (issuedShares > 0) {
                if (householdShares > 0) total += equityValue * householdShares / issuedShares;
            } else if (enterprise.ownerType === 'household' && enterprise.ownerId === householdId) {
                total += equityValue;
            }
        }
        return Math.round((total + Number.EPSILON) * 100) / 100;
    }

    // =========================================================================
    // 13. HEIR DISCOVERY
    // =========================================================================
    //
    // External children and siblings come from FamilyQueries. This is
    // the canonical source; family-accessors.js is deleted. The prior
    // implementation used window.getChildren / window.getParents, which
    // were legacy aliases that disappeared when family-accessors.js was
    // removed.
    //
    // The result is filtered via HouseholdRules.filterEligibleHeirs so
    // the eligibility policy (age bounds, validity) stays in one place.

    function getHouseholdHeirs(householdId, deceasedId, options) {
        options = options || {};
        var household = _internal.getHouseholdRecord(householdId);
        if (!household) return [];

        var referenceYear = _resolveReferenceYear(options);
        var includeExternal = options.includeExternal !== false;
        var minAge = options.minAge !== undefined ? options.minAge : null;
        var maxAge = options.maxAge !== undefined ? options.maxAge : null;

        var seen = Object.create(null);
        var candidates = [];

        // Household candidates are projected at the requested year. The
        // current roster and current isDeceased flag are not historical facts:
        // a person may have joined later or died after the succession year.
        var projectedMembers = typeof referenceYear === 'number'
            ? getHouseholdMembersAtYear(householdId, referenceYear) : [];
        if (projectedMembers.length === 0 && typeof referenceYear !== 'number') {
            projectedMembers = (Array.isArray(household.members) ? household.members : [])
                .map(function (member) {
                    if (!member || !member.characterId) return null;
                    var character = _lookupCharacter(member.characterId);
                    if (!character) return null;
                    return {
                        characterId: member.characterId,
                        character: character,
                        isHead: member.isHead === true,
                        type: member.type
                    };
                }).filter(Boolean);
        }
        for (var i = 0; i < projectedMembers.length; i++) {
            var member = projectedMembers[i];
            if (!member || member.characterId === deceasedId) continue;
            var character = member.character || _characterAtYear(member.characterId, referenceYear);
            if (!character || character.isDeceased === true) continue;
            var age = typeof member.age === 'number'
                ? member.age : _ageAt(character, referenceYear);
            if (age === null) continue;
            if (seen[character.id]) continue;
            seen[character.id] = true;
            candidates.push({
                id: character.id,
                name: character.name || '',
                surname: character.surname || '',
                displayName: (character.name || '') +
                    (character.surname ? ' ' + character.surname : ''),
                age: age,
                isHead: member.isHead === true,
                type: 'family',
                relation: 'member',
                source: 'household'
            });
        }

        // External candidates must also be alive in the succession year.
        if (includeExternal && deceasedId) {
            var childIds = _fq.getBiologicalChildIds(deceasedId);
            if (Array.isArray(childIds)) {
                for (var c = 0; c < childIds.length; c++) {
                    var childId = childIds[c];
                    if (seen[childId]) continue;
                    var child = typeof referenceYear === 'number'
                        ? _characterAtYear(childId, referenceYear) : _lookupCharacter(childId);
                    if (!child || child.isDeceased === true) continue;
                    var childAge = _ageAt(child, referenceYear);
                    if (childAge === null) continue;
                    seen[child.id] = true;
                    candidates.push({
                        id: child.id,
                        name: child.name || '',
                        surname: child.surname || '',
                        displayName: (child.name || '') +
                            (child.surname ? ' ' + child.surname : ''),
                        age: childAge,
                        isHead: false,
                        type: 'external',
                        relation: 'child',
                        source: 'children'
                    });
                }
            }

            var parentIds = _fq.getBiologicalParentIds(deceasedId);
            if (Array.isArray(parentIds)) {
                for (var p = 0; p < parentIds.length; p++) {
                    var sibIds = _fq.getBiologicalChildIds(parentIds[p]);
                    if (!Array.isArray(sibIds)) continue;
                    for (var si = 0; si < sibIds.length; si++) {
                        var siblingId = sibIds[si];
                        if (siblingId === deceasedId || seen[siblingId]) continue;
                        var sibling = typeof referenceYear === 'number'
                            ? _characterAtYear(siblingId, referenceYear) : _lookupCharacter(siblingId);
                        if (!sibling || sibling.isDeceased === true) continue;
                        var siblingAge = _ageAt(sibling, referenceYear);
                        if (siblingAge === null) continue;
                        seen[sibling.id] = true;
                        candidates.push({
                            id: sibling.id,
                            name: sibling.name || '',
                            surname: sibling.surname || '',
                            displayName: (sibling.name || '') +
                                (sibling.surname ? ' ' + sibling.surname : ''),
                            age: siblingAge,
                            isHead: false,
                            type: 'external',
                            relation: 'sibling',
                            source: 'siblings'
                        });
                    }
                }
            }
        }

        var filtered = _rules.filterEligibleHeirs(candidates, {
            minAge: minAge,
            maxAge: maxAge
        });
        filtered.sort(function (a, b) {
            var priA = a.isHead ? 0 : (a.type === 'family' ? 1 : 2);
            var priB = b.isHead ? 0 : (b.type === 'family' ? 1 : 2);
            if (priA !== priB) return priA - priB;
            return (b.age || 0) - (a.age || 0);
        });
        return filtered;
    }

    // =========================================================================
    // 14. STAFF PROJECTIONS
    // =========================================================================

    function getHouseholdStaff(householdId, options) {
        options = options || {};
        var referenceYear = _resolveReferenceYear(options);
        var members = getHouseholdMembers(householdId, {
            referenceYear: referenceYear
        });
        var result = [];

        for (var i = 0; i < members.length; i++) {
            var m = members[i];
            if (m.type !== 'staff') continue;

            if (options.departmentId
                && m.departmentId !== options.departmentId) {
                continue;
            }

            var assignments = referenceYear !== null
                ? getAssignmentsForCharacterAtYear(m.characterId, referenceYear)
                : getAssignmentsForCharacter(
                    m.characterId,
                    options.activeOnly !== false
                );

            var hasActive = false;
            for (var j = 0; j < assignments.length; j++) {
                if (assignments[j].isActive) { hasActive = true; break; }
            }

            if (options.withRole === true && !hasActive) continue;
            if (options.withoutRole === true && hasActive) continue;

            result.push({
                characterId: m.characterId,
                character: m.character,
                characterName: m.characterName,
                type: m.type,
                departmentId: m.departmentId,
                role: m.role,
                isHead: m.isHead,
                joinedYear: m.joinedYear,
                notes: m.notes,
                age: m.age,
                isDeceased: m.isDeceased,
                isMissing: m.isMissing,
                assignments: assignments
            });
        }
        return result;
    }

    function getUnassignedHouseholdStaff(householdId, options) {
        options = options || {};
        // Preserve the historical snapshot context when determining whether
        // a staff member had an active assignment in the requested year.
        var staffOptions = Object.assign({}, options, { activeOnly: true });
        var staff = getHouseholdStaff(householdId, staffOptions);
        var result = [];
        for (var i = 0; i < staff.length; i++) {
            var hasActive = false;
            for (var j = 0; j < staff[i].assignments.length; j++) {
                if (staff[i].assignments[j].isActive) {
                    hasActive = true;
                    break;
                }
            }
            if (!hasActive) result.push(staff[i]);
        }
        return result;
    }

    // =========================================================================
    // 15. COMPOSITE PROJECTIONS (for UI)
    // =========================================================================

    function getHouseholdDetails(householdId) {
        var household = getHousehold(householdId);
        if (!household) return null;

        var status = getHouseholdStatus(householdId);
        var members = getHouseholdMembers(householdId);
        var head = getHouseholdHead(householdId);
        var demographics = getDemographics(householdId);

        var enterpriseSummaries = [];
        var enterpriseStats = null;
        try {
            enterpriseSummaries = getHouseholdEnterpriseSummaries(householdId);
            enterpriseStats = getHouseholdEnterpriseStats(householdId);
        } catch (e) {
            // Household has enterprises but Industry is not loaded — that's
            // a legitimate runtime concern for the caller, but the details
            // modal should still render. Callers that need the full
            // enterprise list use getHouseholdEnterpriseSummaries directly
            // (which throws).
            enterpriseSummaries = [];
            enterpriseStats = null;
        }

        var record = _internal.getHouseholdRecord(householdId);

        var departments = [];
        if (record && Array.isArray(record.departments)) {
            for (var d = 0; d < record.departments.length; d++) {
                var s = _snapshotDepartment(record.departments[d]);
                if (s) departments.push(s);
            }
        }

        var residence = null;
        if (record && record.residenceId) {
            residence = {
                residenceId: record.residenceId,
                residenceName: record.residenceName || null,
                residenceType: record.residenceType || null,
                associatedYear: record.associatedYear !== undefined
                    ? record.associatedYear : null,
                unitNumber: record.residenceUnitNumber !== undefined
                    ? record.residenceUnitNumber : null,
                notes: record.residenceNotes || ''
            };
        }

        return {
            household: household,
            status: status,
            members: members,
            head: head,
            demographics: demographics,
            departments: departments,
            residence: residence,
            enterprises: enterpriseSummaries,
            enterpriseStats: enterpriseStats
        };
    }

    // =========================================================================
    // 16. STATISTICS
    // =========================================================================

    function getStatistics(options) {
        options = options || {};
        var records = _internal.getAllHouseholdRecords({
            includeDeprecated: options.includeDeprecated === true
        });

        var stats = {
            totalHouseholds: records.length,
            totalMembers: 0,
            totalFamilyMembers: 0,
            totalStaffMembers: 0,
            totalDepartments: 0,
            householdsWithDepartments: 0,
            householdsWithHead: 0,
            householdsWithoutHead: 0,
            emptyHouseholds: 0,
            vacantHouseholds: 0,
            totalPositions: 0,
            totalAssignments: 0,
            activeAssignments: 0,
            averageWealth: null,
            averageReputation: null
        };

        var totalWealth = 0;
        var wealthCount = 0;
        var totalReputation = 0;
        var repCount = 0;

        for (var i = 0; i < records.length; i++) {
            var h = records[i];
            var count = Array.isArray(h.members) ? h.members.length : 0;
            stats.totalMembers += count;

            if (Array.isArray(h.departments) && h.departments.length > 0) {
                stats.householdsWithDepartments++;
                stats.totalDepartments += h.departments.length;
            }

            if (Array.isArray(h.members)) {
                var hasHead = false;
                for (var j = 0; j < h.members.length; j++) {
                    if (h.members[j].type === 'family') {
                        stats.totalFamilyMembers++;
                    } else if (h.members[j].type === 'staff') {
                        stats.totalStaffMembers++;
                    }
                    if (h.members[j].isHead) hasHead = true;
                }
                if (hasHead) stats.householdsWithHead++;
                else stats.householdsWithoutHead++;
            }

            if (count === 0) stats.emptyHouseholds++;
            var statusFacts = getHouseholdStatus(h.id);
            if (statusFacts.status === 'vacant') stats.vacantHouseholds++;

            if (h.wealth !== undefined && h.wealth !== null) {
                totalWealth += h.wealth;
                wealthCount++;
            }
            if (h.reputation !== undefined && h.reputation !== null) {
                totalReputation += h.reputation;
                repCount++;
            }
        }

        var positions = _internal.getAllPositionRecords();
        stats.totalPositions = positions.length;

        var assignments = _internal.getAllAssignmentRecords();
        stats.totalAssignments = assignments.length;
        for (var a = 0; a < assignments.length; a++) {
            if (assignments[a].endYear === null ||
                assignments[a].endYear === undefined) {
                stats.activeAssignments++;
            }
        }

        // null means "no data", not "zero". The caller can distinguish
        // "average wealth of these households is 0" from "no household
        // has a wealth field".
        stats.averageWealth = wealthCount > 0 ? totalWealth / wealthCount : null;
        stats.averageReputation = repCount > 0
            ? totalReputation / repCount
            : null;

        return stats;
    }

    // =========================================================================
    // 17. EXPORTS
    // =========================================================================

    window.HouseholdQueries = {
        // Lookups
        getHousehold: getHousehold,
        // Explicit ID lookup alias used by cross-domain consumers (e.g. CrimeBootstrap).
        getHouseholdById: getHousehold,
        getAllHouseholds: getAllHouseholds,
        getHouseholdsByLocation: getHouseholdsByLocation,
        getHouseholdsByStatus: getHouseholdsByStatus,
        getHouseholdsByMember: getHouseholdsByMember,
        getHouseholdsHeadedBy: getHouseholdsHeadedBy,
        getCharacterHousehold: getCharacterHousehold,
        getCharacterHouseholdAtYear: getCharacterHouseholdAtYear,

        // Status
        getHouseholdStatus: getHouseholdStatus,
        getHouseholdStatusAtYear: getHouseholdStatusAtYear,
        getHouseholdHeadAtYear: getHouseholdHeadAtYear,
        getHouseholdStatuses: getHouseholdStatuses,

        // Members
        getHouseholdMembers: getHouseholdMembers,
        getHouseholdMembersAtYear: getHouseholdMembersAtYear,
        getFormerHouseholdMembers: getFormerHouseholdMembers,
        getFormerHouseholdMembersAtYear: getFormerHouseholdMembersAtYear,
        getHouseholdHead: getHouseholdHead,
        getDemographics: getDemographics,

        // Name periods
        getHouseholdNamePeriods: getHouseholdNamePeriods,

        // Temporal snapshots
        getHouseholdSnapshot: getHouseholdSnapshot,
        getCharacterHouseholdSnapshot: getCharacterHouseholdSnapshot,

        // Departments
        getHouseholdDepartments: getHouseholdDepartments,
        getHouseholdDepartmentsAtYear: getHouseholdDepartmentsAtYear,
        getHouseholdDepartment: getHouseholdDepartment,
        getHouseholdMembersByDepartment: getHouseholdMembersByDepartment,

        // Positions
        getHouseholdPosition: getHouseholdPosition,
        getHouseholdPositions: getHouseholdPositions,
        getHouseholdPositionsAtYear: getHouseholdPositionsAtYear,

        // Assignments
        getHouseholdAssignment: getHouseholdAssignment,
        getAssignmentsForPosition: getAssignmentsForPosition,
        getAssignmentsForCharacter: getAssignmentsForCharacter,
        getAssignmentsForHousehold: getAssignmentsForHousehold,
        getAssignmentsForPositionAtYear: getAssignmentsForPositionAtYear,
        getAssignmentsForCharacterAtYear: getAssignmentsForCharacterAtYear,
        getAssignmentsForHouseholdAtYear: getAssignmentsForHouseholdAtYear,

        // Staff
        getHouseholdStaff: getHouseholdStaff,
        getUnassignedHouseholdStaff: getUnassignedHouseholdStaff,

        // Enterprises
        getHouseholdEnterprises: getHouseholdEnterprises,
        getHouseholdEnterpriseSummaries: getHouseholdEnterpriseSummaries,
        getHouseholdEnterpriseStats: getHouseholdEnterpriseStats,
        getHouseholdEnterpriseValue: getHouseholdEnterpriseValue,

        // Heirs
        getHouseholdHeirs: getHouseholdHeirs,

        // Composite
        getHouseholdDetails: getHouseholdDetails,

        // Statistics
        getStatistics: getStatistics
    };

    if (typeof module !== 'undefined' && module.exports) {
        module.exports = window.HouseholdQueries;
    }

})();
