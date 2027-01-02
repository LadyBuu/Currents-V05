// js/tabs/household-manager-bootstrap.js
/**
 * =============================================================================
 * STILL WATERS - HOUSEHOLD MANAGER BOOTSTRAP
 * =============================================================================
 *
 * LOCATION: js/tabs/household-manager-bootstrap.js
 *
 * The ONLY orchestrator for HouseholdManager.html. Configures
 * TabManager, hydrates HouseholdState, wires the sidebar + topbar, and
 * renders the initial tab.
 *
 * Loaded LAST, after every household-*-tab.js file has self-registered.
 *
 * TAB ROSTER
 *   details      overview
 *   members      members
 *   positions    departments
 *   economy      economy
 *   holdings     holdings
 *   activity     activity
 *
 * TABMANAGER CONTRACT HIGHLIGHTS
 *   1. containerRoot MUST contain both the tab strip and the pane
 *      container. We use strip.parentNode (the .main-panel).
 *   2. TabManager does NOT toggle .active on panes. setActiveTabId
 *      must call _syncTabStrip.
 *   3. Hydrate domain state before TabManager.configure.
 *   4. init() is idempotent.
 *
 * TOPBAR
 *   The topbar carries:
 *     + Household  → opens the standard create-household modal, then
 *                    refreshes the sidebar and auto-selects the new
 *                    household on success.
 *     Year input   → sets masterData.data.currentYear, saves, re-renders.
 *     Import/Export/Refresh
 *
 *   The create-household modal is owned by modals-household.js. This
 *   file only wires the button and handles the onSuccess callback.
 *
 * =============================================================================
 * REFACTOR HISTORY:
 *   Current revision:
 *     - Added _openCreateHousehold() and wired it to #createHouseholdBtn
 *       in _setupTopBar(). The button itself was added to
 *       HouseholdManager.html; this file dispatches its click.
 *   Previous revision:
 *     - Layout fix: min-height: 0 on flex chain in the HTML shell so
 *       the layout fills the viewport with no empty band at the
 *       bottom. No JS change was needed for that fix.
 * =============================================================================
 */

(function () {
    'use strict';

    var SCOPE = 'households';

    var KNOWN_TAB_IDS = [
        'details', 'members', 'positions',
        'economy', 'holdings', 'activity'
    ];
    var DEFAULT_ACTIVE_TAB_ID = 'details';

    // =========================================================================
    // 1. DEPENDENCY HELPERS
    // =========================================================================

    function _requireHouseholdDomain() {
        var bootstrap = window.HouseholdBootstrap;
        if (!bootstrap || typeof bootstrap.init !== 'function') {
            throw new Error(
                'household-manager-bootstrap: HouseholdBootstrap is missing. ' +
                'Load js/households/household-bootstrap.js after the household modules.'
            );
        }
        var result = bootstrap.init();
        if (!result || result.success !== true || !window.Household) {
            throw new Error(
                'household-manager-bootstrap: the household domain did not finish bootstrapping.'
            );
        }
        return window.Household;
    }

    function _requireTabManager() {
        var TM = window.TabManager;
        if (!TM
            || typeof TM.configure !== 'function'
            || typeof TM.register !== 'function'
            || typeof TM.init !== 'function'
            || typeof TM.renderActive !== 'function'
            || typeof TM.requestRender !== 'function') {
            throw new Error(
                'household-manager-bootstrap: TabManager is missing or ' +
                'incomplete. Load js/core/tab-manager.js first.');
        }
        return TM;
    }

    function _requireState() {
        if (!window.HouseholdState
            || typeof window.HouseholdState.hydrateFromMasterData !== 'function') {
            throw new Error(
                'household-manager-bootstrap: HouseholdState is missing. ' +
                'Load js/households/household-state.js.');
        }
        return window.HouseholdState;
    }

    function _requireQueries() {
        var queries = window.HouseholdQueries;
        if (!queries || typeof queries.getHousehold !== 'function') {
            var missing = [];
            if (!window.HouseholdState) missing.push('HouseholdState');
            if (!window.HouseholdRules) missing.push('HouseholdRules');
            if (typeof window.getCharacterById !== 'function') missing.push('getCharacterById');
            if (typeof window.getCharacters !== 'function') missing.push('getCharacters');
            if (typeof window.getCurrentYear !== 'function') missing.push('getCurrentYear');
            if (typeof window.calculateAge !== 'function') missing.push('calculateAge');
            if (!window.FamilyQueries) missing.push('FamilyQueries');
            else {
                ['getChildIds', 'getBiologicalChildIds', 'getParents',
                    'getParentsByRole', 'getBiologicalParentIds'].forEach(function (name) {
                    if (typeof window.FamilyQueries[name] !== 'function') {
                        missing.push('FamilyQueries.' + name);
                    }
                });
            }
            if (window.HouseholdState && window.HouseholdState._internal) {
                ['getHouseholdRecord', 'getAllHouseholdRecords',
                    'getPositionRecord', 'getAllPositionRecords',
                    'getAssignmentRecord', 'getAllAssignmentRecords'].forEach(function (name) {
                    if (typeof window.HouseholdState._internal[name] !== 'function') {
                        missing.push('HouseholdState._internal.' + name);
                    }
                });
            } else {
                missing.push('HouseholdState._internal');
            }

            var detail = missing.length
                ? ' Missing prerequisites: ' + missing.join(', ') + '.'
                : ' The query script is present in HouseholdManager.html, but failed to initialise; inspect the earlier script error in the browser console.';
            throw new Error(
                'household-manager-bootstrap: HouseholdQueries did not initialise.' +
                detail
            );
        }
        return queries;
    }

    function _requireRuntime() {
        if (!window.HouseholdTabRuntime) {
            throw new Error(
                'household-manager-bootstrap: HouseholdTabRuntime is missing. ' +
                'Load js/tabs/household-tab-runtime.js.');
        }
        return window.HouseholdTabRuntime;
    }

    // =========================================================================
    // 2. SELECTION
    // =========================================================================

    function _getSelectedHouseholdId() {
        var HS = window.HouseholdState;
        if (HS && typeof HS.getUIState === 'function') {
            try {
                var s = HS.getUIState();
                if (s && typeof s.selectedHouseholdId === 'string'
                    && s.selectedHouseholdId.length > 0) {
                    return s.selectedHouseholdId;
                }
            } catch (e) { /* fall through */ }
        }
        return null;
    }

    function _setSelectedHouseholdId(id) {
        var HS = window.HouseholdState;
        if (HS && typeof HS.setSelectedHousehold === 'function') {
            try {
                HS.setSelectedHousehold(id);
                return;
            } catch (e) { /* fall through */ }
        }
        if (HS) {
            try { HS.selectedHouseholdId = id; }
            catch (e) { /* no-op */ }
        }
    }

    function _pickInitialHouseholdId() {
        var Q = window.HouseholdQueries;
        if (!Q || typeof Q.getAllHouseholds !== 'function') return null;
        var all;
        try { all = Q.getAllHouseholds() || []; }
        catch (e) { all = []; }
        if (all.length === 0) return null;
        return all[0].id;
    }

    // =========================================================================
    // 3. CONTEXT BUILDER
    // =========================================================================

    function _buildContext() {
        var runtime = _requireRuntime();
        var householdId = _getSelectedHouseholdId();
        if (!householdId) return null;

        var summary = runtime.getHousehold(householdId);
        if (!summary) return null;

        return {
            householdId: householdId,
            householdName: summary.name || 'Unnamed Household',
            householdState: {
                summary: summary,
                currentYear: runtime.requireCurrentYear()
            }
        };
    }

    // =========================================================================
    // 4. EMPTY STATE BUILDER
    // =========================================================================

    function _buildEmptyState(tabId, reason) {
        if (reason === 'no-context') {
            return '<div class="empty-state">' +
                'Select a household from the sidebar.' +
            '</div>';
        }
        if (reason === 'no-renderer') {
            return '<div class="empty-state">' +
                'The "' + _escSafe(tabId) + '" tab is not loaded. ' +
                'Check script order.' +
            '</div>';
        }
        if (reason === 'no-container') {
            return '<div class="empty-state" style="color:var(--danger-text, var(--danger));">' +
                'Missing pane element for tab "' + _escSafe(tabId) + '". ' +
                'Check the HTML shell.' +
            '</div>';
        }
        return '';
    }

    function _escSafe(v) {
        if (typeof window.escapeHtml === 'function') return window.escapeHtml(v);
        if (v === null || v === undefined) return '';
        return String(v)
            .replace(/&/g, '&amp;').replace(/</g, '&lt;')
            .replace(/>/g, '&gt;').replace(/"/g, '&quot;')
            .replace(/'/g, '&#39;');
    }

    // =========================================================================
    // 5. TAB STRIP SYNC
    // =========================================================================

    function _renderTabIcons() {
        var strip = document.getElementById('householdsTabStrip');
        if (!strip || typeof window.getIcon !== 'function') return;
        var icons = strip.querySelectorAll('.manager-subtab-icon[data-icon]');
        for (var i = 0; i < icons.length; i++) {
            icons[i].innerHTML = window.getIcon(icons[i].getAttribute('data-icon'));
        }
    }

    function _syncTabStrip(tabId) {
        _renderTabIcons();
        var strip = document.getElementById(SCOPE + 'TabStrip');
        if (strip) {
            var buttons = strip.querySelectorAll('[data-tab]');
            for (var i = 0; i < buttons.length; i++) {
                var btn = buttons[i];
                var isActive = btn.getAttribute('data-tab') === tabId;
                if (isActive) btn.classList.add('active');
                else btn.classList.remove('active');
                btn.setAttribute('aria-selected', isActive ? 'true' : 'false');
                btn.setAttribute('tabindex', isActive ? '0' : '-1');
            }
        }
        var wrapper = document.getElementById('panelContent');
        if (wrapper) {
            var panes = wrapper.querySelectorAll('[data-tab-content]');
            for (var p = 0; p < panes.length; p++) {
                var pane = panes[p];
                var match = pane.getAttribute('data-tab-content') === tabId;
                if (match) pane.classList.add('active');
                else pane.classList.remove('active');
            }
        }
    }

    function _resolveContainerRoot() {
        var strip = document.getElementById(SCOPE + 'TabStrip');
        if (strip && strip.parentNode) return strip.parentNode;
        var layout = document.querySelector('.app-layout');
        if (layout) return layout;
        return document.body;
    }

    // =========================================================================
    // 6. SIDEBAR
    // =========================================================================

    function _setupSidebar() {
        var listEl = document.getElementById('householdListContainer');
        if (!listEl) return;

        // Mobile household drawer. The HTML shell supplies the button,
        // sidebar and overlay; this bootstrap owns their interaction.
        var sidebar = document.getElementById('householdSidebar');
        var menuToggle = document.getElementById('menuToggle');
        var overlay = document.getElementById('sidebarOverlay');

        function setSidebarOpen(isOpen) {
            if (sidebar) sidebar.classList.toggle('visible', isOpen);
            if (overlay) overlay.classList.toggle('active', isOpen);
            if (menuToggle) {
                menuToggle.setAttribute('aria-expanded', isOpen ? 'true' : 'false');
            }
        }

        if (menuToggle && sidebar && !menuToggle.getAttribute('data-drawer-wired')) {
            menuToggle.addEventListener('click', function () {
                setSidebarOpen(!sidebar.classList.contains('visible'));
            });
            menuToggle.setAttribute('data-drawer-wired', 'true');
        }
        if (overlay && !overlay.getAttribute('data-drawer-wired')) {
            overlay.addEventListener('click', function () {
                setSidebarOpen(false);
            });
            overlay.setAttribute('data-drawer-wired', 'true');
        }
        if (!document.documentElement.getAttribute('data-household-drawer-escape')) {
            document.addEventListener('keydown', function (event) {
                if (event.key === 'Escape') setSidebarOpen(false);
            });
            document.documentElement.setAttribute('data-household-drawer-escape', 'true');
        }

        _renderSidebarList();

        var HS = window.HouseholdState;
        if (HS && typeof HS.subscribe === 'function') {
            HS.subscribe(function (event) {
                if (!event || typeof event.type !== 'string') return;
                if (event.type === 'uiStateChange'
                    && event.detail && event.detail.key === 'selectedHouseholdId') {
                    _renderSidebarList();
                    _requestRenderActive();
                } else if (event.type === 'householdsReplaced'
                    || event.type === 'refreshed'
                    || event.type === 'cacheInvalidated') {
                    _renderSidebarList();
                    _requestRenderActive();
                }
            });
        }

        listEl.addEventListener('click', function (e) {
            var item = e.target && e.target.closest
                ? e.target.closest('.hh-sidebar-item') : null;
            if (!item) return;
            var id = item.getAttribute('data-household-id');
            if (!id) return;
            _setSelectedHouseholdId(id);
            setSidebarOpen(false);
            _renderSidebarList();
            _requestRenderActive();
        });
    }

    function _requestRenderActive() {
        var TM = window.TabManager;
        if (!TM || typeof TM.renderActive !== 'function') return;
        try { TM.renderActive(SCOPE); }
        catch (e) {
            if (typeof console !== 'undefined' && console.warn) {
                console.warn('household-manager-bootstrap: renderActive failed', e);
            }
        }
    }

    // Sidebar filters are presentation state only. They never mutate household records.
    var _sidebarFilters = { search: '', status: 'all', locationId: 'all', homeless: false };

    function _getSidebarPlaces() {
        try { return typeof window.getPlaces === 'function' ? window.getPlaces() || [] : []; }
        catch (e) { return []; }
    }

    function _locationMatches(household, locationId, places) {
        if (!locationId || locationId === 'all') return true;
        if (locationId === 'unknown') return !household.locationId;
        var ids = [locationId], cursor = 0;
        while (cursor < ids.length) {
            var parentId = ids[cursor++];
            places.forEach(function (place) {
                if (place.parentId === parentId && ids.indexOf(place.id) === -1) ids.push(place.id);
            });
        }
        return ids.indexOf(household.locationId) !== -1;
    }

    function _renderSidebarLocationOptions(places) {
        var roots = places.filter(function (p) { return !p.parentId; }).sort(function (a,b) {
            return String(a.displayName || a.name || '').localeCompare(String(b.displayName || b.name || ''));
        });
        var html = '<option value="all">All locations</option><option value="unknown"' +
            (_sidebarFilters.locationId === 'unknown' ? ' selected' : '') + '>No location recorded</option>';
        function append(items, depth) {
            items.forEach(function (place) {
                var label = String(place.displayName || place.name || 'Unnamed location');
                html += '<option value="' + _escSafe(place.id) + '"' +
                    (String(_sidebarFilters.locationId) === String(place.id) ? ' selected' : '') + '>' +
                    new Array(depth + 1).join('　') + _escSafe(label) + '</option>';
                var children = places.filter(function (p) { return p.parentId === place.id; }).sort(function (a,b) {
                    return String(a.displayName || a.name || '').localeCompare(String(b.displayName || b.name || ''));
                });
                append(children, depth + 1);
            });
        }
        append(roots, 1);
        return html;
    }

    function _renderSidebarList() {
        var listEl = document.getElementById('householdListContainer');
        if (!listEl) return;
        var Q = window.HouseholdQueries;
        if (!Q) {
            listEl.innerHTML = '<div class="hh-failure">HouseholdQueries is not loaded.</div>';
            return;
        }
        var all;
        try { all = Q.getAllHouseholds({ includeDeprecated: true }) || []; }
        catch (e) { all = []; }
        var places = _getSidebarPlaces();
        var filtered = all.filter(function (h) {
            if (_sidebarFilters.search && String(h.name || '').toLowerCase().indexOf(_sidebarFilters.search.toLowerCase()) === -1) return false;
            if (!_locationMatches(h, _sidebarFilters.locationId, places)) return false;
            if (_sidebarFilters.homeless && !!h.residenceId) return false;
            if (_sidebarFilters.status !== 'all' && _safeStatus(h.id).status !== _sidebarFilters.status) return false;
            return true;
        });
        filtered.sort(function (a, b) { return String(a.name || '').localeCompare(String(b.name || '')); });
        var selectedId = _getSelectedHouseholdId();
        var html = '<div class="hh-sidebar-filters">' +
            '<input type="search" data-role="household-search" value="' + _escSafe(_sidebarFilters.search) + '" placeholder="Search households" aria-label="Search households">' +
            '<div class="hh-sidebar-filter-row"><select data-role="household-location" aria-label="Filter by location">' +
                _renderSidebarLocationOptions(places) + '</select>' +
            '<select data-role="household-status" aria-label="Filter by household status">' +
                '<option value="all">All statuses</option>' +
                '<option value="active"' + (_sidebarFilters.status === 'active' ? ' selected' : '') + '>Active</option>' +
                '<option value="vacant"' + (_sidebarFilters.status === 'vacant' ? ' selected' : '') + '>Vacant</option>' +
                '<option value="deprecated"' + (_sidebarFilters.status === 'deprecated' ? ' selected' : '') + '>Deprecated</option>' +
            '</select></div>' +
            '<label class="hh-sidebar-homeless"><input type="checkbox" data-role="household-homeless"' +
                (_sidebarFilters.homeless ? ' checked' : '') + '> No residence assigned (homeless)</label>' +
            '<div class="hh-sidebar-filter-count">' + filtered.length + ' of ' + all.length + ' households</div>' +
            '</div>';
        if (!filtered.length) html += '<div class="hh-empty">No households match these filters.</div>';
        else {
            html += '<div class="hh-sidebar-list">';
            for (var i = 0; i < filtered.length; i++) {
                html += _renderSidebarItem(filtered[i], _safeStatus(filtered[i].id), filtered[i].id === selectedId);
            }
            html += '</div>';
        }
        listEl.innerHTML = html;
        if (!listEl.getAttribute('data-filters-wired')) {
            listEl.addEventListener('input', function (event) {
                if (!event.target || !event.target.matches('[data-role="household-search"]')) return;
                _sidebarFilters.search = event.target.value;
                var cursor = event.target.selectionStart;
                _renderSidebarList();
                var input = listEl.querySelector('[data-role="household-search"]');
                if (input) { input.focus(); try { input.setSelectionRange(cursor, cursor); } catch (e) {} }
            });
            listEl.addEventListener('change', function (event) {
                var target = event.target;
                if (!target || !target.getAttribute) return;
                if (target.matches('[data-role="household-location"]')) _sidebarFilters.locationId = target.value;
                else if (target.matches('[data-role="household-status"]')) _sidebarFilters.status = target.value;
                else if (target.matches('[data-role="household-homeless"]')) _sidebarFilters.homeless = target.checked;
                else return;
                _renderSidebarList();
            });
            listEl.setAttribute('data-filters-wired', 'true');
        }
    }

    function _safeStatus(householdId) {
        var Q = window.HouseholdQueries;
        if (!Q || typeof Q.getHouseholdStatus !== 'function') {
            return { status: 'active', livingCount: 0, totalMembers: 0 };
        }
        try { return Q.getHouseholdStatus(householdId) || { status: 'active' }; }
        catch (e) { return { status: 'active' }; }
    }

    function _renderSidebarItem(h, status, isActive) {
        var e = _escSafe;
        var statusClass = 'hh-sidebar-status-' + (status.status || 'active');
        return '' +
            '<div class="hh-sidebar-item' + (isActive ? ' active' : '') + '"' +
                ' data-household-id="' + e(h.id) + '">' +
                '<div class="hh-sidebar-item-name">' + e(h.name) + '</div>' +
                '<div class="hh-sidebar-item-meta">' +
                    '<span class="' + statusClass + '">' +
                        e(_statusLabel(status.status)) +
                    '</span>' +
                    '<span class="hh-sidebar-item-count">' +
                        (status.livingCount || 0) + ' living' +
                    '</span>' +
                '</div>' +
            '</div>';
    }

    function _statusLabel(status) {
        switch (status) {
            case 'active': return 'Active';
            case 'vacant': return 'Vacant';
            case 'empty': return 'Empty';
            case 'declining': return 'Declining';
            case 'deprecated': return 'Deprecated';
            case 'destroyed': return 'Destroyed';
            case 'bankrupt': return 'Bankrupt';
            default: return 'Unknown';
        }
    }

    // =========================================================================
    // 7. TOPBAR
    // =========================================================================

    function _setupTopBar() {
        // Create Household — opens the standard create modal owned by
        // modals-household.js. On success, refresh the sidebar and
        // auto-select the new household so the user sees it
        // immediately.
        _wireTopBarButton('createHouseholdBtn', function () {
            _openCreateHousehold();
        });

        _wireTopBarButton('createResidenceBtn', function () {
            if (typeof window.openNewResidenceModal !== 'function') {
                if (typeof window.showToast === 'function') window.showToast('Create Residence modal is not loaded.', 'error');
                return;
            }
            window.openNewResidenceModal(null, null, function () {
                _renderSidebarList();
                _requestRenderActive();
            });
        });

        _wireTopBarButton('refreshBtn', function () { _refreshAll(); });
        _wireTopBarButton('importBtn', function () {
            var fileInput = document.getElementById('fileInput');
            if (fileInput) fileInput.click();
        });
        _wireTopBarButton('exportBtn', function () { _exportMasterData(); });

        var fileInput = document.getElementById('fileInput');
        if (fileInput) {
            fileInput.addEventListener('change', _handleImportFile);
        }

        var yearInput = document.getElementById('yearInput');
        if (yearInput && typeof window.getCurrentYear === 'function') {
            try { yearInput.value = window.getCurrentYear(); }
            catch (e) { /* no-op */ }
        }

        _wireTopBarButton('setYearBtn', function () {
            var yi = document.getElementById('yearInput');
            if (!yi) return;
            var y = parseInt(yi.value, 10);
            if (!isFinite(y)) return;
            if (window.masterData && window.masterData.data) {
                // Mark anything unmarked against the year we are leaving.
                _catchUpEconomy();
                window.masterData.data.currentYear = y;
                if (typeof window.saveMasterData === 'function') {
                    window.saveMasterData();
                }
                _catchUpEconomy();
                _requestRenderActive();
                _renderSidebarList();
            }
        });
    }

    /**
     * Brings household money up to the current year. The year can be changed
     * from any manager page, so this also runs when this page opens.
     */
    function _catchUpEconomy() {
        var economy = window.HouseholdEconomy;
        if (!economy || typeof economy.catchUpHouseholdEconomies !== 'function') return;
        var result;
        try {
            result = economy.catchUpHouseholdEconomies();
        } catch (e) {
            result = { success: false, reason: e && e.message };
        }
        var toast = window.showToast || window._showToast;
        if (typeof toast !== 'function') return;
        if (!result || !result.success) {
            toast('Household money was not updated: ' +
                ((result && result.reason) || 'unknown error'), 'error');
        } else if (result.data.updated > 0) {
            toast('Household money updated for ' + result.data.updated +
                ' household(s), up to ' + result.data.years + ' year(s).', 'success');
        }
    }

    function _wireTopBarButton(id, fn) {
        var btn = document.getElementById(id);
        if (!btn) return;
        btn.addEventListener('click', fn);
    }

    /**
     * Opens the standard Create Household modal.
     *
     * The modal is owned by modals-household.js. It handles validation,
     * command dispatch, persistence, and its own modal lifecycle. We
     * only supply the onSuccess callback that refreshes the sidebar
     * and auto-selects the newly created household.
     *
     * Failure surface: if the modal is not loaded (build missing
     * modals-household.js), toast a clear error naming the file. This
     * matches the fail-loud convention used everywhere else — no
     * silent no-op.
     */
    function _openCreateHousehold() {
        if (typeof window.openCreateHouseholdModal !== 'function') {
            if (typeof window.showToast === 'function') {
                window.showToast(
                    'Create Household modal is not loaded. ' +
                    'Load js/households/modals-household.js.',
                    'error'
                );
            } else if (typeof console !== 'undefined' && console.error) {
                console.error(
                    'household-manager-bootstrap: openCreateHouseholdModal ' +
                    'is not available.'
                );
            }
            return;
        }

        window.openCreateHouseholdModal(function (data) {
            // Refresh the sidebar and active tab. Order matters:
            //   1. _renderSidebarList() reads the fresh state, so the
            //      new household appears.
            //   2. If the modal returned an id, select it so the
            //      active tab points at the new household.
            //   3. _requestRenderActive() re-renders the active tab
            //      against the freshly-selected household.
            _renderSidebarList();

            if (data && data.householdId) {
                _setSelectedHouseholdId(data.householdId);
                _renderSidebarList();       // re-render with new selection active
                _requestRenderActive();
            } else {
                // Modal didn't return an id (older version). Refresh the
                // active tab against whatever is currently selected.
                _requestRenderActive();
            }
        });
    }

    // =========================================================================
    // 8. REFRESH / EXPORT / IMPORT
    // =========================================================================

    function _refreshAll() {
        var HS = window.HouseholdState;
        if (HS && typeof HS.refresh === 'function') {
            try { HS.refresh(); } catch (e) { /* no-op */ }
        }
        _renderSidebarList();
        _requestRenderActive();
    }

    function _exportMasterData() {
        if (!window.masterData) return;
        try {
            var json = JSON.stringify(window.masterData, null, 2);
            var blob = new Blob([json], { type: 'application/json' });
            var url = URL.createObjectURL(blob);
            var a = document.createElement('a');
            a.href = url;
            a.download = 'worldbuilder_world_' + new Date().toISOString().slice(0, 19).replace(/:/g, '-') + '.json';
            a.click();
            URL.revokeObjectURL(url);
        } catch (e) {
            if (typeof console !== 'undefined' && console.error) {
                console.error('household-manager-bootstrap: export failed', e);
            }
        }
    }

    function _handleImportFile(event) {
        var file = event.target.files && event.target.files[0];
        if (!file) return;

        var reader = new FileReader();
        reader.onload = function (e) {
            try {
                if (typeof window.importMasterDataText !== 'function') {
                    throw new Error('The storage import service is unavailable. Reload the page and try again.');
                }

                var result = window.importMasterDataText(e.target.result);
                if (!result || result.ok !== true) {
                    var reason = result && result.message
                        ? result.message
                        : 'The file could not be imported.';
                    if (result && result.error === 'save-failed'
                        && /quota|exceeded/i.test(reason)) {
                        reason =
                            'The import was not saved because this browser has run out of local storage space. ' +
                            'Your current in-memory data was restored. Export a backup, then reduce the save ' +
                            'size or move to a larger storage backend before importing this file. Details: ' + reason;
                    }
                    throw new Error(reason);
                }

                _refreshAll();
                window.alert(
                    'Import completed and saved. ' +
                    result.charCount + ' characters imported.'
                );
            } catch (err) {
                if (typeof console !== 'undefined' && console.error) {
                    console.error('household-manager-bootstrap: import failed:', err);
                }
                window.alert('Import failed. Existing data was kept.\n\n' +
                    (err && err.message ? err.message : String(err)));
            } finally {
                // Permit selecting the same file again after correcting the
                // storage problem; browsers otherwise suppress change events.
                if (event.target) event.target.value = '';
            }
        };
        reader.onerror = function () {
            window.alert('Import failed: the selected file could not be read.');
            if (event.target) event.target.value = '';
        };
        reader.readAsText(file);
    }

    // =========================================================================
    // 9. TAB STRIP WIRING
    // =========================================================================

    function _wireTabStrip() {
        var strip = document.getElementById(SCOPE + 'TabStrip');
        if (!strip) return;
        strip.addEventListener('click', function (e) {
            var btn = e.target && e.target.closest
                ? e.target.closest('[data-tab]') : null;
            if (!btn || !strip.contains(btn)) return;
            var tabId = btn.getAttribute('data-tab');
            if (!tabId) return;
            var TM = window.TabManager;
            if (TM && typeof TM.render === 'function') {
                try {
                    TM.render(SCOPE, tabId);
                    _syncTabStrip(tabId);
                } catch (err) {
                    if (typeof console !== 'undefined' && console.warn) {
                        console.warn('household-manager-bootstrap: tab click failed', err);
                    }
                }
            }
        });
    }

    // =========================================================================
    // 10. INIT
    // =========================================================================

    var _initialized = false;
    var _initializing = false;

    function init() {
        if (_initialized || _initializing) return;
        _initializing = true;

        var TabManager, HS, Q, runtime;
        try {
            TabManager = _requireTabManager();
            HS = _requireState();
            Q = _requireQueries();
            runtime = _requireRuntime();
            _requireHouseholdDomain();
        } catch (depErr) {
            var errEl = document.getElementById('bootstrapError')
                || document.getElementById('emptyStateText');
            if (errEl) {
                errEl.classList.add('show');
                errEl.innerHTML =
                    '<strong>Household Manager cannot start.</strong><br>' +
                    _escSafe(depErr && depErr.message ? depErr.message : 'Missing dependency');
            }
            if (typeof console !== 'undefined' && console.error) {
                console.error('household-manager-bootstrap.init:', depErr);
            }
            _initializing = false;
            return;
        }

        // Storage is initialised by HouseholdManager.html before any
        // state module loads. Reloading here would replace masterData after
        // CharacterState, FamilyState, RelationshipState and the household
        // bootstrap have already hydrated their caches.
        if (!window.masterData || !window.masterData.data) {
            var storageErrorEl = document.getElementById('bootstrapError')
                || document.getElementById('emptyStateText');
            if (storageErrorEl) {
                storageErrorEl.classList.add('show');
                storageErrorEl.innerHTML =
                    '<strong>Household Manager cannot start.</strong><br>' +
                    'Storage was not initialised before the household modules loaded.';
            }
            _initializing = false;
            return;
        }

        try {
            HS.hydrateFromMasterData();
        } catch (hydrateErr) {
            var errEl2 = document.getElementById('bootstrapError')
                || document.getElementById('emptyStateText');
            if (errEl2) {
                errEl2.classList.add('show');
                errEl2.innerHTML =
                    '<strong>Household state failed to hydrate.</strong><br>' +
                    _escSafe(hydrateErr && hydrateErr.message ? hydrateErr.message : 'Unknown');
            }
            _initializing = false;
            return;
        }

        try {
            TabManager.configure(SCOPE, {
            containerRoot: _resolveContainerRoot(),
            resolveContainer: function (tabId) {
                return document.getElementById(SCOPE + '-pane-' + tabId);
            },
            buildContext: _buildContext,
            getActiveTabId: function () {
                var TM = window.TabManager;
                if (TM && typeof TM.getActiveTab === 'function') {
                    return TM.getActiveTab(SCOPE);
                }
                return DEFAULT_ACTIVE_TAB_ID;
            },
            setActiveTabId: function (tabId) {
                _syncTabStrip(tabId);
            },
            buildEmptyState: _buildEmptyState
        });

        TabManager.init();
        _setupSidebar();
        _setupTopBar();
        _wireTabStrip();
        _catchUpEconomy();

        var initialId = _getSelectedHouseholdId() || _pickInitialHouseholdId();
        if (initialId) _setSelectedHouseholdId(initialId);

        _syncTabStrip(DEFAULT_ACTIVE_TAB_ID);
        TabManager.renderActive(SCOPE);
        _renderSidebarList();

            _initialized = true;
            _initializing = false;

            if (typeof console !== 'undefined' && console.log) {
                console.log('[HouseholdManagerBootstrap] initialized');
            }
        } catch (startupErr) {
            _initializing = false;
            var startupErrorEl = document.getElementById('bootstrapError')
                || document.getElementById('emptyStateText');
            if (startupErrorEl) {
                startupErrorEl.classList.add('show');
                startupErrorEl.innerHTML =
                    '<strong>Household Manager failed during startup.</strong><br>' +
                    _escSafe(startupErr && startupErr.message
                        ? startupErr.message
                        : 'Unknown startup error');
            }
            if (typeof console !== 'undefined' && console.error) {
                console.error('household-manager-bootstrap: startup failed', startupErr);
            }
        }
    }

    // =========================================================================
    // 11. EXPORTS + AUTO-INIT
    // =========================================================================

    window.HouseholdManagerBootstrap = { init: init };

    if (typeof module !== 'undefined' && module.exports) {
        module.exports = window.HouseholdManagerBootstrap;
    }

    if (document.readyState === 'loading') {
        document.addEventListener('DOMContentLoaded', init);
    } else {
        init();
    }
})();
