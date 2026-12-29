// js/tabs/government-manager-bootstrap.js
/**
 * =============================================================================
 * GOVERNMENT MANAGER BOOTSTRAP
 * js/tabs/government-manager-bootstrap.js
 * =============================================================================
 *
 * LOCATION: js/tabs/government-manager-bootstrap.js
 *
 * PURPOSE:
 *   The single orchestrator for GovernmentManager.html. Owns:
 *     - dependency checks (loud, not silent)
 *     - storage init + master data load
 *     - GovernmentBootstrap.init (hydrates GovernmentState)
 *     - TabManager.configure for the 'government' scope
 *     - TabManager.init (document-level click router)
 *     - tab strip + pane visual sync
 *     - sidebar (location tree) wiring
 *     - topbar (import / export / refresh / year / theme) wiring
 *     - initial tab render
 *
 * NON-OBVIOUS DECISIONS:
 *
 *   containerRoot is the .main-panel element (the parent of BOTH the
 *   tab strip and the pane container). TabManager's click router walks
 *   up from a [data-tab] click and asks each configured scope whether
 *   containerRoot.contains(button). If containerRoot were only
 *   #panelContent (the pane container), clicks on the strip would fail
 *   to route because the strip is a sibling of the pane container,
 *   not a descendant. Using .main-panel makes both the strip and the
 *   panes descendants, so routing works.
 *
 *   TabManager does NOT toggle .active on panes. Its renderer contract
 *   is fn(container, context) — the container is filled but not shown.
 *   setActiveTabId in the config MUST call _syncTabStrip, which toggles
 *   .active on the pane whose data-tab-content matches. Without this,
 *   the strip highlights the right tab but the pane below stays
 *   display:none.
 *
 *   The active tab id lives in GovernmentUIState (not in this file).
 *   This lets other modules (e.g. a future "open this tab" deep link)
 *   read/write it without importing this bootstrap.
 *
 *   TabManager.setActive() does not exist. The initial active tab is
 *   set through uiState.setActiveTabId(initialTab) (which is the
 *   config hook, and persists), then _syncTabStrip(initialTab) syncs
 *   the DOM, then TabManager.renderActive(SCOPE) renders. Calling
 *   TabManager.setActive(...) throws and aborts init() before the
 *   first render — that was the prior bug this revision fixes.
 *
 *   _syncTabStrip scopes its pane lookup to containerRoot rather than
 *   document. On GovernmentManager.html that is the same set of
 *   elements, but on a shared test page or a future side-by-side
 *   manager, an unscoped query would flip the wrong pane's .active.
 *
 * DEPENDENCIES (hard — init() throws visibly if missing):
 *   - js/core/tab-manager.js
 *   - js/government/government-ui-state.js
 *   - js/government/government-bootstrap.js
 *   - js/government/government-queries.js
 *   - js/location/location-queries.js
 *   - js/core/storage.js (loadMasterData, initializeStorage)
 *   - js/core/formatting.js (escapeHtml)
 *   - js/core/icons.js (Icons)
 *
 * DEPENDENCIES (soft — toast if missing at click time):
 *   - openModal / confirmDialog (modals-core.js)
 *   - importData / exportData (exportUtils.js)
 *   - ThemeSwitcher (theme-boot.js)
 *   - getPlaces / getCurrentYear / setCurrentYear / isValidYear (core)
 *   - LocationUI.renderLocationList (location-ui-list.js)
 *
 * =============================================================================
 * REFACTOR HISTORY:
 *   - Replaced the inline <script> blocks in GovernmentManager.html that
 *     previously hardcoded the SUBTABS array, kept activeSubtabId in a
 *     module-scoped var, re-rendered the whole strip on every click,
 *     and wired sidebar / topbar / year / theme inline.
 *   - Removed TabManager.setActive(SCOPE, initialTab) — it is not a
 *     method on TabManager, and the call threw inside init() before
 *     the initial render, leaving the page with an empty pane on
 *     first load. Replaced with uiState.setActiveTabId(initialTab)
 *     followed by _syncTabStrip(initialTab) and
 *     TabManager.renderActive(SCOPE).
 *   - _syncTabStrip now scopes its pane lookup to .main-panel instead
 *     of the whole document. Same behavior on this page; correct
 *     behavior if a second manager shares the document.
 *   - Dependency checks (_requireTabManager / _requireUIState /
 *     _requireQueries / _requireLocationQueries) are kept loud and
 *     init() catches their throw and writes a visible error into
 *     #panelContent. The previous revision had this, and it is
 *     preserved — a missing dependency must be a rendered error, not
 *     a silent blank page.
 *   - _reinitAll no longer calls _setupSidebar() after re-hydration
 *     unless the sidebar container is still mounted. That call was
 *     guarded only by "does #placeList exist", which is true even
 *     after a re-render; re-binding the fallback list handler each
 *     time accumulated a duplicate listener on the container. The
 *     new version re-renders the sidebar content via the same
 *     LocationUI path, and skips fallback rebinding.
 * =============================================================================
 */

(function () {
    'use strict';

    // =========================================================================
    // 1. CONSTANTS
    // =========================================================================

    var SCOPE = 'government';

    var KNOWN_TAB_IDS = [
        'details',
        'departments',
        'history',
        'laws',
        'economy'
    ];

    var DEFAULT_ACTIVE_TAB_ID = 'details';

    // Icon name per tab id. The strip is built by this file (not by the
    // HTML) so the icon map lives here.
    var TAB_META = {
        details:     { label: 'Details',     icon: 'CROWN' },
        departments: { label: 'Departments', icon: 'HOUSEHOLD' },
        history:     { label: 'History',     icon: 'TIMELINE' },
        laws:        { label: 'Civil Laws',  icon: 'SHIELD' },
        economy:     { label: 'Economy',     icon: 'COIN' }
    };

    // =========================================================================
    // 2. DEPENDENCY HELPERS
    // =========================================================================
    //
    // _requireX throws; init() catches and writes a visible error. A
    // missing dependency is a load-order bug and must be loud, but a
    // throw from init() during DOMContentLoaded is swallowed by the
    // browser — so the catch writes into the page.

    function _esc(s) {
        if (typeof window.escapeHtml === 'function') {
            return window.escapeHtml(s);
        }
        if (s === null || s === undefined) return '';
        return String(s)
            .replace(/&/g, '&amp;').replace(/</g, '&lt;')
            .replace(/>/g, '&gt;').replace(/"/g, '&quot;')
            .replace(/'/g, '&#39;');
    }

    function _icon(name) {
        if (typeof window.getIcon === 'function') {
            try {
                var s = window.getIcon(name);
                if (typeof s === 'string') return s;
            } catch (e) { /* fall through */ }
        }
        return (window.Icons && typeof window.Icons[name] === 'string')
            ? window.Icons[name]
            : '';
    }

    function _toast(msg, type) {
        if (typeof window.showToast === 'function') window.showToast(msg, type);
    }

    function _requireTabManager() {
        if (!window.TabManager
            || typeof window.TabManager.configure !== 'function'
            || typeof window.TabManager.register !== 'function'
            || typeof window.TabManager.init !== 'function'
            || typeof window.TabManager.renderActive !== 'function'
            || typeof window.TabManager.requestRender !== 'function') {
            throw new Error(
                'government-manager-bootstrap: TabManager is missing or ' +
                'incomplete. Load js/core/tab-manager.js first.'
            );
        }
        return window.TabManager;
    }

    function _requireUIState() {
        if (!window.GovernmentUIState
            || typeof window.GovernmentUIState.getActiveTabId !== 'function'
            || typeof window.GovernmentUIState.setActiveTabId !== 'function'
            || typeof window.GovernmentUIState.getSelectedLocationId !== 'function'
            || typeof window.GovernmentUIState.setSelectedLocationId !== 'function'
            || typeof window.GovernmentUIState.setKnownTabIds !== 'function') {
            throw new Error(
                'government-manager-bootstrap: GovernmentUIState is missing or ' +
                'incomplete. Load js/government/government-ui-state.js first.'
            );
        }
        return window.GovernmentUIState;
    }

    function _requireQueries() {
        if (!window.GovernmentQueries) {
            throw new Error(
                'government-manager-bootstrap: GovernmentQueries is missing. ' +
                'Load js/government/government-queries.js first.'
            );
        }
        return window.GovernmentQueries;
    }

    function _requireLocationQueries() {
        if (!window.LocationQueries
            || typeof window.LocationQueries.getPlaceSummary !== 'function') {
            throw new Error(
                'government-manager-bootstrap: LocationQueries is missing or ' +
                'incomplete. Load js/location/location-queries.js first.'
            );
        }
        return window.LocationQueries;
    }

    // =========================================================================
    // 3. CONTAINER-ROOT RESOLUTION
    // =========================================================================
    //
    // The config passes the .main-panel element (or a resolver for it).
    // _resolveContainerRoot is used both for configuring TabManager and
    // for scoping the pane lookup in _syncTabStrip. A missing .main-panel
    // is a layout bug; every path that needs it fails visibly via
    // init()'s dependency check.

    function _resolveContainerRoot() {
        return document.querySelector('.main-panel');
    }

    // =========================================================================
    // 4. TAB STRIP + PANE SYNC
    // =========================================================================
    //
    // Sets the visual active state on the strip buttons and the panes.
    // The strip and panes are NOT re-rendered — only classList / aria
    // attributes are toggled. This is what makes rapid tab switching
    // cheap and what keeps focus on the clicked button.
    //
    // Pane lookup is scoped to .main-panel: on this page that is the
    // same set as document, but on a shared document an unscoped
    // query would flip the wrong pane's .active.

    function _syncTabStrip(activeTabId) {
        var root = _resolveContainerRoot();
        if (!root) return;

        var strip = document.getElementById('governmentTabStrip');
        if (strip) {
            var buttons = strip.querySelectorAll('[data-tab]');
            for (var i = 0; i < buttons.length; i++) {
                var btn = buttons[i];
                var isActive = btn.getAttribute('data-tab') === activeTabId;
                btn.classList.toggle('active', isActive);
                btn.setAttribute('aria-selected', isActive ? 'true' : 'false');
                btn.setAttribute('tabindex', isActive ? '0' : '-1');
            }
        }

        var panes = root.querySelectorAll('[data-tab-content]');
        for (var p = 0; p < panes.length; p++) {
            var pane = panes[p];
            var isPaneActive = pane.getAttribute('data-tab-content') === activeTabId;
            pane.classList.toggle('active', isPaneActive);
            pane.hidden = !isPaneActive;
        }
    }

    /**
     * Builds the tab strip markup. Called once at init. The strip is
     * static; the panes are static (empty divs); the TabManager
     * renderer fills each pane on activation.
     */
    function _buildTabStrip() {
        var strip = document.getElementById('governmentTabStrip');
        if (!strip) return;

        var html = '';
        for (var i = 0; i < KNOWN_TAB_IDS.length; i++) {
            var tabId = KNOWN_TAB_IDS[i];
            var meta = TAB_META[tabId];
            if (!meta) continue;
            var iconSvg = _icon(meta.icon);
            html +=
                '<button type="button" class="manager-subtab" ' +
                    'data-tab="' + _esc(tabId) + '" ' +
                    'role="tab" ' +
                    'aria-selected="false" ' +
                    'tabindex="-1">' +
                    (iconSvg
                        ? '<span class="manager-subtab-icon" aria-hidden="true">' +
                            iconSvg +
                          '</span>'
                        : '') +
                    '<span class="manager-subtab-label">' + _esc(meta.label) + '</span>' +
                '</button>';
        }
        strip.innerHTML = html;
    }

    /**
     * Builds the pane containers. One empty div per tab, each with
     * id="government-pane-<tabId>" and data-tab-content="<tabId>".
     * TabManager.resolveContainer looks these up by id.
     */
    function _buildPanes() {
        var wrapper = document.getElementById('panelContent');
        if (!wrapper) return;

        var html = '';
        for (var i = 0; i < KNOWN_TAB_IDS.length; i++) {
            var tabId = KNOWN_TAB_IDS[i];
            html +=
                '<div class="tab-pane" ' +
                    'id="government-pane-' + _esc(tabId) + '" ' +
                    'data-tab-content="' + _esc(tabId) + '" ' +
                    'role="tabpanel" ' +
                    'hidden></div>';
        }
        wrapper.innerHTML = html;
    }

    function _wireTabStrip() {
        var strip = document.getElementById('governmentTabStrip');
        if (!strip || strip.__governmentTabClickWired) return;
        strip.__governmentTabClickWired = true;
        strip.addEventListener('click', function (event) {
            var button = event.target && event.target.closest
                ? event.target.closest('[data-tab]')
                : null;
            if (!button || !strip.contains(button)) return;
            var tabId = button.getAttribute('data-tab');
            if (KNOWN_TAB_IDS.indexOf(tabId) === -1) return;
            event.preventDefault();
            event.stopPropagation();
            var ui = _requireUIState();
            if (!ui.getSelectedLocationId()) {
                var initialLocationId = _pickInitialLocation();
                if (initialLocationId) ui.setSelectedLocationId(initialLocationId);
            }
            ui.setActiveTabId(tabId);
            window.TabManager.setActiveTabId(SCOPE, tabId);
            _syncTabStrip(tabId);
            _renderActiveTab();
        });
    }

    // =========================================================================
    // 5. CONTEXT BUILDER
    // =========================================================================
    //
    // Shape:
    //   {
    //     locationId:      string,
    //     locationName:    string,
    //     governmentState: { locationId, place }
    //   }
    //
    // Returns null when no location is selected — TabManager writes the
    // 'no-context' empty state.
    //
    // The place projection is fetched fresh each render via
    // LocationQueries.getPlaceSummary. Tabs may read it freely; it is a
    // projection, not the canonical record.

    function _buildContext() {
        var ui = _requireUIState();
        var LQ = _requireLocationQueries();

        var locationId = ui.getSelectedLocationId();
        var place = null;

        // The selected location is view state, not canonical data. Recover
        // a valid selection if another manager action or stale saved state
        // has cleared it, rather than making every tab appear unavailable.
        if (locationId) {
            try { place = LQ.getPlaceSummary(locationId); }
            catch (e) { place = null; }
        }
        if (!place) {
            locationId = _pickInitialLocation();
            if (!locationId) return null;
            ui.setSelectedLocationId(locationId);
            try { place = LQ.getPlaceSummary(locationId); }
            catch (fallbackError) { place = null; }
        }
        if (!locationId || !place) return null;

        return {
            locationId: locationId,
            locationName: place
                ? (place.displayName || place.name || '')
                : '',
            governmentState: {
                locationId: locationId,
                place: place
            }
        };
    }

    // =========================================================================
    // 6. EMPTY-STATE BUILDER
    // =========================================================================

    function _buildEmptyState(tabId, reason) {
        if (reason === 'no-context') {
            return '<div class="empty-state">' +
                'Select a government from the sidebar to view this tab.' +
                '</div>';
        }
        if (reason === 'no-renderer') {
            return '<div class="empty-state">' +
                'The "' + _esc(tabId) + '" tab is not loaded. ' +
                'Load js/tabs/government-' + _esc(tabId) + '-tab.js.' +
                '</div>';
        }
        if (reason === 'no-container') {
            return '<div class="empty-state gov-startup-error">' +
                'Missing pane for tab "' + _esc(tabId) + '". ' +
                'The tab strip and pane container are out of sync.' +
                '</div>';
        }
        return '';
    }

    // =========================================================================
    // 7. SIDEBAR
    // =========================================================================

    function _setupSidebar() {
        var container = document.getElementById('placeList');
        if (!container) return;

        var ui = _requireUIState();

        if (window.LocationUI
            && typeof window.LocationUI.renderLocationList === 'function') {
            try {
                window.LocationUI.renderLocationList('placeList', {
                    selectedId: ui.getSelectedLocationId(),
                    onSelect: function (placeOrId) {
                        var id = (typeof placeOrId === 'string')
                            ? placeOrId
                            : (placeOrId && placeOrId.id ? placeOrId.id : null);
                        if (!id) return;
                        _onSidebarSelect(id);
                    }
                });
                return;
            } catch (e) {
                if (typeof console !== 'undefined' && console.error) {
                    console.error(
                        'government-manager-bootstrap: ' +
                        'LocationUI.renderLocationList threw',
                        e
                    );
                }
            }
        }

        // Fallback: flat list.
        var places = (typeof window.getPlaces === 'function')
            ? window.getPlaces()
            : [];
        if (!places || places.length === 0) {
            container.innerHTML =
                '<div class="empty-state">No governments found</div>';
            return;
        }

        var html = '<div class="place-tree">';
        for (var i = 0; i < places.length; i++) {
            var p = places[i];
            var sel = (p.id === ui.getSelectedLocationId());
            html += '<div class="place-item' + (sel ? ' selected' : '') + '" ' +
                'data-place-id="' + _esc(p.id) + '">' +
                _esc(p.displayName || p.name || 'Unknown') +
                '</div>';
        }
        html += '</div>';
        container.innerHTML = html;

        // The sidebar container is persistent even when its children are
        // replaced. Keep one delegated listener and resolve the clicked
        // place from the current DOM on every event.
        if (container.__governmentFallbackSidebarWired) return;
        container.__governmentFallbackSidebarWired = true;
        container.addEventListener('click', function (e) {
            var item = e.target.closest('[data-place-id]');
            if (!item) return;
            var id = item.getAttribute('data-place-id');
            if (!id) return;
            _onSidebarSelect(id);
        });
    }

    function _onSidebarSelect(locationId) {
        var ui = _requireUIState();
        ui.setSelectedLocationId(locationId);
        _syncTabStrip(ui.getActiveTabId());
        _renderActiveTab();
        if (window.innerWidth <= 768) _closeSidebar();
    }

    function _openSidebar() {
        var s = document.getElementById('locationsSidebar');
        var o = document.getElementById('sidebarOverlay');
        var toggle = document.getElementById('menuToggle');
        if (s) {
            s.classList.add('visible');
            s.setAttribute('aria-hidden', 'false');
        }
        if (o) { o.classList.add('active'); o.setAttribute('aria-hidden', 'false'); }
        if (toggle) toggle.setAttribute('aria-expanded', 'true');
    }

    function _closeSidebar() {
        var s = document.getElementById('locationsSidebar');
        var o = document.getElementById('sidebarOverlay');
        var toggle = document.getElementById('menuToggle');
        var mobile = window.innerWidth <= 768;
        if (s) {
            s.classList.remove('visible');
            s.setAttribute('aria-hidden', mobile ? 'true' : 'false');
        }
        if (o) { o.classList.remove('active'); o.setAttribute('aria-hidden', 'true'); }
        if (toggle) toggle.setAttribute('aria-expanded', 'false');
    }

    function _toggleSidebar() {
        var s = document.getElementById('locationsSidebar');
        if (!s) return;
        if (s.classList.contains('visible')) _closeSidebar();
        else _openSidebar();
    }

    // =========================================================================
    // 8. TOPBAR
    // =========================================================================

    function _setupUIText() {
        var title = document.getElementById('govManagerTitle');
        if (title) {
            title.textContent = 'Government';
        }
        var sidebarTitle = document.getElementById('sidebarTitle');
        if (sidebarTitle) {
            sidebarTitle.innerHTML =
                _icon('LOCATION') + ' <span>GOVERNMENTS</span>';
        }
        var importBtn = document.getElementById('importBtn');
        if (importBtn) importBtn.querySelector('span') && (importBtn.querySelector('span').textContent = 'World data import');
        var exportBtn = document.getElementById('exportBtn');
        if (exportBtn) exportBtn.querySelector('span') && (exportBtn.querySelector('span').textContent = 'World data export');
        var refreshBtn = document.getElementById('refreshBtn');
        if (refreshBtn) { var refreshLabel = refreshBtn.querySelector('span'); if (refreshLabel) refreshLabel.textContent = 'Refresh'; }
        var loadingText = document.getElementById('loadingText');
        if (loadingText) loadingText.textContent = 'Loading governments...';
    }

    function _setupTopBar() {
        var importBtn = document.getElementById('importBtn');
        if (importBtn) {
            importBtn.addEventListener('click', function () {
                if (typeof window.importData !== 'function') {
                    _toast('Import not available', 'error');
                    return;
                }
                window.importData()
                    .then(function () {
                        _reinitAll();
                        _toast('Import successful', 'success');
                    })
                    .catch(function (err) {
                        _toast(
                            'Import failed: ' +
                            (err && err.message ? err.message : 'unknown'),
                            'error'
                        );
                    });
            });
        }

        var exportBtn = document.getElementById('exportBtn');
        if (exportBtn) {
            exportBtn.addEventListener('click', function () {
                if (typeof window.exportData !== 'function') {
                    _toast('Export not available', 'error');
                    return;
                }
                try {
                    window.exportData();
                    _toast('Export started', 'success');
                } catch (e) {
                    _toast(
                        'Export failed: ' + (e.message || 'unknown'),
                        'error'
                    );
                }
            });
        }

        var refreshBtn = document.getElementById('refreshBtn');
        if (refreshBtn) {
            refreshBtn.addEventListener('click', function () {
                if (typeof window.loadMasterData !== 'function') {
                    _toast('Refresh unavailable: storage loader is missing.', 'error');
                    return;
                }
                var result;
                try {
                    result = window.loadMasterData();
                } catch (error) {
                    _toast('Refresh failed: ' +
                        (error && error.message ? error.message : 'unknown error'), 'error');
                    return;
                }
                if (!result || result.ok !== true) {
                    _toast('Refresh failed: ' +
                        (result && (result.message || result.error)
                            ? (result.message || result.error)
                            : 'world data could not be loaded'), 'error');
                    return;
                }
                _reinitAll();
                _toast('Government data refreshed.', 'success');
            });
        }

        _setupYearControl();
        _setupThemeSwitcher();
        _setupMobileToggle();
    }

    function _setupYearControl() {
        var input = document.getElementById('yearInput');
        var btn = document.getElementById('setYearBtn');
        if (!input || !btn) return;

        function _syncFromCanonical() {
            try {
                var y = (typeof window.getCurrentYear === 'function')
                    ? window.getCurrentYear()
                    : (window.masterData && window.masterData.data
                        ? window.masterData.data.currentYear
                        : null);
                if (typeof y === 'number' && isFinite(y)) {
                    input.value = String(y);
                }
            } catch (e) { /* ignore */ }
        }
        _syncFromCanonical();

        function _applyYear() {
            var y = parseInt(input.value, 10);
            if (!isFinite(y)) {
                _toast('Enter a valid year', 'error');
                return;
            }
            if (typeof window.isValidYear === 'function'
                && window.isValidYear(y) !== true) {
                _toast('Year out of range', 'error');
                return;
            }

            var applied = false;
            if (typeof window.setCurrentYear === 'function') {
                try {
                    var r = window.setCurrentYear(y);
                    if (r === false) {
                        _toast('Could not set year', 'error');
                        return;
                    }
                    applied = true;
                } catch (e) {
                    _toast(
                        'Set year failed: ' + (e.message || 'unknown'),
                        'error'
                    );
                    return;
                }
            }

            if (!applied) {
                if (!window.masterData || !window.masterData.data) {
                    _toast('Storage not initialized', 'error');
                    return;
                }
                window.masterData.data.currentYear = y;
                if (typeof window.markDataDirty === 'function') {
                    try { window.markDataDirty(); } catch (e) { /* ignore */ }
                }
                if (typeof window.saveMasterData === 'function') {
                    try { window.saveMasterData(); } catch (e) { /* ignore */ }
                }
                applied = true;
            }

            if (applied) {
                _toast('Year set to ' + y, 'success');
                _syncFromCanonical();
                _renderActiveTab();
                // The sidebar content is not year-dependent, but the
                // LocationUI render path re-reads its projection on
                // every call. Re-rendering it here is cheap and
                // matches the old inline behavior.
                _setupSidebar();
            }
        }

        btn.addEventListener('click', _applyYear);
        input.addEventListener('keydown', function (e) {
            if (e.key === 'Enter') {
                e.preventDefault();
                _applyYear();
            }
        });
    }

    function _setupThemeSwitcher() {
        var themeBtn = document.getElementById('themeBtn');
        var themeMenu = document.getElementById('themeMenu');
        var themeName = document.getElementById('themeName');
        var switcher = window.ThemeSwitcher;
        if (!themeBtn || !themeMenu || !switcher) return;

        function _label(id) {
            var labels = {
                dark: 'System Dark', light: 'System Light', vaporwave: 'Vaporwave',
                'salmon-lime': 'Salmon Lime', 'dating-sim': 'Dating Sim',
                pastel: 'Pastel', carnival: 'Carnival', maximal: 'Maximal',
                gits: 'GITS', nouveau: 'Nouveau', 'ukiyo-e': 'Ukiyo-e',
                nature: 'Nature', kmt: 'KMT', gaslight: 'Gaslight',
                grotesque: 'Grotesque', illuminated: 'Illuminated',
                discowing: 'Disco Wing', 'choc-cake': 'Choc Cake', dada: 'Dada',
                brutalist: 'Brutalist', orchestrion: 'Orchestrion',
                rococo: 'Rococo', 'nautical-tile': 'Nautical Tile'
            };
            return labels[id] || id.charAt(0).toUpperCase() + id.slice(1).replace(/-/g, ' ');
        }
        function _updateLabel(id) {
            if (themeName) themeName.textContent = _label(id);
        }
        function _buildMenu() {
            var html = '';
            for (var i = 0; i < switcher.themes.length; i++) {
                var id = switcher.themes[i];
                html += '<li role="none"><button role="menuitem" type="button" ' +
                    'data-theme-id="' + _esc(id) + '">' +
                    _esc(_label(id)) +
                    '</button></li>';
            }
            themeMenu.innerHTML = html;
        }
        function _openMenu() {
            themeMenu.hidden = false;
            themeBtn.setAttribute('aria-expanded', 'true');
        }
        function _closeMenu() {
            themeMenu.hidden = true;
            themeBtn.setAttribute('aria-expanded', 'false');
        }

        themeBtn.addEventListener('click', function (e) {
            e.stopPropagation();
            if (themeMenu.hidden) _openMenu(); else _closeMenu();
        });
        themeMenu.addEventListener('click', function (e) {
            var b = e.target.closest('[data-theme-id]');
            if (!b) return;
            var id = b.getAttribute('data-theme-id');
            switcher.apply(id);
            _updateLabel(id);
            _closeMenu();
        });
        document.addEventListener('click', function (e) {
            if (!themeMenu.hidden) {
                if (themeMenu.contains(e.target)) return;
                if (e.target === themeBtn) return;
                _closeMenu();
            }
        });

        _buildMenu();
        var saved = switcher.getSaved();
        if (saved) _updateLabel(saved);
    }

    function _setupMobileToggle() {
        var menuToggle = document.getElementById('menuToggle');
        if (menuToggle) {
            menuToggle.setAttribute('aria-expanded', 'false');
            menuToggle.addEventListener('click', _toggleSidebar);
        }
        var overlay = document.getElementById('sidebarOverlay');
        if (overlay) overlay.addEventListener('click', _closeSidebar);
        document.addEventListener('keydown', function (event) {
            if (event.key === 'Escape') _closeSidebar();
        });
        window.addEventListener('resize', function () {
            if (window.innerWidth > 768) _closeSidebar();
        });
        if (window.innerWidth <= 768) _closeSidebar();
        else {
            var sidebar = document.getElementById('locationsSidebar');
            if (sidebar) sidebar.setAttribute('aria-hidden', 'false');
        }
    }

    // =========================================================================
    // 9. RENDER DRIVER
    // =========================================================================

    function _renderActiveTab() {
        var TM = window.TabManager;
        if (!TM || typeof TM.renderActive !== 'function') return;
        try {
            TM.renderActive(SCOPE);
        } catch (e) {
            if (typeof console !== 'undefined' && console.error) {
                console.error(
                    'government-manager-bootstrap: renderActive threw',
                    e
                );
            }
        }
    }

    function _pickInitialLocation() {
        var places = (typeof window.getPlaces === 'function')
            ? window.getPlaces()
            : [];
        if (!places || places.length === 0) return null;
        // Prefer a non-root location with a variableKey (the same
        // heuristic the old inline script used).
        for (var i = 0; i < places.length; i++) {
            if (places[i].variableKey && places[i].variableKey !== 'world_root') {
                return places[i].id;
            }
        }
        return places[0].id;
    }

    /**
     * Called by import / refresh / year-change. Re-runs the parts of
     * init() that must react to changed data:
     *   - GovernmentBootstrap.reinit() if provided
     *   - sidebar re-render (fresh projection)
     *   - active tab re-render (fresh context)
     *
     * Does NOT re-run _setupSidebar() unconditionally — the year-change
     * path already calls it explicitly because that path may not be
     * running on a fresh DOM. _reinitAll keeps the sidebar re-render
     * scoped to the LocationUI path when it is available, and skips
     * the fallback rebind (which would accumulate a duplicate listener).
     */
    function _reinitAll() {
        if (window.GovernmentBootstrap
            && typeof window.GovernmentBootstrap.reinit === 'function') {
            try { window.GovernmentBootstrap.reinit(); }
            catch (e) { /* logged by the caller's toast path */ }
        }

        if (window.LocationUI
            && typeof window.LocationUI.renderLocationList === 'function') {
            var ui = _requireUIState();
            try {
                window.LocationUI.renderLocationList('placeList', {
                    selectedId: ui.getSelectedLocationId(),
                    onSelect: function (placeOrId) {
                        var id = (typeof placeOrId === 'string')
                            ? placeOrId
                            : (placeOrId && placeOrId.id ? placeOrId.id : null);
                        if (!id) return;
                        _onSidebarSelect(id);
                    }
                });
            } catch (e) {
                if (typeof console !== 'undefined' && console.error) {
                    console.error(
                        'government-manager-bootstrap: sidebar re-render threw',
                        e
                    );
                }
            }
        }

        _renderActiveTab();
    }

    // =========================================================================
    // LOCATION CHANGE SUBSCRIPTIONS
    // =========================================================================

    var _locationEventsBound = false;

    function _bindLocationEvents() {
        if (_locationEventsBound || typeof window.addEventListener !== 'function') return;
        _locationEventsBound = true;

        function refreshAfterLocationChange() {
            var ui = _requireUIState();
            var selectedId = ui.getSelectedLocationId();
            if (selectedId && window.LocationQueries &&
                typeof window.LocationQueries.getPlaceSummary === 'function' &&
                !window.LocationQueries.getPlaceSummary(selectedId)) {
                ui.setSelectedLocationId(_pickInitialLocation());
            }
            _reinitAll();
        }

        window.addEventListener('placeUpdated', refreshAfterLocationChange);
        window.addEventListener('placeDeleted', refreshAfterLocationChange);

        // Current-leader rank eligibility is derived from live Character facts.
        // Refresh the active Government view when a character's rank changes.
        window.addEventListener('characterChanged', function () {
            _renderActiveTab();
        });
    }

    // =========================================================================
    // 10. INIT
    // =========================================================================

    var _initialized = false;

    function init() {
        if (_initialized) return;

        // Storage must be initialised before the domain scripts execute.
        // GovernmentManager.html performs that early load; reuse its result
        // here rather than loading the world a second time.
        var storageResult = window.__governmentManagerStorageInitResult;
        if (!storageResult) {
            try {
                if (typeof window.initializeStorage !== 'function') {
                    throw new Error('Storage initialisation is unavailable. Load js/core/storage.js first.');
                }
                storageResult = window.initializeStorage();
            } catch (storageError) {
                storageResult = {
                    ok: false,
                    error: storageError && storageError.message
                        ? storageError.message
                        : 'storage-error'
                };
            }
        }
        if (!storageResult || storageResult.ok !== true) {
            var storageMessage = 'Government Manager could not load your world: ' +
                (storageResult && storageResult.error ? storageResult.error : 'storage initialisation failed.');
            if (typeof console !== 'undefined' && console.error) {
                console.error('government-manager-bootstrap:', storageMessage);
            }
            var storagePanel = document.getElementById('panelContent');
            if (storagePanel) {
                storagePanel.innerHTML =
                    '<div class="empty-state gov-startup-error">' +
                    _esc(storageMessage) +
                    '</div>';
            }
            return;
        }

        // --- Dependency check: loud failure, visible to the user ---
        var TabManager, uiState;
        try {
            TabManager = _requireTabManager();
            uiState = _requireUIState();
            _requireQueries();
            _requireLocationQueries();
            if (!_resolveContainerRoot()) {
                throw new Error(
                    'government-manager-bootstrap: .main-panel is missing ' +
                    'from the DOM. Load this script after the shell HTML.'
                );
            }
        } catch (depErr) {
            if (typeof console !== 'undefined' && console.error) {
                console.error('government-manager-bootstrap: dependency check failed', depErr);
            }
            var panel = document.getElementById('panelContent');
            if (panel) {
                panel.innerHTML =
                    '<div class="empty-state gov-startup-error">' +
                    'Government Manager failed to start: ' +
                    _esc(depErr.message || 'missing dependency') +
                    '</div>';
            }
            return;
        }

        // --- Domain bootstrap: hydrate GovernmentState ---
        if (!window.GovernmentBootstrap ||
            typeof window.GovernmentBootstrap.init !== 'function') {
            var bootstrapError = new Error(
                'GovernmentBootstrap is missing. Load js/government/government-bootstrap.js first.'
            );
            if (typeof console !== 'undefined' && console.error) {
                console.error('government-manager-bootstrap:', bootstrapError);
            }
            var bootstrapPanel = document.getElementById('panelContent');
            if (bootstrapPanel) {
                bootstrapPanel.innerHTML =
                    '<div class="empty-state gov-startup-error">' +
                    _esc(bootstrapError.message) +
                    '</div>';
            }
            return;
        }
        try {
            var domainResult = window.GovernmentBootstrap.init();
            if (domainResult && domainResult.success === false) {
                throw new Error(domainResult.reason || 'Government domain hydration failed.');
            }
        } catch (domainError) {
            if (typeof console !== 'undefined' && console.error) {
                console.error('government-manager-bootstrap: domain hydration failed', domainError);
            }
            var domainPanel = document.getElementById('panelContent');
            if (domainPanel) {
                domainPanel.innerHTML =
                    '<div class="empty-state gov-startup-error">' +
                    'Government Manager could not initialise government data: ' +
                    _esc(domainError.message || 'domain initialisation error') +
                    '</div>';
            }
            return;
        }

        // --- Static shell: strip + panes + text ---
        _setupUIText();
        _buildTabStrip();
        _buildPanes();

        // --- TabManager config ---
        uiState.setKnownTabIds(KNOWN_TAB_IDS);

        TabManager.configure(SCOPE, {
            containerRoot: _resolveContainerRoot,
            resolveContainer: function (tabId) {
                return document.getElementById('government-pane-' + tabId);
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

        // --- Wire tab navigation ---
        TabManager.init();
        _wireTabStrip();

        // Catch load-order failures at startup instead of leaving a row of
        // tabs that all look clickable but silently have no renderer.
        var missingRenderers = KNOWN_TAB_IDS.filter(function (tabId) {
            return !TabManager.has(SCOPE, tabId);
        });
        if (missingRenderers.length) {
            var rendererError = 'Government tab renderers failed to register: ' + missingRenderers.join(', ');
            if (typeof console !== 'undefined' && console.error) {
                console.error('government-manager-bootstrap:', rendererError, {
                    registeredTabs: TabManager.listTabs(SCOPE),
                    expectedTabs: KNOWN_TAB_IDS.slice()
                });
            }
            var rendererPanel = document.getElementById('panelContent');
            var scriptErrors = Array.isArray(window.__governmentTabScriptErrors)
                ? window.__governmentTabScriptErrors
                : [];
            var errorDetails = scriptErrors.map(function (entry) {
                return '<li><strong>' + _esc(entry.file || 'Government tab script') +
                    '</strong>: ' + _esc(entry.message || 'Unknown script error') + '</li>';
            }).join('');
            if (rendererPanel) {
                rendererPanel.innerHTML =
                    '<div class="empty-state gov-startup-error gov-renderer-error">' +
                    '<strong>Government tab renderers failed to register.</strong>' +
                    '<p class="gov-renderer-error__missing">Missing tabs: ' +
                    _esc(missingRenderers.join(', ')) + '</p>' +
                    (errorDetails
                        ? '<div class="gov-renderer-error__details"><strong>Captured script errors</strong><ul>' +
                            errorDetails + '</ul></div>'
                        : '<p class="gov-renderer-error__hint">No script exception was captured. Check the Network panel for failed JavaScript requests and the console for errors raised before this diagnostic listener was installed.</p>') +
                    '<p class="gov-renderer-error__registered">Registered tabs: ' +
                    _esc(TabManager.listTabs(SCOPE).join(', ') || 'none') + '</p>' +
                    '</div>';
            }
            return;
        }

        // --- Topbar + sidebar ---
        _setupTopBar();

        // --- Initial location / diagnostics deep link ---
        var requestedLocationId = null;
        var requestedTabId = null;
        try {
            var params = new URLSearchParams(window.location.search || '');
            requestedLocationId = params.get('locationId');
            requestedTabId = params.get('tab');
        } catch (deepLinkError) {
            if (typeof console !== 'undefined' && console.warn) console.warn('Government Manager ignored an invalid deep link:', deepLinkError);
        }
        var initialId = requestedLocationId || uiState.getSelectedLocationId() || _pickInitialLocation();
        if (initialId) uiState.setSelectedLocationId(initialId);
        if (requestedTabId && KNOWN_TAB_IDS.indexOf(requestedTabId) !== -1) uiState.setActiveTabId(requestedTabId);
        if (initialId) uiState.setSelectedLocationId(initialId);

        _setupSidebar();
        _bindLocationEvents();

        // --- Initial active tab + render ---
        // The active tab is set through the config hook (uiState) and
        // the DOM is synced with _syncTabStrip. TabManager.renderActive
        // reads the active id back through the config hook.
        //
        // Do NOT call TabManager.setActive(SCOPE, initialTab) — it is
        // not a method on TabManager and throwing here aborts init()
        // before the first render.
        var initialTab = uiState.getActiveTabId() || DEFAULT_ACTIVE_TAB_ID;
        uiState.setActiveTabId(initialTab);
        _syncTabStrip(initialTab);
        TabManager.renderActive(SCOPE);
        _initialized = true;
    }

    // =========================================================================
    // 11. EXPORTS
    // =========================================================================

    window.GovernmentManagerBootstrap = {
        init: init,
        SCOPE: SCOPE,
        KNOWN_TAB_IDS: KNOWN_TAB_IDS.slice(),
        DEFAULT_ACTIVE_TAB_ID: DEFAULT_ACTIVE_TAB_ID,
        // Exposed so a test page or a future deep-link can force a
        // re-render without reaching into TabManager directly.
        reinit: _reinitAll
    };

    if (document.readyState === 'loading') {
        document.addEventListener('DOMContentLoaded', init);
    } else {
        init();
    }
})();
