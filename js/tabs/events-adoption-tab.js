/**
 * =============================================================================
 * EVENTS ADOPTION TAB
 * js/tabs/events-adoption-tab.js
 * =============================================================================
 *
 * LOCATION: js/tabs/events-adoption-tab.js
 *
 * The Events Manager's Adoption tab. Renders every adoption metadata
 * record in the world, grouped by type (Legal Adoption / Guardianship
 * / Foster Care), sorted within each type group by status (active
 * first) and then by the caller-selected sort key. Provides filter
 * controls, a stats bar with adoption-specific counts, an inline
 * "New Adoption" creation block (child picker + adopter picker +
 * Create button), and per-row Edit / End actions.
 *
 * RENDERER CONTRACT (from EventsManagerBootstrap):
 *   fn(container, context)
 *   container  HTMLElement  -- already emptied by TabManager
 *   context    { locationId, locationName, eventsState }
 *              eventsState: { statsBar, ... } -- bootstrap-provided
 *              initial reads (may be absent; this tab computes its
 *              own adoption-specific stats bar regardless).
 *
 * DATA SOURCES:
 *   EventsQueries.getAdoptionRecords(locationId)
 *   EventsViewModels.toAdoptionRow / toAdoptionRows
 *                   .toAdoptionTypeFilterOptions
 *                   .toAdoptionStatusFilterOptions
 *                   .toAdoptionSortOptions
 *                   .toAdoptionStatsBarViewModel
 *                   .adoptionStatusPriority
 *   EventsUIList.renderAdoptionTabBody / renderOptionList
 *   UIState.getFilters / setFilters
 *   window.openCreateAdoptionModal(childId, adopterId, onSuccess)
 *   window.openEditAdoptionModal(adoptionId, onSuccess)
 *   window.openEndAdoptionModal(adoptionId, onSuccess)
 *   CharacterQueries.getAllCharacters  (for the inline pickers)
 *
 * FILTERS (persisted per location via UIState):
 *   search           string
 *   sortBy           'year' | 'childName' | 'adopterName'
 *   showAllLocations boolean (default true)
 *   collapsed        boolean (filters collapsed)
 *
 * ACTION SET:
 *   Per-row, on active records:   End Adoption, Edit
 *   Per-row, on ended/dissolved:  Edit only
 *     (endAdoptionMetadata refuses non-active records; showing an
 *      End button that always errors would be misleading)
 *
 * CREATE FLOW:
 *   The inline New Adoption block selects a child and one or two prospective parents. Both pickers are populated from
 *   CharacterQueries.getAllCharacters, filtered to living characters
 *   (the modals-character adoption modal requires living
 *   participants). On submit, the tab calls openCreateAdoptionModal
 *   with both ids resolved. The modal itself collects the record's
 *   type, role, year, and notes; the tab does not duplicate that
 *   form.
 *
 *   NOTE: openCreateAdoptionModal does NOT accept null ids -- it
 *   resolves _readSummary(childId) and fails immediately on a missing
 *   child. That is why this tab has an inline picker bar instead of
 *   delegating picker selection to the modal.
 *
 * DELEGATED EVENTS:
 *   One click listener on the tab container (attached once via
 *   container.__eventsAdoptionWired).
 *     data-action="match-selection" / "clear-selection"
 *     data-action="edit-adoption"     data-adoption-id=<id>
 *     data-action="end-adoption"      data-adoption-id=<id>
 *     data-action="refresh"
 *     data-action="clear-filters"
 *     data-action="toggle-collapse"
 *   Input/change listeners on the search box and filter selects are
 *   attached per render (they are new elements every render).
 *
 * FILTER APPLICATION:
 *   - type      narrows the rendered type groups (an empty type group
 *               is omitted entirely)
 *   - status    narrows the rows within each group
 *   - search    matches child name, child surname, adopter name,
 *               adopter surname
 *   The type grouping itself is stable: groups render in a fixed
 *   order (legal, guardianship, foster) regardless of filters or
 *   sort. Filters remove groups, they never reorder them.
 *
 * DEPENDENCIES (all soft; guarded at call time):
 *   - EventsQueries         REQUIRED
 *   - EventsViewModels      REQUIRED
 *   - EventsUIList          REQUIRED
 *   - EventsConstants       REQUIRED
 *   - TabManager            REQUIRED for registration
 *   - formatting.js escapeHtml  REQUIRED (via EventsUIList at load)
 *   - icons.js getIcon          REQUIRED (via EventsUIList at load)
 *   - ui.js showToast       OPTIONAL (silent if absent)
 *   - UIState               REQUIRED (filters persistence)
 *   - CharacterQueries      REQUIRED by the new-placement workspace
 *   - window.openCreateAdoptionModal OPTIONAL (toast if absent)
 *   - window.openEditAdoptionModal   OPTIONAL (toast if absent)
 *   - window.openEndAdoptionModal    OPTIONAL (toast if absent)
 *
 * TIME CONTRACT: uses window.getCurrentYear (no fallback).
 * ICON POLICY: no emojis, no Unicode glyphs. Icons via EventsUIList.icon.
 * =============================================================================
 *
 * REFACTOR HISTORY:
 *   Initial revision (Phase 3B).
 *     - Ported the create / edit / end adoption flows from
 *       modals-children-adoption.js into a per-row tab surface.
 *     - Inline New Adoption picker (two <select>s populated from
 *       CharacterQueries.getAllCharacters) is used INSTEAD of
 *       delegating picker selection to the modal, because
 *       openCreateAdoptionModal requires both ids.
 *     - Filters (search, sortBy, location scope) persist per-location
 *       via UIState (key: 'events-adoption:<locationId|all>').
 *     - Filters reset on location change via _lastPanelId.
 *     - Adapter-specific stats bar (Total / Active / Ended / Legal /
 *       Guardianship / Foster) is computed by
 *       toAdoptionStatsBarViewModel from the already-fetched
 *       records. The bootstrap's generic eventsState.statsBar is
 *       ignored.
 *     - Delegated click handler lives on the tab container,
 *       guarded by container.__eventsAdoptionWired.
 *     - Filter inputs wired per render (they're new elements).
 *     - Three-way empty state (no-adoptions / no-matches /
 *       unavailable).
 *     - No setTimeout. No document.getElementById outside
 *       _ensureStyles. No literal Unicode glyphs. No hardcoded
 *       colors. No inline writes.
 *     - Per-row action set: End + Edit on active; Edit only on
 *       inactive (endAdoptionMetadata refuses non-active records).
 * =============================================================================
 */

(function() {
    'use strict';

    // =========================================================================
    // 1. CONSTANTS
    // =========================================================================

    var TAB_ID = 'adoption';
    var SCOPE  = 'events';

    // =========================================================================
    // 2. DEPENDENCY ACCESSORS
    // =========================================================================

    function _queries()           { return window.EventsQueries || null; }
    function _vm()                { return window.EventsViewModels || null; }
    function _ui()                { return window.EventsUIList || null; }
    function _constants()         { return window.EventsConstants || null; }
    function _tabManager()        { return window.TabManager || null; }
    function _uiState()           { return window.UIState || null; }
    function _characterQueries()  { return window.CharacterQueries || null; }

    function _toast(msg, type) {
        if (typeof window.showToast === 'function') {
            window.showToast(msg, type);
        }
    }

    function _esc(v) {
        if (typeof window.escapeHtml === 'function') {
            return window.escapeHtml(v == null ? '' : String(v));
        }
        return '';
    }

    function _icon(name) {
        if (typeof window.getIcon === 'function') {
            return window.getIcon(name, 'CIRCLE');
        }
        return '';
    }

    // =========================================================================
    // 3. PANEL ID
    // =========================================================================

    function _panelId(locationId) {
        var C = _constants();
        var base = C ? C.panelIdFor(TAB_ID) : ('events-' + TAB_ID);
        return base + ':' + (locationId || 'all');
    }

    // =========================================================================
    // 4. FILTER STATE
    // =========================================================================

    var _state = null;
    var _lastPanelId = null;

    function _defaultFilters() {
        var C = _constants();
        if (C && typeof C.getDefaultFiltersForFacet === 'function') {
            return C.getDefaultFiltersForFacet(TAB_ID);
        }
        return {
            search: '',
            sortBy: 'year',
            locationId: null,
            showAllLocations: true,
            collapsed: false,
            collapsedGroups: {}
        };
    }

    function _readFilters(panelId) {
        var U = _uiState();
        if (!U) return _defaultFilters();
        var stored = U.getFilters(panelId);
        if (!stored || typeof stored !== 'object') return _defaultFilters();

        var base = _defaultFilters();
        for (var key in stored) {
            if (Object.prototype.hasOwnProperty.call(stored, key)) {
                base[key] = stored[key];
            }
        }
        return base;
    }

    function _writeFilters(panelId, filters) {
        var U = _uiState();
        if (!U) return;
        U.setFilters(panelId, filters);
    }

    // =========================================================================
    // 5. FILTER APPLICATION
    // =========================================================================
    //
    // Applies the visible search filter to the records.
    // Returns the filtered records (still sorted by the query layer
    // for stability; the grouping step does its own sorting within
    // each group).

    function _applyFilters(records, filters) {
        if (!Array.isArray(records)) return [];

        var search = (typeof filters.search === 'string')
            ? filters.search.trim().toLowerCase()
            : '';

        var filtered = [];
        for (var i = 0; i < records.length; i++) {
            var r = records[i];
            if (!r) continue;
            if (search.length > 0) {
                var child = r.child || null;
                var adopter = r.adopter || null;
                var childHay = child
                    ? ((child.name || '') + ' ' + (child.surname || '')).toLowerCase()
                    : '';
                var adopterHay = adopter
                    ? ((adopter.name || '') + ' ' + (adopter.surname || '')).toLowerCase()
                    : '';
                if (childHay.indexOf(search) === -1
                    && adopterHay.indexOf(search) === -1) {
                    continue;
                }
            }

            filtered.push(r);
        }
        return filtered;
    }

    // =========================================================================
    // 6. GROUPING
    // =========================================================================
    //
    // Groups the filtered rows by type, sorts within each group by
    // status priority (active first, then ended, then dissolved),
    // then by the caller-selected sortBy. The groups themselves
    // render in a fixed order (legal, guardianship, foster) so the
    // UI is stable across renders.
    //
    // The type group order is a UI contract: users learn "legal
    // adoptions appear first" and expect it to stay that way.

    var TYPE_GROUP_ORDER = ['legal', 'guardianship', 'foster'];

    function _groupByType(filteredRecords, filters) {
        var sortBy = filters.sortBy || 'year';
        var VM = _vm();

        var buckets = { legal: [], guardianship: [], foster: [] };

        for (var i = 0; i < filteredRecords.length; i++) {
            var r = filteredRecords[i];
            if (!r) continue;
            var bucket = buckets[r.type];
            if (!bucket) {
                // Unknown type (defensive): skip -- no group to add to.
                continue;
            }
            bucket.push(r);
        }

        // Sort within each bucket: status priority, then sortBy key.
        for (var t = 0; t < TYPE_GROUP_ORDER.length; t++) {
            var typeKey = TYPE_GROUP_ORDER[t];
            var list = buckets[typeKey];
            list.sort(function(a, b) {
                var pa = VM && typeof VM.adoptionStatusPriority === 'function'
                    ? VM.adoptionStatusPriority(a.status)
                    : 0;
                var pb = VM && typeof VM.adoptionStatusPriority === 'function'
                    ? VM.adoptionStatusPriority(b.status)
                    : 0;
                if (pa !== pb) return pa - pb;

                if (sortBy === 'childName') {
                    var an = a.child
                        ? ((a.child.name || '') + ' ' + (a.child.surname || '')).trim()
                        : '';
                    var bn = b.child
                        ? ((b.child.name || '') + ' ' + (b.child.surname || '')).trim()
                        : '';
                    return an.localeCompare(bn);
                }
                if (sortBy === 'adopterName') {
                    var aan = a.adopter
                        ? ((a.adopter.name || '') + ' ' + (a.adopter.surname || '')).trim()
                        : '';
                    var bbn = b.adopter
                        ? ((b.adopter.name || '') + ' ' + (b.adopter.surname || '')).trim()
                        : '';
                    return aan.localeCompare(bbn);
                }
                // year (default, descending -- newest first)
                var ya = (typeof a.year === 'number') ? a.year : 0;
                var yb = (typeof b.year === 'number') ? b.year : 0;
                if (ya !== yb) return yb - ya;
                return String(a.id).localeCompare(String(b.id));
            });
        }

        var groups = [];
        for (var g = 0; g < TYPE_GROUP_ORDER.length; g++) {
            var typeId = TYPE_GROUP_ORDER[g];
            var rows = buckets[typeId];
            if (rows.length === 0) continue;
            groups.push({
                typeId: typeId,
                typeLabel: VM && typeof VM.adoptionTypeLabel === 'function'
                    ? VM.adoptionTypeLabel(typeId)
                    : typeId,
                typeIconName: VM && typeof VM.adoptionTypeIconName === 'function'
                    ? VM.adoptionTypeIconName(typeId)
                    : 'ADOPTION_LEGAL',
                rows: rows
            });
        }

        return groups;
    }

    // =========================================================================
    // 7. EMPTY-STATE CASE DETECTION
    // =========================================================================
    //
    // Cases:
    //   'unavailable'   records query failed
    //   'no-adoptions'  zero records exist at all (before filters)
    //   'no-matches'    records exist but filters exclude all
    //   null            filtered records exist; render the groups

    function _detectEmptyState(recordsResult, totalRecordCount, filteredCount) {
        if (!recordsResult || recordsResult.available !== true) {
            return 'unavailable';
        }
        if (totalRecordCount === 0) return 'no-adoptions';
        if (filteredCount === 0) return 'no-matches';
        return null;
    }

    // =========================================================================
    // 8. INLINE NEW ADOPTION BLOCK
    // =========================================================================
    //
    // The create modal requires both ids. This block collects them
    // inline via two <select> pickers populated from
    // CharacterQueries.getAllCharacters, filtered to living
    // characters.
    //
    // If CharacterQueries is absent, the pickers render an
    // "unavailable" hint and the Create button is disabled. That is
    // a legitimate reduced-harness state, not an error.

    var _creationSelection = { childId: '', adopterIds: [], childrenFilter: 'all', parentTypeFilter: 'all', childAgeMin: '', childAgeMax: '' };
    var _pendingWorkspaceScroll = null;
    var _pendingWorkspaceFocus = null;

    function _captureWorkspaceScroll(container) {
        var columns = container ? container.querySelectorAll('.events-adoption-scroll') : [];
        _pendingWorkspaceScroll = {
            windowY: typeof window.scrollY === 'number' ? window.scrollY : 0,
            columns: Array.prototype.map.call(columns, function(el) { return el.scrollTop; })
        };
    }

    function _restoreWorkspaceScroll(container) {
        var focus = _pendingWorkspaceFocus;
        _pendingWorkspaceFocus = null;
        if (focus && container) {
            var candidates = container.querySelectorAll('[data-action]');
            for (var fi = 0; fi < candidates.length; fi++) {
                var candidate = candidates[fi];
                if (candidate.getAttribute('data-action') === focus.action &&
                    (candidate.getAttribute('data-id') || candidate.getAttribute('data-ids') || '') === focus.value) {
                    try { candidate.focus({ preventScroll: true }); } catch (e) { /* Keep scroll position on older browsers. */ }
                    break;
                }
            }
        }
        var saved = _pendingWorkspaceScroll;
        if (!saved || !container) return;
        _pendingWorkspaceScroll = null;
        // Restore after the replacement DOM has completed layout. Restoring
        // scrollTop synchronously here races the browser's layout pass, while
        // focusing without preventScroll can yank the whole workspace.
        var restore = function() {
            var columns = container.querySelectorAll('.events-adoption-scroll');
            for (var i = 0; i < columns.length && i < saved.columns.length; i++) {
                columns[i].scrollTop = saved.columns[i];
            }
            if (typeof window.scrollTo === 'function') window.scrollTo(0, saved.windowY);
        };
        if (typeof window.requestAnimationFrame === 'function') window.requestAnimationFrame(restore);
        else restore();
    }

    function _livingCharacters() {
        var CQ = _characterQueries();
        if (!CQ || typeof CQ.getAllCharacters !== 'function') return null;
        var all = CQ.getAllCharacters();
        if (!Array.isArray(all)) return null;
        var year = typeof window.getCurrentYear === 'function' ? window.getCurrentYear() : null;
        return all.filter(function(c) {
            return !!c && !!c.id && c.isDeleted !== true && c.isDeceased !== true;
        }).map(function(c) {
            if (typeof c.age === 'number' || typeof c.birthYear !== 'number' || typeof year !== 'number') return c;
            return Object.assign({}, c, { age: year - c.birthYear });
        });
    }

    function _personName(c) {
        return ((c && c.name) || '') + ((c && c.surname) ? ' ' + c.surname : '');
    }
    function _personLocation(c) {
        var id = c && window.getCurrentLocationId(c);
        var LQ = window.LocationQueries;
        if (id && LQ && typeof LQ.getPlaceById === 'function') {
            var place = LQ.getPlaceById(id);
            if (place) return place.displayName || place.name || id;
        }
        return id ? 'Missing location' : 'Location unknown';
    }
    function _parentsFor(c) {
        var FQ = window.FamilyQueries;
        if (!FQ || typeof FQ.hasAnyParent !== 'function') return true;
        return FQ.hasAnyParent(c.id) !== false;
    }
    function _genderSymbol(person) {
        var gender = String(person && person.gender || '').toLowerCase();
        return gender === 'male' ? '♂' : gender === 'female' ? '♀' : '⚥';
    }
    var MIN_PARENT_AGE = 13;
    // Under-13s are never offered as parents, today or (if a child is picked)
    // at the time that child was born. Unknown ages are left to the user.
    function _canParent(person, child) {
        if (typeof person.age === 'number' && person.age < MIN_PARENT_AGE) return false;
        var gap = _ageAtBirth(person, child);
        return gap === null || gap >= MIN_PARENT_AGE;
    }
    function _ageAtBirth(parent, child) {
        if (!parent || !child || typeof parent.birthYear !== 'number' || typeof child.birthYear !== 'number') return null;
        return child.birthYear - parent.birthYear;
    }
    function _couples(characters) {
        var RQ = window.RomanceQueries, seen = {}, out = [];
        if (!RQ || (typeof RQ.getRomanticRelationships !== 'function' && typeof RQ.getActiveRomanticRelationships !== 'function')) return out;
        var byId = {};
        characters.forEach(function(c) { byId[c.id] = c; });
        characters.forEach(function(c) {
            (typeof RQ.getRomanticRelationships === 'function' ? RQ.getRomanticRelationships(c.id) : RQ.getActiveRomanticRelationships(c.id) || []).forEach(function(rel) {
                // Adoption candidates are couples, not every pair who ever
                // had a romantic encounter. Casual dating and one-night
                // stands are explicitly excluded; committed relationships
                // remain eligible, including historical committed records.
                if (rel.isCommitted !== true) return;
                var id = rel.partnerId;
                if (!id || id === c.id || !byId[id]) return;
                var key = [c.id,id].sort().join('|');
                if (seen[key]) return;
                seen[key] = true;
                var other = byId[id];
                var pair = [c, other];
                pair.startYear = typeof rel.startYear === 'number' ? rel.startYear : null;
                pair.forEach(function(person) {
                    var history = typeof RQ.getRomanticRelationships === 'function'
                        ? RQ.getRomanticRelationships(person.id) : RQ.getActiveRomanticRelationships(person.id) || [];
                    var matching = history.filter(function(item) { return item.partnerId === (person.id === c.id ? other.id : c.id); });
                    matching.sort(function(a, b) { return (Number(b.startYear) || -1) - (Number(a.startYear) || -1); });
                    if (matching.length && typeof matching[0].startYear === 'number') pair.startYear = matching[0].startYear;
                });
                pair.isDifferentSex = (String(c.gender || '').toLowerCase() === 'male' && String(other.gender || '').toLowerCase() === 'female') ||
                    (String(c.gender || '').toLowerCase() === 'female' && String(other.gender || '').toLowerCase() === 'male');
                var FQ = window.FamilyQueries;
                var childIds = {};
                if (FQ && typeof FQ.getChildIds === 'function') {
                    pair.forEach(function(person) {
                        (FQ.getChildIds(person.id) || []).forEach(function(childId) { childIds[childId] = true; });
                    });
                }
                pair.childrenCount = Object.keys(childIds).length;
                pair.hasChildren = pair.childrenCount > 0;
                pair.oldestAge = Math.max(Number(c.age) || -1, Number(other.age) || -1);
                out.push(pair);
            });
        });
        out.sort(function(a,b) {
            if (a.childrenCount !== b.childrenCount) return a.childrenCount - b.childrenCount;
            return b.oldestAge - a.oldestAge;
        });
        return out;
    }
    function _kinshipLabel(childId, adopterId) {
        var FQ = window.FamilyQueries;
        if (!FQ || typeof FQ.classifyKinship !== 'function') return '';
        var k = FQ.classifyKinship(childId, adopterId);
        if (!k) return '';
        var type = String(k.type || '').toLowerCase().replace(/_/g,' ');
        if (type === 'unrelated') return '';
        if (type === 'cousin') return (k.degree || 1) + ' degree cousin' + (k.removed ? ', removed ' + k.removed : '');
        return type;
    }
    function _candidateCard(label, ids, child, people, hasChildren, startYear, kind) {
        var shared = child && people.length && people.every(function(p){return child.locationId && p.locationId === child.locationId;});
        var familyIndicator = kind === 'couple'
            ? '<span class="events-adoption-couple-children" title="Children shared or recorded for either partner">'+_icon('FAMILY_TREE')+'<span>'+(function(n){return n+(n===1?' child':' children');})((people && people.length) ? (function(){ var FQ=window.FamilyQueries, ids={}; if(FQ&&typeof FQ.getChildIds==='function') people.forEach(function(p){(FQ.getChildIds(p.id)||[]).forEach(function(id){ids[id]=true;});}); return Object.keys(ids).length; })() : 0)+'</span></span>'
            : '';
        var kin = child ? people.map(function(p){return _kinshipLabel(child.id,p.id);}).filter(Boolean) : [];
        var aids = [];
        if (typeof startYear === 'number') aids.push('<span class="events-adoption-aid">Relationship since '+_esc(startYear)+'</span>');
        if (child) {
            people.forEach(function(p) {
                var ageAtBirth = _ageAtBirth(p, child);
                if (ageAtBirth !== null) aids.push('<span class="events-adoption-aid">'+_esc(_personName(p))+' was '+_esc(ageAtBirth)+' when child was born</span>');
            });
        }
        if (shared) aids.push('<span class="events-adoption-aid">Same location</span>');
        if (kin.length) aids.push('<span class="events-adoption-aid">Family: '+_esc(kin.join(' / '))+'</span>');
        return '<button type="button" class="events-adoption-candidate'+(ids.join('|')===_creationSelection.adopterIds.join('|')?' is-selected':'')+'" data-action="select-adopters" data-name="'+_esc(people.map(_personName).join(' ').toLowerCase())+'" data-ids="'+_esc(ids.join('|'))+'" data-kind="'+_esc(kind||'')+'"><strong class="events-adoption-candidate__title">'+_esc(label)+familyIndicator+'</strong><small>'+people.map(function(p){return _esc((p.age == null?'Age unknown':p.age+' years')+' · '+_personLocation(p));}).join('<br>')+'</small>'+aids.map(function(x){return x;}).join('')+'</button>';
    }
    function _renderMatchBar(characters) {
        var child = characters.find(function(c){return c.id===_creationSelection.childId;}) || null;
        var adopters = _creationSelection.adopterIds.map(function(id){return characters.find(function(c){return c.id===id;});}).filter(Boolean);
        var ready = !!child && adopters.length > 0 && adopters.length <= 2;
        function step(n, label, value, hint) {
            return '<span class="events-adoption-step'+(value?' is-done':'')+'"><b>'+n+'</b><span><small>'+label+'</small><strong>'+_esc(value || hint)+'</strong></span></span>';
        }
        return '<div class="events-adoption-match-bar">'+
            step(1,'Child',child?_personName(child):'','Pick someone below')+
            step(2,'Parent(s)',adopters.map(_personName).join(' + '),'Pick a couple or single')+
            '<span class="events-adoption-match-bar__buttons"><button type="button" data-action="match-selection"'+(ready?'':' disabled')+'>Match</button>'+
            '<button type="button" class="events-adoption-match-bar__clear" data-action="clear-selection"'+(child||adopters.length?'':' disabled')+'>Unselect</button></span></div>';
    }
    function _searchBox(key, label) {
        return '<input type="search" class="events-adoption-quicksearch" data-quicksearch="'+key+'" placeholder="'+label+'" aria-label="'+label+'" value="'+_esc(_creationSelection[key]||'')+'">';
    }
    function _wireQuickSearch(container) {
        var boxes = container.querySelectorAll('[data-quicksearch]');
        Array.prototype.forEach.call(boxes, function(box) {
            function apply() {
                var query = String(box.value || '').trim().toLowerCase();
                _creationSelection[box.getAttribute('data-quicksearch')] = box.value || '';
                var column = box.closest('.events-adoption-column');
                Array.prototype.forEach.call(column.querySelectorAll('[data-name]'), function(card) {
                    card.hidden = !!query && card.getAttribute('data-name').indexOf(query) === -1;
                });
                Array.prototype.forEach.call(column.querySelectorAll('.events-adoption-group-of'), function(group) {
                    group.hidden = !group.querySelector('[data-name]:not([hidden])');
                });
            }
            box.addEventListener('input', apply);
            apply();
        });
    }
    function _renderNewAdoptionBlock() {
        var characters = _livingCharacters();
        if (!Array.isArray(characters)) return '<div class="events-adoption-new">Character picker unavailable.</div>';
        var withParents = _creationSelection.includeParented === true;
        var minChildAge = _creationSelection.childAgeMin === '' ? null : Number(_creationSelection.childAgeMin);
        var maxChildAge = _creationSelection.childAgeMax === '' ? null : Number(_creationSelection.childAgeMax);
        var eligible = characters.filter(function(c){
            if (!withParents && _parentsFor(c)) return false;
            if (minChildAge !== null && (!Number.isFinite(minChildAge) || typeof c.age !== 'number' || c.age < minChildAge)) return false;
            if (maxChildAge !== null && (!Number.isFinite(maxChildAge) || typeof c.age !== 'number' || c.age > maxChildAge)) return false;
            return true;
        });
        eligible.sort(function(a,b) {
            var aa = typeof a.age === 'number' ? a.age : -1;
            var ba = typeof b.age === 'number' ? b.age : -1;
            return ba-aa || String(a.name||'').localeCompare(String(b.name||''));
        });
        var child = characters.find(function(c){return c.id===_creationSelection.childId;}) || null;
        var prospective = characters.filter(function(c){return c.id !== _creationSelection.childId && _canParent(c, child);});
        // A change of child can rule out parents picked earlier.
        _creationSelection.adopterIds = _creationSelection.adopterIds.filter(function(id){return prospective.some(function(c){return c.id===id;});});
        var couples = _couples(prospective);
        var childFilter = _creationSelection.childrenFilter || 'all';
        var parentTypeFilter = _creationSelection.parentTypeFilter || 'all';
        var matchingCouples = couples.filter(function(pair) {
            if (childFilter === 'none' && pair.childrenCount !== 0) return false;
            if (childFilter === 'one' && pair.childrenCount !== 1) return false;
            if (childFilter === 'two' && pair.childrenCount !== 2) return false;
            if (childFilter === 'three-plus' && pair.childrenCount < 3) return false;
            if (parentTypeFilter === 'different-sex' && !pair.isDifferentSex) return false;
            if (parentTypeFilter === 'same-sex' && pair.isDifferentSex) return false;
            return true;
        });
        var coupledIds = {};
        couples.forEach(function(pair){pair.forEach(function(p){coupledIds[p.id]=true;});});
        var singles = prospective.filter(function(c){return !coupledIds[c.id];});
        singles.sort(function(a,b){return (Number(b.age)||-1)-(Number(a.age)||-1);});
        var html = '<section class="events-adoption-new"><div class="events-adoption-new__header">'+_icon('ADOPTION_LEGAL')+'<span>New placement</span></div>'+_renderMatchBar(characters)+'<div class="events-adoption-columns">';
        html += '<div class="events-adoption-column events-adoption-column--orphans"><h4>1 · Child ('+eligible.length+')</h4>'+_searchBox('childSearch','Find the child by name');
        html += '<label class="events-adoption-show-singles"><input type="checkbox" class="ev-adoption-input" data-input="include-parented"'+(withParents?' checked':'')+'> Include people who already have parents</label>';
        html += '<div class="events-adoption-age-filters" aria-label="Filter children by age">';
        html += '<label>Minimum age <input type="number" class="ev-adoption-input" data-input="child-age-min" min="0" max="150" step="1" inputmode="numeric" value="'+_esc(_creationSelection.childAgeMin)+'"></label>';
        html += '<label>Maximum age <input type="number" class="ev-adoption-input" data-input="child-age-max" min="0" max="150" step="1" inputmode="numeric" value="'+_esc(_creationSelection.childAgeMax)+'"></label>';
        html += '</div>';
        html += '<div class="events-adoption-scroll">';
        html += eligible.map(function(person) {
            var FQ = window.FamilyQueries;
            var parents = withParents && FQ && typeof FQ.getAllParentIds === 'function'
                ? (FQ.getAllParentIds(person.id) || []).map(function(id){var p=_characterQueries().getCharacterSummary(id);return p?_personName(p):'';}).filter(Boolean) : [];
            return '<button type="button" class="events-adoption-candidate events-adoption-orphan'+(person.id===_creationSelection.childId?' is-selected':'')+'" data-action="select-adoptee" data-id="'+_esc(person.id)+'" data-name="'+_esc(_personName(person).toLowerCase())+'"><strong>'+_genderSymbol(person)+' '+_esc(_personName(person))+'</strong><small>'+_esc(person.age == null?'Age unknown':person.age+' years')+' · '+_esc(_personLocation(person))+'</small>'+(parents.length?'<small>Parents: '+_esc(parents.join(', '))+'</small>':'')+'</button>';
        }).join('') || '<p class="events-adoption-empty">No people without recorded parents.</p>';
        html += '</div></div><div class="events-adoption-column events-adoption-column--prospects"><h4>2 · Parent(s), aged '+MIN_PARENT_AGE+'+</h4>'+_searchBox('parentSearch','Find a parent by name');
        html += '<label class="events-adoption-children-filter">Children <select class="ev-adoption-input" data-input="couple-children"><option value="all"'+(childFilter==='all'?' selected':'')+'>Any number</option><option value="none"'+(childFilter==='none'?' selected':'')+'>No children</option><option value="one"'+(childFilter==='one'?' selected':'')+'>1 child</option><option value="two"'+(childFilter==='two'?' selected':'')+'>2 children</option><option value="three-plus"'+(childFilter==='three-plus'?' selected':'')+'>3+ children</option></select></label>';
        html += '<label class="events-adoption-children-filter">Parent type <select class="ev-adoption-input" data-input="parent-type"><option value="all"'+(parentTypeFilter==='all'?' selected':'')+'>All</option><option value="different-sex"'+(parentTypeFilter==='different-sex'?' selected':'')+'>Different-sex couples</option><option value="same-sex"'+(parentTypeFilter==='same-sex'?' selected':'')+'>Same-sex couples</option><option value="singles"'+(parentTypeFilter==='singles'?' selected':'')+'>Singles</option></select></label>';
        html += '<div class="events-adoption-scroll">';
        function group(title, cards) {
            return cards.length ? '<div class="events-adoption-group-of"><h5>'+title+' ('+cards.length+')</h5>'+cards.join('')+'</div>' : '';
        }
        function coupleCard(pair) {
            return _candidateCard(_genderSymbol(pair[0])+' '+_personName(pair[0])+' + '+_genderSymbol(pair[1])+' '+_personName(pair[1]),pair.map(function(p){return p.id;}),child,pair,pair.hasChildren,pair.startYear,'couple');
        }
        var showDifferentSex = parentTypeFilter === 'all' || parentTypeFilter === 'different-sex';
        var showSameSex = parentTypeFilter === 'all' || parentTypeFilter === 'same-sex';
        var showSingles = parentTypeFilter === 'all' || parentTypeFilter === 'singles';
        var groups = (showDifferentSex ? group('Different-sex couples', matchingCouples.filter(function(pair){return pair.isDifferentSex;}).map(coupleCard)) : '') +
            (showSameSex ? group('Same-sex / other couples', matchingCouples.filter(function(pair){return !pair.isDifferentSex;}).map(coupleCard)) : '') +
            (showSingles ? group('Singles', singles.map(function(person){return _candidateCard(_genderSymbol(person)+' '+_personName(person),[person.id],child,[person],false,null,'single');})) : '');
        html += groups || '<p class="events-adoption-empty">No one old enough to be a parent.</p>';
        html += '</div></div></div></section>';
        return html;
    }
    // =========================================================================
    // 9. FILTER BAR
    // =========================================================================

    function _renderFilterBar(context, filters) {
        var C = _constants();
        var VM = _vm();
        var U = _ui();
        if (!C || !VM || !U) return '';

        var sortOpts = VM.toAdoptionSortOptions(filters.sortBy);

        var showAllLocations = filters.showAllLocations === true;
        var locationName = (context && context.locationName) ? context.locationName : '';
        var collapsed = filters.collapsed === true;
        var collapseIconName = collapsed ? 'CHEVRON_DOWN' : 'CHEVRON_UP';

        var html = '';
        html += '<div class="events-filters events-filters--adoption">';

        // Header line
        html += '<div class="events-filters__header">';
        html += '<button type="button" class="events-filters__collapse" ' +
            'data-action="toggle-collapse" aria-label="Toggle filters">' +
            _icon(collapseIconName) +
            '<span>Filters</span>' +
            '</button>';

        html += '<label class="events-filters__scope">';
        html += '<input type="checkbox" class="ev-adoption-input" ' +
            'data-input="show-all-locations"' +
            (showAllLocations ? ' checked' : '') + '>';
        html += '<span>Show all locations</span>';
        html += '</label>';

        if (!showAllLocations && locationName) {
            html += '<span class="events-filters__scope-name">' +
                _esc(locationName) + '</span>';
        }

        html += '<span class="events-filters__spacer"></span>';

        html += '<button type="button" class="events-filters__clear" ' +
            'data-action="clear-filters" aria-label="Clear filters">' +
            _icon('X_HEAVY') +
            '<span>Clear</span>' +
            '</button>';
        html += '<button type="button" class="events-filters__refresh" ' +
            'data-action="refresh" aria-label="Refresh">' +
            _icon('REFRESH') +
            '<span>Refresh</span>' +
            '</button>';
        html += '</div>';

        // Body of filters (collapses)
        html += '<div class="events-filters__body"' +
            (collapsed ? ' hidden' : '') + '>';

        html += '<input type="search" class="ev-adoption-input events-filters__search" ' +
            'data-input="search" placeholder="Search by name…" ' +
            'value="' + _esc(filters.search || '') + '">';

        html += '<select class="ev-adoption-input events-filters__select" data-input="sortBy">' +
            U.renderOptionList(sortOpts) + '</select>';

        var locationOptions = typeof window.buildLocationDropdown === 'function'
            ? window.buildLocationDropdown(filters.locationId || '', null, true)
            : '<option value="">All locations</option>';
        html += '<select class="ev-adoption-input events-filters__select" data-input="locationId" aria-label="Filter adoptions by location">' +
            locationOptions + '</select>';

        html += '</div>';
        html += '</div>';
        return html;
    }

    // =========================================================================
    // 10. MAIN RENDER
    // =========================================================================

    function renderAdoptionTab(container, context) {
        if (!container) return;

        var q = _queries();
        var VM = _vm();
        var U = _ui();
        var C = _constants();

        if (!q || !VM || !U || !C) {
            container.innerHTML =
                '<div class="events-unavailable">' +
                _esc('Events module is not fully loaded. Check that ' +
                     'events-constants.js, events-queries.js, ' +
                     'events-view-models.js, events-ui-list.js are loaded.') +
                '</div>';
            return;
        }

        // Resolve scope + filters
        var locationId = (context && context.locationId) || null;
        var panelId = _panelId(locationId);
        if (_lastPanelId !== panelId) {
            _state = _readFilters(panelId);
            _lastPanelId = panelId;
        }
        if (!_state) _state = _defaultFilters();

        // Fetch
        var effectiveLocationId = _state.showAllLocations ? null : (_state.locationId || locationId);
        var result = q.getAdoptionRecords(effectiveLocationId);

        if (!result || result.available !== true) {
            container.innerHTML =
                '<div class="events-unavailable">' +
                _esc('Adoption records are not available: ' +
                     (result && result.reason ? result.reason : 'unknown')) +
                '</div>';
            return;
        }

        var records = Array.isArray(result.records) ? result.records : [];
        var totalRecordCount = records.length;

        // Filter + group
        var filtered = _applyFilters(records, _state);
        var typeGroups = _groupByType(filtered, _state);

        // Empty state detection
        var emptyState = _detectEmptyState(result, totalRecordCount, filtered.length);
        var emptyStateOptions = emptyState
            ? _emptyStateOptions(emptyState)
            : null;

        // Adoption-specific stats bar (computed from the RAW records,
        // not the filtered set -- the stats bar describes the world,
        // the filters narrow the list below it).
        var statsBar = VM.toAdoptionStatsBarViewModel(records);

        // Build the HTML
        var filterBarHtml = _renderFilterBar(
            { locationId: locationId, locationName: context && context.locationName },
            _state
        );
        var newAdoptionHtml = _renderNewAdoptionBlock();
        var bodyHtml = U.renderAdoptionTabBody({
            statsBar: statsBar,
            typeGroups: typeGroups,
            collapsedGroups: _state.collapsedGroups || {},
            emptyState: emptyState,
            emptyStateOptions: emptyStateOptions
        });

        container.innerHTML =
            '<div class="events-adoption-tab">' +
            newAdoptionHtml +
            '<h3 class="events-adoption-records-title">Placement records</h3>' +
            filterBarHtml +
            bodyHtml +
            '</div>';
        _wireQuickSearch(container);
        _restoreWorkspaceScroll(container);

        // Wire
        _wireFilterInputs(container, locationId);
        _wireDelegatedHandlers(container, locationId);
    }

    function _emptyStateOptions(caseId) {
        var options = {};
        if (caseId === 'no-matches') {
            options.extraHint = 'Try clearing filters or widening the search.';
        }
        if (caseId === 'no-adoptions') {
            options.extraHint = 'Use the New Adoption block above to create one.';
        }
        return options;
    }

    // =========================================================================
    // 11. FILTER INPUT WIRING (per-render, fresh elements)
    // =========================================================================

    function _wireFilterInputs(container, locationId) {
        var U = _uiState();
        if (!U) return;

        var panelId = _panelId(locationId);

        function commit(patch) {
            for (var key in patch) {
                if (Object.prototype.hasOwnProperty.call(patch, key)) {
                    _state[key] = patch[key];
                }
            }
            _writeFilters(panelId, _state);
            _refresh();
        }

        var inputs = container.querySelectorAll('.ev-adoption-input');
        for (var i = 0; i < inputs.length; i++) {
            (function(input) {
                var key = input.getAttribute('data-input');
                if (!key) return;
                if (key === 'new-child-id' || key === 'new-adopter-id') return;

                // Search input: debounced.
                if (input.type === 'search') {
                    var timer = null;
                    input.addEventListener('input', function() {
                        if (timer) clearTimeout(timer);
                        timer = setTimeout(function() {
                            timer = null;
                            commit({ search: input.value || '' });
                        }, 200);
                    });
                    return;
                }

                if (input.type === 'checkbox') {
                    input.addEventListener('change', function() {
                        if (key === 'include-parented') {
                            _creationSelection.includeParented = input.checked === true;
                            _refresh();
                            return;
                        }
                        if (key === 'show-all-locations') {
                            commit({ showAllLocations: input.checked === true });
                            return;
                        }
                    });
                    return;
                }

                if (input.type === 'number' && (key === 'child-age-min' || key === 'child-age-max')) {
                    input.addEventListener('change', function() {
                        var value = String(input.value || '').trim();
                        if (key === 'child-age-min') _creationSelection.childAgeMin = value;
                        else _creationSelection.childAgeMax = value;
                        _refresh();
                    });
                    return;
                }

                if (input.tagName === 'SELECT') {
                    input.addEventListener('change', function() {
                        if (key === 'couple-children') {
                            _creationSelection.childrenFilter = input.value || 'all';
                            _refresh();
                            return;
                        }
                        if (key === 'parent-type') {
                            _creationSelection.parentTypeFilter = input.value || 'all';
                            _refresh();
                            return;
                        }
                        if (key === 'locationId') {
                            var selectedLocationId = input.value || null;
                            commit({ locationId: selectedLocationId, showAllLocations: !selectedLocationId });
                            return;
                        }
                        var patch = {};
                        patch[key] = input.value;
                        commit(patch);
                    });
                    return;
                }
            })(inputs[i]);
        }
    }

    // =========================================================================
    // 12. DELEGATED CLICK HANDLER
    // =========================================================================

    function _wireDelegatedHandlers(container, locationId) {
        if (container.__eventsAdoptionWired) return;
        container.__eventsAdoptionWired = true;

        container.addEventListener('click', function(e) {
            var target = e.target;
            if (!target || typeof target.closest !== 'function') return;

            var actionEl = target.closest('[data-action]');
            if (!actionEl || !container.contains(actionEl)) return;

            var action = actionEl.getAttribute('data-action');

            if (action === 'select-adoptee') {
                e.preventDefault();
                // Child and adopter picks are independent. Changing the child
                // must not silently discard the selected parent(s).
                _captureWorkspaceScroll(container);
                _pendingWorkspaceFocus = { action: 'select-adoptee', value: actionEl.getAttribute('data-id') || '' };
                _creationSelection.childId = actionEl.getAttribute('data-id') || '';
                _refresh();
                return;
            }
            if (action === 'select-adopters') {
                e.preventDefault();
                _captureWorkspaceScroll(container);
                _pendingWorkspaceFocus = { action: 'select-adopters', value: actionEl.getAttribute('data-ids') || '' };
                var ids = (actionEl.getAttribute('data-ids') || '').split('|').filter(Boolean);
                _creationSelection.adopterIds = ids.join('|') === _creationSelection.adopterIds.join('|') ? [] : ids;
                _refresh();
                return;
            }

            if (action === 'match-selection') {
                e.preventDefault();
                _handleMatchSelection(container);
                return;
            }
            if (action === 'clear-selection') {
                e.preventDefault();
                _creationSelection.childId = '';
                _creationSelection.adopterIds = [];
                _refresh();
                return;
            }

            if (action === 'edit-adoption') {
                e.preventDefault();
                e.stopPropagation();
                var editId = actionEl.getAttribute('data-adoption-id');
                if (editId) _openEditAdoption(editId);
                return;
            }

            if (action === 'set-birth-parents') {
                e.preventDefault();
                e.stopPropagation();
                var parentRecordId = actionEl.getAttribute('data-adoption-id');
                if (parentRecordId) _openBirthParents(parentRecordId);
                return;
            }

            if (action === 'end-adoption') {
                e.preventDefault();
                e.stopPropagation();
                var endId = actionEl.getAttribute('data-adoption-id');
                if (endId) _openEndAdoption(endId);
                return;
            }

            if (action === 'refresh') {
                e.preventDefault();
                _refresh();
                return;
            }

            if (action === 'clear-filters') {
                e.preventDefault();
                _clearFilters(locationId);
                return;
            }

            if (action === 'toggle-adoption-group') {
                e.preventDefault();
                var groupType = actionEl.getAttribute('data-type');
                if (!_state.collapsedGroups || typeof _state.collapsedGroups !== 'object') _state.collapsedGroups = {};
                _state.collapsedGroups[groupType] = _state.collapsedGroups[groupType] !== true;
                _writeFilters(_panelId(locationId), _state);
                _refresh();
                return;
            }

            if (action === 'toggle-collapse') {
                e.preventDefault();
                _state.collapsed = !_state.collapsed;
                _writeFilters(_panelId(locationId), _state);
                _refresh();
                return;
            }
        });
    }

    // =========================================================================
    // 13. ACTION HANDLERS
    // =========================================================================

    function _handleMatchSelection(container) {
        var childId = _creationSelection.childId;
        var adopterIds = (_creationSelection.adopterIds || []).slice();
        if (!childId || !adopterIds.length) { _toast('Select a child and one or two prospective parents.','error'); return; }
        if (adopterIds.indexOf(childId)!==-1) { _toast('A person cannot be their own parent.','error'); return; }
        if (typeof window.openModal !== 'function') { _toast('Matching dialog is unavailable.','error'); return; }
        var selectedChild = (_livingCharacters() || []).find(function(p) { return p.id === childId; });
        var selectedParents = adopterIds.map(function(id) { return (_livingCharacters() || []).find(function(p) { return p.id === id; }); }).filter(Boolean);
        var parentNames = selectedParents.map(_personName).join(' + ');
        var content = '<div class="character-modal events-adoption-confirm">' +
            '<div class="events-adoption-confirm__intro"><span class="events-adoption-confirm__eyebrow">Review placement</span><p>Confirm the child and parent(s), then choose how the relationship should be recorded.</p></div>' +
            '<div class="events-adoption-confirm__parties"><div class="events-adoption-confirm__party"><span>Child</span><strong>' + _esc(_personName(selectedChild)) + '</strong></div>' +
            '<div class="events-adoption-confirm__party"><span>Parent' + (selectedParents.length === 1 ? '' : 's') + '</span><strong>' + _esc(parentNames) + '</strong></div></div>' +
            '<label class="character-modal__form-field events-adoption-confirm__field"><span class="events-adoption-confirm__label">Placement type</span><select id="events-match-type" class="character-modal__form-input events-adoption-confirm__select"><option value="legal">Legal adoption</option><option value="bio">Biological parent match (family record only)</option><option value="foster">Foster care</option><option value="guardianship">Guardianship</option></select><small>This determines how parentage and the child’s family record are updated.</small></label></div>';
        _captureWorkspaceScroll(container);
        window.openModal({
            title: 'Match child and parent(s)',
            contentHtml: content,
            confirmText: 'Continue',
            cancelText: 'Cancel',
            onConfirm: function(matchModal) {
                var select = matchModal && matchModal.querySelector('#events-match-type');
                var type = select ? select.value : 'legal';
                var done = function() {
                    _captureWorkspaceScroll(container);
                    _pendingWorkspaceFocus = {
                        action: 'select-adopters',
                        value: adopterIds.join('|')
                    };
                    _creationSelection.childId = '';
                    _creationSelection.adopterIds = [];
                    _refresh();
                };
                if (type === 'bio') {
                    var fatherId = null, motherId = null;
                    // Biological parent matching updates the family tree only.
                    // It must never create an adoption metadata/placement record.
                    var recorded = (window.FamilyQueries &&
                        typeof window.FamilyQueries.getParentsByRole === 'function')
                        ? (window.FamilyQueries.getParentsByRole(childId) || {}) : {};
                    if (adopterIds.length === 2) {
                        adopterIds.forEach(function(id) {
                            var person = _characterQueries().getCharacterSummary(id);
                            var gender = String(person && person.gender || '').toLowerCase();
                            if (gender === 'male') fatherId = id;
                            if (gender === 'female') motherId = id;
                        });
                        if (!fatherId || !motherId) {
                            _toast('A two-parent biological match needs one recorded father and one recorded mother. Use the Birth Parents editor for other combinations.','error');
                            return false;
                        }
                    } else {
                        var single = _characterQueries().getCharacterSummary(adopterIds[0]);
                        var gender = String(single && single.gender || '').toLowerCase();
                        if (gender === 'male') fatherId = adopterIds[0];
                        else if (gender === 'female') motherId = adopterIds[0];
                        else {
                            _toast('Select a parent with a recorded father or mother role, or use the Birth Parents editor.','error');
                            return false;
                        }
                    }
                    if (!fatherId && recorded.fathers && recorded.fathers.length) {
                        fatherId = recorded.fathers[0].parentId;
                    }
                    if (!motherId && recorded.mothers && recorded.mothers.length) {
                        motherId = recorded.mothers[0].parentId;
                    }
                    if (typeof window.openSetBirthParentsModal !== 'function') {
                        _toast('Birth Parents editor is unavailable.','error');
                        return false;
                    }
                    var bioResult = window.openSetBirthParentsModal(childId, fatherId, motherId, done);
                    if (!bioResult || bioResult.success !== true) {
                        _toast('Could not open Birth Parents editor: ' +
                            (bioResult && bioResult.reason ? bioResult.reason : 'unknown'),'error');
                        return false;
                    }
                    return;
                }
                if (typeof window.openCreateAdoptionModal !== 'function') { _toast('Adoption placement editor is unavailable.','error'); return false; }
                var result = window.openCreateAdoptionModal(childId, adopterIds, done, type);
                if (!result || result.success !== true) { _toast('Could not open placement editor: '+(result && result.reason ? result.reason : 'unknown'),'error'); return false; }
            }
        });
    }

    function _openEditAdoption(adoptionId) {
        if (typeof window.openEditAdoptionModal !== 'function') {
            if (typeof console !== 'undefined' && console.error) {
                console.error(
                    '[events-adoption-tab] openEditAdoptionModal is not ' +
                    'loaded; load modals-children-adoption.js.'
                );
            }
            _toast(
                'Adoption editing is unavailable: the adoption modal is not loaded.',
                'error'
            );
            return;
        }
        var result = window.openEditAdoptionModal(adoptionId, function() {
            _refresh();
        });
        if (!result || result.success !== true) {
            _toast(
                'Could not open edit-adoption modal: ' +
                (result && result.reason ? result.reason : 'unknown'),
                'error'
            );
        }
    }

    function _openBirthParents(adoptionId) {
        var ChQ = window.ChildrenQueries;
        var FQ = window.FamilyQueries;
        if (typeof window.openSetBirthParentsModal !== 'function' || !ChQ || !FQ) {
            _toast('Biological parent editor is unavailable.','error');
            return;
        }
        var record = ChQ.getAdoptionRecord(adoptionId);
        if (!record || !record.childId) {
            _toast('Could not find the adopted child for this record.','error');
            return;
        }
        var parents = FQ.getParentsByRole(record.childId) || {};
        var fathers = Array.isArray(parents.fathers) ? parents.fathers : [];
        var mothers = Array.isArray(parents.mothers) ? parents.mothers : [];
        var result = window.openSetBirthParentsModal(
            record.childId,
            fathers.length ? fathers[0].parentId : null,
            mothers.length ? mothers[0].parentId : null,
            function() { _refresh(); }
        );
        if (!result || result.success !== true) {
            _toast('Could not open biological parent editor: ' +
                (result && result.reason ? result.reason : 'unknown'),'error');
        }
    }

    function _openEndAdoption(adoptionId) {
        if (typeof window.openEndAdoptionModal !== 'function') {
            if (typeof console !== 'undefined' && console.error) {
                console.error(
                    '[events-adoption-tab] openEndAdoptionModal is not ' +
                    'loaded; load modals-children-adoption.js.'
                );
            }
            _toast(
                'Adoption ending is unavailable: the adoption modal is not loaded.',
                'error'
            );
            return;
        }
        var result = window.openEndAdoptionModal(adoptionId, function() {
            _refresh();
        });
        if (!result || result.success !== true) {
            _toast(
                'Could not open end-adoption modal: ' +
                (result && result.reason ? result.reason : 'unknown'),
                'error'
            );
        }
    }

    // =========================================================================
    // 14. FILTER RESET
    // =========================================================================

    function _clearFilters(locationId) {
        var defaults = _defaultFilters();
        _state = {
            search: defaults.search,
            sortBy: defaults.sortBy,
            showAllLocations: _state.showAllLocations,
            collapsed: _state.collapsed
        };
        _writeFilters(_panelId(locationId), _state);
        _refresh();
        _toast('Filters cleared.', 'info');
    }

    // =========================================================================
    // 15. REFRESH
    // =========================================================================

    function _refresh() {
        var TM = _tabManager();
        if (TM && typeof TM.requestRender === 'function') {
            TM.requestRender(SCOPE, TAB_ID);
        }
    }

    // =========================================================================
    // 16. STYLES
    // =========================================================================
    //
    // The base .events-filters, .events-stats-bar, .events-list,
    // .events-empty, .events-unavailable classes are defined by
    // events-deaths-tab.js's own injected stylesheet. This stylesheet
    // adds the classes specific to the adoption facet: the new-
    // adoption block, the type group containers, and the row layout.

    function _ensureStyles() {}
    // =========================================================================
    // 17. REGISTRATION
    // =========================================================================

    _ensureStyles();

    var TM = _tabManager();
    if (TM && typeof TM.register === 'function') {
        TM.register(SCOPE, TAB_ID, renderAdoptionTab);
    } else if (typeof console !== 'undefined' && console.warn) {
        console.warn(
            'events-adoption-tab.js: TabManager is not available at load ' +
            'time; the adoption tab was not registered. Load tab-manager.js ' +
            'first.'
        );
    }

    // =========================================================================
    // 18. EXPORTS
    // =========================================================================

    window.EventsAdoptionTab = {
        id: TAB_ID,
        render: renderAdoptionTab,

        // Exposed for tests.
        _helpers: {
            applyFilters: _applyFilters,
            groupByType: _groupByType,
            defaultFilters: _defaultFilters,
            detectEmptyState: _detectEmptyState,
            panelId: _panelId
        }
    };

    if (typeof module !== 'undefined' && module.exports) {
        module.exports = window.EventsAdoptionTab;
    }
})();
