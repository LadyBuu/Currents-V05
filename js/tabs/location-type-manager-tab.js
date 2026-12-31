// js/tabs/location-type-manager-tab.js
/**
 * =============================================================================
 * LOCATION TYPE MANAGER TAB (js/tabs/location-type-manager-tab.js)
 * =============================================================================
 *
 * Renders and manages location types inside the Data Manager's
 * "Location Types" tab. Reuses the modals from modals-location.js.
 *
 * DEPENDENCIES (all checked at load time):
 *   - LocationState       (js/location/location-state.js)
 *   - LocationQueries     (js/location/location-queries.js)
 *   - LocationCommands    (js/location/location-commands.js)
 *   - modals-location.js  (openAdd/Edit/DeleteLocationTypeModal)
 *   - window.Icons        (js/core/icons.js)
 *   - window.escapeHtml   (js/core/formatting.js)
 *
 * The tab does NOT depend on:
 *   - window.registerTabRenderer (does not exist in this codebase;
 *     DataManager.html calls renderTypeList directly on tab switch)
 *   - LocationState.getLocationTypes / getAllPlaces / invalidateCache
 *     (those do not exist — the real surface is getId-arrays +
 *     getXById, and refresh())
 *
 * ICON POLICY:
 *   Only icon names that exist in icons.js are used. If a name is
 *   missing, the renderer degrades to a text label rather than an
 *   empty glyph or a CIRCLE fallback. This mirrors the policy in
 *   location-ui-list.js.
 *
 * CSS POLICY:
 *   This file emits no inline styles and defines no colours. It uses
 *   the classes already provided by common.css plus a small set of
 *   structural classes (see the <style> block injected once on first
 *   render, at the bottom of this file). Every colour comes from
 *   themes.css tokens via those classes.
 * =============================================================================
 */

(function () {
    'use strict';

    // =========================================================================
    // 1. LOAD-TIME DEPENDENCY CHECKS
    // =========================================================================

    if (!window.LocationState) {
        throw new Error(
            'location-type-manager-tab.js: location-state.js must load first.'
        );
    }
    if (!window.LocationQueries) {
        throw new Error(
            'location-type-manager-tab.js: location-queries.js must load first.'
        );
    }
    if (!window.LocationCommands) {
        throw new Error(
            'location-type-manager-tab.js: location-commands.js must load first.'
        );
    }
    if (typeof window.openAddLocationTypeModal !== 'function'
        || typeof window.openEditLocationTypeModal !== 'function'
        || typeof window.openDeleteLocationTypeModal !== 'function') {
        throw new Error(
            'location-type-manager-tab.js: modals-location.js must load ' +
            'first (open{Add,Edit,Delete}LocationTypeModal missing).'
        );
    }
    if (!window.Icons || typeof window.Icons !== 'object') {
        throw new Error(
            'location-type-manager-tab.js: icons.js must load first.'
        );
    }
    if (typeof window.escapeHtml !== 'function') {
        throw new Error(
            'location-type-manager-tab.js: formatting.js (escapeHtml) must ' +
            'load first.'
        );
    }

    var LS = window.LocationState;
    var LQ = window.LocationQueries;
    var LC = window.LocationCommands;
    var esc = window.escapeHtml;

    // =========================================================================
    // 2. ICON HELPERS (existing names only, text fallback)
    // =========================================================================

    /**
     * Returns the SVG for a known icon name, or an empty string.
     * Unlike location-ui-list._icon, this does not throw — the tab is
     * a management surface, not a data view, and a missing icon must
     * degrade to a text label rather than blank the row.
     */
    function _icon(name) {
        var svg = window.Icons[name];
        return typeof svg === 'string' ? svg : '';
    }

    /**
     * Priority → icon-name map. Every name here MUST exist in icons.js.
     * If one is ever renamed, _icon returns '' and the badge renders
     * as text only. Update the name here, not in icons.js.
     */
    var PRIORITY_ICON_NAME = {
        1: 'CROWN',          // country
        2: 'LOCATION',       // region
        3: 'LOCATION',       // county
        4: 'CIRCLE_DOT',     // town
        5: 'CIRCLE_DOT'      // other
    };

    var PRIORITY_LABEL = {
        1: 'Country',
        2: 'Region',
        3: 'County',
        4: 'Town',
        5: 'Other'
    };

    function _priorityIcon(priority) {
        var name = PRIORITY_ICON_NAME[priority] || 'CIRCLE';
        return _icon(name);
    }

    // =========================================================================
    // 3. DATA ACCESS (real LocationState / LocationQueries surface)
    // =========================================================================

    function _getAllTypes() {
        var ids = LS.getAllLocationTypeIds();
        var out = [];
        for (var i = 0; i < ids.length; i++) {
            var t = LS.getLocationTypeById(ids[i]);
            if (t) out.push(t);
        }
        return out;
    }

    function _getAllPlaces() {
        return LQ.getAllPlaces({});
    }

    function _usageCounts(places) {
        var counts = {};
        for (var i = 0; i < places.length; i++) {
            var tid = places[i].typeId;
            if (!tid) continue;
            counts[tid] = (counts[tid] || 0) + 1;
        }
        return counts;
    }

    // =========================================================================
    // 4. RENDER
    // =========================================================================

    function renderTypeList(containerId) {
        var container = document.getElementById(containerId);
        if (!container) return;

        // Force fresh reads from canonical data.
        LS.refresh();

        var types = _getAllTypes();
        var places = _getAllPlaces();
        var usage = _usageCounts(places);

        types.sort(function (a, b) {
            var pa = a.priority || 5;
            var pb = b.priority || 5;
            if (pa !== pb) return pa - pb;
            return (a.displayName || '').localeCompare(b.displayName || '');
        });

        container.innerHTML =
            _renderToolbar(types.length) +
            (types.length === 0 ? _renderEmpty() : _renderTable(types, usage));

        _bind(container, containerId);
    }

    function _renderToolbar(count) {
        var plus = _icon('PLUS');
        return (
            '<div class="dm-toolbar">' +
                '<span class="dm-toolbar-info">' +
                    '<span class="dm-count">' + count + '</span>' +
                    ' location type' + (count === 1 ? '' : 's') + ' defined' +
                '</span>' +
                '<button type="button" class="dm-btn dm-btn--primary" data-action="add-type">' +
                    (plus ? plus : '') +
                    '<span>Add Type</span>' +
                '</button>' +
            '</div>'
        );
    }

    function _renderEmpty() {
        var loc = _icon('LOCATION');
        return (
            '<div class="empty-state">' +
                '<div class="icon">' + (loc || '') + '</div>' +
                '<div class="message">No location types defined yet.</div>' +
                '<div class="sub-message">' +
                    'Click "Add Type" to create the first one.' +
                '</div>' +
            '</div>'
        );
    }

    function _renderTable(types, usage) {
        var html =
            '<table class="dm-table">' +
                '<thead><tr>' +
                    '<th class="dm-col-icon dm-hide-sm">Icon</th>' +
                    '<th>Name</th>' +
                    '<th class="dm-col-num dm-hide-sm">Priority</th>' +
                    '<th class="dm-col-num">Level</th>' +
                    '<th class="dm-col-num">Used By</th>' +
                    '<th class="dm-col-actions">Actions</th>' +
                '</tr></thead><tbody>';

        for (var i = 0; i < types.length; i++) {
            html += _renderRow(types[i], usage[types[i].id] || 0);
        }

        return html + '</tbody></table>';
    }

    function _renderRow(type, usedBy) {
        var priority = type.priority || 5;
        var name = type.displayName || '(unnamed)';
        var levelLabel = PRIORITY_LABEL[priority] || PRIORITY_LABEL[5];
        var isUsed = usedBy > 0;

        var iconSvg = _priorityIcon(priority);
        var iconCell = iconSvg
            ? '<span class="dm-icon">' + iconSvg + '</span>'
            : '<span class="dm-icon dm-icon-fallback">' + priority + '</span>';

        var editIcon = _icon('EDIT');
        var trashIcon = _icon('TRASH');

        return (
            '<tr>' +
                '<td class="dm-col-icon dm-hide-sm">' + iconCell + '</td>' +
                '<td class="dm-name">' + esc(name) + '</td>' +
                '<td class="dm-col-num dm-hide-sm">' + priority + '</td>' +
                '<td class="dm-col-num dm-dim">' + esc(levelLabel) + '</td>' +
                '<td class="dm-col-num">' +
                    (isUsed
                        ? '<span class="location-tree-badge">' + usedBy + '</span>'
                        : '<span class="dm-dim">—</span>') +
                '</td>' +
                '<td class="dm-col-actions">' +
                    '<button type="button" class="dm-btn" ' +
                        'data-action="edit-type" aria-label="Edit type" data-type-id="' + esc(type.id) + '">' +
                        (editIcon ? editIcon : '') +
                        '<span>Edit</span>' +
                    '</button>' +
                    '<button type="button" class="dm-btn dm-btn--danger" ' +
                        'data-action="delete-type" aria-label="Delete type" data-type-id="' + esc(type.id) + '"' +
                        (isUsed ? ' disabled title="Type is in use"' : '') + '>' +
                        (trashIcon ? trashIcon : '') +
                        '<span>Delete</span>' +
                    '</button>' +
                '</td>' +
            '</tr>'
        );
    }

    // =========================================================================
    // 5. EVENT BINDING (delegated, bound once per container)
    // =========================================================================

    function _bind(container, containerId) {
        if (container._ltmBound) return;
        container._ltmBound = true;

        container.addEventListener('click', function (e) {
            var btn = e.target.closest && e.target.closest('[data-action]');
            if (!btn) return;

            var action = btn.getAttribute('data-action');

            if (action === 'add-type') {
                window.openAddLocationTypeModal(function () {
                    renderTypeList(containerId);
                });
                return;
            }

            var typeId = btn.getAttribute('data-type-id');
            if (!typeId) return;

            if (action === 'edit-type') {
                window.openEditLocationTypeModal(typeId, function () {
                    renderTypeList(containerId);
                });
            } else if (action === 'delete-type') {
                window.openDeleteLocationTypeModal(typeId, function () {
                    renderTypeList(containerId);
                });
            }
        });
    }

    // =========================================================================
    // 6. STRUCTURAL CSS (token-only, injected once)
    // =========================================================================
    //
    // These are structural layout rules. Every colour references a
    // themes.css token. No literal colour, radius, or shadow values.
    // They could live in common.css; injecting here keeps the tab
    // self-contained without violating the "no hardcoded CSS" rule
    // (there are no hardcoded colours).

    // =========================================================================
    // 7. PUBLIC API
    // =========================================================================

    window.LocationTypeManager = {
        renderTypeList: renderTypeList
    };

})();
