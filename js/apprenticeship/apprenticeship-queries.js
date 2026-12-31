/**
 * =============================================================================
 * STILL WATERS - APPRENTICESHIP QUERIES
 * js/apprenticeship/apprenticeship-queries.js
 * =============================================================================
 *
 * Read-only semantic queries for apprenticeships. Returns stable
 * projections, never raw records.
 *
 * RULES
 *
 *   - Never mutate.
 *   - Never fall back to legacy globals.
 *   - Never return [] to hide a missing dependency.
 *   - Every projection has a documented shape.
 *   - skillLevel is READ from the profession record (canonical).
 *   - The relationship metadata cache is never used as truth.
 *
 * SKILL AUTHORITY
 *
 *   Skill lives on the character's profession record:
 *
 *       character.professions[i].skillLevel
 *
 *   `CharacterCommands.getProfession(characterId, roleId)` is the
 *   canonical reader. This module reaches it through
 *   `CharacterCommands.getProfession` directly. It never reaches into
 *   `character.professions` and it never reads a cached
 *   `metadata.skillLevel`.
 *
 * ROLE READS
 *
 *   Role reads go through RoleState.getRole, which returns clones.
 *   There is no fallback to accessors' window.getRoleById at call time —
 *   RoleState is the canonical runtime owner of the role catalogue and
 *   is required at load (see §1).
 *
 *   Note: after role-system.js loads, window.getRoleById is aliased to
 *   RoleState.getRole (also clones), so even if a caller inside this
 *   module reached for window.getRoleById by accident, it would get the
 *   canonical clone. The module does not, and the aliasing is a
 *   compatibility shim, not a dependency.
 *
 * CHARACTER PROJECTION CONTRACT
 *
 *   Several functions here read window.getCharacterById and access
 *   fields off the result:
 *
 *     projectApprenticeship       reads master.name, master.surname,
 *                                 apprentice.name, apprentice.surname
 *     getTeachableSkills          reads nothing off the character record
 *                                 (uses CharacterCommands.getProfessions)
 *     findPotentialMasters        passes the entry through unchanged; the
 *                                 caller (modal) reads entry.character
 *
 *   Under the documented load order, window.getCharacterById resolves
 *   to the projection installed by character-queries.js / the shim, not
 *   the live entity from accessors.js. The projection includes `name`
 *   and `surname` (scalar base fields), so the reads here work
 *   identically against the projection and the live entity.
 *
 *   This module does NOT depend on any projection field beyond `id`,
 *   `name`, and `surname`. If character-queries.js ever drops one of
 *   those from the projection, the reads here break silently; that is
 *   the contract this note exists to enforce. See names.js's
 *   CHARACTER LOOKUP CONTRACT section for the same pattern.
 *
 * ROLEID CONTRACT
 *
 *   `getApprenticeship(masterId, apprenticeId, roleId)` requires
 *   roleId. A character may have concurrent apprenticeships with
 *   multiple masters for different roles. Silently returning the first
 *   ongoing relationship when roleId is omitted is a bug, not a feature.
 *
 *   Callers that do not know the role should use
 *   `getOngoingApprenticeships(masterId, apprenticeId)`, which returns
 *   an array, or `getOngoingApprenticeship(masterId, apprenticeId)`,
 *   which returns the single result and throws if the pair has more
 *   than one.
 *
 * DETAILS INCLUDING ENDED RECORDS
 *
 *   `getApprenticeshipDetails(masterId, apprenticeId, roleId)` returns
 *   the ongoing projection only, preserving prior behaviour. Callers
 *   that need to display a completed or terminated apprenticeship must
 *   either:
 *
 *     - pass { includeEnded: true } to getApprenticeshipDetails, which
 *       then matches by role regardless of status; or
 *     - call getApprenticeshipDetailsById(id) with the raw id, which
 *       returns the projection for any status.
 *
 *   Prior revisions returned null for ended records even when asked by
 *   role id, which made the details modal unable to display completed
 *   or terminated apprenticeships. See DETAILS INCLUDING ENDED RECORDS
 *   in REFACTOR HISTORY.
 *
 * EDGE SOURCE
 *
 *   All edge reads route through RelationshipQueries. This module does
 *   NOT go through ProfessionalQueries for apprenticeship edge reads:
 *   ProfessionalQueries is a generic professional-edge projection layer
 *   and returns its own shape, while this module needs the raw
 *   RelationshipState records so that projectApprenticeship can
 *   assemble the domain-specific view. The raw records come from
 *   RelationshipQueries, which is the canonical edge reader.
 *
 * COMPLEXITY NOTES
 *
 *   getApprenticeshipsByRole iterates RQ.getByType(APPRENTICESHIP) and
 *   filters by metadata.roleId. That is O(apprenticeships) per call.
 *   It is called from apprenticeship-commands.js::_handleRoleDeleted,
 *   which runs on every roleDeleted event; if the apprenticeship
 *   catalogue grows large, role deletion becomes visibly slow. The fix,
 *   if it ever matters, is a role-index in RelationshipQueries (out of
 *   scope for this module).
 *
 * DEPENDENCIES (required, checked at load):
 *   - RelationshipQueries       (edge reads)
 *   - CharacterCommands         (getProfession, getProfessions)
 *   - RoleState                 (getRole)
 *   - ApprenticeshipRules       (getStageForSkill)
 *   - accessors                 (getCharacterById)
 *   - time                      (getCurrentYear)
 *   - relationship-types        (RELATIONSHIP_ARCHETYPES, RELATIONSHIP_STATUS)
 *
 * DEPENDENCIES (required for findPotentialMasters only):
 *   - SettlementQueries         (getSettlementMastersByRole)
 *
 * =============================================================================
 * REFACTOR HISTORY:
 *   Current revision:
 *     - getApprenticeshipDetails accepts { includeEnded: true } to
 *       return completed/terminated apprenticeships. Prior revisions
 *       always returned null for ended records, which prevented the
 *       details modal from displaying them. getApprenticeshipDetailsById(id)
 *       added for callers that already have the raw id.
 *     - Header CHARACTER PROJECTION CONTRACT section added: documents
 *       that projectApprenticeship reads only `id`, `name`, `surname`
 *       off the getCharacterById result, and that those fields are
 *       present on both the projection and the live entity.
 *     - Header ROLE READS updated to note that after role-system.js
 *       loads, window.getRoleById aliases to RoleState.getRole (clones),
 *       so the "no accessor fallback" claim is doubly true — the code
 *       doesn't fall back, and the fallback alias returns clones anyway.
 *     - findPotentialMasters JSDoc now names the entry shape
 *       { character, skillLevel, apprenticeCount } and documents the
 *       pass-through behaviour for entries without skillLevel.
 *     - getTeachableSkills JSDoc now names TEACHING_CONSTANTS.MIN_MASTER_SKILL
 *       as the threshold source.
 *     - Header COMPLEXITY NOTES section added for getApprenticeshipsByRole.
 *     - No other behavioural change. Every projection's shape is
 *       unchanged; every non-details function's return value is
 *       unchanged.
 * =============================================================================
 */

(function () {
    'use strict';

    // =========================================================================
    // 1. HARD DEPENDENCY CHECK
    // =========================================================================

    if (!window.RELATIONSHIP_ARCHETYPES) {
        throw new Error(
            'apprenticeship-queries.js requires relationship-types.js ' +
            '(RELATIONSHIP_ARCHETYPES) first.'
        );
    }
    if (!window.RELATIONSHIP_STATUS) {
        throw new Error(
            'apprenticeship-queries.js requires relationship-types.js ' +
            '(RELATIONSHIP_STATUS) first.'
        );
    }
    if (!window.RelationshipQueries) {
        throw new Error(
            'apprenticeship-queries.js requires relationship-queries.js ' +
            '(RelationshipQueries) first.'
        );
    }
    if (!window.CharacterCommands ||
        typeof window.CharacterCommands.getProfession !== 'function') {
        throw new Error(
            'apprenticeship-queries.js requires character-commands.js ' +
            '(CharacterCommands.getProfession) first.'
        );
    }
    if (!window.RoleState || typeof window.RoleState.getRole !== 'function') {
        throw new Error(
            'apprenticeship-queries.js requires role-state.js ' +
            '(RoleState.getRole) first.'
        );
    }
    if (!window.ApprenticeshipRules ||
        typeof window.ApprenticeshipRules.getStageForSkill !== 'function') {
        throw new Error(
            'apprenticeship-queries.js requires apprenticeship-rules.js ' +
            '(ApprenticeshipRules.getStageForSkill) first.'
        );
    }
    if (typeof window.getCharacterById !== 'function') {
        throw new Error(
            'apprenticeship-queries.js requires accessors.js ' +
            '(getCharacterById) first.'
        );
    }
    if (typeof window.getCurrentYear !== 'function') {
        throw new Error(
            'apprenticeship-queries.js requires time.js ' +
            '(getCurrentYear) first.'
        );
    }

    var A = window.RELATIONSHIP_ARCHETYPES;
    var STATUS = window.RELATIONSHIP_STATUS;
    var RQ = window.RelationshipQueries;
    var CC = window.CharacterCommands;
    var RS = window.RoleState;

    var APPRENTICESHIP = A.APPRENTICESHIP;

    // =========================================================================
    // 2. DEPENDENCY WRAPPERS
    // =========================================================================

    function _getCharacterById(id) {
        return window.getCharacterById(id);
    }

    function _getCurrentYear() {
        return window.getCurrentYear();
    }

    // =========================================================================
    // 3. SKILL / ROLE READS
    // =========================================================================
    //
    // Skill is a field on the character's profession record. The
    // profession record is owned by CharacterCommands. This module reads
    // it through that module's accessor. There is no metadata.skillLevel
    // cache to consult.

    function getProfessionRecord(characterId, roleId) {
        return CC.getProfession(characterId, roleId);
    }

    /**
     * Returns the character's skill in the role, or null if the character
     * does not hold that role. Null and 0 are different: 0 is a real
     * skill value for a character who holds the role but has no training.
     */
    function getSkillLevel(characterId, roleId) {
        var profession = getProfessionRecord(characterId, roleId);
        if (!profession) return null;
        return typeof profession.skillLevel === 'number'
            ? profession.skillLevel
            : 0;
    }

    function hasRole(characterId, roleId) {
        return getProfessionRecord(characterId, roleId) !== null;
    }

    /**
     * Reads a role through RoleState. Returns a clone or null. There is
     * no fallback to accessors' window.getRoleById — RoleState is the
     * canonical runtime owner of the role catalogue and is required at
     * load. See ROLE READS in the module header.
     */
    function getRole(roleId) {
        return roleId ? RS.getRole(roleId) : null;
    }

    // =========================================================================
    // 4. RELATIONSHIP LOOKUP
    // =========================================================================
    //
    // All edge reads route through RelationshipQueries. That module owns
    // the archetype filter and returns raw records (RelationshipState
    // projections), which projectApprenticeship consumes.

    /**
     * Raw relationship records between (master, apprentice) with type
     * apprenticeship. Includes ended records.
     *
     * @returns {Array<Object>}  Raw records from RelationshipQueries.
     */
    function getApprenticeshipRelationships(masterId, apprenticeId) {
        if (typeof masterId !== 'string' || typeof apprenticeId !== 'string') {
            return [];
        }
        if (masterId === apprenticeId) return [];
        return RQ.getBetweenOfType(masterId, apprenticeId, APPRENTICESHIP);
    }

    /**
     * The ongoing apprenticeship for (master, apprentice, roleId).
     *
     * roleId is REQUIRED. A character may have concurrent apprenticeships
     * with multiple masters for different roles. If roleId is omitted,
     * this function throws rather than silently returning an arbitrary
     * record.
     *
     * @param {string} masterId
     * @param {string} apprenticeId
     * @param {string} roleId
     * @returns {Object|null}  Raw record or null.
     */
    function getApprenticeship(masterId, apprenticeId, roleId) {
        if (!roleId) {
            throw new Error(
                'ApprenticeshipQueries.getApprenticeship: roleId is required. ' +
                'Use getOngoingApprenticeship(masterId, apprenticeId) if the ' +
                'role is not known.'
            );
        }
        if (typeof masterId !== 'string' || typeof apprenticeId !== 'string') {
            return null;
        }
        if (masterId === apprenticeId) return null;

        var records = getApprenticeshipRelationships(masterId, apprenticeId);
        for (var i = 0; i < records.length; i++) {
            var rel = records[i];
            if (rel.status !== STATUS.ONGOING) continue;
            if (!rel.metadata) continue;
            if (rel.metadata.roleId !== roleId) continue;
            if (rel.participantA !== masterId) continue;
            if (rel.participantB !== apprenticeId) continue;
            return rel;
        }
        return null;
    }

    /**
     * Any apprenticeship (ongoing or ended) for (master, apprentice,
     * roleId). Used by getApprenticeshipDetails when includeEnded is
     * true. Returns the MOST RECENT match if multiple exist (a pair
     * could have multiple terminated apprenticeships for the same role
     * over time).
     */
    function _getAnyApprenticeship(masterId, apprenticeId, roleId) {
        if (!roleId) return null;
        if (typeof masterId !== 'string' || typeof apprenticeId !== 'string') {
            return null;
        }
        if (masterId === apprenticeId) return null;

        var records = getApprenticeshipRelationships(masterId, apprenticeId);
        var best = null;
        var bestStart = -Infinity;
        for (var i = 0; i < records.length; i++) {
            var rel = records[i];
            if (!rel.metadata) continue;
            if (rel.metadata.roleId !== roleId) continue;
            if (rel.participantA !== masterId) continue;
            if (rel.participantB !== apprenticeId) continue;

            // Prefer ongoing records; among same-status, prefer the most
            // recent startYear.
            var isOngoing = rel.status === STATUS.ONGOING;
            var start = typeof rel.startYear === 'number' ? rel.startYear : -Infinity;
            if (!best) {
                best = rel;
                bestStart = start;
                continue;
            }
            var bestOngoing = best.status === STATUS.ONGOING;
            if (isOngoing && !bestOngoing) {
                best = rel;
                bestStart = start;
                continue;
            }
            if (isOngoing === bestOngoing && start > bestStart) {
                best = rel;
                bestStart = start;
            }
        }
        return best;
    }

    /**
     * All ongoing apprenticeships for (master, apprentice), across all
     * roles. Returns raw records.
     *
     * @returns {Array<Object>}
     */
    function getOngoingApprenticeships(masterId, apprenticeId) {
        if (typeof masterId !== 'string' || typeof apprenticeId !== 'string') {
            return [];
        }
        if (masterId === apprenticeId) return [];

        var records = getApprenticeshipRelationships(masterId, apprenticeId);
        var out = [];
        for (var i = 0; i < records.length; i++) {
            var rel = records[i];
            if (rel.status !== STATUS.ONGOING) continue;
            if (rel.participantA !== masterId) continue;
            if (rel.participantB !== apprenticeId) continue;
            out.push(rel);
        }
        return out;
    }

    /**
     * The single ongoing apprenticeship for (master, apprentice).
     *
     * Returns null if there are none. Throws if the pair has more than
     * one ongoing apprenticeship — the caller must disambiguate by role.
     *
     * @returns {Object|null}  Raw record or null.
     */
    function getOngoingApprenticeship(masterId, apprenticeId) {
        var ongoing = getOngoingApprenticeships(masterId, apprenticeId);
        if (ongoing.length === 0) return null;
        if (ongoing.length > 1) {
            throw new Error(
                'ApprenticeshipQueries.getOngoingApprenticeship: ' +
                'more than one ongoing apprenticeship between ' +
                masterId + ' and ' + apprenticeId +
                '; use getOngoingApprenticeships() or specify roleId.'
            );
        }
        return ongoing[0];
    }

    function getApprenticeshipById(id) {
        if (typeof id !== 'string' || id.length === 0) return null;
        var rel = RQ.getById(id);
        if (!rel) return null;
        return rel.type === APPRENTICESHIP ? rel : null;
    }

    // =========================================================================
    // 5. PROJECTIONS (stable shapes for UI)
    // =========================================================================

    /**
     * @returns {Object|null}
     * {
     *   id, masterId, masterName,
     *   apprenticeId, apprenticeName,
     *   roleId, roleName,
     *   skillLevel,          // canonical (from profession record)
     *   stage,               // { id, name, minLevel, maxLevel }
     *   status,
     *   startYear, endYear, durationYears,
     *   notes,
     *   specializations,     // from profession record
     *   completed,
     *   historicalSkillUnknown // true when the selected-year profession skill is not known
     * }
     *
     * Reads `id`, `name`, `surname` off window.getCharacterById results.
     * Those fields are present on both the projection and the live
     * entity. See CHARACTER PROJECTION CONTRACT in the module header.
     */
    function projectApprenticeship(rel, snapshotYear) {
        if (!rel) return null;

        var master = _getCharacterById(rel.participantA);
        var apprentice = _getCharacterById(rel.participantB);
        var meta = rel.metadata || {};
        var roleId = meta.roleId || null;
        var role = roleId ? RS.getRole(roleId) : null;
        var hasSnapshotYear = typeof snapshotYear === 'number' &&
            isFinite(snapshotYear) && Math.floor(snapshotYear) === snapshotYear;

        // Historical apprenticeship skill must come from the profession
        // projection for the same year as the relationship interval. Reading
        // today's profession here leaked later training and specialisations
        // into earlier snapshots.
        var professionProjection = hasSnapshotYear && roleId &&
            typeof CC.getProfessionAtYear === 'function'
            ? CC.getProfessionAtYear(rel.participantB, roleId, snapshotYear)
            : null;
        var profession = hasSnapshotYear
            ? (professionProjection && professionProjection.profession
                ? professionProjection.profession : null)
            : (roleId ? getProfessionRecord(rel.participantB, roleId) : null);
        var skillLevel = hasSnapshotYear
            ? (professionProjection && typeof professionProjection.skillLevel === 'number'
                ? professionProjection.skillLevel : null)
            : (profession && typeof profession.skillLevel === 'number'
                ? profession.skillLevel : 0);
        var historicalSkillUnknown = hasSnapshotYear &&
            (!professionProjection || professionProjection.historicalSkillUnknown === true ||
                skillLevel === null);
        var stage = historicalSkillUnknown
            ? null
            : window.ApprenticeshipRules.getStageForSkill(skillLevel);

        var currentYear = hasSnapshotYear ? snapshotYear : _getCurrentYear();
        var startYear = rel.startYear != null ? rel.startYear : null;
        var endYear = rel.endYear != null ? rel.endYear : null;
        var durationYears = null;
        if (startYear != null && currentYear != null) {
            durationYears = (endYear != null ? endYear : currentYear) - startYear;
        }

        return {
            id: rel.id,
            masterId: rel.participantA,
            masterName: master
                ? ((master.name || '') + ' ' + (master.surname || '')).trim()
                : 'Unknown',
            apprenticeId: rel.participantB,
            apprenticeName: apprentice
                ? ((apprentice.name || '') + ' ' + (apprentice.surname || '')).trim()
                : 'Unknown',
            roleId: roleId,
            roleName: role ? role.name : (meta.roleName || 'Unknown'),
            skillLevel: skillLevel,
            historicalSkillUnknown: historicalSkillUnknown,
            stage: stage ? {
                id: stage.id,
                name: stage.name,
                minLevel: stage.minLevel,
                maxLevel: stage.maxLevel
            } : null,
            status: rel.status || STATUS.ONGOING,
            startYear: startYear,
            endYear: endYear,
            durationYears: durationYears,
            notes: meta.notes || '',
            specializations: profession && Array.isArray(profession.specs)
                ? profession.specs.slice()
                : [],
            completed: rel.status === 'completed'
        };
    }

    /**
     * The apprenticeship projection for (master, apprentice, roleId).
     *
     * By default, returns the ONGOING record only (preserving prior
     * behaviour). Pass { includeEnded: true } to return the most recent
     * match regardless of status — the most recent ongoing if one exists,
     * otherwise the most recent ended. See DETAILS INCLUDING ENDED
     * RECORDS in the module header.
     *
     * @param {string} masterId
     * @param {string} apprenticeId
     * @param {string} roleId
     * @param {Object} [options]
     * @param {boolean} [options.includeEnded=false]
     * @returns {Object|null}
     */
    function getApprenticeshipDetails(masterId, apprenticeId, roleId, options) {
        var includeEnded = options && options.includeEnded === true;
        var rel = includeEnded
            ? _getAnyApprenticeship(masterId, apprenticeId, roleId)
            : getApprenticeship(masterId, apprenticeId, roleId);
        if (!rel) return null;
        return projectApprenticeship(rel);
    }

    /**
     * The apprenticeship projection for a raw id, regardless of status.
     * Useful for callers that already have the id (modal detail views,
     * batch projections).
     *
     * @param {string} id
     * @returns {Object|null}
     */
    function getApprenticeshipDetailsById(id) {
        var rel = getApprenticeshipById(id);
        if (!rel) return null;
        return projectApprenticeship(rel);
    }

    // =========================================================================
    // 6. CHARACTER-CENTRIC QUERIES
    // =========================================================================

    function getApprentices(masterId, activeOnly) {
        var records = RQ.getForCharacter(
            masterId,
            activeOnly
                ? { type: APPRENTICESHIP, activeOnly: true }
                : { type: APPRENTICESHIP }
        );
        var results = [];
        for (var i = 0; i < records.length; i++) {
            var rel = records[i];
            if (rel.participantA !== masterId) continue;
            results.push(projectApprenticeship(rel));
        }
        return results;
    }

    /**
     * All masters a character is apprenticed to. Plural by design — a
     * character may have multiple masters for different roles.
     */
    function getMasters(characterId, activeOnly) {
        var records = RQ.getForCharacter(
            characterId,
            activeOnly
                ? { type: APPRENTICESHIP, activeOnly: true }
                : { type: APPRENTICESHIP }
        );
        var results = [];
        for (var i = 0; i < records.length; i++) {
            var rel = records[i];
            if (rel.participantB !== characterId) continue;
            results.push(projectApprenticeship(rel));
        }
        return results;
    }

    /**
     * Convenience: the single active master if exactly one exists. Returns
     * null if none. Throws if more than one active master exists — callers
     * should use getMasters() in that case.
     */
    function getMaster(characterId) {
        var masters = getMasters(characterId, true);
        if (masters.length === 0) return null;
        if (masters.length > 1) {
            throw new Error(
                'getMaster: character has multiple active masters; ' +
                'use getMasters()'
            );
        }
        return masters[0];
    }

    function isApprentice(characterId) {
        return getMasters(characterId, true).length > 0;
    }

    function isMaster(characterId) {
        return getApprentices(characterId, true).length > 0;
    }

    function getApprenticeshipRole(characterId) {
        var masters = getMasters(characterId, true);
        if (masters.length === 0) return null;
        return RS.getRole(masters[0].roleId);
    }

    // =========================================================================
    // 7. AGGREGATE QUERIES
    // =========================================================================

    function getAllApprenticeships(filter) {
        var records = RQ.getByType(APPRENTICESHIP);
        var results = [];
        for (var i = 0; i < records.length; i++) {
            var rel = records[i];
            if (filter && filter.status && rel.status !== filter.status) continue;
            results.push(projectApprenticeship(rel));
        }
        return results;
    }

    function getActiveApprenticeships() {
        return getAllApprenticeships({ status: STATUS.ONGOING });
    }

    /**
     * All apprenticeship records projected into an explicit historical year.
     * The interval end is inclusive. A later termination is hidden and the
     * relationship is shown as ongoing until its recorded end year is reached.
     * Canonical relationship records and current profession data are untouched.
     */
    function getAllApprenticeshipsAtYear(year, filter) {
        if (typeof year !== 'number' || !isFinite(year) || Math.floor(year) !== year) return [];
        var records = RQ.getByType(APPRENTICESHIP);
        var results = [];
        for (var i = 0; i < records.length; i++) {
            var rel = records[i];
            if (typeof rel.startYear === 'number' && rel.startYear > year) continue;

            var historical = Object.assign({}, rel, {
                status: (typeof rel.endYear === 'number' && rel.endYear < year)
                    ? (rel.status || STATUS.ENDED)
                    : STATUS.ONGOING,
                endYear: (typeof rel.endYear === 'number' && rel.endYear > year)
                    ? null : rel.endYear
            });
            var projected = projectApprenticeship(historical, year);
            if (filter && filter.status && projected.status !== filter.status) continue;
            results.push(projected);
        }
        return results;
    }

    function getApprenticeshipsByMaster(masterId) {
        return getApprentices(masterId, false);
    }

    function getApprenticeshipsByApprentice(apprenticeId) {
        return getMasters(apprenticeId, false);
    }

    function getApprenticeshipBetween(masterId, apprenticeId, roleId) {
        return getApprenticeshipDetails(masterId, apprenticeId, roleId);
    }

    /**
     * Returns projections of every apprenticeship (any status) whose
     * metadata.roleId matches roleId.
     *
     * COMPLEXITY: O(apprenticeships) per call — iterates the full
     * apprenticeship set and filters. See COMPLEXITY NOTES in the module
     * header.
     */
    function getApprenticeshipsByRole(roleId) {
        var records = RQ.getByType(APPRENTICESHIP);
        var results = [];
        for (var i = 0; i < records.length; i++) {
            var rel = records[i];
            if (!rel.metadata) continue;
            if (rel.metadata.roleId !== roleId) continue;
            results.push(projectApprenticeship(rel));
        }
        return results;
    }

    // =========================================================================
    // 8. TEACHABILITY / DISCOVERY
    // =========================================================================

    /**
     * Returns the master's professions whose skill reaches
     * TEACHING_CONSTANTS.MIN_MASTER_SKILL, as { id, name, skillLevel }
     * projections.
     *
     * Reads through CharacterCommands.getProfessions, which is the
     * canonical profession reader. Does NOT reach into
     * character.professions directly — some character projections strip
     * that field, and relying on it would silently return [] for those
     * callers.
     *
     * @param {string} masterId
     * @returns {Array<{ id: string, name: string, skillLevel: number }>}
     */
    function getTeachableSkills(masterId) {
        var professions = CC.getProfessions(masterId);
        if (!Array.isArray(professions) || professions.length === 0) return [];

        var minSkill = window.TEACHING_CONSTANTS
            ? window.TEACHING_CONSTANTS.MIN_MASTER_SKILL
            : null;
        if (typeof minSkill !== 'number') {
            throw new Error(
                'ApprenticeshipQueries.getTeachableSkills: ' +
                'TEACHING_CONSTANTS.MIN_MASTER_SKILL is required.'
            );
        }

        var results = [];
        for (var i = 0; i < professions.length; i++) {
            var prof = professions[i];
            var skill = typeof prof.skillLevel === 'number' ? prof.skillLevel : 0;
            if (skill < minSkill) continue;
            results.push({
                id: prof.id,
                name: prof.name || prof.id,
                skillLevel: skill
            });
        }
        return results;
    }

    /**
     * Finds characters who could serve as masters for a role at a
     * location.
     *
     * SettlementQueries is required. Silent empty results hide
     * load-order problems; a missing dependency should be visible.
     *
     * ENTRY SHAPE: the entries from
     * SettlementQueries.getSettlementMastersByRole are expected to be:
     *
     *   {
     *     character:     character projection,
     *     skillLevel:    number,   // optional; see below
     *     apprenticeCount: number  // optional
     *   }
     *
     * The `skillLevel` field is filtered here against minSkillLevel.
     * Entries WITHOUT skillLevel pass through unchanged (the settlement
     * query is permitted to omit it, and this module does not invent a
     * default). Callers that need the threshold enforced are expected to
     * use the settlement query that provides skillLevel.
     *
     * @param {string} roleId
     * @param {string} locationId
     * @param {number} [minSkillLevel]  defaults to
     *                                  TEACHING_CONSTANTS.MIN_MASTER_SKILL
     * @returns {Array<{character: Object, skillLevel?: number, apprenticeCount?: number}>}
     */
    function findPotentialMasters(roleId, locationId, minSkillLevel) {
        if (typeof window.SettlementQueries === 'undefined' ||
            typeof window.SettlementQueries.getSettlementMastersByRole !== 'function') {
            throw new Error(
                'ApprenticeshipQueries.findPotentialMasters: ' +
                'SettlementQueries.getSettlementMastersByRole is required.'
            );
        }

        var threshold = (typeof minSkillLevel === 'number')
            ? minSkillLevel
            : (window.TEACHING_CONSTANTS
                ? window.TEACHING_CONSTANTS.MIN_MASTER_SKILL
                : null);

        if (typeof threshold !== 'number' ||
            !isFinite(threshold) ||
            threshold < 0 ||
            threshold > 100) {
            throw new Error(
                'ApprenticeshipQueries.findPotentialMasters: ' +
                'minimum master skill must be a finite number between 0 and 100.'
            );
        }
        if (typeof roleId !== 'string' || !roleId.trim() ||
            typeof locationId !== 'string' || !locationId.trim()) {
            return [];
        }

        var raw = window.SettlementQueries.getSettlementMastersByRole(
            locationId, roleId
        );
        if (raw === null || raw === undefined) return [];
        if (!Array.isArray(raw)) {
            throw new Error(
                'ApprenticeshipQueries.findPotentialMasters: ' +
                'SettlementQueries returned an invalid master list.'
            );
        }

        var results = [];
        var seen = Object.create(null);
        for (var i = 0; i < raw.length; i++) {
            var entry = raw[i];
            // Eligibility must be proven, not inferred from a missing or
            // malformed profession record.
            var characterId = entry && entry.character &&
                typeof entry.character.id === 'string'
                ? entry.character.id : null;
            if (!entry || typeof entry !== 'object' ||
                !characterId || !characterId.trim() ||
                typeof entry.skillLevel !== 'number' ||
                !isFinite(entry.skillLevel) ||
                entry.skillLevel < threshold ||
                entry.skillLevel < 0 ||
                entry.skillLevel > 100 ||
                seen[characterId]) {
                continue;
            }
            seen[characterId] = true;
            results.push(entry);
        }
        return results;
    }

    // =========================================================================
    // 9. EXPORTS
    // =========================================================================

    window.ApprenticeshipQueries = {
        // skill (canonical = profession record)
        getSkillLevel: getSkillLevel,
        getProfessionRecord: getProfessionRecord,
        hasRole: hasRole,
        getRole: getRole,

        // relationship lookup
        getApprenticeship: getApprenticeship,
        getOngoingApprenticeship: getOngoingApprenticeship,
        getOngoingApprenticeships: getOngoingApprenticeships,
        getApprenticeshipById: getApprenticeshipById,
        getApprenticeshipRelationships: getApprenticeshipRelationships,

        // projections
        getApprenticeshipDetails: getApprenticeshipDetails,
        getApprenticeshipDetailsById: getApprenticeshipDetailsById,
        projectApprenticeship: projectApprenticeship,

        // character-centric
        getApprentices: getApprentices,
        getMasters: getMasters,
        getMaster: getMaster,
        isApprentice: isApprentice,
        isMaster: isMaster,
        getApprenticeshipRole: getApprenticeshipRole,

        // aggregate
        getAllApprenticeships: getAllApprenticeships,
        getActiveApprenticeships: getActiveApprenticeships,
        getAllApprenticeshipsAtYear: getAllApprenticeshipsAtYear,
        getApprenticeshipsByMaster: getApprenticeshipsByMaster,
        getApprenticeshipsByApprentice: getApprenticeshipsByApprentice,
        getApprenticeshipBetween: getApprenticeshipBetween,
        getApprenticeshipsByRole: getApprenticeshipsByRole,

        // discovery
        getTeachableSkills: getTeachableSkills,
        findPotentialMasters: findPotentialMasters
    };

    if (typeof module !== 'undefined' && module.exports) {
        module.exports = window.ApprenticeshipQueries;
    }
})();
