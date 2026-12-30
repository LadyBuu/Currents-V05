/**
 * =============================================================================
 * STILL WATERS - FAMILY QUERIES (js/character/family-queries.js)
 * =============================================================================
 *
 * Semantic reads over the canonical parent_child edge collection.
 *
 * SCOPE:
 *   - Traversal of parent_child edges
 *   - Projection of edges into family-shaped objects
 *   - Composition of FamilyRules classification into results
 *   - Construction of the biological ancestor provider used by
 *     FamilyRules.classifyKinship, isBloodRelated, and
 *     wouldCreateBiologicalCycle
 *   - Kinship wrappers (cousins, aunts/uncles, nieces/nephews)
 *   - Numeric kinship closeness
 *   - Kinship-based filters (isFirstCousin, isAuntOrUncle, ...)
 *
 * OUT OF SCOPE:
 *   - Edge validity policy        -> family-rules.js
 *   - Mutations                   -> family-commands.js
 *   - Aggregation                 -> family-statistics.js
 *   - Persistence                 -> family-state.js + storage.js
 *
 * READING CONTRACT:
 *   - Every returned object is a fresh projection. No live edge objects
 *     escape this module.
 *   - Missing input returns null (singular) or [] (collection).
 *   - This module does not classify siblings, orphan status, or kinship
 *     itself. It gathers parentage facts and calls FamilyRules.
 *
 * PROVIDER CONTRACT:
 *   getAncestorProvider() returns a pure function usable by FamilyRules
 *   for kinship classification and cycle detection. The provider walks
 *   biological parent edges only. Legal and social parentage does not
 *   participate in blood kinship.
 *
 * KINSHIP WRAPPERS:
 *   The wrappers below (cousins, aunts/uncles, nieces/nephews) iterate
 *   CharacterState's collection and classify each candidate against the
 *   subject using FamilyRules.classifyKinship. They are O(n) per call.
 *   Fine for populations in the low thousands. If they become hot,
 *   reverse indexes belong in FamilyState.
 *
 * NUMERIC CLOSENESS:
 *   getKinshipCloseness returns an integer:
 *     0   self
 *     1   parent / child
 *     2   sibling / grandparent / grandchild
 *     3   aunt/uncle / niece/nephew
 *     4   first cousin
 *     5+  more distant cousins (degree + 1)
 *     99  unrelated
 *   The numeric value is a projection of the same classification that
 *   classifyKinship computes. It is defined here, not in FamilyRules,
 *   because it is a query-facing convenience metric.
 *
 * DEPENDENCIES (REQUIRED):
 *   - family-state.js:    FamilyState
 *   - family-rules.js:    FamilyRules
 *   - character-state.js: CharacterState (for candidate iteration and
 *                         for existence checks)
 *
 * ICON POLICY: No emojis. No icons.
 *
 * =============================================================================
 */

(function () {
    'use strict';

    if (!window.FamilyState) {
        throw new Error(
            'family-queries.js: family-state.js must load first.'
        );
    }
    if (!window.FamilyRules) {
        throw new Error(
            'family-queries.js: family-rules.js must load first.'
        );
    }
    if (!window.CharacterState) {
        throw new Error(
            'family-queries.js: character-state.js must load first.'
        );
    }

    var FS = window.FamilyState;
    var FR = window.FamilyRules;
    var CS = window.CharacterState;

    // =========================================================================
    // 1. HELPERS
    // =========================================================================

    function _hasId(v) {
        return typeof v === 'string' && v.length > 0;
    }

    function _isMissing(v) {
        return v === undefined || v === null;
    }

    function _readEdge(id) {
        return FS.getEdgeCopy(id);
    }

    function _allCharacterIds() {
        var all = CS.getAllCharacters();
        var out = [];
        for (var i = 0; i < all.length; i++) {
            if (all[i] && _hasId(all[i].id)) out.push(all[i].id);
        }
        return out;
    }

    // =========================================================================
    // 2. EDGE PROJECTIONS
    // =========================================================================

    function getEdge(id) {
        if (!_hasId(id)) return null;
        return _readEdge(id);
    }

    function getEdgesForParent(parentId, options) {
        if (!_hasId(parentId)) return [];
        options = options || {};
        var ids = FS.idsForParent(parentId);
        var out = [];
        for (var i = 0; i < ids.length; i++) {
            var e = _readEdge(ids[i]);
            if (!e) continue;
            if (options.status && e.status !== options.status) continue;
            if (options.parentType && e.parentType !== options.parentType) continue;
            if (options.parentRole && e.parentRole !== options.parentRole) continue;
            out.push(e);
        }
        return out;
    }

    function getEdgesForChild(childId, options) {
        if (!_hasId(childId)) return [];
        options = options || {};
        var ids = FS.idsForChild(childId);
        var out = [];
        for (var i = 0; i < ids.length; i++) {
            var e = _readEdge(ids[i]);
            if (!e) continue;
            if (options.status && e.status !== options.status) continue;
            if (options.parentType && e.parentType !== options.parentType) continue;
            if (options.parentRole && e.parentRole !== options.parentRole) continue;
            out.push(e);
        }
        return out;
    }

    // =========================================================================
    // 3. PARENT LOOKUPS
    // =========================================================================

    function getParents(childId, options) {
        if (!_hasId(childId)) return [];
        options = options || {};
        var status = options.includeEnded === true ? null : 'ongoing';
        return getEdgesForChild(childId, {
            status: status,
            parentType: options.parentType,
            parentRole: options.parentRole
        });
    }

    function getParentsByRole(childId) {
        var parents = getParents(childId);
        var fathers = [];
        var mothers = [];
        var others = [];
        for (var i = 0; i < parents.length; i++) {
            var p = parents[i];
            if (p.parentRole === FR.PARENT_ROLE.FATHER) fathers.push(p);
            else if (p.parentRole === FR.PARENT_ROLE.MOTHER) mothers.push(p);
            else others.push(p);
        }
        return { fathers: fathers, mothers: mothers, others: others };
    }

    function getBiologicalParentIds(childId) {
        if (!_hasId(childId)) return [];
        var edges = getEdgesForChild(childId, {
            status: 'ongoing',
            parentType: FR.PARENT_TYPE.BIOLOGICAL
        });
        var out = [];
        var seen = {};
        for (var i = 0; i < edges.length; i++) {
            var id = edges[i].parentId;
            if (!seen[id]) {
                seen[id] = true;
                out.push(id);
            }
        }
        return out;
    }

    function getLegalParentIds(childId) {
        if (!_hasId(childId)) return [];
        var edges = getEdgesForChild(childId, {
            status: 'ongoing',
            parentType: FR.PARENT_TYPE.LEGAL
        });
        var out = [];
        var seen = {};
        for (var i = 0; i < edges.length; i++) {
            var id = edges[i].parentId;
            if (!seen[id]) {
                seen[id] = true;
                out.push(id);
            }
        }
        return out;
    }

    function getSocialParentIds(childId) {
        if (!_hasId(childId)) return [];
        var edges = getEdgesForChild(childId, {
            status: 'ongoing',
            parentType: FR.PARENT_TYPE.SOCIAL
        });
        var out = [];
        var seen = {};
        for (var i = 0; i < edges.length; i++) {
            var id = edges[i].parentId;
            if (!seen[id]) {
                seen[id] = true;
                out.push(id);
            }
        }
        return out;
    }

    function getAllParentIds(childId) {
        if (!_hasId(childId)) return [];
        var edges = getEdgesForChild(childId, { status: 'ongoing' });
        var out = [];
        var seen = {};
        for (var i = 0; i < edges.length; i++) {
            var id = edges[i].parentId;
            if (!seen[id]) {
                seen[id] = true;
                out.push(id);
            }
        }
        return out;
    }

    // =========================================================================
    // 4. CHILD LOOKUPS
    // =========================================================================

    function getChildren(parentId, options) {
        if (!_hasId(parentId)) return [];
        options = options || {};
        var status = options.includeEnded === true ? null : 'ongoing';
        return getEdgesForParent(parentId, {
            status: status,
            parentType: options.parentType,
            parentRole: options.parentRole
        });
    }

    function getChildIds(parentId) {
        if (!_hasId(parentId)) return [];
        var edges = getEdgesForParent(parentId, { status: 'ongoing' });
        var out = [];
        var seen = {};
        for (var i = 0; i < edges.length; i++) {
            var id = edges[i].childId;
            if (!seen[id]) {
                seen[id] = true;
                out.push(id);
            }
        }
        return out;
    }

    function getBiologicalChildIds(parentId) {
        if (!_hasId(parentId)) return [];
        var edges = getEdgesForParent(parentId, {
            status: 'ongoing',
            parentType: FR.PARENT_TYPE.BIOLOGICAL
        });
        var out = [];
        var seen = {};
        for (var i = 0; i < edges.length; i++) {
            var id = edges[i].childId;
            if (!seen[id]) {
                seen[id] = true;
                out.push(id);
            }
        }
        return out;
    }

    function getLegalChildIds(parentId) {
        if (!_hasId(parentId)) return [];
        var edges = getEdgesForParent(parentId, {
            status: 'ongoing',
            parentType: FR.PARENT_TYPE.LEGAL
        });
        var out = [];
        var seen = {};
        for (var i = 0; i < edges.length; i++) {
            var id = edges[i].childId;
            if (!seen[id]) {
                seen[id] = true;
                out.push(id);
            }
        }
        return out;
    }

    // =========================================================================
    // 5. SIBLING FACTS AND CLASSIFICATION
    // =========================================================================

    function getSiblingFacts(childId) {
        return {
            biologicalParents: getBiologicalParentIds(childId),
            legalParents: getLegalParentIds(childId),
            socialParents: getSocialParentIds(childId)
        };
    }

    function getSiblings(childId) {
        if (!_hasId(childId)) return [];

        var childFacts = getSiblingFacts(childId);
        var allParents = []
            .concat(childFacts.biologicalParents)
            .concat(childFacts.legalParents)
            .concat(childFacts.socialParents);

        if (allParents.length === 0) return [];

        var candidateIds = new Set();
        for (var i = 0; i < allParents.length; i++) {
            var candidateChildren = getChildIds(allParents[i]);
            for (var j = 0; j < candidateChildren.length; j++) {
                if (candidateChildren[j] !== childId) {
                    candidateIds.add(candidateChildren[j]);
                }
            }
        }

        var result = [];
        candidateIds.forEach(function (sibId) {
            var sibFacts = getSiblingFacts(sibId);
            var classification = FR.deriveSiblingship(childFacts, sibFacts);
            if (!classification) return;
            result.push({
                siblingId: sibId,
                primaryType: classification.primaryType,
                sharedBiologicalParents: classification.sharedBiologicalParents,
                sharedLegalParents: classification.sharedLegalParents,
                sharedSocialParents: classification.sharedSocialParents
            });
        });
        return result;
    }

    // =========================================================================
    // 6. GRANDPARENTS / GRANDCHILDREN
    // =========================================================================

    function getGrandparentIds(childId, generation) {
        if (!_hasId(childId)) return [];
        generation = (generation === undefined || generation === null) ? 1 : generation;
        if (generation < 1) return [];

        var current = getBiologicalParentIds(childId);
        for (var g = 0; g < generation; g++) {
            var next = [];
            var seen = {};
            for (var i = 0; i < current.length; i++) {
                var grandparents = getBiologicalParentIds(current[i]);
                for (var j = 0; j < grandparents.length; j++) {
                    var pid = grandparents[j];
                    if (!seen[pid]) {
                        seen[pid] = true;
                        next.push(pid);
                    }
                }
            }
            current = next;
            if (current.length === 0) break;
        }
        return current;
    }

    function getGrandchildIds(parentId, generation) {
        if (!_hasId(parentId)) return [];
        generation = (generation === undefined || generation === null) ? 1 : generation;
        if (generation < 1) return [];

        var current = getBiologicalChildIds(parentId);
        for (var g = 0; g < generation; g++) {
            var next = [];
            var seen = {};
            for (var i = 0; i < current.length; i++) {
                var grandchildren = getBiologicalChildIds(current[i]);
                for (var j = 0; j < grandchildren.length; j++) {
                    var cid = grandchildren[j];
                    if (!seen[cid]) {
                        seen[cid] = true;
                        next.push(cid);
                    }
                }
            }
            current = next;
            if (current.length === 0) break;
        }
        return current;
    }

    // =========================================================================
    // 7. PROVIDER FOR FAMILY RULES
    // =========================================================================

    function getAncestorProvider() {
        return function provider(characterId) {
            if (!_hasId(characterId)) return null;
            var parents = getBiologicalParentIds(characterId);
            return { id: characterId, parents: parents };
        };
    }

    // =========================================================================
    // 8. KINSHIP
    // =========================================================================

    function classifyKinship(aId, bId) {
        if (!_hasId(aId) || !_hasId(bId)) return null;
        var provider = getAncestorProvider();
        return FR.classifyKinship(aId, bId, provider);
    }

    function isBloodRelated(aId, bId) {
        if (!_hasId(aId) || !_hasId(bId)) return false;
        var provider = getAncestorProvider();
        return FR.isBloodRelated(aId, bId, provider);
    }

    /**
     * Numeric kinship closeness between two characters.
     *
     * Returns:
     *   0   self
     *   1   parent / child
     *   2   sibling / grandparent / grandchild
     *   3   aunt/uncle / niece/nephew
     *   4   first cousin
     *   5+  more distant cousins
     *   99  unrelated
     *   null for missing ids
     */
    function getKinshipCloseness(aId, bId) {
        if (!_hasId(aId) || !_hasId(bId)) return null;
        var k = classifyKinship(aId, bId);
        if (!k) return null;

        switch (k.type) {
            case FR.KINSHIP.SELF: return 0;
            case FR.KINSHIP.PARENT: return 1;
            case FR.KINSHIP.CHILD: return 1;
            case FR.KINSHIP.SIBLING: return 2;
            case FR.KINSHIP.GRANDPARENT: return 2;
            case FR.KINSHIP.GRANDCHILD: return 2;
            case FR.KINSHIP.GREAT_GRANDPARENT: return 2;
            case FR.KINSHIP.GREAT_GRANDCHILD: return 2;
            case FR.KINSHIP.AUNT_UNCLE: return 3;
            case FR.KINSHIP.NIECE_NEPHEW: return 3;
            case FR.KINSHIP.COUSIN:
                if (typeof k.degree === 'number') {
                    return Math.max(4, k.degree + 3);
                }
                return 4;
            default: return 99;
        }
    }

    // =========================================================================
    // 9. KINSHIP WRAPPERS
    // =========================================================================

    /**
     * Returns the ids of every first cousin of the given character.
     * First cousin: shared grandparent, distance 2 each.
     */
    function getFirstCousinIds(characterId) {
        if (!_hasId(characterId)) return [];
        var out = [];
        var candidates = _allCharacterIds();
        for (var i = 0; i < candidates.length; i++) {
            var cid = candidates[i];
            if (cid === characterId) continue;
            var k = classifyKinship(characterId, cid);
            if (!k) continue;
            if (k.type !== FR.KINSHIP.COUSIN) continue;
            if (k.degree === 1 && k.removed === 0) out.push(cid);
        }
        return out;
    }

    /**
     * Returns the ids of every cousin of the given character, with
     * their classification.
     *
     * Each entry: { cousinId, degree, removed }
     */
    function getCousins(characterId) {
        if (!_hasId(characterId)) return [];
        var out = [];
        var candidates = _allCharacterIds();
        for (var i = 0; i < candidates.length; i++) {
            var cid = candidates[i];
            if (cid === characterId) continue;
            var k = classifyKinship(characterId, cid);
            if (!k || k.type !== FR.KINSHIP.COUSIN) continue;
            out.push({
                cousinId: cid,
                degree: typeof k.degree === 'number' ? k.degree : null,
                removed: typeof k.removed === 'number' ? k.removed : null
            });
        }
        return out;
    }

    /**
     * Returns the ids of every aunt or uncle of the given character.
     */
    function getAuntAndUncleIds(characterId) {
        if (!_hasId(characterId)) return [];
        var out = [];
        var candidates = _allCharacterIds();
        for (var i = 0; i < candidates.length; i++) {
            var cid = candidates[i];
            if (cid === characterId) continue;
            var k = classifyKinship(characterId, cid);
            if (!k) continue;
            if (k.type !== FR.KINSHIP.AUNT_UNCLE) continue;
            out.push(cid);
        }
        return out;
    }

    /**
     * Returns the ids of every niece or nephew of the given character.
     */
    function getNieceAndNephewIds(characterId) {
        if (!_hasId(characterId)) return [];
        var out = [];
        var candidates = _allCharacterIds();
        for (var i = 0; i < candidates.length; i++) {
            var cid = candidates[i];
            if (cid === characterId) continue;
            var k = classifyKinship(characterId, cid);
            if (!k) continue;
            if (k.type !== FR.KINSHIP.NIECE_NEPHEW) continue;
            out.push(cid);
        }
        return out;
    }

    /**
     * Returns the ids of every biological grandparent of a generation.
     * Generation 1 = grandparents, 2 = great-grandparents.
     * Alias of getGrandparentIds for readability.
     */
    function getGrandparents(characterId, generation) {
        return getGrandparentIds(characterId, generation);
    }

    /**
     * Returns the ids of every biological grandchild of a generation.
     * Alias of getGrandchildIds for readability.
     */
    function getGrandchildren(parentId, generation) {
        return getGrandchildIds(parentId, generation);
    }

    /**
     * Predicates. All take two character ids.
     */
    function isFirstCousin(aId, bId) {
        if (!_hasId(aId) || !_hasId(bId)) return false;
        var k = classifyKinship(aId, bId);
        if (!k || k.type !== FR.KINSHIP.COUSIN) return false;
        return k.degree === 1 && k.removed === 0;
    }

    function isAuntOrUncle(aId, bId) {
        if (!_hasId(aId) || !_hasId(bId)) return false;
        var k = classifyKinship(aId, bId);
        return k && k.type === FR.KINSHIP.AUNT_UNCLE;
    }

    function isNieceOrNephew(aId, bId) {
        if (!_hasId(aId) || !_hasId(bId)) return false;
        var k = classifyKinship(aId, bId);
        return k && k.type === FR.KINSHIP.NIECE_NEPHEW;
    }

    function isGrandparent(aId, bId) {
        if (!_hasId(aId) || !_hasId(bId)) return false;
        var k = classifyKinship(aId, bId);
        return k && (k.type === FR.KINSHIP.GRANDPARENT
                  || k.type === FR.KINSHIP.GREAT_GRANDPARENT);
    }

    function isGrandchild(aId, bId) {
        if (!_hasId(aId) || !_hasId(bId)) return false;
        var k = classifyKinship(aId, bId);
        return k && (k.type === FR.KINSHIP.GRANDCHILD
                  || k.type === FR.KINSHIP.GREAT_GRANDCHILD);
    }

    // =========================================================================
    // 10. ORPHAN / ANY PARENT
    // =========================================================================

    function isOrphan(childId, isLiving) {
        if (!_hasId(childId)) return null;
        if (typeof isLiving !== 'function') {
            isLiving = function () { return true; };
        }
        var livingBio = getBiologicalParentIds(childId).filter(isLiving);
        var livingLegal = getLegalParentIds(childId).filter(isLiving);
        var result = FR.isOrphan({
            livingBiologicalParents: livingBio,
            livingLegalParents: livingLegal
        });
        return result.valid ? result.value : null;
    }

    function hasAnyParent(childId) {
        if (!_hasId(childId)) return null;
        var result = FR.hasAnyParent({
            biologicalParents: getBiologicalParentIds(childId),
            legalParents: getLegalParentIds(childId),
            socialParents: getSocialParentIds(childId)
        });
        return result.valid ? result.value : null;
    }


    // Historical family reads use inclusive end years, matching the rest of
    // the relationship model. Undated legacy edges remain visible because
    // their effective interval cannot safely be reconstructed.
    function _validSnapshotYear(year) {
        return typeof year === 'number' && isFinite(year) && Math.floor(year) === year;
    }

    function _edgeAtYear(edge, year) {
        if (!edge || !_validSnapshotYear(year)) return null;
        if (typeof edge.startYear === 'number' && edge.startYear > year) return null;
        if (typeof edge.endYear === 'number' && edge.endYear < year) return null;
        var copy = Object.assign({}, edge);
        copy.snapshotYear = year;
        copy.status = 'ongoing';
        copy.isActive = true;
        if (typeof copy.endYear === 'number' && copy.endYear > year) copy.endYear = null;
        return copy;
    }

    function _edgesAtYear(ids, year) {
        if (!_validSnapshotYear(year)) return [];
        var out = [];
        for (var i = 0; i < ids.length; i++) {
            var edge = _edgeAtYear(_readEdge(ids[i]), year);
            if (edge) out.push(edge);
        }
        return out;
    }

    function getEdgesForParentAtYear(parentId, year, options) {
        if (!_hasId(parentId) || !_validSnapshotYear(year)) return [];
        options = options || {};
        var edges = _edgesAtYear(FS.idsForParent(parentId), year);
        return edges.filter(function (edge) {
            return (!options.parentType || edge.parentType === options.parentType)
                && (!options.parentRole || edge.parentRole === options.parentRole);
        });
    }

    function getEdgesForChildAtYear(childId, year, options) {
        if (!_hasId(childId) || !_validSnapshotYear(year)) return [];
        options = options || {};
        var edges = _edgesAtYear(FS.idsForChild(childId), year);
        return edges.filter(function (edge) {
            return (!options.parentType || edge.parentType === options.parentType)
                && (!options.parentRole || edge.parentRole === options.parentRole);
        });
    }

    function getParentsAtYear(childId, year, options) {
        return getEdgesForChildAtYear(childId, year, options);
    }

    function getChildrenAtYear(parentId, year, options) {
        return getEdgesForParentAtYear(parentId, year, options);
    }

    function _uniqueIds(edges, field) {
        var out = [], seen = {};
        for (var i = 0; i < edges.length; i++) {
            var id = edges[i] && edges[i][field];
            if (_hasId(id) && !seen[id]) { seen[id] = true; out.push(id); }
        }
        return out;
    }

    function getParentIdsAtYear(childId, year, parentType) {
        return _uniqueIds(getEdgesForChildAtYear(childId, year,
            parentType ? { parentType: parentType } : {}), 'parentId');
    }

    function getBiologicalParentIdsAtYear(childId, year) {
        return getParentIdsAtYear(childId, year, FR.PARENT_TYPE.BIOLOGICAL);
    }

    function getLegalParentIdsAtYear(childId, year) {
        return getParentIdsAtYear(childId, year, FR.PARENT_TYPE.LEGAL);
    }

    function getSocialParentIdsAtYear(childId, year) {
        return getParentIdsAtYear(childId, year, FR.PARENT_TYPE.SOCIAL);
    }

    function getAllParentIdsAtYear(childId, year) {
        return getParentIdsAtYear(childId, year, null);
    }

    function getChildIdsAtYear(parentId, year, parentType) {
        return _uniqueIds(getEdgesForParentAtYear(parentId, year,
            parentType ? { parentType: parentType } : {}), 'childId');
    }

    function getBiologicalChildIdsAtYear(parentId, year) {
        return getChildIdsAtYear(parentId, year, FR.PARENT_TYPE.BIOLOGICAL);
    }

    function getLegalChildIdsAtYear(parentId, year) {
        return getChildIdsAtYear(parentId, year, FR.PARENT_TYPE.LEGAL);
    }

    function getSiblingFactsAtYear(childId, year) {
        return {
            biologicalParents: getBiologicalParentIdsAtYear(childId, year),
            legalParents: getLegalParentIdsAtYear(childId, year),
            socialParents: getSocialParentIdsAtYear(childId, year)
        };
    }

    function getSiblingsAtYear(childId, year) {
        if (!_hasId(childId) || !_validSnapshotYear(year)) return [];
        var facts = getSiblingFactsAtYear(childId, year);
        var parentIds = facts.biologicalParents.concat(facts.legalParents, facts.socialParents);
        var candidates = {};
        for (var i = 0; i < parentIds.length; i++) {
            getChildIdsAtYear(parentIds[i], year).forEach(function (id) {
                if (id !== childId) candidates[id] = true;
            });
        }
        var out = [];
        Object.keys(candidates).forEach(function (siblingId) {
            var classification = FR.deriveSiblingship(facts, getSiblingFactsAtYear(siblingId, year));
            if (!classification) return;
            out.push({
                siblingId: siblingId,
                primaryType: classification.primaryType,
                sharedBiologicalParents: classification.sharedBiologicalParents,
                sharedLegalParents: classification.sharedLegalParents,
                sharedSocialParents: classification.sharedSocialParents
            });
        });
        return out;
    }

    function getGrandparentIdsAtYear(childId, year, generation) {
        if (!_hasId(childId) || !_validSnapshotYear(year)) return [];
        generation = generation === undefined || generation === null ? 1 : generation;
        if (generation < 1 || Math.floor(generation) !== generation) return [];
        var current = getBiologicalParentIdsAtYear(childId, year);
        for (var g = 0; g < generation; g++) {
            var next = [], seen = {};
            current.forEach(function (id) {
                getBiologicalParentIdsAtYear(id, year).forEach(function (parentId) {
                    if (!seen[parentId]) { seen[parentId] = true; next.push(parentId); }
                });
            });
            current = next;
            if (!current.length) break;
        }
        return current;
    }

    function getGrandchildIdsAtYear(parentId, year, generation) {
        if (!_hasId(parentId) || !_validSnapshotYear(year)) return [];
        generation = generation === undefined || generation === null ? 1 : generation;
        if (generation < 1 || Math.floor(generation) !== generation) return [];
        var current = getBiologicalChildIdsAtYear(parentId, year);
        for (var g = 0; g < generation; g++) {
            var next = [], seen = {};
            current.forEach(function (id) {
                getBiologicalChildIdsAtYear(id, year).forEach(function (childId) {
                    if (!seen[childId]) { seen[childId] = true; next.push(childId); }
                });
            });
            current = next;
            if (!current.length) break;
        }
        return current;
    }

    function getAncestorProviderAtYear(year) {
        if (!_validSnapshotYear(year)) return function () { return null; };
        return function (characterId) {
            if (!_hasId(characterId)) return null;
            return { id: characterId, parents: getBiologicalParentIdsAtYear(characterId, year) };
        };
    }

    function classifyKinshipAtYear(aId, bId, year) {
        if (!_hasId(aId) || !_hasId(bId) || !_validSnapshotYear(year)) return null;
        return FR.classifyKinship(aId, bId, getAncestorProviderAtYear(year));
    }

    function getCousinsAtYear(characterId, year) {
        if (!_hasId(characterId) || !_validSnapshotYear(year)) return [];
        var out = [];
        _allCharacterIds().forEach(function (candidateId) {
            if (candidateId === characterId) return;
            var kinship = classifyKinshipAtYear(characterId, candidateId, year);
            if (kinship && kinship.type === FR.KINSHIP.COUSIN) {
                out.push({ cousinId: candidateId, degree: kinship.degree, removed: kinship.removed });
            }
        });
        return out;
    }

    function getAuntAndUncleIdsAtYear(characterId, year) {
        if (!_hasId(characterId) || !_validSnapshotYear(year)) return [];
        var out = [];
        _allCharacterIds().forEach(function (candidateId) {
            if (candidateId === characterId) return;
            var kinship = classifyKinshipAtYear(characterId, candidateId, year);
            if (kinship && kinship.type === FR.KINSHIP.AUNT_UNCLE) out.push(candidateId);
        });
        return out;
    }

    function getNieceAndNephewIdsAtYear(characterId, year) {
        if (!_hasId(characterId) || !_validSnapshotYear(year)) return [];
        var out = [];
        _allCharacterIds().forEach(function (candidateId) {
            if (candidateId === characterId) return;
            var kinship = classifyKinshipAtYear(characterId, candidateId, year);
            if (kinship && kinship.type === FR.KINSHIP.NIECE_NEPHEW) out.push(candidateId);
        });
        return out;
    }


    function isOrphanAtYear(childId, year, isLiving) {
        if (!_hasId(childId) || !_validSnapshotYear(year)) return null;
        if (typeof isLiving !== 'function') isLiving = function () { return true; };
        var livingBio = getBiologicalParentIdsAtYear(childId, year).filter(isLiving);
        var livingLegal = getLegalParentIdsAtYear(childId, year).filter(isLiving);
        var result = FR.isOrphan({
            livingBiologicalParents: livingBio,
            livingLegalParents: livingLegal
        });
        return result.valid ? result.value : null;
    }

    // =========================================================================
    // 11. EXPORTS
    // =========================================================================

    window.FamilyQueries = {
        // Edge projection
        getEdge: getEdge,
        getEdgesForParent: getEdgesForParent,
        getEdgesForChild: getEdgesForChild,

        // Explicit-year historical family projections
        getEdgesForParentAtYear: getEdgesForParentAtYear,
        getEdgesForChildAtYear: getEdgesForChildAtYear,
        getParentsAtYear: getParentsAtYear,
        getChildrenAtYear: getChildrenAtYear,
        getParentIdsAtYear: getParentIdsAtYear,
        getBiologicalParentIdsAtYear: getBiologicalParentIdsAtYear,
        getLegalParentIdsAtYear: getLegalParentIdsAtYear,
        getSocialParentIdsAtYear: getSocialParentIdsAtYear,
        getAllParentIdsAtYear: getAllParentIdsAtYear,
        getChildIdsAtYear: getChildIdsAtYear,
        getBiologicalChildIdsAtYear: getBiologicalChildIdsAtYear,
        getLegalChildIdsAtYear: getLegalChildIdsAtYear,
        getSiblingFactsAtYear: getSiblingFactsAtYear,
        getSiblingsAtYear: getSiblingsAtYear,
        getGrandparentIdsAtYear: getGrandparentIdsAtYear,
        getGrandchildIdsAtYear: getGrandchildIdsAtYear,
        getAncestorProviderAtYear: getAncestorProviderAtYear,
        classifyKinshipAtYear: classifyKinshipAtYear,
        getCousinsAtYear: getCousinsAtYear,
        getAuntAndUncleIdsAtYear: getAuntAndUncleIdsAtYear,
        getNieceAndNephewIdsAtYear: getNieceAndNephewIdsAtYear,

        // Parents
        getParents: getParents,
        getParentsByRole: getParentsByRole,
        getBiologicalParentIds: getBiologicalParentIds,
        getLegalParentIds: getLegalParentIds,
        getSocialParentIds: getSocialParentIds,
        getAllParentIds: getAllParentIds,

        // Children
        getChildren: getChildren,
        getChildIds: getChildIds,
        getBiologicalChildIds: getBiologicalChildIds,
        getLegalChildIds: getLegalChildIds,

        // Siblings
        getSiblingFacts: getSiblingFacts,
        getSiblings: getSiblings,

        // Grandparents / grandchildren
        getGrandparentIds: getGrandparentIds,
        getGrandchildIds: getGrandchildIds,
        getGrandparents: getGrandparents,
        getGrandchildren: getGrandchildren,

        // Provider
        getAncestorProvider: getAncestorProvider,

        // Kinship
        classifyKinship: classifyKinship,
        isBloodRelated: isBloodRelated,
        getKinshipCloseness: getKinshipCloseness,

        // Kinship wrappers
        getFirstCousinIds: getFirstCousinIds,
        getCousins: getCousins,
        getAuntAndUncleIds: getAuntAndUncleIds,
        getNieceAndNephewIds: getNieceAndNephewIds,

        // Predicates
        isFirstCousin: isFirstCousin,
        isAuntOrUncle: isAuntOrUncle,
        isNieceOrNephew: isNieceOrNephew,
        isGrandparent: isGrandparent,
        isGrandchild: isGrandchild,

        // Orphan
        isOrphan: isOrphan,
        isOrphanAtYear: isOrphanAtYear,
        hasAnyParent: hasAnyParent
    };

    if (typeof module !== 'undefined' && module.exports) {
        module.exports = window.FamilyQueries;
    }
})();
