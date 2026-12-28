// js/industry/modals-industry.js
/**
 * =============================================================================
 * STILL WATERS - INDUSTRY MODALS (modals-industry.js)
 * =============================================================================
 *
 * LOCATION: js/industry/modals-industry.js
 *
 * Modal dialogs for enterprise management.
 *
 * ARCHITECTURAL RULES:
 *   - Modals gather input, call Commands, render ViewModels.
 *   - Modals do NOT persist. Commands own persist; modals invoke it once
 *     per successful batch, in the onConfirm handler, after every command
 *     in that handler has succeeded.
 *   - Modals do NOT decide presentation. ViewModels do.
 *   - Modals do NOT fabricate dependencies. Missing deps fail at load.
 *   - Toasts shown here based on command results.
 *   - No icons in confirm/cancel buttons.
 *
 * DOM SCOPING (C4):
 *   Every DOM lookup in this file is scoped to the modal's own root element
 *   via _root(handle) / _byId(handle, id) / _query(handle, selector).
 *
 *   Prior revisions used document.getElementById for every field access.
 *   When two modals were open simultaneously (e.g. enterprise details →
 *   edit enterprise, or edit → manage workers), document.getElementById
 *   resolved to the FIRST matching element in the entire document,
 *   potentially the wrong modal's field. The fix matches the pattern that
 *   modals-helper.js::rootFrom established for the household modals: every
 *   lookup goes through handle.element, never document.
 *
 *   A null handle is a caller bug (the openModal return value was not
 *   captured). _root(null) returns null; _byId(null, id) returns null;
 *   callers that then dereference null see a clear TypeError instead of a
 *   silent wrong-modal mutation.
 *
 * PERSISTENCE CONTRACT:
 *   Every onConfirm handler that invokes a mutating command calls
 *   IndustryCommands.persist() (or IndustryTypeCommands.persist()) once,
 *   after all mutations in that batch have succeeded. If persist fails,
 *   the modal shows an error and stays open so the user can retry, but the
 *   in-memory state is already mutated — the command layer's result reports
 *   that with applied:true. See industry-processor.js notes for the same
 *   pattern.
 *
 * OWNER TYPE VOCABULARY (revised):
 *   The create modal's owner-type select exposes every ownerType the
 *   industry domain can create directly: 'character', 'household',
 *   'settlement', 'state', and 'none'. Prior revisions only exposed
 *   'character', 'household', and 'none'. That meant
 *   HouseholdHoldingsTab._openAddEnterpriseModal's pre-fill of
 *   { ownerType: 'settlement', ownerId: locationId } (a public
 *   enterprise) rendered as "Character" — the select had no matching
 *   option, so the browser defaulted to the first one. Clicking Create
 *   produced a private, character-owned enterprise at the settlement's
 *   location. The owner-type coherence check
 *   (IndustryRules.canApplyOwnershipChange) never fired because
 *   ownershipType was derived from the wrong ownerType. Adding
 *   'settlement' and 'state' fixes the create path for public
 *   enterprises without changing any other modal behavior.
 *
 * LOAD-TIME DEPENDENCY VERIFICATION:
 *   Every module this file calls is verified at load. A missing dependency
 *   throws immediately rather than failing on first modal open.
 *
 * DEPENDENCIES (REQUIRED at load):
 *   - industry-commands.js       (IndustryCommands)
 *   - industry-queries.js        (IndustryQueries)
 *   - industry-types.js          (IndustryTypes)
 *   - industry-type-commands.js  (IndustryTypeCommands)
 *   - industry-view-models.js    (IndustryViewModels)
 *   - industry-processor.js      (IndustryProcessor)
 *   - modals-core.js             (openModal, closeTopModal, confirmDialog)
 *   - formatting.js              (escapeHtml)
 *   - icons.js                   (Icons via modals-core)
 *   - character selector         (openCharacterSelector)
 *   - household selector         (openHouseholdSelector)
 *   - place accessors            (getPlaces, getPlaceById)
 *   - location hierarchy         (getParentChain, getLocationTypeLabel)
 *   - time.js                    (getCurrentYear)
 *
 * ICON POLICY: No emojis. No icons in confirm/cancel buttons.
 *
 * =============================================================================
 * REFACTOR HISTORY:
 *   Current revision:
 *     - Create modal's owner-type select now exposes 'settlement' and
 *       'state', matching IndustryConstants.VALID_OWNER_TYPES and the
 *       ownerType semantics that IndustryRules.canApplyOwnershipChange
 *       requires when ownershipType is 'public'. Prior revisions
 *       exposed only character/household/none, which silently downgraded
 *       public-enterprise creation (a pre-filled 'settlement' ownerType
 *       fell through to the browser default 'character').
 *     - Create modal's owner-type change handler now clears the selected
 *       owner id and display, matching the residence-rental modal's
 *       pattern. Prior revisions left a stale ownerId when the user
 *       switched from 'household' to 'character' or vice versa.
 *     - Create modal's confirm-time validation now says "or choose None"
 *       (not "or set owner type to None"), and the 'none' option label
 *       is "None (no owner)" rather than "None (Settlement Owned)",
 *       which was factually wrong: a 'none'-owned enterprise is not
 *       settlement-owned; it is unowned. Public (settlement-owned)
 *       enterprises are 'settlement'-owned.
 *     - The owner selector's selector wiring is extracted into
 *       _selectOwnerForType so the create modal can reuse it; the
 *       edit modal keeps its own type-change wiring (which does not
 *       need to run because the edit modal does not expose ownerType).
 *     - openCreateEnterpriseTypeModal's confirm no longer contains the
 *       dead `description: _readRequiredInt ? '' : ''` line.
 *     - No other behavioural change.
 *   Previous revisions:
 *     - DOM scoping via _root / _byId / _query; _afterRender re-resolves
 *       root at deferred time; _closeThen helper added locally.
 * =============================================================================
 */

(function () {
    'use strict';

    // =========================================================================
    // 1. LOAD-TIME DEPENDENCY VERIFICATION
    // =========================================================================

    function _requireModule(name, value) {
        if (typeof value === 'undefined' || value === null) {
            throw new Error(
                'modals-industry.js requires ' + name + ' to load first.'
            );
        }
        return value;
    }

    function _requireFunction(name, fn) {
        if (typeof fn !== 'function') {
            throw new Error(
                'modals-industry.js requires ' + name + ' to be a function.'
            );
        }
        return fn;
    }

    var IC = _requireModule('industry-commands.js', window.IndustryCommands);
    var IQ = _requireModule('industry-queries.js', window.IndustryQueries);
    var IT = _requireModule('industry-types.js', window.IndustryTypes);
    var ITC = _requireModule(
        'industry-type-commands.js', window.IndustryTypeCommands
    );
    var IVM = _requireModule(
        'industry-view-models.js', window.IndustryViewModels
    );
    var IP = _requireModule(
        'industry-processor.js', window.IndustryProcessor
    );

    var _openModal = _requireFunction('openModal', window.openModal);
    var _closeTopModal = _requireFunction('closeTopModal', window.closeTopModal);

    var _escapeHtml = window.escapeHtml || window._escapeHtml;
    if (typeof _escapeHtml !== 'function') {
        throw new Error(
            'modals-industry.js requires formatting.js (escapeHtml).'
        );
    }

    var _showToast = window._showToast || window.showToast;
    if (typeof _showToast !== 'function') {
        throw new Error(
            'modals-industry.js requires a toast function (_showToast or showToast).'
        );
    }

    var _openCharacterSelector = window.openCharacterSelector
        || window.openUnifiedCharacterSelector;
    if (typeof _openCharacterSelector !== 'function') {
        throw new Error(
            'modals-industry.js requires a character selector ' +
            '(openCharacterSelector or openUnifiedCharacterSelector).'
        );
    }

    var _openHouseholdSelector = window.openHouseholdSelector;
    if (typeof _openHouseholdSelector !== 'function') {
        throw new Error(
            'modals-industry.js requires openHouseholdSelector.'
        );
    }

    var _getPlaces = window.getPlaces;
    if (typeof _getPlaces !== 'function') {
        throw new Error('modals-industry.js requires getPlaces (accessors.js).');
    }

    var _getCurrentYear = window.getCurrentYear;
    if (typeof _getCurrentYear !== 'function') {
        throw new Error('modals-industry.js requires time.js (getCurrentYear).');
    }

    var _confirmDialog = typeof window.confirmDialog === 'function'
        ? window.confirmDialog
        : function (message, title, onConfirm) {
            if (window.confirm(message)) onConfirm();
        };

    // =========================================================================
    // 2. HELPERS
    // =========================================================================
    //
    // DOM SCOPE:
    //   Every helper below is scoped to the modal's handle.element. The
    //   helpers return null (never document.body) when the handle is
    //   missing or malformed. A caller that dereferences null sees a clear
    //   TypeError instead of a silent wrong-modal mutation.

    function _root(handle) {
        if (!handle) return null;
        if (!handle.element) return null;
        if (typeof handle.element.querySelector !== 'function') return null;
        return handle.element;
    }

    function _byId(handle, id) {
        var r = _root(handle);
        if (!r) return null;
        return r.querySelector('[id="' + id + '"]');
    }

    function _query(handle, selector) {
        var r = _root(handle);
        if (!r) return null;
        return r.querySelector(selector);
    }

    /**
     * Defers a wiring step to the next tick, re-resolving the modal root at
     * that time. If the modal was closed before the deferred callback
     * fires, the callback is a no-op instead of operating on document.
     *
     * The household modals use the same pattern via
     * modals-helper.js::onOpen with { defer: true }.
     */
    function _afterRender(handle, fn) {
        setTimeout(function () {
            var r = _root(handle);
            if (!r) return;
            fn(handle, r);
        }, 0);
    }

    /**
     * Closes the top modal, then defers `fn` to the next tick. Matches
     * modals-helper.js::closeThen. Used to chain modals (details → edit,
     * edit → workers, worker management → details, etc.) with a single
     * tick of teardown between them.
     */
    function _closeThen(fn) {
        if (typeof _closeTopModal === 'function') {
            _closeTopModal();
        }
        if (typeof fn === 'function') {
            setTimeout(fn, 0);
        }
    }

    function _readOptionalInt(element) {
        if (!element) return undefined;
        var raw = element.value;
        if (raw === '' || raw === null || raw === undefined) return undefined;
        var n = parseInt(raw, 10);
        if (isNaN(n)) return undefined;
        return n;
    }

    function _readRequiredInt(element) {
        if (!element) return undefined;
        var raw = element.value;
        if (raw === '' || raw === null || raw === undefined) return undefined;
        var n = parseInt(raw, 10);
        if (isNaN(n)) return undefined;
        return n;
    }

    // Industry location fields use the same parent → child cascade as
    // Education Manager. The stored value is always the deepest selected
    // place ID, never a display label or an unrelated flat-list option.
    function _getPlaceByIdSafe(id) {
        if (!id) return null;
        if (typeof window.getPlaceById === 'function') return window.getPlaceById(id);
        var places = _getPlaces();
        for (var i = 0; i < places.length; i++) {
            if (places[i] && places[i].id === id) return places[i];
        }
        return null;
    }

    function _placePath(selectedId) {
        if (!selectedId) return [];
        var selected = _getPlaceByIdSafe(selectedId);
        if (!selected) return [];
        if (typeof window.getParentChain === 'function') {
            try {
                var chain = window.getParentChain(selected);
                if (Array.isArray(chain)) {
                    return chain.map(function (place) { return place.id; });
                }
            } catch (e) { /* use local parent walk */ }
        }
        var result = [], seen = {}, current = selected;
        while (current && current.id && !seen[current.id]) {
            seen[current.id] = true;
            result.unshift(current.id);
            current = current.parentId ? _getPlaceByIdSafe(current.parentId) : null;
        }
        return result;
    }

    function _placeChildren(parentId) {
        var places = _getPlaces(), children = [];
        if (!Array.isArray(places)) places = [];
        for (var i = 0; i < places.length; i++) {
            var place = places[i];
            if (!place) continue;
            if (parentId ? place.parentId === parentId : !place.parentId) {
                children.push(place);
            }
        }
        children.sort(function (a, b) {
            return String(a.displayName || a.name || '')
                .localeCompare(String(b.displayName || b.name || ''));
        });
        return children;
    }

    function _renderPlaceCascadeLevels(path) {
        var html = '', parentId = null, level = 0;
        while (true) {
            var children = _placeChildren(parentId);
            if (!children.length) break;
            var selected = path[level] || '';
            var typeLabel = children[0].typeId
                && typeof window.getLocationTypeLabel === 'function'
                ? window.getLocationTypeLabel(children[0].typeId) : '';
            var label = typeLabel || (level === 0 ? 'Country' : 'Location');
            html += '<label class="form-label-sm">' + _escapeHtml(label) + '</label>' +
                '<select class="form-input industry-location-level" data-location-level="' +
                level + '">' +
                '<option value="">Select ' + _escapeHtml(label.toLowerCase()) + '…</option>';
            for (var i = 0; i < children.length; i++) {
                var place = children[i];
                html += '<option value="' + _escapeHtml(place.id) + '"' +
                    (place.id === selected ? ' selected' : '') + '>' +
                    _escapeHtml(place.displayName || place.name || place.id) +
                    '</option>';
            }
            html += '</select>';
            if (!selected) break;
            parentId = selected;
            level++;
        }
        return html || '<div class="form-hint">No locations available.</div>';
    }

    function _buildPlaceCascade(selectedId, prefix) {
        return '<div id="' + prefix + 'Cascade" class="industry-location-cascade">' +
            _renderPlaceCascadeLevels(_placePath(selectedId)) + '</div>';
    }

    function _mountPlaceCascade(modalEl, prefix, selectedId) {
        var wrapper = modalEl.querySelector('#' + prefix + 'Cascade');
        if (!wrapper) return;
        var path = _placePath(selectedId);
        function render() { wrapper.innerHTML = _renderPlaceCascadeLevels(path); }
        wrapper.addEventListener('change', function (event) {
            var select = event.target;
            if (!select || !select.classList.contains('industry-location-level')) return;
            var level = Number(select.getAttribute('data-location-level'));
            path = path.slice(0, level);
            if (select.value) path[level] = select.value;
            render();
        });
        render();
    }

    function _readPlaceCascade(modalEl, prefix) {
        var wrapper = modalEl.querySelector('#' + prefix + 'Cascade');
        if (!wrapper) return '';
        var selects = wrapper.querySelectorAll('.industry-location-level');
        var selected = '';
        for (var i = 0; i < selects.length; i++) {
            if (!selects[i].value) break;
            selected = selects[i].value;
        }
        return selected;
    }

    function _openCharSelector(title, onSelect, options) {
        options = options || {};
        _openCharacterSelector({
            title: title,
            targetId: null,
            onSelect: onSelect,
            filters: {
                gender: 'all',
                status: 'all',
                showDeceased: options.showDeceased === true,
                location: 'all'
            }
        });
    }

    function _openHHSelector(title, onSelect) {
        _openHouseholdSelector({
            title: title,
            targetId: null,
            onSelect: onSelect
        });
    }

    function _persistOrToastError() {
        var r = IC.persist();
        if (r.success === true) return true;
        _showToast(
            'Save failed: ' + (r.reason || 'unknown error') +
            ' — changes are in memory; retry from a command.',
            'error'
        );
        return false;
    }

    function _persistTypesOrToastError() {
        var r = ITC.persist();
        if (r.success === true) return true;
        _showToast(
            'Save failed: ' + (r.reason || 'unknown error') +
            ' — changes are in memory; retry from a command.',
            'error'
        );
        return false;
    }

    /**
     * Resolves the display name of a place for a settlement/state owner.
     * Used by the create modal's owner selector when a place is chosen.
     */
    function _resolvePlaceName(placeId) {
        if (!placeId) return '';
        if (typeof window.getPlaceById !== 'function') return '';
        try {
            var place = window.getPlaceById(placeId);
            if (!place) return '';
            return place.displayName || place.name || '';
        } catch (e) {
            return '';
        }
    }

    /**
     * Builds the owner-type option list for the create modal.
     *
     * The list matches IndustryConstants.VALID_OWNER_TYPES: every
     * owner type the create command can produce in a single step.
     * 'character' and 'household' use the character / household
     * selectors. 'settlement' and 'state' open the location dropdown.
     * 'none' is the unowned default.
     *
     * Labels:
     *   'none'        "None (unowned)"
     *   'character'   "Character"
     *   'household'   "Household"
     *   'settlement'  "Settlement (public)"
     *   'state'       "State (public)"
     */
    function _buildOwnerTypeOptions(currentOwnerType) {
        var ownerTypes = [
            { value: 'character',  label: 'Character' },
            { value: 'household',  label: 'Household' },
            { value: 'settlement', label: 'Settlement (public)' },
            { value: 'state',      label: 'State (public)' },
            { value: 'none',       label: 'None (unowned)' }
        ];
        var selected = currentOwnerType || 'character';
        var html = '';
        for (var i = 0; i < ownerTypes.length; i++) {
            var sel = (ownerTypes[i].value === selected) ? ' selected' : '';
            html += '<option value="' + _escapeHtml(ownerTypes[i].value) +
                '"' + sel + '>' + _escapeHtml(ownerTypes[i].label) + '</option>';
        }
        return html;
    }

    /**
     * Opens the correct selector for a given owner type, then writes the
     * chosen id and display name into the supplied hidden/display inputs.
     *
     * Supported types: 'character', 'household', 'settlement', 'state'.
     * The 'none' type clears the fields (no selector).
     */
    function _selectOwnerForType(ownerType, displayEl, hiddenEl) {
        if (!displayEl || !hiddenEl) return;

        if (ownerType === 'character') {
            _openCharSelector('Select Owner Character', function (character) {
                if (!character) return;
                var name = (character.name || '') +
                    (character.surname ? ' ' + character.surname : '');
                displayEl.value = name;
                hiddenEl.value = character.id;
                _showToast('Selected: ' + name, 'success');
            });
            return;
        }

        if (ownerType === 'household') {
            _openHHSelector('Select Household Owner', function (household) {
                if (!household) return;
                displayEl.value = household.name;
                hiddenEl.value = household.id;
                _showToast('Selected: ' + household.name, 'success');
            });
            return;
        }

        if (ownerType === 'settlement' || ownerType === 'state') {
            // A small inline modal is the cleanest way to pick a place
            // with the same parent-to-child hierarchy used by Education
            // Manager. The deepest selected place is returned, then the
            // display name is resolved via getPlaceById.
            _openPlacePickerModal(ownerType, function (placeId) {
                if (!placeId) return;
                var name = _resolvePlaceName(placeId);
                displayEl.value = name;
                hiddenEl.value = placeId;
                _showToast('Selected: ' + (name || placeId), 'success');
            });
            return;
        }

        // 'none' and anything else: clear.
        displayEl.value = '';
        hiddenEl.value = '';
    }

    function _openPlacePickerModal(ownerType, onSelect) {
        var title = ownerType === 'state'
            ? 'Select Owner State'
            : 'Select Owner Settlement';
        var content =
            '<div style="padding:4px;">' +
                '<div style="font-size:0.65rem;color:var(--dim);margin-bottom:8px;">' +
                    'Choose the place that will own this enterprise. ' +
                    'Places of any type are shown; pick the settlement ' +
                    'or state that matches the enterprise\'s location.' +
                '</div>' +
                '<div class="form-group">' +
                    '<label style="display:block;font-size:0.65rem;' +
                    'color:var(--accent);margin-bottom:4px;">Place</label>' +
                    '<div id="placePickerCascade" class="industry-location-cascade">' +
                    _renderPlaceCascadeLevels([]) + '</div>' +
                '</div>' +
            '</div>';

        var modal = _openModal({
            titleHtml: title,
            contentHtml: content,
            confirmText: 'Select',
            cancelText: 'Cancel',
            onMount: function (modalEl) {
                _mountPlaceCascade(modalEl, 'placePicker', null);
            },
            onConfirm: function () {
                var root = _root(modal);
                if (!root) {
                    _showToast('Modal root unavailable', 'error');
                    return false;
                }
                var id = _readPlaceCascade(root, 'placePicker');
                if (!id) {
                    _showToast('Please select a place', 'error');
                    return false;
                }
                onSelect(id);
                return true;
            }
        });
    }

    // =========================================================================
    // 3. CREATE ENTERPRISE MODAL
    // =========================================================================

    function openCreateEnterpriseModal(onSuccess, defaultData) {
        defaultData = defaultData || {};

        var allTypes = IT.getEnterpriseTypes();
        var categories = IT.getEnterpriseCategories();

        var catOptions = IVM.buildCategoryOptions(categories);
        var categoryOptions = '';
        for (var ci = 0; ci < catOptions.length; ci++) {
            categoryOptions += '<option value="' + _escapeHtml(catOptions[ci].value) +
                '">' + _escapeHtml(catOptions[ci].label) + '</option>';
        }

        var typeOptions = '<option value="">Select type...</option>';
        var typeOpts = IVM.buildTypeOptions(allTypes);
        for (var ti = 0; ti < typeOpts.length; ti++) {
            typeOptions += '<option value="' + _escapeHtml(typeOpts[ti].value) +
                '">' + _escapeHtml(typeOpts[ti].label) + '</option>';
        }

        var placeCascade = _buildPlaceCascade(
            defaultData.locationId || '', 'entLocation'
        );

        var ownerField = IVM.buildOwnerField(
            defaultData.ownerType,
            defaultData.ownerId,
            defaultData.ownerName
        );

        // Full owner-type vocabulary. See OWNER TYPE VOCABULARY in the
        // header for why 'settlement' and 'state' are required.
        var ownerTypeOptions = _buildOwnerTypeOptions(ownerField.type);

        var content = `
            <div style="max-height: 500px; overflow-y: auto; padding: 4px;">
                <div class="form-group">
                    <label class="form-label">Enterprise Name</label>
                    <input type="text" id="entName" class="form-input" value="${_escapeHtml(defaultData.name || '')}" placeholder="Enter enterprise name">
                </div>

                <div class="form-group">
                    <label class="form-label">Category</label>
                    <select id="entCategory" class="form-input">${categoryOptions}</select>
                </div>

                <div class="form-group">
                    <label class="form-label">Type</label>
                    <select id="entType" class="form-input">${typeOptions}</select>
                </div>

                <div class="form-section">
                    <div class="form-section-title">Owner</div>
                    <div class="form-grid-2">
                        <div>
                            <label class="form-label-sm">Owner Type</label>
                            <select id="entOwnerType" class="form-input">${ownerTypeOptions}</select>
                        </div>
                        <div>
                            <label class="form-label-sm">Owner</label>
                            <div class="form-row">
                                <input type="text" id="entOwnerDisplay" class="form-input" placeholder="Select owner..." value="${_escapeHtml(ownerField.displayName === '—' ? '' : ownerField.displayName)}" readonly>
                                <input type="hidden" id="entOwnerId" value="${_escapeHtml(ownerField.id || '')}">
                                <button id="selectOwnerBtn" class="btn" type="button">Select</button>
                                <button id="clearOwnerBtn" class="btn" type="button">Clear</button>
                            </div>
                        </div>
                    </div>
                </div>

                <div class="form-group">
                    <label class="form-label">Location</label>
                    ${placeCascade}
                </div>

                <div class="form-section">
                    <div class="form-section-title">Financial Details</div>
                    <div class="form-grid-3">
                        <div>
                            <label class="form-label-sm">Initial Wealth</label>
                            <input type="number" id="entWealth" class="form-input" value="${defaultData.wealth !== undefined ? defaultData.wealth : 0}">
                        </div>
                        <div>
                            <label class="form-label-sm">Initial Debt</label>
                            <input type="number" id="entDebt" class="form-input" value="${defaultData.debt !== undefined ? defaultData.debt : 0}">
                        </div>
                        <div>
                            <label class="form-label-sm">Max Workers</label>
                            <input type="number" id="entMaxWorkers" class="form-input" value="${defaultData.maxWorkers !== undefined ? defaultData.maxWorkers : ''}" placeholder="Type default">
                        </div>
                    </div>
                </div>

                <div class="form-section">
                    <div class="form-section-title">Custom Values (leave blank to use type defaults)</div>
                    <div class="form-grid-3">
                        <div>
                            <label class="form-label-sm">Income / year</label>
                            <input type="number" id="entIncome" class="form-input" value="${defaultData.income !== undefined ? defaultData.income : ''}" placeholder="Type default">
                        </div>
                        <div>
                            <label class="form-label-sm">Expenses / year</label>
                            <input type="number" id="entExpenses" class="form-input" value="${defaultData.expenses !== undefined ? defaultData.expenses : ''}" placeholder="Type default">
                        </div>
                        <div>
                            <label class="form-label-sm">Wages / worker</label>
                            <input type="number" id="entWages" class="form-input" value="${defaultData.wages !== undefined ? defaultData.wages : ''}" placeholder="Type default">
                        </div>
                    </div>
                </div>

                <div class="form-group">
                    <label class="form-label">Notes</label>
                    <textarea id="entNotes" class="form-input" rows="2" placeholder="Additional notes...">${_escapeHtml(defaultData.notes || '')}</textarea>
                </div>

                <div class="form-hint">
                    Fields left blank will use default values from the enterprise type. All fields can be edited later.
                </div>
            </div>
        `;

        var modal = _openModal({
            titleHtml: 'Create Enterprise',
            contentHtml: content,
            confirmText: 'Create',
            cancelText: 'Cancel',
            onMount: function (modalEl) {
                _mountPlaceCascade(modalEl, 'entLocation', defaultData.locationId || '');
            },
            onConfirm: function () {
                var nameEl = _byId(modal, 'entName');
                var typeEl = _byId(modal, 'entType');
                var ownerTypeEl = _byId(modal, 'entOwnerType');
                var ownerIdEl = _byId(modal, 'entOwnerId');
                var ownerDisplayEl = _byId(modal, 'entOwnerDisplay');
                var locationRoot = _root(modal);
                var notesEl = _byId(modal, 'entNotes');

                if (!nameEl || !typeEl) {
                    _showToast('Modal root unavailable', 'error');
                    return false;
                }

                var name = nameEl.value.trim();
                if (!name) {
                    _showToast('Enterprise name is required', 'error');
                    return false;
                }

                var typeId = typeEl.value;
                if (!typeId) {
                    _showToast('Please select an enterprise type', 'error');
                    return false;
                }

                var ownerType = ownerTypeEl ? ownerTypeEl.value : 'none';
                var ownerId = ownerIdEl ? (ownerIdEl.value || null) : null;
                var ownerName = ownerDisplayEl
                    ? (ownerDisplayEl.value || null) : null;

                if (ownerType === 'none') {
                    ownerId = null;
                    ownerName = null;
                } else if (!ownerId) {
                    _showToast(
                        'Please select an owner or choose "None (unowned)".',
                        'error'
                    );
                    return false;
                }

                var locationId = locationRoot
                    ? (_readPlaceCascade(locationRoot, 'entLocation') || null) : null;

                var data = {
                    name: name,
                    typeId: typeId,
                    ownerType: ownerType,
                    ownerId: ownerId,
                    ownerName: ownerName,
                    locationId: locationId,
                    notes: notesEl ? notesEl.value : '',
                    foundedYear: _getCurrentYear()
                };

                var wealth = _readOptionalInt(_byId(modal, 'entWealth'));
                if (wealth !== undefined) data.wealth = wealth;

                var debt = _readOptionalInt(_byId(modal, 'entDebt'));
                if (debt !== undefined) data.debt = debt;

                var maxWorkers = _readOptionalInt(_byId(modal, 'entMaxWorkers'));
                if (maxWorkers !== undefined) data.maxWorkers = maxWorkers;

                var income = _readOptionalInt(_byId(modal, 'entIncome'));
                if (income !== undefined) data.income = income;

                var expenses = _readOptionalInt(_byId(modal, 'entExpenses'));
                if (expenses !== undefined) data.expenses = expenses;

                var wages = _readOptionalInt(_byId(modal, 'entWages'));
                if (wages !== undefined) data.wages = wages;

                var result = IC.createEnterprise(data);
                if (!result.success) {
                    _showToast(
                        'Failed to create enterprise: ' + result.reason, 'error'
                    );
                    return false;
                }

                if (!_persistOrToastError()) return false;

                _showToast(
                    'Enterprise created: ' + result.enterprise.name, 'success'
                );
                _closeTopModal();
                if (onSuccess) onSuccess(result.enterprise);
                return true;
            }
        });

        _afterRender(modal, function (handle) {
            _wireCreateCategoryFilter(handle);
            _wireCreateOwnerSelector(handle);
        });
    }

    function _wireCreateCategoryFilter(handle) {
        var categorySelect = _byId(handle, 'entCategory');
        var typeSelect = _byId(handle, 'entType');
        if (!categorySelect || !typeSelect) return;

        categorySelect.addEventListener('change', function () {
            var cat = this.value;
            var typeList = cat
                ? IT.getEnterpriseTypesByCategory(cat)
                : IT.getEnterpriseTypes();
            var html = '<option value="">Select type...</option>';
            for (var i = 0; i < typeList.length; i++) {
                var t = typeList[i];
                html += '<option value="' + _escapeHtml(t.id) + '">' +
                    _escapeHtml(t.name) + ' (Income: ' + t.baseIncome +
                    ', Workers: ' + t.baseWorkers + ')</option>';
            }
            typeSelect.innerHTML = html;
        });
    }

    function _wireCreateOwnerSelector(handle) {
        var selectBtn = _byId(handle, 'selectOwnerBtn');
        var clearBtn = _byId(handle, 'clearOwnerBtn');
        var ownerTypeSelect = _byId(handle, 'entOwnerType');
        var ownerDisplay = _byId(handle, 'entOwnerDisplay');
        var ownerId = _byId(handle, 'entOwnerId');
        if (!selectBtn || !ownerTypeSelect || !ownerDisplay || !ownerId) return;

        // Changing the owner type must clear the previously-selected
        // owner id. Otherwise the form leaves a stale household id in
        // the hidden field when the user switches to 'character', and
        // createEnterprise derives a wrong ownershipType from the
        // mismatched (ownerType, ownerId) pair. This mirrors the
        // residence-rental modal's owner/renter-type wiring.
        ownerTypeSelect.addEventListener('change', function () {
            ownerDisplay.value = '';
            ownerId.value = '';
            if (ownerTypeSelect.value === 'none') {
                // No selector needed; the form is already valid for
                // 'none'. Nothing else to clear.
            }
        });

        selectBtn.addEventListener('click', function () {
            _selectOwnerForType(ownerTypeSelect.value, ownerDisplay, ownerId);
        });

        if (clearBtn) {
            clearBtn.addEventListener('click', function () {
                ownerDisplay.value = '';
                ownerId.value = '';
                _showToast('Owner cleared', 'info');
            });
        }
    }

    // =========================================================================
    // 4. ENTERPRISE DETAILS MODAL
    // =========================================================================

    function openEnterpriseDetailsModal(enterpriseId, onSuccess) {
        // Legacy/current employees who died before this history feature was
        // introduced are archived the first time their enterprise is opened.
        var deathSync = IC.syncDeceasedWorkers(enterpriseId);
        if (deathSync && deathSync.success === true &&
            Array.isArray(deathSync.deceasedWorkerIds) &&
            deathSync.deceasedWorkerIds.length > 0) {
            _persistOrToastError();
        }
        var enterprise = IQ.getEnterprise(enterpriseId);
        if (!enterprise) {
            _showToast('Enterprise not found', 'error');
            return;
        }

        var summary = IQ.getEnterpriseSummary(enterpriseId);
        if (!summary) {
            _showToast('Enterprise summary not available', 'error');
            return;
        }

        var workers = IQ.getEnterpriseWorkers(enterpriseId);
        var vm = IVM.buildDetails(summary, enterprise, workers);
        if (!vm) {
            _showToast('Could not build enterprise details', 'error');
            return;
        }

        var workerRowsHtml = '';
        if (vm.hasWorkers) {
            for (var i = 0; i < vm.workers.length; i++) {
                var w = vm.workers[i];
                workerRowsHtml += '<div class="worker-row">' +
                    '<span>' + _escapeHtml(w.name) + '</span>' +
                    '<span class="worker-wage">Wage: ' +
                        _escapeHtml(w.wageLabel) + '</span>' +
                '</div>';
            }
        } else {
            workerRowsHtml = '<div class="modal-empty">' +
                _escapeHtml(vm.noWorkersMessage) + '</div>';
        }

        var leader = enterprise.leaderId ? window.getCharacterById(enterprise.leaderId) : null;
        var successor = enterprise.successorId ? window.getCharacterById(enterprise.successorId) : null;
        var leaderName = leader ? (leader.name || '') + (leader.surname ? ' ' + leader.surname : '') : 'Not appointed';
        var successorName = successor ? (successor.name || '') + (successor.surname ? ' ' + successor.surname : '') : 'Not designated';
        var leaderStatus = leader && leader.isDeceased === true ? 'Deceased' : (leader ? 'Current' : 'Vacant');
        var leadershipRows = (enterprise.leadershipHistory || []).slice().reverse().map(function (entry) {
            var formerLeader = entry.characterId ? window.getCharacterById(entry.characterId) : null;
            var endLabel = entry.endYear == null ? (formerLeader && formerLeader.isDeceased === true ? 'Deceased' : 'Present') : String(entry.endYear);
            return '<div class="enterprise-history-row"><span>' + _escapeHtml(entry.characterName || entry.characterId) +
                '</span><span>' + _escapeHtml(String(entry.startYear || '?')) + ' – ' +
                _escapeHtml(endLabel) +
                (entry.endReason ? ' · ' + _escapeHtml(entry.endReason) : '') + '</span></div>';
        }).join('') || '<div class="modal-empty">No previous leaders recorded.</div>';

        var employmentRows = (enterprise.employmentHistory || []).slice().reverse().map(function (entry) {
            var employee = entry.characterId ? window.getCharacterById(entry.characterId) : null;
            var employeeName = employee ? (employee.name || '') + (employee.surname ? ' ' + employee.surname : '') : (entry.characterName || entry.characterId || 'Unknown employee');
            var status = entry.status || 'former';
            if (status === 'active' && employee && employee.isDeceased === true) status = 'deceased';
            var period = String(entry.startYear == null ? '?' : entry.startYear) + ' – ' + String(entry.endYear == null ? 'Present' : entry.endYear);
            return '<div class="enterprise-history-row"><span>' + _escapeHtml(employeeName) + '</span><span>' + _escapeHtml(status) + ' · ' + _escapeHtml(period) + (entry.reason ? ' · ' + _escapeHtml(entry.reason) : '') + '</span></div>';
        }).join('') || '<div class="modal-empty">No employment history has been recorded yet.</div>';
        var shareholders = enterprise.shareholders || [];
        var totalShares = shareholders.reduce(function (sum, item) { return sum + (Number(item.shares) || 0); }, 0);
        var shareholderRows = shareholders.map(function (item) {
            var holderName = item.holderId;
            if (item.holderType === 'character') {
                var holderCharacter = window.getCharacterById(item.holderId);
                if (holderCharacter) holderName = (holderCharacter.name || '') + (holderCharacter.surname ? ' ' + holderCharacter.surname : '');
            } else if (item.holderType === 'household' && window.getHouseholdById) {
                var holderHousehold = window.getHouseholdById(item.holderId);
                if (holderHousehold) holderName = holderHousehold.name;
            }
            var percentage = totalShares > 0 ? (item.shares / totalShares * 100).toFixed(2) : '0.00';
            return '<div class="enterprise-history-row"><span>' + _escapeHtml(holderName) + ' (' + _escapeHtml(item.holderType) + ')</span><span>' + _escapeHtml(String(item.shares)) + ' shares · ' + percentage + '%</span></div>';
        }).join('') || '<div class="modal-empty">No shareholders recorded.</div>';
        var dividendTotal = (enterprise.dividendHistory || []).reduce(function (sum, item) { return sum + (Number(item.amount) || 0); }, 0);
        var valuationHistoryRows = (enterprise.valuationHistory || []).slice().reverse().map(function (entry) { return '<div class="enterprise-history-row"><span>' + _escapeHtml(String(entry.year)) + ' · ' + _escapeHtml(entry.method || 'manual') + '</span><span>' + _escapeHtml(String(entry.estimatedValue)) + ' ' + _escapeHtml(entry.currency || enterprise.valuationCurrency || 'EUR') + ' equity</span></div>'; }).join('') || '<div class="modal-empty">No valuation history recorded.</div>';

        var content = `
            <style>
                .enterprise-detail-shell{max-height:min(72vh,720px);overflow-y:auto;padding:8px 10px 12px;display:flex;flex-direction:column;gap:14px;line-height:1.5}
                .enterprise-detail-grid{display:grid;grid-template-columns:repeat(2,minmax(0,1fr));gap:12px}
                .enterprise-detail-grid.three{grid-template-columns:repeat(3,minmax(0,1fr))}
                .enterprise-detail-section{background:var(--bg2);border:1px solid var(--border);border-radius:12px;padding:15px 16px;min-width:0;display:flex;flex-direction:column;gap:7px}
                .enterprise-section-head{display:flex;justify-content:space-between;align-items:center;gap:10px;flex-wrap:wrap;margin-bottom:4px}
                .enterprise-section-title{font-size:.78rem;font-weight:700;color:var(--accent);letter-spacing:.025em}
                .enterprise-detail-label{font-size:.66rem;color:var(--dim);margin-bottom:2px;letter-spacing:.035em;text-transform:uppercase}
                .enterprise-detail-value{font-size:.96rem;line-height:1.4;font-weight:650;overflow-wrap:anywhere}
                .enterprise-detail-sub{font-size:.68rem;line-height:1.55;color:var(--dim);margin-top:1px;overflow-wrap:anywhere}
                .enterprise-action{font-size:.68rem;padding:7px 11px;border-radius:7px;white-space:nowrap}
                .enterprise-detail-actions{display:flex;gap:7px;flex-wrap:wrap;align-items:center}
                .enterprise-history-row{display:grid;grid-template-columns:minmax(0,1fr) minmax(0,1.35fr);align-items:start;gap:5px 14px;padding:9px 3px;border-bottom:1px solid var(--border);font-size:.7rem;line-height:1.5}
                .enterprise-history-row > span:last-child{text-align:right;color:var(--dim);overflow-wrap:anywhere}
                .enterprise-history-row:last-child{border-bottom:0}
                .enterprise-detail-section > div[style*="margin-top"]{margin-top:10px!important}
                .enterprise-detail-section .worker-list{display:flex;flex-direction:column;gap:5px}
                .enterprise-detail-section .worker-row{padding:8px 10px;line-height:1.45;gap:12px}
                .enterprise-detail-section .enterprise-detail-grid{gap:14px}
                @media(max-width:600px){
                    .enterprise-detail-shell{max-height:74vh;padding:5px 3px 10px;gap:10px}
                    .enterprise-detail-grid,.enterprise-detail-grid.three{grid-template-columns:1fr}
                    .enterprise-detail-section{padding:13px;gap:6px}
                    .enterprise-detail-value{font-size:.9rem}
                    .enterprise-history-row{grid-template-columns:1fr;gap:2px;padding:8px 2px}
                    .enterprise-history-row > span:last-child{text-align:left}
                    .enterprise-section-head{align-items:flex-start}
                }
            </style>
            <div class="enterprise-detail-shell">
                <div class="enterprise-detail-grid">
                    <section class="enterprise-detail-section">
                        <div class="enterprise-section-head"><div class="enterprise-section-title">Enterprise</div><div class="enterprise-detail-actions"><button id="editEnterpriseTypeBtn" class="btn enterprise-action" type="button">Edit type / category</button><button id="editEnterpriseBtn" class="btn primary enterprise-action" type="button">Edit details</button></div></div>
                        <div class="enterprise-detail-value">${_escapeHtml(vm.name)}</div>
                        <div class="enterprise-detail-sub">${_escapeHtml(vm.typeLabel)} · ${_escapeHtml(vm.categoryLabel)} · Founded ${_escapeHtml(vm.foundedYearLabel)}</div>
                    </section>
                    <section class="enterprise-detail-section">
                        <div class="enterprise-section-head"><div class="enterprise-section-title">Status & ownership</div></div>
                        <div class="enterprise-detail-value ${_escapeHtml(vm.statusClass)}">${_escapeHtml(vm.statusLabel)}</div>
                        <div class="enterprise-detail-sub">Owner: ${_escapeHtml(vm.ownerLabel)} · ${_escapeHtml(vm.ownerTypeLabel)}</div>
                        <div class="enterprise-detail-sub">Location: ${_escapeHtml(vm.locationLabel)}</div>
                    </section>
                </div>
                <div class="enterprise-detail-grid three">
                    <section class="enterprise-detail-section"><div class="enterprise-detail-label">Wealth</div><div class="enterprise-detail-value ${_escapeHtml(vm.wealthClass)}">${_escapeHtml(vm.wealthLabel)}</div></section>
                    <section class="enterprise-detail-section"><div class="enterprise-detail-label">Debt</div><div class="enterprise-detail-value">${_escapeHtml(vm.debtLabel)}</div></section>
                    <section class="enterprise-detail-section"><div class="enterprise-detail-label">Annual profit</div><div class="enterprise-detail-value ${_escapeHtml(vm.profitClass)}">${_escapeHtml(vm.profitLabel)}</div><div class="enterprise-detail-actions" style="margin-top:7px"><button id="processYearBtn" class="btn enterprise-action" type="button">Process year</button></div></section>
                </div>
                <section class="enterprise-detail-section">
                    <div class="enterprise-section-head"><div class="enterprise-section-title">Equity valuation</div><button id="setEnterpriseValuationBtn" class="btn primary enterprise-action" type="button">Set valuation</button></div>
                    <div class="enterprise-detail-value">${enterprise.estimatedValue == null ? 'Not valued' : _escapeHtml(String(enterprise.estimatedValue) + ' ' + (enterprise.valuationCurrency || 'EUR'))}</div>
                    <div class="enterprise-detail-sub">Equity value after enterprise debt · ${_escapeHtml(enterprise.valuationMethod || 'No method recorded')} · Year ${_escapeHtml(String(enterprise.valuationYear == null ? '—' : enterprise.valuationYear))}</div>
                    <div style="margin-top:9px"><div class="enterprise-detail-label">Valuation history</div>${valuationHistoryRows}</div>
                </section>
                <section class="enterprise-detail-section">
                    <div class="enterprise-section-head"><div class="enterprise-section-title">Leadership & succession</div>
                        <div class="enterprise-detail-actions"><button id="setEnterpriseLeaderBtn" class="btn primary enterprise-action" type="button">${leader && leader.isDeceased === true && successor ? 'Appoint successor' : (leader ? 'Change leader' : 'Appoint leader')}</button><button id="setEnterpriseSuccessorBtn" class="btn enterprise-action" type="button">Set successor</button></div>
                    </div>
                    <div class="enterprise-detail-grid">
                        <div><div class="enterprise-detail-label">Current leader</div><div class="enterprise-detail-value">${_escapeHtml(leaderName)}</div><div class="enterprise-detail-sub">${leaderStatus}</div></div>
                        <div><div class="enterprise-detail-label">Named successor</div><div class="enterprise-detail-value">${_escapeHtml(successorName)}</div></div>
                    </div>
                    <div style="margin-top:9px"><div class="enterprise-detail-label">Leadership history</div>${leadershipRows}</div>
                </section>
                <section class="enterprise-detail-section">
                    <div class="enterprise-section-head"><div class="enterprise-section-title">Employees (${_escapeHtml(vm.workersLabel)})</div><button id="manageWorkersBtn" class="btn primary enterprise-action" type="button">Hire / manage staff</button></div>
                    <div class="worker-list">${workerRowsHtml}</div>
                    <div style="margin-top:9px"><div class="enterprise-detail-label">Employment history</div>${employmentRows}</div>
                </section>
                <section class="enterprise-detail-section">
                    <div class="enterprise-section-head"><div class="enterprise-section-title">Shareholders</div><button id="manageShareholdersBtn" class="btn primary enterprise-action" type="button">Manage shareholders</button></div>
                    ${shareholderRows}
                    <div class="enterprise-detail-sub">Dividends paid to date: ${_escapeHtml(String(dividendTotal))}</div>
                </section>
                <section class="enterprise-detail-section"><div class="enterprise-section-head"><div class="enterprise-section-title">Administration</div><button id="deleteEnterpriseBtn" class="btn danger enterprise-action" type="button">Delete enterprise</button></div></section>
            </div>
        `;

        var modal = _openModal({
            titleHtml: 'Enterprise Details',
            contentHtml: content,
            confirmText: 'Close',
            cancelText: '',
            onConfirm: function () { /* Close is the only action. */ }
        });

        _afterRender(modal, function (handle) {
            var editTypeBtn = _byId(handle, 'editEnterpriseTypeBtn');
            if (editTypeBtn) {
                editTypeBtn.addEventListener('click', function () {
                    _closeThen(function () {
                        openEditEnterpriseTypeModal(enterprise.typeId, function () {
                            openEnterpriseDetailsModal(enterpriseId, onSuccess);
                        });
                    });
                });
            }

            var editBtn = _byId(handle, 'editEnterpriseBtn');
            if (editBtn) {
                editBtn.addEventListener('click', function () {
                    _closeThen(function () {
                        openEditEnterpriseModal(enterpriseId, onSuccess);
                    });
                });
            }

            var valuationBtn = _byId(handle, 'setEnterpriseValuationBtn');
            if (valuationBtn) valuationBtn.addEventListener('click', function () {
                _closeThen(function () { openEnterpriseValuationModal(enterpriseId, onSuccess); });
            });

            var processBtn = _byId(handle, 'processYearBtn');
            if (processBtn) {
                processBtn.addEventListener('click', function () {
                    var result = IP.processAnnualEnterprise(enterpriseId);
                    if (result.success) {
                        if (result.skipped) {
                            _showToast(
                                'Already processed for this year', 'info'
                            );
                        } else {
                            _showToast(
                                'Processed year: net ' + result.netProfit,
                                'success'
                            );
                        }
                        _closeTopModal();
                        if (onSuccess) onSuccess();
                    } else {
                        _showToast(
                            'Failed to process year: ' + result.reason, 'error'
                        );
                    }
                });
            }

            var deleteBtn = _byId(handle, 'deleteEnterpriseBtn');
            if (deleteBtn) {
                deleteBtn.addEventListener('click', function () {
                    _confirmDialog(
                        'Delete "' + enterprise.name + '"?',
                        'Delete Enterprise',
                        function () {
                            var result = IC.deleteEnterprise(enterpriseId);
                            if (result.success) {
                                if (!_persistOrToastError()) return;
                                _showToast('Enterprise deleted', 'info');
                                _closeTopModal();
                                if (onSuccess) onSuccess();
                            } else {
                                _showToast(
                                    'Failed to delete: ' + result.reason,
                                    'error'
                                );
                            }
                        }
                    );
                });
            }

            var setLeaderBtn = _byId(handle, 'setEnterpriseLeaderBtn');
            if (setLeaderBtn) setLeaderBtn.addEventListener('click', function () {
                function appoint(characterId) {
                    var previousLeader = enterprise.leaderId ? window.getCharacterById(enterprise.leaderId) : null;
                    var result = IC.setEnterpriseLeader(enterpriseId, characterId, {
                        year: window.getCurrentYear(),
                        reason: previousLeader && previousLeader.isDeceased === true ? 'Died' : 'Replaced',
                        allowDeceased: true
                    });
                    if (!result.success) { _showToast('Failed to appoint leader: ' + result.reason, 'error'); return; }
                    if (!_persistOrToastError()) return;
                    _showToast('Enterprise leader updated', 'success');
                    _closeThen(function () { openEnterpriseDetailsModal(enterpriseId, onSuccess); });
                }
                // Do not auto-replace a deceased leader with the named
                // successor here: the user may be recording a historical
                // appointment, including a deceased leader. The selector
                // always lets the user make the explicit choice.
                _openCharSelector('Select Enterprise Leader', function (character) {
                    if (character) appoint(character.id);
                }, { showDeceased: true });
            });
            var setSuccessorBtn = _byId(handle, 'setEnterpriseSuccessorBtn');
            if (setSuccessorBtn) setSuccessorBtn.addEventListener('click', function () {
                _openCharSelector('Select Enterprise Successor', function (character) {
                    if (!character) return;
                    var result = IC.setEnterpriseSuccessor(enterpriseId, character.id);
                    if (!result.success) { _showToast('Failed to set successor: ' + result.reason, 'error'); return; }
                    if (!_persistOrToastError()) return;
                    _showToast('Enterprise successor updated', 'success');
                    _closeThen(function () { openEnterpriseDetailsModal(enterpriseId, onSuccess); });
                });
            });

            var manageShareholdersBtn = _byId(handle, 'manageShareholdersBtn');
            if (manageShareholdersBtn) manageShareholdersBtn.addEventListener('click', function () {
                _closeThen(function () { openManageShareholdersModal(enterpriseId, onSuccess); });
            });

            var manageWorkersBtn = _byId(handle, 'manageWorkersBtn');
            if (manageWorkersBtn) {
                manageWorkersBtn.addEventListener('click', function () {
                    _closeThen(function () {
                        openManageWorkersModal(enterpriseId, onSuccess);
                    });
                });
            }
        });
    }

    // =========================================================================
    // ENTERPRISE EQUITY VALUATION MODAL
    // =========================================================================

    function openEnterpriseValuationModal(enterpriseId, onSuccess) {
        var enterprise = IQ.getEnterprise(enterpriseId);
        if (!enterprise) { _showToast('Enterprise not found', 'error'); return; }
        var modal = _openModal({
            titleHtml: 'Set enterprise equity valuation',
            contentHtml: '<div class="form-group"><label class="form-label">Estimated equity value</label><input id="enterpriseEquityValue" class="form-input" type="number" min="0" step="0.01" value="' + _escapeHtml(enterprise.estimatedValue == null ? '' : String(enterprise.estimatedValue)) + '" required></div>' +
                '<div class="form-group"><label class="form-label">Currency</label><input id="enterpriseValuationCurrency" class="form-input" maxlength="3" value="' + _escapeHtml(enterprise.valuationCurrency || 'EUR') + '" required></div>' +
                '<div class="form-group"><label class="form-label">Valuation method</label><input id="enterpriseValuationMethod" class="form-input" value="' + _escapeHtml(enterprise.valuationMethod || 'manual') + '" required></div>' +
                '<div class="form-group"><label class="form-label">Valuation year</label><input id="enterpriseValuationYear" class="form-input" type="number" step="1" value="' + _escapeHtml(String(window.getCurrentYear())) + '" required></div>' +
                '<div class="form-hint">This is equity value after enterprise debt. It is separate from enterprise cash, debt, revenue and annual profit.</div>',
            confirmText: 'Save valuation',
            cancelText: 'Cancel',
            onConfirm: function () {
                var value = Number(_byId(modal, 'enterpriseEquityValue').value);
                var cur = String(_byId(modal, 'enterpriseValuationCurrency').value || '').trim().toUpperCase();
                var method = String(_byId(modal, 'enterpriseValuationMethod').value || '').trim();
                var yearValue = _readRequiredInt(_byId(modal, 'enterpriseValuationYear'));
                if (!isFinite(value) || value < 0) { _showToast('Equity value must be a non-negative number.', 'error'); return false; }
                if (!/^[A-Z]{3}$/.test(cur)) { _showToast('Currency must be a three-letter code.', 'error'); return false; }
                if (!method) { _showToast('Valuation method is required.', 'error'); return false; }
                if (yearValue === undefined) { _showToast('Valuation year must be a valid integer.', 'error'); return false; }
                var result = IC.setEnterpriseValuation(enterpriseId, value, {
                    year: yearValue, currency: cur, method: method
                });
                if (!result || result.success !== true) { _showToast('Valuation failed: ' + (result && result.reason || 'unknown error'), 'error'); return false; }
                if (!_persistOrToastError()) return false;
                _showToast('Enterprise equity valuation saved.', 'success');
                _closeTopModal();
                if (onSuccess) onSuccess();
                return true;
            }
        });
    }

    // =========================================================================
    // 5. EDIT ENTERPRISE MODAL
    // =========================================================================

    function openEditEnterpriseModal(enterpriseId, onSuccess) {
        var enterprise = IQ.getEnterprise(enterpriseId);
        if (!enterprise) {
            _showToast('Enterprise not found', 'error');
            return;
        }

        var allTypes = IT.getEnterpriseTypes();
        var categories = IVM.buildCategoryOptions(IT.getEnterpriseCategories());
        var currentType = IT.getEnterpriseTypeById(enterprise.typeId);
        var selectedCategory = currentType ? currentType.category : '';
        var categoryOptions = '';
        for (var ci = 0; ci < categories.length; ci++) {
            categoryOptions += '<option value="' + _escapeHtml(categories[ci].value) + '"' +
                (categories[ci].value === selectedCategory ? ' selected' : '') + '>' +
                _escapeHtml(categories[ci].label) + '</option>';
        }

        function buildTypeOptions(category, selectedId) {
            var options = '<option value="">Select type...</option>';
            var typeOptions = IVM.buildTypeOptions(allTypes);
            for (var ti = 0; ti < typeOptions.length; ti++) {
                var type = null;
                for (var tj = 0; tj < allTypes.length; tj++) {
                    if (allTypes[tj].id === typeOptions[ti].value) {
                        type = allTypes[tj];
                        break;
                    }
                }
                if (!type || type.category !== category) continue;
                options += '<option value="' + _escapeHtml(typeOptions[ti].value) + '"' +
                    (typeOptions[ti].value === selectedId ? ' selected' : '') + '>' +
                    _escapeHtml(typeOptions[ti].label) + '</option>';
            }
            return options;
        }

        var typeOptionsHtml = buildTypeOptions(selectedCategory, enterprise.typeId);
        var statuses = ['active', 'inactive', 'bankrupt', 'closed'];
        var statusOptions = '';
        for (var si = 0; si < statuses.length; si++) {
            statusOptions += '<option value="' + statuses[si] + '"' +
                (enterprise.status === statuses[si] ? ' selected' : '') + '>' +
                statuses[si].charAt(0).toUpperCase() + statuses[si].slice(1) +
                '</option>';
        }

        var ownerType = enterprise.ownerType || 'none';
        var ownerId = enterprise.ownerId || '';
        var ownerDisplay = '';
        if (ownerType === 'character' && ownerId && window.getCharacterById) {
            var ownerCharacter = window.getCharacterById(ownerId);
            ownerDisplay = ownerCharacter
                ? (ownerCharacter.name || '') + (ownerCharacter.surname ? ' ' + ownerCharacter.surname : '')
                : ownerId;
        } else if (ownerType === 'household' && ownerId && window.getHouseholdById) {
            var ownerHousehold = window.getHouseholdById(ownerId);
            ownerDisplay = ownerHousehold ? ownerHousehold.name : ownerId;
        } else if ((ownerType === 'settlement' || ownerType === 'state') && ownerId) {
            ownerDisplay = _resolvePlaceName(ownerId) || ownerId;
        }
        var ownerTypeOptions = _buildOwnerTypeOptions(ownerType);
        var placeCascade = _buildPlaceCascade(enterprise.locationId || '', 'editEntLocation');

        var content = `
            <div style="max-height: 560px; overflow-y: auto; padding: 4px;">
                <div class="form-group">
                    <label class="form-label">Enterprise Name</label>
                    <input type="text" id="editName" class="form-input" value="${_escapeHtml(enterprise.name)}">
                </div>

                <div class="form-grid-2">
                    <div class="form-group">
                        <label class="form-label">Category</label>
                        <select id="editCategory" class="form-input">${categoryOptions}</select>
                    </div>
                    <div class="form-group">
                        <label class="form-label">Type</label>
                        <select id="editType" class="form-input">${typeOptionsHtml}</select>
                    </div>
                </div>
                <div class="form-hint">Category belongs to the selected enterprise type. Changing the type updates the enterprise's category.</div>

                <div class="form-section">
                    <div class="form-section-title">Ownership</div>
                    <div class="form-grid-2">
                        <div>
                            <label class="form-label-sm">Owner Type</label>
                            <select id="editOwnerType" class="form-input">${ownerTypeOptions}</select>
                        </div>
                        <div>
                            <label class="form-label-sm">Owner</label>
                            <div class="form-row">
                                <input type="text" id="editOwnerDisplay" class="form-input" value="${_escapeHtml(ownerDisplay)}" placeholder="Select owner..." readonly>
                                <input type="hidden" id="editOwnerId" value="${_escapeHtml(ownerId)}">
                                <button id="editSelectOwnerBtn" class="btn" type="button">Select</button>
                                <button id="editClearOwnerBtn" class="btn" type="button">Clear</button>
                            </div>
                        </div>
                    </div>
                </div>

                <div class="form-group">
                    <label class="form-label">Operating Location</label>
                    ${placeCascade}
                </div>

                <div class="form-grid-2">
                    <div class="form-group">
                        <label class="form-label">Status</label>
                        <select id="editStatus" class="form-input">${statusOptions}</select>
                    </div>
                    <div class="form-group">
                        <label class="form-label">Founded Year</label>
                        <input type="number" id="editFoundedYear" class="form-input" value="${enterprise.foundedYear == null ? '' : enterprise.foundedYear}" placeholder="Unknown">
                    </div>
                </div>

                <div class="form-grid-2">
                    <div><label class="form-label-sm">Wealth</label><input type="number" id="editWealth" class="form-input" value="${enterprise.wealth}"></div>
                    <div><label class="form-label-sm">Debt</label><input type="number" id="editDebt" class="form-input" value="${enterprise.debt}"></div>
                    <div><label class="form-label-sm">Income / year</label><input type="number" id="editIncome" class="form-input" value="${enterprise.income}"></div>
                    <div><label class="form-label-sm">Expenses / year</label><input type="number" id="editExpenses" class="form-input" value="${enterprise.expenses}"></div>
                    <div><label class="form-label-sm">Wages / worker</label><input type="number" id="editWages" class="form-input" value="${enterprise.wages}"></div>
                    <div><label class="form-label-sm">Max Workers</label><input type="number" id="editMaxWorkers" class="form-input" value="${enterprise.maxWorkers}"></div>
                </div>

                <div class="form-group">
                    <label class="form-label">Notes</label>
                    <textarea id="editNotes" class="form-input" rows="3">${_escapeHtml(enterprise.notes || '')}</textarea>
                </div>
            </div>
        `;

        var modal = _openModal({
            titleHtml: 'Edit Enterprise: ' + _escapeHtml(enterprise.name),
            contentHtml: content,
            confirmText: 'Save',
            cancelText: 'Cancel',
            onConfirm: function () {
                var nameEl = _byId(modal, 'editName');
                if (!nameEl) {
                    _showToast('Modal root unavailable', 'error');
                    return false;
                }
                var name = nameEl.value.trim();
                if (!name) {
                    _showToast('Enterprise name is required', 'error');
                    return false;
                }

                var typeId = _byId(modal, 'editType').value;
                if (!typeId) {
                    _showToast('Select an enterprise type', 'error');
                    return false;
                }
                var ownerTypeEl = _byId(modal, 'editOwnerType');
                var ownerIdEl = _byId(modal, 'editOwnerId');
                var nextOwnerType = ownerTypeEl ? ownerTypeEl.value : 'none';
                var nextOwnerId = ownerIdEl ? (ownerIdEl.value || null) : null;
                if (nextOwnerType !== 'none' && !nextOwnerId) {
                    _showToast('Select an owner or choose None (unowned)', 'error');
                    return false;
                }
                if (nextOwnerType === 'none') nextOwnerId = null;

                var updates = {
                    name: name,
                    typeId: typeId,
                    ownerType: nextOwnerType,
                    ownerId: nextOwnerId,
                    ownershipType: (nextOwnerType === 'settlement' || nextOwnerType === 'state') ? 'public' : 'private',
                    locationId: _readPlaceCascade(_root(modal), 'editEntLocation') || null,
                    status: _byId(modal, 'editStatus').value,
                    notes: _byId(modal, 'editNotes').value
                };

                var foundedRaw = _byId(modal, 'editFoundedYear').value;
                if (foundedRaw === '') {
                    updates.foundedYear = null;
                } else {
                    var foundedYear = _readRequiredInt(_byId(modal, 'editFoundedYear'));
                    if (foundedYear === undefined) {
                        _showToast('Founded year must be a valid year or left blank', 'error');
                        return false;
                    }
                    updates.foundedYear = foundedYear;
                }

                var numericFields = [
                    ['editWealth', 'wealth', 'Wealth', false],
                    ['editDebt', 'debt', 'Debt', true],
                    ['editIncome', 'income', 'Income', true],
                    ['editExpenses', 'expenses', 'Expenses', true],
                    ['editWages', 'wages', 'Wages', true],
                    ['editMaxWorkers', 'maxWorkers', 'Max workers', true]
                ];
                for (var ni = 0; ni < numericFields.length; ni++) {
                    var field = numericFields[ni];
                    var value = _readRequiredInt(_byId(modal, field[0]));
                    if (value === undefined || (field[3] && value < 0) ||
                        (field[1] === 'maxWorkers' && value < 1)) {
                        _showToast(field[2] + ' must be a valid ' +
                            (field[1] === 'maxWorkers' ? 'positive' : 'number'), 'error');
                        return false;
                    }
                    updates[field[1]] = value;
                }

                var result = IC.updateEnterprise(enterpriseId, updates);
                if (!result.success) {
                    _showToast('Failed to update: ' + result.reason, 'error');
                    return false;
                }
                if (!_persistOrToastError()) return false;
                _showToast('Enterprise updated', 'success');
                _closeTopModal();
                if (onSuccess) onSuccess(result.enterprise);
                return true;
            }
        });

        _afterRender(modal, function (handle) {
            _mountPlaceCascade(handle.element, 'editEntLocation', enterprise.locationId || '');
            var categoryEl = _byId(handle, 'editCategory');
            var typeEl = _byId(handle, 'editType');
            if (categoryEl && typeEl) {
                categoryEl.addEventListener('change', function () {
                    var selected = typeEl.value;
                    typeEl.innerHTML = buildTypeOptions(categoryEl.value, selected);
                    if (typeEl.value !== selected) typeEl.value = '';
                });
            }

            var ownerTypeEl = _byId(handle, 'editOwnerType');
            var ownerDisplayEl = _byId(handle, 'editOwnerDisplay');
            var ownerIdEl = _byId(handle, 'editOwnerId');
            var selectOwnerBtn = _byId(handle, 'editSelectOwnerBtn');
            var clearOwnerBtn = _byId(handle, 'editClearOwnerBtn');
            if (ownerTypeEl && ownerDisplayEl && ownerIdEl) {
                ownerTypeEl.addEventListener('change', function () {
                    ownerDisplayEl.value = '';
                    ownerIdEl.value = '';
                });
            }
            if (selectOwnerBtn) {
                selectOwnerBtn.addEventListener('click', function () {
                    _selectOwnerForType(ownerTypeEl.value, ownerDisplayEl, ownerIdEl);
                });
            }
            if (clearOwnerBtn && ownerTypeEl && ownerDisplayEl && ownerIdEl) {
                clearOwnerBtn.addEventListener('click', function () {
                    ownerTypeEl.value = 'none';
                    ownerDisplayEl.value = '';
                    ownerIdEl.value = '';
                });
            }
        });
    }

    // =========================================================================
    // 6. MANAGE WORKERS MODAL
    // =========================================================================

    function openManageShareholdersModal(enterpriseId, onSuccess) {
        var enterprise = IQ.getEnterprise(enterpriseId);
        if (!enterprise) { _showToast('Enterprise not found', 'error'); return; }

        function holderName(item) {
            if (item.holderType === 'character') {
                var character = window.getCharacterById(item.holderId);
                return character ? (character.name || '') + (character.surname ? ' ' + character.surname : '') : item.holderId;
            }
            var household = window.getHouseholdById ? window.getHouseholdById(item.holderId) : null;
            return household ? household.name : item.holderId;
        }
        function refresh() { _closeThen(function () { openManageShareholdersModal(enterpriseId, onSuccess); }); }
        function persistResult(result, message) {
            if (!result || result.success !== true) { _showToast('Shareholder update failed: ' + (result && result.reason ? result.reason : 'unknown error'), 'error'); return false; }
            if (!_persistOrToastError()) return false;
            _showToast(message, 'success');
            refresh();
            return true;
        }
        function askShares(holderType, holderId, currentShares) {
            _closeThen(function () {
            var sharesModal = _openModal({
                titleHtml: currentShares ? 'Change shares' : 'Add shares',
                contentHtml: '<div class="form-group"><label class="form-label">Number of shares</label><input id="shareholderSharesInput" class="form-input" type="number" min="0.01" step="0.01" value="' + _escapeHtml(String(currentShares || '')) + '"></div><div class="form-hint">Shares determine each holder’s percentage of the enterprise and annual dividend.</div>',
                confirmText: 'Save', cancelText: 'Cancel',
                onConfirm: function () {
                    var input = _byId(sharesModal, 'shareholderSharesInput');
                    var shares = input ? Number(input.value) : NaN;
                    if (!isFinite(shares) || shares <= 0) { _showToast('Enter a positive number of shares.', 'error'); return; }
                    var result = IC.setShareholder(enterpriseId, holderType, holderId, shares);
                    persistResult(result, 'Shareholding saved');
                }
            });
            });
        }

        function askTransferAmount(fromType, fromId, toType, toId, availableShares) {
            _closeThen(function () {
                var transferModal = _openModal({
                    titleHtml: 'Transfer shares',
                    contentHtml: '<div class="form-group"><label class="form-label">Shares to transfer</label><input id="shareTransferAmountInput" class="form-input" type="number" min="0.01" max="' + _escapeHtml(String(availableShares)) + '" step="0.01" value="' + _escapeHtml(String(availableShares)) + '"></div><div class="form-hint">Available shares: ' + _escapeHtml(String(availableShares)) + '</div>',
                    confirmText: 'Transfer', cancelText: 'Cancel',
                    onConfirm: function () {
                        var input = _byId(transferModal, 'shareTransferAmountInput');
                        var amount = input ? Number(input.value) : NaN;
                        if (!isFinite(amount) || amount <= 0 || amount > availableShares) { _showToast('Enter a positive amount no greater than the available shares.', 'error'); return; }
                        var result = IC.transferShares(enterpriseId, fromType, fromId, toType, toId, amount, { reason: 'Share transfer' });
                        persistResult(result, 'Shares transferred');
                    }
                });
            });
        }

        function chooseTransferTarget(fromType, fromId, availableShares) {
            _closeThen(function () {
                var targetModal = _openModal({
                    titleHtml: 'Transfer shares to',
                    contentHtml: '<div class="worker-controls"><button id="transferToCharacterBtn" class="btn primary" type="button">Character</button><button id="transferToHouseholdBtn" class="btn" type="button">Household</button></div>',
                    confirmText: 'Cancel', cancelText: '', onConfirm: function () {}
                });
                _afterRender(targetModal, function (handle) {
                    var characterButton = _byId(handle, 'transferToCharacterBtn');
                    if (characterButton) characterButton.addEventListener('click', function () {
                        _closeThen(function () {
                            _openCharSelector('Select New Shareholder', function (character) {
                                if (character) askTransferAmount(fromType, fromId, 'character', character.id, availableShares);
                            });
                        });
                    });
                    var householdButton = _byId(handle, 'transferToHouseholdBtn');
                    if (householdButton) householdButton.addEventListener('click', function () {
                        _closeThen(function () {
                            _openHHSelector('Select New Shareholder Household', function (household) {
                                if (household) askTransferAmount(fromType, fromId, 'household', household.id, availableShares);
                            });
                        });
                    });
                });
            });
        }

        var rows = (enterprise.shareholders || []).map(function (item) {
            var total = (enterprise.shareholders || []).reduce(function (sum, share) { return sum + (Number(share.shares) || 0); }, 0);
            var pct = total > 0 ? (item.shares / total * 100).toFixed(2) : '0.00';
            return '<div class="worker-row" data-holder-type="' + _escapeHtml(item.holderType) + '" data-holder-id="' + _escapeHtml(item.holderId) + '"><div class="worker-main"><div class="worker-name">' + _escapeHtml(holderName(item)) + '</div><div class="enterprise-detail-sub">' + _escapeHtml(item.holderType) + ' · ' + _escapeHtml(String(item.shares)) + ' shares · ' + pct + '%</div></div><div class="worker-controls"><button class="btn-sm" data-action="edit-shares" type="button">Change shares</button><button class="btn-sm" data-action="transfer-shares" type="button">Transfer</button><button class="btn-sm danger" data-action="remove-shareholder" type="button">Remove</button></div></div>';
        }).join('') || '<div class="modal-empty">No shareholders recorded.</div>';
        var shareHistoryRows = (enterprise.shareHistory || []).slice().reverse().map(function (entry) {
            var actionLabels = {
                shares_acquired: 'Acquired shares',
                shares_changed: 'Share count changed',
                shares_removed: 'Shares removed',
                shares_transferred_in: 'Received transferred shares',
                shares_transferred_out: 'Transferred shares out'
            };
            var changedShares = entry.action === 'shares_removed' ? entry.previousShares : (entry.transferredShares == null ? entry.shares : entry.transferredShares);
            return '<div class="enterprise-history-row"><span>' + _escapeHtml(holderName(entry)) + '</span><span>' + _escapeHtml(String(entry.year == null ? '?' : entry.year)) + ' · ' + _escapeHtml(actionLabels[entry.action] || entry.action) + ' · ' + _escapeHtml(String(changedShares == null ? 0 : changedShares)) + '</span></div>';
        }).join('') || '<div class="modal-empty">No share changes recorded.</div>';
        var dividendRows = (enterprise.dividendHistory || []).slice().reverse().map(function (entry) {
            return '<div class="enterprise-history-row"><span>' + _escapeHtml(holderName(entry)) + '</span><span>' + _escapeHtml(String(entry.year == null ? '?' : entry.year)) + ' · ' + _escapeHtml(String(entry.amount)) + '</span></div>';
        }).join('') || '<div class="modal-empty">No dividends have been paid.</div>';
        var content = '<div class="industry-worker-manager" style="max-height:520px;overflow-y:auto"><div class="form-hint">Shareholders receive dividends in proportion to their shares. Character dividends are credited to personal wealth; household dividends are credited to household wealth.</div><div id="shareholderRows">' + rows + '</div><div class="form-section"><div class="form-section-title">Add shareholder</div><div class="worker-controls"><button id="addCharacterShareholderBtn" class="btn primary" type="button">Add character</button><button id="addHouseholdShareholderBtn" class="btn" type="button">Add household</button></div></div><div class="form-section"><div class="form-section-title">Share ownership history</div>' + shareHistoryRows + '</div><div class="form-section"><div class="form-section-title">Dividend payments</div>' + dividendRows + '</div></div>';
        var modal = _openModal({ titleHtml: 'Shareholders: ' + _escapeHtml(enterprise.name), contentHtml: content, confirmText: 'Close', cancelText: '', onConfirm: function () {} });
        _afterRender(modal, function (handle) {
            var list = _byId(handle, 'shareholderRows');
            if (list) list.addEventListener('click', function (event) {
                var button = event.target && event.target.closest ? event.target.closest('button[data-action]') : null;
                if (!button) return;
                var row = button.closest('[data-holder-id]');
                if (!row) return;
                var type = row.getAttribute('data-holder-type');
                var id = row.getAttribute('data-holder-id');
                var current = (enterprise.shareholders || []).filter(function (item) { return item.holderType === type && item.holderId === id; })[0];
                if (button.getAttribute('data-action') === 'edit-shares' && current) askShares(type, id, current.shares);
                if (button.getAttribute('data-action') === 'transfer-shares' && current) chooseTransferTarget(type, id, current.shares);
                if (button.getAttribute('data-action') === 'remove-shareholder') {
                    _confirmDialog('Remove ' + holderName(current || { holderType: type, holderId: id }) + ' as a shareholder? Past dividends and ownership history will remain recorded.', 'Remove shareholder', function () {
                        var result = IC.removeShareholder(enterpriseId, type, id);
                        persistResult(result, 'Shareholder removed');
                    });
                }
            });
            var addCharacter = _byId(handle, 'addCharacterShareholderBtn');
            if (addCharacter) addCharacter.addEventListener('click', function () {
                _closeThen(function () {
                    _openCharSelector('Select Shareholder', function (character) {
                        if (character) askShares('character', character.id, 0);
                    }, { showDeceased: true });
                });
            });
            var addHousehold = _byId(handle, 'addHouseholdShareholderBtn');
            if (addHousehold) addHousehold.addEventListener('click', function () {
                _closeThen(function () {
                    _openHHSelector('Select Shareholder Household', function (household) {
                        if (household) askShares('household', household.id, 0);
                    });
                });
            });
        });
    }

    function openManageWorkersModal(enterpriseId, onSuccess) {
        var enterprise = IQ.getEnterprise(enterpriseId);
        if (!enterprise) {
            _showToast('Enterprise not found', 'error');
            return;
        }

        var summary = IQ.getEnterpriseSummary(enterpriseId);
        if (!summary) {
            _showToast('Enterprise summary not available', 'error');
            return;
        }

        var workers = IQ.getEnterpriseWorkers(enterpriseId) || [];
        var vm = IVM.buildWorkerManagement(summary, enterprise, workers);
        if (!vm) {
            _showToast('Could not build worker management view', 'error');
            return;
        }

        var existingWorkerIds = {};

        function syncWorkerIds() {
            existingWorkerIds = {};
            for (var i = 0; i < vm.workers.length; i++) {
                existingWorkerIds[vm.workers[i].id] = true;
            }
        }

        function renderWorkerRows() {
            var rows = '';
            if (vm.hasWorkers) {
                for (var i = 0; i < vm.workers.length; i++) {
                    var worker = vm.workers[i];
                    rows += '<div class="worker-row" data-worker-id="' +
                        _escapeHtml(worker.id) + '">' +
                        '<div class="worker-main">' +
                            '<span class="worker-name">' + _escapeHtml(worker.name) + '</span>' +
                        '</div>' +
                        '<div class="worker-controls">' +
                            '<label class="worker-wage-control">Wage' +
                                '<input type="number" min="0" class="form-input-sm worker-wage-input" value="' +
                                    _escapeHtml(String(worker.wageValue)) + '">' +
                            '</label>' +
                            '<button class="btn-sm" data-action="update-wage" type="button">Save wage</button>' +
                            '<button class="btn-sm danger" data-action="remove-worker" type="button">Remove</button>' +
                        '</div>' +
                    '</div>';
                }
            } else {
                rows = '<div class="modal-empty">No workers are currently assigned.</div>';
            }
            return rows;
        }

        function refreshWorkerList() {
            var freshEnterprise = IQ.getEnterprise(enterpriseId);
            var freshSummary = IQ.getEnterpriseSummary(enterpriseId);
            var freshWorkers = IQ.getEnterpriseWorkers(enterpriseId) || [];
            if (!freshEnterprise || !freshSummary) return false;

            var freshVm = IVM.buildWorkerManagement(freshSummary, freshEnterprise, freshWorkers);
            if (!freshVm) return false;

            enterprise = freshEnterprise;
            summary = freshSummary;
            vm = freshVm;
            syncWorkerIds();

            var list = _byId(modal, 'workerListContainer');
            var count = _byId(modal, 'workerCountLabel');
            if (list) list.innerHTML = renderWorkerRows();
            if (count) count.textContent = vm.workersLabel;
            return true;
        }

        var content = `
            <style>
                .industry-worker-manager .worker-row{display:flex;align-items:center;justify-content:space-between;gap:12px;padding:10px 4px;border-bottom:1px solid var(--border)}
                .industry-worker-manager .worker-main{min-width:0;flex:1}
                .industry-worker-manager .worker-name{font-weight:650;overflow-wrap:anywhere}
                .industry-worker-manager .worker-controls{display:flex;align-items:center;gap:7px;flex-wrap:wrap}
                .industry-worker-manager .worker-wage-control{display:flex;align-items:center;gap:6px;font-size:.7rem;color:var(--dim)}
                .industry-worker-manager .worker-wage-input{width:92px}
                .industry-worker-manager .worker-add-selection{display:flex;align-items:center;justify-content:space-between;gap:12px;padding:10px;background:var(--bg2);border:1px solid var(--border);border-radius:8px}
                .industry-worker-manager .worker-add-selected{min-width:0;flex:1}
                .industry-worker-manager .worker-add-selected-name{font-weight:650;overflow-wrap:anywhere;margin-top:3px}
                .industry-worker-manager .worker-add-controls{display:grid;grid-template-columns:minmax(0,1fr) auto;align-items:end;gap:10px;margin-top:10px}
                .industry-worker-manager .worker-add-controls .form-group{margin:0}
                @media(max-width:520px){.industry-worker-manager .worker-row{align-items:stretch;flex-direction:column;gap:8px}.industry-worker-manager .worker-controls{width:100%}.industry-worker-manager .worker-wage-control{flex:1;justify-content:space-between}.industry-worker-manager .worker-add-selection{align-items:stretch;flex-direction:column}.industry-worker-manager .worker-add-controls{grid-template-columns:1fr}.industry-worker-manager .worker-add-controls .btn{width:100%}}
            </style>
            <div class="industry-worker-manager" style="max-height: 560px; overflow-y: auto; padding: 4px;">
                <section class="form-section">
                    <div class="form-section-title">Current workers (<span id="workerCountLabel">${_escapeHtml(vm.workersLabel)}</span>)</div>
                    <div class="worker-list" id="workerListContainer">${renderWorkerRows()}</div>
                </section>

                <section class="form-section worker-add-section">
                    <div class="form-section-title">Add a worker</div>
                    <div class="worker-add-selection">
                        <div class="worker-add-selected">
                            <div class="form-label-sm">Selected character</div>
                            <div id="addWorkerDisplay" class="worker-add-selected-name">No character selected</div>
                        </div>
                        <button id="selectWorkerBtn" class="btn" type="button">Choose character</button>
                    </div>
                    <div class="worker-add-controls">
                        <div class="form-group">
                            <label class="form-label-sm" for="addWorkerWage">Wage</label>
                            <input type="number" min="0" id="addWorkerWage" class="form-input" value="${vm.baseWageValue !== null ? vm.baseWageValue : 0}">
                        </div>
                        <button id="addWorkerBtn" class="btn primary" type="button" disabled>Add worker</button>
                    </div>
                    <div class="form-hint">Choose a character, set their wage, then add them. You can repeat this without closing the manager.</div>
                </section>
            </div>
        `;

        var modal = _openModal({
            titleHtml: 'Manage Workers: ' + _escapeHtml(enterprise.name),
            contentHtml: content,
            confirmText: 'Close',
            cancelText: '',
            onConfirm: function () {
                if (onSuccess) onSuccess(IQ.getEnterprise(enterpriseId));
            }
        });

        _afterRender(modal, function (handle) {
            syncWorkerIds();

            var container = _byId(handle, 'workerListContainer');
            if (container) {
                container.addEventListener('click', function (event) {
                    var btn = event.target.closest('[data-action]');
                    if (!btn) return;
                    var row = btn.closest('[data-worker-id]');
                    if (!row) return;

                    var workerId = row.dataset.workerId;
                    var action = btn.dataset.action;

                    if (action === 'remove-worker') {
                        var workerEntry = _findWorker(vm.workers, workerId);
                        var displayName = workerEntry ? workerEntry.name : workerId;
                        _confirmDialog(
                            'Remove ' + displayName + ' from this enterprise?',
                            'Remove Worker',
                            function () {
                                var result = IC.removeWorkerFromEnterprise(enterpriseId, workerId);
                                if (!result.success) {
                                    _showToast('Failed to remove worker: ' + result.reason, 'error');
                                    return;
                                }
                                if (!_persistOrToastError()) return;
                                refreshWorkerList();
                                if (onSuccess) onSuccess(IQ.getEnterprise(enterpriseId));
                                _showToast('Worker removed', 'info');
                            }
                        );
                    } else if (action === 'update-wage') {
                        var input = row.querySelector('.worker-wage-input');
                        var wage = _readRequiredInt(input);
                        if (wage === undefined || wage < 0) {
                            _showToast('Please enter a valid non-negative wage', 'error');
                            return;
                        }
                        var result = IC.setWorkerWage(enterpriseId, workerId, wage);
                        if (!result.success) {
                            _showToast('Failed to update wage: ' + result.reason, 'error');
                            return;
                        }
                        if (!_persistOrToastError()) return;
                        refreshWorkerList();
                        if (onSuccess) onSuccess(IQ.getEnterprise(enterpriseId));
                        _showToast('Wage updated', 'success');
                    }
                });
            }

            var selectBtn = _byId(handle, 'selectWorkerBtn');
            var addWorkerDisplay = _byId(handle, 'addWorkerDisplay');
            var addWorkerBtn = _byId(handle, 'addWorkerBtn');
            var selectedWorkerId = '';
            if (selectBtn && addWorkerDisplay && addWorkerBtn) {
                selectBtn.addEventListener('click', function () {
                    _openCharSelector('Select Worker', function (character) {
                        if (!character) return;
                        if (existingWorkerIds[character.id]) {
                            selectedWorkerId = '';
                            addWorkerDisplay.textContent = character.name +
                                (character.surname ? ' ' + character.surname : '') +
                                ' is already assigned';
                            addWorkerBtn.disabled = true;
                            _showToast('This character is already a worker', 'warning');
                            return;
                        }
                        selectedWorkerId = character.id;
                        addWorkerDisplay.textContent = character.name +
                            (character.surname ? ' ' + character.surname : '');
                        addWorkerBtn.disabled = false;
                    });
                });
            }

            if (addWorkerBtn) {
                addWorkerBtn.addEventListener('click', function () {
                    if (!selectedWorkerId) {
                        _showToast('Choose a character first', 'error');
                        return;
                    }
                    var wage = _readRequiredInt(_byId(handle, 'addWorkerWage'));
                    if (wage === undefined || wage < 0) {
                        _showToast('Please enter a valid non-negative wage', 'error');
                        return;
                    }

                    var result = IC.addWorkerToEnterprise(enterpriseId, selectedWorkerId, wage);
                    if (!result.success) {
                        _showToast('Failed to add worker: ' + result.reason, 'error');
                        return;
                    }
                    if (!_persistOrToastError()) return;

                    selectedWorkerId = '';
                    addWorkerDisplay.textContent = 'No character selected';
                    addWorkerBtn.disabled = true;
                    refreshWorkerList();
                    if (onSuccess) onSuccess(IQ.getEnterprise(enterpriseId));
                    _showToast('Worker added', 'success');
                });
            }
        });
    }

    function _findWorker(workers, workerId) {
        for (var i = 0; i < workers.length; i++) {
            if (workers[i].id === workerId) return workers[i];
        }
        return null;
    }

    // =========================================================================
    // 7. MANAGE ENTERPRISE TYPES MODAL
    // =========================================================================

    function openManageEnterpriseTypesModal(onSuccess) {
        var categories = IT.getEnterpriseCategories();
        var catKeys = Object.keys(categories).sort();

        var categoriesHtml = '';
        if (catKeys.length === 0) {
            categoriesHtml = '<div class="modal-empty">' +
                'No enterprise types defined</div>';
        } else {
            for (var ci = 0; ci < catKeys.length; ci++) {
                var cat = catKeys[ci];
                var catTypes = categories[cat];
                var label = cat.charAt(0).toUpperCase() + cat.slice(1);
                categoriesHtml += '<div class="type-category">';
                categoriesHtml += '<div class="type-category-title">' +
                    _escapeHtml(label) + '</div>';
                for (var ti = 0; ti < catTypes.length; ti++) {
                    var t = catTypes[ti];
                    categoriesHtml += '<div class="type-row">' +
                        '<span>' + _escapeHtml(t.name) +
                            ' (Income: ' + t.baseIncome +
                            ', Workers: ' + t.baseWorkers + ')</span>' +
                        '<span class="type-actions">' +
                            '<button class="btn-sm" data-action="edit-type" data-type-id="' +
                                _escapeHtml(t.id) + '" type="button">Edit</button>' +
                            '<button class="btn-sm danger" data-action="delete-type" data-type-id="' +
                                _escapeHtml(t.id) + '" type="button">Delete</button>' +
                        '</span>' +
                    '</div>';
                }
                categoriesHtml += '</div>';
            }
        }

        var content = `
            <div style="max-height: 500px; overflow-y: auto; padding: 4px;">
                <div class="modal-actions-row">
                    <button id="addTypeBtn" class="btn primary" type="button">Add Enterprise Type</button>
                </div>
                ${categoriesHtml}
            </div>
        `;

        var modal = _openModal({
            titleHtml: 'Manage Enterprise Types',
            contentHtml: content,
            confirmText: 'Close',
            cancelText: '',
            onConfirm: function () { /* Close is the only action. */ }
        });

        _afterRender(modal, function (handle, root) {
            var addBtn = _byId(handle, 'addTypeBtn');
            if (addBtn) {
                addBtn.addEventListener('click', function () {
                    _closeThen(function () {
                        openCreateEnterpriseTypeModal(function () {
                            openManageEnterpriseTypesModal(onSuccess);
                        });
                    });
                });
            }

            // Delegated click handler on the modal root, not document.body.
            // Prior revisions attached to document.body, which meant a
            // click in ANY other modal would fire this handler if the
            // selector happened to match.
            root.addEventListener('click', function (event) {
                var btn = event.target.closest('[data-action]');
                if (!btn) return;
                var action = btn.dataset.action;
                var typeId = btn.dataset.typeId;

                if (action === 'edit-type') {
                    _closeThen(function () {
                        openEditEnterpriseTypeModal(typeId, function () {
                            openManageEnterpriseTypesModal(onSuccess);
                        });
                    });
                } else if (action === 'delete-type') {
                    var type = IT.getEnterpriseTypeById(typeId);
                    var typeName = type ? type.name : typeId;
                    _confirmDialog(
                        'Delete "' + typeName + '"? This will fail if any ' +
                        'enterprise uses this type.',
                        'Delete Type',
                        function () {
                            var result = ITC.deleteEnterpriseType(typeId);
                            if (result.success) {
                                if (!_persistTypesOrToastError()) return;
                                _showToast('Type deleted', 'info');
                                _closeThen(function () {
                                    openManageEnterpriseTypesModal(onSuccess);
                                });
                            } else {
                                _showToast(
                                    'Failed to delete type: ' + result.reason,
                                    'error'
                                );
                            }
                        }
                    );
                }
            });
        });
    }

    // =========================================================================
    // 8. CREATE ENTERPRISE TYPE MODAL
    // =========================================================================

    function openCreateEnterpriseTypeModal(onSuccess) {
        var content = `
            <div style="max-height: 500px; overflow-y: auto; padding: 4px;">
                <div class="form-group">
                    <label class="form-label">Type Name *</label>
                    <input type="text" id="newTypeName" class="form-input" placeholder="e.g., Factory, Farm, Smithy">
                </div>

                <div class="form-group">
                    <label class="form-label">Category *</label>
                    <select id="newTypeCategory" class="form-input">
                        <option value="agricultural">Agricultural</option>
                        <option value="craft">Craft</option>
                        <option value="industrial">Industrial</option>
                        <option value="commercial">Commercial</option>
                        <option value="transport">Transport</option>
                        <option value="mining">Mining</option>
                        <option value="manufacturing">Manufacturing</option>
                        <option value="subsistence">Subsistence</option>
                        <option value="other" selected>Other</option>
                    </select>
                </div>

                <div class="form-grid-3">
                    <div>
                        <label class="form-label-sm">Base Income / year</label>
                        <input type="number" id="newTypeIncome" class="form-input" value="10" min="0">
                    </div>
                    <div>
                        <label class="form-label-sm">Base Expenses / year</label>
                        <input type="number" id="newTypeExpenses" class="form-input" value="5" min="0">
                    </div>
                    <div>
                        <label class="form-label-sm">Base Wages / worker</label>
                        <input type="number" id="newTypeWages" class="form-input" value="8" min="0">
                    </div>
                </div>

                <div class="form-grid-3">
                    <div>
                        <label class="form-label-sm">Base Workers</label>
                        <input type="number" id="newTypeWorkers" class="form-input" value="2" min="0">
                    </div>
                    <div>
                        <label class="form-label-sm">Max Workers</label>
                        <input type="number" id="newTypeMaxWorkers" class="form-input" value="10" min="1">
                    </div>
                    <div>
                        <label class="form-label-sm">Base Cost</label>
                        <input type="number" id="newTypeCost" class="form-input" value="100" min="0">
                    </div>
                </div>

                <div class="form-group">
                    <label class="form-label">Description</label>
                    <textarea id="newTypeDescription" class="form-input" rows="2" placeholder="Brief description..."></textarea>
                </div>

                <div class="form-hint">
                    Income should be higher than expenses + wages for a profitable enterprise.
                </div>
            </div>
        `;

        var modal = _openModal({
            titleHtml: 'Add Enterprise Type',
            contentHtml: content,
            confirmText: 'Create Type',
            cancelText: 'Cancel',
            onConfirm: function () {
                var nameEl = _byId(modal, 'newTypeName');
                var categoryEl = _byId(modal, 'newTypeCategory');
                if (!nameEl || !categoryEl) {
                    _showToast('Modal root unavailable', 'error');
                    return false;
                }

                var name = nameEl.value.trim();
                if (!name) {
                    _showToast('Type name is required', 'error');
                    return false;
                }

                var category = categoryEl.value;
                if (!category) {
                    _showToast('Category is required', 'error');
                    return false;
                }

                var data = {
                    name: name,
                    category: category,
                    baseIncome: _readRequiredInt(_byId(modal, 'newTypeIncome')),
                    baseExpenses: _readRequiredInt(_byId(modal, 'newTypeExpenses')),
                    baseWages: _readRequiredInt(_byId(modal, 'newTypeWages')),
                    baseWorkers: _readRequiredInt(_byId(modal, 'newTypeWorkers')),
                    maxWorkers: _readRequiredInt(_byId(modal, 'newTypeMaxWorkers')),
                    baseCost: _readRequiredInt(_byId(modal, 'newTypeCost'))
                };

                var descEl = _byId(modal, 'newTypeDescription');
                if (descEl) data.description = descEl.value.trim();

                var result = ITC.createEnterpriseType(data);
                if (!result.success) {
                    _showToast('Failed to create type: ' + result.reason, 'error');
                    return false;
                }

                if (!_persistTypesOrToastError()) return false;

                _showToast(
                    'Enterprise type created: ' + result.type.name, 'success'
                );
                _closeTopModal();
                if (onSuccess) onSuccess(result.type);
                return true;
            }
        });
    }

    // =========================================================================
    // 9. EDIT ENTERPRISE TYPE MODAL
    // =========================================================================

    function openEditEnterpriseTypeModal(typeId, onSuccess) {
        var type = IT.getEnterpriseTypeById(typeId);
        if (!type) {
            _showToast('Enterprise type not found', 'error');
            return;
        }

        var categories = [
            'agricultural', 'craft', 'industrial', 'commercial',
            'transport', 'mining', 'manufacturing', 'subsistence', 'other'
        ];
        var categoryOptions = '';
        for (var i = 0; i < categories.length; i++) {
            var sel = type.category === categories[i] ? 'selected' : '';
            categoryOptions += '<option value="' + categories[i] + '" ' + sel +
                '>' + categories[i].charAt(0).toUpperCase() +
                categories[i].slice(1) + '</option>';
        }

        var content = `
            <div style="max-height: 500px; overflow-y: auto; padding: 4px;">
                <div class="form-hint" style="margin-bottom:8px;">This is a shared enterprise type. Changing its category or defaults affects every enterprise that uses this type.</div>
                <div class="form-group">
                    <label class="form-label">Type Name *</label>
                    <input type="text" id="editTypeName" class="form-input" value="${_escapeHtml(type.name)}">
                </div>

                <div class="form-group">
                    <label class="form-label">Category *</label>
                    <select id="editTypeCategory" class="form-input">${categoryOptions}</select>
                </div>

                <div class="form-grid-3">
                    <div>
                        <label class="form-label-sm">Base Income / year</label>
                        <input type="number" id="editTypeIncome" class="form-input" value="${type.baseIncome}" min="0">
                    </div>
                    <div>
                        <label class="form-label-sm">Base Expenses / year</label>
                        <input type="number" id="editTypeExpenses" class="form-input" value="${type.baseExpenses}" min="0">
                    </div>
                    <div>
                        <label class="form-label-sm">Base Wages / worker</label>
                        <input type="number" id="editTypeWages" class="form-input" value="${type.baseWages}" min="0">
                    </div>
                </div>

                <div class="form-grid-3">
                    <div>
                        <label class="form-label-sm">Base Workers</label>
                        <input type="number" id="editTypeWorkers" class="form-input" value="${type.baseWorkers}" min="0">
                    </div>
                    <div>
                        <label class="form-label-sm">Max Workers</label>
                        <input type="number" id="editTypeMaxWorkers" class="form-input" value="${type.maxWorkers}" min="1">
                    </div>
                    <div>
                        <label class="form-label-sm">Base Cost</label>
                        <input type="number" id="editTypeCost" class="form-input" value="${type.baseCost}" min="0">
                    </div>
                </div>

                <div class="form-group">
                    <label class="form-label">Description</label>
                    <textarea id="editTypeDescription" class="form-input" rows="2">${_escapeHtml(type.description || '')}</textarea>
                </div>
            </div>
        `;

        var modal = _openModal({
            titleHtml: 'Edit Enterprise Type: ' + _escapeHtml(type.name),
            contentHtml: content,
            confirmText: 'Save Changes',
            cancelText: 'Cancel',
            onConfirm: function () {
                var nameEl = _byId(modal, 'editTypeName');
                var categoryEl = _byId(modal, 'editTypeCategory');
                if (!nameEl || !categoryEl) {
                    _showToast('Modal root unavailable', 'error');
                    return false;
                }

                var updates = {};

                var name = nameEl.value.trim();
                if (!name) {
                    _showToast('Type name is required', 'error');
                    return false;
                }
                updates.name = name;
                updates.category = categoryEl.value;

                var baseIncome = _readRequiredInt(_byId(modal, 'editTypeIncome'));
                if (baseIncome === undefined || baseIncome < 0) {
                    _showToast(
                        'Base income must be a non-negative number', 'error'
                    );
                    return false;
                }
                updates.baseIncome = baseIncome;

                var baseExpenses = _readRequiredInt(_byId(modal, 'editTypeExpenses'));
                if (baseExpenses === undefined || baseExpenses < 0) {
                    _showToast(
                        'Base expenses must be a non-negative number', 'error'
                    );
                    return false;
                }
                updates.baseExpenses = baseExpenses;

                var baseWages = _readRequiredInt(_byId(modal, 'editTypeWages'));
                if (baseWages === undefined || baseWages < 0) {
                    _showToast(
                        'Base wages must be a non-negative number', 'error'
                    );
                    return false;
                }
                updates.baseWages = baseWages;

                var baseWorkers = _readRequiredInt(_byId(modal, 'editTypeWorkers'));
                if (baseWorkers === undefined || baseWorkers < 0) {
                    _showToast(
                        'Base workers must be a non-negative number', 'error'
                    );
                    return false;
                }
                updates.baseWorkers = baseWorkers;

                var maxWorkers = _readRequiredInt(_byId(modal, 'editTypeMaxWorkers'));
                if (maxWorkers === undefined || maxWorkers < 1) {
                    _showToast('Max workers must be at least 1', 'error');
                    return false;
                }
                updates.maxWorkers = maxWorkers;

                var baseCost = _readRequiredInt(_byId(modal, 'editTypeCost'));
                if (baseCost === undefined || baseCost < 0) {
                    _showToast(
                        'Base cost must be a non-negative number', 'error'
                    );
                    return false;
                }
                updates.baseCost = baseCost;

                var descEl = _byId(modal, 'editTypeDescription');
                if (descEl) updates.description = descEl.value.trim();

                var result = ITC.updateEnterpriseType(typeId, updates);
                if (!result.success) {
                    _showToast('Failed to update type: ' + result.reason, 'error');
                    return false;
                }

                if (!_persistTypesOrToastError()) return false;

                _showToast('Type updated', 'success');
                _closeTopModal();
                if (onSuccess) onSuccess(result.type);
                return true;
            }
        });
    }

    // =========================================================================
    // 10. ENTERPRISE LIST MODAL
    // =========================================================================

    function openEnterpriseListModal(onSelect) {
        var enterprises = IQ.getAllEnterprises();
        if (enterprises.length === 0) {
            _showToast('No enterprises found', 'info');
            return;
        }

        var summaries = [];
        for (var i = 0; i < enterprises.length; i++) {
            var s = IQ.getEnterpriseSummary(enterprises[i].id);
            if (s) summaries.push(s);
        }
        var rows = IVM.buildListRows(summaries);

        var rowsHtml = '';
        for (var j = 0; j < rows.length; j++) {
            var r = rows[j];
            rowsHtml += '<div class="enterprise-row ' + _escapeHtml(r.statusClass) +
                '" data-enterprise-id="' + _escapeHtml(r.id) + '">' +
                '<span class="enterprise-row-name">' + _escapeHtml(r.name) +
                    ' (' + _escapeHtml(r.type) + ')</span>' +
                '<span class="enterprise-row-meta">' +
                    '<span class="' + _escapeHtml(r.profitClass) + '">' +
                        _escapeHtml(r.profitLabel) + '</span>' +
                    '<span>' + _escapeHtml(r.workersLabel) + '</span>' +
                '</span>' +
            '</div>';
        }

        var content = '<div style="padding: 8px; max-height: 400px; overflow-y: auto;" id="enterpriseListContainer">' +
            rowsHtml + '</div>';

        var modal = _openModal({
            titleHtml: 'Enterprises',
            contentHtml: content,
            confirmText: 'Close',
            cancelText: '',
            onConfirm: function () { /* Close is the only action. */ }
        });

        _afterRender(modal, function (handle) {
            var container = _byId(handle, 'enterpriseListContainer');
            if (!container) return;

            container.addEventListener('click', function (event) {
                var row = event.target.closest('[data-enterprise-id]');
                if (!row) return;
                var id = row.dataset.enterpriseId;
                _closeThen(function () {
                    if (onSelect) {
                        onSelect(id);
                    } else {
                        openEnterpriseDetailsModal(id);
                    }
                });
            });
        });
    }

    // =========================================================================
    // 11. EXPORTS
    // =========================================================================

    window.IndustryModals = Object.freeze({
        openCreateEnterpriseModal: openCreateEnterpriseModal,
        openEditEnterpriseModal: openEditEnterpriseModal,
        openEnterpriseDetailsModal: openEnterpriseDetailsModal,
        openManageWorkersModal: openManageWorkersModal,
        openManageEnterpriseTypesModal: openManageEnterpriseTypesModal,
        openCreateEnterpriseTypeModal: openCreateEnterpriseTypeModal,
        openEditEnterpriseTypeModal: openEditEnterpriseTypeModal,
        openEnterpriseListModal: openEnterpriseListModal
    });

    // Legacy global aliases (kept during migration)
    window.openCreateEnterpriseModal = openCreateEnterpriseModal;
    window.openEditEnterpriseModal = openEditEnterpriseModal;
    window.openEnterpriseDetailsModal = openEnterpriseDetailsModal;
    window.openManageWorkersModal = openManageWorkersModal;
    window.openManageEnterpriseTypesModal = openManageEnterpriseTypesModal;
    window.openCreateEnterpriseTypeModal = openCreateEnterpriseTypeModal;
    window.openEditEnterpriseTypeModal = openEditEnterpriseTypeModal;
    window.openEnterpriseListModal = openEnterpriseListModal;

    if (typeof module !== 'undefined' && module.exports) {
        module.exports = window.IndustryModals;
    }
})();
