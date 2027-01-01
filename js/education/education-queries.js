/**
 * =============================================================================
 * STILL WATERS - EDUCATION QUERIES
 * =============================================================================
 *
 * LOCATION: js/systems/education/education-queries.js
 *
 * All semantic reads for education. Returns frozen projections, never live
 * records. Reads through the public EducationState surface only — never the
 * internal _getInstitutionCanonical / _getAllInstitutionsCanonical accessors,
 * which are reserved for EducationCommands.
 *
 * Planning/recommendation functions (health, demand, recommendations) live
 * here for now; they will migrate to EducationRules when that module grows.
 *
 * LITERACY READS
 *
 *   getLiteracyRate reads subjectProgress.literacy.level and applies
 *   EducationRules.isLiterateAtLevel. The level is the source of truth; the
 *   threshold predicate is the only place the boundary is interpreted.
 *   character.isLiterate (read via CharacterCommands.isLiterate) is a cache
 *   for fast reads, kept in sync by EducationCommands.advanceLearning.
 *
 * LOCATION RESOLUTION
 *
 *   _getCurrentLocation and _getLocationPopulationCount are provided by
 *   world.js, not accessors.js. Prior revisions looked them up on
 *   window.getCurrentLocation and window.getLocationPopulationCount
 *   respectively; neither global exists, so every demographic query threw
 *   "requires getCurrentLocation" the first time it ran.
 *
 *   world.js exports:
 *     getCurrentPlace(character)      → place record | null
 *     getCurrentLocationId(character) → string | null
 *
 *   _getCurrentLocation resolves through getCurrentPlace and returns the
 *   place id (the shape the rest of this module compares against
 *   character.locationId values). Callers that need the full place record
 *   should use world.getCurrentPlace directly.
 *
 *   world.js has no getLocationPopulationCount. This module requires one
 *   (getEducationHealthScore, recommendNewSchoolLocations,
 *   getEducationDemandBySettlement). The wrapper below is a hard dependency
 *   on window.getLocationPopulationCount and fails loudly if it is absent.
 *   The function must be added to world.js (or a dedicated population
 *   module) before the health/recommendation/density queries can be called.
 *   Returning a fabricated zero would hide the missing primitive.
 *
 * =============================================================================
 * REFACTOR HISTORY:
 *   Current revision:
 *     - _getCurrentYear now calls window.getCurrentYear directly. The
 *       deprecated getCurrentYearSafe alias is no longer referenced.
 *       education-doc.txt §10 claimed this migration was complete; it was
 *       not. Fixed.
 *     - _getCurrentLocation now resolves through world.js's
 *       getCurrentPlace (returns place.id). Prior revisions required
 *       window.getCurrentLocation, which does not exist in accessors.js
 *       or anywhere else in the tree.
 *     - _getLocationPopulationCount now throws when the provider is
 *       missing instead of relying on a non-existent accessor. world.js
 *       does not currently export getLocationPopulationCount; the caller
 *       must add it before the health/recommendation/density queries can
 *       run. This is a deliberate fail-loud choice — see LOCATION
 *       RESOLUTION above.
 *     - No other behavioural change to any query.
 * =============================================================================
 */

(function() {
    'use strict';

    var RULES = window.EducationRules;
    if (!RULES) {
        throw new Error('education-queries.js requires education-rules.js');
    }

    // --- Dependencies: no fallbacks. ---

    function _getEducationState() {
        if (typeof window.EducationState === 'undefined') {
            throw new Error('education-queries.js requires EducationState');
        }
        return window.EducationState;
    }

    function _getCharacters() {
        if (typeof window.getCharacters !== 'function') {
            throw new Error('education-queries.js requires getCharacters');
        }
        return window.getCharacters();
    }

    function _getCharacterById(id) {
        if (typeof window.getCharacterById !== 'function') {
            throw new Error('education-queries.js requires getCharacterById');
        }
        return window.getCharacterById(id);
    }

    function _getPlaceById(id) {
        if (typeof window.getPlaceById !== 'function') {
            throw new Error('education-queries.js requires getPlaceById');
        }
        return window.getPlaceById(id);
    }

    function _getPlaces() {
        if (typeof window.getPlaces !== 'function') {
            throw new Error('education-queries.js requires getPlaces');
        }
        return window.getPlaces();
    }

    function _getChildPlaces(id, recursive) {
        if (typeof window.getChildPlaces !== 'function') {
            throw new Error('education-queries.js requires getChildPlaces');
        }
        return window.getChildPlaces(id, recursive);
    }

    /**
     * Resolves the current place id for a character via world.js.
     * Returns null when the character has no resolvable location.
     *
     * See LOCATION RESOLUTION in the header. accessors.js does NOT export
     * getCurrentLocation; world.js's getCurrentPlace is the canonical
     * resolver.
     */
    function _getCurrentLocation(character) {
        if (typeof window.getCurrentPlace !== 'function') {
            throw new Error(
                'education-queries.js requires world.js (getCurrentPlace) ' +
                'to resolve current locations.'
            );
        }
        var place = window.getCurrentPlace(character);
        return place ? place.id : null;
    }

    /**
     * Population for a location id.
     *
     * world.js does NOT currently export this. The hard dependency here
     * is deliberate: getEducationHealthScore, recommendNewSchoolLocations,
     * and getEducationDemandBySettlement all need a real population
     * figure, and returning 0 would make every settlement look "empty"
     * instead of surfacing the missing primitive.
     */
    function _getLocationPopulationCount(id) {
        if (typeof window.getLocationPopulationCount !== 'function') {
            throw new Error(
                'education-queries.js requires getLocationPopulationCount. ' +
                'world.js does not currently export this function; add it ' +
                '(or a dedicated population module) before calling the ' +
                'health, recommendation, or density queries.'
            );
        }
        return window.getLocationPopulationCount(id);
    }

    /**
     * Canonical current year. time.js is required.
     */
    function _getCurrentYear() {
        if (typeof window.getCurrentYear !== 'function') {
            throw new Error('education-queries.js requires getCurrentYear');
        }
        return window.getCurrentYear();
    }

    function _calculateAge(birthYear, isDeceased, deathYear) {
        if (typeof window.calculateAge !== 'function') {
            throw new Error('education-queries.js requires calculateAge');
        }
        return window.calculateAge(birthYear, isDeceased, deathYear);
    }

    function _getRoleById(id) {
        if (typeof window.RoleState !== 'undefined' &&
            typeof window.RoleState.getRole === 'function') {
            return window.RoleState.getRole(id);
        }
        if (typeof window.getRoleById === 'function') {
            return window.getRoleById(id);
        }
        throw new Error('education-queries.js requires RoleState.getRole or getRoleById');
    }

    function _getAllRoles() {
        if (typeof window.RoleState !== 'undefined' &&
            typeof window.RoleState.getAllRoles === 'function') {
            return window.RoleState.getAllRoles();
        }
        if (typeof window.getAllRoles === 'function') {
            return window.getAllRoles();
        }
        throw new Error(
            'education-queries.js requires RoleState.getAllRoles or getAllRoles'
        );
    }

    function _getAllSubLocationIds(locationId) {
        if (typeof window.LocationState !== 'undefined' &&
            typeof window.LocationState.getAllSubLocationIds === 'function') {
            return window.LocationState.getAllSubLocationIds(locationId);
        }
        return [locationId];
    }

    function _getEducationBudget(locationId) {
        if (typeof window.SettlementState === 'undefined' ||
            typeof window.SettlementState.getEducationBudget !== 'function') {
            return null; // Absence is legitimate: not all settlements track budgets yet.
        }
        return window.SettlementState.getEducationBudget(locationId);
    }

    // --- Projection helpers ---

    function _freeze(obj) {
        return Object.freeze(obj);
    }

    function _currentStudentCount(institution) {
        if (!institution.students) return 0;
        var n = 0;
        for (var i = 0; i < institution.students.length; i++) {
            if (!institution.students[i].graduated) n++;
        }
        return n;
    }

    function _placeName(locationId) {
        if (!locationId) return 'Unknown';
        var place = _getPlaceById(locationId);
        return place ? place.displayName : 'Unknown';
    }

    function _formatName(c) {
        return c.name + (c.surname ? ' ' + c.surname : '');
    }

    function _institutionSummary(inst) {
        var currentStudents = _currentStudentCount(inst);
        var maxStudents = inst.maxStudents || 0;
        var utilization = maxStudents > 0
            ? Math.round((currentStudents / maxStudents) * 100)
            : 0;

        var headmasterName = null;
        if (inst.headmaster && inst.headmaster.name) {
            headmasterName = inst.headmaster.name;
        }

        return _freeze({
            id: inst.id,
            name: inst.name,
            icon: inst.icon || null,
            type: inst.type || null,
            typeName: inst.typeName || inst.type || null,
            locationId: inst.locationId || null,
            locationName: _placeName(inst.locationId),
            status: inst.status || 'active',
            ownershipType: inst.ownershipType || 'public',
            ownerId: inst.ownerId || null,
            ownerType: inst.ownerType || null,
            ownerName: inst.ownerName || null,
            isReligiousSchool: inst.isReligiousSchool === true,
            religionId: inst.religionId || null,
            religionName: inst.religionName || null,
            reputation: (inst.reputation !== undefined) ? inst.reputation : 50,
            currentStudentCount: currentStudents,
            teacherCount: inst.teachers ? inst.teachers.length : 0,
            graduateCount: inst.graduates ? inst.graduates.length : 0,
            maxStudents: maxStudents,
            utilization: utilization,
            curriculumCount: inst.curriculum ? inst.curriculum.length : 0,
            taughtRoleCount: inst.taughtRoles ? inst.taughtRoles.length : 0,
            isSpecialized: inst.isSpecialized === true,
            specializationCategory: inst.specializationCategory || null,
            headmasterName: headmasterName,
            foundedYear: inst.foundedYear || null
        });
    }

    function _studentProjection(record, character, institution) {
        if (!record) return null;
        var isDeceased = !!(character && character.isDeceased === true);
        var age = character
            ? _calculateAge(character.birthYear, isDeceased, isDeceased ? character.deathYear : null)
            : null;
        var degreeDuration = null;
        if (record.degreeId && institution && Array.isArray(institution.degrees)) {
            var matchingDegree = institution.degrees.filter(function (item) { return item.id === record.degreeId; })[0];
            degreeDuration = matchingDegree ? matchingDegree.durationYears : null;
        }
        return _freeze({
            studentId: record.studentId,
            studentName: record.studentName ||
                (character ? _formatName(character) : null),
            enrollmentYear: (record.enrollmentYear !== undefined)
                ? record.enrollmentYear
                : null,
            graduated: record.graduated === true,
            graduationYear: (record.graduationYear !== undefined)
                ? record.graduationYear
                : null,
            attendance: (record.attendance !== undefined)
                ? record.attendance
                : null,
            notes: record.notes || '',
            tuitionPaid: (record.tuitionPaid !== undefined)
                ? record.tuitionPaid
                : 0,
            tuitionYear: (record.tuitionYear !== undefined)
                ? record.tuitionYear
                : null,
            tuitionWaived: record.tuitionWaived === true,
            grantedRole: record.grantedRole || null,
            degreeId: record.degreeId || null,
            degreeName: record.degreeName || null,
            degreeYear: record.degreeId && typeof record.degreeStartYear === 'number'
                ? Math.max(1, Math.min(degreeDuration || 20, Number(record.degreeEntryYear || 1) + Math.max(0, _getCurrentYear() - record.degreeStartYear - 1)))
                : (record.degreeYear || null),
            degreeStartYear: record.degreeStartYear || null,
            degreeEntryYear: record.degreeEntryYear || null,
            earnedCredits: Number(record.earnedCredits || 0),
            qualificationLevel: record.qualificationLevel || null,
            qualificationTitle: record.qualificationTitle || null,
            qualificationAwards: Object.freeze((record.qualificationAwards || []).map(function (award) { return _freeze(award); })),
            degreeRequiredCredits: record.degreeId && institution && Array.isArray(institution.degrees)
                ? (function () {
                    var d = institution.degrees.filter(function (item) { return item.id === record.degreeId; })[0];
                    if (!d) return 0;
                    var entryYear = Number(record.degreeEntryYear || 1);
                    return d.years.reduce(function (sum, yearPlan) {
                        if (yearPlan.year < entryYear) return sum;
                        return sum + (yearPlan.disciplines || []).reduce(function (credits, item) {
                            return credits + (item.classType === 'optional' ? 0 : Number(item.credits || 0));
                        }, 0);
                    }, 0);
                })() : undefined,
            age: age,
            gender: character ? (character.gender || null) : null,
            isDeceased: isDeceased
        });
    }

    function _teacherProjection(record) {
        if (!record) return null;
        return _freeze({
            teacherId: record.teacherId,
            teacherName: record.teacherName || null,
            subjectId: record.subjectId || null,
            subjectName: record.subjectName || null,
            subjectType: record.subjectType || null,
            hiredYear: (record.hiredYear !== undefined) ? record.hiredYear : null
        });
    }

    function _graduateProjection(record) {
        if (!record) return null;
        return _freeze({
            studentId: record.studentId,
            studentName: record.studentName || null,
            graduationYear: (record.graduationYear !== undefined)
                ? record.graduationYear
                : null,
            grantedRole: record.grantedRole || null,
            degreeId: record.degreeId || null,
            degreeName: record.degreeName || null,
            qualificationLevel: record.qualificationLevel || null,
            qualificationTitle: record.qualificationTitle || null,
            qualificationAwarded: record.qualificationAwarded || record.qualificationTitle || null,
            qualificationAwards: Object.freeze((record.qualificationAwards || []).map(function (award) { return _freeze(award); })),
            degreeYear: record.degreeYear || null,
            earnedCredits: Number(record.earnedCredits || 0),
            requiredCredits: record.requiredCredits !== undefined ? record.requiredCredits : null
        });
    }

    // =====================================================================
    // Institution queries
    // =====================================================================

    function getInstitutions(filters) {
        filters = filters || {};
        var all = _getEducationState().getAllInstitutions();
        var out = [];

        for (var i = 0; i < all.length; i++) {
            var inst = all[i];

            if (filters.type && inst.type !== filters.type) continue;
            if (filters.location && inst.locationId !== filters.location) continue;
            if (filters.ownershipType &&
                inst.ownershipType !== filters.ownershipType) continue;
            if (filters.religionId && inst.religionId !== filters.religionId) continue;
            if (filters.isReligiousSchool !== undefined &&
                (inst.isReligiousSchool === true) !== filters.isReligiousSchool) {
                continue;
            }

            if (filters.minReputation !== undefined &&
                filters.minReputation !== null) {
                var rep = (inst.reputation !== undefined) ? inst.reputation : 50;
                if (rep < filters.minReputation) continue;
            }

            if (filters.taughtRole) {
                if (!inst.taughtRoles ||
                    inst.taughtRoles.indexOf(filters.taughtRole) === -1) {
                    continue;
                }
            }

            if (filters.specializationCategory) {
                if (inst.specializationCategory !== filters.specializationCategory) {
                    continue;
                }
            }

            if (filters.roleCategory) {
                if (!inst.taughtRoles || inst.taughtRoles.length === 0) continue;
                var hasCategoryRole = false;
                for (var j = 0; j < inst.taughtRoles.length; j++) {
                    var role = _getRoleById(inst.taughtRoles[j]);
                    if (role && role.category === filters.roleCategory) {
                        hasCategoryRole = true;
                        break;
                    }
                }
                if (!hasCategoryRole) continue;
            }

            if (filters.hasTaughtRoles !== undefined) {
                var has = !!(inst.taughtRoles && inst.taughtRoles.length > 0);
                if (has !== filters.hasTaughtRoles) continue;
            }

            if (filters.isSpecialized !== undefined &&
                (inst.isSpecialized === true) !== filters.isSpecialized) {
                continue;
            }

            if (filters.search && typeof filters.search === 'string') {
                var search = filters.search.toLowerCase().trim();
                if (search) {
                    var nameMatch =
                        (inst.name || '').toLowerCase().indexOf(search) !== -1;
                    var descMatch =
                        (inst.description || '').toLowerCase().indexOf(search) !== -1;
                    if (!nameMatch && !descMatch) continue;
                }
            }

            out.push(inst);
        }

        out.sort(function(a, b) {
            var ra = (a.reputation !== undefined) ? a.reputation : 50;
            var rb = (b.reputation !== undefined) ? b.reputation : 50;
            return rb - ra;
        });

        return out.map(_institutionSummary);
    }

    function getInstitution(id) {
        var inst = _getEducationState().getInstitution(id);
        return inst ? _institutionSummary(inst) : null;
    }

    function getInstitutionsInRegion(locationId, includeChildren) {
        var locationIds = [locationId];
        if (includeChildren) {
            var children = _getChildPlaces(locationId, true);
            for (var i = 0; i < children.length; i++) {
                if (children[i] && children[i].id) locationIds.push(children[i].id);
            }
        }

        var all = _getEducationState().getAllInstitutions();
        var out = [];
        for (var i = 0; i < all.length; i++) {
            if (all[i].locationId &&
                locationIds.indexOf(all[i].locationId) !== -1) {
                out.push(all[i]);
            }
        }

        out.sort(function(a, b) {
            var ra = (a.reputation !== undefined) ? a.reputation : 50;
            var rb = (b.reputation !== undefined) ? b.reputation : 50;
            return rb - ra;
        });

        return out.map(_institutionSummary);
    }

    function getInstitutionDetails(id) {
        var inst = _getEducationState().getInstitution(id);
        if (!inst) return null;

        var summary = _institutionSummary(inst);

        var students = (inst.students || []).map(function(s) {
            var char = _getCharacterById(s.studentId);
            return _studentProjection(s, char, inst);
        });

        var teachers = (inst.teachers || []).map(_teacherProjection);
        var graduates = (inst.graduates || []).map(_graduateProjection);

        var headmaster = null;
        if (inst.headmaster) {
            headmaster = _freeze({
                characterId: inst.headmaster.characterId,
                name: inst.headmaster.name || null,
                title: inst.headmaster.title || 'Headmaster',
                startYear: (inst.headmaster.startYear !== undefined)
                    ? inst.headmaster.startYear
                    : null
            });
        }

        var curriculum = (inst.curriculum || []).map(function(item) {
            return _freeze({
                id: item.id,
                type: item.type,
                name: item.name,
                icon: item.icon || null,
                category: item.category || null,
                baseLearnRate: (item.baseLearnRate !== undefined)
                    ? item.baseLearnRate
                    : null
            });
        });

        return _freeze({
            summary: summary,
            description: inst.description || '',
            students: Object.freeze(students),
            teachers: Object.freeze(teachers),
            graduates: Object.freeze(graduates),
            headmaster: headmaster,
            curriculum: Object.freeze(curriculum),
            degrees: Object.freeze((inst.degrees || []).map(function (degree) { return _freeze(degree); })),
            taughtRoles: Object.freeze((inst.taughtRoles || []).slice()),
            educationBudget: _getEducationBudget(inst.locationId),
            status: inst.status || 'active',
            demolishedAt: inst.demolishedAt || null,
            demolishedReason: inst.demolishedReason || null,
            destroyedBy: inst.destroyedBy || null
        });
    }

    // =====================================================================
    // Religious school queries
    // =====================================================================

    function getReligiousInstitutions(religionId, locationId) {
        var all = _getEducationState().getAllInstitutions();
        var out = [];
        for (var i = 0; i < all.length; i++) {
            var inst = all[i];
            if (inst.isReligiousSchool !== true) continue;
            if (religionId && inst.religionId !== religionId) continue;
            if (locationId && inst.locationId !== locationId) continue;
            out.push(inst);
        }
        return out.map(_institutionSummary);
    }

    function getInstitutionsByReligion(religionId) {
        if (!religionId) return [];
        var all = _getEducationState().getAllInstitutions();
        var out = [];
        for (var i = 0; i < all.length; i++) {
            if (all[i].religionId === religionId) out.push(all[i]);
        }
        return out.map(_institutionSummary);
    }

    function getReligiousInstitutionsByLocation(locationId) {
        var all = _getEducationState().getAllInstitutions();
        var out = [];
        for (var i = 0; i < all.length; i++) {
            var inst = all[i];
            if (inst.isReligiousSchool === true &&
                inst.locationId === locationId) {
                out.push(inst);
            }
        }
        return out.map(_institutionSummary);
    }

    // =====================================================================
    // Student / teacher / headmaster queries
    // =====================================================================

    function getInstitutionStudents(institutionId, includeCharacterData) {
        var inst = _getEducationState().getInstitution(institutionId);
        if (!inst || !inst.students) return [];

        return inst.students.map(function(s) {
            var char = includeCharacterData ? _getCharacterById(s.studentId) : null;
            return _studentProjection(s, char, inst);
        });
    }

    function getInstitutionGraduates(institutionId, includeCharacterData) {
        var inst = _getEducationState().getInstitution(institutionId);
        if (!inst || !inst.graduates) return [];

        return inst.graduates.map(function(g) {
            var proj = _graduateProjection(g);
            if (!includeCharacterData) return proj;
            var char = _getCharacterById(g.studentId);
            var educationRecord = char && char.education
                ? char.education[institutionId]
                : null;
            var isDeceased = !!(char && char.isDeceased === true);
            return Object.freeze(Object.assign({}, proj, {
                characterName: char ? _formatName(char) : null,
                enrollmentYear: educationRecord &&
                    typeof educationRecord.enrolledYear === 'number'
                    ? educationRecord.enrolledYear
                    : (typeof g.enrollmentYear === 'number' ? g.enrollmentYear : null),
                age: char ? _calculateAge(char.birthYear, isDeceased, isDeceased ? char.deathYear : null) : null,
                gender: char ? (char.gender || null) : null,
                isDeceased: isDeceased
            }));
        });
    }


    /**
     * Return the latest recorded academic progression outcome at or before a
     * selected world year. This is a read-only ledger projection: it never
     * substitutes current subject proficiency for missing historical facts.
     */
    function getStudentProgressionAtYear(institutionId, studentId, year) {
        var validYear = typeof window.isValidYear === 'function'
            ? window.isValidYear(year) === true
            : Number.isInteger(year) && year >= -10000 && year <= 9999;
        if (!institutionId || !studentId || !validYear) return null;

        var institution = _getEducationState().getInstitution(institutionId);
        if (!institution) return null;
        var record = null;
        var students = Array.isArray(institution.students) ? institution.students : [];
        var graduates = Array.isArray(institution.graduates) ? institution.graduates : [];
        for (var i = 0; i < students.length; i++) {
            if (students[i] && students[i].studentId === studentId) {
                record = students[i];
                break;
            }
        }
        if (!record) {
            for (var g = 0; g < graduates.length; g++) {
                if (graduates[g] && graduates[g].studentId === studentId) {
                    record = graduates[g];
                    break;
                }
            }
        }
        if (!record) {
            var withdrawals = Array.isArray(institution.withdrawals) ? institution.withdrawals : [];
            for (var w = withdrawals.length - 1; w >= 0; w--) {
                if (withdrawals[w] && withdrawals[w].studentId === studentId) {
                    record = withdrawals[w];
                    break;
                }
            }
        }
        if (!record || !Array.isArray(record.progressionHistory)) return null;

        var selected = null;
        var selectedYear = -Infinity;
        for (var p = 0; p < record.progressionHistory.length; p++) {
            var entry = record.progressionHistory[p];
            var entryYear = entry && Number(entry.year);
            if (!entry || entry.status !== 'completed' ||
                entry.year === undefined || entry.year === null ||
                !Number.isInteger(entryYear) || entryYear < -10000 ||
                entryYear > 9999 || entryYear > year) continue;
            if (entryYear >= selectedYear) {
                selected = entry;
                selectedYear = entryYear;
            }
        }
        if (!selected) return null;

        return _freeze({
            institutionId: institutionId,
            studentId: studentId,
            year: selectedYear,
            skillGains: Object.freeze((selected.skillGains || []).map(function (gain) {
                return _freeze(Object.assign({}, gain));
            })),
            degreeId: selected.degreeId || null,
            degreeYear: selected.degreeYear !== undefined ? selected.degreeYear : null,
            creditsEarned: Number(selected.creditsEarned || 0),
            completedDisciplineIds: Object.freeze((selected.completedDisciplineIds || []).slice()),
            qualificationAwardsEarned: Object.freeze((selected.qualificationAwardsEarned || []).map(function (award) {
                return _freeze(Object.assign({}, award));
            })),
            readyForGraduation: selected.readyForGraduation === true
        });
    }

    // Withdrawn students are removed from the institution roster, but their
    // canonical education record remains on the character for historical reads.
    function getInstitutionWithdrawals(institutionId, includeCharacterData) {
        if (!institutionId) return [];
        var institution = _getEducationState().getInstitution(institutionId);
        var characters = _getCharacters();
        var out = [];
        var seenEpisodes = Object.create(null);
        var seenLegacyEpisodes = Object.create(null);

        function appendWithdrawal(record, character, isArchived) {
            if (!record || !record.studentId) return;
            var withdrawnYear = record.withdrawalYear !== undefined
                ? record.withdrawalYear : record.withdrawnYear;
            var legacyEpisodeKey = record.studentId + ':' +
                (withdrawnYear === undefined || withdrawnYear === null ? 'unknown' : String(withdrawnYear));
            if (record.withdrawalEpisodeId) {
                if (seenEpisodes[record.withdrawalEpisodeId]) return;
                seenEpisodes[record.withdrawalEpisodeId] = true;
                // Suppress a matching legacy character projection without
                // suppressing a second archive episode from the same year.
                seenLegacyEpisodes[legacyEpisodeKey] = true;
            } else {
                if (seenLegacyEpisodes[legacyEpisodeKey]) return;
                seenLegacyEpisodes[legacyEpisodeKey] = true;
            }
            var isDeceased = !!(character && character.isDeceased === true);
            var payments = isArchived && Array.isArray(record.tuitionPayments)
                ? record.tuitionPayments.map(function (payment) { return _freeze(payment); })
                : [];
            var rawEnrollmentYear = record.enrollmentYear !== undefined
                ? record.enrollmentYear : record.enrolledYear;
            var normalizedWithdrawalYear = withdrawnYear === undefined ||
                withdrawnYear === null || withdrawnYear === ''
                ? NaN : Number(withdrawnYear);
            var normalizedEnrollmentYear = rawEnrollmentYear === undefined ||
                rawEnrollmentYear === null || rawEnrollmentYear === ''
                ? NaN : Number(rawEnrollmentYear);
            out.push(_freeze({
                institutionId: institutionId,
                institutionName: institution ? institution.name || null : null,
                institutionType: institution ? institution.type || null : null,
                studentId: record.studentId,
                withdrawalEpisodeId: record.withdrawalEpisodeId || null,
                studentName: record.studentName ||
                    (character ? _formatName(character) : 'Unknown student'),
                enrollmentYear: Number.isInteger(normalizedEnrollmentYear)
                    ? normalizedEnrollmentYear : null,
                enrolledYear: Number.isInteger(normalizedEnrollmentYear)
                    ? normalizedEnrollmentYear : null,
                withdrawnYear: Number.isInteger(normalizedWithdrawalYear)
                    ? normalizedWithdrawalYear : null,
                withdrawalYear: Number.isInteger(normalizedWithdrawalYear)
                    ? normalizedWithdrawalYear : null,
                withdrawnReason: record.withdrawalReason || record.withdrawnReason || 'Withdrew',
                withdrawalReason: record.withdrawalReason || record.withdrawnReason || 'Withdrew',
                degreeId: record.degreeId || null,
                degreeName: record.degreeName || null,
                degreeYear: record.degreeYear || null,
                earnedCredits: Number(record.earnedCredits || 0),
                qualificationTitle: record.qualificationTitle || null,
                tuitionPayments: payments,
                age: includeCharacterData && character
                    ? _calculateAge(character.birthYear, isDeceased, isDeceased ? character.deathYear : null)
                    : null,
                gender: includeCharacterData && character ? (character.gender || null) : null,
                isDeceased: isDeceased
            }));
        }

        // Canonical institution archives preserve every withdrawal episode and
        // its tuition ledger, including episodes followed by re-enrolment.
        var archived = institution && Array.isArray(institution.withdrawals)
            ? institution.withdrawals : [];
        for (var a = 0; a < archived.length; a++) {
            var archivedRecord = archived[a];
            var archivedCharacter = archivedRecord
                ? _getCharacterById(archivedRecord.studentId) : null;
            appendWithdrawal(archivedRecord, archivedCharacter, true);
        }

        // Legacy character-only withdrawal records remain visible when no
        // matching institution archive exists.
        for (var i = 0; i < characters.length; i++) {
            var character = characters[i];
            if (!character || !character.id || !character.education) continue;
            var record = character.education[institutionId];
            if (!record || record.withdrawn !== true || record.graduated === true) continue;
            appendWithdrawal(Object.assign({}, record, { studentId: character.id }), character, false);
        }
        return out;
    }

    function getInstitutionTeachers(institutionId, includeCharacterData) {
        var inst = _getEducationState().getInstitution(institutionId);
        if (!inst || !inst.teachers) return [];

        return inst.teachers.map(function(t) {
            var proj = _teacherProjection(t);
            if (!includeCharacterData) return proj;
            var char = _getCharacterById(t.teacherId);
            return Object.freeze(Object.assign({}, proj, {
                characterName: char ? _formatName(char) : null
            }));
        });
    }

    function getStudentInstitutions(studentId) {
        var all = _getEducationState().getAllInstitutions();
        var out = [];

        for (var i = 0; i < all.length; i++) {
            var inst = all[i];

            if (inst.students) {
                for (var j = 0; j < inst.students.length; j++) {
                    if (inst.students[j].studentId === studentId) {
                        out.push(_freeze({
                            institutionId: inst.id,
                            institutionName: inst.name,
                            status: inst.students[j].graduated
                                ? 'graduated'
                                : 'enrolled',
                            enrollmentYear: inst.students[j].enrollmentYear || null,
                            graduationYear: inst.students[j].graduationYear || null,
                            grantedRole: inst.students[j].grantedRole || null
                        }));
                        break;
                    }
                }
            }

            if (inst.graduates) {
                var already = false;
                for (var k = 0; k < out.length; k++) {
                    if (out[k].institutionId === inst.id) {
                        already = true;
                        break;
                    }
                }
                if (!already) {
                    for (var j = 0; j < inst.graduates.length; j++) {
                        if (inst.graduates[j].studentId === studentId) {
                            var graduateCharacter = _getCharacterById(studentId);
                            var educationRecord = graduateCharacter &&
                                graduateCharacter.education
                                ? graduateCharacter.education[inst.id]
                                : null;
                            out.push(_freeze({
                                institutionId: inst.id,
                                institutionName: inst.name,
                                status: 'graduated',
                                enrollmentYear: educationRecord &&
                                    typeof educationRecord.enrolledYear === 'number'
                                    ? educationRecord.enrolledYear
                                    : (typeof inst.graduates[j].enrollmentYear === 'number'
                                        ? inst.graduates[j].enrollmentYear : null),
                                graduationYear:
                                    inst.graduates[j].graduationYear || null,
                                grantedRole: inst.graduates[j].grantedRole || null
                            }));
                            break;
                        }
                    }
                }
            }
        }

        return out;
    }

    /**
     * Returns the student's institution status at an explicit world year.
     * New records use the dated lifecycle events written by CharacterCommands.
     * Legacy records are projected only when their lifecycle dates are known;
     * current roster membership is never used to invent an earlier status.
     */
    function getStudentInstitutionsAtYear(studentId, year) {
        function isValidWorldYear(value) {
            return typeof window.isValidYear === 'function'
                ? window.isValidYear(value) === true
                : Number.isInteger(value) && value >= -10000 && value <= 9999;
        }
        if (!studentId || !isValidWorldYear(year)) return [];
        var character = _getCharacterById(studentId);
        if (!character || !character.education || typeof character.education !== 'object') return [];
        var out = [];
        Object.keys(character.education).forEach(function (institutionId) {
            var record = character.education[institutionId];
            if (!record || typeof record !== 'object') return;
            var events = Array.isArray(record.statusHistory) ? record.statusHistory : [];
            var status = null;
            var statusYear = null;
            if (events.length) {
                var eligible = events.map(function (event, index) {
                    return { event: event, index: index };
                }).filter(function (item) {
                    var eventYear = item.event ? Number(item.event.year) : NaN;
                    return item.event && item.event.year !== undefined && item.event.year !== null &&
                        isValidWorldYear(eventYear) && eventYear <= year &&
                        ['enrolled', 'withdrawn', 'graduated'].indexOf(item.event.status) !== -1;
                }).sort(function (a, b) {
                    return Number(a.event.year) - Number(b.event.year) || a.index - b.index;
                });
                if (!eligible.length) return;
                var latest = eligible[eligible.length - 1].event;
                status = latest.status;
                statusYear = Number(latest.year);
            } else {
                if (record.enrolledYear === undefined || record.enrolledYear === null) return;
                var enrolledYear = Number(record.enrolledYear);
                if (!isValidWorldYear(enrolledYear) || enrolledYear > year) return;
                status = 'enrolled';
                statusYear = enrolledYear;
                var withdrawnYear = Number(record.withdrawnYear);
                var graduationYear = Number(record.graduationYear);
                if (record.withdrawn === true &&
                    record.withdrawnYear !== undefined && record.withdrawnYear !== null &&
                    isValidWorldYear(withdrawnYear) &&
                    withdrawnYear >= enrolledYear && withdrawnYear <= year) {
                    status = 'withdrawn';
                    statusYear = withdrawnYear;
                }
                if (record.graduated === true &&
                    record.graduationYear !== undefined && record.graduationYear !== null &&
                    isValidWorldYear(graduationYear) &&
                    graduationYear >= enrolledYear && graduationYear <= year &&
                    (status !== 'withdrawn' || graduationYear >= statusYear)) {
                    status = 'graduated';
                    statusYear = graduationYear;
                }
            }
            out.push(_freeze({
                studentId: studentId,
                institutionId: institutionId,
                institutionName: record.institutionName || institutionId,
                status: status,
                statusYear: statusYear,
                enrollmentYear: typeof record.enrolledYear === 'number' ? record.enrolledYear : null,
                graduationYear: status === 'graduated' ? statusYear : null,
                withdrawnYear: status === 'withdrawn' ? statusYear : null,
                degreeId: record.degreeId || null,
                degreeName: record.degreeName || null,
                degreeYear: record.degreeYear || null,
                earnedCredits: Number(record.earnedCredits || 0)
            }));
        });
        return out;
    }

    function isStudentEnrolled(institutionId, studentId) {
        var inst = _getEducationState().getInstitution(institutionId);
        if (!inst || !inst.students) return false;
        for (var i = 0; i < inst.students.length; i++) {
            if (inst.students[i].studentId === studentId &&
                !inst.students[i].graduated) {
                return true;
            }
        }
        return false;
    }

    function getHeadmaster(institutionId) {
        var inst = _getEducationState().getInstitution(institutionId);
        if (!inst || !inst.headmaster) return null;
        var character = _getCharacterById(inst.headmaster.characterId);
        return _freeze({
            characterId: inst.headmaster.characterId,
            name: inst.headmaster.name ||
                (character ? _formatName(character) : null),
            title: inst.headmaster.title || 'Headmaster',
            startYear: (inst.headmaster.startYear !== undefined)
                ? inst.headmaster.startYear
                : null,
            character: character ? _freeze({
                id: character.id,
                name: _formatName(character),
                gender: character.gender || null,
                birthYear: character.birthYear || null
            }) : null
        });
    }

    /**
     * Projects institutional leadership from the dated event ledger.
     * Headmaster and teacher coverage are reported separately because legacy
     * institutions may have one reliable history but not the other.
     */
    function getInstitutionLeadershipAtYear(institutionId, year) {
        var validYear = typeof window.isValidYear === 'function'
            ? window.isValidYear(year) === true
            : Number.isInteger(year) && year >= -10000 && year <= 9999;
        if (!validYear) {
            return _freeze({
                institutionId: institutionId || null,
                year: year,
                headmasterKnown: false,
                headmaster: null,
                teachersKnown: false,
                teachers: [],
                reason: 'A valid world year is required.'
            });
        }

        var inst = _getEducationState().getInstitution(institutionId);
        if (!inst) return null;
        var types = window.HISTORY_EVENT_TYPES;
        if (!types) {
            return _freeze({
                institutionId: institutionId,
                year: year,
                headmasterKnown: false,
                headmaster: null,
                teachersKnown: false,
                teachers: [],
                reason: 'Education history event types are unavailable.'
            });
        }

        var events = [];
        var rawHistory = Array.isArray(inst.history) ? inst.history : [];
        for (var i = 0; i < rawHistory.length; i++) {
            var event = rawHistory[i];
            if (!event || !event.entityId ||
                event.year === undefined || event.year === null ||
                !Number.isInteger(Number(event.year))) continue;
            if (event.type !== types.HEADMASTER_APPOINTED &&
                event.type !== types.HEADMASTER_ENDED &&
                event.type !== types.TEACHER_HIRED &&
                event.type !== types.TEACHER_DEPARTED) continue;
            events.push({
                type: event.type,
                year: Number(event.year),
                entityId: event.entityId || null,
                entityName: event.entityName || null,
                metadata: event.metadata || null,
                reason: event.reason || '',
                timestamp: Number(event.timestamp) || 0,
                order: i
            });
        }

        // Merge legacy headmasterHistory terms that are not already
        // represented by appointment events. This preserves pre-ledger
        // records without duplicating terms migrated into the event ledger.
        if (Array.isArray(inst.headmasterHistory)) {
            for (var h = 0; h < inst.headmasterHistory.length; h++) {
                var legacy = inst.headmasterHistory[h];
                if (!legacy || !legacy.characterId ||
                    legacy.startYear === undefined || legacy.startYear === null ||
                    !Number.isInteger(Number(legacy.startYear))) continue;
                var duplicateLegacyTerm = events.some(function (item) {
                    return item.type === types.HEADMASTER_APPOINTED &&
                        item.entityId === legacy.characterId &&
                        item.year === Number(legacy.startYear);
                });
                if (duplicateLegacyTerm) continue;

                var syntheticOrder = events.length + h;
                events.push({
                    type: types.HEADMASTER_APPOINTED,
                    year: Number(legacy.startYear),
                    entityId: legacy.characterId,
                    entityName: legacy.name || null,
                    metadata: { title: legacy.title || 'Headmaster' },
                    reason: '',
                    timestamp: syntheticOrder,
                    order: syntheticOrder
                });
                if (legacy.endYear !== undefined && legacy.endYear !== null &&
                    Number.isInteger(Number(legacy.endYear)) &&
                    Number(legacy.endYear) >= Number(legacy.startYear)) {
                    events.push({
                        type: types.HEADMASTER_ENDED,
                        year: Number(legacy.endYear),
                        entityId: legacy.characterId,
                        entityName: legacy.name || null,
                        metadata: null,
                        reason: legacy.reason || '',
                        timestamp: syntheticOrder + 0.5,
                        order: syntheticOrder + 0.5
                    });
                }
            }
        }

        var headmasterStarts = events.filter(function (item) {
            return item.type === types.HEADMASTER_APPOINTED;
        });
        var teacherStarts = events.filter(function (item) {
            return item.type === types.TEACHER_HIRED;
        });
        var earliestHeadmasterYear = headmasterStarts.length
            ? Math.min.apply(null, headmasterStarts.map(function (item) { return item.year; }))
            : null;
        var earliestTeacherYear = teacherStarts.length
            ? Math.min.apply(null, teacherStarts.map(function (item) { return item.year; }))
            : null;

        var headmasterKnown = earliestHeadmasterYear !== null && year >= earliestHeadmasterYear;
        var teachersKnown = earliestTeacherYear !== null && year >= earliestTeacherYear;

        if (events.length > 0) {
            events.sort(function (a, b) {
                if (a.year !== b.year) return a.year - b.year;
                if (a.timestamp !== b.timestamp) return a.timestamp - b.timestamp;
                return a.order - b.order;
            });
        }

        var headmaster = null;
        var teacherAssignments = [];
        for (var j = 0; j < events.length; j++) {
            var current = events[j];
            if (current.year > year) continue;

            if (current.type === types.HEADMASTER_APPOINTED) {
                headmaster = {
                    characterId: current.entityId,
                    name: current.entityName,
                    title: current.metadata && current.metadata.title
                        ? current.metadata.title : 'Headmaster',
                    startYear: current.year
                };
            } else if (current.type === types.HEADMASTER_ENDED) {
                if (headmaster && headmaster.characterId === current.entityId) {
                    headmaster = null;
                }
            } else if (current.type === types.TEACHER_HIRED) {
                var subjectId = current.metadata && current.metadata.subjectId
                    ? current.metadata.subjectId : null;
                var existingTeacherIndex = teacherAssignments.findIndex(function (item) {
                    return item.teacherId === current.entityId && item.subjectId === subjectId;
                });
                if (existingTeacherIndex !== -1) teacherAssignments.splice(existingTeacherIndex, 1);
                teacherAssignments.push({
                    teacherId: current.entityId,
                    teacherName: current.entityName,
                    subjectId: subjectId,
                    subjectName: current.metadata && current.metadata.subjectName
                        ? current.metadata.subjectName : null,
                    skill: current.metadata ? current.metadata.skill : null,
                    hiredYear: current.year
                });
            } else if (current.type === types.TEACHER_DEPARTED) {
                teacherAssignments = teacherAssignments.filter(function (item) {
                    return item.teacherId !== current.entityId;
                });
            }
        }

        // Current-state fallback is allowed only for the current year and
        // only when the legacy record has a reliable start year.
        if (year === _getCurrentYear() && inst.headmaster &&
            inst.headmaster.characterId && inst.headmaster.startYear !== undefined &&
            inst.headmaster.startYear !== null &&
            Number.isInteger(Number(inst.headmaster.startYear)) &&
            Number(inst.headmaster.startYear) <= year) {
            headmasterKnown = true;
            headmaster = {
                characterId: inst.headmaster.characterId,
                name: inst.headmaster.name || null,
                title: inst.headmaster.title || 'Headmaster',
                startYear: Number(inst.headmaster.startYear)
            };
        }

        if (year === _getCurrentYear() &&
            Array.isArray(inst.teachers) && inst.teachers.length > 0) {
            var currentTeachers = [];
            var currentTeachersKnown = true;
            for (var t = 0; t < inst.teachers.length; t++) {
                var teacher = inst.teachers[t];
                if (!teacher || !teacher.teacherId ||
                    teacher.hiredYear === undefined || teacher.hiredYear === null ||
                    !Number.isInteger(Number(teacher.hiredYear)) ||
                    Number(teacher.hiredYear) > year) {
                    currentTeachersKnown = false;
                    continue;
                }
                currentTeachers.push({
                    teacherId: teacher.teacherId,
                    teacherName: teacher.teacherName || null,
                    subjectId: teacher.subjectId || null,
                    subjectName: teacher.subjectName || null,
                    skill: teacher.skill !== undefined ? teacher.skill : null,
                    hiredYear: Number(teacher.hiredYear)
                });
            }
            if (currentTeachersKnown) {
                teachersKnown = true;
                teacherAssignments = currentTeachers;
            }
        }

        return _freeze({
            institutionId: institutionId,
            year: year,
            headmasterKnown: headmasterKnown,
            headmaster: headmasterKnown && headmaster ? _freeze(headmaster) : null,
            teachersKnown: teachersKnown,
            teachers: Object.freeze(teachersKnown
                ? teacherAssignments.map(function (item) { return _freeze(item); })
                : []),
            reason: null
        });
    }

    function getHeadmasterHistory(institutionId) {
        var inst = _getEducationState().getInstitution(institutionId);
        if (!inst) return [];

        var types = window.HISTORY_EVENT_TYPES;
        var events = Array.isArray(inst.history) ? inst.history.filter(function (event) {
            return event && event.entityId && types &&
                (event.type === types.HEADMASTER_APPOINTED ||
                    event.type === types.HEADMASTER_ENDED) &&
                event.year !== undefined && event.year !== null &&
                Number.isInteger(Number(event.year));
        }) : [];

        if (events.some(function (event) {
            return event.type === types.HEADMASTER_APPOINTED;
        })) {
            events.sort(function (a, b) {
                var yearDiff = Number(a.year) - Number(b.year);
                if (yearDiff !== 0) return yearDiff;
                var timestampDiff = (Number(a.timestamp) || 0) - (Number(b.timestamp) || 0);
                return timestampDiff;
            });

            var terms = [];
            for (var i = 0; i < events.length; i++) {
                var event = events[i];
                if (event.type === types.HEADMASTER_APPOINTED) {
                    terms.push({
                        characterId: event.entityId || null,
                        name: event.entityName || null,
                        title: event.metadata && event.metadata.title
                            ? event.metadata.title : 'Headmaster',
                        startYear: Number(event.year),
                        endYear: null,
                        reason: ''
                    });
                } else {
                    for (var j = terms.length - 1; j >= 0; j--) {
                        if (terms[j].characterId === event.entityId &&
                            terms[j].endYear === null &&
                            terms[j].startYear <= Number(event.year)) {
                            terms[j].endYear = Number(event.year);
                            terms[j].reason = event.reason || '';
                            break;
                        }
                    }
                }
            }

            if (Array.isArray(inst.headmasterHistory)) {
                for (var legacyIndex = 0; legacyIndex < inst.headmasterHistory.length; legacyIndex++) {
                    var legacyTerm = inst.headmasterHistory[legacyIndex];
                    if (!legacyTerm || !legacyTerm.characterId ||
                        legacyTerm.startYear === undefined || legacyTerm.startYear === null ||
                        !Number.isInteger(Number(legacyTerm.startYear))) continue;
                    var represented = terms.some(function (term) {
                        return term.characterId === legacyTerm.characterId &&
                            term.startYear === Number(legacyTerm.startYear);
                    });
                    if (represented) continue;
                    terms.push({
                        characterId: legacyTerm.characterId,
                        name: legacyTerm.name || null,
                        title: legacyTerm.title || 'Headmaster',
                        startYear: Number(legacyTerm.startYear),
                        endYear: legacyTerm.endYear !== undefined && legacyTerm.endYear !== null &&
                            Number.isInteger(Number(legacyTerm.endYear)) &&
                            Number(legacyTerm.endYear) >= Number(legacyTerm.startYear)
                            ? Number(legacyTerm.endYear) : null,
                        reason: legacyTerm.reason || ''
                    });
                }
            }

            terms.sort(function (a, b) {
                return b.startYear - a.startYear;
            });
            return terms.map(function (term) { return _freeze(term); });
        }

        // Compatibility fallback for legacy records that predate the
        // institution event ledger.
        if (!Array.isArray(inst.headmasterHistory)) return [];
        var legacyHistory = inst.headmasterHistory.slice();
        legacyHistory.sort(function(a, b) {
            return (b.startYear || 0) - (a.startYear || 0);
        });

        return legacyHistory.map(function(h) {
            return _freeze({
                characterId: h.characterId || null,
                name: h.name || null,
                title: h.title || 'Headmaster',
                startYear: (h.startYear !== undefined) ? h.startYear : null,
                endYear: (h.endYear !== undefined) ? h.endYear : null,
                reason: h.reason || ''
            });
        });
    }

    // =====================================================================
    // Statistics
    // =====================================================================

    function getInstitutionStatistics(institutionId) {
        var inst = _getEducationState().getInstitution(institutionId);
        if (!inst) return null;

        var summary = _institutionSummary(inst);

        var enrollmentByYear = {};
        if (inst.students) {
            for (var i = 0; i < inst.students.length; i++) {
                var y = (inst.students[i].enrollmentYear !== undefined)
                    ? String(inst.students[i].enrollmentYear)
                    : 'unknown';
                enrollmentByYear[y] = (enrollmentByYear[y] || 0) + 1;
            }
        }

        var graduatesByYear = {};
        if (inst.graduates) {
            for (var i = 0; i < inst.graduates.length; i++) {
                var y = (inst.graduates[i].graduationYear !== undefined)
                    ? String(inst.graduates[i].graduationYear)
                    : 'unknown';
                graduatesByYear[y] = (graduatesByYear[y] || 0) + 1;
            }
        }

        return _freeze({
            institutionId: inst.id,
            institutionName: inst.name,
            currentStudentCount: summary.currentStudentCount,
            teacherCount: summary.teacherCount,
            graduateCount: summary.graduateCount,
            capacity: summary.maxStudents,
            utilization: summary.utilization,
            reputation: summary.reputation,
            foundedYear: summary.foundedYear,
            enrollmentByYear: Object.freeze(enrollmentByYear),
            graduatesByYear: Object.freeze(graduatesByYear),
            isSpecialized: summary.isSpecialized,
            specializationCategory: summary.specializationCategory,
            taughtRoles: Object.freeze((inst.taughtRoles || []).slice()),
            curriculumCount: summary.curriculumCount,
            educationBudget: _getEducationBudget(inst.locationId),
            isReligiousSchool: summary.isReligiousSchool,
            religionId: summary.religionId,
            religionName: summary.religionName
        });
    }

    function getLocationEducationSummary(locationId, includeChildren) {
        var place = _getPlaceById(locationId);
        if (!place) return null;

        var institutions = getInstitutionsInRegion(locationId, includeChildren);

        var currentStudents = 0;
        var totalStudentRecords = 0;
        var totalTeachers = 0;
        var totalGraduates = 0;
        var totalCapacity = 0;
        var totalReputation = 0;
        var religiousSchools = 0;

        for (var i = 0; i < institutions.length; i++) {
            var s = institutions[i];
            currentStudents += s.currentStudentCount;
            totalStudentRecords += s.currentStudentCount + s.graduateCount;
            totalTeachers += s.teacherCount;
            totalGraduates += s.graduateCount;
            totalCapacity += s.maxStudents;
            totalReputation += s.reputation;
            if (s.isReligiousSchool) religiousSchools++;
        }

        var count = institutions.length;

        return _freeze({
            locationId: locationId,
            locationName: place.displayName,
            institutionCount: count,
            currentStudents: currentStudents,
            totalStudentRecords: totalStudentRecords,
            totalTeachers: totalTeachers,
            totalGraduates: totalGraduates,
            totalCapacity: totalCapacity,
            averageReputation: count > 0
                ? Math.round(totalReputation / count)
                : 0,
            capacityUsed: totalCapacity > 0
                ? Math.round((currentStudents / totalCapacity) * 100)
                : 0,
            religiousSchools: religiousSchools,
            institutions: Object.freeze(institutions.slice()),
            educationBudget: _getEducationBudget(locationId)
        });
    }

    // =====================================================================
    // Graduation readiness
    // =====================================================================
    //
    // Reads through the public EducationState.getInstitution (clone), not the
    // commands-only _getInstitutionCanonical escape hatch. The clone is deep
    // enough for the student records this function needs.

    function getStudentsReadyForGraduation(institutionId, year) {
        var inst = _getEducationState().getInstitution(institutionId);
        if (!inst || !inst.students) return [];

        var currentYear = (year !== undefined) ? year : _getCurrentYear();
        var out = [];

        for (var i = 0; i < inst.students.length; i++) {
            var rec = inst.students[i];
            if (rec.graduated) continue;

            var student = _getCharacterById(rec.studentId);
            if (!student || student.isDeceased) continue;

            var proficiencyByKey = {};
            if (student.subjectProgress) {
                for (var key in student.subjectProgress) {
                    if (Object.prototype.hasOwnProperty.call(
                        student.subjectProgress, key
                    )) {
                        proficiencyByKey[key] =
                            student.subjectProgress[key].level || 0;
                    }
                }
            }

            var yearsEnrolled = currentYear - rec.enrollmentYear;

            var degree = null;
            if (rec.degreeId && Array.isArray(inst.degrees)) {
                degree = inst.degrees.filter(function (item) { return item.id === rec.degreeId; })[0] || null;
            }
            var degreeCurriculum = [];
            if (degree && Array.isArray(degree.years)) {
                degree.years.forEach(function (yearRecord) {
                    if (yearRecord && Array.isArray(yearRecord.disciplines)) {
                        degreeCurriculum = degreeCurriculum.concat(yearRecord.disciplines);
                    }
                });
            }
            var rawDegreeEntryYear = degree ? Number(rec.degreeEntryYear) : null;
            // Older degree-edit records could contain a calendar enrolment
            // year here. Treat invalid legacy entry years conservatively as
            // Year 1 so they cannot reduce the required credits to zero.
            var degreeEntryYear = degree
                ? (Number.isInteger(rawDegreeEntryYear) && rawDegreeEntryYear >= 1 &&
                    rawDegreeEntryYear <= degree.durationYears ? rawDegreeEntryYear : 1)
                : null;
            var currentDegreeYear = degree
                ? Number(rec.degreeYear || degreeEntryYear) : null;
            var requiredCredits = degree ? degree.years.reduce(function (sum, yearPlan) {
                if (yearPlan.year < degreeEntryYear) return sum;
                return sum + (yearPlan.disciplines || []).reduce(function (credits, item) {
                    return credits + (item.classType === 'optional' ? 0 : Number(item.credits || 0));
                }, 0);
            }, 0) : 0;
            var ready;
            if (degree) {
                ready = RULES.isDegreeGraduationEligible({
                    degreeYear: currentDegreeYear,
                    durationYears: degree.durationYears,
                    earnedCredits: Number(rec.earnedCredits || 0),
                    requiredCredits: requiredCredits
                });
            } else {
                ready = RULES.isGraduationEligible({
                    yearsEnrolled: yearsEnrolled,
                    requiredYears: inst.requiredYears,
                    curriculum: inst.curriculum || [],
                    proficiencyByKey: proficiencyByKey
                });
            }

            if (ready.eligible) {
                out.push(_freeze({
                    studentId: student.id,
                    studentName: _formatName(student),
                    institutionId: inst.id,
                    institutionName: inst.name,
                    yearsEnrolled: yearsEnrolled,
                    taughtRoles: Object.freeze(degree ? [] : (inst.taughtRoles || []).slice()),
                    degreeId: degree ? degree.id : null,
                    degreeName: degree ? degree.name : null,
                    qualificationTitle: degree ? degree.qualificationTitle : null,
                    degreeYear: degree ? currentDegreeYear : null,
                    degreeDurationYears: degree ? degree.durationYears : null,
                    earnedCredits: degree ? Number(rec.earnedCredits || 0) : null,
                    requiredCredits: degree ? requiredCredits : null
                }));
            }
        }

        return out;
    }

    // =====================================================================
    // Institutions needing teachers
    // =====================================================================

    function getInstitutionsNeedingTeachers(maxReputation, minStudents) {
        if (maxReputation === undefined) maxReputation = 70;
        if (minStudents === undefined) minStudents = 0;

        var all = _getEducationState().getAllInstitutions();
        var out = [];

        for (var i = 0; i < all.length; i++) {
            var inst = all[i];
            if (inst.status === 'demolished') continue;

            var rep = (inst.reputation !== undefined) ? inst.reputation : 50;
            if (rep > maxReputation) continue;

            var studentCount = _currentStudentCount(inst);
            if (minStudents > 0 && studentCount < minStudents) continue;

            var subjectsTaught = {};
            if (inst.teachers) {
                for (var j = 0; j < inst.teachers.length; j++) {
                    subjectsTaught[inst.teachers[j].subjectId] = true;
                }
            }

            var curriculum = inst.curriculum || [];
            var missing = [];
            for (var j = 0; j < curriculum.length; j++) {
                if (!subjectsTaught[curriculum[j].id]) {
                    missing.push(curriculum[j]);
                }
            }

            if (missing.length > 0) {
                out.push(_freeze({
                    institutionId: inst.id,
                    institutionName: inst.name,
                    missingSubjects: Object.freeze(missing.map(function(m) {
                        return _freeze({
                            id: m.id,
                            name: m.name,
                            type: m.type
                        });
                    })),
                    teacherCount: inst.teachers ? inst.teachers.length : 0,
                    studentCount: studentCount,
                    teacherStudentRatio:
                        studentCount / Math.max(
                            1,
                            inst.teachers ? inst.teachers.length : 0
                        ),
                    priority: Math.floor((100 - rep) / 10)
                }));
            }
        }

        out.sort(function(a, b) {
            if (b.priority !== a.priority) return b.priority - a.priority;
            return b.missingSubjects.length - a.missingSubjects.length;
        });

        return out;
    }

    // =====================================================================
    // Role queries
    // =====================================================================

    function getInstitutionsByRole(roleId) {
        if (!roleId) return [];
        return getInstitutions({ taughtRole: roleId });
    }

    function getInstitutionsBySpecializationCategory(categoryId) {
        if (!categoryId) return [];
        return getInstitutions({ specializationCategory: categoryId });
    }

    function getInstitutionsTeachingRoleCategory(categoryId) {
        if (!categoryId) return [];
        return getInstitutions({ roleCategory: categoryId });
    }

    function getTaughtRolesByInstitution(institutionId) {
        var inst = _getEducationState().getInstitution(institutionId);
        if (!inst || !inst.taughtRoles) return [];

        var out = [];
        for (var i = 0; i < inst.taughtRoles.length; i++) {
            var role = _getRoleById(inst.taughtRoles[i]);
            if (role) {
                out.push(_freeze({
                    id: role.id,
                    name: role.name,
                    category: role.category || null,
                    icon: role.icon || null
                }));
            }
        }
        return out;
    }

    function getAvailableRolesForInstitution(institutionId) {
        var inst = _getEducationState().getInstitution(institutionId);
        if (!inst || !inst.specializationCategory) return [];

        var all = _getAllRoles();
        var out = [];
        for (var i = 0; i < all.length; i++) {
            if (all[i].category === inst.specializationCategory) {
                out.push(_freeze({
                    id: all[i].id,
                    name: all[i].name,
                    category: all[i].category || null,
                    icon: all[i].icon || null
                }));
            }
        }
        return out;
    }

    // =====================================================================
    // Demographic / learning queries
    // =====================================================================
    //
    // _getSchoolAgeResidents uses _getCurrentLocation (world.js-backed) to
    // resolve each character's current place id. It compares the resolved
    // id against the caller's locationId. See LOCATION RESOLUTION in the
    // header.

    function _getSchoolAgeResidents(locationId, minAge, maxAge, options) {
        options = options || {};
        var place = _getPlaceById(locationId);
        if (!place) return [];

        var allChars = _getCharacters();
        var out = [];
        var servedLocationIds = {};
        servedLocationIds[locationId] = true;

        // Demographic summaries retain their historic settlement-descendant
        // scope. Enrolment can request exact-place matching instead.
        if (options.exactLocation !== true &&
            window.LocationQueries &&
            typeof window.LocationQueries.getPlaceChildren === 'function') {
            var descendants = window.LocationQueries.getPlaceChildren(locationId, true) || [];
            for (var d = 0; d < descendants.length; d++) {
                if (descendants[d] && descendants[d].id) {
                    servedLocationIds[descendants[d].id] = true;
                }
            }
        }

        for (var i = 0; i < allChars.length; i++) {
            var char = allChars[i];
            if (char.isDeceased && options.includeDeceased !== true) continue;

            var age = _calculateAge(
                char.birthYear,
                char.isDeceased === true,
                char.isDeceased === true ? char.deathYear : null
            );
            if (age === null) continue;
            if (minAge !== null && minAge !== undefined && age < minAge) continue;
            if (maxAge !== null && maxAge !== undefined && age > maxAge) continue;

            var charLocationId = _getCurrentLocation(char);
            if (options.includeAllLocations !== true &&
                !servedLocationIds[charLocationId]) continue;
            if (options.exactLocation === true &&
                options.includeAllLocations !== true &&
                charLocationId !== locationId) continue;

            out.push({ character: char, age: age, locationId: charLocationId });
        }
        return out;
    }

    function getLiteracyRate(locationId, minAge) {
        if (minAge === undefined) minAge = 7;
        var residents = _getSchoolAgeResidents(locationId, minAge, 200);
        if (residents.length === 0) return 0;

        var literate = 0;
        for (var i = 0; i < residents.length; i++) {
            var c = residents[i].character;
            if (!c.subjectProgress || !c.subjectProgress.literacy) continue;
            if (RULES.isLiterateAtLevel(c.subjectProgress.literacy.level || 0)) {
                literate++;
            }
        }

        return Math.round((literate / residents.length) * 100);
    }

    function getSchoolAgePopulation(locationId, minAge, maxAge) {
        if (minAge === undefined) minAge = 7;
        if (maxAge === undefined) maxAge = 16;
        return _getSchoolAgeResidents(locationId, minAge, maxAge).length;
    }

    function getEligibleStudents(locationId, minAge, maxAge, institutionId, options) {
        if (minAge === undefined) minAge = 7;
        if (maxAge === undefined) maxAge = 16;
        options = options || {};

        var residents = _getSchoolAgeResidents(
            locationId,
            options.allAges === true ? null : minAge,
            options.allAges === true ? null : maxAge,
            {
                exactLocation: true,
                includeAllLocations: options.includeAllLocations === true,
                includeDeceased: options.includeDeceased === true
            }
        );

        var enrolledIds = {};
        var allInstitutions = _getEducationState().getAllInstitutions();
        for (var i = 0; i < allInstitutions.length; i++) {
            var inst = allInstitutions[i];
            if (!inst.students) continue;
            for (var j = 0; j < inst.students.length; j++) {
                if (!inst.students[j].graduated) {
                    enrolledIds[inst.students[j].studentId] = true;
                }
            }
        }

        var out = [];
        for (var i = 0; i < residents.length; i++) {
            var c = residents[i].character;
            if (enrolledIds[c.id]) continue;

            var literacy = (c.subjectProgress && c.subjectProgress.literacy)
                ? (c.subjectProgress.literacy.level || 0)
                : 0;

            out.push(_freeze({
                characterId: c.id,
                characterName: _formatName(c),
                gender: c.gender || null,
                age: residents[i].age,
                locationId: residents[i].locationId,
                locationName: (function () {
                    var p = residents[i].locationId
                        ? _getPlaceById(residents[i].locationId) : null;
                    return p ? (p.displayName || p.name || 'Unknown') : 'Unknown';
                })(),
                isLiterate: RULES.isLiterateAtLevel(literacy),
                educationLevel: RULES.getEducationLevelForLiteracy(literacy)
            }));
        }

        out.sort(function(a, b) { return a.age - b.age; });
        return out;
    }

    function getStudentDemand(locationId) {
        var schoolAgePop = getSchoolAgePopulation(locationId);

        var institutions = getInstitutionsInRegion(locationId, false);
        var totalCapacity = 0;
        for (var i = 0; i < institutions.length; i++) {
            totalCapacity += institutions[i].maxStudents;
        }

        var gap = Math.max(0, schoolAgePop - totalCapacity);
        var coverageRatio = schoolAgePop > 0
            ? Math.min(100, Math.round((totalCapacity / schoolAgePop) * 100))
            : 0;

        return _freeze({
            schoolAgePopulation: schoolAgePop,
            totalCapacity: totalCapacity,
            gap: gap,
            coverageRatio: coverageRatio,
            needsMoreSchools: schoolAgePop > totalCapacity
        });
    }

    // =====================================================================
    // Planning / recommendation queries
    // =====================================================================

    function getEducationHealthScore(locationId) {
        var summary = getLocationEducationSummary(locationId, true);
        if (!summary) return null;

        var population = _getLocationPopulationCount(locationId);
        var schoolAgePopulation = Math.round(population * 0.15);

        var score = 0;
        var maxScore = 100;

        var coverageRatio = schoolAgePopulation > 0
            ? Math.min(100, Math.round(
                (summary.totalCapacity / schoolAgePopulation) * 100
            ))
            : 0;
        score += (coverageRatio / 100) * 40;

        var qualityScore = Math.min(100, summary.averageReputation * 0.6);
        score += (qualityScore / 100) * 30;

        var teacherStudentRatio = summary.currentStudents > 0
            ? Math.min(100, Math.round(
                (summary.totalTeachers / summary.currentStudents) * 100
            ))
            : 0;
        score += (teacherStudentRatio / 100) * 30;

        score = Math.min(maxScore, Math.round(score));

        var recommendation;
        if (score >= 80) {
            recommendation = 'Excellent education infrastructure';
        } else if (score >= 60) {
            recommendation = 'Good education, room for improvement';
        } else if (score >= 40) {
            recommendation = 'Adequate education, needs attention';
        } else if (score >= 20) {
            recommendation = 'Poor education, significant improvements needed';
        } else {
            recommendation = 'Critical education crisis';
        }

        return _freeze({
            score: score,
            coverageRatio: coverageRatio,
            averageReputation: summary.averageReputation,
            teacherStudentRatio: teacherStudentRatio,
            schoolAgePopulation: schoolAgePopulation,
            totalCapacity: summary.totalCapacity,
            institutionCount: summary.institutionCount,
            recommendation: recommendation,
            needsMoreSchools: coverageRatio < 50 && schoolAgePopulation > 0,
            educationBudget: _getEducationBudget(locationId),
            religiousSchools: summary.religiousSchools
        });
    }

    function recommendNewSchoolLocations(minSchoolAgePop) {
        if (minSchoolAgePop === undefined) minSchoolAgePop = 50;

        var places = _getPlaces();
        var out = [];

        for (var i = 0; i < places.length; i++) {
            var place = places[i];
            var population = _getLocationPopulationCount(place.id);
            var schoolAgePop = Math.round(population * 0.15);
            if (schoolAgePop < minSchoolAgePop) continue;

            var health = getEducationHealthScore(place.id);
            if (!health || !health.needsMoreSchools) continue;

            var existingInstitutions =
                getInstitutionsInRegion(place.id, false).length;

            out.push(_freeze({
                locationId: place.id,
                locationName: place.displayName,
                population: population,
                schoolAgePopulation: schoolAgePop,
                existingInstitutions: existingInstitutions,
                deficit: Math.max(0, schoolAgePop - health.totalCapacity),
                priority: Math.min(100, Math.round(
                    (health.coverageRatio < 30 ? 80 : 50) + (schoolAgePop / 100)
                )),
                healthScore: health.score,
                coverageRatio: health.coverageRatio,
                educationBudget: _getEducationBudget(place.id),
                religiousSchools: health.religiousSchools
            }));
        }

        out.sort(function(a, b) {
            if (b.priority !== a.priority) return b.priority - a.priority;
            return b.deficit - a.deficit;
        });

        return out.slice(0, 20);
    }

    function getEducationDemandBySettlement(locationId, options) {
        options = options || {};
        var includeProjections = options.includeProjections !== false;
        var projectionYears = options.projectionYears || 5;
        var religionFilter = options.religionId || null;

        var place = _getPlaceById(locationId);
        if (!place) return null;

        var locationIds = _getAllSubLocationIds(locationId);
        var locationIdSet = {};
        for (var i = 0; i < locationIds.length; i++) {
            locationIdSet[locationIds[i]] = true;
        }

        var all = _getEducationState().getAllInstitutions();
        var institutions = [];
        for (var i = 0; i < all.length; i++) {
            var inst = all[i];
            if (!inst.locationId || !locationIdSet[inst.locationId]) continue;
            if (religionFilter && inst.religionId !== religionFilter) continue;
            institutions.push(_institutionSummary(inst));
        }

        var totalCapacity = 0;
        var totalStudents = 0;
        var totalTeachers = 0;
        var byType = {};
        var religiousInstitutions = 0;

        for (var i = 0; i < institutions.length; i++) {
            var s = institutions[i];
            totalCapacity += s.maxStudents;
            totalStudents += s.currentStudentCount;
            totalTeachers += s.teacherCount;
            var t = s.typeName || 'unknown';
            byType[t] = (byType[t] || 0) + 1;
            if (s.isReligiousSchool) religiousInstitutions++;
        }

        var schoolAgePopulation = getSchoolAgePopulation(locationId, 7, 16);
        var population = _getLocationPopulationCount(locationId);
        var growthRate = 0.02;

        var growthData = [
            {
                year: _getCurrentYear() - 10,
                population: Math.round(population * 0.82)
            },
            {
                year: _getCurrentYear() - 5,
                population: Math.round(population * 0.91)
            },
            {
                year: _getCurrentYear(),
                population: population
            }
        ];

        var currentCoverage = schoolAgePopulation > 0
            ? Math.min(100, Math.round(
                (totalCapacity / schoolAgePopulation) * 100
            ))
            : 0;
        var currentGap = Math.max(0, schoolAgePopulation - totalCapacity);
        var studentTeacherRatio = totalTeachers > 0
            ? Math.round((totalStudents / totalTeachers) * 10) / 10
            : 0;

        var projections = [];
        if (includeProjections) {
            for (var i = 1; i <= projectionYears; i++) {
                var year = _getCurrentYear() + i;
                var projectedPop = Math.round(
                    population * Math.pow(1 + growthRate, i)
                );
                var projectedSchoolAge = Math.round(
                    schoolAgePopulation * Math.pow(1 + growthRate, i)
                );
                var projectedGap =
                    Math.max(0, projectedSchoolAge - totalCapacity);
                var projectedCoverage = projectedSchoolAge > 0
                    ? Math.min(100, Math.round(
                        (totalCapacity / projectedSchoolAge) * 100
                    ))
                    : 0;
                var teachersNeeded = studentTeacherRatio > 0
                    ? Math.ceil(projectedSchoolAge / studentTeacherRatio)
                    : 0;
                projections.push(_freeze({
                    year: year,
                    population: projectedPop,
                    schoolAgePopulation: projectedSchoolAge,
                    capacity: totalCapacity,
                    gap: projectedGap,
                    coverage: projectedCoverage,
                    teachersNeeded: teachersNeeded,
                    additionalTeachersNeeded: Math.max(
                        0,
                        teachersNeeded - totalTeachers
                    ),
                    newSchoolsNeeded: Math.ceil(projectedGap / 50)
                }));
            }
        }

        var recommendations = [];
        if (currentGap > 0) {
            var schoolsNeeded = Math.ceil(currentGap / 50);
            recommendations.push(_freeze({
                type: 'capacity',
                message: 'Need ' + schoolsNeeded + ' new school(s) to ' +
                    'accommodate ' + currentGap + ' more students',
                priority: currentGap > 100 ? 'high' : 'medium'
            }));
        }
        if (studentTeacherRatio > 25) {
            recommendations.push(_freeze({
                type: 'teachers',
                message: 'Student-teacher ratio is ' + studentTeacherRatio +
                    ':1 (recommended < 20:1)',
                priority: studentTeacherRatio > 30 ? 'high' : 'medium'
            }));
        }
        if (institutions.length === 0 && schoolAgePopulation > 0) {
            recommendations.push(_freeze({
                type: 'infrastructure',
                message: 'No schools in this settlement',
                priority: 'critical'
            }));
        }

        return _freeze({
            settlementId: locationId,
            settlementName: place.displayName,
            population: population,
            schoolAgePopulation: schoolAgePopulation,
            totalInstitutions: institutions.length,
            totalCapacity: totalCapacity,
            totalStudents: totalStudents,
            totalTeachers: totalTeachers,
            currentCoverage: currentCoverage,
            currentGap: currentGap,
            studentTeacherRatio: studentTeacherRatio,
            byType: Object.freeze(byType),
            growthRate: growthRate,
            growthData: Object.freeze(growthData),
            projections: Object.freeze(projections),
            recommendations: Object.freeze(recommendations),
            needsMoreSchools: currentGap > 0,
            needsMoreTeachers: studentTeacherRatio > 25,
            educationBudget: _getEducationBudget(locationId),
            religiousInstitutions: religiousInstitutions
        });
    }

    function getStudentDensityBySettlement(locationId, options) {
        options = options || {};
        var byAgeGroup = options.byAgeGroup !== false;
        var byGender = options.byGender !== false;
        var bySchool = options.bySchool !== false;
        var religionFilter = options.religionId || null;

        var place = _getPlaceById(locationId);
        if (!place) return null;

        var locationIds = _getAllSubLocationIds(locationId);
        var locationIdSet = {};
        for (var i = 0; i < locationIds.length; i++) {
            locationIdSet[locationIds[i]] = true;
        }

        var all = _getEducationState().getAllInstitutions();
        var institutions = [];
        for (var i = 0; i < all.length; i++) {
            var inst = all[i];
            if (!inst.locationId || !locationIdSet[inst.locationId]) continue;
            if (religionFilter && inst.religionId !== religionFilter) continue;
            institutions.push(inst);
        }

        var totalCapacity = 0;
        var allStudents = [];

        for (var i = 0; i < institutions.length; i++) {
            var inst = institutions[i];
            totalCapacity += inst.maxStudents || 0;

            if (!inst.students) continue;
            for (var j = 0; j < inst.students.length; j++) {
                var record = inst.students[j];
                if (record.graduated) continue;

                var char = _getCharacterById(record.studentId);
                if (!char) continue;

                allStudents.push({
                    id: char.id,
                    name: char.name,
                    surname: char.surname || '',
                    gender: char.gender || 'unknown',
                    birthYear: char.birthYear,
                    age: _calculateAge(char.birthYear, false, null),
                    institutionId: inst.id,
                    institutionName: inst.name,
                    enrollmentYear: record.enrollmentYear
                });
            }
        }

        var population = _getLocationPopulationCount(locationId);
        var studentDensity = population > 0
            ? Math.round((allStudents.length / population) * 1000) / 10
            : 0;
        var capacityUtilization = totalCapacity > 0
            ? Math.round((allStudents.length / totalCapacity) * 100)
            : 0;

        var result = {
            settlementId: locationId,
            settlementName: place.displayName,
            totalStudents: allStudents.length,
            totalCapacity: totalCapacity,
            capacityUtilization: capacityUtilization,
            studentDensity: studentDensity,
            byInstitution: [],
            byAgeGroup: {},
            byGender: { male: 0, female: 0, unknown: 0 },
            studentList: [],
            educationBudget: _getEducationBudget(locationId)
        };

        if (bySchool) {
            for (var i = 0; i < institutions.length; i++) {
                var inst = institutions[i];
                var count = 0;
                if (inst.students) {
                    for (var j = 0; j < inst.students.length; j++) {
                        if (!inst.students[j].graduated) count++;
                    }
                }
                result.byInstitution.push(_freeze({
                    id: inst.id,
                    name: inst.name,
                    studentCount: count,
                    capacity: inst.maxStudents || 0,
                    utilization: inst.maxStudents
                        ? Math.round((count / inst.maxStudents) * 100)
                        : 0,
                    isReligious: inst.isReligiousSchool === true,
                    religionName: inst.religionName || null
                }));
            }
        }

        if (byAgeGroup) {
            var ageGroups = {
                '5-10':  { min: 5,  max: 11, count: 0 },
                '11-15': { min: 11, max: 16, count: 0 },
                '16-18': { min: 16, max: 19, count: 0 },
                '19-24': { min: 19, max: 25, count: 0 },
                '25+':   { min: 25, max: 999, count: 0 }
            };

            for (var i = 0; i < allStudents.length; i++) {
                var age = allStudents[i].age;
                if (age === null || age === undefined) continue;
                for (var key in ageGroups) {
                    if (!Object.prototype.hasOwnProperty.call(ageGroups, key)) continue;
                    var g = ageGroups[key];
                    if (age >= g.min && age < g.max) {
                        g.count++;
                        break;
                    }
                }
            }

            for (var key in ageGroups) {
                if (!Object.prototype.hasOwnProperty.call(ageGroups, key)) continue;
                result.byAgeGroup[key] = ageGroups[key].count;
            }
        }

        if (byGender) {
            for (var i = 0; i < allStudents.length; i++) {
                var g = allStudents[i].gender || 'unknown';
                if (result.byGender[g] === undefined) {
                    result.byGender.unknown++;
                } else {
                    result.byGender[g]++;
                }
            }
        }

        result.studentList = allStudents.slice(0, 50);

        return _freeze(result);
    }

    // =====================================================================
    // Exports
    // =====================================================================

    window.EducationQueries = {
        getInstitutions: getInstitutions,
        getInstitution: getInstitution,
        getInstitutionDetails: getInstitutionDetails,
        getInstitutionsInRegion: getInstitutionsInRegion,

        getReligiousInstitutions: getReligiousInstitutions,
        getInstitutionsByReligion: getInstitutionsByReligion,
        getReligiousInstitutionsByLocation: getReligiousInstitutionsByLocation,

        getInstitutionStudents: getInstitutionStudents,
        getInstitutionGraduates: getInstitutionGraduates,
        getInstitutionWithdrawals: getInstitutionWithdrawals,
        getStudentProgressionAtYear: getStudentProgressionAtYear,
        getInstitutionTeachers: getInstitutionTeachers,
        getStudentInstitutions: getStudentInstitutions,
        getStudentInstitutionsAtYear: getStudentInstitutionsAtYear,
        isStudentEnrolled: isStudentEnrolled,

        getHeadmaster: getHeadmaster,
        getHeadmasterHistory: getHeadmasterHistory,
        getInstitutionLeadershipAtYear: getInstitutionLeadershipAtYear,

        getInstitutionStatistics: getInstitutionStatistics,
        getLocationEducationSummary: getLocationEducationSummary,

        getStudentsReadyForGraduation: getStudentsReadyForGraduation,
        getInstitutionsNeedingTeachers: getInstitutionsNeedingTeachers,

        getInstitutionsByRole: getInstitutionsByRole,
        getInstitutionsBySpecializationCategory: getInstitutionsBySpecializationCategory,
        getInstitutionsTeachingRoleCategory: getInstitutionsTeachingRoleCategory,
        getTaughtRolesByInstitution: getTaughtRolesByInstitution,
        getAvailableRolesForInstitution: getAvailableRolesForInstitution,

        getLiteracyRate: getLiteracyRate,
        getSchoolAgePopulation: getSchoolAgePopulation,
        getEligibleStudents: getEligibleStudents,
        getStudentDemand: getStudentDemand,

        getEducationHealthScore: getEducationHealthScore,
        recommendNewSchoolLocations: recommendNewSchoolLocations,
        getEducationDemandBySettlement: getEducationDemandBySettlement,
        getStudentDensityBySettlement: getStudentDensityBySettlement
    };

    if (typeof module !== 'undefined' && module.exports) {
        module.exports = window.EducationQueries;
    }
})();
