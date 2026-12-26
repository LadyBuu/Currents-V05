/**
 * =============================================================================
 * STILL WATERS - DATA INTEGRITY SYSTEM (integrity.js)
 * =============================================================================
 *
 * LOCATION: js/core/integrity.js
 *
 * READ-ONLY cross-entity referential integrity reporting.
 *
 * CONTRACT:
 *   - find*() functions are PURE. They never mutate canonical data.
 *   - auditDataIntegrity() is PURE. It runs find*() and returns a report.
 *   - Legacy repair*() functions below mutate canonical data immediately
 *     and are intentionally private. They are NOT exposed to Diagnostics.
 *   - No repairAllData() API is exposed. A previewable, transactional repair
 *     orchestrator has not yet been implemented.
 *   - auditDataIntegrity() is read-only and returns a versioned report.
 *   - Missing required dependencies fail loudly; individual validator
 *     failures are included in the report rather than silently discarded.
 *
 * PARENTAGE:
 *   Parentage lives in FamilyState (parentChildEdges). The character
 *   record does NOT carry motherId, fatherId, children, adoptedParents,
 *   or adoptedChildren. This module does NOT audit parent references on
 *   the character record. Family edge integrity is owned by
 *   family-state.js + family-commands.js.
 *
 * RELATIONSHIP SCHEMA:
 *   This module audits the CANONICAL relationship shape:
 *   masterData.data.relationships. Each record has:
 *     id, type, status, participantA, participantB, startYear, endYear,
 *     attributes[], metadata{}, createdAt, updatedAt.
 *
 *   The legacy per-character slots (char.relationships, char.friends)
 *   are no longer canonical. The finders that audited them
 *   (findBrokenRelationships pre-fix, findBrokenFriendships pre-fix)
 *   have been rewritten to audit the canonical collection instead.
 *   Repairs go through RelationshipCommands.remove (the domain's
 *   mutation boundary) so the State indexes and dirty flag stay
 *   consistent.
 *
 * APPRENTICESHIP CONFLICT POLICIES:
 *   trustMasterList:  master.apprentices lists are authoritative;
 *                     rebuild each apprentice's masterId from them.
 *   trustApprenticeId: apprentice.masterId is authoritative;
 *                     rebuild each master's apprentices lists from them.
 *   report (default): detect contradictions, do not resolve them.
 *
 * FAMILY EDGE INTEGRITY:
 *   findBrokenFamilyEdges() checks canonical parentChildEdges for missing
 *   parent/child character references and genealogy cycles.
 *   repairBrokenFamilyEdges() delegates removal through
 *   FamilyCommands.removeEdgesById(), preserving the family mutation boundary.
 *   This is source-level behavior; callers still own persistence and tests
 *   must verify representative data and failure paths.
 *
 * DEPENDENCIES (all REQUIRED):
 *   - accessors.js: getCharacters, getPlaces, getRanks, getRoles,
 *                   getHouseholds, getCharacterById, getPlaceById
 *
 * DEPENDENCIES (OPTIONAL, guarded at call time):
 *   - relationship-commands.js: RelationshipCommands.remove (used by
 *                               repairBrokenRelationships /
 *                               repairBrokenFriendships so repairs route
 *                               through the mutation boundary instead of
 *                               splicing masterData arrays directly)
 *
 * ICON POLICY: No emojis. No icons.
 *
 * =============================================================================
 * REFACTOR HISTORY:
 *   Current revision:
 *     - findBrokenRelationships / repairBrokenRelationships rewritten to
 *       audit masterData.data.relationships (the canonical collection)
 *       rather than char.relationships (legacy per-character slot).
 *       Dangling check is per participant: participantA and participantB
 *       are each verified against getCharacterById.
 *     - repairBrokenRelationships now routes removals through
 *       RelationshipCommands.remove when available, so the relationship
 *       State indexes (byId / byChar / byType / byPair) and the dirty
 *       flag stay consistent. Falls back to direct array splicing only
 *       when RelationshipCommands is absent (older builds / tests).
 *     - findBrokenFriendships / repairBrokenFriendships rewritten to
 *       audit masterData.data.relationships for type === 'friendship'
 *       with dangling participant ids. Previous implementation scanned
 *       char.friends (legacy slot) and found nothing on current data.
 *     - auditDataIntegrity counts updated: brokenRelationships now
 *       counts dangling-participant findings (one per dangling
 *       participant, so a record with both participants missing counts
 *       as 2). brokenFriendships counts the same way, restricted to
 *       type === 'friendship'.
 *     - The historical repairAllData aggregation has been retired. The
 *       public API is now read-only; private legacy repair functions are
 *       not exposed or invoked by Diagnostics.
 *     - Family edge detection is included in the unified integrity report.
 * =============================================================================
 */

(function() {
    'use strict';

    // =========================================================================
    // 0. DEPENDENCY VERIFICATION
    // =========================================================================

    function _missingDependencies() {
        var required = [
            'getCharacters',
            'getPlaces',
            'getRanks',
            'getRoles',
            'getHouseholds',
            'getCharacterById',
            'getPlaceById'
        ];
        var missing = [];
        for (var i = 0; i < required.length; i++) {
            if (typeof window[required[i]] !== 'function') {
                missing.push(required[i]);
            }
        }
        return missing;
    }

    function _requireDependencies() {
        var missing = _missingDependencies();
        if (missing.length > 0) {
            throw new Error(
                'integrity.js: missing required dependencies: ' + missing.join(', ')
            );
        }
    }

    function _hasId(id) {
        return typeof id === 'string' && id.length > 0;
    }

    function _isMissing(v) {
        return v === undefined || v === null;
    }

    /**
     * Returns the canonical relationship collection from masterData.
     * Defensive: returns [] when masterData is not loaded or the field
     * is not an array.
     * @private
     */
    function _getCanonicalRelationships() {
        if (!window.masterData
            || !window.masterData.data
            || !Array.isArray(window.masterData.data.relationships)) {
            return [];
        }
        return window.masterData.data.relationships;
    }

    // =========================================================================
    // 1. PLACE HIERARCHY
    // =========================================================================

    /**
     * Finds places with broken parent references or circular hierarchies.
     * PURE.
     *
     * For cycles, reports the specific edge that closes the cycle. Only
     * one finding is produced per cycle, so the repairer will detach
     * exactly one parent edge.
     *
     * @returns {Array<{
     *   place: Object,
     *   issue: 'Missing parent'|'Circular parent reference',
     *   refId: string
     * }>}
     */
    function findBrokenPlaceHierarchy() {
        _requireDependencies();
        var places = window.getPlaces();
        var broken = [];

        var placeById = new Map();
        for (var i = 0; i < places.length; i++) {
            if (places[i] && _hasId(places[i].id)) {
                placeById.set(places[i].id, places[i]);
            }
        }

        var reportedCycle = new Set();

        for (var j = 0; j < places.length; j++) {
            var place = places[j];
            if (!place || !_hasId(place.id)) continue;

            if (_hasId(place.parentId) && !window.getPlaceById(place.parentId)) {
                broken.push({
                    place: place,
                    issue: 'Missing parent',
                    refId: place.parentId
                });
                continue;
            }

            if (_hasId(place.parentId)) {
                var seen = new Set();
                seen.add(place.id);
                var current = place;
                while (current && _hasId(current.parentId)) {
                    var parentId = current.parentId;
                    if (seen.has(parentId)) {
                        var cycleKey = _canonicalCycleKey(place.id, current, parentId);
                        if (!reportedCycle.has(cycleKey)) {
                            reportedCycle.add(cycleKey);
                            broken.push({
                                place: current,
                                issue: 'Circular parent reference',
                                refId: parentId
                            });
                        }
                        break;
                    }
                    seen.add(parentId);
                    var next = placeById.get(parentId);
                    if (!next) break;
                    current = next;
                }
            }
        }
        return broken;
    }

    function _canonicalCycleKey(startId, closingPlace, closingParentId) {
        return closingPlace.id + '->' + closingParentId;
    }

    /**
     * Repairs broken place hierarchy. Nulls the specific parent edge that
     * is either dangling or closes a cycle. Detaches exactly one edge per
     * finding.
     * Does NOT persist.
     */
    function repairBrokenPlaceHierarchy() {
        _requireDependencies();
        var broken = findBrokenPlaceHierarchy();
        var repairs = 0;

        for (var i = 0; i < broken.length; i++) {
            var item = broken[i];
            if (item.place.parentId === item.refId) {
                item.place.parentId = null;
                repairs++;
            }
        }
        return repairs;
    }

    // =========================================================================
    // 2. RELATIONSHIPS (canonical collection)
    // =========================================================================
    //
    // Audits masterData.data.relationships. Each record has participantA
    // and participantB; both must resolve via getCharacterById. A record
    // with both participants missing produces two findings (one per
    // dangling participant), because repairing either participant leaves
    // the record in a half-valid state that the caller may want to
    // surface separately.
    //
    // Repairs go through RelationshipCommands.remove when available, so
    // the State's byId / byChar / byType / byPair indexes and the
    // markDataDirty flag stay consistent with the canonical collection.

    /**
     * Finds relationships with missing participant references.
     * PURE.
     *
     * @returns {Array<{
     *   relationship: Object,
     *   participantRole: 'participantA'|'participantB',
     *   refId: string
     * }>}
     */
    function findBrokenRelationships() {
        _requireDependencies();
        var relationships = _getCanonicalRelationships();
        var broken = [];

        for (var i = 0; i < relationships.length; i++) {
            var rel = relationships[i];
            if (!rel || typeof rel !== 'object') continue;

            if (_hasId(rel.participantA) && !window.getCharacterById(rel.participantA)) {
                broken.push({
                    relationship: rel,
                    participantRole: 'participantA',
                    refId: rel.participantA
                });
            }
            if (_hasId(rel.participantB) && !window.getCharacterById(rel.participantB)) {
                broken.push({
                    relationship: rel,
                    participantRole: 'participantB',
                    refId: rel.participantB
                });
            }
        }
        return broken;
    }

    /**
     * Repairs broken relationships by removing them.
     *
     * Preferred path: RelationshipCommands.remove(id) per distinct
     * relationship id. This keeps RelationshipState's indexes and the
     * dirty flag in sync with the canonical collection. If
     * RelationshipCommands is not loaded, falls back to direct array
     * splicing (used by tests and by older builds where State is not
     * the source of truth for the save envelope).
     *
     * Removals are deduplicated by relationship id, because a record
     * with both participants missing produces two findings but only
     * needs one removal.
     *
     * Does NOT persist.
     *
     * @returns {number} number of distinct relationship records removed
     */
    function repairBrokenRelationships() {
        _requireDependencies();
        var broken = findBrokenRelationships();
        if (broken.length === 0) return 0;

        // Deduplicate: one removal per distinct relationship id.
        var ids = [];
        var seen = new Set();
        for (var i = 0; i < broken.length; i++) {
            var relId = broken[i].relationship && broken[i].relationship.id;
            if (!_hasId(relId)) continue;
            if (seen.has(relId)) continue;
            seen.add(relId);
            ids.push(relId);
        }
        if (ids.length === 0) return 0;

        var repairs = 0;

        if (window.RelationshipCommands
            && typeof window.RelationshipCommands.remove === 'function') {
            for (var r = 0; r < ids.length; r++) {
                var res = window.RelationshipCommands.remove(ids[r]);
                if (res && res.success === true) repairs++;
            }
            return repairs;
        }

        // Fallback: direct array splice. Only safe when State is not the
        // canonical source (older builds, tests). Not recommended when
        // RelationshipState is loaded.
        var relationships = _getCanonicalRelationships();
        for (var s = relationships.length - 1; s >= 0; s--) {
            var rec = relationships[s];
            if (!rec || !_hasId(rec.id)) continue;
            if (seen.has(rec.id)) {
                relationships.splice(s, 1);
                repairs++;
            }
        }
        return repairs;
    }

    /**
     * Finds friendships (relationship records with type === 'friendship')
     * that have dangling participant references.
     *
     * This audits the canonical collection, not the legacy char.friends
     * slot. The legacy slot is no longer written.
     *
     * PURE.
     */
    function findBrokenFriendships() {
        _requireDependencies();
        var relationships = _getCanonicalRelationships();
        var broken = [];

        for (var i = 0; i < relationships.length; i++) {
            var rel = relationships[i];
            if (!rel || typeof rel !== 'object') continue;
            if (rel.type !== 'friendship') continue;

            if (_hasId(rel.participantA) && !window.getCharacterById(rel.participantA)) {
                broken.push({
                    relationship: rel,
                    participantRole: 'participantA',
                    refId: rel.participantA
                });
            }
            if (_hasId(rel.participantB) && !window.getCharacterById(rel.participantB)) {
                broken.push({
                    relationship: rel,
                    participantRole: 'participantB',
                    refId: rel.participantB
                });
            }
        }
        return broken;
    }

    /**
     * Repairs broken friendships by removing them through the mutation
     * boundary, same as repairBrokenRelationships.
     * Does NOT persist.
     *
     * @returns {number} number of distinct friendship records removed
     */
    function repairBrokenFriendships() {
        _requireDependencies();
        var broken = findBrokenFriendships();
        if (broken.length === 0) return 0;

        var ids = [];
        var seen = new Set();
        for (var i = 0; i < broken.length; i++) {
            var relId = broken[i].relationship && broken[i].relationship.id;
            if (!_hasId(relId)) continue;
            if (seen.has(relId)) continue;
            seen.add(relId);
            ids.push(relId);
        }
        if (ids.length === 0) return 0;

        var repairs = 0;

        if (window.RelationshipCommands
            && typeof window.RelationshipCommands.remove === 'function') {
            for (var r = 0; r < ids.length; r++) {
                var res = window.RelationshipCommands.remove(ids[r]);
                if (res && res.success === true) repairs++;
            }
            return repairs;
        }

        var relationships = _getCanonicalRelationships();
        for (var s = relationships.length - 1; s >= 0; s--) {
            var rec = relationships[s];
            if (!rec || !_hasId(rec.id)) continue;
            if (rec.type !== 'friendship') continue;
            if (seen.has(rec.id)) {
                relationships.splice(s, 1);
                repairs++;
            }
        }
        return repairs;
    }

    // =========================================================================
    // 3. HOUSEHOLD MEMBERS
    // =========================================================================

    function findBrokenHouseholdMembers() {
        _requireDependencies();
        var households = window.getHouseholds();
        var broken = [];

        for (var i = 0; i < households.length; i++) {
            var household = households[i];

            if (Array.isArray(household.members)) {
                for (var j = 0; j < household.members.length; j++) {
                    var member = household.members[j];
                    if (!member || !_hasId(member.characterId)) continue;
                    if (!window.getCharacterById(member.characterId)) {
                        broken.push({
                            household: household,
                            member: member,
                            index: j,
                            issue: 'Missing member',
                            refId: member.characterId
                        });
                    }
                }
            }
            if (Array.isArray(household.departments)) {
                for (var k = 0; k < household.departments.length; k++) {
                    var dept = household.departments[k];
                    if (!dept || !_hasId(dept.headId)) continue;
                    if (!window.getCharacterById(dept.headId)) {
                        broken.push({
                            household: household,
                            department: dept,
                            departmentIndex: k,
                            issue: 'Missing department head',
                            refId: dept.headId
                        });
                    }
                }
            }
        }
        return broken;
    }

    function repairBrokenHouseholdMembers() {
        _requireDependencies();
        var broken = findBrokenHouseholdMembers();
        if (broken.length === 0) return 0;

        var memberRemovals = new Map();
        var repairs = 0;

        for (var i = 0; i < broken.length; i++) {
            var item = broken[i];

            if (item.issue === 'Missing member') {
                if (!memberRemovals.has(item.household)) {
                    memberRemovals.set(item.household, []);
                }
                memberRemovals.get(item.household).push(item.index);
            } else if (item.issue === 'Missing department head') {
                if (item.department.headId === item.refId) {
                    item.department.headId = null;
                    repairs++;
                }
            }
        }

        memberRemovals.forEach(function(indices, household) {
            indices.sort(function(a, b) { return b - a; });
            for (var k = 0; k < indices.length; k++) {
                household.members.splice(indices[k], 1);
                repairs++;
            }
        });
        return repairs;
    }

    // =========================================================================
    // 4. RANK & ROLE ASSIGNMENTS
    // =========================================================================

    function findBrokenRankAssignments() {
        _requireDependencies();
        var characters = window.getCharacters();
        var ranks = window.getRanks();
        var rankIds = new Set();
        for (var r = 0; r < ranks.length; r++) {
            if (ranks[r] && _hasId(ranks[r].id)) rankIds.add(ranks[r].id);
        }

        var broken = [];

        for (var i = 0; i < characters.length; i++) {
            var char = characters[i];

            if (Array.isArray(char.rankAssignments)) {
                for (var j = 0; j < char.rankAssignments.length; j++) {
                    var assignment = char.rankAssignments[j];
                    if (!assignment || !_hasId(assignment.rankId)) continue;
                    if (!rankIds.has(assignment.rankId)) {
                        broken.push({
                            character: char,
                            assignment: assignment,
                            index: j,
                            issue: 'Broken rank assignment',
                            refId: assignment.rankId
                        });
                    }
                }
            }

            if (_hasId(char.activeRankId) && !rankIds.has(char.activeRankId)) {
                broken.push({
                    character: char,
                    issue: 'Invalid active rank',
                    refId: char.activeRankId
                });
            }
        }
        return broken;
    }

    function repairBrokenRankAssignments() {
        _requireDependencies();
        var broken = findBrokenRankAssignments();
        if (broken.length === 0) return 0;

        var byChar = new Map();
        var repairs = 0;

        for (var i = 0; i < broken.length; i++) {
            var item = broken[i];
            var char = item.character;

            if (item.issue === 'Invalid active rank') {
                if (char.activeRankId === item.refId) {
                    char.activeRankId = null;
                    char.activeRankNumber = null;
                    repairs++;
                }
                continue;
            }

            if (item.issue === 'Broken rank assignment') {
                if (!byChar.has(char)) byChar.set(char, []);
                byChar.get(char).push(item.index);
            }
        }

        byChar.forEach(function(indices, character) {
            indices.sort(function(a, b) { return b - a; });
            for (var k = 0; k < indices.length; k++) {
                character.rankAssignments.splice(indices[k], 1);
                repairs++;
            }
        });
        return repairs;
    }

    function findBrokenRoleAssignments() {
        _requireDependencies();
        var characters = window.getCharacters();
        var roles = window.getRoles();
        var roleIds = new Set();
        for (var r = 0; r < roles.length; r++) {
            if (roles[r] && _hasId(roles[r].id)) roleIds.add(roles[r].id);
        }

        var broken = [];
        for (var i = 0; i < characters.length; i++) {
            var char = characters[i];
            if (!Array.isArray(char.professions)) continue;
            for (var j = 0; j < char.professions.length; j++) {
                var prof = char.professions[j];
                if (!prof || !_hasId(prof.id)) continue;
                if (!roleIds.has(prof.id)) {
                    broken.push({ character: char, profession: prof, index: j });
                }
            }
        }
        return broken;
    }

    function repairBrokenRoleAssignments() {
        _requireDependencies();
        var broken = findBrokenRoleAssignments();
        if (broken.length === 0) return 0;

        var byChar = new Map();
        for (var i = 0; i < broken.length; i++) {
            var item = broken[i];
            if (!byChar.has(item.character)) byChar.set(item.character, []);
            byChar.get(item.character).push(item.index);
        }

        var repairs = 0;
        byChar.forEach(function(indices, character) {
            indices.sort(function(a, b) { return b - a; });
            for (var k = 0; k < indices.length; k++) {
                character.professions.splice(indices[k], 1);
                repairs++;
            }
        });
        return repairs;
    }

    // =========================================================================
    // 5. APPRENTICESHIPS
    // =========================================================================

    function findBrokenApprenticeships() {
        _requireDependencies();
        var characters = window.getCharacters();
        var broken = [];

        for (var i = 0; i < characters.length; i++) {
            var char = characters[i];

            if (_hasId(char.masterId) && !window.getCharacterById(char.masterId)) {
                broken.push({
                    character: char,
                    issue: 'Missing master',
                    refId: char.masterId,
                    category: 'dangling'
                });
            }

            if (Array.isArray(char.apprentices)) {
                for (var j = 0; j < char.apprentices.length; j++) {
                    var apprenticeId = char.apprentices[j];
                    if (!_hasId(apprenticeId)) continue;
                    var apprentice = window.getCharacterById(apprenticeId);
                    if (!apprentice) {
                        broken.push({
                            character: char,
                            issue: 'Missing apprentice',
                            refId: apprenticeId,
                            index: j,
                            category: 'dangling'
                        });
                    } else if (apprentice.masterId !== char.id) {
                        broken.push({
                            character: char,
                            apprentice: apprentice,
                            issue: 'Mismatched apprentice reference',
                            category: 'contradictory'
                        });
                    }
                }
            }
        }
        return broken;
    }

    var _VALID_APPRENTICESHIP_POLICIES = ['report', 'trustMasterList', 'trustApprenticeId'];

    function repairBrokenApprenticeships(options) {
        if (_isMissing(options)) {
            options = {};
        } else if (typeof options !== 'object' || Array.isArray(options)) {
            throw new Error('repairBrokenApprenticeships: options must be an object');
        }

        var policy = _isMissing(options.conflictPolicy) ? 'report' : options.conflictPolicy;
        if (_VALID_APPRENTICESHIP_POLICIES.indexOf(policy) === -1) {
            throw new Error(
                'repairBrokenApprenticeships: unknown conflictPolicy "' + policy + '". ' +
                'Expected one of: ' + _VALID_APPRENTICESHIP_POLICIES.join(', ')
            );
        }

        _requireDependencies();
        var broken = findBrokenApprenticeships();
        if (broken.length === 0) {
            return { repairs: 0, contradictions: [] };
        }

        var byChar = new Map();
        var repairs = 0;

        for (var i = 0; i < broken.length; i++) {
            var item = broken[i];

            if (item.issue === 'Missing master') {
                if (item.character.masterId === item.refId) {
                    item.character.masterId = null;
                    repairs++;
                }
            } else if (item.issue === 'Missing apprentice') {
                if (!byChar.has(item.character)) byChar.set(item.character, []);
                byChar.get(item.character).push(item.index);
            }
        }

        byChar.forEach(function(indices, character) {
            indices.sort(function(a, b) { return b - a; });
            for (var k = 0; k < indices.length; k++) {
                character.apprentices.splice(indices[k], 1);
                repairs++;
            }
        });

        var contradictions = [];

        if (policy === 'trustMasterList') {
            repairs += _reconcileByMasterList();
        } else if (policy === 'trustApprenticeId') {
            repairs += _reconcileByApprenticeId();
        } else {
            for (var j = 0; j < broken.length; j++) {
                if (broken[j].category === 'contradictory') {
                    contradictions.push(broken[j]);
                }
            }
        }

        return { repairs: repairs, contradictions: contradictions };
    }

    function _reconcileByMasterList() {
        var characters = window.getCharacters();
        var authoritativeMasterId = new Map();

        for (var i = 0; i < characters.length; i++) {
            var master = characters[i];
            if (!Array.isArray(master.apprentices)) continue;
            for (var j = 0; j < master.apprentices.length; j++) {
                var apprenticeId = master.apprentices[j];
                if (!_hasId(apprenticeId)) continue;
                authoritativeMasterId.set(apprenticeId, master.id);
            }
        }

        var repairs = 0;
        for (var k = 0; k < characters.length; k++) {
            var char = characters[k];
            var expected = authoritativeMasterId.has(char.id)
                ? authoritativeMasterId.get(char.id)
                : null;
            if (char.masterId !== expected) {
                char.masterId = expected;
                repairs++;
            }
        }
        return repairs;
    }

    function _reconcileByApprenticeId() {
        var characters = window.getCharacters();
        var authoritativeApprentices = new Map();

        for (var i = 0; i < characters.length; i++) {
            var char = characters[i];
            if (!_hasId(char.masterId)) continue;
            if (!authoritativeApprentices.has(char.masterId)) {
                authoritativeApprentices.set(char.masterId, []);
            }
            authoritativeApprentices.get(char.masterId).push(char.id);
        }

        var repairs = 0;
        for (var k = 0; k < characters.length; k++) {
            var master = characters[k];
            var expected = authoritativeApprentices.get(master.id) || [];
            if (!_arraysEqualAsSets(master.apprentices || [], expected)) {
                master.apprentices = expected.slice();
                repairs++;
            }
        }
        return repairs;
    }

    function _arraysEqualAsSets(a, b) {
        if (!Array.isArray(a) || !Array.isArray(b)) return false;
        if (a.length !== b.length) return false;
        var setA = new Set(a);
        for (var i = 0; i < b.length; i++) {
            if (!setA.has(b[i])) return false;
        }
        return true;
    }

    // =========================================================================
    // 5B. FAMILY EDGES (canonical parentChildEdges)
    // =========================================================================

    function findBrokenFamilyEdges() {
        _requireDependencies();
        var edges = window.FamilyState && typeof window.FamilyState.snapshot === 'function'
            ? window.FamilyState.snapshot()
            : (window.masterData && window.masterData.data && Array.isArray(window.masterData.data.parentChildEdges)
                ? window.masterData.data.parentChildEdges : []);
        var characters = window.getCharacters(), characterIds = new Set();
        characters.forEach(function(c) { if (c && _hasId(c.id)) characterIds.add(c.id); });
        var broken = [], graph = new Map();
        edges.forEach(function(edge) {
            if (!edge || typeof edge !== 'object') return;
            if (!_hasId(edge.parentId) || !characterIds.has(edge.parentId))
                broken.push({ edge: edge, edgeId: edge.id, issue: 'Missing parent', refId: edge.parentId || null });
            if (!_hasId(edge.childId) || !characterIds.has(edge.childId))
                broken.push({ edge: edge, edgeId: edge.id, issue: 'Missing child', refId: edge.childId || null });
            if (_hasId(edge.parentId) && _hasId(edge.childId) && characterIds.has(edge.parentId) && characterIds.has(edge.childId)) {
                if (!graph.has(edge.parentId)) graph.set(edge.parentId, []);
                graph.get(edge.parentId).push({ childId: edge.childId, edge: edge });
            }
        });
        var color = new Map();
        function visit(id) {
            color.set(id, 1);
            (graph.get(id) || []).forEach(function(link) {
                if (color.get(link.childId) === 1)
                    broken.push({ edge: link.edge, edgeId: link.edge.id, issue: 'Genealogy cycle', refId: link.childId });
                else if (!color.get(link.childId)) visit(link.childId);
            });
            color.set(id, 2);
        }
        graph.forEach(function(_, id) { if (!color.get(id)) visit(id); });
        return broken;
    }

    function repairBrokenFamilyEdges() {
        _requireDependencies();
        var broken = findBrokenFamilyEdges();
        if (!broken.length) return 0;
        var ids = Array.from(new Set(broken.map(function(item) { return item.edgeId; }).filter(_hasId)));
        if (!ids.length) return 0;
        if (!window.FamilyCommands || typeof window.FamilyCommands.removeEdgesById !== 'function')
            throw new Error('integrity.js: FamilyCommands.removeEdgesById is required for family repair.');
        var result = window.FamilyCommands.removeEdgesById(ids);
        if (!result || result.success !== true)
            throw new Error('integrity.js: family edge repair failed: ' + (result && result.reason || 'unknown error'));
        return result.removedCount || 0;
    }



    // =========================================================================
    // 6. UNIFIED, READ-ONLY INTEGRITY REPORT
    // =========================================================================

    /**
     * Normalises the legacy domain finders into a stable report contract.
     * This function and every finder it invokes are read-only.
     *
     * Repair is deliberately not exposed through this report API. Existing
     * repair functions mutate immediately and do not provide a complete
     * preview/transaction boundary. They must not be wired to a user-facing
     * button until a separate preview + transactional commit workflow exists.
     */
    function auditDataIntegrity() {
        _requireDependencies();
        var data = window.masterData && window.masterData.data;
        if (!data || typeof data !== 'object') {
            throw new Error('integrity.js: masterData.data is unavailable');
        }

        var issues = [];
        var validatorErrors = [];

        function addIssue(issue) {
            issues.push(issue);
        }

        function normaliseFinder(code, domain, findings, describe) {
            findings.forEach(function(item) {
                var details = describe(item);
                addIssue({
                    id: code + ':' + String(issues.length + 1),
                    code: code,
                    severity: details.severity || 'error',
                    domain: domain,
                    recordType: details.recordType || 'record',
                    recordId: details.recordId || null,
                    recordLabel: details.recordLabel || details.recordId || 'Unknown record',
                    field: details.field || null,
                    targetId: details.targetId || null,
                    message: details.message || item.issue || code,
                    repair: 'manual-review',
                    historical: false
                });
            });
        }

        function runFinder(code, domain, finder, describe) {
            try {
                normaliseFinder(code, domain, finder(), describe);
            } catch (error) {
                validatorErrors.push({
                    code: 'validator-failed:' + code,
                    severity: 'error',
                    domain: domain,
                    recordType: 'validator',
                    recordId: null,
                    recordLabel: code,
                    field: null,
                    targetId: null,
                    message: 'Integrity check could not complete: ' + (error && error.message || String(error)),
                    repair: 'unavailable',
                    historical: false
                });
            }
        }

        runFinder('place-parent', 'locations', findBrokenPlaceHierarchy, function(item) {
            return {
                recordType: 'place',
                recordId: item.place && item.place.id,
                recordLabel: item.place && (item.place.displayName || item.place.name || item.place.id),
                field: 'parentId',
                targetId: item.refId,
                message: item.issue
            };
        });

        runFinder('relationship-participant', 'relationships', findBrokenRelationships, function(item) {
            return {
                recordType: 'relationship',
                recordId: item.relationship && item.relationship.id,
                recordLabel: item.relationship && item.relationship.id,
                field: item.participantRole,
                targetId: item.refId,
                message: 'Relationship has a missing character participant'
            };
        });

        runFinder('household-member', 'households', findBrokenHouseholdMembers, function(item) {
            var memberIssue = item.issue === 'Missing member';
            return {
                recordType: 'household',
                recordId: item.household && item.household.id,
                recordLabel: item.household && (item.household.name || item.household.id),
                field: memberIssue ? 'members[' + item.index + '].characterId' : 'departments[' + item.departmentIndex + '].headId',
                targetId: item.refId,
                message: item.issue
            };
        });

        runFinder('rank-assignment', 'government', findBrokenRankAssignments, function(item) {
            return {
                recordType: 'character',
                recordId: item.character && item.character.id,
                recordLabel: item.character && (item.character.name || item.character.id),
                field: item.issue === 'Invalid active rank' ? 'activeRankId' : 'rankAssignments[' + item.index + '].rankId',
                targetId: item.refId,
                message: item.issue || 'Broken rank assignment'
            };
        });

        runFinder('role-assignment', 'roles', findBrokenRoleAssignments, function(item) {
            return {
                recordType: 'character',
                recordId: item.character && item.character.id,
                recordLabel: item.character && (item.character.name || item.character.id),
                field: 'professions[' + item.index + '].id',
                targetId: item.profession && item.profession.id,
                message: 'Character profession refers to a missing role'
            };
        });

        runFinder('apprenticeship', 'roles', findBrokenApprenticeships, function(item) {
            var contradictory = item.category === 'contradictory';
            return {
                severity: contradictory ? 'warning' : 'error',
                recordType: 'character',
                recordId: item.character && item.character.id,
                recordLabel: item.character && (item.character.name || item.character.id),
                field: item.issue === 'Missing master' ? 'masterId' : 'apprentices',
                targetId: item.refId || (item.apprentice && item.apprentice.id),
                message: item.issue
            };
        });

        runFinder('family-edge', 'family', findBrokenFamilyEdges, function(item) {
            var field = item.issue === 'Missing parent' ? 'parentId'
                : item.issue === 'Missing child' ? 'childId' : 'parentChildEdges';
            return {
                recordType: 'family-edge',
                recordId: item.edgeId || null,
                recordLabel: item.edgeId || 'Family edge without an ID',
                field: field,
                targetId: item.refId,
                message: item.issue
            };
        });

        // Duplicate and missing IDs make every ID-based lookup ambiguous.
        // Check only canonical entity collections; keyed maps and historical
        // snapshots are intentionally not treated as entity arrays.
        var idCollections = [
            ['characters', 'characters'],
            ['places', 'locations'],
            ['households', 'households'],
            ['roles', 'roles'],
            ['ranks', 'government'],
            ['cultures', 'culture'],
            ['religions', 'religion'],
            ['educationalInstitutions', 'education'],
            ['enterprises', 'industry'],
            ['governmentDepartments', 'government'],
            ['governmentTypes', 'government'],
            ['governments', 'government'],
            ['householdPositions', 'households'],
            ['householdAssignments', 'households'],
            ['residences', 'residences'],
            ['placesOfWorship', 'religion'],
            ['enterpriseTypes', 'industry'],
            ['locationTypes', 'locations'],
            ['relationships', 'relationships'],
            ['parentChildEdges', 'family'],
            ['pregnancyRecords', 'family'],
            ['surrogacyArrangements', 'family'],
            ['adoptionRecords', 'family'],
            ['crimes', 'crime'],
            ['vendettas', 'crime'],
            ['disasters', 'disaster'],
            ['eventLog', 'events']
        ];

        idCollections.forEach(function(spec) {
            var collectionName = spec[0], domain = spec[1];
            var records = Array.isArray(data[collectionName]) ? data[collectionName] : [];
            var firstById = new Map();
            records.forEach(function(record, index) {
                if (!record || typeof record !== 'object') {
                    addIssue({
                        id: 'invalid-record:' + collectionName + ':' + index,
                        code: 'invalid-record',
                        severity: 'error',
                        domain: domain,
                        recordType: collectionName,
                        recordId: null,
                        recordLabel: collectionName + '[' + index + ']',
                        field: null,
                        targetId: null,
                        message: 'Collection contains a non-object record',
                        repair: 'manual-review',
                        historical: false
                    });
                    return;
                }
                if (!_hasId(record.id)) {
                    addIssue({
                        id: 'missing-id:' + collectionName + ':' + index,
                        code: 'missing-id',
                        severity: 'error',
                        domain: domain,
                        recordType: collectionName,
                        recordId: null,
                        recordLabel: record.name || collectionName + '[' + index + ']',
                        field: 'id',
                        targetId: null,
                        message: 'Canonical record has no usable string ID',
                        repair: 'manual-review',
                        historical: false
                    });
                    return;
                }
                if (firstById.has(record.id)) {
                    addIssue({
                        id: 'duplicate-id:' + collectionName + ':' + record.id + ':' + index,
                        code: 'duplicate-id',
                        severity: 'critical',
                        domain: domain,
                        recordType: collectionName,
                        recordId: record.id,
                        recordLabel: record.name || record.id,
                        field: 'id',
                        targetId: record.id,
                        message: 'Duplicate ID also appears at index ' + firstById.get(record.id),
                        repair: 'manual-review',
                        historical: false
                    });
                } else {
                    firstById.set(record.id, index);
                }
            });
        });

        // Current character location is a live reference. Historical event,
        // crime, disaster, and vendetta locations are deliberately excluded.
        var placeIds = new Set((Array.isArray(data.places) ? data.places : [])
            .filter(function(place) { return place && _hasId(place.id); })
            .map(function(place) { return place.id; }));
        (Array.isArray(data.characters) ? data.characters : []).forEach(function(character) {
            if (character && _hasId(character.currentLocationId) && !placeIds.has(character.currentLocationId)) {
                addIssue({
                    id: 'character-location:' + character.id,
                    code: 'character-location',
                    severity: 'error',
                    domain: 'locations',
                    recordType: 'character',
                    recordId: character.id || null,
                    recordLabel: character.name || character.id || 'Unnamed character',
                    field: 'currentLocationId',
                    targetId: character.currentLocationId,
                    message: 'Character current location does not resolve to a live place',
                    repair: 'manual-review',
                    historical: false
                });
            }
        });

        function records(key) {
            return Array.isArray(data[key]) ? data[key] : [];
        }
        function has(targets, id) {
            return _hasId(id) && targets.has(id);
        }
        function idSet(list) {
            return new Set(list.filter(function(record) {
                return record && _hasId(record.id);
            }).map(function(record) { return record.id; }));
        }
        function addReference(code, domain, recordType, record, field, targetId, message, severity) {
            addIssue({
                id: code + ':' + String(issues.length + 1),
                code: code,
                severity: severity || 'error',
                domain: domain,
                recordType: recordType,
                recordId: record && record.id || null,
                recordLabel: record && (record.name || record.displayName || record.id) || recordType,
                field: field,
                targetId: targetId || null,
                message: message,
                repair: 'manual-review',
                historical: false
            });
        }
        function addHistoricalReference(code, recordType, record, field, targetId, message, domain) {
            addIssue({
                id: code + ':' + String(issues.length + 1),
                code: code,
                severity: 'warning',
                domain: domain || (recordType === 'disaster' ? 'disaster' : 'crime'),
                recordType: recordType,
                recordId: record && record.id || null,
                recordLabel: record && (record.name || record.id) || recordType,
                field: field,
                targetId: targetId || null,
                message: message,
                repair: 'preserve-provenance',
                historical: true
            });
        }

        var characters = records('characters');
        var places = records('places');
        var households = records('households');
        var householdPositions = records('householdPositions');
        var householdAssignments = records('householdAssignments');
        var residences = records('residences');
        var roles = records('roles');
        var ranks = records('ranks');
        var religions = records('religions');
        var cultures = records('cultures');
        var governmentTypes = records('governmentTypes');
        var departments = records('governmentDepartments');
        var enterprises = records('enterprises');
        var enterpriseTypes = records('enterpriseTypes');
        var institutions = records('educationalInstitutions');
        var worshipPlaces = records('placesOfWorship');
        var crimes = records('crimes');
        var vendettas = records('vendettas');
        var disasters = records('disasters');
        var eventLog = records('eventLog');
        var crimeConstants = window.CrimeConstants;
        if ((crimes.length || vendettas.length) && !crimeConstants) {
            validatorErrors.push({
                code: 'validator-failed:crime-constants',
                severity: 'error',
                domain: 'crime',
                recordType: 'validator',
                recordId: null,
                recordLabel: 'crime-constants',
                field: null,
                targetId: null,
                message: 'Crime constants did not load; vendetta lifecycle thresholds could not be validated',
                repair: 'unavailable',
                historical: false
            });
        }
        if (data.crimes != null && !Array.isArray(data.crimes)) {
            addReference('crimes-collection-shape', 'crime', 'world', data, 'crimes',
                null, 'Canonical crimes collection must be an array');
        }
        if (data.vendettas != null && !Array.isArray(data.vendettas)) {
            addReference('vendettas-collection-shape', 'crime', 'world', data, 'vendettas',
                null, 'Canonical vendettas collection must be an array');
        }
        if (data.disasters != null && !Array.isArray(data.disasters)) {
            addReference('disasters-collection-shape', 'disaster', 'world', data, 'disasters',
                null, 'Canonical disasters collection must be an array');
        }
        var characterIds = idSet(characters);
        var placeIds = idSet(places);
        var householdIds = idSet(households);
        var householdById = new Map();
        households.forEach(function(household) {
            if (household && _hasId(household.id)) householdById.set(household.id, household);
        });
        var residenceIds = idSet(residences);
        var roleIds = idSet(roles);
        var rankIds = idSet(ranks);
        var religionIds = idSet(religions);
        var cultureIds = idSet(cultures);
        var governmentTypeIds = idSet(governmentTypes);
        var enterpriseIds = idSet(enterprises);
        var enterpriseTypeIds = idSet(enterpriseTypes);
        var institutionIds = idSet(institutions);
        var worshipIds = idSet(worshipPlaces);

        // Crime records are historical event records. Their actor and
        // location IDs are retained as provenance; missing targets are warnings,
        // never automatic cleanup candidates. Record lifecycle invariants still
        // matter because CrimeState refuses malformed canonical records.
        crimes.forEach(function(crime, index) {
            if (!crime || typeof crime !== 'object' || Array.isArray(crime)) return;
            if (crime.year != null && (typeof crime.year !== 'number' || !Number.isFinite(crime.year))) {
                addReference('crime-year-invalid', 'crime', 'crime', crime, 'year',
                    crime.year, 'Crime year must be a finite number');
            }
            if (crime.solved != null && typeof crime.solved !== 'boolean') {
                addReference('crime-solved-invalid', 'crime', 'crime', crime, 'solved',
                    crime.solved, 'Crime solved flag must be boolean');
            }
            if (crime.solved === true &&
                (typeof crime.solvedAt !== 'number' || !Number.isFinite(crime.solvedAt))) {
                addReference('crime-solved-at-missing', 'crime', 'crime', crime, 'solvedAt',
                    crime.solvedAt, 'Solved crime requires a finite solvedAt year');
            }
            if (crime.solved === false && crime.solvedAt != null) {
                addReference('crime-solved-at-inconsistent', 'crime', 'crime', crime, 'solvedAt',
                    crime.solvedAt, 'Unsolved crime cannot have a solvedAt year');
            }
            if (crime.year != null && crime.solvedAt != null &&
                typeof crime.year === 'number' && typeof crime.solvedAt === 'number' &&
                crime.solvedAt < crime.year) {
                addReference('crime-solved-before-recorded', 'crime', 'crime', crime, 'solvedAt',
                    crime.solvedAt, 'Crime cannot be solved before it was recorded');
            }
            ['witnesses', 'evidence', 'violatedLaws'].forEach(function(field) {
                if (crime[field] != null && !Array.isArray(crime[field])) {
                    addReference('crime-' + field + '-shape', 'crime', 'crime', crime, field,
                        null, 'Crime ' + field + ' must be an array');
                }
            });
            if (crime.severity != null &&
                (typeof crime.severity !== 'number' || !Number.isFinite(crime.severity))) {
                addReference('crime-severity-invalid', 'crime', 'crime', crime, 'severity',
                    crime.severity, 'Crime severity must be a finite number or null');
            }
            if (crime.metadata != null &&
                (typeof crime.metadata !== 'object' || Array.isArray(crime.metadata))) {
                addReference('crime-metadata-shape', 'crime', 'crime', crime, 'metadata',
                    null, 'Crime metadata must be an object');
            }
            [['perpetratorId', 'perpetrator'], ['victimId', 'victim']].forEach(function(spec) {
                var actorId = crime[spec[0]];
                if (_hasId(actorId) && !has(characterIds, actorId)) {
                    addHistoricalReference('crime-actor-provenance', 'crime', crime, spec[0],
                        actorId, 'Historical crime ' + spec[1] + ' ID no longer resolves; preserve the recorded identity snapshot');
                }
            });
            if (_hasId(crime.locationId) && !has(placeIds, crime.locationId)) {
                addHistoricalReference('crime-location-provenance', 'crime', crime, 'locationId',
                    crime.locationId, 'Historical crime location no longer resolves; preserve the recorded location snapshot');
            }
        });

        // An unresolved vendetta still depends on both participating
        // households. Resolved vendettas and all named character/death actors
        // are historical snapshots and retain their IDs as provenance.
        vendettas.forEach(function(vendetta) {
            if (!vendetta || typeof vendetta !== 'object' || Array.isArray(vendetta)) return;
            var statusDefinitions = crimeConstants && crimeConstants.VENDETTA_STATUS
                ? crimeConstants.VENDETTA_STATUS : { ACTIVE: 'active', ESCALATED: 'escalated', RESOLVED: 'resolved' };
            var validStatuses = Object.keys(statusDefinitions).map(function(key) { return statusDefinitions[key]; });
            var resolvedStatus = statusDefinitions.RESOLVED;
            var escalatedStatus = statusDefinitions.ESCALATED;
            if (vendetta.status != null && validStatuses.indexOf(vendetta.status) === -1) {
                addReference('vendetta-status-invalid', 'crime', 'vendetta', vendetta,
                    'status', vendetta.status, 'Vendetta status must be active, escalated or resolved');
            }
            if (!_hasId(vendetta.householdAId) || !_hasId(vendetta.householdBId) ||
                vendetta.householdAId === vendetta.householdBId) {
                addReference('vendetta-households-invalid', 'crime', 'vendetta', vendetta,
                    'householdAId/householdBId', null,
                    'Vendetta requires two distinct household IDs');
            } else {
                [vendetta.householdAId, vendetta.householdBId].forEach(function(householdId, index) {
                    if (has(householdIds, householdId)) return;
                    if (vendetta.status === resolvedStatus) {
                        addHistoricalReference('vendetta-household-provenance', 'vendetta', vendetta,
                            index === 0 ? 'householdAId' : 'householdBId', householdId,
                            'Resolved vendetta household ID no longer resolves; preserve historical provenance');
                    } else {
                        addReference('vendetta-household', 'crime', 'vendetta', vendetta,
                            index === 0 ? 'householdAId' : 'householdBId', householdId,
                            'Unresolved vendetta references a missing household');
                    }
                });
            }
            ['startedYear', 'escalatedAt', 'resolvedAt'].forEach(function(field) {
                if (vendetta[field] != null &&
                    (typeof vendetta[field] !== 'number' || !Number.isFinite(vendetta[field]))) {
                    addReference('vendetta-' + field + '-invalid', 'crime', 'vendetta', vendetta,
                        field, vendetta[field], 'Vendetta ' + field + ' must be finite');
                }
            });
            if (vendetta.deaths != null && !Array.isArray(vendetta.deaths)) {
                addReference('vendetta-deaths-shape', 'crime', 'vendetta', vendetta,
                    'deaths', null, 'Vendetta deaths must be an array');
            }
            var deaths = Array.isArray(vendetta.deaths) ? vendetta.deaths : [];
            deaths.forEach(function(death, index) {
                if (!death || typeof death !== 'object' || Array.isArray(death)) {
                    addReference('vendetta-death-entry', 'crime', 'vendetta', vendetta,
                        'deaths[' + index + ']', null, 'Vendetta death entry must be an object');
                    return;
                }
                if (death.year != null &&
                    (typeof death.year !== 'number' || !Number.isFinite(death.year))) {
                    addReference('vendetta-death-year', 'crime', 'vendetta', vendetta,
                        'deaths[' + index + '].year', death.year, 'Vendetta death year must be finite');
                }
                [['victimId', 'victim'], ['killerId', 'killer']].forEach(function(spec) {
                    var actorId = death[spec[0]];
                    if (_hasId(actorId) && !has(characterIds, actorId)) {
                        addHistoricalReference('vendetta-death-actor-provenance', 'vendetta', vendetta,
                            'deaths[' + index + '].' + spec[0], actorId,
                            'Historical vendetta death ' + spec[1] + ' ID no longer resolves; preserve provenance');
                    }
                });
            });
            [['characterAId', 'characterA'], ['characterBId', 'characterB']].forEach(function(spec) {
                var actorId = vendetta[spec[0]];
                if (_hasId(actorId) && !has(characterIds, actorId)) {
                    addHistoricalReference('vendetta-character-provenance', 'vendetta', vendetta,
                        spec[0], actorId, 'Historical vendetta participant ID no longer resolves; preserve provenance');
                }
            });
            if (vendetta.status === resolvedStatus && vendetta.resolvedAt == null) {
                addReference('vendetta-resolved-at-missing', 'crime', 'vendetta', vendetta,
                    'resolvedAt', null, 'Resolved vendetta requires a resolvedAt year');
            }
            if (vendetta.status === escalatedStatus && vendetta.escalatedAt == null) {
                addReference('vendetta-escalated-at-missing', 'crime', 'vendetta', vendetta,
                    'escalatedAt', null, 'Escalated vendetta requires an escalatedAt year');
            }
            var escalationThreshold = crimeConstants && Number.isFinite(crimeConstants.VENDETTA_ESCALATION_THRESHOLD)
                ? crimeConstants.VENDETTA_ESCALATION_THRESHOLD : 3;
            if (vendetta.status === escalatedStatus && deaths.length < escalationThreshold) {
                addReference('vendetta-escalation-threshold', 'crime', 'vendetta', vendetta,
                    'deaths', deaths.length, 'Escalated vendetta has not reached the canonical death threshold of ' + escalationThreshold, 'warning');
            }
        });



        // Disaster and EventLog records are historical snapshots. Their
        // location/actor/entity IDs must not be deleted merely because a live
        // entity is later removed. Validate record structure and lifecycle
        // metadata, and surface unresolved disaster locations as provenance.
        disasters.forEach(function(disaster) {
            if (!disaster || typeof disaster !== 'object' || Array.isArray(disaster)) return;
            var quoted = /claiming (\d+) lives/.exec(disaster.description || '');
            if (quoted && typeof disaster.deaths === 'number' &&
                Number(quoted[1]) !== disaster.deaths) {
                addReference('disaster-description-toll-mismatch', 'disaster', 'disaster',
                    disaster, 'description', quoted[1],
                    'Description quotes ' + quoted[1] + ' deaths but the record holds ' + disaster.deaths);
            }
            if (typeof disaster.year !== 'number' || !Number.isFinite(disaster.year)) {
                addReference('disaster-year-invalid', 'disaster', 'disaster', disaster,
                    'year', disaster.year, 'Disaster requires a finite numeric year');
            }
            ['severity', 'deaths', 'population', 'prosperityLoss', 'crimeIncrease',
                'schoolsDestroyed', 'actualDeaths', 'featuresDestroyed', 'enterprisesDestroyed',
                'residencesDemolished', 'householdsDestroyed', 'totalLoss',
                'structuralDamageStartedAt', 'structuralDamageCompletedAt'].forEach(function(field) {
                if (disaster[field] != null &&
                    (typeof disaster[field] !== 'number' || !Number.isFinite(disaster[field]))) {
                    addReference('disaster-' + field + '-invalid', 'disaster', 'disaster',
                        disaster, field, disaster[field], 'Disaster ' + field + ' must be a finite number');
                }
            });
            if (_hasId(disaster.locationId) && !has(placeIds, disaster.locationId)) {
                addHistoricalReference('disaster-location-provenance', 'disaster', disaster,
                    'locationId', disaster.locationId,
                    'Historical disaster location no longer resolves; preserve the recorded location snapshot',
                    'disaster');
            }
            if (disaster.metadata != null &&
                (typeof disaster.metadata !== 'object' || Array.isArray(disaster.metadata))) {
                addReference('disaster-metadata-shape', 'disaster', 'disaster', disaster,
                    'metadata', null, 'Disaster metadata must be an object');
            }
            ['structuralDamageSkippedSystems', 'structuralDamageFailures', 'effectFailures'].forEach(function(field) {
                if (disaster[field] != null && !Array.isArray(disaster[field])) {
                    addReference('disaster-' + field + '-shape', 'disaster', 'disaster',
                        disaster, field, null, 'Disaster ' + field + ' must be an array');
                }
            });
            if (disaster.effectsStatus != null &&
                ['complete', 'partial', 'failed', 'pending'].indexOf(disaster.effectsStatus) === -1) {
                addReference('disaster-effects-status', 'disaster', 'disaster',
                    disaster, 'effectsStatus', disaster.effectsStatus, 'Disaster effectsStatus is invalid');
            }
            if (disaster.structuralDamageStatus != null &&
                ['in_progress', 'complete', 'partial'].indexOf(disaster.structuralDamageStatus) === -1) {
                addReference('disaster-structural-status', 'disaster', 'disaster',
                    disaster, 'structuralDamageStatus', disaster.structuralDamageStatus,
                    'Disaster structuralDamageStatus is invalid');
            }
            if (disaster.structuralDamageStatus === 'in_progress' &&
                disaster.structuralDamageStartedAt == null) {
                addReference('disaster-structural-start-missing', 'disaster', 'disaster',
                    disaster, 'structuralDamageStartedAt', null,
                    'In-progress structural damage requires a start timestamp');
            }
            if (['complete', 'partial'].indexOf(disaster.structuralDamageStatus) !== -1 &&
                disaster.structuralDamageCompletedAt == null) {
                addReference('disaster-structural-completion-missing', 'disaster', 'disaster',
                    disaster, 'structuralDamageCompletedAt', null,
                    'Completed or partial structural damage requires a completion timestamp');
            }
            var damage = disaster.structuralDamage;
            if (!damage || typeof damage !== 'object' || Array.isArray(damage)) {
                addReference('disaster-structural-damage-shape', 'disaster', 'disaster',
                    disaster, 'structuralDamage', null, 'Disaster structuralDamage must be an object');
                return;
            }
            var destructionList = damage.destructionList || {};
            ['features', 'schools', 'enterprises', 'residences', 'households'].forEach(function(field) {
                if (!Array.isArray(destructionList[field])) {
                    addReference('disaster-destruction-list-shape', 'disaster', 'disaster',
                        disaster, 'structuralDamage.destructionList.' + field, null,
                        'Disaster destruction list ' + field + ' must be an array');
                }
            });
            [
                ['featuresDestroyed', 'features'],
                ['schoolsDestroyed', 'schools'],
                ['enterprisesDestroyed', 'enterprises'],
                ['residencesDemolished', 'residences'],
                ['householdsDestroyed', 'households']
            ].forEach(function(pair) {
                var count = damage[pair[0]];
                var list = destructionList[pair[1]];
                if (typeof count !== 'number' || !Number.isFinite(count)) {
                    addReference('disaster-damage-count-invalid', 'disaster', 'disaster',
                        disaster, 'structuralDamage.' + pair[0], count,
                        'Disaster structural damage count must be finite');
                } else if (Array.isArray(list) && count !== list.length) {
                    addReference('disaster-damage-count-mismatch', 'disaster', 'disaster',
                        disaster, 'structuralDamage.' + pair[0], count,
                        'Disaster structural damage count disagrees with its destruction list', 'warning');
                }
            });
            if (typeof damage.totalLoss !== 'number' || !Number.isFinite(damage.totalLoss)) {
                addReference('disaster-damage-total-loss', 'disaster', 'disaster',
                    disaster, 'structuralDamage.totalLoss', damage.totalLoss,
                    'Disaster structural damage totalLoss must be finite');
            }
        });
        if (data.eventLog != null && !Array.isArray(data.eventLog)) {
            addReference('event-log-collection-shape', 'events', 'world', data, 'eventLog',
                null, 'Canonical eventLog must be an array');
        }
        eventLog.forEach(function(event) {
            if (!event || typeof event !== 'object' || Array.isArray(event)) return;
            if (typeof event.year !== 'number' || !Number.isFinite(event.year)) {
                addReference('event-log-year-invalid', 'events', 'event', event,
                    'year', event.year, 'EventLog record requires a finite numeric year');
            }
            ['category', 'type', 'message'].forEach(function(field) {
                if (typeof event[field] !== 'string') {
                    addReference('event-log-' + field + '-shape', 'events', 'event',
                        event, field, event[field], 'EventLog ' + field + ' must be a string');
                }
            });
            if (event.subjects != null && !Array.isArray(event.subjects)) {
                addReference('event-log-subjects-shape', 'events', 'event',
                    event, 'subjects', null, 'EventLog subjects must be an array');
            }
            if (event.subjectNames != null && !Array.isArray(event.subjectNames)) {
                addReference('event-log-subject-names-shape', 'events', 'event',
                    event, 'subjectNames', null, 'EventLog subjectNames must be an array');
            }
            if (event.timestamp != null &&
                (typeof event.timestamp !== 'number' || !Number.isFinite(event.timestamp))) {
                addReference('event-log-timestamp-invalid', 'events', 'event',
                    event, 'timestamp', event.timestamp, 'EventLog timestamp must be finite');
            }
        });

        // Rank hierarchy and inheritance are live references between rank
        // definitions. Historical character rank assignments remain covered
        // by the character-level finder above.
        ranks.forEach(function(rank) {
            if (!rank || typeof rank !== 'object') return;
            if (_hasId(rank.parentRankId) && !has(rankIds, rank.parentRankId)) {
                addReference('rank-parent', 'government', 'rank',
                    rank, 'parentRankId', rank.parentRankId, 'Rank references a missing parent rank');
            }
            if (_hasId(rank.sourceRankId) && !has(rankIds, rank.sourceRankId)) {
                addReference('rank-source', 'government', 'rank',
                    rank, 'sourceRankId', rank.sourceRankId, 'Rank references a missing source rank');
            }
            if (rank.parentRankId === rank.id) {
                addReference('rank-parent-self', 'government', 'rank',
                    rank, 'parentRankId', rank.id, 'Rank cannot be its own parent');
            }
            if (rank.sourceRankId === rank.id) {
                addReference('rank-source-self', 'government', 'rank',
                    rank, 'sourceRankId', rank.id, 'Rank cannot be its own source');
            }
            if (typeof rank.priority !== 'number' || !Number.isFinite(rank.priority) ||
                rank.priority < 1 || rank.priority > 10) {
                addReference('rank-priority', 'government', 'rank',
                    rank, 'priority', rank.priority, 'Rank priority must be a number from 1 to 10');
            }
        });
        var rankParentById = new Map();
        ranks.forEach(function(rank) {
            if (rank && _hasId(rank.id) && _hasId(rank.parentRankId)) rankParentById.set(rank.id, rank.parentRankId);
        });
        var rankVisit = new Map();
        function visitRank(id) {
            var state = rankVisit.get(id) || 0;
            if (state === 1) {
                var cyclicRank = ranks.find(function(rank) { return rank && rank.id === id; });
                addReference('rank-parent-cycle', 'government', 'rank',
                    cyclicRank, 'parentRankId', cyclicRank && cyclicRank.parentRankId,
                    'Rank parent hierarchy contains a cycle');
                return;
            }
            if (state === 2) return;
            rankVisit.set(id, 1);
            var parentId = rankParentById.get(id);
            if (parentId && rankParentById.has(parentId)) visitRank(parentId);
            rankVisit.set(id, 2);
        }
        rankParentById.forEach(function(_, id) { visitRank(id); });

        var rankInheritanceRules = data.rankInheritanceRules;
        if (rankInheritanceRules != null &&
            (typeof rankInheritanceRules !== 'object' || Array.isArray(rankInheritanceRules))) {
            addIssue({
                id: 'rank-inheritance-shape',
                code: 'rank-inheritance-shape',
                severity: 'error',
                domain: 'government',
                recordType: 'rank-inheritance',
                recordId: null,
                recordLabel: 'rankInheritanceRules',
                field: 'rankInheritanceRules',
                targetId: null,
                message: 'Rank inheritance rules must be an object keyed by parent rank ID',
                repair: 'manual-review',
                historical: false
            });
        } else if (rankInheritanceRules && typeof rankInheritanceRules === 'object') {
            Object.keys(rankInheritanceRules).forEach(function(parentRankId) {
                if (!has(rankIds, parentRankId)) {
                    addIssue({
                        id: 'rank-inheritance-parent:' + parentRankId,
                        code: 'rank-inheritance-parent',
                        severity: 'error',
                        domain: 'government',
                        recordType: 'rank-inheritance',
                        recordId: parentRankId,
                        recordLabel: parentRankId,
                        field: 'rankInheritanceRules[' + parentRankId + ']',
                        targetId: parentRankId,
                        message: 'Rank inheritance rules are keyed by a missing parent rank',
                        repair: 'manual-review',
                        historical: false
                    });
                }
                var rulesForParent = rankInheritanceRules[parentRankId];
                if (!Array.isArray(rulesForParent)) {
                    addIssue({
                        id: 'rank-inheritance-list:' + parentRankId,
                        code: 'rank-inheritance-list',
                        severity: 'error',
                        domain: 'government',
                        recordType: 'rank-inheritance',
                        recordId: parentRankId,
                        recordLabel: parentRankId,
                        field: 'rankInheritanceRules[' + parentRankId + ']',
                        targetId: null,
                        message: 'Rank inheritance entry must be an array',
                        repair: 'manual-review',
                        historical: false
                    });
                    return;
                }
                rulesForParent.forEach(function(rule, index) {
                    if (!rule || typeof rule !== 'object') {
                        addIssue({
                            id: 'rank-inheritance-rule:' + parentRankId + ':' + index,
                            code: 'rank-inheritance-rule',
                            severity: 'error',
                            domain: 'government',
                            recordType: 'rank-inheritance',
                            recordId: parentRankId,
                            recordLabel: parentRankId,
                            field: 'rankInheritanceRules[' + parentRankId + '][' + index + ']',
                            targetId: null,
                            message: 'Rank inheritance rule must be an object',
                            repair: 'manual-review',
                            historical: false
                        });
                        return;
                    }
                    ['childRankId', 'childRankIdFemale'].forEach(function(field) {
                        if (_hasId(rule[field]) && !has(rankIds, rule[field])) {
                            addIssue({
                                id: 'rank-inheritance-child:' + parentRankId + ':' + index + ':' + field,
                                code: 'rank-inheritance-child',
                                severity: 'error',
                                domain: 'government',
                                recordType: 'rank-inheritance',
                                recordId: parentRankId,
                                recordLabel: parentRankId,
                                field: 'rankInheritanceRules[' + parentRankId + '][' + index + '].' + field,
                                targetId: rule[field],
                                message: 'Rank inheritance rule references a missing child rank',
                                repair: 'manual-review',
                                historical: false
                            });
                        }
                    });
                });
            });
        }

        // Government departments, positions, assignments and type links.
        var departmentIds = idSet(departments);
        var governmentPositionIds = new Set();
        var governmentAssignmentIds = new Set();
        departments.forEach(function(department) {
            if (!department || typeof department !== 'object') return;
            if (!_hasId(department.locationId)) {
                addReference('government-location-missing', 'government', 'government-department',
                    department, 'locationId', null, 'Government department has no location reference', 'warning');
            } else if (!has(placeIds, department.locationId)) {
                addReference('government-location', 'government', 'government-department',
                    department, 'locationId', department.locationId, 'Government department references a missing location');
            }
            if (department.positions != null && !Array.isArray(department.positions)) {
                addReference('government-positions-shape', 'government', 'government-department',
                    department, 'positions', null, 'Government department positions must be an array');
            }
            if (department.assignments != null && !Array.isArray(department.assignments)) {
                addReference('government-assignments-shape', 'government', 'government-department',
                    department, 'assignments', null, 'Government department assignments must be an array');
            }
            if (_hasId(department.parentDepartmentId) && !has(departmentIds, department.parentDepartmentId)) {
                addReference('government-parent', 'government', 'government-department',
                    department, 'parentDepartmentId', department.parentDepartmentId, 'Government department references a missing parent department');
            }
            var positions = Array.isArray(department.positions) ? department.positions : [];
            var positionIds = idSet(positions);
            positions.forEach(function(position, positionIndex) {
                if (!position || typeof position !== 'object') {
                    addReference('government-position-malformed', 'government', 'government-department',
                        department, 'positions[' + positionIndex + ']', null, 'Government position record is malformed');
                    return;
                }
                if (!_hasId(position.id)) {
                    addReference('government-position-id-missing', 'government', 'government-department',
                        department, 'positions[' + positionIndex + '].id', null, 'Government position has no usable ID');
                }
                if (_hasId(position.id)) {
                    if (governmentPositionIds.has(position.id)) {
                        addReference('government-position-duplicate', 'government', 'government-position',
                            position, 'id', position.id, 'Duplicate Government position ID', 'critical');
                    }
                    governmentPositionIds.add(position.id);
                }
                if (_hasId(position.requiredRankId) && !has(rankIds, position.requiredRankId)) {
                    addReference('government-position-rank', 'government', 'government-position',
                        position, 'requiredRankId', position.requiredRankId, 'Government position requires a missing rank');
                }
                if (_hasId(position.requiredRoleId) && !has(roleIds, position.requiredRoleId)) {
                    addReference('government-position-role', 'government', 'government-position',
                        position, 'requiredRoleId', position.requiredRoleId, 'Government position requires a missing role');
                }
                if (_hasId(position.parentPositionId) && !has(positionIds, position.parentPositionId)) {
                    addReference('government-position-parent', 'government', 'government-position',
                        position, 'parentPositionId', position.parentPositionId, 'Government position references a missing parent position in its department');
                }
            });
            var assignments = Array.isArray(department.assignments) ? department.assignments : [];
            var activeGovernmentAssignments = new Set();
            assignments.forEach(function(assignment, assignmentIndex) {
                if (!assignment || typeof assignment !== 'object' || Array.isArray(assignment)) {
                    addReference('government-assignment-malformed', 'government', 'government-department',
                        department, 'assignments[' + assignmentIndex + ']', null, 'Government assignment record is malformed');
                    return;
                }
                if (!_hasId(assignment.positionId)) {
                    addReference('government-assignment-position-missing', 'government', 'government-assignment',
                        assignment, 'positionId', null, 'Government assignment has no valid position ID');
                }
                if (!_hasId(assignment.characterId)) {
                    addReference('government-assignment-character-missing', 'government', 'government-assignment',
                        assignment, 'characterId', null, 'Government assignment has no valid character ID');
                }
                if (assignment.startYear === undefined || assignment.startYear === null ||
                    String(assignment.startYear).trim() === '' ||
                    !Number.isFinite(Number(assignment.startYear))) {
                    addReference('government-assignment-start-year', 'government', 'government-assignment',
                        assignment, 'startYear', assignment.startYear, 'Government assignment requires a numeric start year');
                }
                if (assignment.endYear != null &&
                    (String(assignment.endYear).trim() === '' || !Number.isFinite(Number(assignment.endYear)))) {
                    addReference('government-assignment-end-year', 'government', 'government-assignment',
                        assignment, 'endYear', assignment.endYear, 'Government assignment end year must be numeric or null');
                }
                if (assignment.roleIdAtAssignment && !has(roleIds, assignment.roleIdAtAssignment)) {
                    addHistoricalReference('government-assignment-role-snapshot', 'government-assignment',
                        assignment, 'roleIdAtAssignment', assignment.roleIdAtAssignment,
                        'Role captured when this appointment was made no longer exists; preserve the historical snapshot',
                        'government');
                }
                if (assignment.skillLevelAtAssignment != null &&
                    (typeof assignment.skillLevelAtAssignment !== 'number' ||
                     !Number.isFinite(assignment.skillLevelAtAssignment))) {
                    addReference('government-assignment-skill-snapshot', 'government', 'government-assignment',
                        assignment, 'skillLevelAtAssignment', assignment.skillLevelAtAssignment,
                        'Government assignment skill snapshot must be finite');
                }
                if (assignment.title != null && typeof assignment.title !== 'string') {
                    addReference('government-assignment-title', 'government', 'government-assignment',
                        assignment, 'title', assignment.title, 'Government assignment title must be a string');
                }
                if (assignment.notes != null && typeof assignment.notes !== 'string') {
                    addReference('government-assignment-notes', 'government', 'government-assignment',
                        assignment, 'notes', assignment.notes, 'Government assignment notes must be a string');
                }
                if (assignment.endYear == null && _hasId(assignment.positionId) && _hasId(assignment.characterId)) {
                    var activeAssignmentKey = assignment.positionId + '|' + assignment.characterId;
                    if (activeGovernmentAssignments.has(activeAssignmentKey)) {
                        addReference('government-assignment-active-duplicate', 'government', 'government-assignment',
                            assignment, 'characterId', assignment.characterId,
                            'Character has duplicate active assignments to the same Government position', 'warning');
                    }
                    activeGovernmentAssignments.add(activeAssignmentKey);
                }
                if (!_hasId(assignment.id)) {
                    addReference('government-assignment-id-missing', 'government', 'government-department',
                        department, 'assignments[' + assignmentIndex + '].id', null, 'Government assignment has no usable ID');
                }
                if (assignment.startYear != null && assignment.endYear != null &&
                    String(assignment.startYear).trim() !== '' && String(assignment.endYear).trim() !== '' &&
                    Number.isFinite(Number(assignment.startYear)) && Number.isFinite(Number(assignment.endYear)) &&
                    Number(assignment.endYear) <= Number(assignment.startYear)) {
                    addReference('government-assignment-date-range', 'government', 'government-assignment',
                        assignment, 'endYear', assignment.endYear, 'Government assignment must end after it starts');
                }
                if (_hasId(assignment.id)) {
                    if (governmentAssignmentIds.has(assignment.id)) {
                        addReference('government-assignment-duplicate', 'government', 'government-assignment',
                            assignment, 'id', assignment.id, 'Duplicate Government assignment ID', 'critical');
                    }
                    governmentAssignmentIds.add(assignment.id);
                }
                if (_hasId(assignment.positionId) && !has(positionIds, assignment.positionId)) {
                    addReference('government-assignment-position', 'government', 'government-assignment',
                        assignment, 'positionId', assignment.positionId, 'Government assignment references a missing position');
                }
                // Only active assignments are live character dependencies.
                // Ended assignments retain the original office-holder as provenance.
                if (assignment.endYear == null && _hasId(assignment.characterId) &&
                    !has(characterIds, assignment.characterId)) {
                    addReference('government-assignment-character', 'government', 'government-assignment',
                        assignment, 'characterId', assignment.characterId, 'Active Government assignment references a missing character');
                }
            });
        });
        // Detect cycles in the Government department hierarchy and in
        // each department's local position hierarchy.
        var departmentById = new Map();
        departments.forEach(function(department) {
            if (department && _hasId(department.id)) departmentById.set(department.id, department);
        });
        var departmentVisit = new Map();
        function visitDepartment(id) {
            var state = departmentVisit.get(id) || 0;
            if (state === 1) {
                var cyclicDepartment = departmentById.get(id);
                addReference('government-department-cycle', 'government', 'government-department',
                    cyclicDepartment, 'parentDepartmentId', cyclicDepartment && cyclicDepartment.parentDepartmentId,
                    'Government department hierarchy contains a cycle');
                return;
            }
            if (state === 2) return;
            departmentVisit.set(id, 1);
            var currentDepartment = departmentById.get(id);
            if (currentDepartment && _hasId(currentDepartment.parentDepartmentId) &&
                departmentById.has(currentDepartment.parentDepartmentId)) {
                visitDepartment(currentDepartment.parentDepartmentId);
            }
            departmentVisit.set(id, 2);
        }
        departmentById.forEach(function(_, id) { visitDepartment(id); });
        departments.forEach(function(department) {
            if (!department || !Array.isArray(department.positions)) return;
            var positionsById = new Map();
            department.positions.forEach(function(position) {
                if (position && _hasId(position.id)) positionsById.set(position.id, position);
            });
            var positionVisit = new Map();
            function visitPosition(id) {
                var state = positionVisit.get(id) || 0;
                if (state === 1) {
                    var cyclicPosition = positionsById.get(id);
                    addReference('government-position-cycle', 'government', 'government-position',
                        cyclicPosition, 'parentPositionId', cyclicPosition && cyclicPosition.parentPositionId,
                        'Government position hierarchy contains a cycle');
                    return;
                }
                if (state === 2) return;
                positionVisit.set(id, 1);
                var currentPosition = positionsById.get(id);
                if (currentPosition && _hasId(currentPosition.parentPositionId) &&
                    positionsById.has(currentPosition.parentPositionId)) {
                    visitPosition(currentPosition.parentPositionId);
                }
                positionVisit.set(id, 2);
            }
            positionsById.forEach(function(_, id) { visitPosition(id); });
        });

        governmentTypes.forEach(function(type) {
            if (!type || typeof type !== 'object') return;
            if (type.allowedRankIds != null && !Array.isArray(type.allowedRankIds)) {
                addReference('government-type-ranks-shape', 'government', 'government-type',
                    type, 'allowedRankIds', null, 'Government type allowedRankIds must be an array');
                return;
            }
            if (!Array.isArray(type.allowedRankIds)) return;
            type.allowedRankIds.forEach(function(rankId, index) {
                if (_hasId(rankId) && !has(rankIds, rankId)) {
                    addReference('government-type-rank', 'government', 'government-type',
                        type, 'allowedRankIds[' + index + ']', rankId, 'Government type allows a missing rank');
                }
            });
        });
        places.forEach(function(place) {
            if (!place || typeof place !== 'object') return;
            if (_hasId(place.governmentTypeId) && !has(governmentTypeIds, place.governmentTypeId)) {
                addReference('location-government-type', 'government', 'place',
                    place, 'governmentTypeId', place.governmentTypeId, 'Place references a missing government type');
            }
            if (_hasId(place.cultureId) && !has(cultureIds, place.cultureId)) {
                addReference('location-culture', 'culture', 'place',
                    place, 'cultureId', place.cultureId, 'Place references a missing culture');
            }
            if (place.leaderAssignments != null && !Array.isArray(place.leaderAssignments)) {
                addReference('government-leader-assignments-shape', 'government', 'place',
                    place, 'leaderAssignments', null, 'Government leaderAssignments must be an array');
            }
            var leaderAssignments = Array.isArray(place.leaderAssignments) ? place.leaderAssignments : [];
            var activeLeaderAssignments = [];
            leaderAssignments.forEach(function(assignment, index) {
                if (!assignment || typeof assignment !== 'object' || Array.isArray(assignment)) {
                    addReference('government-leader-entry', 'government', 'place',
                        place, 'leaderAssignments[' + index + ']', null,
                        'Government leader assignment must be an object');
                    return;
                }
                var active = assignment.isActive === true ||
                    (assignment.isActive !== false &&
                     (assignment.endYear === null || assignment.endYear === undefined));
                if (!active) return;
                activeLeaderAssignments.push(assignment);
                if (assignment.startYear === undefined || assignment.startYear === null ||
                    String(assignment.startYear).trim() === '' ||
                    !Number.isFinite(Number(assignment.startYear))) {
                    addReference('government-leader-start-year', 'government', 'place',
                        place, 'leaderAssignments[' + index + '].startYear', assignment.startYear,
                        'Active Government leader assignment requires a numeric start year');
                }
                var leaderId = assignment.characterId;
                if (!_hasId(leaderId) || !has(characterIds, leaderId)) {
                    addReference('government-leader-character', 'government', 'place',
                        place, 'leaderAssignments[' + index + '].characterId', leaderId,
                        'Active government leader references a missing or invalid character');
                    return;
                }
                if (!_hasId(place.governmentTypeId) || !has(governmentTypeIds, place.governmentTypeId)) return;
                var governmentType = governmentTypes.find(function(type) {
                    return type && type.id === place.governmentTypeId;
                });
                if (!governmentType || !Array.isArray(governmentType.allowedRankIds)) {
                    addReference('government-leader-rank-unverifiable', 'government', 'place',
                        place, 'governmentTypeId', place.governmentTypeId,
                        'Active leader rank eligibility cannot be verified because the government rank allowlist is missing or malformed',
                        'warning');
                    return;
                }
                if (governmentType.allowedRankIds.length === 0) return;
                var leader = characters.find(function(character) { return character && character.id === leaderId; });
                if (!leader || !_hasId(leader.activeRankId) ||
                    governmentType.allowedRankIds.indexOf(leader.activeRankId) === -1) {
                    addReference('government-leader-rank', 'government', 'place',
                        place, 'leaderAssignments[' + index + '].characterId', leaderId,
                        'Active government leader does not hold a rank allowed by the assigned government type');
                }
            });
            if (activeLeaderAssignments.length > 1) {
                addReference('government-leader-active-duplicate', 'government', 'place',
                    place, 'leaderAssignments', activeLeaderAssignments.length,
                    'Place has more than one active Government leader assignment');
            }
            if (_hasId(place.leaderId)) {
                var currentLeader = activeLeaderAssignments.length === 1
                    ? activeLeaderAssignments[0].characterId : null;
                if (currentLeader !== place.leaderId) {
                    addReference('government-leader-pointer', 'government', 'place',
                        place, 'leaderId', place.leaderId,
                        'Place leaderId pointer disagrees with its active leader assignment');
                }
            }
        });

        // Culture associations are live metadata: locations and religions.
        cultures.forEach(function(culture) {
            if (!culture || typeof culture !== 'object') return;
            if (culture.locations != null && !Array.isArray(culture.locations)) {
                addReference('culture-locations-shape', 'culture', 'culture',
                    culture, 'locations', null, 'Culture locations must be an array');
            }
            if (culture.religions != null && !Array.isArray(culture.religions)) {
                addReference('culture-religions-shape', 'culture', 'culture',
                    culture, 'religions', null, 'Culture religions must be an array');
            }
            (Array.isArray(culture.locations) ? culture.locations : []).forEach(function(locationId, index) {
                if (_hasId(locationId) && !has(placeIds, locationId)) {
                    addReference('culture-location', 'culture', 'culture',
                        culture, 'locations[' + index + ']', locationId, 'Culture references a missing location');
                }
            });
            (Array.isArray(culture.religions) ? culture.religions : []).forEach(function(religionId, index) {
                if (_hasId(religionId) && !has(religionIds, religionId)) {
                    addReference('culture-religion', 'culture', 'culture',
                        culture, 'religions[' + index + ']', religionId, 'Culture references a missing religion');
                }
            });
        });

        // Religion, active leaders, worship places and active clergy.
        religions.forEach(function(religion) {
            if (!religion || typeof religion !== 'object') return;
            if (religion.locations != null && !Array.isArray(religion.locations)) {
                addReference('religion-locations-shape', 'religion', 'religion',
                    religion, 'locations', null, 'Religion locations must be an array');
            }
            if (religion.placesOfWorship != null && !Array.isArray(religion.placesOfWorship)) {
                addReference('religion-worship-shape', 'religion', 'religion',
                    religion, 'placesOfWorship', null, 'Religion placesOfWorship must be an array');
            }
            (Array.isArray(religion.locations) ? religion.locations : []).forEach(function(locationId, index) {
                if (_hasId(locationId) && !has(placeIds, locationId)) {
                    addReference('religion-location', 'religion', 'religion',
                        religion, 'locations[' + index + ']', locationId, 'Religion references a missing location');
                }
            });
            if (religion.leader && religion.leader.isActive !== false &&
                _hasId(religion.leader.characterId) && !has(characterIds, religion.leader.characterId)) {
                addReference('religion-leader', 'religion', 'religion',
                    religion, 'leader.characterId', religion.leader.characterId, 'Active religious leader references a missing character');
            }
            (Array.isArray(religion.placesOfWorship) ? religion.placesOfWorship : []).forEach(function(worshipId, index) {
                if (_hasId(worshipId) && !has(worshipIds, worshipId)) {
                    addReference('religion-worship-place', 'religion', 'religion',
                        religion, 'placesOfWorship[' + index + ']', worshipId, 'Religion references a missing worship-place record');
                }
            });
        });
        characters.forEach(function(character) {
            if (!character || typeof character !== 'object') return;
            if (_hasId(character.religionId) && !has(religionIds, character.religionId)) {
                addReference('character-religion', 'religion', 'character',
                    character, 'religionId', character.religionId, 'Character references a missing religion');
            }
            if (_hasId(character.cultureId) && !has(cultureIds, character.cultureId)) {
                addReference('character-culture', 'culture', 'character',
                    character, 'cultureId', character.cultureId, 'Character references a missing culture');
            }
            var householdRef = character.householdId || character.household || null;
            if (_hasId(householdRef) && !has(householdIds, householdRef)) {
                addReference('character-household', 'households', 'character',
                    character, character.householdId ? 'householdId' : 'household',
                    householdRef, 'Character references a missing household');
            }
            if (_hasId(character.householdId) && _hasId(character.household) &&
                character.householdId !== character.household) {
                addReference('character-household-mismatch', 'households', 'character',
                    character, 'household', character.household,
                    'Character household and householdId fields disagree', 'warning');
            }
            if (character.education !== undefined &&
                (!character.education || typeof character.education !== 'object' ||
                 Array.isArray(character.education))) {
                addReference('character-education-shape', 'education', 'character',
                    character, 'education', null, 'Character education records must be an object keyed by institution ID');
            }
            var educationRecords = character.education &&
                typeof character.education === 'object' && !Array.isArray(character.education)
                ? character.education : {};
            Object.keys(educationRecords).forEach(function(institutionId) {
                var educationEntry = educationRecords[institutionId];
                if (!educationEntry || typeof educationEntry !== 'object' || Array.isArray(educationEntry)) {
                    addReference('character-education-entry', 'education', 'character',
                        character, 'education[' + institutionId + ']', null,
                        'Character education entry must be an object');
                    return;
                }
                var isHistoricalEducation = educationEntry.graduated === true ||
                    educationEntry.withdrawn === true;
                if (isHistoricalEducation) return;
                var institution = institutions.find(function(item) {
                    return item && item.id === institutionId;
                });
                if (!institution) {
                    addReference('character-education-institution', 'education', 'character',
                        character, 'education[' + institutionId + ']', institutionId,
                        'Active character education record references a missing institution');
                } else {
                    var roster = Array.isArray(institution.students) ? institution.students : [];
                    if (!roster.some(function(student) {
                        return student && student.studentId === character.id && student.graduated !== true;
                    })) {
                        addReference('character-education-roster', 'education', 'character',
                            character, 'education[' + institutionId + ']',
                            institutionId, 'Active character education record has no matching institution student roster entry');
                    }
                }
                if (educationEntry.enrolledYear !== null && educationEntry.enrolledYear !== undefined &&
                    !Number.isFinite(Number(educationEntry.enrolledYear))) {
                    addReference('character-education-enrollment-year', 'education', 'character',
                        character, 'education[' + institutionId + '].enrolledYear',
                        educationEntry.enrolledYear, 'Character education enrollment year must be numeric');
                }
            });
            if (character.educationHistory !== undefined && !Array.isArray(character.educationHistory)) {
                addReference('character-education-history-shape', 'education', 'character',
                    character, 'educationHistory', null,
                    'Character educationHistory must be an array of historical snapshots');
            }
            if (character.subjectProgress !== undefined &&
                (!character.subjectProgress || typeof character.subjectProgress !== 'object' ||
                 Array.isArray(character.subjectProgress))) {
                addReference('character-subject-progress-shape', 'education', 'character',
                    character, 'subjectProgress', null, 'Character subjectProgress must be an object keyed by subject key');
            }
            var subjectProgress = character.subjectProgress &&
                typeof character.subjectProgress === 'object' && !Array.isArray(character.subjectProgress)
                ? character.subjectProgress : {};
            Object.keys(subjectProgress).forEach(function(subjectKey) {
                var progress = subjectProgress[subjectKey];
                if (!progress || typeof progress !== 'object' || Array.isArray(progress)) {
                    addReference('character-subject-progress-entry', 'education', 'character',
                        character, 'subjectProgress[' + subjectKey + ']', null,
                        'Subject progress entry must be an object');
                    return;
                }
                if (typeof progress.level !== 'number' || !Number.isFinite(progress.level) ||
                    progress.level < 0 || progress.level > 100) {
                    addReference('character-subject-progress-level', 'education', 'character',
                        character, 'subjectProgress[' + subjectKey + '].level', progress.level,
                        'Subject progress level must be a finite number from 0 to 100');
                }
                if (progress.type !== undefined && progress.type !== 'subject' && progress.type !== 'role') {
                    addReference('character-subject-progress-type', 'education', 'character',
                        character, 'subjectProgress[' + subjectKey + '].type', progress.type,
                        'Subject progress type must be subject or role');
                }
                if (progress.type === 'role') {
                    var progressRoleId = progress.roleId;
                    if (!_hasId(progressRoleId) || !has(roleIds, progressRoleId)) {
                        addReference('character-subject-progress-role', 'education', 'character',
                            character, 'subjectProgress[' + subjectKey + '].roleId', progressRoleId,
                            'Role subject progress references a missing or invalid role');
                    } else if (subjectKey !== 'role_' + progressRoleId) {
                        addReference('character-subject-progress-role-key', 'education', 'character',
                            character, 'subjectProgress[' + subjectKey + ']', progressRoleId,
                            'Role subject progress key must use the role_ prefix and matching role ID');
                    }
                }
                if (progress.source !== undefined && progress.source !== null && typeof progress.source !== 'string') {
                    addReference('character-subject-progress-source', 'education', 'character',
                        character, 'subjectProgress[' + subjectKey + '].source', progress.source,
                        'Subject progress source must be a string or null');
                }
                if (progress.lastStudied !== undefined && progress.lastStudied !== null &&
                    !Number.isFinite(Number(progress.lastStudied))) {
                    addReference('character-subject-progress-last-studied', 'education', 'character',
                        character, 'subjectProgress[' + subjectKey + '].lastStudied', progress.lastStudied,
                        'Subject progress lastStudied must be a valid numeric year or null');
                }
            });
            if (character.isLiterate !== undefined && typeof character.isLiterate !== 'boolean') {
                addReference('character-literacy-shape', 'education', 'character',
                    character, 'isLiterate', character.isLiterate, 'Character isLiterate must be a boolean');
            }
        });
        worshipPlaces.forEach(function(worship) {
            if (!worship || typeof worship !== 'object') return;
            if (_hasId(worship.religionId) && !has(religionIds, worship.religionId)) {
                addReference('worship-religion', 'religion', 'worship-place',
                    worship, 'religionId', worship.religionId, 'Worship place references a missing religion');
            }
            if (_hasId(worship.locationId) && !has(placeIds, worship.locationId)) {
                addReference('worship-location', 'religion', 'worship-place',
                    worship, 'locationId', worship.locationId, 'Worship place references a missing location');
            }
            if (_hasId(worship.headClergyId) && !has(characterIds, worship.headClergyId)) {
                addReference('worship-head-clergy', 'religion', 'worship-place',
                    worship, 'headClergyId', worship.headClergyId, 'Worship place references missing head clergy');
            }
            (Array.isArray(worship.clergy) ? worship.clergy : []).forEach(function(entry, index) {
                var clergyId = typeof entry === 'string' ? entry : entry && (entry.characterId || entry.id);
                if (_hasId(clergyId) && !has(characterIds, clergyId)) {
                    addReference('worship-clergy', 'religion', 'worship-place',
                        worship, 'clergy[' + index + ']', clergyId, 'Worship place references missing clergy');
                }
            });
        });

        // Household ↔ residence occupancy and character membership reciprocity.
        var activeUnitsByHousehold = new Map();
        residences.forEach(function(residence) {
            if (!residence) return;
            if (residence.units != null && !Array.isArray(residence.units)) {
                addReference('residence-units-shape', 'residences', 'residence',
                    residence, 'units', null, 'Residence units must be an array');
                return;
            }
            if (!Array.isArray(residence.units)) return;
            residence.units.forEach(function(unit, index) {
                if (!unit || !_hasId(unit.householdId)) return;
                if (!has(householdIds, unit.householdId)) {
                    addReference('residence-household', 'residences', 'residence',
                        residence, 'units[' + index + '].householdId', unit.householdId,
                        'Residence unit references a missing household',
                        unit.isVacant === true || unit.isDemolished === true ? 'warning' : 'error');
                } else if (unit.isVacant === true || unit.isDemolished === true) {
                    addReference('residence-vacant-household', 'residences', 'residence',
                        residence, 'units[' + index + '].householdId', unit.householdId,
                        'Vacant or demolished residence unit still references a household', 'warning');
                }
                if (unit.isVacant === true || unit.isDemolished === true) return;
                if (!activeUnitsByHousehold.has(unit.householdId)) activeUnitsByHousehold.set(unit.householdId, []);
                activeUnitsByHousehold.get(unit.householdId).push({ residenceId: residence.id, unit: unit, index: index });
            });
        });
        var memberHouseholdsByCharacter = new Map();
        households.forEach(function(household) {
            if (!household || typeof household !== 'object') return;
            if (household.members != null && !Array.isArray(household.members)) {
                addReference('household-members-shape', 'households', 'household',
                    household, 'members', null, 'Household members must be an array');
            }
            if (household.enterprises != null && !Array.isArray(household.enterprises)) {
                addReference('household-enterprises-shape', 'industry', 'household',
                    household, 'enterprises', null, 'Household enterprises must be an array');
            }
            if (_hasId(household.residenceId)) {
                if (!has(residenceIds, household.residenceId)) {
                    addReference('household-residence', 'residences', 'household',
                        household, 'residenceId', household.residenceId, 'Household references a missing residence');
                } else {
                    var occupancy = activeUnitsByHousehold.get(household.id) || [];
                    var matches = occupancy.filter(function(ref) {
                        return ref.residenceId === household.residenceId &&
                            (household.residenceUnitNumber == null ||
                             ref.unit.unitNumber === household.residenceUnitNumber);
                    });
                    if (household.residenceUnitNumber == null || matches.length !== 1) {
                        addReference('household-residence-unit', 'residences', 'household',
                            household, 'residenceUnitNumber', household.residenceUnitNumber,
                            'Household residence link does not resolve to exactly one active unit with a valid unit number (' + matches.length + ' matches)');
                    }
                }
            }
            var seenEnterpriseIds = new Set();
            (Array.isArray(household.enterprises) ? household.enterprises : []).forEach(function(enterpriseId, index) {
                if (!_hasId(enterpriseId)) return;
                if (seenEnterpriseIds.has(enterpriseId)) {
                    addReference('household-enterprise-duplicate', 'industry', 'household',
                        household, 'enterprises[' + index + ']', enterpriseId, 'Household enterprise association is duplicated', 'warning');
                    return;
                }
                seenEnterpriseIds.add(enterpriseId);
                var enterprise = enterprises.find(function(item) { return item && item.id === enterpriseId; });
                if (!enterprise) {
                    addReference('household-enterprise', 'industry', 'household',
                        household, 'enterprises[' + index + ']', enterpriseId, 'Household references a missing enterprise');
                } else if (enterprise.ownerType !== 'household' || enterprise.ownerId !== household.id) {
                    addReference('household-enterprise-owner', 'industry', 'household',
                        household, 'enterprises[' + index + ']', enterpriseId, 'Household enterprise link disagrees with enterprise ownership');
                }
            });
            var members = Array.isArray(household.members) ? household.members : [];
            members.forEach(function(member, index) {
                if (!member || typeof member !== 'object' || !_hasId(member.characterId)) {
                    addReference('household-member-shape', 'households', 'household',
                        household, 'members[' + index + '].characterId', null,
                        'Household member entry has no usable characterId');
                    return;
                }
                if (!memberHouseholdsByCharacter.has(member.characterId)) {
                    memberHouseholdsByCharacter.set(member.characterId, []);
                }
                var existingMemberships = memberHouseholdsByCharacter.get(member.characterId);
                if (existingMemberships.indexOf(household.id) !== -1) {
                    addReference('household-member-duplicate', 'households', 'household',
                        household, 'members[' + index + '].characterId', member.characterId,
                        'Character appears more than once in the same household membership list', 'warning');
                } else {
                    existingMemberships.push(household.id);
                }
                var character = characters.find(function(item) { return item && item.id === member.characterId; });
                if (!character) return;
                if (character) {
                    var reverseHousehold = character.householdId || character.household || null;
                    if (reverseHousehold && reverseHousehold !== household.id) {
                        addReference('household-member-reciprocal', 'households', 'household',
                            household, 'members[' + index + '].characterId', member.characterId,
                            'Character household pointer disagrees with household membership', 'warning');
                    }
                }
            });
        });
        characters.forEach(function(character) {
            if (!character || !_hasId(character.id)) return;
            var memberships = memberHouseholdsByCharacter.get(character.id) || [];
            if (memberships.length > 1) {
                addReference('character-multiple-households', 'households', 'character',
                    character, 'household', memberships.join(','),
                    'Character appears in more than one household membership list');
            }
            var pointer = character.householdId || character.household || null;
            if (pointer && has(householdIds, pointer) && memberships.indexOf(pointer) === -1) {
                addReference('character-household-membership', 'households', 'character',
                    character, character.householdId ? 'householdId' : 'household',
                    pointer, 'Character household pointer has no matching household membership', 'warning');
            }
            if (!pointer && memberships.length > 0) {
                addReference('character-household-pointer', 'households', 'character',
                    character, 'household', memberships.join(','),
                    'Household lists character as a member but character has no household pointer', 'warning');
            }
        });
        activeUnitsByHousehold.forEach(function(units, householdId) {
            if (units.length > 1) {
                addIssue({
                    id: 'household-multiple-units:' + householdId,
                    code: 'household-multiple-units',
                    severity: 'error',
                    domain: 'residences',
                    recordType: 'household',
                    recordId: householdId,
                    recordLabel: householdId,
                    field: 'residence occupancy',
                    targetId: null,
                    message: 'Household occupies more than one active residence unit',
                    repair: 'manual-review',
                    historical: false
                });
            }
            var household = householdById.get(householdId);
            var firstUnit = units[0];
            if (household && firstUnit && !_hasId(household.residenceId)) {
                addReference('residence-reverse-only', 'residences', 'household',
                    household, 'residenceId', firstUnit.residenceId,
                    'Residence unit points to household but household has no matching residence pointer', 'warning');
            } else if (household && firstUnit && household.residenceId !== firstUnit.residenceId) {
                addReference('residence-reverse-mismatch', 'residences', 'household',
                    household, 'residenceId', household.residenceId,
                    'Household residence pointer disagrees with active unit occupancy');
            }
            if (household && firstUnit && (household.residenceUnitNumber == null ||
                firstUnit.unit.unitNumber !== household.residenceUnitNumber)) {
                addReference('residence-unit-number-mismatch', 'residences', 'household',
                    household, 'residenceUnitNumber', household.residenceUnitNumber,
                    'Household residence unit number disagrees with active unit occupancy');
            }
        });

        // Pregnancy, surrogacy and adoption records are canonical family
        // associations. Their character references are cleaned by the
        // character-deletion workflow, so unresolved IDs are live integrity
        // failures rather than historical prose snapshots.
        records('pregnancyRecords').forEach(function(record) {
            if (!record || typeof record !== 'object') return;
            if (!_hasId(record.motherId)) {
                addReference('pregnancy-mother', 'family', 'pregnancy',
                    record, 'motherId', record.motherId, 'Pregnancy record has no valid mother character ID');
            } else if (!has(characterIds, record.motherId)) {
                addReference('pregnancy-character', 'family', 'pregnancy',
                    record, 'motherId', record.motherId, 'Pregnancy record references a missing mother');
            }
            if (_hasId(record.fatherId) && !has(characterIds, record.fatherId)) {
                addReference('pregnancy-character', 'family', 'pregnancy',
                    record, 'fatherId', record.fatherId, 'Pregnancy record references a missing father');
            }
            if (!Array.isArray(record.childIds)) {
                addReference('pregnancy-child-ids-shape', 'family', 'pregnancy',
                    record, 'childIds', null, 'Pregnancy childIds must be an array');
            }
            (Array.isArray(record.childIds) ? record.childIds : []).forEach(function(childId, index) {
                if (_hasId(childId) && !has(characterIds, childId)) {
                    addReference('pregnancy-child', 'family', 'pregnancy',
                        record, 'childIds[' + index + ']', childId, 'Pregnancy record references a missing child');
                }
            });
        });
        records('surrogacyArrangements').forEach(function(record) {
            if (!record || typeof record !== 'object') return;
            ['intendedParentId', 'surrogateId'].forEach(function(field) {
                if (!_hasId(record[field])) {
                    addReference('surrogacy-required-character', 'family', 'surrogacy',
                        record, field, record[field], 'Surrogacy arrangement is missing a required character ID');
                } else if (!has(characterIds, record[field])) {
                    addReference('surrogacy-character', 'family', 'surrogacy',
                        record, field, record[field], 'Surrogacy arrangement references a missing character');
                }
            });
            ['intendedPartnerId', 'spermDonorId', 'eggDonorId'].forEach(function(field) {
                if (_hasId(record[field]) && !has(characterIds, record[field])) {
                    addReference('surrogacy-character', 'family', 'surrogacy',
                        record, field, record[field], 'Surrogacy arrangement references a missing character');
                }
            });
            if (!Array.isArray(record.childIds)) {
                addReference('surrogacy-child-ids-shape', 'family', 'surrogacy',
                    record, 'childIds', null, 'Surrogacy childIds must be an array');
            }
            (Array.isArray(record.childIds) ? record.childIds : []).forEach(function(childId, index) {
                if (_hasId(childId) && !has(characterIds, childId)) {
                    addReference('surrogacy-child', 'family', 'surrogacy',
                        record, 'childIds[' + index + ']', childId, 'Surrogacy arrangement references a missing child');
                }
            });
        });
        records('adoptionRecords').forEach(function(record) {
            if (!record || typeof record !== 'object') return;
            ['childId', 'adopterId'].forEach(function(field) {
                if (!_hasId(record[field])) {
                    addReference('adoption-required-character', 'family', 'adoption',
                        record, field, record[field], 'Adoption record is missing a required character ID');
                } else if (!has(characterIds, record[field])) {
                    addReference('adoption-character', 'family', 'adoption',
                        record, field, record[field], 'Adoption record references a missing character');
                }
            });
        });

        // Household positions and assignments are canonical active
        // organizational records, distinct from household member rosters.
        var householdPositionIds = idSet(householdPositions);
        var householdPositionById = new Map();
        householdPositions.forEach(function(position) {
            if (!position || typeof position !== 'object') return;
            if (!_hasId(position.householdId) || !has(householdIds, position.householdId)) {
                addReference('household-position-household', 'households', 'household-position',
                    position, 'householdId', position.householdId, 'Household position references a missing household');
            }
            if (_hasId(position.requiredRoleId) && !has(roleIds, position.requiredRoleId)) {
                addReference('household-position-role', 'households', 'household-position',
                    position, 'requiredRoleId', position.requiredRoleId, 'Household position requires a missing role');
            }
            if (_hasId(position.id)) householdPositionById.set(position.id, position);
            if (_hasId(position.departmentId) && has(householdIds, position.householdId)) {
                var owningHousehold = householdById.get(position.householdId);
                var departments = owningHousehold && Array.isArray(owningHousehold.departments)
                    ? owningHousehold.departments : [];
                if (!departments.some(function(department) {
                    return department && department.id === position.departmentId;
                })) {
                    addReference('household-position-department', 'households', 'household-position',
                        position, 'departmentId', position.departmentId, 'Household position references a missing department');
                }
            }
        });
        var activeHouseholdAssignments = new Set();
        householdAssignments.forEach(function(assignment) {
            if (!assignment || typeof assignment !== 'object') return;
            if (!_hasId(assignment.positionId) || !has(householdPositionIds, assignment.positionId)) {
                addReference('household-assignment-position', 'households', 'household-assignment',
                    assignment, 'positionId', assignment.positionId, 'Household assignment references a missing position');
            }
            if (!_hasId(assignment.characterId) || !has(characterIds, assignment.characterId)) {
                addReference('household-assignment-character', 'households', 'household-assignment',
                    assignment, 'characterId', assignment.characterId, 'Household assignment references a missing character');
            }
            if (!_hasId(assignment.householdId) || !has(householdIds, assignment.householdId)) {
                addReference('household-assignment-household', 'households', 'household-assignment',
                    assignment, 'householdId', assignment.householdId, 'Household assignment references a missing household');
            }
            var assignedPosition = householdPositionById.get(assignment.positionId);
            if (assignedPosition && assignment.householdId !== assignedPosition.householdId) {
                addReference('household-assignment-household-mismatch', 'households', 'household-assignment',
                    assignment, 'householdId', assignment.householdId, 'Assignment household disagrees with its position household');
            }
            if (assignment.startYear != null && assignment.endYear != null &&
                String(assignment.startYear).trim() !== '' && String(assignment.endYear).trim() !== '' &&
                Number.isFinite(Number(assignment.startYear)) && Number.isFinite(Number(assignment.endYear)) &&
                Number(assignment.endYear) < Number(assignment.startYear)) {
                addReference('household-assignment-date-range', 'households', 'household-assignment',
                    assignment, 'endYear', assignment.endYear, 'Household assignment ends before it starts');
            }
            if ((assignment.endYear === null || assignment.endYear === undefined) &&
                _hasId(assignment.positionId) && _hasId(assignment.characterId)) {
                var activeKey = assignment.positionId + '|' + assignment.characterId;
                if (activeHouseholdAssignments.has(activeKey)) {
                    addReference('household-assignment-duplicate-active', 'households', 'household-assignment',
                        assignment, 'positionId', assignment.positionId,
                        'Character has duplicate active assignments to the same household position', 'warning');
                }
                activeHouseholdAssignments.add(activeKey);
            }
        });

        // Education active rosters only. Graduate/history arrays are snapshots
        // and are deliberately excluded from live-reference checks.
        institutions.forEach(function(institution) {
            if (!institution || typeof institution !== 'object') return;
            ['students', 'teachers', 'taughtRoles'].forEach(function(field) {
                if (institution[field] != null && !Array.isArray(institution[field])) {
                    addReference('education-' + field + '-shape', 'education', 'educational-institution',
                        institution, field, null, 'Educational institution ' + field + ' must be an array');
                }
            });
            if (_hasId(institution.locationId) && !has(placeIds, institution.locationId)) {
                addReference('education-location', 'education', 'educational-institution',
                    institution, 'locationId', institution.locationId, 'Educational institution references a missing location');
            }
            if (_hasId(institution.religionId) && !has(religionIds, institution.religionId)) {
                addReference('education-religion', 'education', 'educational-institution',
                    institution, 'religionId', institution.religionId, 'Educational institution references a missing religion');
            }
            if (_hasId(institution.ownerId)) {
                var institutionOwnerIds = institution.ownerType === 'character' ? characterIds
                    : institution.ownerType === 'household' ? householdIds
                    : institution.ownerType === 'religion' ? religionIds : null;
                if (institutionOwnerIds && !has(institutionOwnerIds, institution.ownerId)) {
                    addReference('education-owner', 'education', 'educational-institution',
                        institution, 'ownerId', institution.ownerId, 'Educational institution owner reference does not resolve');
                } else if (!institutionOwnerIds) {
                    addReference('education-owner-type', 'education', 'educational-institution',
                        institution, 'ownerType', institution.ownerType, 'Educational institution has an unsupported owner type');
                }
            } else if (institution.ownershipType === 'private') {
                addReference('education-owner-missing', 'education', 'educational-institution',
                    institution, 'ownerId', null, 'Private educational institution has no owner ID');
            }
            if (institution.curriculum != null && !Array.isArray(institution.curriculum)) {
                addReference('education-curriculum-shape', 'education', 'educational-institution',
                    institution, 'curriculum', null, 'Educational institution curriculum must be an array');
            }
            ['requiredYears', 'maxStudents', 'skillGainPerYear', 'reputation', 'tuitionPerYear'].forEach(function(field) {
                if (institution[field] !== undefined &&
                    (!Number.isFinite(Number(institution[field])) || Number(institution[field]) < 0)) {
                    addReference('education-' + field + '-invalid', 'education', 'educational-institution',
                        institution, field, institution[field],
                        'Educational institution ' + field + ' must be a non-negative finite number');
                }
            });
            var curriculumIds = new Set();
            var curriculumItems = Array.isArray(institution.curriculum) ? institution.curriculum : [];
            curriculumItems.forEach(function(item, index) {
                if (!item || typeof item !== 'object' || !_hasId(item.id) ||
                    (item.type !== 'subject' && item.type !== 'role')) {
                    addReference('education-curriculum-item', 'education', 'educational-institution',
                        institution, 'curriculum[' + index + ']', item && item.id,
                        'Curriculum item must have an ID and a supported subject/role type');
                    return;
                }
                if (curriculumIds.has(item.id)) {
                    addReference('education-curriculum-duplicate', 'education', 'educational-institution',
                        institution, 'curriculum[' + index + '].id', item.id,
                        'Curriculum contains a duplicate item ID', 'warning');
                }
                curriculumIds.add(item.id);
                if (item.type === 'role' && !has(roleIds, item.id)) {
                    addReference('education-curriculum-role', 'education', 'educational-institution',
                        institution, 'curriculum[' + index + '].id', item.id,
                        'Role curriculum item references a missing role');
                }
            });
            var activeStudentIds = new Set();
            var activeTeacherIds = new Set();
            ['students', 'teachers'].forEach(function(field) {
                (Array.isArray(institution[field]) ? institution[field] : []).forEach(function(entry, index) {
                    var idField = field === 'students' ? 'studentId' : 'teacherId';
                    var entryPath = field + '[' + index + ']';
                    if (!entry || typeof entry !== 'object' || Array.isArray(entry) || !_hasId(entry[idField])) {
                        addReference('education-roster-entry', 'education', 'educational-institution',
                            institution, entryPath + '.' + idField, null,
                            'Active education roster entry has no valid ' + idField);
                        return;
                    }
                    var characterId = entry[idField];
                    var seenIds = field === 'students' ? activeStudentIds : activeTeacherIds;
                    if (seenIds.has(characterId)) {
                        addReference('education-roster-duplicate', 'education', 'educational-institution',
                            institution, entryPath + '.' + idField, characterId,
                            'Character appears more than once in the active ' + field + ' roster', 'warning');
                    }
                    seenIds.add(characterId);
                    if (!has(characterIds, characterId)) {
                        addReference('education-roster', 'education', 'educational-institution',
                            institution, entryPath + '.' + idField, characterId,
                            'Active education roster references a missing character');
                    }
                    if (field === 'students') {
                        if (entry.enrollmentYear === undefined || entry.enrollmentYear === null ||
                            String(entry.enrollmentYear).trim() === '') {
                            addReference('education-enrollment-year-missing', 'education', 'educational-institution',
                                institution, entryPath + '.enrollmentYear', null,
                                'Active student record has no enrollment year', 'warning');
                        } else if (!Number.isFinite(Number(entry.enrollmentYear))) {
                            addReference('education-enrollment-year-invalid', 'education', 'educational-institution',
                                institution, entryPath + '.enrollmentYear', entry.enrollmentYear,
                                'Active student enrollment year must be numeric');
                        }
                        if (entry.progress !== undefined && (!entry.progress ||
                            typeof entry.progress !== 'object' || Array.isArray(entry.progress))) {
                            addReference('education-student-progress-shape', 'education', 'educational-institution',
                                institution, entryPath + '.progress', null,
                                'Student progress must be an object');
                        }
                        if (entry.attendance !== undefined &&
                            (!Number.isFinite(Number(entry.attendance)) ||
                             Number(entry.attendance) < 0 || Number(entry.attendance) > 100)) {
                            addReference('education-student-attendance', 'education', 'educational-institution',
                                institution, entryPath + '.attendance', entry.attendance,
                                'Student attendance must be between 0 and 100');
                        }
                    } else {
                        if (!_hasId(entry.subjectId) || !curriculumIds.has(entry.subjectId)) {
                            addReference('education-teacher-subject', 'education', 'educational-institution',
                                institution, entryPath + '.subjectId', entry.subjectId,
                                'Teacher assignment references a missing curriculum item');
                        } else {
                            var curriculumItem = curriculumItems.find(function(item) {
                                return item && item.id === entry.subjectId;
                            });
                            if (entry.subjectType && curriculumItem && entry.subjectType !== curriculumItem.type) {
                                addReference('education-teacher-subject-type', 'education', 'educational-institution',
                                    institution, entryPath + '.subjectType', entry.subjectType,
                                    'Teacher assignment subject type disagrees with curriculum');
                            }
                        }
                        if (entry.hiredYear !== undefined && entry.hiredYear !== null &&
                            String(entry.hiredYear).trim() !== '' && !Number.isFinite(Number(entry.hiredYear))) {
                            addReference('education-teacher-hired-year', 'education', 'educational-institution',
                                institution, entryPath + '.hiredYear', entry.hiredYear,
                                'Teacher hired year must be numeric');
                        }
                    }
                });
            });
            (Array.isArray(institution.students) ? institution.students : []).forEach(function(student, index) {
                if (!student || !_hasId(student.studentId)) return;
                var studentCharacter = characters.find(function(character) {
                    return character && character.id === student.studentId;
                });
                var characterEducation = studentCharacter && studentCharacter.education &&
                    typeof studentCharacter.education === 'object' &&
                    !Array.isArray(studentCharacter.education)
                    ? studentCharacter.education[institution.id] : null;
                if (!characterEducation || characterEducation.graduated === true ||
                    characterEducation.withdrawn === true) {
                    addReference('education-roster-character-mismatch', 'education', 'educational-institution',
                        institution, 'students[' + index + '].studentId', student.studentId,
                        'Active institution student roster has no matching active character education record');
                } else if (student.enrollmentYear != null && characterEducation.enrolledYear != null &&
                    Number.isFinite(Number(student.enrollmentYear)) &&
                    Number.isFinite(Number(characterEducation.enrolledYear)) &&
                    Number(student.enrollmentYear) !== Number(characterEducation.enrolledYear)) {
                    addReference('education-enrollment-year-mismatch', 'education', 'educational-institution',
                        institution, 'students[' + index + '].enrollmentYear', student.enrollmentYear,
                        'Institution and character education enrollment years disagree', 'warning');
                }
            });
            if (institution.headmaster != null &&
                (typeof institution.headmaster !== 'object' || Array.isArray(institution.headmaster))) {
                addReference('education-headmaster-shape', 'education', 'educational-institution',
                    institution, 'headmaster', null, 'Active headmaster record must be an object or null');
            }
            var headmasterId = institution.headmaster && institution.headmaster.characterId;
            if (institution.headmaster && !_hasId(headmasterId)) {
                addReference('education-headmaster-entry', 'education', 'educational-institution',
                    institution, 'headmaster.characterId', null, 'Active headmaster record has no valid characterId');
            }
            if (_hasId(headmasterId) && !has(characterIds, headmasterId)) {
                addReference('education-headmaster', 'education', 'educational-institution',
                    institution, 'headmaster.characterId', headmasterId, 'Active headmaster reference points to a missing character');
            }
            (Array.isArray(institution.taughtRoles) ? institution.taughtRoles : []).forEach(function(entry, index) {
                var roleId = typeof entry === 'string' ? entry : entry && (entry.roleId || entry.id);
                if (!_hasId(roleId)) {
                    addReference('education-taught-role-entry', 'education', 'educational-institution',
                        institution, 'taughtRoles[' + index + ']', null,
                        'Taught role entry has no valid role ID');
                } else if (!has(roleIds, roleId)) {
                    addReference('education-taught-role', 'education', 'educational-institution',
                        institution, 'taughtRoles[' + index + ']', roleId, 'Institution teaches a missing role');
                }
            });
        });

        // Industry enterprise references and ownership. Crime, vendetta,
        // disaster and event IDs are not treated as live references here:
        // those records can intentionally preserve historical provenance.
        enterprises.forEach(function(enterprise) {
            if (!enterprise || typeof enterprise !== 'object') return;
            var validOwnerTypes = ['none', 'character', 'household', 'settlement', 'state'];
            if (!_hasId(enterprise.ownerType) || validOwnerTypes.indexOf(enterprise.ownerType) === -1) {
                addReference('enterprise-owner-type-invalid', 'industry', 'enterprise',
                    enterprise, 'ownerType', enterprise.ownerType, 'Enterprise has an unsupported or missing owner type');
            }
            var validOwnershipTypes = ['public', 'private'];
            if (!_hasId(enterprise.ownershipType) || validOwnershipTypes.indexOf(enterprise.ownershipType) === -1) {
                addReference('enterprise-ownership-type-invalid', 'industry', 'enterprise',
                    enterprise, 'ownershipType', enterprise.ownershipType, 'Enterprise has an unsupported or missing ownership type');
            }
            if (!_hasId(enterprise.typeId)) {
                addReference('enterprise-type-missing', 'industry', 'enterprise',
                    enterprise, 'typeId', enterprise.typeId, 'Enterprise has no valid enterprise type ID');
            }
            if (enterprise.workerList != null && !Array.isArray(enterprise.workerList)) {
                addReference('enterprise-workers-shape', 'industry', 'enterprise',
                    enterprise, 'workerList', null, 'Enterprise workerList must be an array');
            }
            if (_hasId(enterprise.typeId) && !has(enterpriseTypeIds, enterprise.typeId)) {
                addReference('enterprise-type', 'industry', 'enterprise',
                    enterprise, 'typeId', enterprise.typeId, 'Enterprise references a missing enterprise type');
            }
            if (_hasId(enterprise.locationId) && !has(placeIds, enterprise.locationId)) {
                addReference('enterprise-location', 'industry', 'enterprise',
                    enterprise, 'locationId', enterprise.locationId, 'Enterprise references a missing location');
            }
            if (_hasId(enterprise.ownerId)) {
                var ownerSet = enterprise.ownerType === 'character' ? characterIds
                    : enterprise.ownerType === 'household' ? householdIds
                    : (enterprise.ownerType === 'settlement' || enterprise.ownerType === 'state') ? placeIds
                    : null;
                if (ownerSet && !has(ownerSet, enterprise.ownerId)) {
                    addReference('enterprise-owner', 'industry', 'enterprise',
                        enterprise, 'ownerId', enterprise.ownerId, 'Enterprise owner reference does not resolve');
                }
                if (enterprise.ownerType === 'household' && has(householdIds, enterprise.ownerId)) {
                    var ownerHousehold = householdById.get(enterprise.ownerId);
                    var reverseEnterprises = ownerHousehold && Array.isArray(ownerHousehold.enterprises)
                        ? ownerHousehold.enterprises : [];
                    if (reverseEnterprises.indexOf(enterprise.id) === -1) {
                        addReference('enterprise-household-reverse', 'industry', 'enterprise',
                            enterprise, 'ownerId', enterprise.ownerId,
                            'Household-owned enterprise is missing from the household reverse index');
                    }
                }
                if (enterprise.ownerType === 'none') {
                    addReference('enterprise-owner-type', 'industry', 'enterprise',
                        enterprise, 'ownerId', enterprise.ownerId, 'Unowned enterprise must not retain an owner ID', 'warning');
                }
            } else if (enterprise.ownerType && enterprise.ownerType !== 'none') {
                addReference('enterprise-owner-missing', 'industry', 'enterprise',
                    enterprise, 'ownerId', null, 'Owned enterprise has no owner ID');
            }
            (Array.isArray(enterprise.workerList) ? enterprise.workerList : []).forEach(function(workerId, index) {
                if (!_hasId(workerId)) {
                    addReference('enterprise-worker-entry', 'industry', 'enterprise',
                        enterprise, 'workerList[' + index + ']', workerId, 'Enterprise worker entry is not a valid character ID');
                } else if (!has(characterIds, workerId)) {
                    addReference('enterprise-worker', 'industry', 'enterprise',
                        enterprise, 'workerList[' + index + ']', workerId, 'Enterprise worker reference points to a missing character');
                }
            });
        });

        // Settlement records are keyed by location ID, not by record.id.
        var settlementData = data.settlementData && typeof data.settlementData === 'object'
            ? data.settlementData : {};
        var settlementGovernmentDefinitions = window.SettlementGovernmentDefinitions;
        var settlementFeatureDefinitions = window.SettlementFeatureDefinitions;
        var settlementGovernmentRules = window.SettlementGovernmentRules;
        var knownSettlementFeatures = new Set(
            settlementFeatureDefinitions && Array.isArray(settlementFeatureDefinitions.FEATURES)
                ? settlementFeatureDefinitions.FEATURES.filter(function(feature) {
                    return feature && _hasId(feature.id);
                }).map(function(feature) { return feature.id; })
                : []
        );
        var settlementLawDefinitions = window.SettlementLawDefinitions;
        var settlementFiscalRules = window.SettlementFiscalRules;
        var settlementDefinitionsAvailable = settlementGovernmentDefinitions &&
            settlementGovernmentRules && settlementFeatureDefinitions &&
            settlementLawDefinitions && settlementFiscalRules;
        if (Object.keys(settlementData).length && !settlementDefinitionsAvailable) {
            validatorErrors.push({
                code: 'validator-failed:settlement-definitions',
                severity: 'error',
                domain: 'settlements',
                recordType: 'validator',
                recordId: null,
                recordLabel: 'settlement-definitions',
                field: null,
                targetId: null,
                message: 'Settlement definitions/rules did not load; government, justice, feature, law and fiscal records could not be fully validated',
                repair: 'unavailable',
                historical: false
            });
        }
        Object.keys(settlementData).forEach(function(locationId) {
            if (!has(placeIds, locationId)) {
                addIssue({
                    id: 'settlement-location:' + locationId,
                    code: 'settlement-location',
                    severity: 'error',
                    domain: 'settlements',
                    recordType: 'settlement',
                    recordId: locationId,
                    recordLabel: locationId,
                    field: 'settlementData[' + locationId + ']',
                    targetId: locationId,
                    message: 'Settlement data is keyed by a missing location',
                    repair: 'manual-review',
                    historical: false
                });
            }
            var settlement = settlementData[locationId];
            if (!settlement || typeof settlement !== 'object' || Array.isArray(settlement)) {
                addIssue({
                    id: 'settlement-record:' + locationId,
                    code: 'settlement-record',
                    severity: 'error',
                    domain: 'settlements',
                    recordType: 'settlement',
                    recordId: locationId,
                    recordLabel: locationId,
                    field: 'settlementData[' + locationId + ']',
                    targetId: null,
                    message: 'Settlement data is not a valid record object',
                    repair: 'manual-review',
                    historical: false
                });
                return;
            }
            if (_hasId(settlement.locationId) && settlement.locationId !== locationId) {
                addReference('settlement-location-key-mismatch', 'settlements', 'settlement',
                    { id: locationId, name: locationId }, 'locationId', settlement.locationId,
                    'Settlement record locationId must match its settlementData key');
            }
            if (!_hasId(settlement.rankId)) {
                addReference('settlement-rank-missing', 'settlements', 'settlement',
                    { id: locationId, name: locationId }, 'rankId', null,
                    'Settlement record has no rank ID');
            }
            if (settlementGovernmentRules &&
                typeof settlementGovernmentRules.validateGovernmentType === 'function' &&
                settlement.governmentType !== undefined) {
                var governmentValidation = settlementGovernmentRules.validateGovernmentType(settlement.governmentType);
                if (!governmentValidation.valid) {
                    addReference('settlement-government-type', 'settlements', 'settlement',
                        { id: locationId, name: locationId }, 'governmentType',
                        settlement.governmentType, 'Settlement has an invalid government type');
                }
            }
            if (settlementGovernmentRules &&
                typeof settlementGovernmentRules.validateJusticeSeverity === 'function' &&
                settlement.justiceSeverity !== undefined) {
                var justiceValidation = settlementGovernmentRules.validateJusticeSeverity(settlement.justiceSeverity);
                if (!justiceValidation.valid) {
                    addReference('settlement-justice-severity', 'settlements', 'settlement',
                        { id: locationId, name: locationId }, 'justiceSeverity',
                        settlement.justiceSeverity, 'Settlement has an invalid justice severity');
                }
            }
            var settlementStateReligion = _hasId(settlement.stateReligionId)
                ? religions.find(function(religion) {
                    return religion && religion.id === settlement.stateReligionId;
                }) : null;
            if (settlement.governmentType === 'theocracy') {
                if (!settlementStateReligion || settlementStateReligion.isDeprecated === true) {
                    addReference('settlement-state-religion', 'settlements', 'settlement',
                        { id: locationId, name: locationId }, 'stateReligionId',
                        settlement.stateReligionId, 'Theocratic settlement requires a valid, non-deprecated state religion');
                }
            } else if (_hasId(settlement.stateReligionId)) {
                if (!settlementStateReligion) {
                    addReference('settlement-state-religion', 'settlements', 'settlement',
                        { id: locationId, name: locationId }, 'stateReligionId',
                        settlement.stateReligionId, 'Settlement state religion references a missing religion');
                } else if (settlementStateReligion.isDeprecated === true) {
                    addReference('settlement-state-religion-deprecated', 'settlements', 'settlement',
                        { id: locationId, name: locationId }, 'stateReligionId',
                        settlement.stateReligionId, 'Settlement official state religion is deprecated');
                }
            }
            if (settlement.useReligiousLawsAsCivil !== undefined &&
                typeof settlement.useReligiousLawsAsCivil !== 'boolean') {
                addReference('settlement-religious-laws-policy', 'settlements', 'settlement',
                    { id: locationId, name: locationId }, 'useReligiousLawsAsCivil',
                    settlement.useReligiousLawsAsCivil, 'Religious law policy must be a boolean');
            }
            if (settlement.governmentType === 'theocracy' &&
                settlement.useReligiousLawsAsCivil !== true) {
                addReference('settlement-theocracy-law-policy', 'settlements', 'settlement',
                    { id: locationId, name: locationId }, 'useReligiousLawsAsCivil',
                    settlement.useReligiousLawsAsCivil,
                    'Theocracy must apply its official religion laws as civil law');
            }
            if (settlement.hasWatch !== undefined || settlement.watchSize !== undefined) {
                var watchValidation = settlementGovernmentRules &&
                    typeof settlementGovernmentRules.validateWatch === 'function'
                    ? settlementGovernmentRules.validateWatch({
                        hasWatch: settlement.hasWatch,
                        watchSize: settlement.watchSize
                    }) : null;
                if (!watchValidation || !watchValidation.valid) {
                    addReference('settlement-watch-configuration', 'settlements', 'settlement',
                        { id: locationId, name: locationId }, 'hasWatch/watchSize', null,
                        'Settlement watch configuration is invalid');
                }
            }
            var fiscalUpdate = {};
            ['taxRate', 'tradeTariff', 'industryTaxRate'].forEach(function(field) {
                if (settlement[field] !== undefined) fiscalUpdate[field] = settlement[field];
            });
            if (Object.keys(fiscalUpdate).length && settlementFiscalRules &&
                typeof settlementFiscalRules.validateFiscalUpdate === 'function') {
                var fiscalValidation = settlementFiscalRules.validateFiscalUpdate(fiscalUpdate);
                if (!fiscalValidation.valid) {
                    addReference('settlement-fiscal-rates', 'settlements', 'settlement',
                        { id: locationId, name: locationId }, 'taxRate/tradeTariff/industryTaxRate', null,
                        'Settlement fiscal rates violate the canonical range/type rules');
                }
            }
            var budgetAllocation = {};
            ['educationBudget', 'governmentSalaryBudget', 'infrastructureBudget', 'militaryBudget'].forEach(function(field) {
                if (settlement[field] !== undefined) budgetAllocation[field] = settlement[field];
            });
            if (Object.keys(budgetAllocation).length && settlementFiscalRules &&
                typeof settlementFiscalRules.validateBudgetAllocation === 'function') {
                var budgetValidation = settlementFiscalRules.validateBudgetAllocation(budgetAllocation);
                if (!budgetValidation.valid) {
                    addReference('settlement-budget-allocation', 'settlements', 'settlement',
                        { id: locationId, name: locationId }, 'educationBudget/governmentSalaryBudget/infrastructureBudget/militaryBudget',
                        null, 'Settlement budget allocation contains invalid values');
                }
            }
            ['wealth', 'totalDebt', 'educationSpending', 'infrastructureSpending',
                'militarySpending', 'watchSize', 'foundedYear', 'lastUpgraded',
                'watchFounded', 'budgetAllocationYear', 'baseProsperity'].forEach(function(field) {
                if (settlement[field] !== undefined && settlement[field] !== null &&
                    !Number.isFinite(settlement[field])) {
                    addReference('settlement-' + field + '-invalid', 'settlements', 'settlement',
                        { id: locationId, name: locationId }, field, settlement[field],
                        'Settlement ' + field + ' must be a finite number');
                }
            });
            if (settlement.civilLaws !== undefined && !Array.isArray(settlement.civilLaws)) {
                addReference('settlement-civil-laws-shape', 'settlements', 'settlement',
                    { id: locationId, name: locationId }, 'civilLaws', null,
                    'Settlement civilLaws must be an array');
            }
            var lawIds = new Set();
            var lawNames = new Set();
            (Array.isArray(settlement.civilLaws) ? settlement.civilLaws : []).forEach(function(law, index) {
                var lawPath = 'civilLaws[' + index + ']';
                if (!law || typeof law !== 'object' || Array.isArray(law)) {
                    addReference('settlement-civil-law-entry', 'settlements', 'settlement',
                        { id: locationId, name: locationId }, lawPath, null,
                        'Civil law entry must be an object');
                    return;
                }
                if (!_hasId(law.id)) {
                    addReference('settlement-civil-law-id', 'settlements', 'settlement',
                        { id: locationId, name: locationId }, lawPath + '.id', null,
                        'Civil law entry has no valid ID');
                } else if (lawIds.has(law.id)) {
                    addReference('settlement-civil-law-duplicate-id', 'settlements', 'settlement',
                        { id: locationId, name: locationId }, lawPath + '.id', law.id,
                        'Civil law IDs must be unique within a settlement', 'warning');
                } else lawIds.add(law.id);
                if (typeof law.name !== 'string' || law.name.trim() === '') {
                    addReference('settlement-civil-law-name', 'settlements', 'settlement',
                        { id: locationId, name: locationId }, lawPath + '.name', law.name,
                        'Civil law requires a non-empty name');
                } else {
                    var normalizedLawName = law.name.trim().toLowerCase();
                    if (lawNames.has(normalizedLawName)) {
                        addReference('settlement-civil-law-duplicate-name', 'settlements', 'settlement',
                            { id: locationId, name: locationId }, lawPath + '.name', law.name,
                            'Civil law names must be unique within a settlement', 'warning');
                    }
                    lawNames.add(normalizedLawName);
                }
                if (law.lawCategory !== undefined && law.lawCategory !== 'civil') {
                    addReference('settlement-civil-law-category', 'settlements', 'settlement',
                        { id: locationId, name: locationId }, lawPath + '.lawCategory', law.lawCategory,
                        'Settlement civil law records must use the civil category');
                }
                var lawDefs = settlementLawDefinitions;
                if (lawDefs) {
                    var lawTypeIds = (lawDefs.LAW_TYPES || []).map(function(item) { return item.id; });
                    var lawDomainIds = (lawDefs.LAW_DOMAINS || []).map(function(item) { return item.id; });
                    var lawSeverityIds = (lawDefs.LAW_SEVERITIES || []).map(function(item) { return item.id; });
                    if (lawTypeIds.indexOf(law.type) === -1 ||
                        lawDomainIds.indexOf(law.domain) === -1 ||
                        lawSeverityIds.indexOf(law.severity) === -1) {
                        addReference('settlement-civil-law-enum', 'settlements', 'settlement',
                            { id: locationId, name: locationId }, lawPath, law.id,
                            'Civil law type, domain or severity is not in the canonical definitions');
                    }
                }
                if (law.description !== undefined && typeof law.description !== 'string') {
                    addReference('settlement-civil-law-description', 'settlements', 'settlement',
                        { id: locationId, name: locationId }, lawPath + '.description', law.description,
                        'Civil law description must be a string');
                }
                if (law.notes !== undefined && typeof law.notes !== 'string') {
                    addReference('settlement-civil-law-notes', 'settlements', 'settlement',
                        { id: locationId, name: locationId }, lawPath + '.notes', law.notes,
                        'Civil law notes must be a string');
                }
                if (law.crimeMapping !== undefined) {
                    var mapping = law.crimeMapping;
                    if (!mapping || typeof mapping !== 'object' || Array.isArray(mapping)) {
                        addReference('settlement-civil-law-crime-mapping', 'settlements', 'settlement',
                            { id: locationId, name: locationId }, lawPath + '.crimeMapping', null,
                            'Civil law crimeMapping must be an object when supplied');
                    } else {
                        ['crimeType', 'punishment'].forEach(function(field) {
                            if (mapping[field] !== undefined && mapping[field] !== null &&
                                (typeof mapping[field] !== 'string' || mapping[field].trim() === '')) {
                                addReference('settlement-civil-law-crime-mapping', 'settlements', 'settlement',
                                    { id: locationId, name: locationId }, lawPath + '.crimeMapping.' + field,
                                    mapping[field], 'Civil law crime mapping ' + field + ' must be a non-empty string or null');
                            }
                        });
                        if (mapping.isEnforced !== undefined && typeof mapping.isEnforced !== 'boolean') {
                            addReference('settlement-civil-law-crime-mapping', 'settlements', 'settlement',
                                { id: locationId, name: locationId }, lawPath + '.crimeMapping.isEnforced',
                                mapping.isEnforced, 'Civil law crime mapping isEnforced must be boolean');
                        }
                        if (mapping.notes !== undefined && typeof mapping.notes !== 'string') {
                            addReference('settlement-civil-law-crime-mapping', 'settlements', 'settlement',
                                { id: locationId, name: locationId }, lawPath + '.crimeMapping.notes',
                                mapping.notes, 'Civil law crime mapping notes must be a string');
                        }
                    }
                }
                ['createdYear', 'updatedYear'].forEach(function(field) {
                    if (law[field] !== undefined && !Number.isFinite(law[field])) {
                        addReference('settlement-civil-law-' + field, 'settlements', 'settlement',
                            { id: locationId, name: locationId }, lawPath + '.' + field, law[field],
                            'Civil law ' + field + ' must be a finite year');
                    }
                });
            });
            if (settlement.disasterImpacts !== undefined && !Array.isArray(settlement.disasterImpacts)) {
                addReference('settlement-disaster-impacts-shape', 'settlements', 'settlement',
                    { id: locationId, name: locationId }, 'disasterImpacts', null,
                    'Settlement disasterImpacts must be an array');
            }
            var seenDisasterImpacts = new Set();
            (Array.isArray(settlement.disasterImpacts) ? settlement.disasterImpacts : []).forEach(function(impact, index) {
                var impactPath = 'disasterImpacts[' + index + ']';
                if (!impact || typeof impact !== 'object' || Array.isArray(impact)) {
                    addReference('settlement-disaster-impact-entry', 'settlements', 'settlement',
                        { id: locationId, name: locationId }, impactPath, null,
                        'Settlement disaster impact must be an object');
                    return;
                }
                if (!_hasId(impact.disasterId)) {
                    addReference('settlement-disaster-impact-id', 'settlements', 'settlement',
                        { id: locationId, name: locationId }, impactPath + '.disasterId', null,
                        'Settlement disaster impact requires a disaster ID');
                } else {
                    if (seenDisasterImpacts.has(impact.disasterId)) {
                        addReference('settlement-disaster-impact-duplicate', 'settlements', 'settlement',
                            { id: locationId, name: locationId }, impactPath + '.disasterId', impact.disasterId,
                            'Settlement disaster impact is duplicated', 'warning');
                    }
                    seenDisasterImpacts.add(impact.disasterId);
                    if (!disasters.some(function(record) { return record && record.id === impact.disasterId; })) {
                        addHistoricalReference('settlement-disaster-impact-provenance', 'settlement-impact', { id: locationId, name: locationId },
                            impactPath + '.disasterId', impact.disasterId,
                            'Referenced disaster record no longer exists; preserve the settlement impact snapshot', 'settlements');
                    }
                }
                if (typeof impact.year !== 'number' || !Number.isFinite(impact.year)) {
                    addReference('settlement-disaster-impact-year', 'settlements', 'settlement',
                        { id: locationId, name: locationId }, impactPath + '.year', impact.year,
                        'Settlement disaster impact year must be finite');
                }
                ['prosperityLoss', 'crimeIncrease'].forEach(function(field) {
                    if (typeof impact[field] !== 'number' || !Number.isFinite(impact[field]) || impact[field] < 0) {
                        addReference('settlement-disaster-impact-value', 'settlements', 'settlement',
                            { id: locationId, name: locationId }, impactPath + '.' + field, impact[field],
                            'Settlement disaster impact ' + field + ' must be a non-negative finite number');
                    }
                });
            });
            if (settlement.crimeImpacts !== undefined && !Array.isArray(settlement.crimeImpacts)) {
                addReference('settlement-crime-impacts-shape', 'settlements', 'settlement',
                    { id: locationId, name: locationId }, 'crimeImpacts', null,
                    'Settlement crimeImpacts must be an array');
            }
            var seenCrimeImpacts = new Set();
            (Array.isArray(settlement.crimeImpacts) ? settlement.crimeImpacts : []).forEach(function(impact, index) {
                var impactPath = 'crimeImpacts[' + index + ']';
                if (!impact || typeof impact !== 'object' || Array.isArray(impact)) {
                    addReference('settlement-crime-impact-entry', 'settlements', 'settlement',
                        { id: locationId, name: locationId }, impactPath, null,
                        'Settlement crime impact must be an object');
                    return;
                }
                if (typeof impact.type !== 'string' || impact.type.trim() === '') {
                    addReference('settlement-crime-impact-type', 'settlements', 'settlement',
                        { id: locationId, name: locationId }, impactPath + '.type', impact.type,
                        'Settlement crime impact requires a non-empty type');
                }
                if (typeof impact.year !== 'number' || !Number.isFinite(impact.year)) {
                    addReference('settlement-crime-impact-year', 'settlements', 'settlement',
                        { id: locationId, name: locationId }, impactPath + '.year', impact.year,
                        'Settlement crime impact year must be finite');
                }
                if (impact.crimeId != null) {
                    if (!_hasId(impact.crimeId)) {
                        addReference('settlement-crime-impact-id', 'settlements', 'settlement',
                            { id: locationId, name: locationId }, impactPath + '.crimeId', impact.crimeId,
                            'Settlement crime impact crimeId must be a non-empty string or null');
                    } else {
                        if (seenCrimeImpacts.has(impact.crimeId)) {
                            addReference('settlement-crime-impact-duplicate', 'settlements', 'settlement',
                                { id: locationId, name: locationId }, impactPath + '.crimeId', impact.crimeId,
                                'Settlement crime impact is duplicated', 'warning');
                        }
                        seenCrimeImpacts.add(impact.crimeId);
                        if (!crimes.some(function(record) { return record && record.id === impact.crimeId; })) {
                            addHistoricalReference('settlement-crime-impact-provenance', 'settlement-impact',
                                { id: locationId, name: locationId }, impactPath + '.crimeId', impact.crimeId,
                                'Referenced crime record no longer exists; preserve the settlement impact snapshot', 'settlements');
                        }
                    }
                }
                [['victimId', 'victim'], ['killerId', 'killer'], ['condemnedId', 'condemned character']].forEach(function(spec) {
                    var actorId = impact[spec[0]];
                    if (_hasId(actorId) && !has(characterIds, actorId)) {
                        addHistoricalReference('settlement-crime-impact-actor-provenance', 'settlement-impact',
                            { id: locationId, name: locationId }, impactPath + '.' + spec[0], actorId,
                            'Historical settlement crime impact ' + spec[1] + ' ID no longer resolves; preserve provenance', 'settlements');
                    }
                });
                if (impact.solved !== undefined && typeof impact.solved !== 'boolean') {
                    addReference('settlement-crime-impact-solved', 'settlements', 'settlement',
                        { id: locationId, name: locationId }, impactPath + '.solved', impact.solved,
                        'Settlement crime impact solved flag must be boolean');
                }
                if (impact.lawViolations !== undefined &&
                    (!Number.isInteger(impact.lawViolations) || impact.lawViolations < 0)) {
                    addReference('settlement-crime-impact-law-violations', 'settlements', 'settlement',
                        { id: locationId, name: locationId }, impactPath + '.lawViolations', impact.lawViolations,
                        'Settlement crime impact lawViolations must be a non-negative integer');
                }
            });
            if (settlement.demolitionHistory !== undefined && !Array.isArray(settlement.demolitionHistory)) {
                addReference('settlement-demolition-history-shape', 'settlements', 'settlement',
                    { id: locationId, name: locationId }, 'demolitionHistory', null,
                    'Settlement demolitionHistory must be an array');
            }
            (Array.isArray(settlement.demolitionHistory) ? settlement.demolitionHistory : []).forEach(function(entry, index) {
                var historyPath = 'demolitionHistory[' + index + ']';
                if (!entry || typeof entry !== 'object' || Array.isArray(entry)) {
                    addReference('settlement-demolition-history-entry', 'settlements', 'settlement',
                        { id: locationId, name: locationId }, historyPath, null,
                        'Settlement demolition history entry must be an object');
                    return;
                }
                if (!_hasId(entry.featureId)) {
                    addReference('settlement-demolition-feature-id', 'settlements', 'settlement',
                        { id: locationId, name: locationId }, historyPath + '.featureId', entry.featureId,
                        'Demolition history requires a feature ID snapshot');
                }
                ['demolishedYear', 'recordedAt'].forEach(function(field) {
                    if (entry[field] !== undefined &&
                        (typeof entry[field] !== 'number' || !Number.isFinite(entry[field]))) {
                        addReference('settlement-demolition-history-date', 'settlements', 'settlement',
                            { id: locationId, name: locationId }, historyPath + '.' + field, entry[field],
                            'Demolition history ' + field + ' must be finite');
                    }
                });
            });
            if (settlement.featureIds !== undefined) {
                if (!Array.isArray(settlement.featureIds)) {
                    addReference('settlement-features-shape', 'settlements', 'settlement',
                        { id: locationId, name: locationId }, 'featureIds', null,
                        'Settlement featureIds must be an array');
                } else {
                    var seenFeatureIds = new Set();
                    settlement.featureIds.forEach(function(featureId, index) {
                        if (!_hasId(featureId) || !knownSettlementFeatures.has(featureId)) {
                            addReference('settlement-feature', 'settlements', 'settlement',
                                { id: locationId, name: locationId }, 'featureIds[' + index + ']',
                                featureId, 'Settlement references an unknown feature');
                        } else if (seenFeatureIds.has(featureId)) {
                            addReference('settlement-feature-duplicate', 'settlements', 'settlement',
                                { id: locationId, name: locationId }, 'featureIds[' + index + ']',
                                featureId, 'Settlement feature is duplicated', 'warning');
                        }
                        seenFeatureIds.add(featureId);
                    });
                }
            }
            if (_hasId(settlement.specializationRoleId) && !has(roleIds, settlement.specializationRoleId)) {
                addIssue({
                    id: 'settlement-specialization:' + locationId,
                    code: 'settlement-specialization',
                    severity: 'error',
                    domain: 'settlements',
                    recordType: 'settlement',
                    recordId: locationId,
                    recordLabel: locationId,
                    field: 'specializationRoleId',
                    targetId: settlement.specializationRoleId,
                    message: 'Settlement specialization references a missing role',
                    repair: 'manual-review',
                    historical: false
                });
            }
            if (settlement && _hasId(settlement.rankId) && !has(rankIds, settlement.rankId)) {
                addIssue({
                    id: 'settlement-rank:' + locationId,
                    code: 'settlement-rank',
                    severity: 'error',
                    domain: 'settlements',
                    recordType: 'settlement',
                    recordId: locationId,
                    recordLabel: locationId,
                    field: 'rankId',
                    targetId: settlement.rankId,
                    message: 'Settlement references a missing rank',
                    repair: 'manual-review',
                    historical: false
                });
            }
        });

        var reportIssues = issues.concat(validatorErrors);
        reportIssues.forEach(function(issue) {
            issue.domainOwner = issue.domain || 'core';
            issue.repairStatus = issue.repair || 'manual-review';
        });

        return {
            version: 1,
            generatedAt: new Date().toISOString(),
            summary: {
                total: reportIssues.length,
                critical: reportIssues.filter(function(x) { return x.severity === 'critical'; }).length,
                errors: reportIssues.filter(function(x) { return x.severity === 'error'; }).length,
                warnings: reportIssues.filter(function(x) { return x.severity === 'warning'; }).length,
                validatorsFailed: validatorErrors.length
            },
            issues: reportIssues
        };
    }

    // Public API is read-only. Mutating repair functions remain private until
    // a previewable, transactional repair orchestrator is implemented.
    window.DataIntegrity = Object.freeze({
        audit: auditDataIntegrity,
        version: 1
    });
    window.auditDataIntegrity = auditDataIntegrity;

})();
