/**
 * =============================================================================
 * STILL WATERS - SETTLEMENT MANAGER BOOTSTRAP
 * js/tabs/settlement-manager-bootstrap.js
 * =============================================================================
 *
 * Single orchestrator for SettlementManager.html.
 *
 * Owns: TabManager configure/init, sidebar wiring, topbar wiring,
 * initial load sequence.
 *
 * RENDERER CONTRACT (every settlement-*-tab.js):
 *   fn(container, context)
 *   context = { locationId, data, viewModel }
 *
 * containerRoot is the tab-strip parent (contains both the strip and
 * the pane container). TabManager's click router walks up from the
 * click target and asks containerRoot.contains(button). A containerRoot
 * that only holds panes fails to route strip clicks.
 *
 * _syncTabStrip toggles .active on the pane whose data-tab-content
 * matches the active tab. TabManager does NOT do this itself.
 *
 * TIME CONTRACT: uses window.getCurrentYear (no getCurrentYearSafe).
 * ICON POLICY: no emojis, no inline SVG. Icons from getIcon, '' fallback.
 * NO CSS: emits class names only. Classes are defined in
 * css/settlement-manager.css.
 * =============================================================================
 */

(function () {
    'use strict';

    var SCOPE = 'settlement';

    var KNOWN_TAB_IDS = [
        'overview', 'economy', 'features', 'roles', 'industry',
        'residence', 'education', 'religion', 'crime', 'history'
    ];

    var DEFAULT_ACTIVE_TAB_ID = 'overview';

    // =========================================================================
    // 1. REQUIREMENT HELPERS (throw; init catches)
    // =========================================================================

    function _requireTabManager() {
        if (!window.TabManager
            || typeof window.TabManager.configure !== 'function'
            || typeof window.TabManager.register !== 'function'
            || typeof window.TabManager.init !== 'function'
            || typeof window.TabManager.renderActive !== 'function') {
            throw new Error(
                'settlement-manager-bootstrap: TabManager is missing. ' +
                'Load js/core/tab-manager.js before this bootstrap.'
            );
        }
        return window.TabManager;
    }

    function _requireUIState() {
        if (!window.SettlementUIState
            || typeof window.SettlementUIState.getSelectedLocationId !== 'function'
            || typeof window.SettlementUIState.setSelectedLocationId !== 'function') {
            throw new Error(
                'settlement-manager-bootstrap: SettlementUIState is missing. ' +
                'Load js/settlement/settlement-ui-state.js first.'
            );
        }
        return window.SettlementUIState;
    }

    function _requireQueries() {
        if (!window.SettlementQueries
            || typeof window.SettlementQueries.getSettlementData !== 'function') {
            throw new Error(
                'settlement-manager-bootstrap: SettlementQueries is missing. ' +
                'Load js/settlement/settlement-queries.js first.'
            );
        }
        return window.SettlementQueries;
    }

    function _requireViewModels() {
        if (!window.SettlementViewModels
            || typeof window.SettlementViewModels.buildSettlementSummary !== 'function') {
            throw new Error(
                'settlement-manager-bootstrap: SettlementViewModels is missing. ' +
                'Load js/settlement/settlement-view-models.js first.'
            );
        }
        return window.SettlementViewModels;
    }

    // =========================================================================
    // 2. SMALL HELPERS
    // =========================================================================

    function _esc(value) {
        if (typeof window.escapeHtml === 'function') {
            return window.escapeHtml(value);
        }
        if (value === null || value === undefined) return '';
        return String(value)
            .replace(/&/g, '&amp;')
            .replace(/</g, '&lt;')
            .replace(/>/g, '&gt;')
            .replace(/"/g, '&quot;')
            .replace(/'/g, '&#39;');
    }

    function _icon(name) {
        if (!name) return '';
        if (typeof window.getIcon === 'function') {
            try {
                var s = window.getIcon(name);
                if (typeof s === 'string') return s;
            } catch (e) { /* fall through */ }
        }
        if (window.Icons && typeof window.Icons[name] === 'string') {
            return window.Icons[name];
        }
        return '';
    }

    function _placeName(locationId) {
        if (!locationId) return null;
        if (typeof window.getPlaceById === 'function') {
            var place = window.getPlaceById(locationId);
            if (place) return place.displayName || place.name || null;
        }
        return null;
    }

    function _placeHierarchy(locationId) {
        if (!locationId) return '';
        if (typeof window.getLocationHierarchyDisplay === 'function') {
            try {
                var hierarchy = window.getLocationHierarchyDisplay(locationId);
                if (hierarchy) return hierarchy;
            } catch (error) {
                if (typeof console !== 'undefined' && console.warn) {
                    console.warn('Settlement Manager: could not format location hierarchy.', error);
                }
            }
        }
        return _placeName(locationId) || locationId;
    }

    // =========================================================================
    // 3. CONTEXT BUILDER
    // =========================================================================

    function _buildContext() {
        var ui = _requireUIState();
        var queries = _requireQueries();
        var viewModels = _requireViewModels();

        var locationId = ui.getSelectedLocationId();
        if (!locationId) return null;

        var data = queries.getSettlementData(locationId);
        if (!data) return null;

        var viewModel = null;
        try {
            viewModel = viewModels.buildSettlementSummary(locationId);
        } catch (err) {
            if (typeof console !== 'undefined' && console.error) {
                console.error(
                    'settlement-manager-bootstrap: buildSettlementSummary ' +
                    'threw for ' + locationId + ':', err
                );
            }
            viewModel = null;
        }

        return { locationId: locationId, data: data, viewModel: viewModel };
    }

    // =========================================================================
    // 4. EMPTY-STATE BUILDER
    // =========================================================================

    function _buildEmptyState(tabId, reason) {
        if (reason === 'no-context') {
            return '<div class="st-empty">Select a settlement from the sidebar.</div>';
        }
        if (reason === 'no-renderer') {
            return '<div class="st-empty">The "' + _esc(tabId) +
                '" tab is not loaded.</div>';
        }
        if (reason === 'no-container') {
            return '<div class="st-error">Missing pane for "' +
                _esc(tabId) + '". Check SettlementManager.html.</div>';
        }
        return '';
    }

    // =========================================================================
    // 5. STRIP + PANE SYNC
    // =========================================================================

    function _syncTabStrip(tabId) {
        var strip = document.getElementById('settlementTabStrip');
        if (strip) {
            var buttons = strip.querySelectorAll('[data-tab]');
            for (var i = 0; i < buttons.length; i++) {
                var b = buttons[i];
                if (b.dataset.tab === tabId) {
                    b.classList.add('active');
                    b.setAttribute('aria-selected', 'true');
                    b.setAttribute('tabindex', '0');
                } else {
                    b.classList.remove('active');
                    b.setAttribute('aria-selected', 'false');
                    b.setAttribute('tabindex', '-1');
                }
            }
        }
        var panes = document.querySelectorAll('[data-tab-content]');
        for (var j = 0; j < panes.length; j++) {
            var p = panes[j];
            if (p.dataset.tabContent === tabId) {
                p.classList.add('active');
            } else {
                p.classList.remove('active');
            }
        }
    }

    // =========================================================================
    // 6. SIDEBAR
    // =========================================================================

    var _revealedId = null;

    function _applySearch() {
        var input = document.getElementById('settlementSearch');
        if (input && window.LocationUI && window.LocationUI.filterTree) {
            window.LocationUI.filterTree(document.getElementById('settlementList'), input.value);
        }
    }

    function _renderSidebar() {
        var list = document.getElementById('settlementList');
        if (!list) return;
        var locationUI = window.LocationUI;
        if (!locationUI || typeof locationUI.renderLocationList !== 'function') {
            list.innerHTML = '<div class="st-error">The shared Location list is unavailable. Check LocationUI load order.</div>';
            return;
        }
        var selectedId = _requireUIState().getSelectedLocationId();
        // Once per selection, so a branch the user closes stays closed.
        if (selectedId !== _revealedId && locationUI.revealInTree) {
            locationUI.revealInTree(selectedId);
            _revealedId = selectedId;
        }
        try {
            if (!window.LocationViewModels || typeof window.LocationViewModels.buildLocationTree !== 'function') {
                throw new Error('LocationViewModels.buildLocationTree is unavailable.');
            }
            var locationTree = window.LocationViewModels.buildLocationTree({});
            if (!Array.isArray(locationTree)) {
                throw new Error('The shared location tree did not return an array.');
            }
            locationUI.renderLocationList(list, {
            selectedId: selectedId,
            // Settlement Manager always shows the complete shared hierarchy.
            // Do not inherit transient filters from another Location view.
            filters: { searchTerm: '', typeFilter: '', statusFilter: '' },
            onSelect: function (locationId) {
                var settlement = _requireQueries().getSettlementData(locationId);
                if (!settlement && window.SettlementFactory &&
                    typeof window.SettlementFactory.ensureSettlement === 'function') {
                    var ensured = window.SettlementFactory.ensureSettlement(locationId);
                    if (ensured && ensured.success) settlement = ensured.record;
                    else {
                        _toast('This location does not host a settlement. Select a more specific eligible location.', 'info');
                        _renderSidebar();
                        return;
                    }
                }
                if (!settlement) {
                    _toast('No settlement record is available for this location.', 'info');
                    return;
                }
                _requireUIState().setSelectedLocationId(locationId);
                _setMobileSidebarOpen(false);
                _renderSidebar();
                _requireTabManager().renderActive(SCOPE);
            }
            });
            var search = document.getElementById('settlementSearch');
            if (search) search.oninput = _applySearch;
            _applySearch();
            if (locationTree.length === 0) {
                list.innerHTML = '<div class="st-empty">No locations are available. Add locations in Location Manager first.</div>';
            }
        } catch (renderError) {
            console.error('Settlement Manager: shared location list failed to load.', renderError);
            list.innerHTML = '<div class="st-error">Could not load the shared location list: ' +
                _esc(renderError.message || 'Unknown location error') + '</div>';
        }
    }

    function _toast(message, type) {
        if (typeof window.showToast === 'function') {
            window.showToast(message, type || 'info');
        } else if (typeof console !== 'undefined') {
            (type === 'error' ? console.error : console.info)('[Settlement Manager] ' + message);
        }
    }

    // =========================================================================
    // 7. MOBILE SIDEBAR
    // =========================================================================

    var _mobileSidebarWired = false;
    var MOBILE_SIDEBAR_BREAKPOINT = 768;

    function _setMobileSidebarOpen(open) {
        var sidebar = document.getElementById('locationsSidebar');
        var overlay = document.getElementById('sidebarOverlay');
        var toggle = document.getElementById('menuToggle');
        var mobile = typeof window.innerWidth === 'number'
            && window.innerWidth <= MOBILE_SIDEBAR_BREAKPOINT;
        var isOpen = mobile && open === true;

        if (sidebar) {
            sidebar.classList.toggle('visible', isOpen);
            sidebar.setAttribute('aria-hidden', mobile && !isOpen ? 'true' : 'false');
        }
        if (overlay) {
            overlay.classList.toggle('active', isOpen);
            overlay.setAttribute('aria-hidden', isOpen ? 'false' : 'true');
        }
        if (toggle) toggle.setAttribute('aria-expanded', isOpen ? 'true' : 'false');
    }

    function _wireMobileSidebar() {
        if (_mobileSidebarWired) return;
        _mobileSidebarWired = true;

        var toggle = document.getElementById('menuToggle');
        var overlay = document.getElementById('sidebarOverlay');

        if (toggle) {
            toggle.addEventListener('click', function (event) {
                event.preventDefault();
                var isOpen = toggle.getAttribute('aria-expanded') === 'true';
                _setMobileSidebarOpen(!isOpen);
            });
        }
        if (overlay) {
            overlay.addEventListener('click', function () {
                _setMobileSidebarOpen(false);
            });
        }
        document.addEventListener('keydown', function (event) {
            if (event.key === 'Escape') _setMobileSidebarOpen(false);
        });
        window.addEventListener('resize', function () {
            if (window.innerWidth > MOBILE_SIDEBAR_BREAKPOINT) {
                _setMobileSidebarOpen(false);
            }
        });

        _setMobileSidebarOpen(false);
    }

    // =========================================================================
    // 8. TOPBAR
    // =========================================================================

    function _wireTopbar() {
        var yearInput = document.getElementById('yearInput');
        var setYearBtn = document.getElementById('setYearBtn');
        if (yearInput && typeof window.getCurrentYear === 'function') {
            var y = window.getCurrentYear();
            if (typeof y === 'number') yearInput.value = String(y);
        }
        if (setYearBtn && yearInput) {
            setYearBtn.addEventListener('click', function () {
                var n = parseInt(yearInput.value, 10);
                if (!isFinite(n) || n < 1) {
                    if (typeof window.showToast === 'function') {
                        window.showToast('Enter a valid year.', 'error');
                    }
                    return;
                }
                if (typeof window.isValidYear === 'function'
                    && !window.isValidYear(n)) {
                    if (typeof window.showToast === 'function') {
                        window.showToast('Year is out of range.', 'error');
                    }
                    return;
                }
                if (!window.masterData || !window.masterData.data
                    || typeof window.saveMasterData !== 'function') {
                    if (typeof window.showToast === 'function') {
                        window.showToast('Could not save the year: storage is unavailable.', 'error');
                    }
                    return;
                }
                var previousYear = window.masterData.data.currentYear;
                window.masterData.data.currentYear = n;
                var saved = false;
                try { saved = window.saveMasterData() === true; }
                catch (saveError) { saved = false; }
                if (!saved) {
                    window.masterData.data.currentYear = previousYear;
                    if (typeof window.showToast === 'function') {
                        window.showToast('Could not save the year. The previous year was restored.', 'error');
                    }
                    return;
                }
                if (typeof window.showToast === 'function') {
                    window.showToast('Year set to ' + n + '.', 'success');
                }
                _requireTabManager().renderActive(SCOPE);
            });
        }

        var exportBtn = document.getElementById('exportBtn');
        if (exportBtn) {
            exportBtn.addEventListener('click', function () {
                if (typeof window.exportData !== 'function') {
                    if (typeof window.showToast === 'function') {
                        window.showToast('Export is unavailable: export utilities are not loaded.', 'error');
                    }
                    return;
                }
                try {
                    window.exportData();
                } catch (error) {
                    if (typeof window.showToast === 'function') {
                        window.showToast('Export failed: ' + error.message, 'error');
                    } else {
                        console.error('Settlement export failed:', error);
                    }
                }
            });
        }

        var themeBtn = document.getElementById('themeBtn');
        var themeMenu = document.getElementById('themeMenu');
        var themeName = document.getElementById('themeName');
        var themeSwitcher = window.ThemeSwitcher;
        if (themeBtn && themeMenu && themeSwitcher) {
            function themeLabel(id) {
                return id.charAt(0).toUpperCase() + id.slice(1).replace(/-/g, ' ');
            }
            themeMenu.textContent = '';
            (themeSwitcher.themes || []).forEach(function (id) {
                var item = document.createElement('li');
                item.setAttribute('role', 'none');
                var button = document.createElement('button');
                button.type = 'button';
                button.setAttribute('role', 'menuitem');
                button.setAttribute('data-theme-id', id);
                button.textContent = themeLabel(id);
                item.appendChild(button);
                themeMenu.appendChild(item);
            });
            var savedTheme = themeSwitcher.getSaved && themeSwitcher.getSaved();
            if (themeName) themeName.textContent = themeLabel(savedTheme || 'dark');
            themeBtn.addEventListener('click', function (event) {
                event.stopPropagation();
                themeMenu.hidden = !themeMenu.hidden;
                themeBtn.setAttribute('aria-expanded', themeMenu.hidden ? 'false' : 'true');
            });
            themeMenu.addEventListener('click', function (event) {
                var button = event.target.closest('[data-theme-id]');
                if (!button) return;
                var id = button.getAttribute('data-theme-id');
                themeSwitcher.apply(id);
                if (themeName) themeName.textContent = themeLabel(id);
                themeMenu.hidden = true;
                themeBtn.setAttribute('aria-expanded', 'false');
            });
            document.addEventListener('click', function (event) {
                if (!themeMenu.hidden && !themeMenu.contains(event.target) && event.target !== themeBtn) {
                    themeMenu.hidden = true;
                    themeBtn.setAttribute('aria-expanded', 'false');
                }
            });
            document.addEventListener('keydown', function (event) {
                if (event.key === 'Escape' && !themeMenu.hidden) {
                    themeMenu.hidden = true;
                    themeBtn.setAttribute('aria-expanded', 'false');
                }
            });
        }

        var importBtn = document.getElementById('importBtn');
        if (importBtn) {
            importBtn.addEventListener('click', function () {
                if (typeof window.importData !== 'function') {
                    if (typeof window.showToast === 'function') {
                        window.showToast('Import is unavailable: import utilities are not loaded.', 'error');
                    }
                    return;
                }
                window.importData().then(function () {
                    _renderSidebar();
                    _requireTabManager().renderActive(SCOPE);
                    if (typeof window.showToast === 'function') {
                        window.showToast('Import completed.', 'success');
                    }
                }).catch(function (error) {
                    if (error && error.message !== 'No file selected') {
                        if (typeof window.showToast === 'function') {
                            window.showToast('Import failed: ' + error.message, 'error');
                        } else {
                            console.error('Settlement import failed:', error);
                        }
                    }
                });
            });
        }
    }

    // =========================================================================
    // 8. CROSS-DOMAIN REFRESH
    // =========================================================================

    var _locationRefreshWired = false;
    var _settlementRefreshUnsubscribe = null;

    function _refreshAfterLocationChange() {
        _renderSidebar();

        // A deleted selected location may no longer have a settlement
        // context. Rendering through the normal context builder handles
        // that state without leaving stale tab content on screen.
        if (window.TabManager &&
            typeof window.TabManager.renderActive === 'function') {
            window.TabManager.renderActive(SCOPE);
        }
    }

    function _wireCrossDomainRefresh() {
        if (_locationRefreshWired) return;
        _locationRefreshWired = true;

        if (typeof window.addEventListener === 'function') {
            ['placeCreated', 'placeUpdated', 'placeDeleted', 'masterDataUpdated'].forEach(function (eventName) {
                window.addEventListener(eventName, function () {
                    if (window.SettlementFactory &&
                        typeof window.SettlementFactory.ensureAllSettlements === 'function') {
                        window.SettlementFactory.ensureAllSettlements();
                    }
                    if (eventName === 'masterDataUpdated' && window.EducationCommands &&
                        typeof window.EducationCommands.reconcileSettlementSchools === 'function') {
                        window.EducationCommands.reconcileSettlementSchools();
                    }
                    _refreshAfterLocationChange();
                });
            });
        }

        if (window.SettlementState &&
            typeof window.SettlementState.subscribe === 'function') {
            _settlementRefreshUnsubscribe =
                window.SettlementState.subscribe(function () {
                    _refreshAfterLocationChange();
                });
        }
    }

    // =========================================================================
    // 8. INIT
    // =========================================================================

    function _pickInitialLocation() {
        var all = _requireQueries().getAllSettlements() || [];
        return all.length > 0 ? all[0].locationId : null;
    }

    var _initialized = false;

    function init() {
        if (_initialized) return;

        var TabManager, uiState;
        try {
            TabManager = _requireTabManager();
            uiState    = _requireUIState();
            _requireQueries();
            _requireViewModels();
        } catch (depErr) {
            var panel = document.getElementById('panelContent');
            if (panel) {
                panel.innerHTML = '<div class="st-error">' +
                    'Settlement Manager could not start: ' +
                    _esc(depErr.message) + '</div>';
            }
            if (typeof console !== 'undefined' && console.error) {
                console.error(
                    'settlement-manager-bootstrap init failed:', depErr
                );
            }
            return;
        }

        // Hydrate the shared Location subsystem before settlement generation.
        // Settlement records and the sidebar both depend on the canonical location tree.
        try {
            if (!window.LocationBootstrap || typeof window.LocationBootstrap.init !== 'function') {
                throw new Error('LocationBootstrap is unavailable.');
            }
            var locationInit = window.LocationBootstrap.init();
            if (locationInit && locationInit.success === false) {
                throw new Error('LocationBootstrap did not initialise successfully.');
            }
        } catch (locationInitError) {
            console.error('Settlement Manager: shared Location subsystem failed to initialise.', locationInitError);
            var locationList = document.getElementById('settlementList');
            if (locationList) {
                locationList.innerHTML = '<div class="st-error">Could not initialise the shared location list: ' +
                    _esc(locationInitError.message || 'Unknown location error') + '</div>';
            }
            return;
        }

        // Rebuild canonical indexes against current data.
        if (window.SettlementState
            && typeof window.SettlementState.rebuildIndexes === 'function') {
            try { window.SettlementState.rebuildIndexes(); } catch (e) {}
        }

        // Settlement records are generated from the shared Location hierarchy.
        // This is idempotent: existing records are preserved and only eligible,
        // most-specific active locations receive new records.
        if (window.SettlementFactory &&
            typeof window.SettlementFactory.ensureAllSettlements === 'function') {
            var autoSettlements = window.SettlementFactory.ensureAllSettlements();
            if (autoSettlements && autoSettlements.failures && autoSettlements.failures.length &&
                typeof console !== 'undefined' && console.warn) {
                console.warn('Settlement auto-generation had location failures:', autoSettlements.failures);
            }
        }

        // Existing Education institutions receive their physical School
        // feature once per location. The feature command applies the normal
        // construction cost and debt financing rules.
        if (window.EducationCommands &&
            typeof window.EducationCommands.reconcileSettlementSchools === 'function') {
            var schoolSync = window.EducationCommands.reconcileSettlementSchools();
            if (schoolSync && schoolSync.failures && schoolSync.failures.length &&
                typeof console !== 'undefined' && console.warn) {
                console.warn('Settlement school reconciliation had failures:', schoolSync.failures);
            }
        }

        var strip = document.getElementById('settlementTabStrip');
        var containerRoot = strip ? strip.parentNode : document.body;

        // Populate tab icons from the shared icon registry. Labels remain
        // visible on desktop and are hidden by the manager's mobile CSS.
        var tabIcons = {
            overview: 'LOCATION',
            economy: 'CENSUS',
            features: 'STAR_4',
            roles: 'ROLES',
            industry: 'GEAR',
            residence: 'HOME',
            education: 'BOOK',
            religion: 'STAR',
            crime: 'SHIELD',
            history: 'TIMELINE'
        };
        if (strip) {
            var tabButtons = strip.querySelectorAll('.manager-subtab[data-tab]');
            for (var ti = 0; ti < tabButtons.length; ti++) {
                var tabId = tabButtons[ti].dataset.tab;
                var iconNode = tabButtons[ti].querySelector('.manager-subtab-icon');
                if (iconNode && tabIcons[tabId]) {
                    iconNode.innerHTML = _icon(tabIcons[tabId]);
                }
            }
        }

        TabManager.configure(SCOPE, {
            containerRoot: containerRoot,
            resolveContainer: function (tabId) {
                return document.getElementById(SCOPE + '-pane-' + tabId);
            },
            buildContext: _buildContext,
            getActiveTabId: function () {
                return uiState.getActiveTabId() || DEFAULT_ACTIVE_TAB_ID;
            },
            setActiveTabId: function (tabId) {
                uiState.setActiveTabId(tabId);
                _syncTabStrip(tabId);
            },
            buildEmptyState: _buildEmptyState
        });

        TabManager.init();

        _wireMobileSidebar();
        _wireTopbar();
        _wireCrossDomainRefresh();

        var initial = uiState.getSelectedLocationId() || _pickInitialLocation();
        if (initial) uiState.setSelectedLocationId(initial);

        _renderSidebar();

        var activeTab = uiState.getActiveTabId() || DEFAULT_ACTIVE_TAB_ID;
        _syncTabStrip(activeTab);
        TabManager.renderActive(SCOPE);

        // Commit initialization only after every setup step succeeds.
        // If setup throws, a later init() call can retry.
        _initialized = true;
    }

    function refresh() {
        if (window.SettlementState
            && typeof window.SettlementState.rebuildIndexes === 'function') {
            try { window.SettlementState.rebuildIndexes(); } catch (e) {}
        }
        _renderSidebar();
        _requireTabManager().renderActive(SCOPE);
    }

    if (document.readyState === 'loading') {
        document.addEventListener('DOMContentLoaded', init);
    } else {
        init();
    }

    window.SettlementManagerBootstrap = Object.freeze({
        init: init,
        refresh: refresh
    });

})();
