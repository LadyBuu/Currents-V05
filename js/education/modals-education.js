/**
 * =============================================================================
 * STILL WATERS - EDUCATION MODALS (modals-education.js)
 * =============================================================================
 *
 * LOCATION: js/education/modals-education.js
 *
 * UI modals for education management. Reads via EducationQueries, writes via
 * EducationCommands, persists once per successful mutation batch, surfaces
 * command results to the user. No state, no policy, no toasts from Commands.
 *
 * CONTRACT
 *
 *   - Every modal reads via EducationQueries.
 *   - Every modal writes via EducationCommands and checks .success.
 *   - Every successful mutation batch calls EducationCommands.persist()
 *     once via _persistAndWarn; a persist failure produces a warning
 *     toast but does not roll back the in-memory write (the debounced
 *     save will retry).
 *   - Failures surface .reason via _showToast.
 *   - No direct EducationState access.
 *   - No layout that polls or stashes state on window.
 *
 * MODAL LIFECYCLE
 *
 *   Every modal uses onMount to bind its post-open handlers, and does NOT
 *   use setTimeout or module-level "already open" flags. The modal stack
 *   in modals-core.js enforces single-instance semantics.
 *
 * CLOSING ON SUCCESS (IMPORTANT)
 *
 *   Every onConfirm success path in this file does three things, in
 *   order:
 *
 *     1. Persist (_persistAndWarn(...)).
 *     2. Call _closeTopModal().
 *     3. Call onSuccess(...) if the caller supplied one.
 *     4. return true.
 *
 *   The explicit _closeTopModal() is deliberate. modals-core.js's
 *   contract says onConfirm returning false keeps the modal open and
 *   anything else closes it, but in practice a modal that returns
 *   undefined on the success path can be left open if the persistence
 *   toast or the onSuccess callback triggers a re-render that races
 *   the close decision. Calling closeTopModal explicitly makes the
 *   close deterministic and independent of that race. modals-
 *   apprenticeship.js uses the same pattern.
 *
 *   The trailing `return true;` follows modals-core.js's contract
 *   unambiguously — a truthy return means "close", a falsy return
 *   means "stay open". Prior revisions returned undefined on the
 *   success path (because the onSuccess call was the last statement),
 *   which is truthy-adjacent but not what the contract asks for.
 *
 * CROSS-DOMAIN
 *
 *   Role skill progression, character education fields, household
 *   wealth, and settlement wealth are written by the respective
 *   domains. The modals do not touch them directly; the commands do,
 *   and the modals only consume command results.
 *
 * DEPENDENCIES
 *
 *   - modals-core.js          (openModal, closeTopModal, confirmDialog)
 *   - formatting.js           (escapeHtml)
 *   - ui.js                   (_showToast / showToast)
 *   - icons.js                (Icons)
 *   - education-constants.js  (INSTITUTION_TYPES, SUBJECTS, ...)
 *   - education-queries.js    (EducationQueries)
 *   - education-commands.js   (EducationCommands)
 *   - accessors.js            (getPlaces, getCharacters, getCharacterById)
 *   - time.js                 (getCurrentYear, calculateAge)
 *   - role-state.js           (optional; for role name resolution)
 *   - religion-state.js       (optional; for religion name resolution)
 *   - selectors/modals-char-selector.js (optional; owner picker)
 *   - households/modals-household-selector.js (optional; owner picker)
 *
 * ICON POLICY: SVG from icons.js. No emojis.
 *
 * =============================================================================
 * REFACTOR HISTORY:
 *   Current revision:
 *     - Every onConfirm success path calls _closeTopModal() explicitly
 *       and returns true. Prior revisions returned undefined (via the
 *       last statement being the onSuccess call), which could leave
 *       the modal open if a persistence toast or the onSuccess
 *       callback triggered a race with the close decision. See
 *       CLOSING ON SUCCESS in the header.
 *     - No other behavioural change.
 * =============================================================================
 */

(function() {
    'use strict';

    // =========================================================================
    // 0. DEPENDENCY HELPERS
    // =========================================================================

    function _queries() {
        if (typeof window.EducationQueries === 'undefined') {
            throw new Error('modals-education.js requires EducationQueries');
        }
        return window.EducationQueries;
    }

    function _commands() {
        if (typeof window.EducationCommands === 'undefined') {
            throw new Error('modals-education.js requires EducationCommands');
        }
        return window.EducationCommands;
    }

    function _openModal(options) {
        if (typeof window.openModal === 'function') return window.openModal(options);
        throw new Error('modals-education.js requires openModal (modals-core.js)');
    }

    function _closeTopModal() {
        if (typeof window.closeTopModal === 'function') {
            window.closeTopModal();
        }
    }

    function _confirmDialog(message, title, onConfirm) {
        if (typeof window.confirmDialog === 'function') {
            return window.confirmDialog(message, title, onConfirm);
        }
        if (window.confirm(message)) {
            if (onConfirm) onConfirm();
        }
    }

    function _escapeHtml(str) {
        if (typeof window.escapeHtml === 'function') return window.escapeHtml(str);
        if (!str) return '';
        return String(str)
            .replace(/&/g, '&amp;')
            .replace(/</g, '&lt;')
            .replace(/>/g, '&gt;')
            .replace(/"/g, '&quot;')
            .replace(/'/g, '&#39;');
    }

    function _showToast(message, type) {
        if (typeof window._showToast === 'function') {
            window._showToast(message, type);
        } else if (typeof window.showToast === 'function') {
            window.showToast(message, type);
        }
    }

    function _getIcon(name) {
        if (window.Icons && typeof window.Icons[name] === 'string') {
            return window.Icons[name];
        }
        return '';
    }

    function _getCurrentYear() {
        if (typeof window.getCurrentYear !== 'function') {
            throw new Error('modals-education.js requires getCurrentYear (time.js)');
        }
        return window.getCurrentYear();
    }

    function _isValidWorldYear(year) {
        return Number.isInteger(year) &&
            (typeof window.isValidYear === 'function'
                ? window.isValidYear(year) === true
                : year >= -10000 && year <= 9999);
    }

    function _getPlaces() {
        if (typeof window.getPlaces !== 'function') {
            throw new Error('modals-education.js requires getPlaces (accessors.js)');
        }
        return window.getPlaces();
    }

    function _getCharacterById(id) {
        if (typeof window.getCharacterById !== 'function') return null;
        return window.getCharacterById(id);
    }

    function _getCharacters() {
        if (typeof window.getCharacters !== 'function') return [];
        return window.getCharacters();
    }

    function _calculateAge(birthYear) {
        if (typeof window.calculateAge !== 'function') return null;
        return window.calculateAge(birthYear, false, null);
    }

    function _getRoleById(roleId) {
        if (typeof window.RoleState !== 'undefined' &&
            typeof window.RoleState.getRole === 'function') {
            return window.RoleState.getRole(roleId);
        }
        if (typeof window.getRoleById === 'function') {
            return window.getRoleById(roleId);
        }
        return null;
    }

    function _getAllRoles() {
        if (typeof window.RoleState !== 'undefined' &&
            typeof window.RoleState.getAllRoles === 'function') {
            return window.RoleState.getAllRoles();
        }
        if (typeof window.getRoles === 'function') return window.getRoles();
        return [];
    }

    function _getReligionById(religionId) {
        if (typeof window.ReligionState !== 'undefined' &&
            typeof window.ReligionState.getReligion === 'function') {
            return window.ReligionState.getReligion(religionId);
        }
        return null;
    }

    function _getAllReligions() {
        if (typeof window.ReligionState !== 'undefined' &&
            typeof window.ReligionState.getAllReligions === 'function') {
            return window.ReligionState.getAllReligions();
        }
        return [];
    }

    function _openCharacterSelector(title, onSelect, options) {
        options = options || {};
        if (typeof window.openCharacterSelector === 'function') {
            return window.openCharacterSelector({
                title: title,
                targetId: options.targetId || null,
                onSelect: onSelect,
                filters: {
                    gender: options.gender || 'all',
                    status: options.status || 'all',
                    showDeceased: options.showDeceased === true,
                    location: options.locationFilter || 'all'
                },
                allowedIds: Array.isArray(options.allowedIds) ? options.allowedIds : undefined
            });
        }
        _showToast('Character selector not available', 'error');
        return null;
    }

    function _openHouseholdSelector(title, onSelect) {
        if (typeof window.openHouseholdSelector === 'function') {
            return window.openHouseholdSelector({
                title: title,
                targetId: null,
                onSelect: onSelect
            });
        }
        _showToast('Household selector not available', 'error');
        return null;
    }

    function _institutionTypes() {
        var TYPES = window.INSTITUTION_TYPES;
        if (!TYPES) throw new Error('modals-education.js requires INSTITUTION_TYPES');
        return TYPES;
    }

    function _subjectsById() {
        var S = window.SUBJECTS_BY_ID;
        if (!S) throw new Error('modals-education.js requires SUBJECTS_BY_ID');
        return S;
    }

    function _subjects() {
        var S = window.SUBJECTS;
        if (!S) throw new Error('modals-education.js requires SUBJECTS');
        return S;
    }

    function _roleCategories() {
        return window.ROLE_CATEGORIES || {};
    }

    // =========================================================================
    // 1. PERSISTENCE HELPER
    // =========================================================================

    function _persistAndWarn(successMessage) {
        var ok = _commands().persist();
        if (ok === false) {
            _showToast(
                'Change saved in memory, but disk save failed. It will retry.',
                'warning'
            );
            return false;
        }
        if (successMessage) {
            _showToast(successMessage, 'success');
        }
        return true;
    }

    // =========================================================================
    // 2. SHARED BUILDERS
    // =========================================================================

    function _buildTypeOptions(selectedId) {
        var types = _institutionTypes();
        var html = '';
        for (var k in types) {
            if (!Object.prototype.hasOwnProperty.call(types, k)) continue;
            var t = types[k];
            var selected = (t.id === selectedId) ? ' selected' : '';
            html += '<option value="' + _escapeHtml(t.id) + '"' + selected + '>' +
                _escapeHtml(t.name) + '</option>';
        }
        return html;
    }

    function _placePath(selectedId) {
        if (!selectedId) return [];
        var selected = _getPlaceByIdSafe(selectedId);
        if (!selected) return [];
        if (typeof window.getParentChain === 'function') {
            try {
                var chain = window.getParentChain(selected);
                if (Array.isArray(chain)) return chain.map(function (place) { return place.id; });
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

    function _getPlaceByIdSafe(id) {
        if (typeof window.getPlaceById === 'function') return window.getPlaceById(id);
        var places = _getPlaces();
        for (var i = 0; i < places.length; i++) if (places[i] && places[i].id === id) return places[i];
        return null;
    }

    function _placeChildren(parentId) {
        var places = _getPlaces(), children = [];
        for (var i = 0; i < places.length; i++) {
            var place = places[i];
            if (!place) continue;
            if (parentId ? place.parentId === parentId : !place.parentId) children.push(place);
        }
        children.sort(function (a, b) {
            return String(a.displayName || a.name || '').localeCompare(String(b.displayName || b.name || ''));
        });
        return children;
    }

    function _renderPlaceCascadeLevels(path) {
        var html = '', parentId = null, level = 0;
        while (true) {
            var children = _placeChildren(parentId);
            if (!children.length) break;
            var selected = path[level] || '';
            var typeLabel = children[0].typeId && typeof window.getLocationTypeLabel === 'function'
                ? window.getLocationTypeLabel(children[0].typeId) : '';
            var label = typeLabel || (level === 0 ? 'Country' : 'Location');
            html += '<label class="modal-field-label">' + _escapeHtml(label) + '</label>' +
                '<select class="modal-field education-location-level" data-location-level="' + level + '">' +
                '<option value="">Select ' + _escapeHtml(label.toLowerCase()) + '…</option>';
            for (var i = 0; i < children.length; i++) {
                var place = children[i];
                html += '<option value="' + _escapeHtml(place.id) + '"' +
                    (place.id === selected ? ' selected' : '') + '>' +
                    _escapeHtml(place.displayName || place.name || place.id) + '</option>';
            }
            html += '</select>';
            if (!selected) break;
            parentId = selected;
            level++;
        }
        return html || '<div class="text-muted text-2xs">No locations available.</div>';
    }

    function _buildPlaceCascade(selectedId, prefix) {
        return '<div id="' + prefix + 'Cascade" class="education-location-cascade">' +
            _renderPlaceCascadeLevels(_placePath(selectedId)) + '</div>';
    }

    function _mountPlaceCascade(modalEl, prefix, selectedId) {
        var wrapper = modalEl.querySelector('#' + prefix + 'Cascade');
        if (!wrapper) return;
        var path = _placePath(selectedId);
        function render() { wrapper.innerHTML = _renderPlaceCascadeLevels(path); }
        wrapper.addEventListener('change', function (event) {
            var select = event.target;
            if (!select || !select.classList.contains('education-location-level')) return;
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
        var selects = wrapper.querySelectorAll('.education-location-level'), selected = '';
        for (var i = 0; i < selects.length; i++) {
            if (!selects[i].value) break;
            selected = selects[i].value;
        }
        return selected;
    }

    function _buildReligionOptions(selectedId) {
        var religions = _getAllReligions();
        var html = '<option value="">None</option>';
        for (var i = 0; i < religions.length; i++) {
            var sel = (religions[i].id === selectedId) ? ' selected' : '';
            html += '<option value="' + _escapeHtml(religions[i].id) + '"' + sel + '>' +
                _escapeHtml(religions[i].name) + '</option>';
        }
        return html;
    }

    function _readInput(id) {
        var el = document.getElementById(id);
        return el ? el.value : '';
    }

    function _readChecked(id) {
        var el = document.getElementById(id);
        return el ? el.checked === true : false;
    }

    function _readNumber(id, fallback) {
        var raw = _readInput(id);
        if (raw === '') return fallback;
        var n = Number(raw);
        return Number.isFinite(n) ? n : fallback;
    }

    // =========================================================================
    // 3. CREATE INSTITUTION MODAL
    // =========================================================================

    function openCreateInstitutionModal(onSuccess, defaultData) {
        defaultData = defaultData || {};

        var currentYear = _getCurrentYear();
        var types = _institutionTypes();
        var firstTypeId = Object.keys(types)[0] || 'town_school';
        var hasReligions = _getAllReligions().length > 0;

        // Callers such as the Household Holdings tab pre-fill the ownership.
        var ownerState = {
            id: defaultData.ownerId || null,
            type: defaultData.ownerType || 'character'
        };
        var ownershipDefault = defaultData.ownershipType || 'public';
        function selectedIf(value) {
            return ownershipDefault === value ? ' selected' : '';
        }
        function checkedIf(value) {
            return ownerState.type === value ? ' checked' : '';
        }

        var content =
            '<div class="education-scroll-list">' +

            '<div class="form-group modal-mb-12">' +
            '<label class="modal-field-label">Name *</label>' +
            '<input type="text" id="createInstName" value="' +
            _escapeHtml(defaultData.name || '') +
            '" placeholder="e.g., Oxford Academy" autofocus class="modal-field">' +
            '</div>' +

            '<div class="form-group modal-mb-12">' +
            '<label class="modal-field-label">Type *</label>' +
            '<select id="createInstType" class="modal-field">' +
            _buildTypeOptions(defaultData.typeId || firstTypeId) +
            '</select>' +
            '<small id="createInstTypeHint" class="text-muted text-2xs"></small>' +
            '</div>' +

            '<div class="form-group modal-mb-12">' +
            '<label class="modal-field-label">Location *</label>' +
            _buildPlaceCascade(defaultData.locationId, 'createInstLocation') +
            '</div>' +

            '<div class="form-group modal-mb-12">' +
            '<label class="modal-field-label">Ownership</label>' +
            '<select id="createInstOwnership" class="modal-field">' +
            '<option value="public"' + selectedIf('public') + '>Public (Free)</option>' +
            '<option value="private"' + selectedIf('private') + '>Private (Tuition)</option>' +
            (hasReligions ? '<option value="religious">Religious</option>' : '') +
            '</select>' +
            '</div>' +

            '<div id="createInstReligionSection" style="display:none;margin-bottom:12px;padding:8px;background:var(--bg3);border-radius:6px;">' +
            '<label class="education-field-label">Religion</label>' +
            '<select id="createInstReligion" style="width:100%;padding:6px;background:var(--bg);border:1px solid var(--border);border-radius:4px;font-size:0.7rem;color:var(--text);">' +
            _buildReligionOptions(null) +
            '</select>' +
            '</div>' +

            '<div id="createInstOwnerSection" style="display:none;margin-bottom:12px;padding:8px;background:var(--bg3);border-radius:6px;">' +
            '<div class="education-action-row">' +
            '<label class="education-inline-control">' +
            '<input type="radio" name="createInstOwnerType" value="character"' + checkedIf('character') + '> Character</label>' +
            '<label class="education-inline-control">' +
            '<input type="radio" name="createInstOwnerType" value="household"' + checkedIf('household') + '> Household</label>' +
            '</div>' +
            '<div class="education-action-row">' +
            '<input type="text" id="createInstOwnerName" value="' + _escapeHtml(defaultData.ownerName || '') + '" placeholder="Select owner..." readonly style="flex:1;padding:6px;background:var(--bg);border:1px solid var(--border);border-radius:4px;font-size:0.7rem;color:var(--text);cursor:pointer;">' +
            '<button type="button" id="createInstSelectOwnerBtn" class="btn" class="education-button-compact">Select</button>' +
            '<button type="button" id="createInstClearOwnerBtn" class="btn" class="education-button-compact">Clear</button>' +
            '</div>' +
            '<small class="text-muted text-2xs">Owner optional. If assigned, school profit is paid to the owner household.</small>' +
            '</div>' +

            '<div class="form-group modal-mb-12">' +
            '<label class="modal-field-label">Description</label>' +
            '<textarea id="createInstDescription" rows="2" class="modal-field">' +
            _escapeHtml(defaultData.description || '') + '</textarea>' +
            '</div>' +

            '</div>';

        _openModal({
            titleHtml: _getIcon('GEAR') + ' Create Educational Institution',
            contentHtml: content,
            confirmText: 'Create',
            cancelText: 'Cancel',
            onMount: function(modalEl) {
                var typeSel = modalEl.querySelector('#createInstType');
                var typeHint = modalEl.querySelector('#createInstTypeHint');
                var ownershipSel = modalEl.querySelector('#createInstOwnership');
                var religionSection = modalEl.querySelector('#createInstReligionSection');
                var ownerSection = modalEl.querySelector('#createInstOwnerSection');

                function updateTypeHint() {
                    var typesNow = _institutionTypes();
                    for (var kk in typesNow) {
                        if (!Object.prototype.hasOwnProperty.call(typesNow, kk)) continue;
                        if (typesNow[kk].id === typeSel.value) {
                            var tt = typesNow[kk];
                            typeHint.textContent =
                                'Capacity: ' + tt.maxStudents +
                                ' · Min pop: ' + tt.minPopulation +
                                ' · Tuition base: ' + tt.baseTuition +
                                ' · Reputation: ' + tt.baseReputation;
                            return;
                        }
                    }
                    typeHint.textContent = '';
                }

                function updateOwnershipSections() {
                    var v = ownershipSel.value;
                    religionSection.style.display =
                        (v === 'religious') ? 'block' : 'none';
                    ownerSection.style.display =
                        (v === 'private') ? 'block' : 'none';
                }

                typeSel.addEventListener('change', updateTypeHint);
                ownershipSel.addEventListener('change', updateOwnershipSections);
                updateTypeHint();
                updateOwnershipSections();

                _mountPlaceCascade(modalEl, 'createInstLocation', defaultData.locationId);
                var ownerNameInput = modalEl.querySelector('#createInstOwnerName');
                var selectBtn = modalEl.querySelector('#createInstSelectOwnerBtn');
                var clearBtn = modalEl.querySelector('#createInstClearOwnerBtn');

                selectBtn.addEventListener('click', function() {
                    var choice = modalEl.querySelector(
                        'input[name="createInstOwnerType"]:checked'
                    );
                    var type = choice ? choice.value : 'character';
                    if (type === 'character') {
                        _openCharacterSelector('Select Owner', function(character) {
                            if (!character) return;
                            ownerState.id = character.id;
                            ownerState.type = 'character';
                            ownerNameInput.value = character.name +
                                (character.surname ? ' ' + character.surname : '');
                        });
                    } else {
                        _openHouseholdSelector('Select Owner', function(household) {
                            if (!household) return;
                            ownerState.id = household.id;
                            ownerState.type = 'household';
                            ownerNameInput.value = household.name;
                        });
                    }
                });

                clearBtn.addEventListener('click', function() {
                    ownerState.id = null;
                    ownerState.type = 'character';
                    ownerNameInput.value = '';
                });
            },
            onConfirm: function(modalEl) {
                var name = modalEl.querySelector('#createInstName').value.trim();
                var typeId = modalEl.querySelector('#createInstType').value;
                var locationId = _readPlaceCascade(modalEl, 'createInstLocation');
                var ownership = modalEl.querySelector('#createInstOwnership').value;
                var description = modalEl.querySelector('#createInstDescription').value.trim();

                var religionId = null;
                if (ownership === 'religious') {
                    religionId = modalEl.querySelector('#createInstReligion').value || null;
                    if (!religionId) {
                        _showToast('Please select a religion', 'error');
                        return false;
                    }
                }

                var ownerId = null;
                var ownerType = null;
                if (ownership === 'private' && ownerState.id) {
                    ownerId = ownerState.id;
                    ownerType = ownerState.type;
                }

                if (!name) {
                    _showToast('Name is required', 'error');
                    return false;
                }
                if (!locationId) {
                    _showToast('Location is required', 'error');
                    return false;
                }

                var result = _commands().createInstitution({
                    name: name,
                    typeId: typeId,
                    locationId: locationId,
                    ownershipType: ownership,
                    description: description,
                    foundedYear: currentYear,
                    religionId: religionId,
                    ownerId: ownerId,
                    ownerType: ownerType
                });
                if (!result.success) {
                    _showToast(result.reason || 'Failed to create institution', 'error');
                    return false;
                }

                _persistAndWarn('Institution created: ' + name);
                _closeTopModal();
                if (typeof onSuccess === 'function') onSuccess(result.institutionId);
                return true;
            }
        });
    }

    // =========================================================================
    // 4. EDIT INSTITUTION MODAL
    // =========================================================================

    function openEditInstitutionModal(institutionId, onSuccess) {
        var details = _queries().getInstitutionDetails(institutionId);
        if (!details) {
            _showToast('Institution not found', 'error');
            return;
        }

        var s = details.summary;
        var ownerState = { id: s.ownerId || null, type: s.ownerType || 'character' };
        var currentTuition = Number(s.tuitionPerYear || s.baseTuition || 0);
        var customTuition = s.customTuition === null || s.customTuition === undefined
            ? '' : String(s.customTuition);
        var hasReligions = _getAllReligions().length > 0;

        var content =
            '<div class="education-scroll-list">' +
            '<div style="margin-bottom:12px;padding:8px;background:var(--bg2);border-radius:6px;font-size:0.6rem;color:var(--dim);">' +
            'Editing <strong>' + _escapeHtml(s.name) + '</strong>' +
            '</div>' +

            '<div class="form-group modal-mb-12">' +
            '<label class="modal-field-label">Name *</label>' +
            '<input type="text" id="editInstName" value="' +
            _escapeHtml(s.name) +
            '" class="modal-field">' +
            '</div>' +

            '<div class="form-group modal-mb-12">' +
            '<label class="modal-field-label">Type</label>' +
            '<select id="editInstType" class="modal-field">' +
            _buildTypeOptions(s.type) +
            '</select>' +
            '</div>' +

            '<div class="form-group modal-mb-12">' +
            '<label class="modal-field-label">Location</label>' +
            _buildPlaceCascade(s.locationId, 'editInstLocation') +
            '</div>' +

            '<div class="form-group modal-mb-12">' +
            '<label class="modal-field-label">Description</label>' +
            '<textarea id="editInstDescription" rows="2" class="modal-field">' +
            _escapeHtml(details.description || '') + '</textarea>' +
            '</div>' +

            '<div class="form-group modal-mb-12">' +
            '<label class="modal-field-label">Max Students</label>' +
            '<input type="number" id="editInstMaxStudents" value="' +
            s.maxStudents +
            '" min="1" max="5000" class="modal-field">' +
            '</div>' +

            '<section class="education-edit-section">' +
            '<div class="education-edit-section-title">Ownership and funding</div>' +
            '<label class="modal-field-label">Ownership type' +
            '<select id="editInstOwnership" class="modal-field">' +
            '<option value="public"' + (s.ownershipType === 'public' ? ' selected' : '') + '>Public · free tuition</option>' +
            '<option value="private"' + (s.ownershipType === 'private' ? ' selected' : '') + '>Private · tuition</option>' +
            (hasReligions ? '<option value="religious"' + (s.ownershipType === 'religious' ? ' selected' : '') + '>Religious</option>' : '') +
            '</select></label>' +
            '<div id="editInstOwnerSection" style="' + (s.ownershipType === 'private' ? '' : 'display:none;') + '">' +
            '<div class="education-action-row">' +
            '<label class="education-inline-control"><input type="radio" name="editInstOwnerType" value="character"' + (ownerState.type === 'character' ? ' checked' : '') + '> Character</label>' +
            '<label class="education-inline-control"><input type="radio" name="editInstOwnerType" value="household"' + (ownerState.type === 'household' ? ' checked' : '') + '> Household</label>' +
            '</div>' +
            '<div class="education-action-row">' +
            '<input id="editInstOwnerName" class="modal-field" value="' + _escapeHtml(s.ownerName || '') + '" readonly placeholder="No owner selected">' +
            '<button type="button" class="btn education-button-compact" id="editInstSelectOwner">Select owner</button>' +
            '<button type="button" class="btn education-button-compact" id="editInstClearOwner">Clear</button>' +
            '</div><small class="text-muted text-2xs">Owner optional. Without one, profit remains with the institution.</small></div>' +
            '<div id="editInstReligionSection" style="' + (s.ownershipType === 'religious' ? '' : 'display:none;') + '">' +
            '<label class="modal-field-label">Religion<select id="editInstReligion" class="modal-field">' + _buildReligionOptions(s.religionId) + '</select></label>' +
            '</div>' +
            '<div class="education-edit-grid">' +
            '<label class="modal-field-label">Base tuition (G/year)<input type="number" id="editInstTuitionBase" class="modal-field" min="0" max="200" value="' + currentTuition + '"></label>' +
            '<label class="modal-field-label">Manual tuition override<input type="number" id="editInstTuitionOverride" class="modal-field" min="0" max="200" value="' + customTuition + '" placeholder="Calculated rate"></label>' +
            '</div>' +
            '<label class="education-inline-control"><input type="checkbox" id="editInstTuitionWaive"' + (s.waiveTuition ? ' checked' : '') + '> Waive tuition for all students</label>' +
            '<label class="modal-field-label">Tuition change reason<input type="text" id="editInstTuitionReason" class="modal-field" placeholder="e.g. Annual review"></label>' +
            '</section>' +

            '</div>';

        _openModal({
            titleHtml: _getIcon('EDIT') + ' Edit Institution: ' + _escapeHtml(s.name),
            contentHtml: content,
            confirmText: 'Save',
            cancelText: 'Cancel',
            onMount: function(modalEl) {
                var ownership = modalEl.querySelector('#editInstOwnership');
                var ownerSection = modalEl.querySelector('#editInstOwnerSection');
                var religionSection = modalEl.querySelector('#editInstReligionSection');
                function refreshOwnershipFields() {
                    ownerSection.style.display = ownership.value === 'private' ? 'block' : 'none';
                    religionSection.style.display = ownership.value === 'religious' ? 'block' : 'none';
                }
                ownership.addEventListener('change', refreshOwnershipFields);
                _mountPlaceCascade(modalEl, 'editInstLocation', s.locationId);
                var ownerTypeRadios = modalEl.querySelectorAll('input[name="editInstOwnerType"]');
                for (var ownerRadioIndex = 0; ownerRadioIndex < ownerTypeRadios.length; ownerRadioIndex++) {
                    ownerTypeRadios[ownerRadioIndex].addEventListener('change', function() {
                        ownerState.id = null;
                        modalEl.querySelector('#editInstOwnerName').value = '';
                    });
                }
                var selectOwner = modalEl.querySelector('#editInstSelectOwner');
                var clearOwner = modalEl.querySelector('#editInstClearOwner');
                if (clearOwner) clearOwner.addEventListener('click', function() {
                    ownerState.id = null;
                    ownerState.type = null;
                    modalEl.querySelector('#editInstOwnerName').value = '';
                });
                selectOwner.addEventListener('click', function() {
                    var selectedType = modalEl.querySelector('input[name="editInstOwnerType"]:checked');
                    ownerState.type = selectedType ? selectedType.value : 'character';
                    if (ownerState.type === 'character') {
                        _openCharacterSelector('Select Institution Owner', function(character) {
                            if (!character) return;
                            ownerState.id = character.id;
                            modalEl.querySelector('#editInstOwnerName').value =
                                character.name + (character.surname ? ' ' + character.surname : '');
                        });
                    } else {
                        _openHouseholdSelector('Select Institution Owner', function(household) {
                            if (!household) return;
                            ownerState.id = household.id;
                            modalEl.querySelector('#editInstOwnerName').value = household.name;
                        });
                    }
                });
            },
            onConfirm: function(modalEl) {
                var name = modalEl.querySelector('#editInstName').value.trim();
                var type = modalEl.querySelector('#editInstType').value;
                var locationId = _readPlaceCascade(modalEl, 'editInstLocation') || null;
                var description = modalEl.querySelector('#editInstDescription').value.trim();
                var maxStudents = parseInt(
                    modalEl.querySelector('#editInstMaxStudents').value, 10
                );

                if (!name) {
                    _showToast('Name is required', 'error');
                    return false;
                }
                if (isNaN(maxStudents) || maxStudents < 1) {
                    _showToast('Invalid capacity', 'error');
                    return false;
                }

                var ownership = modalEl.querySelector('#editInstOwnership').value;
                var ownerId = null;
                var ownerType = null;
                var religionId = null;
                if (ownership === 'private') {
                    var selectedOwnerType = modalEl.querySelector('input[name="editInstOwnerType"]:checked');
                    ownerType = ownerState.id
                        ? (selectedOwnerType ? selectedOwnerType.value : ownerState.type)
                        : null;
                    ownerId = ownerState.id || null;
                } else if (ownership === 'religious') {
                    religionId = modalEl.querySelector('#editInstReligion').value || null;
                    if (!religionId) {
                        _showToast('Select a religion for this institution', 'error');
                        return false;
                    }
                }
                var tuitionBase = Number(modalEl.querySelector('#editInstTuitionBase').value);
                var tuitionOverrideText = modalEl.querySelector('#editInstTuitionOverride').value;
                var tuitionOverride = tuitionOverrideText === '' ? null : Number(tuitionOverrideText);
                if (!Number.isFinite(tuitionBase) || tuitionBase < 0 || tuitionBase > 200 ||
                    (tuitionOverride !== null && (!Number.isFinite(tuitionOverride) || tuitionOverride < 0 || tuitionOverride > 200))) {
                    _showToast('Tuition must be between 0 and 200 G per year', 'error');
                    return false;
                }
                var tuitionReason = modalEl.querySelector('#editInstTuitionReason').value.trim() || 'Institution settings updated';
                var result = _commands().updateInstitution(institutionId, {
                    name: name,
                    type: type,
                    locationId: locationId,
                    description: description,
                    maxStudents: maxStudents,
                    tuitionPerYear: tuitionBase,
                    tuitionReason: tuitionReason
                });
                if (!result.success) {
                    _showToast(result.reason || 'Failed to update', 'error');
                    return false;
                }
                var ownershipResult = _commands().setSchoolOwnership(
                    institutionId, ownership, ownerId || religionId, ownerType || (ownership === 'religious' ? 'religion' : null)
                );
                if (!ownershipResult.success) {
                    _showToast(ownershipResult.reason || 'Failed to update ownership', 'error');
                    return false;
                }
                if (ownership !== 'public') {
                    var overrideResult = _commands().updateTuition(institutionId, tuitionOverride, tuitionReason);
                    if (!overrideResult.success) {
                        _showToast(overrideResult.reason || 'Failed to update tuition', 'error');
                        return false;
                    }
                    var waiverResult = _commands().updateTuitionWaiver(
                        institutionId, modalEl.querySelector('#editInstTuitionWaive').checked, tuitionReason
                    );
                    if (!waiverResult.success) {
                        _showToast(waiverResult.reason || 'Failed to update tuition waiver', 'error');
                        return false;
                    }
                }

                _persistAndWarn('Institution updated');
                _closeTopModal();
                if (typeof onSuccess === 'function') onSuccess();
                return true;
            }
        });
    }

    // =========================================================================
    // 5. INSTITUTION DETAILS MODAL
    // =========================================================================

    function openInstitutionDetailsModal(institutionId, onSuccess) {
        var details = _queries().getInstitutionDetails(institutionId);
        if (!details) {
            _showToast('Institution not found', 'error');
            return;
        }

        var s = details.summary;

        var curriculumHtml = '';
        if (details.curriculum.length === 0) {
            curriculumHtml = '<span class="education-details-muted">No curriculum</span>';
        } else {
            curriculumHtml = '<div class="education-chip-list">';
            for (var i = 0; i < details.curriculum.length; i++) {
                var item = details.curriculum[i];
                curriculumHtml += '<span class="education-curriculum-chip">' +
                    _escapeHtml(item.name) + '</span>';
            }
            curriculumHtml += '</div>';
        }

        var studentsHtml = '';
        if (details.students.length === 0) {
            studentsHtml = '<div class="education-empty-state">No students enrolled</div>';
        } else {
            studentsHtml = '<div class="education-scroll-list education-scroll-list-short">';
            for (var i = 0; i < Math.min(details.students.length, 10); i++) {
                var st = details.students[i];
                studentsHtml += '<div class="education-detail-row">' +
                    '<span>' + _escapeHtml(st.studentName || 'Unknown') + '</span>' +
                    '<span class="text-muted">' +
                    (st.age !== null ? st.age + 'y' : '?') +
                    ' · Enrolled ' +
                    (st.enrollmentYear !== null ? st.enrollmentYear : '?') +
                    '</span>' +
                    '</div>';
            }
            if (details.students.length > 10) {
                studentsHtml += '<div class="education-help-text">... and ' +
                    (details.students.length - 10) + ' more</div>';
            }
            studentsHtml += '</div>';
        }

        var teachersHtml = '';
        if (details.teachers.length === 0) {
            teachersHtml = '<div class="education-empty-state">No teachers hired</div>';
        } else {
            teachersHtml = '<div class="education-scroll-list education-scroll-list-short">';
            for (var i = 0; i < Math.min(details.teachers.length, 10); i++) {
                var t = details.teachers[i];
                teachersHtml += '<div class="education-detail-row">' +
                    '<span>' + _escapeHtml(t.teacherName || 'Unknown') +
                    ' <span style="color:var(--accent-text, var(--accent));font-size:0.5rem;">(' +
                    _escapeHtml(t.subjectName || '?') + ')</span></span>' +
                    '<span class="text-muted">' +
                    (t.hiredYear !== null ? t.hiredYear : '?') +
                    '</span>' +
                    '</div>';
            }
            if (details.teachers.length > 10) {
                teachersHtml += '<div class="education-help-text">... and ' +
                    (details.teachers.length - 10) + ' more</div>';
            }
            teachersHtml += '</div>';
        }

        var headmasterLine = details.headmaster
            ? _escapeHtml(details.headmaster.name || 'Unknown') + ' (' +
              _escapeHtml(details.headmaster.title || 'Headmaster') +
              ' since ' + (details.headmaster.startYear || '?') + ')'
            : '<span class="text-muted">None</span>';

        var degreeItems = details.degrees || [];
        var degreesHtml = '';
        if (!degreeItems.length) {
            degreesHtml = '<div class="education-empty-state">No degree programmes created</div>';
        } else {
            degreesHtml = '<div class="education-chip-list">';
            for (var degreeIndex = 0; degreeIndex < degreeItems.length; degreeIndex++) {
                var degree = degreeItems[degreeIndex];
                degreesHtml += '<span class="education-curriculum-chip">' +
                    _escapeHtml(degree.name || 'Unnamed programme') +
                    (degree.qualificationLevel ? ' · ' + _escapeHtml(degree.qualificationLevel) : '') +
                    '</span>';
            }
            degreesHtml += '</div>';
        }

        var content =
            '<div class="education-details-scroll">' +

            '<div class="education-two-column">' +
            '<section class="education-panel education-context-panel">' +
            '<div class="education-context-heading"><div><div class="education-details-heading">Institution</div>' +
            '<div class="education-details-name">' + _escapeHtml(s.name) + '</div>' +
            '<div class="text-muted text-sm">' + _escapeHtml(s.typeName || 'Unknown') + '</div>' +
            '<div class="text-muted text-sm">' + _escapeHtml(s.locationName || '') + '</div></div>' +
            '<button type="button" id="instEditBtn" class="btn primary education-button-label">Edit details</button></div>' +
            (details.description ? '<div class="education-details-description">' + _escapeHtml(details.description) + '</div>' : '') +
            '<button type="button" id="instDeleteBtn" class="btn danger education-button-label education-context-danger">Delete institution</button>' +
            '</section>' +

            '<section class="education-panel education-context-panel">' +
            '<div class="education-details-heading">Ownership</div>' +
            '<div class="education-details-name" style="font-size:0.8rem;">' + _escapeHtml(s.ownershipType || 'public') + '</div>' +
            (s.ownerName ? '<div class="education-details-muted">Owner: ' + _escapeHtml(s.ownerName) + '</div>' : '') +
            (s.religionName ? '<div class="education-details-muted">' + _escapeHtml(s.religionName) + '</div>' : '') +
            '<button type="button" id="instOwnershipBtn" class="btn education-button-label">Change ownership</button>' +
            '</section>' +
            '</div>' +

            '<div class="education-two-column">' +
            '<section class="education-panel education-context-panel">' +
            '<div class="education-details-heading">Headmaster</div>' +
            '<div class="text-md">' + headmasterLine + '</div>' +
            '<div class="education-context-actions">' +
            '<button type="button" id="instHeadmasterBtn" class="btn education-button-label">' + (details.headmaster ? 'Change headmaster' : 'Set headmaster') + '</button>' +
            (details.headmaster ? '<button type="button" id="instRetireHeadmasterBtn" class="btn education-button-label">Retire headmaster</button>' +
                '<button type="button" id="instRemoveHeadmasterBtn" class="btn danger education-button-label">Remove headmaster</button>' : '') +
            '</div></section>' +
            '<section class="education-panel education-context-panel">' +
            '<div class="education-details-heading">Statistics</div>' +
            '<div class="education-details-stat-list">' +
            '<div>' + s.currentStudentCount + ' / ' + s.maxStudents + ' students</div>' +
            '<div>' + s.teacherCount + ' teachers</div>' +
            '<div>' + s.graduateCount + ' graduates</div>' +
            '<div>' + details.curriculum.length + ' curriculum items</div>' +
            '<div>' + degreeItems.length + ' degree programmes</div>' +
            '</div></section>' +
            '</div>' +

            '<section class="education-panel education-context-panel">' +
            '<div class="education-context-heading"><div><div class="education-details-heading">Curriculum</div>' +
            '<div class="education-details-curriculum">' + curriculumHtml + '</div></div>' +
            '<button type="button" id="instCurriculumBtn" class="btn education-button-label">Edit curriculum</button></div>' +
            '</section>' +

            '<section class="education-panel education-context-panel">' +
            '<div class="education-context-heading"><div><div class="education-details-heading">Degree programmes</div>' +
            degreesHtml + '</div>' +
            '<button type="button" id="instDegreesBtn" class="btn education-button-label">Manage degrees</button></div>' +
            '</section>' +

            '<div class="education-two-column">' +
            '<section class="education-panel education-context-panel">' +
            '<div class="education-context-heading"><div><div class="education-section-label">Students (' + details.students.length + ')</div>' + studentsHtml + '</div>' +
            '<div class="education-context-actions">' +
            '<button type="button" id="instEnrollBtn" class="btn education-button-label">Enrol student</button>' +
            '<button type="button" id="instGraduateBtn" class="btn education-button-label">Graduate student</button>' +
            '</div></div></section>' +
            '<section class="education-panel education-context-panel">' +
            '<div class="education-context-heading"><div><div class="education-section-label">Teachers (' + details.teachers.length + ')</div>' + teachersHtml + '</div>' +
            '<button type="button" id="instHireBtn" class="btn education-button-label">Hire teacher</button></div>' +
            '</section>' +
            '</div>' +

            '</div>';

        var modal = _openModal({
            titleHtml: 'Institution: ' + _escapeHtml(s.name),
            contentHtml: content,
            confirmText: 'Close',
            cancelText: '',
            onMount: function(modalEl) {
                function reopenDetails() {
                    openInstitutionDetailsModal(institutionId, onSuccess);
                }

                function bind(id, fn) {
                    var el = modalEl.querySelector('#' + id);
                    if (!el) return;
                    el.addEventListener('click', function() {
                        _closeTopModal();
                        window.setTimeout(fn, 180);
                    });
                }

                bind('instEditBtn', function() {
                    openEditInstitutionModal(institutionId, reopenDetails);
                });
                bind('instCurriculumBtn', function() {
                    openEditCurriculumModal(institutionId, reopenDetails);
                });
                bind('instDegreesBtn', function() {
                    if (typeof window.openEducationDegreeManager !== 'function') {
                        _showToast('Degree programme manager is not loaded.', 'error');
                        return;
                    }
                    window.openEducationDegreeManager(institutionId);
                });
                bind('instEnrollBtn', function() {
                    openEnrollStudentModal(institutionId, reopenDetails);
                });
                bind('instHireBtn', function() {
                    openHireTeacherModal(institutionId, reopenDetails);
                });
                bind('instOwnershipBtn', function() {
                    openOwnershipManagementModal(institutionId, reopenDetails);
                });
                bind('instHeadmasterBtn', function() {
                    openSetHeadmasterModal(institutionId, reopenDetails);
                });
                bind('instRetireHeadmasterBtn', function() {
                    _confirmDialog('Record the current headmaster as retired and end their term?', 'Retire Headmaster', function() {
                        var result = _commands().endHeadmasterTerm(institutionId, _getCurrentYear(), 'Retired');
                        if (!result.success) {
                            _showToast(result.reason || 'Could not retire headmaster', 'error');
                            return;
                        }
                        _persistAndWarn('Headmaster retired');
                        reopenDetails();
                    });
                });
                bind('instRemoveHeadmasterBtn', function() {
                    _confirmDialog('Permanently remove the current headmaster appointment without adding a retirement record? Use this only to correct an erroneous appointment.', 'Remove Headmaster', function() {
                        var result = _commands().removeHeadmaster(institutionId);
                        if (!result.success) {
                            _showToast(result.reason || 'Could not remove headmaster', 'error');
                            return;
                        }
                        _persistAndWarn('Headmaster appointment removed');
                        reopenDetails();
                    });
                });
                bind('instGraduateBtn', function() {
                    openGraduateStudentModal(institutionId, reopenDetails);
                });
                bind('instDeleteBtn', function() {
                    openDeleteInstitutionModal(institutionId, function() {
                        if (typeof onSuccess === 'function') onSuccess();
                    });
                });
            },
            onConfirm: function() {
                if (typeof onSuccess === 'function') onSuccess();
                return true;
            }
        });

        return modal;
    }

    // =========================================================================
    // 6. EDIT CURRICULUM MODAL
    // =========================================================================

    function openEditCurriculumModal(institutionId, onSuccess) {
        var details = _queries().getInstitutionDetails(institutionId);
        if (!details) {
            _showToast('Institution not found', 'error');
            return;
        }

        var s = details.summary;
        var current = details.curriculum;
        var subjectsById = _subjectsById();
        var subjects = _subjects();
        var categories = _roleCategories();
        var specCat = s.specializationCategory;
        var allRoles = _getAllRoles();

        var rolePool = specCat
            ? allRoles.filter(function(r) { return r.category === specCat; })
            : allRoles;

        var checkedIds = {};
        for (var i = 0; i < current.length; i++) {
            checkedIds[current[i].id] = true;
        }

        var roleHtml = '';
        if (rolePool.length === 0) {
            roleHtml = '<div class="education-empty-state">' +
                (specCat
                    ? 'No roles in category "' + _escapeHtml(specCat) + '"'
                    : 'No roles available') +
                '</div>';
        } else {
            for (var i = 0; i < rolePool.length; i++) {
                var r = rolePool[i];
                var chk = checkedIds[r.id] ? ' checked' : '';
                roleHtml += '<label style="display:flex;align-items:center;gap:6px;padding:3px 0;cursor:pointer;font-size:0.6rem;">' +
                    '<input type="checkbox" class="curriculum-role-cb" value="' +
                    _escapeHtml(r.id) + '"' + chk + '>' +
                    _escapeHtml(r.name) +
                    (r.category
                        ? ' <span style="color:var(--dim);font-size:0.5rem;">(' +
                          _escapeHtml(r.category) + ')</span>'
                        : '') +
                    '</label>';
            }
        }

        var subjectGroups = {};
        for (var key in subjects) {
            if (!Object.prototype.hasOwnProperty.call(subjects, key)) continue;
            var sub = subjects[key];
            var cat = sub.category || 'other';
            if (!subjectGroups[cat]) subjectGroups[cat] = [];
            subjectGroups[cat].push(sub);
        }

        var subjectHtml = '';
        for (var cat in subjectGroups) {
            if (!Object.prototype.hasOwnProperty.call(subjectGroups, cat)) continue;
            var catInfo = categories[cat] || { name: cat };
            subjectHtml += '<div style="margin-bottom:8px;">';
            subjectHtml += '<div style="font-size:0.55rem;color:var(--accent-text, var(--accent));margin-bottom:4px;">' +
                _escapeHtml(catInfo.name || cat) + '</div>';
            subjectHtml += '<div class="education-chip-list">';
            for (var i = 0; i < subjectGroups[cat].length; i++) {
                var sub = subjectGroups[cat][i];
                var chk = checkedIds[sub.id] ? ' checked' : '';
                var border = checkedIds[sub.id]
                    ? 'var(--accent)'
                    : 'var(--border)';
                subjectHtml += '<label style="display:flex;align-items:center;gap:4px;cursor:pointer;font-size:0.55rem;background:var(--bg2);padding:2px 8px;border-radius:12px;border:1px solid ' +
                    border + ';">' +
                    '<input type="checkbox" class="curriculum-subject-cb" value="' +
                    _escapeHtml(sub.id) + '"' + chk + '>' +
                    _escapeHtml(sub.name) +
                    '</label>';
            }
            subjectHtml += '</div></div>';
        }

        var custom = current.filter(function(c) {
            return c.type === 'custom' || c.isCustom;
        });
        var customHtml = '';
        for (var i = 0; i < custom.length; i++) {
            customHtml += _customSubjectChip(custom[i].name, custom[i].id);
        }
        if (!customHtml) {
            customHtml = '<span style="color:var(--dim);font-size:0.5rem;padding:4px;">No custom subjects</span>';
        }

        var specWarning = '';
        if (specCat) {
            specWarning = '<div style="padding:8px;background:rgba(200,112,64,0.15);border:1px solid var(--warn);border-radius:6px;margin-bottom:12px;font-size:0.55rem;">' +
                'This institution is specialized in <strong>' +
                _escapeHtml(specCat) +
                '</strong>. Only roles in this category can be added.</div>';
        }

        var content =
            '<div style="margin-bottom:12px;padding:12px;background:var(--bg2);border-radius:8px;">' +
            _getIcon('GEAR') + ' Editing curriculum for <strong>' +
            _escapeHtml(s.name) + '</strong>' +
            '<div class="text-muted text-sm mt-4">' +
            current.length + ' items currently</div>' +
            '</div>' +
            specWarning +

            '<div class="modal-mb-16">' +
            '<div style="font-size:0.65rem;font-weight:bold;color:var(--accent-text, var(--accent));margin-bottom:8px;">Roles (Professions)</div>' +
            '<div style="background:var(--bg);padding:10px;border-radius:6px;border:1px solid var(--border);max-height:150px;overflow-y:auto;">' +
            roleHtml + '</div></div>' +

            '<div class="modal-mb-16">' +
            '<div style="font-size:0.65rem;font-weight:bold;color:var(--accent-text, var(--accent));margin-bottom:8px;">Subjects</div>' +
            '<div style="background:var(--bg);padding:10px;border-radius:6px;border:1px solid var(--border);max-height:250px;overflow-y:auto;">' +
            subjectHtml + '</div></div>' +

            '<div class="modal-mb-16">' +
            '<div style="font-size:0.65rem;font-weight:bold;color:var(--accent-text, var(--accent));margin-bottom:8px;">Custom Subjects</div>' +
            '<div style="display:flex;gap:8px;margin-bottom:8px;">' +
            '<input type="text" id="customSubjectInput" placeholder="Custom subject name..." style="flex:1;padding:6px;background:var(--bg);border:1px solid var(--border);border-radius:4px;font-size:0.55rem;color:var(--text);">' +
            '<button type="button" id="addCustomSubjectBtn" class="btn" style="padding:4px 12px;font-size:0.5rem;">Add</button>' +
            '</div>' +
            '<div id="customSubjectsContainer" style="display:flex;flex-wrap:wrap;gap:4px;min-height:30px;padding:4px;background:var(--bg);border:1px solid var(--border);border-radius:6px;">' +
            customHtml + '</div></div>';

        _openModal({
            titleHtml: _getIcon('GEAR') + ' Edit Curriculum',
            contentHtml: content,
            confirmText: 'Save',
            cancelText: 'Cancel',
            onMount: function(modalEl) {
                var input = modalEl.querySelector('#customSubjectInput');
                var addBtn = modalEl.querySelector('#addCustomSubjectBtn');
                var container = modalEl.querySelector('#customSubjectsContainer');

                function isEmptyPlaceholder() {
                    var span = container.querySelector('span');
                    return span && span.textContent.indexOf('No custom') !== -1;
                }

                function wireRemove(chip) {
                    var removeBtn = chip.querySelector('.remove-custom-subject-btn');
                    if (!removeBtn) return;
                    removeBtn.addEventListener('click', function() {
                        chip.remove();
                        if (!container.querySelectorAll('.custom-subject-item').length) {
                            container.innerHTML =
                                '<span style="color:var(--dim);font-size:0.5rem;padding:4px;">No custom subjects</span>';
                        }
                    });
                }

                function addCustom() {
                    var name = input.value.trim();
                    if (!name) return;
                    if (isEmptyPlaceholder()) container.innerHTML = '';
                    container.insertAdjacentHTML(
                        'beforeend',
                        _customSubjectChip(name, null)
                    );
                    var lastChip = container.lastElementChild;
                    if (lastChip) wireRemove(lastChip);
                    input.value = '';
                }

                addBtn.addEventListener('click', addCustom);
                input.addEventListener('keydown', function(e) {
                    if (e.key === 'Enter') {
                        e.preventDefault();
                        addCustom();
                    }
                });

                var existing = container.querySelectorAll('.custom-subject-item');
                for (var i = 0; i < existing.length; i++) {
                    wireRemove(existing[i]);
                }
            },
            onConfirm: function(modalEl) {
                var newCurriculum = [];

                var roleBoxes = modalEl.querySelectorAll('.curriculum-role-cb:checked');
                for (var i = 0; i < roleBoxes.length; i++) {
                    var roleId = roleBoxes[i].value;
                    var role = _getRoleById(roleId);
                    if (role) {
                        newCurriculum.push({
                            type: 'role',
                            id: roleId,
                            name: role.name,
                            icon: role.icon || null,
                            baseLearnRate: 10
                        });
                    }
                }

                var subBoxes = modalEl.querySelectorAll('.curriculum-subject-cb:checked');
                for (var i = 0; i < subBoxes.length; i++) {
                    var subId = subBoxes[i].value;
                    var sub = subjectsById[subId];
                    if (sub) {
                        newCurriculum.push({
                            type: 'subject',
                            id: sub.id,
                            name: sub.name,
                            icon: sub.icon || null,
                            category: sub.category || null,
                            baseLearnRate: sub.baseLearnRate || 10
                        });
                    }
                }

                var customItems = modalEl.querySelectorAll('.custom-subject-item');
                for (var i = 0; i < customItems.length; i++) {
                    var name = customItems[i].dataset.name;
                    var existingId = customItems[i].dataset.id;
                    if (!name) continue;

                    var customId = existingId && existingId.indexOf('custom_') === 0
                        ? existingId
                        : 'custom_' + Date.now() + '_' + i;

                    newCurriculum.push({
                        type: 'custom',
                        id: customId,
                        name: name,
                        icon: null,
                        baseLearnRate: 10,
                        isCustom: true
                    });
                }

                var taughtRoles = newCurriculum
                    .filter(function(c) { return c.type === 'role'; })
                    .map(function(c) { return c.id; });

                var result = _commands().updateInstitution(institutionId, {
                    curriculum: newCurriculum,
                    taughtRoles: taughtRoles
                });
                if (!result.success) {
                    _showToast(result.reason || 'Failed to update curriculum', 'error');
                    return false;
                }

                _persistAndWarn('Curriculum updated');
                _closeTopModal();
                if (typeof onSuccess === 'function') onSuccess();
                return true;
            }
        });
    }

    function _customSubjectChip(name, existingId) {
        var idAttr = existingId
            ? ' data-id="' + _escapeHtml(existingId) + '"'
            : '';
        return '<div class="custom-subject-item" data-name="' + _escapeHtml(name) + '"' +
            idAttr + ' ' +
            'style="display:flex;align-items:center;gap:6px;background:var(--bg3);padding:4px 10px;border-radius:12px;border:1px solid var(--border);font-size:0.55rem;">' +
            '<span>' + _escapeHtml(name) + '</span>' +
            '<button type="button" class="remove-custom-subject-btn" style="background:none;border:none;color:#b54a4a;cursor:pointer;font-size:0.5rem;padding:0 2px;">' +
            _getIcon('X_HEAVY') + '</button>' +
            '</div>';
    }

    // =========================================================================
    // 7. ENROLL STUDENT MODAL
    // =========================================================================

    function openEnrollStudentModal(institutionId, onSuccess) {
        var details = _queries().getInstitutionDetails(institutionId);
        if (!details) {
            _showToast('Institution not found', 'error');
            return;
        }

        var s = details.summary;
        var year = _getCurrentYear();
        var schoolPlace = null;
        var places = _getPlaces();
        for (var pi = 0; pi < places.length; pi++) {
            if (places[pi] && places[pi].id === s.locationId) {
                schoolPlace = places[pi];
                break;
            }
        }
        var schoolLocationName = schoolPlace
            ? (schoolPlace.displayName || schoolPlace.name || 'school location')
            : 'school location';
        var schoolPopulationLabel = '';
        var locationQueries = window.LocationQueries;
        if (s.locationId && locationQueries && typeof locationQueries.getPopulationCount === 'function') {
            try {
                var schoolPopulation = locationQueries.getPopulationCount(s.locationId);
                if (typeof schoolPopulation === 'number' && isFinite(schoolPopulation)) {
                    schoolPopulationLabel = ' (' + schoolPopulation + ' people currently there)';
                }
            } catch (populationError) {}
        }

        var tuitionInfo = _commands().calculateTuition(institutionId, year);
        var tuitionLine = tuitionInfo.success
            ? (tuitionInfo.tuition === 0 ? 'Free' : tuitionInfo.tuition + ' G/year')
            : 'Not available';

        var degreeSelectHtml = '';
        if (Array.isArray(details.degrees) && details.degrees.length) {
            degreeSelectHtml =
                '<div class="form-group modal-mb-12">' +
                '<label class="modal-field-label">Degree programme</label>' +
                '<select id="enrollDegreeId" class="modal-field"><option value="">General enrolment (no degree)</option>' +
                details.degrees.map(function (degree) {
                    return '<option value="' + _escapeHtml(degree.id) + '">' +
                        _escapeHtml(degree.name) + ' · ' + _escapeHtml(degree.qualificationTitle) +
                        ' (' + degree.durationYears + ' years)</option>';
                }).join('') + '</select>' +
                '<label class="modal-field-label" style="margin-top:8px;">Starting degree year</label>' +
                '<input type="number" id="enrollDegreeYear" class="modal-field" min="1" max="20" value="1">' +
                '</div>';
        }

        var content =
            '<div class="education-panel education-panel-spaced">' +
            'Enroll student in <strong>' + _escapeHtml(s.name) + '</strong>' +
            '<div class="text-muted text-sm mt-4">' +
            s.currentStudentCount + ' of ' + s.maxStudents + ' capacity</div>' +
            '<div style="font-size:0.6rem;color:var(--dim);margin-top:3px;">Location: ' +
            _escapeHtml(schoolLocationName) + '</div>' +
            '<div style="font-size:0.6rem;color:var(--accent-text, var(--accent));margin-top:4px;padding:4px 8px;background:var(--bg3);border-radius:4px;">Tuition: ' +
            _escapeHtml(tuitionLine) + '</div>' +
            '</div>' +

            degreeSelectHtml +
            '<div class="form-group modal-mb-8">' +
            '<label style="display:flex;align-items:center;gap:7px;font-size:0.65rem;cursor:pointer;">' +
            '<input type="checkbox" id="enrollShowAllLocations"> Show students from all locations</label>' +
            '</div>' +
            '<div class="form-group modal-mb-8">' +
            '<label style="display:flex;align-items:center;gap:7px;font-size:0.65rem;cursor:pointer;">' +
            '<input type="checkbox" id="enrollShowAllAges"> Show all ages (default: 5–25)</label>' +
            '</div>' +
            '<div class="form-group modal-mb-8">' +
            '<label style="display:flex;align-items:center;gap:7px;font-size:0.65rem;cursor:pointer;">' +
            '<input type="checkbox" id="enrollShowDeceased"> Include deceased characters (historical enrolment only)</label>' +
            '</div>' +
            '<div class="form-group modal-mb-12">' +
            '<label class="modal-field-label">Student</label>' +
            '<button type="button" id="enrollChooseStudent" class="btn btn-secondary btn-sm">Choose student</button>' +
            '<div id="enrollSelectedStudent" class="text-sm mt-4">No student selected</div>' +
            '<small id="enrollStudentCount" class="text-muted"></small>' +
            '</div>' +
            '<div id="enrollLocationChoice" class="form-group modal-mb-12" style="display:none;padding:9px;background:var(--bg3);border:1px solid var(--border);border-radius:6px;">' +
            '<div style="font-size:0.65rem;margin-bottom:7px;">This student lives outside the school location. How should they attend?</div>' +
            '<label style="display:flex;gap:7px;align-items:flex-start;font-size:0.65rem;margin-bottom:6px;cursor:pointer;">' +
            '<input type="radio" name="enrollLocationMode" value="long-distance" checked>' +
            '<span><strong>Long distance</strong><br><span class="text-muted">Enrol without changing their residence or move history.</span></span></label>' +
            '<label style="display:flex;gap:7px;align-items:flex-start;font-size:0.65rem;cursor:pointer;">' +
            '<input type="radio" name="enrollLocationMode" value="move">' +
            '<span><strong>Move' + _escapeHtml(schoolPopulationLabel) + '</strong><br><span class="text-muted">Move them to the school location in the enrolment year.</span></span></label>' +
            '</div>' +
            '<div class="form-group modal-mb-12">' +
            '<label class="modal-field-label">Enrollment Year</label>' +
            '<input type="number" id="enrollYear" value="' + year +
            '" min="-10000" max="' + (year + 5) + '" class="modal-field">' +
            '</div>';

        var selectedStudentId = null;
        var eligibleStudentIds = [];
        var eligibleStudents = [];

        function refreshEligible(modalEl, preferredId) {
            var allLocations = modalEl.querySelector('#enrollShowAllLocations').checked;
            var allAges = modalEl.querySelector('#enrollShowAllAges').checked;
            var includeDeceased = modalEl.querySelector('#enrollShowDeceased').checked;
            var eligible = _queries().getEligibleStudents(
                s.locationId, 5, 25, institutionId, {
                    includeAllLocations: allLocations,
                    allAges: allAges,
                    includeDeceased: includeDeceased
                }
            );
            var count = modalEl.querySelector('#enrollStudentCount');
            eligibleStudents = eligible;
            eligibleStudentIds = eligible.map(function(e) { return e.characterId; });
            if (selectedStudentId && eligibleStudentIds.indexOf(selectedStudentId) === -1) {
                selectedStudentId = null;
                modalEl.querySelector('#enrollSelectedStudent').textContent = 'No student selected';
            }
            if (preferredId && eligibleStudentIds.indexOf(preferredId) !== -1) {
                selectedStudentId = preferredId;
            }
            count.textContent = eligible.length
                ? eligible.length + ' eligible student(s). Use Choose student to open the character selector.'
                : 'No students match these filters.';
            updateLocationChoice(modalEl);
        }

        function updateLocationChoice(modalEl) {
            var choice = modalEl.querySelector('#enrollLocationChoice');
            var selected = selectedStudentId;
            var remote = false;
            if (selected) {
                var chars = _getCharacters();
                for (var i = 0; i < chars.length; i++) {
                    if (chars[i] && chars[i].id === selected) {
                        var currentPlace = null;
                        if (typeof window.getCurrentPlace === 'function') {
                            currentPlace = window.getCurrentPlace(chars[i]);
                        }
                        var currentLocationId = currentPlace ? currentPlace.id : null;
                        remote = currentLocationId !== s.locationId;
                        break;
                    }
                }
            }
            choice.style.display = remote ? '' : 'none';
        }

        _openModal({
            titleHtml: 'Enroll Student',
            contentHtml: content,
            confirmText: 'Enroll',
            cancelText: 'Cancel',
            onMount: function (modalEl) {
                modalEl.querySelector('#enrollShowAllLocations').addEventListener('change', function () {
                    refreshEligible(modalEl, null);
                });
                modalEl.querySelector('#enrollShowAllAges').addEventListener('change', function () {
                    refreshEligible(modalEl, null);
                });
                modalEl.querySelector('#enrollShowDeceased').addEventListener('change', function () {
                    refreshEligible(modalEl, null);
                });
                modalEl.querySelector('#enrollChooseStudent').addEventListener('click', function () {
                    if (!eligibleStudentIds.length) {
                        _showToast('No students match the current filters', 'error');
                        return;
                    }
                    if (typeof window.openCharacterSelector !== 'function') {
                        _showToast('Character selector is unavailable', 'error');
                        return;
                    }
                    window.openCharacterSelector({
                        title: 'Select Student',
                        allowedIds: eligibleStudentIds,
                        filters: {
                            status: 'all',
                            gender: 'all',
                            showDeceased: modalEl.querySelector('#enrollShowDeceased').checked
                        },
                        onSelect: function(character) {
                            if (!character || !character.id) return;
                            selectedStudentId = character.id;
                            var label = character.name || 'Selected character';
                            var eligibleStudent = null;
                            for (var i = 0; i < eligibleStudents.length; i++) {
                                if (eligibleStudents[i].characterId === character.id) {
                                    eligibleStudent = eligibleStudents[i];
                                    break;
                                }
                            }
                            if (eligibleStudent) {
                                label += ' (' + eligibleStudent.age + 'y)';
                                if (eligibleStudent.locationName) {
                                    label += ' · ' + eligibleStudent.locationName;
                                }
                            }
                            modalEl.querySelector('#enrollSelectedStudent').textContent = label;
                            updateLocationChoice(modalEl);
                        }
                    });
                });
                refreshEligible(modalEl, null);
            },
            onConfirm: function(modalEl) {
                var studentId = selectedStudentId;
                var enrollYear = parseInt(modalEl.querySelector('#enrollYear').value, 10);
                if (!studentId) {
                    _showToast('Select a student', 'error');
                    return false;
                }
                if (!_isValidWorldYear(enrollYear)) {
                    _showToast('Invalid year', 'error');
                    return false;
                }

                var student = typeof window.getCharacterById === 'function'
                    ? window.getCharacterById(studentId) : null;
                if (!student) {
                    _showToast('Student not found', 'error');
                    return false;
                }
                var currentPlace = typeof window.getCurrentPlace === 'function'
                    ? window.getCurrentPlace(student) : null;
                var currentLocationId = currentPlace ? currentPlace.id : null;
                var isRemote = currentLocationId !== s.locationId;
                var locationMode = 'long-distance';
                if (isRemote) {
                    var mode = modalEl.querySelector('input[name="enrollLocationMode"]:checked');
                    if (!mode) {
                        _showToast('Choose move or long-distance enrolment', 'error');
                        return false;
                    }
                    locationMode = mode.value;
                }

                var moveIndex = null;
                if (isRemote && locationMode === 'move') {
                    if (!window.LocationMovement ||
                        typeof window.LocationMovement.canMoveTo !== 'function' ||
                        !window.LocationCommands ||
                        typeof window.LocationCommands.recordMove !== 'function' ||
                        typeof window.LocationCommands.deleteMove !== 'function') {
                        _showToast('Location movement services are unavailable', 'error');
                        return false;
                    }
                    var moveCheck = window.LocationMovement.canMoveTo(
                        studentId, s.locationId, enrollYear
                    );
                    if (!moveCheck.valid) {
                        _showToast(moveCheck.reason || 'This student cannot be moved in that year', 'error');
                        return false;
                    }
                    moveIndex = Array.isArray(student.moves) ? student.moves.length : 0;
                    var moveResult = window.LocationCommands.recordMove(
                        studentId, s.locationId, {
                            year: enrollYear,
                            note: 'Moved to attend ' + s.name
                        }
                    );
                    if (!moveResult || moveResult.success !== true) {
                        _showToast(moveResult && moveResult.reason
                            ? moveResult.reason : 'Failed to record student move', 'error');
                        return false;
                    }
                }

                var degreeIdField = modalEl.querySelector('#enrollDegreeId');
                var degreeId = degreeIdField ? degreeIdField.value : '';
                var degreeYearField = modalEl.querySelector('#enrollDegreeYear');
                var degreeYear = degreeYearField ? parseInt(degreeYearField.value, 10) : 1;
                if (degreeId && (!Number.isInteger(degreeYear) || degreeYear < 1)) {
                    _showToast('Choose a valid starting degree year.', 'error');
                    return false;
                }
                var result = _commands().enrollStudent(
                    institutionId, studentId, enrollYear,
                    degreeId ? { degreeId: degreeId, degreeYear: degreeYear } : {}
                );
                if (!result.success) {
                    if (moveIndex !== null) {
                        var rollback = window.LocationCommands.deleteMove(studentId, moveIndex);
                        if (!rollback || rollback.success !== true) {
                            _showToast(
                                'Enrolment failed and the move could not be rolled back: ' +
                                (rollback && rollback.reason ? rollback.reason : 'unknown error'),
                                'error'
                            );
                            return false;
                        }
                    }
                    _showToast(result.reason || 'Failed to enroll', 'error');
                    return false;
                }

                _persistAndWarn('Student enrolled');
                _closeTopModal();
                if (typeof onSuccess === 'function') onSuccess();
                return true;
            }
        });
    }

    // =========================================================================
    // 8. HIRE TEACHER MODAL
    // =========================================================================

    function openHireTeacherModal(institutionId, onSuccess) {
        var details = _queries().getInstitutionDetails(institutionId);
        if (!details) {
            _showToast('Institution not found', 'error');
            return;
        }

        var s = details.summary;
        var teachers = details.teachers;
        var alreadyTeaching = {};
        for (var i = 0; i < teachers.length; i++) {
            alreadyTeaching[teachers[i].teacherId] = true;
        }

        var characters = _getCharacters();
        var eligible = [];
        for (var i = 0; i < characters.length; i++) {
            var c = characters[i];
            if (c.isDeceased || alreadyTeaching[c.id]) continue;
            if (!c.professions || c.professions.length === 0) continue;
            eligible.push(c);
        }
        if (eligible.length === 0) {
            _showToast('No eligible teachers available', 'error');
            return;
        }
        var eligibleIds = eligible.map(function(c) { return c.id; });
        var selectedTeacherId = null;

        var curriculum = details.curriculum;
        var subjectOptions = '';
        if (curriculum.length === 0) {
            subjectOptions = '<option value="">No curriculum subjects available</option>';
        } else {
            for (var i = 0; i < curriculum.length; i++) {
                var item = curriculum[i];
                subjectOptions += '<option value="' + _escapeHtml(item.id) + '">' +
                    _escapeHtml(item.name) + ' (' +
                    _escapeHtml(item.type) + ')</option>';
            }
        }

        var content =
            '<div class="education-panel education-panel-spaced">' +
            'Hire teacher for <strong>' + _escapeHtml(s.name) + '</strong>' +
            '<div class="text-muted text-sm mt-4">' +
            teachers.length + ' teachers currently</div>' +
            '</div>' +

            '<div class="form-group modal-mb-12">' +
            '<label class="modal-field-label">Teacher</label>' +
            '<div class="education-selector-row">' +
            '<input type="text" id="hireTeacherName" class="modal-field" readonly placeholder="No teacher selected">' +
            '<button type="button" id="hireChooseTeacher" class="btn">Choose</button>' +
            '</div></div>' +

            '<div class="form-group modal-mb-12">' +
            '<label class="modal-field-label">Subject</label>' +
            '<select id="hireSubjectSelect" class="modal-field">' +
            subjectOptions + '</select></div>';

        _openModal({
            titleHtml: 'Hire Teacher',
            contentHtml: content,
            confirmText: 'Hire',
            cancelText: 'Cancel',
            onMount: function(modalEl) {
                modalEl.querySelector('#hireChooseTeacher').addEventListener('click', function() {
                    if (typeof window.openCharacterSelector !== 'function') {
                        _showToast('Character selector is unavailable', 'error');
                        return;
                    }
                    window.openCharacterSelector({
                        title: 'Select Teacher',
                        allowedIds: eligibleIds,
                        filters: { gender: 'all', showDeceased: false },
                        onSelect: function(character) {
                            if (!character || !character.id) return;
                            selectedTeacherId = character.id;
                            modalEl.querySelector('#hireTeacherName').value = character.name || 'Selected character';
                        }
                    });
                });
            },
            onConfirm: function(modalEl) {
                var teacherId = selectedTeacherId;
                var subjectId = modalEl.querySelector('#hireSubjectSelect').value;
                if (!teacherId) {
                    _showToast('Select a teacher', 'error');
                    return false;
                }
                if (!subjectId) {
                    _showToast('Select a subject', 'error');
                    return false;
                }

                var result = _commands().hireTeacher(
                    institutionId, teacherId, subjectId
                );
                if (!result.success) {
                    _showToast(result.reason || 'Failed to hire', 'error');
                    return false;
                }
                _persistAndWarn('Teacher hired');
                _closeTopModal();
                if (typeof onSuccess === 'function') onSuccess();
                return true;
            }
        });
    }

    // =========================================================================
    // 9. SET HEADMASTER MODAL
    // =========================================================================

    function openSetHeadmasterModal(institutionId, onSuccess) {
        var details = _queries().getInstitutionDetails(institutionId);
        if (!details) {
            _showToast('Institution not found', 'error');
            return;
        }

        var s = details.summary;
        var current = details.headmaster;
        var year = _getCurrentYear();

        var characters = _getCharacters();
        var eligible = [];
        for (var i = 0; i < characters.length; i++) {
            var c = characters[i];
            if (c.isDeceased || (current && c.id === current.characterId)) continue;
            eligible.push(c);
        }
        var eligibleIds = eligible.map(function(c) { return c.id; });
        var selectedHeadmasterId = null;

        var currentLine = current
            ? '<div class="text-muted text-sm mt-4">Current: ' +
              _escapeHtml(current.name || 'Unknown') + ' (' +
              _escapeHtml(current.title || 'Headmaster') +
              ' since ' + (current.startYear || '?') + ')</div>'
            : '';

        var content =
            '<div class="education-panel education-panel-spaced">' +
            'Appoint headmaster for <strong>' + _escapeHtml(s.name) + '</strong>' +
            currentLine +
            '</div>' +

            '<div class="form-group modal-mb-12">' +
            '<label class="modal-field-label">Headmaster</label>' +
            '<div class="education-selector-row">' +
            '<input type="text" id="headmasterName" class="modal-field" readonly placeholder="No headmaster selected">' +
            '<button type="button" id="headmasterChooseBtn" class="btn">Choose</button>' +
            '</div></div>' +

            '<div class="form-group modal-mb-12">' +
            '<label class="modal-field-label">Title</label>' +
            '<input type="text" id="headmasterTitle" value="Headmaster" class="modal-field">' +
            '</div>' +

            '<div class="form-group modal-mb-12">' +
            '<label class="modal-field-label">Start Year</label>' +
            '<input type="number" id="headmasterStartYear" value="' + year +
            '" min="-10000" class="modal-field">' +
            '</div>' +

            (current
                ? '<div style="margin-top:12px;padding:12px;background:rgba(200,112,64,0.1);border-radius:6px;border:1px solid var(--warn);">' +
                  '<button type="button" id="endHeadmasterTermBtn" class="btn small" style="background:#8a5a20;border:none;color:white;padding:4px 10px;border-radius:4px;cursor:pointer;">End Current Term</button>' +
                  '</div>'
                : '');

        _openModal({
            titleHtml: 'Appoint Headmaster',
            contentHtml: content,
            confirmText: 'Appoint',
            cancelText: 'Cancel',
            onMount: function(modalEl) {
                modalEl.querySelector('#headmasterChooseBtn').addEventListener('click', function() {
                    if (typeof window.openCharacterSelector !== 'function') {
                        _showToast('Character selector is unavailable', 'error');
                        return;
                    }
                    window.openCharacterSelector({
                        title: 'Select Headmaster',
                        allowedIds: eligibleIds,
                        filters: { gender: 'all', showDeceased: false },
                        onSelect: function(character) {
                            if (!character || !character.id) return;
                            selectedHeadmasterId = character.id;
                            modalEl.querySelector('#headmasterName').value = character.name || 'Selected character';
                        }
                    });
                });
                var endBtn = modalEl.querySelector('#endHeadmasterTermBtn');
                if (!endBtn) return;
                endBtn.addEventListener('click', function() {
                    _confirmDialog(
                        'End the current headmaster\'s term?',
                        'End Term',
                        function() {
                            var r = _commands().endHeadmasterTerm(
                                institutionId,
                                _getCurrentYear(),
                                'Term ended'
                            );
                            if (!r.success) {
                                _showToast(r.reason || 'Failed', 'error');
                                return;
                            }
                            _persistAndWarn('Term ended');
                            _closeTopModal();
                            if (typeof onSuccess === 'function') onSuccess();
                        }
                    );
                });
            },
            onConfirm: function(modalEl) {
                var characterId = selectedHeadmasterId;
                var title = modalEl.querySelector('#headmasterTitle').value.trim() ||
                    'Headmaster';
                var startYear = parseInt(
                    modalEl.querySelector('#headmasterStartYear').value, 10
                );

                if (!characterId) {
                    _showToast('Select a headmaster', 'error');
                    return false;
                }
                if (!_isValidWorldYear(startYear)) {
                    _showToast('Invalid year', 'error');
                    return false;
                }

                var result = _commands().setHeadmaster(
                    institutionId, characterId, title, startYear
                );
                if (!result.success) {
                    _showToast(result.reason || 'Failed to appoint', 'error');
                    return false;
                }
                _persistAndWarn('Headmaster appointed');
                _closeTopModal();
                if (typeof onSuccess === 'function') onSuccess();
                return true;
            }
        });
    }

    // =========================================================================
    // 10. GRADUATE STUDENT MODAL
    // =========================================================================

    function openGraduateStudentModal(institutionId, onSuccess) {
        var details = _queries().getInstitutionDetails(institutionId);
        if (!details) {
            _showToast('Institution not found', 'error');
            return;
        }

        var s = details.summary;
        var enrolled = details.students.filter(function(st) {
            return !st.graduated;
        });
        if (enrolled.length === 0) {
            _showToast('No enrolled students', 'info');
            if (typeof onSuccess === 'function') onSuccess();
            return;
        }

        var year = _getCurrentYear();

        var enrolledStudentIds = enrolled.map(function (student) {
            return student.studentId;
        });
        var selectedStudentId = null;

        var taughtRoles = s.taughtRoleCount > 0 ? details.taughtRoles : [];
        var roleSelectHtml = '';
        if (taughtRoles.length > 1) {
            var roleOptions = '';
            for (var i = 0; i < taughtRoles.length; i++) {
                var roleId = taughtRoles[i];
                var role = _getRoleById(roleId);
                roleOptions += '<option value="' + _escapeHtml(roleId) + '">' +
                    _escapeHtml(role ? role.name : roleId) + '</option>';
            }
            roleSelectHtml =
                '<div class="form-group modal-mb-12">' +
                '<label class="modal-field-label">Role to Grant</label>' +
                '<select id="graduateRoleSelect" class="modal-field">' +
                roleOptions +
                '</select>' +
                '<small class="text-muted text-2xs">This institution teaches multiple roles. Choose which to grant.</small>' +
                '</div>';
        }

        var content =
            '<div class="education-panel education-panel-spaced">' +
            'Graduate a student from <strong>' + _escapeHtml(s.name) + '</strong>' +
            '</div>' +

            '<div class="form-group modal-mb-12">' +
            '<label class="modal-field-label">Student</label>' +
            '<div class="education-selector-row">' +
            '<input type="text" id="graduateStudentName" class="modal-field" readonly placeholder="No student selected">' +
            '<button type="button" id="graduateChooseStudent" class="btn">Choose</button>' +
            '</div></div>' +

            roleSelectHtml +

            '<div class="form-group modal-mb-12">' +
            '<label class="modal-field-label">Graduation Year</label>' +
            '<input type="number" id="graduateYear" value="' + year +
            '" min="-10000" class="modal-field">' +
            '</div>';

        _openModal({
            titleHtml: 'Graduate Student',
            contentHtml: content,
            confirmText: 'Graduate',
            cancelText: 'Cancel',
            onMount: function(modalEl) {
                modalEl.querySelector('#graduateChooseStudent').addEventListener('click', function () {
                    _openCharacterSelector('Select Student', function (character) {
                        if (!character || !character.id) return;
                        selectedStudentId = character.id;
                        var enrolledStudent = enrolled.find(function (student) {
                            return student.studentId === character.id;
                        });
                        var label = character.name || 'Selected character';
                        if (character.surname) label += ' ' + character.surname;
                        if (enrolledStudent && enrolledStudent.age !== null) {
                            label += ' (' + enrolledStudent.age + 'y)';
                        }
                        modalEl.querySelector('#graduateStudentName').value = label;
                    }, {
                        allowedIds: enrolledStudentIds,
                        showDeceased: true
                    });
                });
            },
            onConfirm: function(modalEl) {
                var studentId = selectedStudentId;
                var gradYear = parseInt(
                    modalEl.querySelector('#graduateYear').value, 10
                );
                var roleSel = modalEl.querySelector('#graduateRoleSelect');
                var roleId = roleSel ? (roleSel.value || null) : null;

                if (!studentId) {
                    _showToast('Select a student', 'error');
                    return false;
                }
                if (!_isValidWorldYear(gradYear)) {
                    _showToast('Invalid year', 'error');
                    return false;
                }

                var result = _commands().graduateStudent(
                    institutionId, studentId, gradYear, roleId
                );
                if (!result.success) {
                    if (result.availableRoles) {
                        _showToast('Please choose a role to grant', 'error');
                    } else {
                        _showToast(result.reason || 'Failed to graduate', 'error');
                    }
                    return false;
                }
                // graduateStudent owns the complete transaction and durable save.
                _closeTopModal();
                if (typeof onSuccess === 'function') onSuccess();
                return true;
            }
        });
    }

    // =========================================================================
    // 11. DELETE INSTITUTION MODAL
    // =========================================================================

    function openDeleteInstitutionModal(institutionId, onSuccess) {
        var details = _queries().getInstitutionDetails(institutionId);
        if (!details) {
            _showToast('Institution not found', 'error');
            return;
        }

        var s = details.summary;
        var studentCount = details.students.length;
        var teacherCount = details.teachers.length;

        var cascadeNote = (studentCount > 0 || teacherCount > 0)
            ? '<div style="margin-top:8px;padding:8px;background:rgba(200,112,64,0.15);border-radius:4px;font-size:0.6rem;">' +
              'If cascade is unchecked, students and teachers are removed ' +
              'from the institution record without a withdrawal history ' +
              'entry on any character. Check cascade unless you know why.</div>'
            : '';

        var content =
            '<div style="background:rgba(200,68,68,0.15);border:1px solid var(--warn);border-radius:8px;padding:12px;margin-bottom:16px;">' +
            '<strong>' + _getIcon('WARNING') + ' This cannot be undone</strong>' +
            '<div style="margin-top:8px;">Delete <strong>' +
            _escapeHtml(s.name) + '</strong>?</div>' +
            (studentCount > 0
                ? '<div class="mt-4">' + studentCount +
                  ' students enrolled</div>'
                : '') +
            (teacherCount > 0
                ? '<div class="mt-4">' + teacherCount +
                  ' teachers hired</div>'
                : '') +
            cascadeNote +
            '</div>' +

            '<div class="form-group modal-mb-12">' +
            '<label class="modal-field-label">Type "<strong>' +
            _escapeHtml(s.name) + '</strong>" to confirm</label>' +
            '<input type="text" id="confirmDeleteInstName" class="modal-field">' +
            '</div>' +

            '<div class="form-group modal-mb-12">' +
            '<label style="display:flex;align-items:center;gap:8px;font-size:0.65rem;">' +
            '<input type="checkbox" id="deleteCascade"> Cascade delete associated records' +
            '</label>' +
            '</div>';

        _openModal({
            titleHtml: 'Delete Institution',
            contentHtml: content,
            confirmText: 'Delete',
            cancelText: 'Cancel',
            onConfirm: function(modalEl) {
                var confirmName = modalEl.querySelector('#confirmDeleteInstName')
                    .value.trim();
                if (confirmName !== s.name) {
                    _showToast('Name does not match', 'error');
                    return false;
                }
                var cascade = modalEl.querySelector('#deleteCascade').checked;

                var result = _commands().deleteInstitution(institutionId, cascade);
                if (!result.success) {
                    _showToast(result.reason || 'Failed to delete', 'error');
                    return false;
                }
                _persistAndWarn('Institution deleted');
                _closeTopModal();
                if (typeof onSuccess === 'function') onSuccess();
                return true;
            }
        });
    }

    // =========================================================================
    // WITHDRAW STUDENT MODAL
    // =========================================================================

    function openWithdrawStudentModal(institutionId, studentId, onSuccess) {
        var details = _queries().getInstitutionDetails(institutionId);
        if (!details) {
            _showToast('Institution not found', 'error');
            return;
        }
        var student = null;
        for (var i = 0; i < details.students.length; i++) {
            if (details.students[i].studentId === studentId) {
                student = details.students[i];
                break;
            }
        }
        if (!student) {
            _showToast('Enrolled student not found', 'error');
            return;
        }
        var currentYear = _getCurrentYear();
        var content =
            '<div class="education-panel education-panel-spaced">Withdraw <strong>' +
            _escapeHtml(student.studentName || 'this student') + '</strong> from ' +
            '<strong>' + _escapeHtml(details.summary.name) + '</strong>. ' +
            'This records the year the student left the institution in their education history.</div>' +
            '<div class="form-group modal-mb-12">' +
            '<label class="modal-field-label" for="educationWithdrawalYear">Withdrawal year</label>' +
            '<input id="educationWithdrawalYear" type="number" class="modal-field" min="-10000" step="1" value="' + _escapeHtml(currentYear) + '" required></div>' +
            '<div class="form-group modal-mb-12">' +
            '<label class="modal-field-label" for="educationWithdrawalReason">Reason</label>' +
            '<input id="educationWithdrawalReason" type="text" class="modal-field" value="Withdrew" maxlength="240"></div>';
        _openModal({
            titleHtml: 'Withdraw Student',
            contentHtml: content,
            confirmText: 'Withdraw',
            cancelText: 'Cancel',
            onConfirm: function(modalEl) {
                var reason = modalEl.querySelector('#educationWithdrawalReason').value.trim() || 'Withdrew';
                var withdrawalYear = Number(modalEl.querySelector('#educationWithdrawalYear').value);
                if (!_isValidWorldYear(withdrawalYear)) {
                    _showToast('Enter a valid withdrawal year', 'error');
                    return false;
                }
                var result = _commands().withdrawStudent(institutionId, studentId, reason, withdrawalYear);
                if (!result.success) {
                    _showToast(result.reason || 'Failed to withdraw student', 'error');
                    return false;
                }
                _persistAndWarn('Student withdrawn');
                _closeTopModal();
                if (typeof onSuccess === 'function') onSuccess();
                return true;
            }
        });
    }

    function openEditStudentDatesModal(institutionId, studentId, onSuccess) {
        var details = _queries().getInstitutionDetails(institutionId);
        if (!details) {
            _showToast('Institution not found', 'error');
            return;
        }

        var characterCommands = window.CharacterCommands;
        if (!characterCommands ||
            typeof characterCommands.getEducationRecord !== 'function') {
            _showToast('Character education records are unavailable', 'error');
            return;
        }
        var record = characterCommands.getEducationRecord(studentId, institutionId);
        if (!record) {
            _showToast('Student education record not found', 'error');
            return;
        }

        var isGraduate = (details.graduates || []).some(function (graduate) {
            return graduate && graduate.studentId === studentId;
        });
        var enrollmentYear = (typeof record.enrolledYear === 'number')
            ? record.enrolledYear : _getCurrentYear();
        var degreeOptions = '<option value="">No degree programme</option>' + (details.degrees || []).map(function (degree) {
            return '<option value="' + _escapeHtml(degree.id) + '"' + (record.degreeId === degree.id ? ' selected' : '') + '>' + _escapeHtml(degree.name) + ' · ' + _escapeHtml(degree.qualificationTitle || '') + '</option>';
        }).join('');
        var degreeYearField = '<div class="form-group modal-mb-12"><label class="modal-field-label">Degree programme</label><select id="editStudentDegreeId" class="modal-field">' + degreeOptions + '</select>' +
            '<label class="modal-field-label" style="margin-top:8px;">Current / final degree year</label><input type="number" id="editStudentDegreeYear" min="1" max="20" value="' + (record.degreeYear || 1) + '" class="modal-field">' +
            '<small class="text-muted">For alumni, this records the final year reached. Choose no degree to clear the programme.</small></div>';

        var graduationField = isGraduate
            ? '<div class="form-group modal-mb-12">' +
                '<label class="modal-field-label" for="editStudentGraduationYear">Graduation Year</label>' +
                '<input type="number" id="editStudentGraduationYear" min="-10000" value="' +
                (typeof record.graduationYear === 'number' ? record.graduationYear : _getCurrentYear()) +
                '" class="modal-field"></div>'
            : '';

        var content =
            '<div class="education-panel education-panel-spaced">Correct the recorded dates for ' +
            '<strong>' + _escapeHtml(record.institutionName || details.summary.name) +
            '</strong>. This updates the student record, character profile and institution history together.</div>' +
            '<div class="form-group modal-mb-12">' +
            '<label class="modal-field-label" for="editStudentEnrollmentYear">Enrollment Year</label>' +
            '<input type="number" id="editStudentEnrollmentYear" min="-10000" value="' +
            enrollmentYear + '" class="modal-field"></div>' +
            graduationField + degreeYearField;

        _openModal({
            titleHtml: 'Edit Student Record',
            contentHtml: content,
            confirmText: 'Save Dates',
            cancelText: 'Cancel',
            onConfirm: function (modalEl) {
                var enrolledYear = parseInt(
                    modalEl.querySelector('#editStudentEnrollmentYear').value, 10
                );
                var graduationYear = null;
                if (isGraduate) {
                    graduationYear = parseInt(
                        modalEl.querySelector('#editStudentGraduationYear').value, 10
                    );
                }
                if (!_isValidWorldYear(enrolledYear)) {
                    _showToast('Enter a valid enrollment year.', 'error');
                    return false;
                }
                if (isGraduate &&
                    (!_isValidWorldYear(graduationYear) || graduationYear < enrolledYear)) {
                    _showToast('Graduation year must be on or after enrollment year.', 'error');
                    return false;
                }

                var selectedDegreeId = modalEl.querySelector('#editStudentDegreeId').value || null;
                var selectedDegreeYear = parseInt(modalEl.querySelector('#editStudentDegreeYear').value, 10);
                if (selectedDegreeId && (!Number.isInteger(selectedDegreeYear) || selectedDegreeYear < 1)) {
                    _showToast('Enter a valid degree year.', 'error'); return false;
                }
                var degreeResult = _commands().updateStudentDegree(institutionId, studentId, selectedDegreeId, selectedDegreeYear);
                if (!degreeResult || degreeResult.success !== true) {
                    _showToast(degreeResult && degreeResult.reason || 'Failed to update degree details.', 'error'); return false;
                }
                var result = _commands().updateStudentDates(institutionId, studentId, enrolledYear, graduationYear);
                if (!result || result.success !== true) {
                    _showToast(result && result.reason || 'Failed to update student dates.', 'error');
                    return false;
                }
                _persistAndWarn('Student dates updated');
                _closeTopModal();
                if (typeof onSuccess === 'function') onSuccess();
                return true;
            }
        });
    }

    // =========================================================================
    // 12. TUITION MANAGEMENT MODAL
    // =========================================================================

    function openTuitionManagementModal(institutionId, onSuccess) {
        var details = _queries().getInstitutionDetails(institutionId);
        if (!details) {
            _showToast('Institution not found', 'error');
            return;
        }

        var s = details.summary;
        var isPublic = s.ownershipType === 'public';

        var tuitionInfo = _commands().calculateTuition(
            institutionId, _getCurrentYear()
        );
        var tuitionDisplay = isPublic
            ? 'Free (Public)'
            : (tuitionInfo.success
                ? (tuitionInfo.tuition + ' G')
                : 'Unknown');

        var history = _commands().getTuitionHistory(institutionId, 10);
        var historyHtml = '';
        for (var i = 0; i < history.length; i++) {
            var h = history[i];
            historyHtml += '<div class="education-detail-row">' +
                '<span>' + _escapeHtml(String(h.year)) + '</span>' +
                '<span>' + h.oldAmount + ' → ' + h.newAmount + '</span>' +
                '<span class="text-muted">' +
                _escapeHtml(h.reason || '') + '</span>' +
                '</div>';
        }

        var content =
            '<div class="education-panel education-panel-spaced">' +
            '<div class="text-md"><strong>' +
            _escapeHtml(s.name) + '</strong></div>' +
            '<div class="text-muted text-sm mt-4">Current: <strong>' +
            _escapeHtml(tuitionDisplay) + '</strong></div>' +
            (isPublic
                ? '<div style="font-size:0.55rem;color:var(--accent-text, var(--accent));margin-top:2px;">Public schools are funded by settlement. Change ownership for a private school.</div>'
                : '') +
            '</div>' +

            (isPublic ? '' :
                '<div>' +
                '<div class="form-group modal-mb-12">' +
                '<label class="modal-field-label">Base Tuition (G/year)</label>' +
                '<input type="number" id="tuitionBase" value="' +
                (s.baseTuition || 0) +
                '" min="0" max="200" class="modal-field">' +
                '</div>' +
                '<div class="form-group modal-mb-12">' +
                '<label class="modal-field-label">Manual Override</label>' +
                '<input type="number" id="tuitionOverride" min="0" max="200" placeholder="Leave empty for calculated" class="modal-field">' +
                '</div>' +
                '<div class="form-group modal-mb-12">' +
                '<label style="display:flex;align-items:center;gap:8px;font-size:0.65rem;">' +
                '<input type="checkbox" id="tuitionWaive"> Waive tuition for all students</label>' +
                '</div>' +
                '<div class="form-group modal-mb-12">' +
                '<label class="modal-field-label">Reason</label>' +
                '<input type="text" id="tuitionReason" placeholder="e.g., Inflation, Scholarship" class="modal-field">' +
                '</div>' +
                (historyHtml
                    ? '<div style="margin-top:12px;padding-top:12px;border-top:1px solid var(--border);">' +
                      '<div class="education-section-label">History</div>' +
                      '<div style="max-height:150px;overflow-y:auto;background:var(--bg3);padding:8px;border-radius:6px;">' +
                      historyHtml + '</div>' +
                      '</div>'
                    : '') +
                '</div>'
            );

        _openModal({
            titleHtml: 'Tuition: ' + _escapeHtml(s.name),
            contentHtml: content,
            confirmText: isPublic ? 'Close' : 'Save',
            cancelText: isPublic ? '' : 'Cancel',
            onConfirm: function(modalEl) {
                if (isPublic) {
                    _closeTopModal();
                    if (typeof onSuccess === 'function') onSuccess();
                    return true;
                }

                var base = parseInt(
                    modalEl.querySelector('#tuitionBase').value, 10
                ) || 0;
                var overrideEl = modalEl.querySelector('#tuitionOverride');
                var override = overrideEl ? overrideEl.value : '';
                var waive = modalEl.querySelector('#tuitionWaive').checked;
                var reason = modalEl.querySelector('#tuitionReason').value ||
                    'Manual update';

                var r1 = _commands().updateInstitution(institutionId, {
                    tuitionPerYear: base,
                    tuitionReason: reason
                });
                if (!r1.success) {
                    _showToast(r1.reason || 'Failed', 'error');
                    return false;
                }

                var overrideVal = override === '' ? null : parseInt(override, 10);
                var r2 = _commands().updateTuition(
                    institutionId, overrideVal, reason
                );
                if (!r2.success) {
                    _showToast(r2.reason || 'Failed', 'error');
                    return false;
                }

                var r3 = _commands().updateTuitionWaiver(
                    institutionId, waive, reason
                );
                if (!r3.success) {
                    _showToast(r3.reason || 'Failed', 'error');
                    return false;
                }

                _persistAndWarn('Tuition updated');
                _closeTopModal();
                if (typeof onSuccess === 'function') onSuccess();
                return true;
            }
        });
    }

    // =========================================================================
    // 13. OWNERSHIP MANAGEMENT MODAL
    // =========================================================================

    function openOwnershipManagementModal(institutionId, onSuccess) {
        var details = _queries().getInstitutionDetails(institutionId);
        if (!details) {
            _showToast('Institution not found', 'error');
            return;
        }

        var s = details.summary;
        var isPublic = s.ownershipType === 'public';
        var isPrivate = s.ownershipType === 'private';
        var isReligious = s.ownershipType === 'religious';
        var hasReligions = _getAllReligions().length > 0;

        var ownerState = {
            id: s.ownerId || null,
            type: s.ownerType || 'character'
        };

        var content =
            '<div class="education-panel education-panel-spaced">' +
            '<div class="text-md"><strong>' +
            _escapeHtml(s.name) + '</strong></div>' +
            '<div class="text-muted text-sm mt-4">Current: <strong>' +
            _escapeHtml(s.ownershipType || 'public') + '</strong></div>' +
            (s.ownerName
                ? '<div style="font-size:0.55rem;">Owner: ' +
                  _escapeHtml(s.ownerName) + '</div>'
                : '') +
            (s.religionName
                ? '<div style="font-size:0.55rem;color:#4a9e6a;">Religion: ' +
                  _escapeHtml(s.religionName) + '</div>'
                : '') +
            '</div>' +

            '<div class="form-group modal-mb-12">' +
            '<label class="modal-field-label">Ownership Type</label>' +
            '<div style="display:flex;flex-direction:column;gap:6px;">' +
            '<label class="education-inline-control education-inline-control-roomy">' +
            '<input type="radio" name="mgmtOwnershipType" value="public"' +
            (isPublic ? ' checked' : '') + '> Public (free)</label>' +
            '<label class="education-inline-control education-inline-control-roomy">' +
            '<input type="radio" name="mgmtOwnershipType" value="private"' +
            (isPrivate ? ' checked' : '') + '> Private (tuition)</label>' +
            (hasReligions
                ? '<label class="education-inline-control education-inline-control-roomy">' +
                  '<input type="radio" name="mgmtOwnershipType" value="religious"' +
                  (isReligious ? ' checked' : '') + '> Religious</label>'
                : '') +
            '</div></div>' +

            '<div id="mgmtReligionSection" style="' +
            (isReligious ? 'display:block;' : 'display:none;') +
            'margin-bottom:12px;padding:8px;background:var(--bg3);border-radius:6px;">' +
            '<label class="education-field-label">Religion</label>' +
            '<select id="mgmtReligionSelect" style="width:100%;padding:6px;background:var(--bg);border:1px solid var(--border);border-radius:4px;font-size:0.7rem;color:var(--text);">' +
            _buildReligionOptions(s.religionId) +
            '</select></div>' +

            '<div id="mgmtOwnerSection" style="' +
            (isPrivate ? 'display:block;' : 'display:none;') +
            'margin-bottom:12px;padding:8px;background:var(--bg3);border-radius:6px;">' +
            '<div class="education-action-row">' +
            '<label class="education-inline-control">' +
            '<input type="radio" name="mgmtOwnerType" value="character"' +
            (ownerState.type === 'character' ? ' checked' : '') + '> Character</label>' +
            '<label class="education-inline-control">' +
            '<input type="radio" name="mgmtOwnerType" value="household"' +
            (ownerState.type === 'household' ? ' checked' : '') + '> Household</label>' +
            '</div>' +
            '<div class="education-action-row">' +
            '<input type="text" id="mgmtOwnerName" value="' +
            _escapeHtml(s.ownerName || '') +
            '" readonly style="flex:1;padding:6px;background:var(--bg);border:1px solid var(--border);border-radius:4px;font-size:0.7rem;color:var(--text);cursor:pointer;">' +
            '<button type="button" id="mgmtSelectOwnerBtn" class="btn" class="education-button-compact">Select</button>' +
            '<button type="button" id="mgmtClearOwnerBtn" class="btn education-button-compact">Clear</button>' +
            '</div><small class="text-muted text-2xs">Owner optional. Without one, profit remains with the institution.</small></div>';

        _openModal({
            titleHtml: 'Ownership: ' + _escapeHtml(s.name),
            contentHtml: content,
            confirmText: 'Save',
            cancelText: 'Cancel',
            onMount: function(modalEl) {
                var radios = modalEl.querySelectorAll('input[name="mgmtOwnershipType"]');
                var religionSection = modalEl.querySelector('#mgmtReligionSection');
                var ownerSection = modalEl.querySelector('#mgmtOwnerSection');

                function update() {
                    var v = null;
                    for (var i = 0; i < radios.length; i++) {
                        if (radios[i].checked) v = radios[i].value;
                    }
                    religionSection.style.display =
                        (v === 'religious') ? 'block' : 'none';
                    ownerSection.style.display =
                        (v === 'private') ? 'block' : 'none';
                }
                for (var i = 0; i < radios.length; i++) {
                    radios[i].addEventListener('change', update);
                }

                var ownerNameInput = modalEl.querySelector('#mgmtOwnerName');
                var selectBtn = modalEl.querySelector('#mgmtSelectOwnerBtn');
                var clearOwnerBtn = modalEl.querySelector('#mgmtClearOwnerBtn');
                clearOwnerBtn.addEventListener('click', function() {
                    ownerState.id = null;
                    ownerState.type = null;
                    ownerNameInput.value = '';
                });

                selectBtn.addEventListener('click', function() {
                    var t = modalEl.querySelector(
                        'input[name="mgmtOwnerType"]:checked'
                    );
                    var type = t ? t.value : 'character';
                    if (type === 'character') {
                        _openCharacterSelector('Select Owner', function(c) {
                            if (!c) return;
                            ownerNameInput.value = c.name +
                                (c.surname ? ' ' + c.surname : '');
                            ownerState.id = c.id;
                            ownerState.type = 'character';
                        });
                    } else {
                        _openHouseholdSelector('Select Owner', function(h) {
                            if (!h) return;
                            ownerNameInput.value = h.name;
                            ownerState.id = h.id;
                            ownerState.type = 'household';
                        });
                    }
                });
            },
            onConfirm: function(modalEl) {
                var selected = null;
                var radios = modalEl.querySelectorAll('input[name="mgmtOwnershipType"]');
                for (var i = 0; i < radios.length; i++) {
                    if (radios[i].checked) selected = radios[i].value;
                }
                if (!selected) {
                    _showToast('Choose ownership', 'error');
                    return false;
                }

                var ownerId = null;
                var ownerType = null;
                if (selected === 'private' && ownerState.id) {
                    ownerId = ownerState.id;
                    ownerType = ownerState.type;
                }

                var religionId = null;
                if (selected === 'religious') {
                    religionId = modalEl.querySelector('#mgmtReligionSelect').value;
                    if (!religionId) {
                        _showToast('Select a religion', 'error');
                        return false;
                    }
                }

                var result = _commands().setSchoolOwnership(
                    institutionId,
                    selected,
                    ownerId || religionId,
                    ownerType || (selected === 'religious' ? 'religion' : null)
                );
                if (!result.success) {
                    _showToast(result.reason || 'Failed', 'error');
                    return false;
                }

                _persistAndWarn('Ownership updated');
                _closeTopModal();
                if (typeof onSuccess === 'function') onSuccess();
                return true;
            }
        });
    }

    // =========================================================================
    // 14. EXPORTS
    // =========================================================================

    window.openCreateInstitutionModal = openCreateInstitutionModal;
    window.openEditInstitutionModal = openEditInstitutionModal;
    window.openEditCurriculumModal = openEditCurriculumModal;
    window.openInstitutionDetailsModal = openInstitutionDetailsModal;
    window.openEnrollStudentModal = openEnrollStudentModal;
    window.openHireTeacherModal = openHireTeacherModal;
    window.openSetHeadmasterModal = openSetHeadmasterModal;
    window.openDeleteInstitutionModal = openDeleteInstitutionModal;
    window.openTuitionManagementModal = openTuitionManagementModal;
    window.openOwnershipManagementModal = openOwnershipManagementModal;
    window.openGraduateStudentModal = openGraduateStudentModal;
    window.openWithdrawStudentModal = openWithdrawStudentModal;
    window.openEditStudentDatesModal = openEditStudentDatesModal;

    if (typeof module !== 'undefined' && module.exports) {
        module.exports = {
            openCreateInstitutionModal: openCreateInstitutionModal,
            openEditInstitutionModal: openEditInstitutionModal,
            openEditCurriculumModal: openEditCurriculumModal,
            openInstitutionDetailsModal: openInstitutionDetailsModal,
            openEnrollStudentModal: openEnrollStudentModal,
            openHireTeacherModal: openHireTeacherModal,
            openSetHeadmasterModal: openSetHeadmasterModal,
            openDeleteInstitutionModal: openDeleteInstitutionModal,
            openTuitionManagementModal: openTuitionManagementModal,
            openOwnershipManagementModal: openOwnershipManagementModal,
            openGraduateStudentModal: openGraduateStudentModal,
            openWithdrawStudentModal: openWithdrawStudentModal,
            openEditStudentDatesModal: openEditStudentDatesModal
        };
    }
})();
