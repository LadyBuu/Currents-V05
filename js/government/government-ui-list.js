/**
 * government-ui-list.js
 * UI renderer. Consumes GovernmentViewModels only. No queries. No state.
 *
 * Contract:
 *   - Every public renderer takes a container id (or element) and a view model
 *     produced by GovernmentViewModels.
 *   - Icons via window._getIcon. No inline domain numbers. No fabricated values.
 *   - No direct query calls. The caller fetches and shapes; this module paints.
 *   - Structural inline styles only (flex, gap, borders). No domain data inline.
 */
(function() {
    'use strict';

    var VM = window.GovernmentViewModels;
    if (!VM) throw new Error('government-ui-list.js requires GovernmentViewModels');

    // ---- Presentation helpers ------------------------------------------------

    function _escapeHtml(str) {
        if (typeof window._escapeHtml === 'function') return window._escapeHtml(str);
        if (!str && str !== 0) return '';
        return String(str)
            .replace(/&/g, '&amp;')
            .replace(/</g, '&lt;')
            .replace(/>/g, '&gt;')
            .replace(/"/g, '&quot;')
            .replace(/'/g, '&#39;');
    }

    function _attr(s) { return _escapeHtml(s); }

    function _icon(name) {
        if (typeof window._getIcon === 'function') return window._getIcon(name);
        return window.Icons && window.Icons[name] ? window.Icons[name] : '';
    }

    function _iconSpan(name) {
        var i = _icon(name);
        return i
            ? '<span class="gov-inline-1">' + i + '</span>'
            : '';
    }

    function _resolveContainer(containerIdOrEl) {
        if (!containerIdOrEl) return null;
        if (typeof containerIdOrEl === 'string') {
            return document.getElementById(containerIdOrEl);
        }
        return containerIdOrEl;
    }

    // ---- Department list -----------------------------------------------------

    function renderDepartmentList(container, viewModels, options) {
        var el = _resolveContainer(container);
        if (!el) return;
        options = options || {};

        var items = Array.isArray(viewModels) ? viewModels : [];
        var onSelect = options.onSelect || null;
        var showStats = options.showStats !== false;
        var showActions = options.showActions !== false;

        var homeIcon = _iconSpan('HOME');
        var personIcon = _iconSpan('PERSON');
        var locationIcon = _iconSpan('LOCATION');
        var editIcon = _iconSpan('EDIT');
        var deleteIcon = _iconSpan('X_HEAVY');

        var html = '<div class="government-department-list">';

        if (items.length === 0) {
            html += '<div class="gov-inline-82">No departments found</div>';
        } else {
            for (var i = 0; i < items.length; i++) {
                var d = items[i];
                if (!d) continue;

                var statsHtml = '';
                if (showStats) {
                    statsHtml = '<div class="gov-inline-83">' +
                        '<span>Role positions: ' + d.stats.rolePositionCount + '</span>' +
                        '<span>Active: ' + d.stats.activeAssignmentCount + '</span>' +
                        '<span>Total: ' + d.stats.assignmentCount + '</span>' +
                        '</div>';
                }

                var actionsHtml = '';
                if (showActions) {
                    actionsHtml =
                        '<div class="gov-inline-84">' +
                        '<button type="button" class="dept-edit-btn gov-inline-85" data-dept-id="' + _attr(d.id) + '">' + editIcon + '</button>' +
                        '<button type="button" class="dept-delete-btn gov-inline-86" data-dept-id="' + _attr(d.id) + '">' + deleteIcon + '</button>' +
                        '</div>';
                }

                html +=
                    '<div class="department-item" role="button" tabindex="0" data-dept-id="' + _attr(d.id) + '" data-selected="' + (d.isSelected ? 'true' : 'false') + '">' +
                    '<div class="gov-inline-87">' +
                    '<div class="gov-inline-88">' +
                    '<div class="gov-inline-89">' +
                    '<strong class="gov-inline-90">' + homeIcon + ' ' + _escapeHtml(d.name) + '</strong>' +
                    (d.parentDepartmentLabel ? '<span class="gov-inline-6">(Child of ' + _escapeHtml(d.parentDepartmentLabel) + ')</span>' : '') +
                    (d.isSelected ? '<span class="gov-inline-91">Selected</span>' : '') +
                    '</div>' +
                    (d.description ? '<div class="gov-inline-92">' + _escapeHtml(d.description) + '</div>' : '') +
                    '<div class="gov-inline-93">' +
                    '<span>' + locationIcon + ' ' + _escapeHtml(d.locationLabel) + '</span>' +
                    '<span>' + personIcon + ' ' + d.stats.positionCount + ' positions (' + d.stats.rolePositionCount + ' with role)</span>' +
                    '<span>' + d.stats.activeAssignmentCount + ' active / ' + d.stats.assignmentCount + ' total</span>' +
                    '</div>' +
                    statsHtml +
                    '</div>' +
                    '<div class="gov-inline-94">' +
                    '<span class="gov-inline-95">View</span>' +
                    actionsHtml +
                    '</div>' +
                    '</div>' +
                    '</div>';
            }
        }

        html += '</div>';
        el.innerHTML = html;

        if (onSelect) {
            el.addEventListener('click', function(e) {
                var item = e.target.closest('.department-item');
                if (!item || !el.contains(item)) return;
                if (e.target.closest('button')) return;
                var id = item.dataset.deptId;
                var found = null;
                for (var k = 0; k < items.length; k++) {
                    if (items[k] && items[k].id === id) { found = items[k]; break; }
                }
                if (found) onSelect(found);
            });
            el.addEventListener('keydown', function(e) {
                if (e.key !== 'Enter' && e.key !== ' ') return;
                var item = e.target.closest('.department-item');
                if (!item || !el.contains(item) || e.target.closest('button')) return;
                e.preventDefault();
                item.click();
            });
        }

        el.addEventListener('click', function(e) {
            var editBtn = e.target.closest('.dept-edit-btn');
            if (editBtn && el.contains(editBtn)) {
                e.stopPropagation();
                if (typeof window.openEditGovernmentDepartmentModal === 'function') {
                    window.openEditGovernmentDepartmentModal(editBtn.dataset.deptId);
                }
                return;
            }
            var delBtn = e.target.closest('.dept-delete-btn');
            if (delBtn && el.contains(delBtn)) {
                e.stopPropagation();
                if (typeof window.openDeleteGovernmentDepartmentModal === 'function') {
                    window.openDeleteGovernmentDepartmentModal(delBtn.dataset.deptId);
                }
            }
        });
    }

    // ---- Position list -------------------------------------------------------

    function renderPositionList(container, viewModels, options) {
        var el = _resolveContainer(container);
        if (!el) return;
        options = options || {};

        var items = Array.isArray(viewModels) ? viewModels : [];
        var onSelect = options.onSelect || null;
        var showRoleInfo = options.showRoleInfo !== false;
        var showActions = options.showActions !== false;

        var personIcon = _iconSpan('PERSON');
        var editIcon = _iconSpan('EDIT');
        var deleteIcon = _iconSpan('X_HEAVY');

        var html = '<div class="government-position-list">';

        if (items.length === 0) {
            html += '<div class="gov-inline-96">No positions found</div>';
        } else {
            for (var i = 0; i < items.length; i++) {
                var p = items[i];
                if (!p) continue;

                var roleInfoHtml = '';
                if (showRoleInfo && p.hasRoleRequirement) {
                    roleInfoHtml = '<span class="gov-inline-97">Role: ' + _escapeHtml(p.requiredRoleLabel || 'Unknown') +
                        (p.minSkillLevel != null && p.minSkillLevel > 0 ? ' (Min: ' + p.minSkillLevel + ')' : '') + '</span>';
                }

                var actionsHtml = '';
                if (showActions) {
                    actionsHtml =
                        '<div class="gov-inline-98">' +
                        '<button type="button" class="pos-edit-btn gov-inline-99" data-pos-id="' + _attr(p.id) + '" data-dept-id="' + _attr(p.departmentId) + '">' + editIcon + '</button>' +
                        '<button type="button" class="pos-delete-btn gov-inline-100" data-pos-id="' + _attr(p.id) + '" data-dept-id="' + _attr(p.departmentId) + '">' + deleteIcon + '</button>' +
                        '</div>';
                }

                html +=
                    '<div class="position-item" role="button" tabindex="0" data-pos-id="' + _attr(p.id) + '" data-dept-id="' + _attr(p.departmentId) + '" data-selected="' + (p.isSelected ? 'true' : 'false') + '" data-role-required="' + (p.hasRoleRequirement ? 'true' : 'false') + '">' +
                    '<div class="gov-inline-101">' +
                    '<div>' +
                    '<span class="gov-inline-19">' + personIcon + ' ' + _escapeHtml(p.name) + '</span>' +
                    roleInfoHtml +
                    (p.hasParent ? ' <span class="gov-inline-20">(Child)</span>' : '') +
                    '</div>' +
                    '<div class="gov-inline-102">' +
                    '<span>Priority: ' + p.priority + '</span>' +
                    '<span>' + p.assignmentCount + ' assigned</span>' +
                    actionsHtml +
                    '</div>' +
                    '</div>' +
                    (p.description ? '<div class="gov-inline-72">' + _escapeHtml(p.description) + '</div>' : '') +
                    '</div>';
            }
        }

        html += '</div>';
        el.innerHTML = html;

        if (onSelect) {
            el.addEventListener('click', function(e) {
                var item = e.target.closest('.position-item');
                if (!item || !el.contains(item)) return;
                if (e.target.closest('button')) return;
                var id = item.dataset.posId;
                var found = null;
                for (var k = 0; k < items.length; k++) {
                    if (items[k] && items[k].id === id) { found = items[k]; break; }
                }
                if (found) onSelect(found);
            });
            el.addEventListener('keydown', function(e) {
                if (e.key !== 'Enter' && e.key !== ' ') return;
                var item = e.target.closest('.position-item');
                if (!item || !el.contains(item) || e.target.closest('button')) return;
                e.preventDefault();
                item.click();
            });
        }

        el.addEventListener('click', function(e) {
            var editBtn = e.target.closest('.pos-edit-btn');
            if (editBtn && el.contains(editBtn)) {
                e.stopPropagation();
                if (typeof window.openEditPositionModal === 'function') {
                    window.openEditPositionModal(editBtn.dataset.deptId, editBtn.dataset.posId);
                }
                return;
            }
            var delBtn = e.target.closest('.pos-delete-btn');
            if (delBtn && el.contains(delBtn)) {
                e.stopPropagation();
                if (typeof window.openDeletePositionModal === 'function') {
                    window.openDeletePositionModal(delBtn.dataset.deptId, delBtn.dataset.posId);
                }
            }
        });
    }

    // ---- Assignment list -----------------------------------------------------

    function renderAssignmentList(container, viewModels, options) {
        var el = _resolveContainer(container);
        if (!el) return;
        options = options || {};

        var items = Array.isArray(viewModels) ? viewModels : [];
        var onSelect = options.onSelect || null;
        var showRoleInfo = options.showRoleInfo !== false;
        var showEndButton = options.showEndButton !== false;
        var departmentId = options.departmentId || null;

        var personIcon = _iconSpan('PERSON');

        var html = '<div class="government-assignment-list">';

        if (items.length === 0) {
            html += '<div class="gov-inline-96">No assignments found</div>';
        } else {
            for (var i = 0; i < items.length; i++) {
                var a = items[i];
                if (!a) continue;

                var roleInfoHtml = '';
                if (showRoleInfo && a.roleLabel) {
                    roleInfoHtml = '<span class="gov-inline-103">Role: ' + _escapeHtml(a.roleLabel) +
                        (a.skillLevel != null && a.skillLevel > 0 ? ' (Skill: ' + a.skillLevel + ')' : '') + '</span>';
                }

                var endBtnHtml = '';
                if (showEndButton && a.isActive) {
                    endBtnHtml = '<button type="button" class="assign-end-btn gov-inline-104" data-assign-id="' + _attr(a.id) + '">End</button>';
                }

                html +=
                    '<div class="assignment-item" role="button" tabindex="0" data-assign-id="' + _attr(a.id) + '" data-active="' + (a.isActive ? 'true' : 'false') + '" data-selected="' + (a.isSelected ? 'true' : 'false') + '">' +
                    '<div class="gov-inline-101">' +
                    '<div>' +
                    '<span class="gov-inline-105">' + personIcon + ' ' + _escapeHtml(a.characterName) + '</span>' +
                    (a.title ? ' <span class="gov-inline-20">(' + _escapeHtml(a.title) + ')</span>' : '') +
                    roleInfoHtml +
                    '</div>' +
                    '<div class="gov-inline-106">' +
                    '<span>' + a.startYear + ' - ' + a.endLabel + '</span>' +
                    (a.isActive ? '<span class="gov-inline-28">Active</span>' : '<span class="gov-inline-27">Ended</span>') +
                    endBtnHtml +
                    '</div>' +
                    '</div>' +
                    (a.notes ? '<div class="gov-inline-72">' + _escapeHtml(a.notes) + '</div>' : '') +
                    '</div>';
            }
        }

        html += '</div>';
        el.innerHTML = html;

        if (onSelect) {
            el.addEventListener('click', function(e) {
                var item = e.target.closest('.assignment-item');
                if (!item || !el.contains(item)) return;
                if (e.target.closest('button')) return;
                var id = item.dataset.assignId;
                var found = null;
                for (var k = 0; k < items.length; k++) {
                    if (items[k] && items[k].id === id) { found = items[k]; break; }
                }
                if (found) onSelect(found);
            });
            el.addEventListener('keydown', function(e) {
                if (e.key !== 'Enter' && e.key !== ' ') return;
                var item = e.target.closest('.assignment-item');
                if (!item || !el.contains(item) || e.target.closest('button')) return;
                e.preventDefault();
                item.click();
            });
        }

        el.addEventListener('click', function(e) {
            var endBtn = e.target.closest('.assign-end-btn');
            if (endBtn && el.contains(endBtn)) {
                e.stopPropagation();
                if (typeof window.openRemoveAssignmentModal === 'function' && departmentId) {
                    window.openRemoveAssignmentModal(departmentId, endBtn.dataset.assignId);
                }
            }
        });
    }

    // ---- Summary cards -------------------------------------------------------

    function renderPositionSummaryCard(container, vm) {
        var el = _resolveContainer(container);
        if (!el) return;
        if (!vm) {
            el.innerHTML = '<div class="gov-inline-107">No position data</div>';
            return;
        }
        var personIcon = _iconSpan('PERSON');
        var html =
            '<div class="gov-list-summary ' + (vm.hasRoleRequirement ? 'gov-border-accent' : 'gov-border-neutral') + '">' +
            '<div class="gov-inline-45">' +
            '<div>' +
            '<div class="gov-inline-46">' + personIcon + ' ' + _escapeHtml(vm.name) + '</div>' +
            '<div class="gov-inline-92">' +
            'Priority: ' + vm.priority +
            (vm.parentLabel ? ' · Parent: ' + _escapeHtml(vm.parentLabel) : '') +
            '</div>' +
            '</div>' +
            '<div class="gov-inline-108">' +
            '<div>Required Role: ' + _escapeHtml(vm.requiredRoleLabel || 'None') + '</div>' +
            (vm.minSkillLevel != null && vm.minSkillLevel > 0 ? '<div>Min Skill: ' + vm.minSkillLevel + '</div>' : '') +
            (vm.genderRestriction && vm.genderRestriction !== 'either' ? '<div>Gender: ' + _escapeHtml(vm.genderLabel) + '</div>' : '') +
            '</div>' +
            '</div>' +
            (vm.description ? '<div class="gov-inline-49">' + _escapeHtml(vm.description) + '</div>' : '') +
            '</div>';
        el.innerHTML = html;
    }

    function renderDepartmentSummaryCard(container, vm) {
        var el = _resolveContainer(container);
        if (!el) return;
        if (!vm) {
            el.innerHTML = '<div class="gov-inline-107">No department data</div>';
            return;
        }
        var locationIcon = _iconSpan('LOCATION');
        var personIcon = _iconSpan('PERSON');
        var html =
            '<div class="gov-inline-109">' +
            '<div class="gov-inline-45">' +
            '<div>' +
            '<div class="gov-inline-46">' + _escapeHtml(vm.name) + '</div>' +
            '<div class="gov-inline-92">' +
            locationIcon + ' ' + _escapeHtml(vm.locationLabel) +
            (vm.parentLabel ? ' · Parent: ' + _escapeHtml(vm.parentLabel) : '') +
            '</div>' +
            '</div>' +
            '<div class="gov-inline-108">' +
            '<div>' + personIcon + ' ' + vm.positionCount + ' positions</div>' +
            '<div>Role positions: ' + vm.rolePositionCount + '</div>' +
            '<div>Active: ' + vm.activeAssignmentCount + ' / ' + vm.assignmentCount + '</div>' +
            '</div>' +
            '</div>' +
            (vm.description ? '<div class="gov-inline-49">' + _escapeHtml(vm.description) + '</div>' : '') +
            '</div>';
        el.innerHTML = html;
    }

    function renderAssignmentSummaryCard(container, vm) {
        var el = _resolveContainer(container);
        if (!el) return;
        if (!vm) {
            el.innerHTML = '<div class="gov-inline-107">No assignment data</div>';
            return;
        }
        var personIcon = _iconSpan('PERSON');
        var html =
            '<div class="gov-list-summary ' + (vm.isActive ? 'gov-border-success' : 'gov-border-muted') + '">' +
            '<div class="gov-inline-45">' +
            '<div>' +
            '<div class="gov-inline-46">' + personIcon + ' ' + _escapeHtml(vm.characterName) + '</div>' +
            '<div class="gov-inline-92">' +
            'Title: ' + _escapeHtml(vm.title) +
            (vm.roleLabel ? ' · Role: ' + _escapeHtml(vm.roleLabel) : '') +
            (vm.skillLevel != null ? ' · Skill: ' + vm.skillLevel : '') +
            '</div>' +
            '</div>' +
            '<div class="gov-list-status ' + (vm.isActive ? 'gov-status-active' : 'gov-status-inactive') + '">' +
            '<div>' + vm.startYear + ' - ' + vm.endLabel + '</div>' +
            '<div>' + (vm.isActive ? 'Active' : 'Ended') + '</div>' +
            (vm.endReason ? '<div class="gov-inline-110">' + _escapeHtml(vm.endReason) + '</div>' : '') +
            '</div>' +
            '</div>' +
            (vm.notes ? '<div class="gov-inline-49">' + _escapeHtml(vm.notes) + '</div>' : '') +
            '</div>';
        el.innerHTML = html;
    }

    // ---- Candidate list (bulk assign) ----------------------------------------

    function renderCandidateList(container, candidateVms) {
        var el = _resolveContainer(container);
        if (!el) return;
        var items = Array.isArray(candidateVms) ? candidateVms : [];

        var personIcon = _iconSpan('PERSON');

        if (items.length === 0) {
            el.innerHTML = '<div class="gov-inline-111">No qualified candidates found</div>';
            return;
        }

        var html = '';
        for (var i = 0; i < items.length; i++) {
            var c = items[i];
            html +=
                '<label class="candidate-item" data-char-id="' + _attr(c.characterId) + '">' +
                '<input type="checkbox" class="candidate-checkbox gov-inline-112" value="' + _attr(c.characterId) + '">' +
                '<div class="gov-inline-88">' +
                '<div class="gov-inline-101">' +
                '<span class="gov-inline-19">' + personIcon + ' ' + _escapeHtml(c.characterName) + '</span>' +
                '<div class="gov-inline-113">' +
                '<span>Age: ' + c.age + '</span>' +
                '<span>Exp: ' + c.experience + 'y</span>' +
                (c.rankLabel ? '<span class="gov-inline-42">' + _escapeHtml(c.rankLabel) + '</span>' : '') +
                '</div>' +
                '</div>' +
                '</div>' +
                '</label>';
        }
        el.innerHTML = html;
    }

    // ---- Export --------------------------------------------------------------

    window.GovernmentUI = {
        renderDepartmentList: renderDepartmentList,
        renderPositionList: renderPositionList,
        renderAssignmentList: renderAssignmentList,
        renderPositionSummaryCard: renderPositionSummaryCard,
        renderDepartmentSummaryCard: renderDepartmentSummaryCard,
        renderAssignmentSummaryCard: renderAssignmentSummaryCard,
        renderCandidateList: renderCandidateList
    };

    if (typeof module !== 'undefined' && module.exports) {
        module.exports = window.GovernmentUI;
    }
})();
