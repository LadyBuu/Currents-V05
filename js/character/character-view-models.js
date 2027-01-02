// js/character/character-view-models.js
/**
 * =============================================================================
 * STILL WATERS - CHARACTER VIEW MODELS (js/character/character-view-models.js)
 * =============================================================================
 *
 * LOCATION: js/character/character-view-models.js
 *
 * REFACTOR HISTORY:
 *   Current revision:
 *     - _buildIdentityBlock: removed the fallback calls to
 *       ReligionQueries.getReligion and CultureQueries.getCultureById.
 *       Those calls cycle back into CharacterQueries.getCharacterSummary,
 *       which re-enters buildIdentityModel, which re-enters
 *       _buildIdentityBlock, blowing the stack. The Identity tab now
 *       reads religionName / cultureName ONLY from the summary
 *       projection. If the projection does not carry them, the fields
 *       are null and the tab renders the raw ids — no recursion.
 *
 *     - _enrichFamilyMember: age is computed from birthYear at the
 *       current year (or the death year, for the deceased), not from
 *       summary.age. Prior revisions read summary.age directly, which
 *       drifts and is unreliable for deceased characters.
 *
 *     - _buildChildGroups: children are bucketed by their adoption
 *       metadata type. Foster children only in foster, wards only in
 *       guardianship, adopted only in adopted. Biological children
 *       never appear in any adoption bucket. Prior revisions bucketed
 *       every legal child as "adopted", causing foster children and
 *       wards to appear under both Adopted and their real bucket.
 *
 *     - _resolveBirthplaceBlock: falls back to the raw birthplaceId if
 *       the place lookup fails, so the birthplace field never blanks.
 *
 *     - _enrichRomance: passes through affair metadata from the
 *       RomanceQueries projection.
 *
 *     - buildRomanceModel: exposes a dedicated `affairs` array by
 *       filtering `model.current` for isAffair === true.
 * =============================================================================
 */

(function () {
    'use strict';

    function _requireDeps() {
        var required = [
            'CharacterState',
            'CharacterQueries',
            'CharacterCommands',
            'FamilyQueries',
            'ChildrenQueries',
            'MortalityQueries',
            'RomanceQueries',
            'FriendshipQueries',
            'AffairQueries',
            'RelationshipUI',
            'escapeHtml',
            'Icons'
        ];
        var missing = [];
        for (var i = 0; i < required.length; i++) {
            if (typeof window[required[i]] === 'undefined') {
                missing.push(required[i]);
            }
        }
        if (missing.length > 0) {
            throw new Error(
                'character-view-models.js: missing required dependencies: ' +
                missing.join(', ')
            );
        }
    }
    _requireDeps();

    var CQ  = window.CharacterQueries;
    var CC  = window.CharacterCommands;
    var MQ  = window.MortalityQueries;
    var FQ  = window.FamilyQueries;
    var ChQ = window.ChildrenQueries;
    var RQm = window.RomanceQueries;
    var FrQ = window.FriendshipQueries;
    var AQ  = window.AffairQueries;
    var RUI = window.RelationshipUI;

    function _isMissing(v) {
        return v === undefined || v === null;
    }

    // Keep identity projection independent of the page-level formatting
    // globals. The formatter is shared by many legacy modules and can be
    // replaced at runtime; calling it here allowed an unrelated global
    // override to break the entire Name & Title section.
    function _genderLabel(gender) {
        switch (gender) {
            case 'male': return 'Male';
            case 'female': return 'Female';
            case 'unknown': return 'Unknown';
            default: return 'Unknown';
        }
    }

    function _hasId(v) {
        return typeof v === 'string' && v.length > 0;
    }

    function _esc(v) {
        return window.escapeHtml(v);
    }

    function _icon(name) {
        if (window.Icons && window.Icons[name]) return window.Icons[name];
        return '';
    }

    function _genderIcon(gender) {
        if (typeof window.getGenderIcon === 'function') {
            return window.getGenderIcon(gender) || _icon('CIRCLE');
        }
        if (gender === 'male') return _icon('MALE');
        if (gender === 'female') return _icon('FEMALE');
        return _icon('GENDER_NEUTRAL');
    }

    function _sortByStartDesc(a, b) {
        var ay = typeof a.startYear === 'number' ? a.startYear : -Infinity;
        var by = typeof b.startYear === 'number' ? b.startYear : -Infinity;
        return by - ay;
    }

    function _sortByBirthYearAsc(a, b) {
        var ay = typeof a.birthYear === 'number' ? a.birthYear : Infinity;
        var by = typeof b.birthYear === 'number' ? b.birthYear : Infinity;
        return ay - by;
    }

    function _computeAgeFromBirthYear(birthYear, isDeceased, deathYear, currentYear) {
        if (typeof birthYear !== 'number') return null;
        var endYear;
        if (isDeceased === true && typeof deathYear === 'number') {
            endYear = deathYear;
        } else {
            endYear = (typeof currentYear === 'number') ? currentYear : new Date().getFullYear();
        }
        var age = endYear - birthYear;
        return age < 0 ? 0 : age;
    }

    function _getCurrentYear() {
        if (typeof window.getCurrentYear === 'function') {
            try {
                var y = window.getCurrentYear();
                if (typeof y === 'number' && isFinite(y)) return y;
            } catch (e) { /* fall through */ }
        }
        return null;
    }

    // =========================================================================
    // RESOLVERS
    // =========================================================================

    function resolveName(id) {
        if (!_hasId(id)) return '';
        var summary = CQ.getCharacterSummary(id);
        if (!summary) return id;
        if (typeof summary.fullName === 'string' && summary.fullName.length > 0) {
            return summary.fullName;
        }
        return summary.name || id;
    }

    function resolvePlaceName(placeId) {
        if (!_hasId(placeId)) return '';
        if (typeof window.getPlaceById === 'function') {
            var place;
            try { place = window.getPlaceById(placeId); }
            catch (e) { place = null; }
            if (place) {
                if (typeof place.displayName === 'string' && place.displayName.length > 0) {
                    return place.displayName;
                }
                if (typeof place.name === 'string' && place.name.length > 0) {
                    return place.name;
                }
            }
        }
        return placeId;
    }

    function resolveRankDisplay(rankId, referenceYear) {
        if (!_hasId(rankId)) return null;
        var rank;
        if (Number.isInteger(referenceYear) && referenceYear !== _getCurrentYear()) {
            if (!window.RankQueries || typeof window.RankQueries.getRankAtYear !== 'function') return null;
            try { rank = window.RankQueries.getRankAtYear(rankId, referenceYear); }
            catch (e) { return null; }
        } else {
            if (typeof window.getRankById !== 'function') return null;
            try { rank = window.getRankById(rankId); }
            catch (e) { return null; }
        }
        if (!rank || typeof rank !== 'object') return null;

        return {
            rankId: typeof rank.id === 'string' && rank.id.length > 0 ? rank.id : rankId,
            name: typeof rank.name === 'string' && rank.name.length > 0 ? rank.name : rankId,
            symbol: typeof rank.symbol === 'string' && rank.symbol.length > 0 ? rank.symbol : null,
            priority: (typeof rank.priority === 'number' && Number.isFinite(rank.priority))
                ? rank.priority : null,
            numbered: rank.numbered === true,
            numberingType: (rank.numberingType === 'reign'
                || rank.numberingType === 'ordinal'
                || rank.numberingType === 'roman')
                ? rank.numberingType : 'reign',
            numberingGroup: typeof rank.numberingGroup === 'string'
                ? rank.numberingGroup : 'global',
            allowsMultipleSpouses: rank.allowsMultipleSpouses === true
        };
    }

    function skillTierLabel(level) {
        if (typeof level !== 'number' || !Number.isFinite(level)) return 'Unknown';
        if (level >= 91) return 'Master';
        if (level >= 76) return 'Expert';
        if (level >= 51) return 'Journeyman';
        if (level >= 26) return 'Apprentice';
        if (level >= 1)  return 'Novice';
        return 'Untrained';
    }

    // =========================================================================
    // COMPACT ROW
    // =========================================================================

    function compactRow(targetId, detailText) {
        if (!_hasId(targetId)) return '';

        var summary;
        try { summary = CQ.getCharacterSummary(targetId); }
        catch (e) { summary = null; }
        if (!summary) return '';

        var rankDisplay = resolveRankDisplay(summary.rankId);
        var rankHtml = (rankDisplay && rankDisplay.symbol)
            ? '<span class="character-row__rank" title="' +
                _esc(rankDisplay.name) + '">' + _esc(rankDisplay.symbol) + '</span> '
            : '';

        var genderHtml = '<span class="character-row__gender">' +
            _genderIcon(summary.gender) + '</span> ';

        var name = (typeof summary.fullName === 'string' && summary.fullName.length > 0)
            ? summary.fullName
            : (summary.name || targetId);

        var deceasedMark = (summary.isDeceased === true)
            ? ' <span class="character-row__deceased-mark" title="Deceased">'
              + _esc('\u2020') + '</span>'
            : '';

        var ageText = (typeof summary.age === 'number' && summary.age >= 0)
            ? (summary.age + 'y')
            : '';

        var locationText = summary.locationId ? resolvePlaceName(summary.locationId) : '';

        var detailHtml = (_hasId(detailText))
            ? ' <span class="character-row__detail">' + _esc(detailText) + '</span>'
            : '';

        return '<div class="character-row" data-character-id="' + _esc(targetId) + '">' +
            rankHtml + genderHtml +
            '<a href="#" class="character-row__name" data-character-id="' +
                _esc(targetId) + '">' + _esc(name) + '</a>' +
            deceasedMark +
            (ageText ? ' <span class="character-row__age">(' + _esc(ageText) + ')</span>' : '') +
            (locationText ? ' <span class="character-row__location">' + _esc(locationText) + '</span>' : '') +
            detailHtml +
        '</div>';
    }

    function _safe(label, fn, errors) {
        try {
            return fn();
        } catch (e) {
            errors[label] = (e && e.message) ? e.message : 'unknown error';
            return null;
        }
    }

    // =========================================================================
    // IDENTITY
    // =========================================================================

    function _buildIdentityBlock(summary, errors) {
        return _safe('identity', function () {
            // Read ONLY from the summary projection. Do NOT re-query
            // ReligionQueries.getReligion or CultureQueries.getCultureById
            // — both cycle back into CharacterQueries.getCharacterSummary,
            // which re-enters buildIdentityModel and blows the stack.
            var religionName = (typeof summary.religionName === 'string'
                && summary.religionName.length > 0)
                ? summary.religionName : null;

            var cultureName = (typeof summary.cultureName === 'string'
                && summary.cultureName.length > 0)
                ? summary.cultureName : null;

            return {
                id: summary.id,
                firstName: summary.name || '',
                surname: summary.surname || '',
                fullName: summary.fullName || summary.name || '',
                surnameSource: _isMissing(summary.surnameSource)
                    ? null : summary.surnameSource,
                epithet: summary.epithet || '',
                gender: summary.gender || 'unknown',
                genderLabel: _genderLabel(summary.gender),
                traits: Array.isArray(summary.traits) ? summary.traits.slice() : [],
                religionId: summary.religionId || null,
                religionName: religionName,
                cultureId: summary.cultureId || null,
                cultureName: cultureName
            };
        }, errors);
    }

    function _buildSurnameHistoryBlock(summary, errors) {
        return _safe('surnameHistory', function () {
            var h = summary.surnameHistory;
            if (!h || typeof h !== 'object') {
                return { birthSurname: '', entries: [], lastUpdated: null };
            }
            var rawEntries = Array.isArray(h.entries) ? h.entries : [];
            var entries = [];
            for (var i = 0; i < rawEntries.length; i++) {
                var e = rawEntries[i];
                if (!e || typeof e !== 'object') continue;
                entries.push({
                    surname: typeof e.surname === 'string' ? e.surname : '',
                    year: _isMissing(e.year) ? null : e.year,
                    reason: typeof e.reason === 'string' ? e.reason : 'custom',
                    previousSurname: _isMissing(e.previousSurname) ? null : e.previousSurname,
                    spouseId: _isMissing(e.spouseId) ? null : e.spouseId,
                    notes: typeof e.notes === 'string' ? e.notes : ''
                });
            }
            return {
                birthSurname: typeof h.birthSurname === 'string' ? h.birthSurname : '',
                entries: entries,
                lastUpdated: _isMissing(h.lastUpdated) ? null : h.lastUpdated
            };
        }, errors);
    }

    function _buildReligionHistoryBlock(summary, errors) {
        return _safe('religionHistory', function () {
            var h = summary.religionHistory;
            if (!Array.isArray(h) || h.length === 0) {
                return { available: true, entries: [] };
            }
            if (typeof h[0] === 'string') {
                return {
                    available: false,
                    reason: 'religionHistory projection is not structured ' +
                            'in this build. The tab cannot display conversion details.',
                    entries: []
                };
            }
            var entries = [];
            for (var i = 0; i < h.length; i++) {
                var e = h[i];
                if (!e || typeof e !== 'object') continue;
                entries.push({
                    // Keep the canonical array position separate from the
                    // chronological display order. Command writers address
                    // history by its stored index, not its sorted position.
                    sourceIndex: i,
                    id: _isMissing(e.id) ? null : e.id,
                    year: _isMissing(e.year) ? null : e.year,
                    fromReligionId: _isMissing(e.fromReligionId) ? null : e.fromReligionId,
                    fromReligionName: _isMissing(e.fromReligionName) ? null : e.fromReligionName,
                    toReligionId: _isMissing(e.toReligionId) ? null : e.toReligionId,
                    toReligionName: _isMissing(e.toReligionName) ? null : e.toReligionName,
                    reason: _isMissing(e.reason) ? null : e.reason,
                    notes: typeof e.notes === 'string' ? e.notes : '',
                    inherited: e.inherited === true,
                    inheritedFrom: _isMissing(e.inheritedFrom) ? null : e.inheritedFrom
                });
            }
            entries.sort(function (a, b) {
                var ya = (typeof a.year === 'number') ? a.year : 0;
                var yb = (typeof b.year === 'number') ? b.year : 0;
                return ya - yb;
            });
            return { available: true, entries: entries };
        }, errors);
    }

    function _buildBirthBlock(summary, errors) {
        return _safe('birth', function () {
            var placeName = summary.birthplaceId ? resolvePlaceName(summary.birthplaceId) : null;
            return {
                year: _isMissing(summary.birthYear) ? null : summary.birthYear,
                placeId: summary.birthplaceId || null,
                placeName: placeName
            };
        }, errors);
    }

    function _buildDeathBlock(summary, characterId, errors) {
        return _safe('death', function () {
            if (summary.isDeceased !== true) {
                return {
                    isDeceased: false, year: null, cause: null, causeDetail: null,
                    notes: null, isMurder: false, killerId: null, killerName: null,
                    murderMotive: null, murderMethod: null,
                    isExecution: false, executionReason: null,
                    executionMethod: null, executionLocation: null
                };
            }
            var rec = null;
            try { rec = MQ.getDeathRecord(characterId); }
            catch (e) { rec = null; }
            var killerName = null;
            if (rec && _hasId(rec.killerId)) killerName = resolveName(rec.killerId);
            return {
                isDeceased: true,
                year: rec ? rec.deathYear : (summary.deathYear || null),
                cause: rec ? rec.deathCause : (summary.deathCause || null),
                causeDetail: rec ? rec.deathCauseDetail : (summary.deathCauseDetail || null),
                notes: rec ? rec.deathNotes : null,
                isMurder: !!(rec && rec.isMurder === true),
                killerId: rec ? rec.killerId : null,
                killerName: killerName,
                murderMotive: rec ? rec.murderMotive : null,
                murderMethod: rec ? rec.murderMethod : null,
                isExecution: !!(rec && rec.isExecution === true),
                executionReason: rec ? rec.executionReason : null,
                executionMethod: rec ? rec.executionMethod : null,
                executionLocation: rec ? rec.executionLocation : null
            };
        }, errors);
    }

    function _buildRanksBlock(characterId, errors) {
        return _safe('ranks', function () {
            var activeAssignment = CC.getActiveRank(characterId);
            var assignments = CC.getRankAssignments(characterId);
            function shape(a) {
                var rank = resolveRankDisplay(a.rankId);
                return {
                    rankId: a.rankId,
                    rankName: rank ? rank.name : a.rankId,
                    rankSymbol: rank ? rank.symbol : null,
                    customTitle: a.customTitle || null,
                    address: a.address || null,
                    number: a.number || null,
                    order: (typeof a.order === 'number') ? a.order : 999,
                    isActive: a.isActive === true,
                    isDeprecated: a.isDeprecated === true,
                    assignedYear: _isMissing(a.assignedYear) ? null : a.assignedYear,
                    notes: a.notes || '',
                    rankAvailable: rank !== null
                };
            }
            var active = activeAssignment ? shape(activeAssignment) : null;
            var current = [];
            var former = [];
            for (var i = 0; i < assignments.length; i++) {
                var a = assignments[i];
                if (!a) continue;
                var shaped = shape(a);
                if (a.isDeprecated === true) former.push(shaped);
                else current.push(shaped);
            }
            current.sort(function (x, y) { return x.order - y.order; });
            former.sort(function (x, y) { return (y.assignedYear || 0) - (x.assignedYear || 0); });
            return { active: active, current: current, former: former };
        }, errors);
    }

    function _buildAppearanceBlock(summary, errors) {
        return _safe('appearance', function () {
            var a = summary.appearance;
            if (!a || typeof a !== 'object') {
                return {
                    hairColor: '', eyeColor: '', skinTone: '', build: '',
                    height: '', distinguishingFeatures: '', tattoos: ''
                };
            }
            return {
                hairColor: typeof a.hairColor === 'string' ? a.hairColor : '',
                eyeColor: typeof a.eyeColor === 'string' ? a.eyeColor : '',
                skinTone: typeof a.skinTone === 'string' ? a.skinTone : '',
                build: typeof a.build === 'string' ? a.build : '',
                height: typeof a.height === 'string' ? a.height : '',
                distinguishingFeatures: typeof a.distinguishingFeatures === 'string'
                    ? a.distinguishingFeatures : '',
                tattoos: typeof a.tattoos === 'string' ? a.tattoos : ''
            };
        }, errors);
    }

    function buildIdentityModel(characterId) {
        if (!_hasId(characterId)) return null;
        var summary;
        try { summary = CQ.getCharacterSummary(characterId); }
        catch (e) { return null; }
        if (!summary) return null;
        var errors = {};
        return {
            characterId: characterId,
            identity:        _buildIdentityBlock(summary, errors),
            surnameHistory:  _buildSurnameHistoryBlock(summary, errors),
            religionHistory: _buildReligionHistoryBlock(summary, errors),
            birth:           _buildBirthBlock(summary, errors),
            death:           _buildDeathBlock(summary, characterId, errors),
            ranks:           _buildRanksBlock(characterId, errors),
            appearance:      _buildAppearanceBlock(summary, errors),
            notes:           typeof summary.notes === 'string' ? summary.notes : '',
            errors:          errors
        };
    }

    // =========================================================================
    // FRIENDSHIP
    // =========================================================================

    function _enrichFriend(friendProjection, subjectId, currentYear) {
        if (!friendProjection || !_hasId(friendProjection.friendId)) return null;
        var friendSummary = null;
        try {
            if (typeof CQ.getCharacterAtYear !== 'function') return null;
            friendSummary = CQ.getCharacterAtYear(friendProjection.friendId, currentYear);
        } catch (e) { return null; }
        if (!friendSummary) return null;
        var friendName = (typeof friendSummary.fullName === 'string'
            && friendSummary.fullName.length > 0)
            ? friendSummary.fullName
            : (friendSummary.name || friendProjection.friendId);
        var typeName = RUI.archetypeName('friendship') || 'Friendship';
        var typeIcon = RUI.archetypeIcon('friendship') || null;
        var typeColor = RUI.archetypeColor('friendship') || null;
        var durationYears = 0;
        if (typeof friendProjection.startYear === 'number') {
            var endYear = (typeof friendProjection.endYear === 'number')
                ? friendProjection.endYear : currentYear;
            durationYears = Math.max(0, endYear - friendProjection.startYear);
        }
        var mutualCount = 0;
        try {
            var mutual = FrQ.getMutualFriends(subjectId, friendProjection.friendId, { year: currentYear });
            if (Array.isArray(mutual)) mutualCount = mutual.length;
        } catch (e) { mutualCount = 0; }
        var tier = typeof friendProjection.tier === 'string' ? friendProjection.tier : null;
        var tierLabel = null;
        if (tier === 'best_friend') tierLabel = 'Best Friend';
        else if (tier === 'close_friend') tierLabel = 'Close Friend';
        else if (tier === 'friend') tierLabel = 'Friend';
        else if (tier === 'acquaintance') tierLabel = 'Acquaintance';
        else if (tier === 'ended') tierLabel = 'Ended';
        return {
            relationshipId: friendProjection.relationshipId,
            friendId: friendProjection.friendId,
            friendName: friendName,
            friendSurname: friendSummary.surname || '',
            friendGender: friendSummary.gender || 'unknown',
            friendAge: (typeof friendSummary.age === 'number') ? friendSummary.age : null,
            friendIsDeceased: friendSummary.isDeceased === true,
            friendLocationId: friendSummary.locationId || null,
            friendRankId: friendSummary.rankId || null,
            startYear: _isMissing(friendProjection.startYear) ? null : friendProjection.startYear,
            endYear: _isMissing(friendProjection.endYear) ? null : friendProjection.endYear,
            status: friendProjection.status || null,
            strength: (typeof friendProjection.strength === 'number') ? friendProjection.strength : null,
            tier: tier,
            tierLabel: tierLabel,
            durationYears: durationYears,
            notes: friendProjection.notes || '',
            eventCount: (typeof friendProjection.eventCount === 'number')
                ? friendProjection.eventCount : 0,
            mutualFriendCount: mutualCount,
            typeName: typeName,
            typeIcon: typeIcon,
            typeColor: typeColor
        };
    }

    function _buildFriendshipListBlock(subjectId, currentYear, includeEnded, errors) {
        var label = includeEnded ? 'former' : 'active';
        return _safe(label, function () {
            var list = includeEnded
                ? FrQ.getFriendshipsForCharacter(subjectId, { includeEnded: true, year: currentYear })
                : FrQ.getFriendshipsForCharacter(subjectId, { year: currentYear });
            var enriched = [];
            for (var i = 0; i < list.length; i++) {
                var raw = list[i];
                if (!raw) continue;
                if (!includeEnded) { if (raw.status !== 'ongoing') continue; }
                else { if (raw.status === 'ongoing') continue; }
                var entry = _enrichFriend(raw, subjectId, currentYear);
                if (entry) enriched.push(entry);
            }
            if (!includeEnded) {
                enriched.sort(function (a, b) {
                    var sa = (typeof a.strength === 'number') ? a.strength : -1;
                    var sb = (typeof b.strength === 'number') ? b.strength : -1;
                    if (sa !== sb) return sb - sa;
                    return _sortByStartDesc(a, b);
                });
            } else {
                enriched.sort(function (a, b) {
                    var ea = (typeof a.endYear === 'number') ? a.endYear : -1;
                    var eb = (typeof b.endYear === 'number') ? b.endYear : -1;
                    return eb - ea;
                });
            }
            return enriched;
        }, errors);
    }

    function _buildBestFriendBlock(subjectId, currentYear, errors) {
        return _safe('best', function () {
            var candidates = FrQ.getFriendshipsForCharacter(subjectId, { year: currentYear });
            candidates = candidates.filter(function(item) { return item && item.status === 'ongoing'; });
            candidates.sort(function(a, b) {
                var sa = typeof a.strength === 'number' ? a.strength : -1;
                var sb = typeof b.strength === 'number' ? b.strength : -1;
                return sb - sa;
            });
            var best = candidates.length ? candidates[0] : null;
            if (!best) return null;
            return _enrichFriend(best, subjectId, currentYear);
        }, errors);
    }

    function _buildFriendshipStatsBlock(subjectId, snapshotYear, errors) {
        return _safe('stats', function () {
            // The active list is already year-resolved; current-only statistics
            // would otherwise leak later friendship endings into this snapshot.
            var all = FrQ.getFriendshipsForCharacter(subjectId, { year: snapshotYear });
            if (!Array.isArray(all)) throw new Error('Year-resolved friendships are unavailable.');
            var friends = all.filter(function (friend) { return friend && friend.status === 'ongoing'; });
            var totalStrength = 0, strengthCount = 0, earliestStartYear = null, strongest = null;
            var tiers = { acquaintance: 0, friend: 0, close_friend: 0, best_friend: 0, unknown: 0 };
            for (var i = 0; i < friends.length; i++) {
                var item = friends[i];
                if (typeof item.strength === 'number') {
                    totalStrength += item.strength;
                    strengthCount++;
                    if (!strongest || item.strength > strongest.strength) strongest = item;
                }
                if (typeof item.tier === 'string') {
                    if (tiers[item.tier] === undefined) tiers[item.tier] = 0;
                    tiers[item.tier]++;
                } else {
                    tiers.unknown++;
                }
                if (typeof item.startYear === 'number'
                    && (earliestStartYear === null || item.startYear < earliestStartYear)) {
                    earliestStartYear = item.startYear;
                }
            }
            return {
                totalFriends: friends.length,
                averageStrength: strengthCount > 0 ? Math.round(totalStrength / strengthCount) : null,
                earliestStartYear: earliestStartYear,
                strongestFriendId: strongest ? strongest.friendId : null,
                strongestStrength: strongest ? strongest.strength : null,
                tierBreakdown: tiers
            };
        }, errors);
    }

    function buildFriendshipModel(characterId) {
        if (!_hasId(characterId)) return null;
        var currentYear = 0;
        if (typeof window.getCurrentYear === 'function') {
            try { currentYear = window.getCurrentYear(); } catch (e) { currentYear = 0; }
        }
        var summary;
        try {
            if (typeof CQ.getCharacterAtYear !== 'function') return null;
            summary = CQ.getCharacterAtYear(characterId, currentYear);
        } catch (e) { return null; }
        if (!summary) return null;
        var errors = {};
        return {
            characterId: characterId,
            identity: _safe('identity', function () {
                return {
                    id: summary.id,
                    name: summary.name || '',
                    surname: summary.surname || '',
                    fullName: summary.fullName || summary.name || ''
                };
            }, errors),
            best:   _buildBestFriendBlock(characterId, currentYear, errors),
            active: _buildFriendshipListBlock(characterId, currentYear, false, errors) || [],
            former: _buildFriendshipListBlock(characterId, currentYear, true, errors) || [],
            stats:  _buildFriendshipStatsBlock(characterId, currentYear, errors),
            errors: errors
        };
    }

    // =========================================================================
    // ROMANCE
    // =========================================================================

    function _romanceDisplayLabel(rel, subjectDeceased, partnerDeceased) {
        var status = rel.status;
        var ongoing = status === 'ongoing';
        var widowed = status === 'widowed';
        var ended   = status === 'ended';
        if (ongoing) {
            if (subjectDeceased && partnerDeceased) return 'Both deceased';
            if (subjectDeceased)  return 'Deceased (was partnered)';
            if (partnerDeceased)  return 'Widowed (partner deceased)';
            return 'Active';
        }
        if (widowed) {
            if (subjectDeceased) return 'Deceased (was widowed)';
            if (partnerDeceased) return 'Widowed';
            return 'Widowed';
        }
        if (ended) {
            if (subjectDeceased && partnerDeceased) return 'Both deceased (ended)';
            if (subjectDeceased) return 'Deceased (was partnered)';
            if (partnerDeceased) return 'Partner deceased (ended)';
            return 'Ended';
        }
        return status || 'Unknown';
    }

    function _enrichRomance(rel, subjectId, subjectDeceased, currentYear) {
        if (!rel || !_hasId(rel.partnerId)) return null;
        var relId = null;
        if (_hasId(rel.relationshipId)) relId = rel.relationshipId;
        else if (_hasId(rel.id)) relId = rel.id;
        else if (_hasId(rel.relationship_id)) relId = rel.relationship_id;
        if (!relId) return null;

        var partnerSummary = null;
        try {
            if (typeof CQ.getCharacterAtYear !== 'function') return null;
            partnerSummary = CQ.getCharacterAtYear(rel.partnerId, currentYear);
        } catch (e) { return null; }
        if (!partnerSummary) return null;

        var partnerName = (typeof partnerSummary.fullName === 'string'
            && partnerSummary.fullName.length > 0)
            ? partnerSummary.fullName
            : (partnerSummary.name || rel.partnerId);
        var partnerDeceased = partnerSummary.isDeceased === true;
        var typeName  = RUI.archetypeName(rel.type) || rel.type;
        var typeIcon  = RUI.archetypeIcon(rel.type) || null;
        var typeColor = RUI.archetypeColor(rel.type) || null;
        var institutionName  = rel.institution ? (RUI.attributeName(rel.institution) || rel.institution) : null;
        var institutionIcon  = rel.institution ? (RUI.attributeIcon(rel.institution) || null) : null;
        var institutionColor = rel.institution ? (RUI.attributeColor(rel.institution) || null) : null;
        var statusLabel = RUI.statusName(rel.status) || rel.status;
        var statusIcon  = RUI.statusIcon(rel.status) || null;
        var durationYears = 0;
        if (typeof rel.startYear === 'number') {
            var endYear = (typeof rel.endYear === 'number') ? rel.endYear : currentYear;
            durationYears = Math.max(0, endYear - rel.startYear);
        }
        return {
            relationshipId: relId,
            partnerId: rel.partnerId,
            partnerName: partnerName,
            partnerSurname: partnerSummary.surname || '',
            partnerGender: partnerSummary.gender || 'unknown',
            partnerAge: (typeof partnerSummary.age === 'number') ? partnerSummary.age : null,
            partnerIsDeceased: partnerDeceased,
            partnerLocationId: partnerSummary.locationId || null,
            partnerRankId: partnerSummary.rankId || null,
            type: rel.type,
            status: rel.status,
            startYear: _isMissing(rel.startYear) ? null : rel.startYear,
            endYear: _isMissing(rel.endYear) ? null : rel.endYear,
            attributes: Array.isArray(rel.attributes) ? rel.attributes.slice() : [],
            institution: rel.institution || null,
            institutionName: institutionName,
            institutionIcon: institutionIcon,
            institutionColor: institutionColor,
            isCommitted: rel.isCommitted === true,
            isAffair: rel.isAffair === true,
            isPolyamorous: rel.isPolyamorous === true,
            isSecret: rel.isSecret === true,
            isScandalous: rel.isScandalous === true,
            isWidowed: rel.status === 'widowed' || (rel.status === 'ongoing' && partnerDeceased),
            isEnded: rel.status === 'ended',
            durationYears: durationYears,
            typeName: typeName,
            typeIcon: typeIcon,
            typeColor: typeColor,
            statusLabel: statusLabel,
            statusIcon: statusIcon,
            displayLabel: _romanceDisplayLabel(rel, subjectDeceased, partnerDeceased),
            notes: rel.notes || '',
            affairType: rel.affairType || null,
            discovered: rel.discovered === true,
            discoveryYear: _isMissing(rel.discoveryYear) ? null : rel.discoveryYear,
            discoveryCircumstances: rel.discoveryCircumstances || null,
            discovererId: rel.discovererId || null,
            publicBehavior: rel.publicBehavior === true
        };
    }

    function _buildRomanceCurrentBlock(subjectId, subjectDeceased, currentYear, errors) {
        return _safe('current', function () {
            var list = RQm.getRomanticRelationships(subjectId, { year: currentYear });
            list = list.filter(function(item) { return item && item.status === 'ongoing'; });
            var enriched = [];
            for (var i = 0; i < list.length; i++) {
                var entry = _enrichRomance(list[i], subjectId, subjectDeceased, currentYear);
                if (entry) enriched.push(entry);
            }
            var rankOrder = { committed: 0, casual_dating: 1, one_night_stand: 2 };
            enriched.sort(function (a, b) {
                var ra = rankOrder[a.type] === undefined ? 99 : rankOrder[a.type];
                var rb = rankOrder[b.type] === undefined ? 99 : rankOrder[b.type];
                if (ra !== rb) return ra - rb;
                var sa = typeof a.startYear === 'number' ? a.startYear : Infinity;
                var sb = typeof b.startYear === 'number' ? b.startYear : Infinity;
                return sa - sb;
            });
            return enriched;
        }, errors);
    }

    function _buildRomanceFormerBlock(subjectId, subjectDeceased, currentYear, errors) {
        return _safe('former', function () {
            var list = RQm.getRomanticRelationships(subjectId, { year: currentYear });
            var enriched = [];
            for (var i = 0; i < list.length; i++) {
                var raw = list[i];
                if (!raw) continue;
                if (raw.status === 'ongoing') continue;
                var entry = _enrichRomance(raw, subjectId, subjectDeceased, currentYear);
                if (entry) enriched.push(entry);
            }
            enriched.sort(function (a, b) {
                var ea = typeof a.endYear === 'number' ? a.endYear : -1;
                var eb = typeof b.endYear === 'number' ? b.endYear : -1;
                if (ea !== eb) return eb - ea;
                var sa = typeof a.startYear === 'number' ? a.startYear : -1;
                var sb = typeof b.startYear === 'number' ? b.startYear : -1;
                return sb - sa;
            });
            return enriched;
        }, errors);
    }

    function _buildRomanceStatsBlock(subjectId, snapshotYear, errors) {
        return _safe('stats', function () {
            // Use the same year-resolved relationship projection as the visible
            // Current and Former lists. Current-state statistics can describe a
            // later relationship state than the selected world year.
            var all = RQm.getRomanticRelationships(subjectId, { year: snapshotYear });
            if (!Array.isArray(all)) throw new Error('Year-resolved romance relationships are unavailable.');
            var active = all.filter(function (rel) { return rel && rel.status === 'ongoing'; });
            var activeCommitted = 0, activeCasual = 0, activeOneNight = 0, activeAffairs = 0;
            var earliestStartYear = null, seenInst = {}, institutions = [], hasAffair = false;
            for (var i = 0; i < all.length; i++) {
                var rel = all[i];
                if (!rel) continue;
                if (typeof rel.startYear === 'number'
                    && (earliestStartYear === null || rel.startYear < earliestStartYear)) {
                    earliestStartYear = rel.startYear;
                }
            }
            for (var j = 0; j < active.length; j++) {
                var item = active[j];
                if (item.type === 'committed') activeCommitted++;
                else if (item.type === 'casual_dating') activeCasual++;
                else if (item.type === 'one_night_stand') activeOneNight++;
                if (item.isAffair === true) { activeAffairs++; hasAffair = true; }
                var inst = item.isCommitted === true ? item.institution : null;
                if (!inst || seenInst[inst]) continue;
                seenInst[inst] = true;
                institutions.push({
                    id: inst,
                    name: RUI.attributeName(inst) || inst,
                    icon: RUI.attributeIcon(inst) || null,
                    color: RUI.attributeColor(inst) || null
                });
            }
            return {
                totalRelationships: all.length,
                activeRelationships: active.length,
                activeCommitted: activeCommitted,
                activeCasual: activeCasual,
                activeOneNight: activeOneNight,
                activeAffairs: activeAffairs,
                earliestStartYear: earliestStartYear,
                institutions: institutions,
                hasActiveAffair: hasAffair
            };
        }, errors);
    }

    function buildRomanceModel(characterId) {
        if (!_hasId(characterId)) return null;
        var currentYear = 0;
        if (typeof window.getCurrentYear === 'function') {
            try { currentYear = window.getCurrentYear(); } catch (e) { currentYear = 0; }
        }
        var summary;
        try {
            if (typeof CQ.getCharacterAtYear !== 'function') return null;
            summary = CQ.getCharacterAtYear(characterId, currentYear);
        } catch (e) { return null; }
        if (!summary) return null;
        var snapshotYear = currentYear;
        var historicalYear = typeof currentYear === 'number' && isFinite(currentYear);
        // This model always represents the currently selected world year.
        // It must not mark that selected snapshot read-only merely because
        // the year is historical relative to the real-world calendar.
        var readOnlySnapshot = false;
        var errors = {};
        var historicalSubject = summary;
        var subjectDeceased = historicalSubject.isDeceased === true;
        var identityBlock = _safe('identity', function () {
            var allowsMultiple = false;
            if (_hasId(summary.rankId)) {
                var rank = resolveRankDisplay(summary.rankId, currentYear);
                if (rank && rank.allowsMultipleSpouses) allowsMultiple = true;
            }
            return {
                id: summary.id,
                name: summary.name || '',
                surname: summary.surname || '',
                fullName: summary.fullName || summary.name || '',
                activeRankId: summary.rankId || null,
                allowsMultipleSpouses: allowsMultiple
            };
        }, errors);

        var currentBlock = _buildRomanceCurrentBlock(characterId, subjectDeceased, currentYear, errors) || [];
        var affairsBlock = [];
        for (var i = 0; i < currentBlock.length; i++) {
            if (currentBlock[i].isAffair) affairsBlock.push(currentBlock[i]);
        }

        return {
            characterId: characterId,
            snapshotYear: historicalYear ? snapshotYear : null,
            historicalSnapshot: readOnlySnapshot,
            identity: identityBlock,
            current:  currentBlock,
            affairs:  affairsBlock,
            former:   _buildRomanceFormerBlock(characterId, subjectDeceased, currentYear, errors) || [],
            stats:    _buildRomanceStatsBlock(characterId, currentYear, errors),
            errors:   errors
        };
    }

    // =========================================================================
    // FAMILY
    // =========================================================================

    function _enrichFamilyMember(targetId, relType, relClass, extra, snapshotYear) {
        if (!_hasId(targetId)) return null;
        var summary = null;
        try {
            summary = (typeof snapshotYear === 'number' && typeof CQ.getCharacterAtYear === 'function')
                ? CQ.getCharacterAtYear(targetId, snapshotYear) : CQ.getCharacterSummary(targetId);
        } catch (e) { summary = null; }
        if (!summary) return null;

        var name = (typeof summary.fullName === 'string' && summary.fullName.length > 0)
            ? summary.fullName
            : (summary.name || targetId);

        var computedAge = null;
        if (typeof summary.birthYear === 'number') {
            var now = (typeof snapshotYear === 'number') ? snapshotYear : _getCurrentYear();
            computedAge = _computeAgeFromBirthYear(
                summary.birthYear,
                summary.isDeceased === true,
                summary.deathYear,
                now
            );
        } else if (typeof summary.age === 'number') {
            computedAge = summary.age;
        }

        var out = {
            id: targetId,
            name: name,
            firstName: summary.name || '',
            surname: summary.surname || '',
            gender: summary.gender || 'unknown',
            age: computedAge,
            birthYear: _isMissing(summary.birthYear) ? null : summary.birthYear,
            deathYear: _isMissing(summary.deathYear) ? null : summary.deathYear,
            isDeceased: summary.isDeceased === true,
            locationId: summary.locationId || null,
            rankId: summary.rankId || null,
            relType: relType,
            relClass: relClass
        };

        if (extra && typeof extra === 'object') {
            for (var k in extra) {
                if (Object.prototype.hasOwnProperty.call(extra, k)) out[k] = extra[k];
            }
        }
        return out;
    }

    function _buildParentGroups(childId, errors, childBirthYear, snapshotYear) {
        return _safe('parents', function () {
            var parentEdges = (typeof snapshotYear === 'number' && FQ.getParentsAtYear)
                ? FQ.getParentsAtYear(childId, snapshotYear) : FQ.getParents(childId);
            var grouped = {
                biological: [], legal: [], social: [], all: [],
                father: null, mother: null,
                counts: { biological: 0, legal: 0, social: 0 }
            };
            if (!Array.isArray(parentEdges) || parentEdges.length === 0) return grouped;
            var seen = {};
            for (var i = 0; i < parentEdges.length; i++) {
                var edge = parentEdges[i];
                if (!edge || !_hasId(edge.parentId)) continue;
                if (edge.status && edge.status !== 'ongoing') continue;

                var parentType = edge.parentType || 'biological';
                var parentRole = edge.parentRole || 'parent';
                var key = parentType + '|' + parentRole + '|' + edge.parentId;
                if (seen[key]) continue;
                seen[key] = true;

                var relClass = _parentRelClass(parentType, parentRole);
                var relType  = _parentRelLabel(parentType, parentRole);

                var parentAgeAtBirth = null;
                var parentSummary = null;
                try { parentSummary = (typeof snapshotYear === 'number' && CQ.getCharacterAtYear)
                    ? CQ.getCharacterAtYear(edge.parentId, snapshotYear) : CQ.getCharacterSummary(edge.parentId); }
                catch (e) { parentSummary = null; }
                if (parentSummary && typeof parentSummary.birthYear === 'number'
                    && typeof childBirthYear === 'number') {
                    parentAgeAtBirth = childBirthYear - parentSummary.birthYear;
                }

                var entry = _enrichFamilyMember(edge.parentId, relType, relClass, {
                    parentType: parentType,
                    parentRole: parentRole,
                    ageAtChildBirth: parentAgeAtBirth
                }, snapshotYear);
                if (!entry) continue;

                if (parentType === 'biological') grouped.biological.push(entry);
                else if (parentType === 'legal') grouped.legal.push(entry);
                else grouped.social.push(entry);

                grouped.all.push(entry);

                if (parentType === 'biological') {
                    if (parentRole === 'father' && !grouped.father) grouped.father = entry;
                    else if (parentRole === 'mother' && !grouped.mother) grouped.mother = entry;
                }
            }
            grouped.counts.biological = grouped.biological.length;
            grouped.counts.legal = grouped.legal.length;
            grouped.counts.social = grouped.social.length;
            return grouped;
        }, errors);
    }

    function _parentRelClass(parentType, parentRole) {
        if (parentType === 'biological') {
            if (parentRole === 'mother') return 'parent-bio-mother';
            if (parentRole === 'father') return 'parent-bio-father';
            return 'parent-bio-parent';
        }
        if (parentType === 'legal') {
            if (parentRole === 'mother') return 'parent-legal-mother';
            if (parentRole === 'father') return 'parent-legal-father';
            return 'parent-legal-parent';
        }
        if (parentType === 'social') return 'parent-social';
        return 'parent-other';
    }

    function _parentRelLabel(parentType, parentRole) {
        var typeName;
        if (parentType === 'biological') typeName = 'Biological';
        else if (parentType === 'legal') typeName = 'Adoptive';
        else if (parentType === 'social') typeName = 'Guardian';
        else typeName = 'Parent';
        var roleName;
        if (parentRole === 'mother') roleName = 'mother';
        else if (parentRole === 'father') roleName = 'father';
        else roleName = 'parent';
        return typeName + ' ' + roleName;
    }

    function _classifyChildCoverage(childId, adoptedBySubject, snapshotYear) {
        if (adoptedBySubject) return 'adopted';
        var bioParents;
        try { bioParents = (typeof snapshotYear === 'number' && FQ.getBiologicalParentIdsAtYear)
            ? FQ.getBiologicalParentIdsAtYear(childId, snapshotYear) : FQ.getBiologicalParentIds(childId); }
        catch (e) { bioParents = []; }
        if (!Array.isArray(bioParents) || bioParents.length === 0) return 'unknown';
        var hasMother = false, hasFather = false;
        for (var i = 0; i < bioParents.length; i++) {
            var summary = null;
            try { summary = (typeof snapshotYear === 'number' && typeof CQ.getCharacterAtYear === 'function')
                ? CQ.getCharacterAtYear(bioParents[i], snapshotYear) : CQ.getCharacterSummary(bioParents[i]); }
            catch (e) { summary = null; }
            if (!summary) continue;
            if (summary.gender === 'female') hasMother = true;
            else if (summary.gender === 'male') hasFather = true;
        }
        if (hasMother && hasFather) return 'both';
        if (hasMother) return 'mother-only';
        if (hasFather) return 'father-only';
        return 'unknown';
    }

    function _buildChildGroups(parentId, errors, parentBirthYear, snapshotYear) {
        return _safe('children', function () {
            var biologicalIds = (typeof snapshotYear === 'number' && FQ.getBiologicalChildIdsAtYear)
                ? FQ.getBiologicalChildIdsAtYear(parentId, snapshotYear) : FQ.getBiologicalChildIds(parentId);
            var legalIds = (typeof snapshotYear === 'number' && FQ.getLegalChildIdsAtYear)
                ? FQ.getLegalChildIdsAtYear(parentId, snapshotYear) : FQ.getLegalChildIds(parentId);

            var bioSet = {};
            for (var i = 0; i < biologicalIds.length; i++) {
                if (_hasId(biologicalIds[i])) bioSet[biologicalIds[i]] = true;
            }

            var adoptionTypeByChild = {};
            var adoptionYearByChild = {};
            try {
                if (typeof ChQ.getActiveAdoptionsForAdopter === 'function') {
                    var adoptions = (typeof snapshotYear === 'number' && ChQ.getActiveAdoptionsForAdopterAtYear)
                        ? ChQ.getActiveAdoptionsForAdopterAtYear(parentId, snapshotYear)
                        : ChQ.getActiveAdoptionsForAdopter(parentId);
                    if (Array.isArray(adoptions)) {
                        for (var a = 0; a < adoptions.length; a++) {
                            var rec = adoptions[a];
                            if (!rec || !_hasId(rec.childId)) continue;
                            var t = typeof rec.type === 'string' ? rec.type : 'legal';
                            adoptionTypeByChild[rec.childId] = t;
                            if (typeof rec.year === 'number') {
                                adoptionYearByChild[rec.childId] = rec.year;
                            }
                        }
                    }
                }
            } catch (e) { /* fall through */ }

            var biological = [];
            for (var b = 0; b < biologicalIds.length; b++) {
                var coverage = _classifyChildCoverage(biologicalIds[b], false, snapshotYear);
                var childSummary = null;
                try { childSummary = (typeof snapshotYear === 'number' && CQ.getCharacterAtYear)
                    ? CQ.getCharacterAtYear(biologicalIds[b], snapshotYear) : CQ.getCharacterSummary(biologicalIds[b]); }
                catch (e) { childSummary = null; }
                var parentAgeAtBirth = null;
                if (childSummary && typeof childSummary.birthYear === 'number'
                    && typeof parentBirthYear === 'number') {
                    parentAgeAtBirth = childSummary.birthYear - parentBirthYear;
                }
                var bioEntry = _enrichFamilyMember(biologicalIds[b], 'Biological child', 'child-bio', {
                    childType: 'biological',
                    parentCoverage: coverage,
                    ageAtChildBirth: parentAgeAtBirth
                }, snapshotYear);
                if (bioEntry) biological.push(bioEntry);
            }

            var adopted = [];
            var foster = [];
            var guardianship = [];

            for (var l = 0; l < legalIds.length; l++) {
                var cid = legalIds[l];
                if (!_hasId(cid)) continue;
                if (bioSet[cid]) continue;

                var adoptionType = adoptionTypeByChild[cid];
                var adoptionYear = adoptionYearByChild[cid];

                if (adoptionType === 'foster') {
                    var fosterEntry = _enrichFamilyMember(cid, 'Foster child', 'child-foster',
                        { childType: 'foster', adoptionYear: adoptionYear !== undefined ? adoptionYear : null }, snapshotYear);
                    if (fosterEntry) foster.push(fosterEntry);
                } else if (adoptionType === 'guardianship') {
                    var wardEntry = _enrichFamilyMember(cid, 'Ward', 'child-guardianship',
                        { childType: 'guardianship', adoptionYear: adoptionYear !== undefined ? adoptionYear : null }, snapshotYear);
                    if (wardEntry) guardianship.push(wardEntry);
                } else {
                    var adoptedEntry = _enrichFamilyMember(cid, 'Adopted child', 'child-legal',
                        { childType: 'legal', parentCoverage: 'adopted', adoptionYear: adoptionYear !== undefined ? adoptionYear : null }, snapshotYear);
                    if (adoptedEntry) adopted.push(adoptedEntry);
                }
            }

            var allIds = biological.concat(adopted).concat(foster).concat(guardianship);
            biological.sort(_sortByBirthYearAsc);
            adopted.sort(_sortByBirthYearAsc);
            foster.sort(_sortByBirthYearAsc);
            guardianship.sort(_sortByBirthYearAsc);
            allIds.sort(_sortByBirthYearAsc);

            return {
                biological: biological,
                adopted: adopted,
                foster: foster,
                guardianship: guardianship,
                all: allIds,
                counts: {
                    biological: biological.length,
                    adopted: adopted.length,
                    foster: foster.length,
                    guardianship: guardianship.length
                }
            };
        }, errors);
    }

    function _buildSiblingGroup(childId, errors, snapshotYear) {
        return _safe('siblings', function () {
            var wrappers = (typeof snapshotYear === 'number' && FQ.getSiblingsAtYear)
                ? FQ.getSiblingsAtYear(childId, snapshotYear) : FQ.getSiblings(childId);
            wrappers = Array.isArray(wrappers) ? wrappers.slice() : [];

            // Adoption metadata and parent edges are two representations of
            // legal parentage. Reconcile both directions here: older imports
            // may contain metadata without a complete edge index, while
            // manually added adopted siblings may have legal edges without
            // separate adoption metadata.
            var ChQ = window.ChildrenQueries;
            var legalParentIds = [];
            function addLegalParent(id) {
                if (_hasId(id) && legalParentIds.indexOf(id) === -1) legalParentIds.push(id);
            }
            function addSibling(candidateId, parentId) {
                if (!_hasId(candidateId) || candidateId === childId) return;
                var sibling = wrapperById[candidateId];
                if (!sibling) {
                    sibling = {
                        siblingId: candidateId,
                        primaryType: 'adoptive',
                        sharedBiologicalParents: [],
                        sharedLegalParents: [],
                        sharedSocialParents: []
                    };
                    wrapperById[candidateId] = sibling;
                    wrappers.push(sibling);
                }
                if (!Array.isArray(sibling.sharedLegalParents)) sibling.sharedLegalParents = [];
                if (sibling.sharedLegalParents.indexOf(parentId) === -1) {
                    sibling.sharedLegalParents.push(parentId);
                }
            }
            var wrapperById = {};
            wrappers.forEach(function (item) {
                if (item && _hasId(item.siblingId)) wrapperById[item.siblingId] = item;
            });

            // Canonical legal parent edges.
            ((typeof snapshotYear === 'number' && FQ.getLegalParentIdsAtYear)
                ? FQ.getLegalParentIdsAtYear(childId, snapshotYear) : FQ.getLegalParentIds(childId) || []).forEach(addLegalParent);

            // Adoption metadata is also authoritative for legal adoptions.
            // Read the active records for this child, then resolve siblings
            // from each adopter's active records.
            if (ChQ && (typeof ChQ.getActiveAdoptionsForChild === 'function' || ChQ.getActiveAdoptionsForChildAtYear)
                && (typeof ChQ.getActiveAdoptionsForAdopter === 'function' || ChQ.getActiveAdoptionsForAdopterAtYear)) {
                var childAdoptions = (typeof snapshotYear === 'number' && ChQ.getActiveAdoptionsForChildAtYear)
                    ? ChQ.getActiveAdoptionsForChildAtYear(childId, snapshotYear) : ChQ.getActiveAdoptionsForChild(childId);
                (childAdoptions || []).forEach(function (adoption) {
                    if (!adoption || adoption.type !== 'legal') return;
                    addLegalParent(adoption.adopterId);
                    var adopterAdoptions = (typeof snapshotYear === 'number' && ChQ.getActiveAdoptionsForAdopterAtYear)
                        ? ChQ.getActiveAdoptionsForAdopterAtYear(adoption.adopterId, snapshotYear)
                        : ChQ.getActiveAdoptionsForAdopter(adoption.adopterId);
                    (adopterAdoptions || []).forEach(function (otherAdoption) {
                        if (!otherAdoption || otherAdoption.type !== 'legal') return;
                        addSibling(otherAdoption.childId, adoption.adopterId);
                    });
                });
            }

            // Reconcile legal parent edges directly across the character
            // population. This catches adopted siblings when an older/imported
            // parent edge exists but the reverse FamilyState index is stale.
            if (legalParentIds.length > 0 && window.CharacterState
                && typeof window.CharacterState.getAllCharacters === 'function') {
                var allCharacters = window.CharacterState.getAllCharacters() || [];
                allCharacters.forEach(function (candidate) {
                    if (!candidate || !_hasId(candidate.id) || candidate.id === childId) return;
                    var candidateParents = (typeof snapshotYear === 'number' && FQ.getLegalParentIdsAtYear)
                        ? FQ.getLegalParentIdsAtYear(candidate.id, snapshotYear) : FQ.getLegalParentIds(candidate.id) || [];
                    candidateParents.forEach(function (parentId) {
                        if (legalParentIds.indexOf(parentId) !== -1) addSibling(candidate.id, parentId);
                    });
                });
            }

            if (wrappers.length === 0) {
                return { all: [], counts: { full: 0, halfMother: 0, halfFather: 0, adoptive: 0, step: 0 } };
            }

            var bioParents = (typeof snapshotYear === 'number' && FQ.getBiologicalParentIdsAtYear)
                ? FQ.getBiologicalParentIdsAtYear(childId, snapshotYear) : FQ.getBiologicalParentIds(childId);
            var bioFatherId = null, bioMotherId = null;
            for (var bp = 0; bp < bioParents.length; bp++) {
                var parent = null;
                try { parent = (typeof snapshotYear === 'number' && CQ.getCharacterAtYear)
                    ? CQ.getCharacterAtYear(bioParents[bp], snapshotYear) : CQ.getCharacterSummary(bioParents[bp]); }
                catch (e) { parent = null; }
                if (!parent) continue;
                if (parent.gender === 'female' && bioMotherId === null) bioMotherId = bioParents[bp];
                else if (parent.gender === 'male' && bioFatherId === null) bioFatherId = bioParents[bp];
            }

            var entries = [];
            var counts = { full: 0, halfMother: 0, halfFather: 0, adoptive: 0, step: 0 };

            for (var i = 0; i < wrappers.length; i++) {
                var w = wrappers[i];
                if (!w || !_hasId(w.siblingId)) continue;

                var sharedBio = Array.isArray(w.sharedBiologicalParents) ? w.sharedBiologicalParents : [];
                var sharedLegal = Array.isArray(w.sharedLegalParents) ? w.sharedLegalParents : [];
                var sharedSocial = Array.isArray(w.sharedSocialParents) ? w.sharedSocialParents : [];

                var siblingType, relLabel, relClass, countKey;

                if (sharedBio.length >= 2) {
                    siblingType = 'full'; relLabel = 'Full sibling'; relClass = 'sibling-full'; countKey = 'full';
                } else if (sharedBio.length === 1) {
                    var sharedId = sharedBio[0];
                    if (bioMotherId && sharedId === bioMotherId) {
                        siblingType = 'half-mother'; relLabel = 'Half-sibling (same mother)';
                        relClass = 'sibling-half-mother'; countKey = 'halfMother';
                    } else if (bioFatherId && sharedId === bioFatherId) {
                        siblingType = 'half-father'; relLabel = 'Half-sibling (same father)';
                        relClass = 'sibling-half-father'; countKey = 'halfFather';
                    } else {
                        siblingType = 'half-parent'; relLabel = 'Half-sibling';
                        relClass = 'sibling-half'; countKey = 'halfMother';
                    }
                } else if (sharedLegal.length > 0) {
                    siblingType = 'adoptive'; relLabel = 'Adoptive sibling'; relClass = 'sibling-adoptive'; countKey = 'adoptive';
                } else if (sharedSocial.length > 0) {
                    siblingType = 'step'; relLabel = 'Step sibling'; relClass = 'sibling-step'; countKey = 'step';
                } else {
                    var pt = w.primaryType;
                    if (pt === 'full') { siblingType = 'full'; relLabel = 'Full sibling'; relClass = 'sibling-full'; countKey = 'full'; }
                    else if (pt === 'half') { siblingType = 'half-parent'; relLabel = 'Half-sibling'; relClass = 'sibling-half'; countKey = 'halfMother'; }
                    else if (pt === 'adoptive') { siblingType = 'adoptive'; relLabel = 'Adoptive sibling'; relClass = 'sibling-adoptive'; countKey = 'adoptive'; }
                    else if (pt === 'step') { siblingType = 'step'; relLabel = 'Step sibling'; relClass = 'sibling-step'; countKey = 'step'; }
                    else { continue; }
                }

                var entry = _enrichFamilyMember(w.siblingId, relLabel, relClass, {
                    siblingType: siblingType,
                    sharedBiologicalParents: sharedBio.slice(),
                    sharedLegalParents: sharedLegal.slice(),
                    sharedSocialParents: sharedSocial.slice()
                }, snapshotYear);
                if (!entry) continue;
                entries.push(entry);
                counts[countKey] = (counts[countKey] || 0) + 1;
            }

            entries.sort(_sortByBirthYearAsc);
            return { all: entries, counts: counts };
        }, errors);
    }

    function _buildGrandchildrenGroup(parentId, errors, snapshotYear) {
        return _safe('grandchildren', function () {
            var ids = (typeof snapshotYear === 'number' && FQ.getGrandchildIdsAtYear)
                ? FQ.getGrandchildIdsAtYear(parentId, snapshotYear, 1) : FQ.getGrandchildIds(parentId, 1);
            if (!Array.isArray(ids) || ids.length === 0) return [];
            var enriched = [];
            for (var i = 0; i < ids.length; i++) {
                var entry = _enrichFamilyMember(ids[i], 'Grandchild', 'grandchild', { generation: 1 }, snapshotYear);
                if (entry) enriched.push(entry);
            }
            enriched.sort(_sortByBirthYearAsc);
            return enriched;
        }, errors);
    }

    function _buildSurrogacyChildrenGroup(characterId, errors, snapshotYear) {
        return _safe('surrogacyChildren', function () {
            if (typeof snapshotYear === 'number') {
                throw new Error('Historical surrogacy relationships are unavailable because surrogacy records do not have effective-year history.');
            }
            var ids = ChQ.getSurrogacyChildrenForIntendedParent(characterId);
            if (!Array.isArray(ids) || ids.length === 0) return [];
            var enriched = [];
            for (var i = 0; i < ids.length; i++) {
                var entry = _enrichFamilyMember(ids[i], 'Child (via surrogacy)', 'child-surrogacy', { childType: 'surrogacy' }, snapshotYear);
                if (entry) enriched.push(entry);
            }
            enriched.sort(_sortByBirthYearAsc);
            return enriched;
        }, errors);
    }

    function _buildAdoptedParentsGroup(childId, errors, snapshotYear) {
        return _safe('adoptedParents', function () {
            var records = [];
            try { records = (typeof snapshotYear === 'number' && ChQ.getActiveAdoptionsForChildAtYear)
                ? ChQ.getActiveAdoptionsForChildAtYear(childId, snapshotYear) : ChQ.getActiveAdoptionsForChild(childId); }
            catch (e) { records = []; }
            if (!Array.isArray(records) || records.length === 0) {
                return { all: [], adopted: [], guardianship: [], foster: [] };
            }
            var adopted = [], guardianship = [], foster = [], all = [], seen = {};
            for (var i = 0; i < records.length; i++) {
                var rec = records[i];
                if (!rec || !_hasId(rec.adopterId)) continue;
                var key = rec.type + '|' + rec.adopterId;
                if (seen[key]) continue;
                seen[key] = true;

                var relType, relClass;
                if (rec.type === 'legal') { relType = 'Adoptive parent'; relClass = 'adoptive-parent-legal'; }
                else if (rec.type === 'guardianship') { relType = 'Guardian'; relClass = 'adoptive-parent-guardianship'; }
                else if (rec.type === 'foster') { relType = 'Foster parent'; relClass = 'adoptive-parent-foster'; }
                else continue;

                var entry = _enrichFamilyMember(rec.adopterId, relType, relClass,
                    { adoptionType: rec.type, adoptionYear: rec.year }, snapshotYear);
                if (!entry) continue;

                all.push(entry);
                if (rec.type === 'legal') adopted.push(entry);
                else if (rec.type === 'guardianship') guardianship.push(entry);
                else if (rec.type === 'foster') foster.push(entry);
            }
            return { all: all, adopted: adopted, guardianship: guardianship, foster: foster };
        }, errors);
    }

    function _buildAsChildFosterAndGuardianBlock(childId, errors, snapshotYear) {
        return _safe('asChildFosterGuardian', function () {
            var records = [];
            try { records = (typeof snapshotYear === 'number' && ChQ.getActiveAdoptionsForChildAtYear)
                ? ChQ.getActiveAdoptionsForChildAtYear(childId, snapshotYear) : ChQ.getActiveAdoptionsForChild(childId); }
            catch (e) { records = []; }
            if (!Array.isArray(records)) return { fosterParents: [], guardians: [] };

            var fosterParents = [], guardians = [], seen = {};

            for (var i = 0; i < records.length; i++) {
                var rec = records[i];
                if (!rec || !_hasId(rec.adopterId)) continue;
                if (rec.type !== 'foster' && rec.type !== 'guardianship') continue;

                var key = rec.type + '|' + rec.adopterId;
                if (seen[key]) continue;
                seen[key] = true;

                var relType = rec.type === 'foster' ? 'Foster parent' : 'Guardian';
                var relClass = rec.type === 'foster' ? 'adoptive-parent-foster' : 'adoptive-parent-guardianship';

                var entry = _enrichFamilyMember(rec.adopterId, relType, relClass,
                    { adoptionType: rec.type, adoptionYear: rec.year }, snapshotYear);
                if (!entry) continue;

                if (rec.type === 'foster') fosterParents.push(entry);
                else guardians.push(entry);
            }
            return { fosterParents: fosterParents, guardians: guardians };
        }, errors);
    }

    function _buildPartnerForBabyBlock(subjectId, errors, snapshotYear) {
        return _safe('partnerForBaby', function () {
            var active;
            try {
                active = typeof snapshotYear === 'number'
                    ? RQm.getRomanticRelationships(subjectId, { year: snapshotYear }).filter(function (rel) {
                        return rel && rel.isCommitted && rel.status === 'ongoing';
                    })
                    : RQm.getActiveCommittedPartners(subjectId);
            } catch (e) { return null; }
            if (!Array.isArray(active) || active.length === 0) return null;
            if (active.length > 1) return null;
            var p = active[0];
            if (!p || !_hasId(p.partnerId)) return null;
            var summary = null;
            try { summary = (typeof snapshotYear === 'number' && CQ.getCharacterAtYear)
                ? CQ.getCharacterAtYear(p.partnerId, snapshotYear) : CQ.getCharacterSummary(p.partnerId); }
            catch (e) { summary = null; }
            if (!summary) return null;
            return {
                partnerId: p.partnerId,
                partnerName: summary.fullName || summary.name || p.partnerId,
                partnerGender: summary.gender || 'unknown'
            };
        }, errors);
    }

    function buildFamilyModel(characterId, snapshotYear) {
        if (typeof snapshotYear !== 'number' || !isFinite(snapshotYear) || Math.floor(snapshotYear) !== snapshotYear) snapshotYear = _getCurrentYear();
        var historicalYear = typeof snapshotYear === 'number' && isFinite(snapshotYear);
        var selectedWorldYear = _getCurrentYear();
        var readOnlySnapshot = historicalYear && selectedWorldYear !== null && snapshotYear !== selectedWorldYear;
        if (!_hasId(characterId)) return null;

        // A selected historical snapshot must be assembled entirely from
        // selected-year projections. Do not silently downgrade any family
        // edge or adoption lookup to its live/current counterpart.
        if (readOnlySnapshot) {
            var historicalQueries = [
                [CQ, 'getCharacterAtYear'],
                [FQ, 'getParentsAtYear'],
                [FQ, 'getBiologicalParentIdsAtYear'],
                [FQ, 'getBiologicalChildIdsAtYear'],
                [FQ, 'getLegalChildIdsAtYear'],
                [FQ, 'getSiblingsAtYear'],
                [FQ, 'getLegalParentIdsAtYear'],
                [FQ, 'getGrandchildIdsAtYear'],
                [FQ, 'isOrphanAtYear'],
                [ChQ, 'getActiveAdoptionsForAdopterAtYear'],
                [ChQ, 'getActiveAdoptionsForChildAtYear']
            ];
            for (var hq = 0; hq < historicalQueries.length; hq++) {
                if (!historicalQueries[hq][0]
                    || typeof historicalQueries[hq][0][historicalQueries[hq][1]] !== 'function') {
                    return null;
                }
            }
        }

        var summary;
        try { summary = historicalYear && CQ.getCharacterAtYear
            ? CQ.getCharacterAtYear(characterId, snapshotYear) : CQ.getCharacterSummary(characterId); }
        catch (e) { return null; }
        if (!summary) return null;

        var errors = {};

        var identityBlock = _safe('identity', function () {
            return {
                id: summary.id,
                name: summary.name || '',
                surname: summary.surname || '',
                fullName: summary.fullName || summary.name || '',
                gender: summary.gender || 'unknown'
            };
        }, errors);

        var parents = _buildParentGroups(characterId, errors, summary.birthYear, historicalYear ? snapshotYear : null) || {
            biological: [], legal: [], social: [], all: [],
            father: null, mother: null, counts: { biological: 0, legal: 0, social: 0 }
        };

        var children = _buildChildGroups(characterId, errors, summary.birthYear, historicalYear ? snapshotYear : null) || {
            biological: [], adopted: [], foster: [], guardianship: [],
            all: [], counts: { biological: 0, adopted: 0, foster: 0, guardianship: 0 }
        };

        var siblings = _buildSiblingGroup(characterId, errors, historicalYear ? snapshotYear : null) || {
            all: [], counts: { full: 0, halfMother: 0, halfFather: 0, adoptive: 0, step: 0 }
        };

        var grandchildren = _buildGrandchildrenGroup(characterId, errors, historicalYear ? snapshotYear : null) || [];
        var surrogacyChildren = _buildSurrogacyChildrenGroup(characterId, errors, readOnlySnapshot ? snapshotYear : null);
        var adoptedParents = _buildAdoptedParentsGroup(characterId, errors, historicalYear ? snapshotYear : null) || {
            all: [], adopted: [], guardianship: [], foster: []
        };

        var asChildFG = _buildAsChildFosterAndGuardianBlock(characterId, errors, historicalYear ? snapshotYear : null)
            || { fosterParents: [], guardians: [] };
        var partnerForBaby = _buildPartnerForBabyBlock(characterId, errors, historicalYear ? snapshotYear : null);

        var isOrphan = null;
        try {
            if (typeof FQ.isOrphan === 'function') {
                var livingIds = function (id) {
                    var s = CQ.getCharacterSummary(id);
                    if (!s || typeof s.isDeceased !== 'boolean') {
                        throw new Error('Current parent life state is unavailable.');
                    }
                    return s.isDeceased !== true;
                };
                var orphanResult = historicalYear && FQ.isOrphanAtYear
                    ? FQ.isOrphanAtYear(characterId, snapshotYear, function (id) {
                        var historical = CQ.getCharacterAtYear(id, snapshotYear);
                        if (!historical || typeof historical.isDeceased !== 'boolean') {
                            throw new Error('Selected-year parent life state is unavailable.');
                        }
                        return historical.isDeceased !== true;
                    })
                    : FQ.isOrphan(characterId, livingIds);
                isOrphan = typeof orphanResult === 'boolean' ? orphanResult : null;
            }
        } catch (e) { isOrphan = null; }

        return {
            characterId: characterId,
            snapshotYear: historicalYear ? snapshotYear : null,
            historicalSnapshot: readOnlySnapshot,
            identity: identityBlock,
            parents: parents,
            children: children,
            siblings: siblings,
            grandchildren: grandchildren,
            surrogacyChildren: surrogacyChildren,
            adoptedParents: adoptedParents,
            fosterAsChild: asChildFG.fosterParents,
            wardAsChild: asChildFG.guardians,
            partnerForBaby: partnerForBaby,
            isOrphan: isOrphan,
            errors: errors
        };
    }

    // =========================================================================
    // LOCATION
    // =========================================================================

    function _resolveCurrentLocationBlock(summary, characterId) {
        var resolved = null;

        if (typeof window.getCurrentLocationId === 'function' && summary) {
            try {
                var character = typeof window.getCharacterById === 'function'
                    ? window.getCharacterById(characterId) : null;
                var semantic = window.getCurrentLocationId(character || summary);
                if (typeof semantic === 'string' && semantic.length > 0) {
                    resolved = semantic;
                }
            } catch (e) { /* leave unresolved */ }
        }

        var name = resolved ? resolvePlaceName(resolved) : null;

        return {
            locationId: resolved,
            locationName: name || null,
            source: resolved ? (summary.birthplaceId === resolved ? 'birthplace' : 'move') : 'none',
            rawCurrentLocationId: null,
            resolvedDiffersFromRaw: false
        };
    }

    function _resolveBirthplaceBlock(summary) {
        if (!summary || !summary.birthplaceId) return { placeId: null, placeName: null };
        var placeName = null;
        try { placeName = resolvePlaceName(summary.birthplaceId); }
        catch (e) { placeName = summary.birthplaceId; }
        return { placeId: summary.birthplaceId, placeName: placeName || summary.birthplaceId };
    }

    function _resolveMovesBlock(characterId, errors) {
        return _safe('moves', function () {
            var moves = [];
            if (typeof CQ.getMoveHistory === 'function') {
                try { moves = CQ.getMoveHistory(characterId) || []; }
                catch (e) { moves = []; }
            }
            if (!Array.isArray(moves)) return [];
            var out = [];
            for (var i = 0; i < moves.length; i++) {
                var m = moves[i];
                if (!m || typeof m !== 'object') continue;
                out.push({
                    index: i,
                    year: _isMissing(m.year) ? null : m.year,
                    locationId: _isMissing(m.locationId) ? null : m.locationId,
                    locationName: _isMissing(m.locationName)
                        ? (m.locationId ? resolvePlaceName(m.locationId) : null)
                        : m.locationName,
                    fromLocationId: _isMissing(m.fromLocationId) ? null : m.fromLocationId,
                    fromLocationName: _isMissing(m.fromLocationName) ? null : m.fromLocationName,
                    note: _isMissing(m.note) ? null : m.note,
                    isBirthMove: m.isBirthMove === true,
                    timestamp: _isMissing(m.timestamp) ? null : m.timestamp
                });
            }
            out.sort(function (a, b) {
                var ya = typeof a.year === 'number' ? a.year : -Infinity;
                var yb = typeof b.year === 'number' ? b.year : -Infinity;
                if (ya !== yb) return ya - yb;
                return a.index - b.index;
            });
            return out;
        }, errors);
    }

    function _resolveHouseholdBlock(summary, errors) {
        return _safe('household', function () {
            if (typeof window.HouseholdQueries === 'undefined' || window.HouseholdQueries === null) {
                return {
                    available: false, reason: 'HouseholdQueries is not loaded',
                    householdId: null, householdName: null, role: null, isHead: false,
                    memberCount: 0, currentNameSince: null, currentLocationName: null
                };
            }

            var householdId = (summary && typeof summary.householdId === 'string' && summary.householdId.length > 0)
                ? summary.householdId
                : (summary && typeof summary.household === 'string' && summary.household.length > 0
                    ? summary.household : null);

            if (!householdId) {
                return {
                    available: true, householdId: null, householdName: null, role: null, isHead: false,
                    memberCount: 0, currentNameSince: null, currentLocationName: null
                };
            }

            var h = null;
            try { h = window.HouseholdQueries.getHousehold(householdId); }
            catch (e) { h = null; }

            if (!h) {
                return {
                    available: true, householdId: householdId, householdName: null, role: null, isHead: false,
                    memberCount: 0, currentNameSince: null, currentLocationName: null, danglingReference: true
                };
            }

            var role = null, isHead = false;
            if (Array.isArray(summary.householdHistory)) {
                for (var i = summary.householdHistory.length - 1; i >= 0; i--) {
                    var entry = summary.householdHistory[i];
                    if (!entry || entry.householdId !== householdId) continue;
                    if (entry.leftYear !== null && entry.leftYear !== undefined) continue;
                    if (typeof entry.role === 'string' && entry.role.length > 0) role = entry.role;
                    isHead = entry.isHead === true;
                    break;
                }
            }

            return {
                available: true, householdId: householdId, householdName: h.name || null,
                role: role, isHead: isHead,
                memberCount: typeof h.memberCount === 'number' ? h.memberCount : 0,
                currentNameSince: _isMissing(h.currentNameSince) ? null : h.currentNameSince,
                currentLocationName: h.locationName || null
            };
        }, errors);
    }

    function _resolveHouseholdMembersBlock(householdId, errors) {
        return _safe('householdMembers', function () {
            if (!_hasId(householdId)) return [];
            if (typeof window.HouseholdQueries === 'undefined' || window.HouseholdQueries === null) return [];
            if (typeof window.HouseholdQueries.getHouseholdMembers !== 'function') return [];
            var members = [];
            try { members = window.HouseholdQueries.getHouseholdMembers(householdId); }
            catch (e) { members = []; }
            if (!Array.isArray(members)) return [];
            var out = [];
            for (var i = 0; i < members.length; i++) {
                var m = members[i];
                if (!m || !_hasId(m.characterId)) continue;
                out.push({
                    characterId: m.characterId,
                    characterName: m.characterName || '',
                    name: (m.character && m.character.name) || '',
                    surname: (m.character && m.character.surname) || '',
                    age: (typeof m.age === 'number') ? m.age : null,
                    gender: (m.character && m.character.gender) || 'unknown',
                    isHead: m.isHead === true,
                    isDeceased: m.isDeceased === true,
                    isMissing: m.isMissing === true,
                    role: m.role || null,
                    type: m.type || null,
                    departmentId: m.departmentId || null,
                    joinedYear: _isMissing(m.joinedYear) ? null : m.joinedYear
                });
            }
            out.sort(function (a, b) {
                if (a.isHead !== b.isHead) return a.isHead ? -1 : 1;
                var an = (a.characterName || a.name || '').toLowerCase();
                var bn = (b.characterName || b.name || '').toLowerCase();
                return an.localeCompare(bn);
            });
            return out;
        }, errors);
    }

    function _resolveHouseholdHistoryBlock(summary, errors) {
        return _safe('householdHistory', function () {
            var raw = summary && Array.isArray(summary.householdHistory) ? summary.householdHistory : [];
            var structured = true;
            var out = [];
            for (var i = 0; i < raw.length; i++) {
                var e = raw[i];
                if (!e || typeof e !== 'object') {
                    if (typeof e === 'string') structured = false;
                    continue;
                }
                out.push({
                    householdId: _isMissing(e.householdId) ? null : e.householdId,
                    householdName: _isMissing(e.householdName) ? null : e.householdName,
                    joinedYear: _isMissing(e.joinedYear) ? null : e.joinedYear,
                    leftYear: _isMissing(e.leftYear) ? null : e.leftYear,
                    leftReason: _isMissing(e.leftReason) ? null : e.leftReason,
                    role: _isMissing(e.role) ? null : e.role,
                    isHead: e.isHead === true,
                    timestamp: _isMissing(e.timestamp) ? null : e.timestamp,
                    isCurrent: (e.leftYear === null || e.leftYear === undefined)
                });
            }
            out.sort(function (a, b) {
                var ja = typeof a.joinedYear === 'number' ? a.joinedYear : -Infinity;
                var jb = typeof b.joinedYear === 'number' ? b.joinedYear : -Infinity;
                return ja - jb;
            });
            return { entries: out, structured: structured };
        }, errors);
    }

    function _resolveResidencesBlock(householdId, errors) {
        return _safe('residences', function () {
            if (typeof window.ResidenceSystem === 'undefined' || window.ResidenceSystem === null) {
                return { available: false, reason: 'ResidenceSystem is not loaded', entries: [] };
            }
            if (!_hasId(householdId)) return { available: true, entries: [] };
            var residences = [];
            try { residences = window.ResidenceSystem.getResidencesByHousehold(householdId) || []; }
            catch (e) { residences = []; }
            if (!Array.isArray(residences)) residences = [];

            var entries = [];
            for (var i = 0; i < residences.length; i++) {
                var r = residences[i];
                if (!r || !_hasId(r.id)) continue;
                var unitNumber = null, unitId = null;
                try {
                    var units = window.ResidenceSystem.getUnits(r.id) || [];
                    for (var u = 0; u < units.length; u++) {
                        var unit = units[u];
                        if (unit && unit.householdId === householdId && !unit.isDemolished) {
                            unitNumber = unit.unitNumber;
                            unitId = unit.id;
                            break;
                        }
                    }
                } catch (e) { /* leave null */ }
                var unitStats = null;
                try { unitStats = window.ResidenceSystem.getUnitStats(r.id); }
                catch (e) { unitStats = null; }
                entries.push({
                    id: r.id,
                    name: r.name || r.id,
                    typeId: r.typeId || null,
                    typeName: r.typeName || null,
                    locationId: r.locationId || null,
                    locationName: r.locationName || null,
                    condition: r.condition || null,
                    isMultiUnit: r.isMultiUnit === true,
                    isVacant: r.isVacant === true,
                    isDemolished: r.isDemolished === true,
                    occupiedUnitNumber: unitNumber,
                    occupiedUnitId: unitId,
                    unitStats: unitStats,
                    estimatedValue: _isMissing(r.estimatedValue) ? null : r.estimatedValue,
                    builtYear: _isMissing(r.builtYear) ? null : r.builtYear
                });
            }
            entries.sort(function (a, b) {
                if (a.isDemolished !== b.isDemolished) return a.isDemolished ? 1 : -1;
                return (a.name || '').localeCompare(b.name || '');
            });
            return { available: true, entries: entries };
        }, errors);
    }

    function _resolveRelationshipClass(subjectId, targetId) {
        if (!_hasId(subjectId) || !_hasId(targetId)) return null;
        if (subjectId === targetId) return null;

        try {
            if (RQm && typeof RQm.getActiveCommittedPartners === 'function') {
                var committed = RQm.getActiveCommittedPartners(subjectId);
                if (Array.isArray(committed)) {
                    for (var i = 0; i < committed.length; i++) {
                        if (committed[i] && committed[i].partnerId === targetId) return 'spouse';
                    }
                }
            }
        } catch (e) { /* skip */ }

        try {
            if (typeof window.FamilyRules !== 'undefined' && window.FamilyRules !== null
                && typeof FQ.classifyKinship === 'function') {
                var k = FQ.classifyKinship(subjectId, targetId);
                if (k && k.type
                    && k.type !== window.FamilyRules.KINSHIP.SELF
                    && k.type !== window.FamilyRules.KINSHIP.UNRELATED) {
                    return 'blood';
                }
            }
        } catch (e) { /* skip */ }

        try {
            if (typeof FrQ.isFriends === 'function' && FrQ.isFriends(subjectId, targetId)) return 'relative';
        } catch (e) { /* skip */ }

        try {
            if (RQm && typeof RQm.getActiveRomanticRelationships === 'function') {
                var active = RQm.getActiveRomanticRelationships(subjectId);
                if (Array.isArray(active)) {
                    for (var j = 0; j < active.length; j++) {
                        var rel = active[j];
                        if (rel && rel.partnerId === targetId && rel.isCommitted !== true) return 'relative';
                    }
                }
            }
        } catch (e) { /* skip */ }

        try {
            if (AQ && typeof AQ.getActiveAffairs === 'function') {
                var affairs = AQ.getActiveAffairs(subjectId);
                if (Array.isArray(affairs)) {
                    for (var k = 0; k < affairs.length; k++) {
                        var a = affairs[k];
                        if (a.participantA === targetId || a.participantB === targetId) return 'relative';
                    }
                }
            }
        } catch (e) { /* skip */ }

        return null;
    }

    function _resolveRelationshipCirclesBlock(subjectId, memberIds, errors) {
        return _safe('relationshipCircles', function () {
            var byTargetId = {};
            if (!_hasId(subjectId) || !Array.isArray(memberIds)) return { byTargetId: byTargetId };
            for (var i = 0; i < memberIds.length; i++) {
                var targetId = memberIds[i];
                if (!_hasId(targetId)) continue;
                var cls = _resolveRelationshipClass(subjectId, targetId);
                if (cls) byTargetId[targetId] = cls;
            }
            return { byTargetId: byTargetId };
        }, errors);
    }

    function buildSkillsModel(characterId, snapshotYear) {
        if (!_hasId(characterId)) return null;
        var errors = {};
        if (typeof snapshotYear !== 'number' || !isFinite(snapshotYear) || Math.floor(snapshotYear) !== snapshotYear) {
            snapshotYear = _getCurrentYear();
        }
        var currentYear = _getCurrentYear();
        var historicalSnapshot = typeof snapshotYear === 'number' &&
            (typeof currentYear !== 'number' || snapshotYear !== currentYear);
        var character = null;
        try { character = window.CharacterState.getLiveCharacterForMutation(characterId); }
        catch (e) { errors.character = e.message || String(e); }
        if (!character) return null;
        function safe(key, fn, fallback) {
            try { return fn(); }
            catch (e) { errors[key] = e && e.message ? e.message : String(e); return fallback; }
        }

        // CharacterCommands currently exposes current subject progress and
        // literacy only. Never pass those mutable values off as a historical
        // snapshot when no dated projection exists.
        var progress = historicalSnapshot ? null : safe('subjectProgress', function () {
            return CC.getAllSubjectProgress(characterId);
        }, null);
        var literacyProgress = progress && progress.filter(function (p) {
            return String(p.key || p.subjectId || p.name || '').toLowerCase() === 'literacy';
        })[0] || null;
        var literacyLevel = literacyProgress && typeof literacyProgress.level === 'number'
            ? literacyProgress.level : 0;
        var literacy = historicalSnapshot ? null : {
            isLiterate: safe('literacy', function () { return CC.isLiterate(characterId); }, false) === true,
            literacyLevel: literacyLevel,
            tierLabel: skillTierLabel(literacyLevel),
            canTeach: literacyLevel >= 76
        };

        var professions = safe('professions', function () {
            return CC.getProfessions(characterId).map(function (p) {
                if (!p || (typeof p.startYear === 'number' && p.startYear > snapshotYear)) return null;
                if (historicalSnapshot) {
                    if (typeof CC.getProfessionAtYear !== 'function') return null;
                    var historical = CC.getProfessionAtYear(characterId, p.id, snapshotYear);
                    if (!historical || !historical.profession) return null;
                    var projected = historical.profession;
                    var level = typeof historical.skillLevel === 'number' ? historical.skillLevel : null;
                    return {
                        id: p.id,
                        roleName: p.name || p.roleName || p.id,
                        skillLevel: level,
                        tierLabel: typeof level === 'number' ? skillTierLabel(level) : 'Unknown',
                        historicalSkillUnknown: historical.historicalSkillUnknown === true,
                        primary: projected.primary === true,
                        historicalPrimaryUnknown: historical.historicalPrimaryUnknown === true,
                        specs: Array.isArray(projected.specs) ? projected.specs.slice() : [],
                        historicalSpecializationsUnknown: historical.historicalSpecializationsUnknown === true
                    };
                }
                var currentProjection = typeof CC.getProfessionAtYear === 'function'
                    ? CC.getProfessionAtYear(characterId, p.id, snapshotYear) : null;
                var currentLevel = currentProjection && typeof currentProjection.skillLevel === 'number'
                    ? currentProjection.skillLevel : p.skillLevel;
                return {
                    id: p.id, roleName: p.name || p.roleName || p.id,
                    skillLevel: currentLevel,
                    tierLabel: typeof currentLevel === 'number' ? skillTierLabel(currentLevel) : 'Unknown',
                    historicalSkillUnknown: !!(currentProjection && currentProjection.historicalSkillUnknown),
                    primary: p.primary === true,
                    historicalPrimaryUnknown: false,
                    specs: Array.isArray(p.specs) ? p.specs.slice() : [],
                    historicalSpecializationsUnknown: false
                };
            }).filter(Boolean);
        }, null);

        // These domains do not yet expose a complete selected-year read
        // contract to this view model. Keep the sections unavailable rather
        // than mixing present-day records into an earlier character snapshot.
        var traits = historicalSnapshot ? null
            : safe('traits', function () { return CC.getTraits(characterId); }, null);
        var education = historicalSnapshot ? null : safe('education', function () {
            var eq = window.EducationQueries;
            if (!eq || typeof eq.getStudentInstitutions !== 'function') return null;
            return eq.getStudentInstitutions(characterId);
        }, null);
        var educationHistory = historicalSnapshot ? null : safe('educationHistory', function () {
            var eh = window.EducationHistory;
            if (!eh || typeof eh.getCharacterEducationHistory !== 'function') return [];
            return eh.getCharacterEducationHistory(characterId);
        }, []);
        var apprenticeship = historicalSnapshot ? {
            available: false,
            reason: 'A complete selected-year apprenticeship projection is not yet connected to Character Skills.',
            master: null,
            apprentices: []
        } : safe('apprenticeship', function () {
            var aq = window.ApprenticeshipQueries;
            if (!aq || typeof aq.getApprenticeshipsByApprentice !== 'function'
                || typeof aq.getApprenticeshipsByMaster !== 'function') {
                return { available: false, reason: 'Apprenticeship query API is unavailable.', master: null, apprentices: [] };
            }
            var masters = aq.getApprenticeshipsByApprentice(characterId) || [];
            var apprentices = aq.getApprenticeshipsByMaster(characterId) || [];
            return {
                available: true,
                master: masters.length ? masters[0] : null,
                masters: masters,
                apprentices: apprentices
            };
        }, null);

        return {
            characterId: characterId,
            snapshotYear: snapshotYear,
            historicalSnapshot: historicalSnapshot,
            historicalSkillsPartiallyUnavailable: historicalSnapshot,
            historicalProfessionsMayBeIncomplete: historicalSnapshot,
            literacy: literacy,
            professions: professions,
            education: Array.isArray(education) ? education : education,
            educationHistory: Array.isArray(educationHistory) ? educationHistory : [],
            subjectProgress: progress && progress.map(function (p) {
                var level = typeof p.level === 'number' ? p.level : 0;
                return { name: p.name || p.subjectName || p.key, level: level,
                    tierLabel: skillTierLabel(level), lastStudied: p.lastStudied };
            }),
            apprenticeship: apprenticeship,
            traits: traits,
            errors: errors
        };
    }

    function buildOverviewModel(characterId, snapshotYear) {
        if (!_hasId(characterId)) return null;
        if (typeof snapshotYear !== 'number' || !isFinite(snapshotYear) || Math.floor(snapshotYear) !== snapshotYear) {
            snapshotYear = _getCurrentYear();
        }
        var historicalYear = typeof snapshotYear === 'number' && isFinite(snapshotYear) && Math.floor(snapshotYear) === snapshotYear;
        var summary = historicalYear
            ? (typeof CQ.getCharacterAtYear === 'function'
                ? CQ.getCharacterAtYear(characterId, snapshotYear) : null)
            : CQ.getCharacterSummary(characterId);
        if (!summary) return null;
        var groups = { family: [], romantic: [], social: [], professional: [] };
        var familySections = [
            { key: 'parents', label: 'Parents', rows: [] },
            { key: 'children', label: 'Children', rows: [] },
            { key: 'siblings', label: 'Siblings', rows: [] },
            { key: 'grandchildren', label: 'Grandchildren', rows: [] },
            { key: 'grandparents', label: 'Grandparents', rows: [] },
            { key: 'auntsUncles', label: 'Aunts / Uncles', rows: [] },
            { key: 'cousins', label: 'Cousins', rows: [] },
            { key: 'everyoneElse', label: 'Everyone else', rows: [] }
        ];
        var seen = {}, seenFamily = {};
        function add(category, id, label, status) {
            if (!_hasId(id) || id === characterId) return null;
            var key = category + ':' + id + ':' + label;
            if (seen[key]) return null;
            seen[key] = true;
            // A selected-year overview must never fall back to a live summary.
            // If the historical projection API is unavailable or has no record,
            // omit the row rather than presenting present-day age/status as history.
            var historicalOther = null;
            if (historicalYear) {
                if (typeof CQ.getCharacterAtYear !== 'function') return null;
                historicalOther = CQ.getCharacterAtYear(id, snapshotYear);
                if (!historicalOther) return null;
            }
            var other = historicalYear ? historicalOther : CQ.getCharacterSummary(id);
            if (!other) return null;
            var row = {
                id: id,
                name: other.fullName || [other.name, other.surname].filter(Boolean).join(' ') || id,
                age: typeof other.age === 'number' ? other.age : _computeAgeFromBirthYear(other.birthYear, other.isDeceased === true, other.deathYear, historicalYear ? snapshotYear : _getCurrentYear()),
                gender: other.gender || 'unknown',
                // Resolve rank labels from the selected year's dated definition.
                // Legacy ranks without a dated definition remain explicitly unknown.
                rank: resolveRankDisplay(other.rankId, snapshotYear),
                rankDefinitionHistoricalUnknown: snapshotYear !== _getCurrentYear()
                    && !!other.rankId && !resolveRankDisplay(other.rankId, snapshotYear),
                relationship: label,
                status: status || ''
            };
            groups[category].push(row);
            return row;
        }
        function addFamily(id, label, sectionKey) {
            if (!_hasId(id) || id === characterId || seenFamily[id]) return;
            var row = add('family', id, label || 'Relative');
            if (!row) return;
            seenFamily[id] = true;
            var section = familySections.find(function (item) { return item.key === sectionKey; });
            if (section) section.rows.push(row);
        }
        function addFamilyRows(rows, sectionKey, fallbackLabel) {
            (Array.isArray(rows) ? rows : []).forEach(function (item) {
                if (!item) return;
                var id = typeof item === 'string' ? item : (item.id || item.characterId || item.parentId || item.childId);
                addFamily(id, item.relationship || item.type || fallbackLabel, sectionKey);
            });
        }
        try {
            var family = buildFamilyModel(characterId, snapshotYear);
            var FQ = window.FamilyQueries;
            if (family) {
                addFamilyRows(family.parents && family.parents.all, 'parents', 'Parent');
                addFamilyRows(family.children && family.children.all, 'children', 'Child');
                addFamilyRows(family.surrogacyChildren, 'children', 'Surrogacy child');
                addFamilyRows(family.siblings && family.siblings.all, 'siblings', 'Sibling');
                addFamilyRows(family.grandchildren, 'grandchildren', 'Grandchild');
                if (FQ && typeof (historicalYear ? FQ.getGrandparentIdsAtYear : FQ.getGrandparentIds) === 'function') {
                    (historicalYear ? FQ.getGrandparentIdsAtYear(characterId, snapshotYear, 1) : FQ.getGrandparentIds(characterId, 1)).forEach(function (id) {
                        addFamily(id, 'Grandparent', 'grandparents');
                    });
                }
                if (FQ && typeof (historicalYear ? FQ.getAuntAndUncleIdsAtYear : FQ.getAuntAndUncleIds) === 'function') {
                    (historicalYear ? FQ.getAuntAndUncleIdsAtYear(characterId, snapshotYear) : FQ.getAuntAndUncleIds(characterId)).forEach(function (id) {
                        addFamily(id, 'Aunt / Uncle', 'auntsUncles');
                    });
                }
                if (FQ && typeof (historicalYear ? FQ.getCousinsAtYear : FQ.getCousins) === 'function') {
                    (historicalYear ? FQ.getCousinsAtYear(characterId, snapshotYear) : FQ.getCousins(characterId)).forEach(function (item) {
                        var label = item.degree === 1 && item.removed === 0
                            ? 'First cousin'
                            : (item.degree ? item.degree + '° cousin' : 'Cousin');
                        if (item.removed) label += ', ' + item.removed + ' removed';
                        addFamily(item.cousinId, label, 'cousins');
                    });
                }
                // Guardianship, foster/adoptive links and other family
                // connections not already classified above remain visible.
                // Adoptive parents are legal parents for the extended-family
                // overview. Include them in Parents, then derive their own
                // biological kin so an adopted character does not lose an
                // entire branch of their family tree.
                var adoptiveParents = family.adoptedParents && family.adoptedParents.all;
                addFamilyRows(adoptiveParents, 'parents', 'Adoptive parent');
                (Array.isArray(adoptiveParents) ? adoptiveParents : []).forEach(function (item) {
                    var adoptiveParentId = typeof item === 'string' ? item
                        : (item && (item.id || item.characterId || item.parentId));
                    if (!_hasId(adoptiveParentId) || !FQ) return;
                    if (typeof (historicalYear ? FQ.getGrandparentIdsAtYear : FQ.getGrandparentIds) === 'function') {
                        (historicalYear
                            ? FQ.getGrandparentIdsAtYear(adoptiveParentId, snapshotYear, 1)
                            : FQ.getGrandparentIds(adoptiveParentId, 1)
                        ).forEach(function (id) {
                            addFamily(id, 'Adoptive grandparent', 'grandparents');
                        });
                    }
                    if (typeof (historicalYear ? FQ.getAuntAndUncleIdsAtYear : FQ.getAuntAndUncleIds) === 'function') {
                        (historicalYear
                            ? FQ.getAuntAndUncleIdsAtYear(adoptiveParentId, snapshotYear)
                            : FQ.getAuntAndUncleIds(adoptiveParentId)
                        ).forEach(function (id) {
                            addFamily(id, 'Adoptive aunt / uncle', 'auntsUncles');
                        });
                    }
                    if (typeof (historicalYear ? FQ.getCousinsAtYear : FQ.getCousins) === 'function') {
                        (historicalYear
                            ? FQ.getCousinsAtYear(adoptiveParentId, snapshotYear)
                            : FQ.getCousins(adoptiveParentId)
                        ).forEach(function (item) {
                            var label = item.degree === 1 && item.removed === 0
                                ? 'Adoptive first cousin'
                                : 'Adoptive cousin';
                            addFamily(item.cousinId, label, 'cousins');
                        });
                    }
                });
                addFamilyRows(family.fosterAsChild, 'everyoneElse', 'Foster parent');
                addFamilyRows(family.wardAsChild, 'everyoneElse', 'Ward / guardian');
                if (FQ && typeof (historicalYear ? FQ.getNieceAndNephewIdsAtYear : FQ.getNieceAndNephewIds) === 'function') {
                    (historicalYear ? FQ.getNieceAndNephewIdsAtYear(characterId, snapshotYear) : FQ.getNieceAndNephewIds(characterId)).forEach(function (id) {
                        addFamily(id, 'Niece / Nephew', 'everyoneElse');
                    });
                }
            }
        } catch (e) {}
        var RQ = window.RelationshipQueries;
        // Historical Overview must not use the live relationship list when
        // the selected-year relationship projection is unavailable.
        var relationshipRecords = [];
        if (RQ) {
            if (historicalYear) {
                if (typeof RQ.getForCharacterAtYear === 'function') {
                    relationshipRecords = RQ.getForCharacterAtYear(characterId, snapshotYear) || [];
                }
            } else if (typeof RQ.getForCharacter === 'function') {
                relationshipRecords = RQ.getForCharacter(characterId) || [];
            }
        }
        if (relationshipRecords.length) {
            relationshipRecords.forEach(function (r) {
                var otherId = r.participantA === characterId ? r.participantB : r.participantA;
                var type = r.type || '';
                var category = /casual_dating|one_night_stand|committed/.test(type) ? 'romantic'
                    : /friendship|rivalry|enmity/.test(type) ? 'social'
                    : /apprenticeship|mastership|employment|guild_membership/.test(type) ? 'professional' : null;
                if (category) {
                    var status = r.status;
                    if (historicalYear && typeof r.endYear === 'number') {
                        status = r.endYear >= snapshotYear ? 'ongoing' : (r.status === 'widowed' ? 'widowed' : 'ended');
                    }
                    add(category, otherId, type.replace(/_/g, ' '), status);
                }
            });
        }
        Object.keys(groups).forEach(function (key) {
            groups[key].sort(function (a, b) { return a.name.localeCompare(b.name); });
        });
        familySections.forEach(function (section) {
            // Older relatives first within each relationship group. Unknown
            // ages remain at the bottom, with names as a stable tie-breaker.
            section.rows.sort(function (a, b) {
                var aa = typeof a.age === 'number' ? a.age : -Infinity;
                var ba = typeof b.age === 'number' ? b.age : -Infinity;
                return ba - aa || a.name.localeCompare(b.name);
            });
        });
        return { characterId: characterId, snapshotYear: historicalYear ? snapshotYear : null, groups: groups, familySections: familySections };
    }

    function buildLocationModel(characterId) {
        if (!_hasId(characterId)) return null;
        var summary;
        try { summary = CQ.getCharacterSummary(characterId); }
        catch (e) { return null; }
        if (!summary) return null;

        var errors = {};

        var identityBlock = _safe('identity', function () {
            return {
                id: summary.id,
                name: summary.name || '',
                surname: summary.surname || '',
                fullName: summary.fullName || summary.name || '',
                isDeceased: summary.isDeceased === true
            };
        }, errors);

        var currentLocationBlock = _safe('currentLocation',
            function () { return _resolveCurrentLocationBlock(summary, characterId); }, errors)
            || { locationId: null, locationName: null, source: 'none', rawCurrentLocationId: null, resolvedDiffersFromRaw: false };

        var birthplaceBlock = _safe('birthplace',
            function () { return _resolveBirthplaceBlock(summary); }, errors)
            || { placeId: null, placeName: null };

        var movesBlock = _resolveMovesBlock(characterId, errors) || [];

        var householdBlock = _resolveHouseholdBlock(summary, errors) || {
            available: false, reason: 'household block failed',
            householdId: null, householdName: null, role: null, isHead: false,
            memberCount: 0, currentNameSince: null, currentLocationName: null
        };

        var householdMembersBlock = householdBlock.householdId
            ? (_resolveHouseholdMembersBlock(householdBlock.householdId, errors) || [])
            : [];

        var householdHistoryBlock = _resolveHouseholdHistoryBlock(summary, errors) || { entries: [], structured: true };

        var residencesBlock = _resolveResidencesBlock(householdBlock.householdId, errors)
            || { available: false, reason: 'residences block failed', entries: [] };

        var memberIds = [];
        for (var m = 0; m < householdMembersBlock.length; m++) {
            if (householdMembersBlock[m] && householdMembersBlock[m].characterId) {
                memberIds.push(householdMembersBlock[m].characterId);
            }
        }
        var relationshipCirclesBlock = _resolveRelationshipCirclesBlock(characterId, memberIds, errors)
            || { byTargetId: {} };

        return {
            characterId: characterId,
            identity: identityBlock,
            currentLocation: currentLocationBlock,
            birthplace: birthplaceBlock,
            moves: movesBlock,
            household: householdBlock,
            householdMembers: householdMembersBlock,
            householdHistory: householdHistoryBlock.entries,
            householdHistoryStructured: householdHistoryBlock.structured === true,
            residences: residencesBlock,
            relationshipCircles: relationshipCirclesBlock,
            notes: typeof summary.notes === 'string' ? summary.notes : '',
            errors: errors
        };
    }

    window.CharacterViewModels = {
        buildOverviewModel: buildOverviewModel,
        buildSkillsModel: buildSkillsModel,
        resolveName: resolveName,
        resolvePlaceName: resolvePlaceName,
        resolveRankDisplay: resolveRankDisplay,
        skillTierLabel: skillTierLabel,
        compactRow: compactRow,
        buildIdentityModel: buildIdentityModel,
        buildFriendshipModel: buildFriendshipModel,
        buildRomanceModel: buildRomanceModel,
        buildFamilyModel: buildFamilyModel,
        buildLocationModel: buildLocationModel
    };

    if (typeof module !== 'undefined' && module.exports) {
        module.exports = window.CharacterViewModels;
    }
})();
