/**
 * modals-government-departments.js
 * Department create/edit/delete/details modals.
 * Reads via GovernmentQueries + GovernmentViewModels.
 * Writes via GovernmentCommands. Persist once per successful batch.
 */
(function() {
    'use strict';

    var Queries = window.GovernmentQueries;
    var Commands = window.GovernmentCommands;
    var VM = window.GovernmentViewModels;
    var _LocationQueries = window.LocationQueries;

    if (!Queries) throw new Error('modals-government-departments.js requires GovernmentQueries');
    if (!Commands) throw new Error('modals-government-departments.js requires GovernmentCommands');
    if (!VM) throw new Error('modals-government-departments.js requires GovernmentViewModels');
    if (!_LocationQueries) throw new Error('modals-government-departments.js requires LocationQueries');

    function _escapeHtml(str) {
        if (typeof window._escapeHtml === 'function') return window._escapeHtml(str);
        if (!str && str !== 0) return '';
        return String(str)
            .replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')
            .replace(/"/g, '&quot;').replace(/'/g, '&#39;');
    }
    function _attr(s) { return _escapeHtml(s); }

    function _toast(msg, type) {
        var plain = typeof msg === 'string' ? msg.replace(/<[^>]*>/g, '') : msg;
        if (typeof window._showToast === 'function') window._showToast(plain, type);
        else if (typeof window.showToast === 'function') window.showToast(plain, type);
        else if (typeof window.showToastMessage === 'function') window.showToastMessage(plain, type);
    }
    function _openModal(opts) {
        if (typeof window.openModal !== 'function') throw new Error('openModal not available');
        return window.openModal(opts);
    }
    function _closeTopModal() {
        if (typeof window.closeTopModal === 'function') window.closeTopModal();
    }
    function _confirmDialog(message, title, onConfirm, onCancel) {
        if (typeof window.confirmDialog === 'function') {
            return window.confirmDialog(message, title, onConfirm, onCancel);
        }
        throw new Error('modals-government-departments.js requires confirmDialog');
    }
    function _getIcon(name) {
        if (typeof window._getIcon === 'function') return window._getIcon(name);
        return window.Icons && window.Icons[name] ? window.Icons[name] : '';
    }
    function _iconSpan(name) {
        var i = _getIcon(name);
        return i ? '<span class="gov-inline-1">' + i + '</span>' : '';
    }

    function _commitAndPersist() {
        var p = Commands.persist();
        if (!p.success) {
            _toast('Saved in memory, but persisting failed: ' + (p.reason || 'unknown'), 'warning');
        }
    }

    function _getPlaces() {
        if (typeof window.getPlaces === 'function') {
            var places = window.getPlaces();
            return Array.isArray(places) ? places : [];
        }
        var summaries = _LocationQueries.getPlaceSummaries
            ? _LocationQueries.getPlaceSummaries() : [];
        return Array.isArray(summaries) ? summaries : [];
    }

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
        if (selectedId === 'all' || selectedId === 'unknown') return [selectedId];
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

    function _placeChildren(parentId) {
        var places = _getPlaces(), children = [];
        for (var i = 0; i < places.length; i++) {
            var place = places[i];
            if (!place) continue;
            if (parentId ? place.parentId === parentId : !place.parentId) children.push(place);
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
            if (!children.length && level === 0) {
                html = '<div class="text-muted text-2xs">No locations available.</div>';
                break;
            }
            if (!children.length) break;
            var selected = path[level] || '';
            var typeLabel = children[0].typeId && typeof window.getLocationTypeLabel === 'function'
                ? window.getLocationTypeLabel(children[0].typeId) : '';
            var label = typeLabel || (level === 0 ? 'Country' : 'Location');
            html += '<label class="gov-inline-4">' + _escapeHtml(label) + '</label>' +
                '<select class="gov-inline-5 government-location-level" data-location-level="' + level + '">' +
                '<option value="">Select ' + _escapeHtml(label.toLowerCase()) + '…</option>';
            if (level === 0) {
                html += '<option value="all"' + (selected === 'all' ? ' selected' : '') + '>All Locations</option>' +
                    '<option value="unknown"' + (selected === 'unknown' ? ' selected' : '') + '>Unknown Location</option>';
            }
            for (var i = 0; i < children.length; i++) {
                var place = children[i];
                html += '<option value="' + _attr(place.id) + '"' +
                    (place.id === selected ? ' selected' : '') + '>' +
                    _escapeHtml(place.displayName || place.name || place.id) + '</option>';
            }
            html += '</select>';
            if (!selected || selected === 'all' || selected === 'unknown') break;
            parentId = selected;
            level++;
        }
        return html;
    }

    function _buildPlaceCascade(selectedId, prefix) {
        return '<div id="' + prefix + 'Cascade" class="government-location-cascade">' +
            _renderPlaceCascadeLevels(_placePath(selectedId)) + '</div>';
    }

    function _mountPlaceCascade(modalEl, prefix, selectedId) {
        var wrapper = modalEl.querySelector('#' + prefix + 'Cascade');
        if (!wrapper) return;
        var path = _placePath(selectedId);
        function render() { wrapper.innerHTML = _renderPlaceCascadeLevels(path); }
        wrapper.addEventListener('change', function (event) {
            var select = event.target;
            if (!select || !select.classList.contains('government-location-level')) return;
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
        var selects = wrapper.querySelectorAll('.government-location-level');
        var selected = '';
        for (var i = 0; i < selects.length; i++) {
            if (!selects[i].value) break;
            selected = selects[i].value;
        }
        return selected;
    }

    function _buildParentDeptOptions(departments, selectedId, excludeId) {
        var html = '<option value="">None (Top-level)</option>';
        for (var i = 0; i < departments.length; i++) {
            var d = departments[i];
            if (excludeId && d.id === excludeId) continue;
            var sel = d.id === selectedId ? 'selected' : '';
            html += '<option value="' + _attr(d.id) + '" ' + sel + '>' + _escapeHtml(d.name) + '</option>';
        }
        return html;
    }

    // ---- Create --------------------------------------------------------------

    function openCreateGovernmentDepartmentModal(locationId, onSuccess) {
        var locationCascade = _buildPlaceCascade(locationId, 'newDeptLocation');
        var depts = Queries.getDepartments({});
        var deptOptions = _buildParentDeptOptions(depts, null, null);

        var infoIcon = _iconSpan('CIRCLE_DOT');

        var html =
            '<div class="gov-inline-2">' +
            '<div class="form-group" class="gov-inline-3">' +
            '<label class="gov-inline-4">Department Name *</label>' +
            '<input type="text" id="newDeptName" placeholder="e.g., Ministry of Education" class="gov-inline-5">' +
            '</div>' +
            '<div class="form-group" class="gov-inline-3">' +
            '<label class="gov-inline-4">Description</label>' +
            '<textarea id="newDeptDescription" rows="2" class="gov-inline-5"></textarea>' +
            '</div>' +
            '<div class="form-group" class="gov-inline-3">' +
            '<label class="gov-inline-4">Jurisdiction Root</label>' +
            locationCascade +
            '<small class="gov-inline-6">This department applies to the selected location and all of its sub-locations.</small>' +
            '</div>' +
            '<div class="form-group" class="gov-inline-3">' +
            '<label class="gov-inline-4">Parent Department</label>' +
            '<select id="newDeptParent" class="gov-inline-5">' +
            deptOptions + '</select>' +
            '</div>' +
            '<div class="gov-inline-8">' +
            infoIcon + ' Departments can be organized hierarchically. Child departments report to parent departments.' +
            '</div>' +
            '</div>';

        _openModal({
            title: 'Create Government Department',
            content: html,
            confirmText: 'Create Department',
            cancelText: 'Cancel',
            onMount: function(root) {
                _mountPlaceCascade(root, 'newDeptLocation', locationId || '');
                var el = root.querySelector('#newDeptName');
                if (el) el.focus();
            },
            onConfirm: function(root) {
                var name = root.querySelector('#newDeptName').value.trim();
                if (!name) { _toast('Department name is required', 'error'); return false; }

                var locId = _readPlaceCascade(root, 'newDeptLocation');
                if (!locId) { _toast('Location is required', 'error'); return false; }

                var parentId = root.querySelector('#newDeptParent').value || null;

                var result = Commands.createDepartment({
                    name: name,
                    description: root.querySelector('#newDeptDescription').value || '',
                    locationId: locId,
                    parentDepartmentId: parentId
                });
                if (!result.success) {
                    _toast(result.reason || 'Failed to create department', 'error');
                    return false;
                }
                _commitAndPersist();
                _closeTopModal();
                _toast('Department "' + name + '" created', 'success');
                if (onSuccess) onSuccess(result.data);
                return true;
            }
        });
    }

    // ---- Edit ----------------------------------------------------------------

    function openEditGovernmentDepartmentModal(deptId, onSuccess) {
        var dept = Queries.getDepartment(deptId);
        if (!dept) { _toast('Department not found', 'error'); return; }

        var locationCascade = _buildPlaceCascade(dept.locationId, 'editDeptLocation');
        var allDepts = Queries.getDepartments({});
        var deptOptions = _buildParentDeptOptions(allDepts, dept.parentDepartmentId, deptId);

        var infoIcon = _iconSpan('CIRCLE_DOT');

        var html =
            '<div class="gov-inline-2">' +
            '<div class="form-group" class="gov-inline-3">' +
            '<label class="gov-inline-4">Department Name *</label>' +
            '<input type="text" id="editDeptName" value="' + _attr(dept.name) + '" class="gov-inline-5">' +
            '</div>' +
            '<div class="form-group" class="gov-inline-3">' +
            '<label class="gov-inline-4">Description</label>' +
            '<textarea id="editDeptDescription" rows="2" class="gov-inline-5">' + _escapeHtml(dept.description) + '</textarea>' +
            '</div>' +
            '<div class="form-group" class="gov-inline-3">' +
            '<label class="gov-inline-4">Jurisdiction Root</label>' +
            locationCascade +
            '<small class="gov-inline-6">This department applies to the selected location and all of its sub-locations.</small>' +
            '</div>' +
            '<div class="form-group" class="gov-inline-3">' +
            '<label class="gov-inline-4">Parent Department</label>' +
            '<select id="editDeptParent" class="gov-inline-5">' +
            deptOptions + '</select>' +
            '</div>' +
            '<div class="gov-inline-8">' +
            infoIcon + ' Changing the parent department will move this department in the hierarchy.' +
            '</div>' +
            '</div>';

        _openModal({
            title: 'Edit Department: ' + dept.name,
            content: html,
            confirmText: 'Save Changes',
            cancelText: 'Cancel',
            onMount: function(root) {
                _mountPlaceCascade(root, 'editDeptLocation', dept.locationId || '');
            },
            onConfirm: function(root) {
                var name = root.querySelector('#editDeptName').value.trim();
                if (!name) { _toast('Department name is required', 'error'); return false; }

                var result = Commands.updateDepartment(deptId, {
                    name: name,
                    description: root.querySelector('#editDeptDescription').value || '',
                    locationId: _readPlaceCascade(root, 'editDeptLocation'),
                    parentDepartmentId: root.querySelector('#editDeptParent').value || null
                });
                if (!result.success) {
                    _toast(result.reason || 'Failed to update department', 'error');
                    return false;
                }
                _commitAndPersist();
                _closeTopModal();
                _toast('Department updated', 'success');
                if (onSuccess) onSuccess(result.data);
                return true;
            }
        });
    }

    // ---- Delete --------------------------------------------------------------

    function openDeleteGovernmentDepartmentModal(deptId, onSuccess) {
        var dept = Queries.getDepartment(deptId);
        if (!dept) { _toast('Department not found', 'error'); return; }

        var impact = Queries.getDepartmentDeletionImpact(deptId);
        if (!impact) { _toast('Department not found', 'error'); return; }

        var vm = VM.toDeleteImpactViewModel(impact, dept.name);
        var message;
        if (vm.requiresCascade) {
            message = 'This department has ' + vm.detailLines.join(' and ') + '. Delete them as well?';
        } else {
            message = 'Delete department "' + dept.name + '"?';
        }

        _confirmDialog(message, 'Delete Department', function() {
            var result = Commands.deleteDepartment(deptId, { cascade: true });
            if (!result.success) {
                _toast(result.reason || 'Failed to delete department', 'error');
                return;
            }
            _commitAndPersist();
            _toast('Department deleted', 'info');
            if (onSuccess) onSuccess(result.data);
        });
    }

    // ---- Details -------------------------------------------------------------

    function openViewDepartmentDetailsModal(departmentId) {
        var details = Queries.getDepartmentDetails(departmentId);
        if (!details) { _toast('Department not found', 'error'); return; }

        var vm = VM.toDepartmentDetailsViewModel(details, 10);
        if (!vm) { _toast('Department details unavailable', 'error'); return; }

        var infoIcon = _iconSpan('CIRCLE_DOT');

        var positionsHtml;
        if (vm.positions.length === 0) {
            positionsHtml = '<div class="gov-inline-40">No positions</div>';
        } else {
            positionsHtml = '<div class="gov-inline-41">';
            for (var i = 0; i < vm.positions.length; i++) {
                var p = vm.positions[i];
                positionsHtml +=
                    '<div class="gov-history-row ' + (p.isRoleBound ? 'gov-border-accent' : 'gov-border-neutral') + '">' +
                    '<span>' + _escapeHtml(p.name) +
                    (p.isRoleBound ? ' <span class="gov-inline-42">(Role: ' + _escapeHtml(p.requiredRoleLabel || '') + ')</span>' : '') +
                    '</span>' +
                    '<span class="gov-inline-27">' + p.activeAssignmentCount + ' assigned · Priority: ' + p.priority + '</span>' +
                    '</div>';
            }
            if (vm.positionsOverflow > 0) {
                positionsHtml += '<div class="gov-inline-43">... and ' + vm.positionsOverflow + ' more</div>';
            }
            positionsHtml += '</div>';
        }

        var assignmentsHtml;
        if (vm.assignments.length === 0) {
            assignmentsHtml = '<div class="gov-inline-40">No assignments</div>';
        } else {
            assignmentsHtml = '<div class="gov-inline-41">';
            for (var j = 0; j < vm.assignments.length; j++) {
                var a = vm.assignments[j];
                assignmentsHtml +=
                    '<div class="gov-history-row ' + (a.isActive ? 'gov-border-success' : 'gov-border-muted') + '">' +
                    '<span>' + _escapeHtml(a.characterName) +
                    (a.title ? ' (' + _escapeHtml(a.title) + ')' : '') +
                    (a.roleLabel ? ' <span class="gov-inline-42">(Role: ' + _escapeHtml(a.roleLabel) + ')</span>' : '') +
                    '</span>' +
                    '<span class="gov-status-text ' + (a.isActive ? 'gov-status-active' : 'gov-status-inactive') + '">' + a.startYear + ' - ' + a.endLabel + '</span>' +
                    '</div>';
            }
            if (vm.assignmentsOverflow > 0) {
                assignmentsHtml += '<div class="gov-inline-43">... and ' + vm.assignmentsOverflow + ' more</div>';
            }
            assignmentsHtml += '</div>';
        }

        var html =
            '<div class="gov-inline-44">' +
            '<div class="gov-inline-45">' +
            '<div>' +
            '<div class="gov-inline-46">' + _escapeHtml(vm.name) + '</div>' +
            '<div class="gov-inline-47">' +
            'Jurisdiction: ' + _escapeHtml(vm.locationLabel) +
            ' · Parent: ' + _escapeHtml(vm.parentLabel) +
            '</div>' +
            '</div>' +
            '<div class="gov-inline-48">' +
            '<div>' + vm.stats.positionCount + ' positions (' + vm.stats.rolePositionCount + ' with role)</div>' +
            '<div>' + vm.stats.activeAssignmentCount + ' active · ' + vm.stats.assignmentCount + ' total</div>' +
            '</div>' +
            '</div>' +
            (vm.description ? '<div class="gov-inline-49">' + _escapeHtml(vm.description) + '</div>' : '') +
            '</div>' +
            '<div class="gov-inline-3">' +
            '<div class="gov-inline-50">Positions</div>' +
            positionsHtml +
            '</div>' +
            '<div class="gov-inline-3">' +
            '<div class="gov-inline-50">Assignments</div>' +
            assignmentsHtml +
            '</div>' +
            '<div class="gov-inline-51">' +
            '<button type="button" id="deptDetailsEditBtn" class="btn small" class="gov-inline-52">Edit</button>' +
            '<button type="button" id="deptDetailsAddPosBtn" class="btn small" class="gov-inline-53">Add Position</button>' +
            '<button type="button" id="deptDetailsDeleteBtn" class="btn small danger" class="gov-inline-54">Delete</button>' +
            '<button type="button" id="deptDetailsCloseBtn" class="btn small" class="gov-inline-15">Close</button>' +
            '</div>' +
            '<div class="gov-inline-55">' +
            infoIcon + ' Department details' +
            '</div>';

        _openModal({
            title: 'Department Details: ' + vm.name,
            content: html,
            confirmText: '',
            cancelText: '',
            onMount: function(root) {
                var editBtn = root.querySelector('#deptDetailsEditBtn');
                if (editBtn) editBtn.addEventListener('click', function() {
                    _closeTopModal();
                    openEditGovernmentDepartmentModal(departmentId, function() {
                        openViewDepartmentDetailsModal(departmentId);
                    });
                });

                var addPosBtn = root.querySelector('#deptDetailsAddPosBtn');
                if (addPosBtn) addPosBtn.addEventListener('click', function() {
                    _closeTopModal();
                    if (typeof window.openAddPositionModal === 'function') {
                        window.openAddPositionModal(departmentId, function() {
                            openViewDepartmentDetailsModal(departmentId);
                        });
                    } else {
                        _toast('Add position modal unavailable', 'error');
                    }
                });

                var deleteBtn = root.querySelector('#deptDetailsDeleteBtn');
                if (deleteBtn) deleteBtn.addEventListener('click', function() {
                    _closeTopModal();
                    openDeleteGovernmentDepartmentModal(departmentId, function() {
                        // Modal already closed by delete flow.
                    });
                });

                var closeBtn = root.querySelector('#deptDetailsCloseBtn');
                if (closeBtn) closeBtn.addEventListener('click', function() {
                    _closeTopModal();
                });
            },
            onConfirm: function() {
                _closeTopModal();
            }
        });
    }

    // ---- Export --------------------------------------------------------------

    window.openCreateGovernmentDepartmentModal = openCreateGovernmentDepartmentModal;
    window.openEditGovernmentDepartmentModal = openEditGovernmentDepartmentModal;
    window.openDeleteGovernmentDepartmentModal = openDeleteGovernmentDepartmentModal;
    window.openViewDepartmentDetailsModal = openViewDepartmentDetailsModal;

    if (typeof module !== 'undefined' && module.exports) {
        module.exports = {
            openCreateGovernmentDepartmentModal: openCreateGovernmentDepartmentModal,
            openEditGovernmentDepartmentModal: openEditGovernmentDepartmentModal,
            openDeleteGovernmentDepartmentModal: openDeleteGovernmentDepartmentModal,
            openViewDepartmentDetailsModal: openViewDepartmentDetailsModal
        };
    }
})();
