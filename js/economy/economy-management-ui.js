/* Shared management surfaces for recurring transfers and character employment history. */
(function (root) {
    'use strict';
    var w = root.window || root;

    function esc(value) {
        return typeof w.escapeHtml === 'function'
            ? w.escapeHtml(value == null ? '' : String(value))
            : String(value == null ? '' : value).replace(/[&<>"']/g, function (c) {
                return ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c];
            });
    }
    function money(value, currency) {
        try {
            return new Intl.NumberFormat(undefined, { style: 'currency', currency: currency || 'EUR', maximumFractionDigits: 2 }).format(Number(value) || 0);
        } catch (e) { return (currency || 'EUR') + ' ' + (Number(value) || 0).toFixed(2); }
    }
    function toast(message, type) {
        if (typeof w.showToast === 'function') w.showToast(message, type || 'info');
    }
    function modal(options) {
        if (typeof w.openModal !== 'function') throw new Error('The shared modal service is unavailable.');
        return w.openModal(options);
    }
    function closeAndRefresh(root, render) {
        render(root);
    }
    function body(root) { return root && root.querySelector('.modal-body'); }
    function currentDate() {
        if (typeof w.getCurrentDateISO === 'function') {
            var value = w.getCurrentDateISO();
            if (/^\d{4}-\d{2}-\d{2}$/.test(String(value || ''))) return value;
        }
        var year = typeof w.getCurrentYear === 'function' ? w.getCurrentYear() : new Date().getUTCFullYear();
        return String(year).padStart(4, '0') + '-01-01';
    }
    function allCharacters() {
        return w.CharacterQueries && typeof w.CharacterQueries.getAllCharacters === 'function'
            ? w.CharacterQueries.getAllCharacters() : [];
    }
    function allHouseholds() {
        return w.HouseholdQueries && typeof w.HouseholdQueries.getAllHouseholds === 'function'
            ? w.HouseholdQueries.getAllHouseholds() : [];
    }
    function partyName(type, id) {
        var list = type === 'character' ? allCharacters() : allHouseholds();
        var item = list.filter(function (x) { return x && x.id === id; })[0];
        if (!item) return id || 'Unknown';
        return item.displayName || item.name || item.fullName || id;
    }
    function partyOptions(type, selected) {
        var items = type === 'character' ? allCharacters() : allHouseholds();
        return '<option value="">Select ' + (type === 'character' ? 'character' : 'household') + '</option>' +
            items.map(function (item) {
                if (!item || !item.id) return '';
                var label = item.displayName || item.name || item.fullName || item.id;
                return '<option value="' + esc(item.id) + '"' + (item.id === selected ? ' selected' : '') + '>' + esc(label) + '</option>';
            }).join('');
    }
    function accountsFor(characterId, selected) {
        var accounts = w.masterData && w.masterData.data && Array.isArray(w.masterData.data.characterBankAccounts)
            ? w.masterData.data.characterBankAccounts : [];
        return '<option value="">Cash / household balance</option>' + accounts.filter(function (a) {
            return a && a.characterId === characterId && a.status !== 'closed';
        }).map(function (a) {
            return '<option value="' + esc(a.id) + '"' + (a.id === selected ? ' selected' : '') + '>' +
                esc(a.name || 'Bank account') + ' · ' + esc(money(a.balance, a.currency)) + '</option>';
        }).join('');
    }
    function field(label, name, value, type, extra) {
        return '<label class="economy-manager-field"><span class="economy-manager-label">' + esc(label) +
            '</span><input class="economy-manager-input" name="' + esc(name) + '" type="' + (type || 'text') +
            '" value="' + esc(value == null ? '' : value) + '" ' + (extra || '') + '></label>';
    }
    function selectField(label, name, options) {
        return '<label class="economy-manager-field"><span class="economy-manager-label">' + esc(label) +
            '</span><select class="economy-manager-input" name="' + esc(name) + '">' + options + '</select></label>';
    }
    function recurringService() { return w.RecurringPayments || null; }

    function recurringRows(type, id) {
        var service = recurringService();
        var schedules = service ? service.getRecurringPayments({}) : [];
        schedules = schedules.filter(function (p) {
            return (p.payerType === type && p.payerId === id) || (p.recipientType === type && p.recipientId === id);
        });
        if (!schedules.length) return '<div class="economy-manager-empty">No recurring payment schedules for this ' + esc(type) + '.</div>';
        return schedules.map(function (p) {
            var outgoing = p.payerType === type && p.payerId === id;
            var direction = outgoing ? 'Pays ' : 'Receives from ';
            var other = outgoing ? partyName(p.recipientType, p.recipientId) : partyName(p.payerType, p.payerId);
            var actions = p.status === 'active'
                ? '<button type="button" class="economy-manager-btn" data-action="pause" data-id="' + esc(p.id) + '">Pause</button>'
                : p.status === 'paused' || p.status === 'failed'
                    ? '<button type="button" class="economy-manager-btn" data-action="resume" data-id="' + esc(p.id) + '">Resume</button>' : '';
            if (p.status !== 'completed') actions += '<button type="button" class="economy-manager-btn" data-action="edit" data-id="' + esc(p.id) + '">Edit</button>' +
                '<button type="button" class="economy-manager-btn" data-action="complete" data-id="' + esc(p.id) + '">Complete</button>';
            return '<div class="economy-manager-row"><div><span class="economy-manager-label">' + esc(p.description || p.category || 'Recurring transfer') +
                '</span><span class="economy-manager-value">' + esc(direction + other) + ' · ' + esc(p.frequency) + ' · ' +
                esc(money(p.amount, p.currency)) + '</span><small>Next due: ' + esc(p.nextDueDate || 'No future payment') +
                ' · Starts: ' + esc(p.startDate) + (p.endDate ? ' · Ends: ' + esc(p.endDate) : '') +
                ' · ' + esc(p.status) + (p.lastFailure ? ' · ' + esc(p.lastFailure) : '') +
                '</small></div><div class="economy-manager-actions">' + actions + '</div></div>';
        }).join('');
    }
    function transferRows(type, id) {
        var service = recurringService();
        var rows = service ? service.getTransfersForParty(type, id, {}) : [];
        if (!rows.length) return '<div class="economy-manager-empty">No transfer history recorded.</div>';
        return rows.slice(0, 40).map(function (t) {
            var outgoing = t.payerType === type && t.payerId === id;
            var other = outgoing ? partyName(t.recipientType, t.recipientId) : partyName(t.payerType, t.payerId);
            return '<div class="economy-manager-row"><span class="economy-manager-label">' +
                esc(t.datePaid) + ' · ' + (outgoing ? 'Paid to ' : 'Received from ') + esc(other) +
                '</span><span class="economy-manager-value">' + esc(money(t.amount, t.currency)) +
                ' · ' + esc(t.status) + (t.failureReason ? ' · ' + esc(t.failureReason) : '') +
                (t.reversalOf ? ' · Reversal' : '') + (t.reversedBy ? ' · Reversed' : '') + '</span></div>';
        }).join('');
    }
    function recurringEditor(payment) {
        var p = payment || {};
        var payerType = p.payerType || 'character';
        var recipientType = p.recipientType || 'character';
        return '<form data-form="recurring" data-id="' + esc(p.id || '') + '">' +
            '<div class="economy-manager-grid">' +
            selectField('Payer type', 'payerType', '<option value="character"' + (payerType === 'character' ? ' selected' : '') + '>Character</option><option value="household"' + (payerType === 'household' ? ' selected' : '') + '>Household</option>') +
            selectField('Payer', 'payerId', partyOptions(payerType, p.payerId)) +
            selectField('Recipient type', 'recipientType', '<option value="character"' + (recipientType === 'character' ? ' selected' : '') + '>Character</option><option value="household"' + (recipientType === 'household' ? ' selected' : '') + '>Household</option>') +
            selectField('Recipient', 'recipientId', partyOptions(recipientType, p.recipientId)) +
            field('Amount', 'amount', p.amount, 'number', 'min="0.01" step="0.01" required') +
            field('Currency', 'currency', p.currency || 'EUR', 'text', 'maxlength="3" required') +
            selectField('Frequency', 'frequency', ['weekly','monthly','annual'].map(function (v) { return '<option value="' + v + '"' + ((p.frequency || 'monthly') === v ? ' selected' : '') + '>' + v.charAt(0).toUpperCase() + v.slice(1) + '</option>'; }).join('')) +
            field('Start date', 'startDate', p.startDate || currentDate(), 'date', 'required') +
            field('End date (optional)', 'endDate', p.endDate, 'date') +
            field('Next due date', 'nextDueDate', p.nextDueDate || p.startDate || currentDate(), 'date', 'required') +
            field('Category', 'category', p.category || 'support') +
            field('Description', 'description', p.description || '') +
            selectField('Payer bank account (optional)', 'sourceAccountId', accountsFor(payerType === 'character' ? p.payerId : '', p.sourceAccountId)) +
            selectField('Recipient bank account (optional)', 'destinationAccountId', accountsFor(recipientType === 'character' ? p.recipientId : '', p.destinationAccountId)) +
            field('Notes', 'notes', p.notes || '') +
            '</div><p class="economy-manager-hint">Transfers move existing balances. They are not income, profit, or expenses. Leave bank accounts blank to use cash / household balances.</p>' +
            '<button class="economy-manager-btn economy-manager-btn--primary" type="submit">' + (p.id ? 'Save schedule' : 'Create schedule') + '</button>' +
            '<button class="economy-manager-btn" type="button" data-action="back">Cancel</button></form>';
    }
    function renderRecurring(root, type, id, editing) {
        var host = body(root); if (!host) return;
        if (editing) {
            host.innerHTML = '<div class="economy-manager-section"><header class="economy-manager-header">' +
                (editing.id ? 'Edit recurring payment' : 'New recurring payment') +
                '</header><div class="economy-manager-body" style="display:block">' + recurringEditor(editing) + '</div></div>';
            return;
        }
        host.innerHTML = '<section class="economy-manager-section"><header class="economy-manager-header">Recurring payments</header>' +
            '<div class="economy-manager-body" style="display:block"><p class="economy-manager-hint">Manage scheduled transfers involving this ' + esc(type) + '. A schedule does not move money until its due occurrence is processed.</p>' +
            '<button type="button" class="economy-manager-btn economy-manager-btn--primary" data-action="new">Create recurring payment</button>' +
            '<div class="economy-manager-list">' + recurringRows(type, id) + '</div></div></section>' +
            '<section class="economy-manager-section"><header class="economy-manager-header">Transfer ledger</header><div class="economy-manager-body" style="display:block">' +
            transferRows(type, id) + '</div></section>';
    }
    function openRecurringPaymentsManager(options) {
        options = options || {};
        var type = options.partyType || 'character', id = options.partyId;
        if (['character','household'].indexOf(type) === -1 || !id) {
            toast('A character or household must be selected.', 'error'); return null;
        }
        var rootNode;
        var instance = modal({
            titleHtml: esc('Transfers · ' + partyName(type, id)),
            contentHtml: '<div class="economy-manager-section"><div class="economy-manager-body" style="display:block">Loading…</div></div>',
            confirmText: 'Close', cancelText: '',
            onOpen: function (root) {
                rootNode = root;
                renderRecurring(root, type, id, null);
                root.addEventListener('change', function (event) {
                    var form = event.target.closest('form[data-form="recurring"]');
                    if (!form) return;
                    var d = event.target;
                    if (d.name === 'payerType') {
                        form.elements.payerId.innerHTML = partyOptions(d.value, '');
                        form.elements.sourceAccountId.innerHTML = accountsFor('', '');
                    } else if (d.name === 'recipientType') {
                        form.elements.recipientId.innerHTML = partyOptions(d.value, '');
                        form.elements.destinationAccountId.innerHTML = accountsFor('', '');
                    } else if (d.name === 'payerId') {
                        form.elements.sourceAccountId.innerHTML = accountsFor(form.elements.payerType.value === 'character' ? d.value : '', '');
                    } else if (d.name === 'recipientId') {
                        form.elements.destinationAccountId.innerHTML = accountsFor(form.elements.recipientType.value === 'character' ? d.value : '', '');
                    }
                });
                root.addEventListener('submit', function (event) {
                    var form = event.target.closest('form[data-form="recurring"]');
                    if (!form) return;
                    event.preventDefault();
                    var d = {}; new FormData(form).forEach(function (v, k) { d[k] = v; });
                    d.amount = Number(d.amount);
                    d.currency = String(d.currency || 'EUR').trim().toUpperCase();
                    d.endDate = d.endDate || null;
                    d.nextDueDate = d.nextDueDate || d.startDate;
                    var service = recurringService(), result;
                    if (!service) { toast('Recurring payment service is unavailable.', 'error'); return; }
                    result = form.dataset.id ? service.updateRecurringPayment(form.dataset.id, d) : service.createRecurringPayment(d);
                    if (!result || !result.success) { toast('Could not save schedule: ' + (result && result.reason || 'unknown error'), 'error'); return; }
                    toast(form.dataset.id ? 'Recurring payment updated.' : 'Recurring payment created.', 'success');
                    renderRecurring(root, type, id, null);
                });
                root.addEventListener('click', function (event) {
                    var button = event.target.closest('[data-action]'); if (!button) return;
                    var service = recurringService(), result;
                    if (button.dataset.action === 'new') { renderRecurring(root, type, id, {}); return; }
                    if (button.dataset.action === 'edit') {
                        var payment = service.getRecurringPayments({}).filter(function (p) { return p.id === button.dataset.id; })[0];
                        if (payment) renderRecurring(root, type, id, payment);
                        return;
                    }
                    if (button.dataset.action === 'back') { renderRecurring(root, type, id, null); return; }
                    if (button.dataset.action === 'pause') result = service.pauseRecurringPayment(button.dataset.id);
                    else if (button.dataset.action === 'resume') result = service.resumeRecurringPayment(button.dataset.id);
                    else if (button.dataset.action === 'complete') {
                        if (typeof w.confirmDialog === 'function') {
                            w.confirmDialog('Complete this schedule? It will not generate future payments.', 'Complete recurring payment', function () {
                                var completed = service.completeRecurringPayment(button.dataset.id);
                                if (!completed || !completed.success) toast('Could not complete schedule: ' + (completed && completed.reason || 'unknown'), 'error');
                                else { toast('Schedule completed.', 'success'); renderRecurring(root, type, id, null); }
                            });
                            return;
                        }
                        result = service.completeRecurringPayment(button.dataset.id);
                    }
                    if (result) {
                        if (!result.success) toast('Schedule update failed: ' + result.reason, 'error');
                        else { toast('Schedule updated.', 'success'); renderRecurring(root, type, id, null); }
                    }
                });
            },
            onConfirm: function () {}
        });
        return instance;
    }

    function employmentRows(characterId) {
        var service = w.EmploymentHistory;
        var records = service ? service.getHistory(characterId) : [];
        if (!records.length) return '<div class="economy-manager-empty">No employment history recorded. Professions are separate and have not been migrated.</div>';
        return records.slice().sort(function (a, b) { return String(b.startDate).localeCompare(String(a.startDate)); }).map(function (r) {
            var pay = r.salary == null ? 'Pay not recorded' : money(r.salary, r.currency) + ' / ' + (r.paymentFrequency || 'unspecified');
            return '<div class="economy-manager-row"><div><span class="economy-manager-label">' + esc(r.roleName || 'Role not specified') +
                ' · ' + esc(r.employerName || r.employerId || 'Employer not specified') + '</span><span class="economy-manager-value">' +
                esc(r.startDate) + ' → ' + esc(r.endDate || 'Present') + ' · ' + esc(r.employmentType || 'unspecified') + ' · ' + esc(pay) +
                '</span>' + (r.notes ? '<small>' + esc(r.notes) + '</small>' : '') + '</div><div class="economy-manager-actions">' +
                '<button type="button" class="economy-manager-btn" data-action="edit-job" data-id="' + esc(r.id) + '">Edit</button>' +
                '<button type="button" class="economy-manager-btn" data-action="delete-job" data-id="' + esc(r.id) + '">Delete</button></div></div>';
        }).join('');
    }
    function employmentEditor(record) {
        var r = record || {};
        var types = ['unspecified','full_time','part_time','casual','seasonal','contract','self_employed','internship','apprenticeship'];
        var frequencies = ['hourly','weekly','monthly','annual'];
        return '<form data-form="employment" data-id="' + esc(r.id || '') + '"><div class="economy-manager-grid">' +
            field('Employer name', 'employerName', r.employerName || '', 'text', 'required') +
            field('Employer ID (optional)', 'employerId', r.employerId || '') +
            field('Role / position', 'roleName', r.roleName || '', 'text', 'required') +
            field('Role ID (optional)', 'roleId', r.roleId || '') +
            field('Start date', 'startDate', r.startDate || currentDate(), 'date', 'required') +
            field('End date (blank if current)', 'endDate', r.endDate || '', 'date') +
            selectField('Employment type', 'employmentType', types.map(function (v) { return '<option value="' + v + '"' + ((r.employmentType || 'unspecified') === v ? ' selected' : '') + '>' + v.replace(/_/g, ' ') + '</option>'; }).join('')) +
            field('Salary (leave blank if unknown)', 'salary', r.salary == null ? '' : r.salary, 'number', 'min="0" step="0.01"') +
            field('Currency', 'currency', r.currency || 'EUR', 'text', 'maxlength="3"') +
            selectField('Pay frequency', 'paymentFrequency', '<option value="">Not recorded</option>' + frequencies.map(function (v) { return '<option value="' + v + '"' + (r.paymentFrequency === v ? ' selected' : '') + '>' + v + '</option>'; }).join('')) +
            field('Hours per week (required for hourly salary)', 'hoursPerWeek', r.hoursPerWeek == null ? '' : r.hoursPerWeek, 'number', 'min="0.01" step="0.01"') +
            field('Notes', 'notes', r.notes || '') +
            '</div><p class="economy-manager-hint">Employment records are actual dated jobs, not professions. Concurrent jobs and returning to a former employer are supported. Unknown pay stays blank; no salary is inferred.</p>' +
            '<button class="economy-manager-btn economy-manager-btn--primary" type="submit">' + (r.id ? 'Save employment' : 'Add employment') + '</button>' +
            '<button class="economy-manager-btn" type="button" data-action="back-jobs">Cancel</button></form>';
    }
    function renderEmployment(root, characterId, editing) {
        var host = body(root); if (!host) return;
        if (editing) {
            host.innerHTML = '<section class="economy-manager-section"><header class="economy-manager-header">' +
                (editing.id ? 'Edit employment record' : 'Add employment record') +
                '</header><div class="economy-manager-body" style="display:block">' + employmentEditor(editing) + '</div></section>';
            return;
        }
        host.innerHTML = '<section class="economy-manager-section"><header class="economy-manager-header">Employment history</header>' +
            '<div class="economy-manager-body" style="display:block"><p class="economy-manager-hint">Professions describe skills or occupations. This history records dated employer relationships.</p>' +
            '<button type="button" class="economy-manager-btn economy-manager-btn--primary" data-action="new-job">Add employment</button><div class="economy-manager-list">' +
            employmentRows(characterId) + '</div></div></section>';
    }
    function openEmploymentManager(characterId) {
        if (!characterId || !w.EmploymentHistory) { toast('Employment history service is unavailable.', 'error'); return null; }
        return modal({
            titleHtml: esc('Employment · ' + partyName('character', characterId)),
            contentHtml: '<div class="economy-manager-section"><div class="economy-manager-body">Loading…</div></div>',
            confirmText: 'Close', cancelText: '',
            onOpen: function (root) {
                renderEmployment(root, characterId, null);
                root.addEventListener('submit', function (event) {
                    var form = event.target.closest('form[data-form="employment"]'); if (!form) return;
                    event.preventDefault();
                    var d = {}; new FormData(form).forEach(function (v, k) { d[k] = v; });
                    d.salary = d.salary === '' ? null : Number(d.salary);
                    d.hoursPerWeek = d.hoursPerWeek === '' ? null : Number(d.hoursPerWeek);
                    d.endDate = d.endDate || null;
                    d.paymentFrequency = d.paymentFrequency || null;
                    if (d.salary == null) { d.currency = null; d.paymentFrequency = null; d.hoursPerWeek = null; }
                    var service = w.EmploymentHistory, result;
                    if (form.dataset.id) {
                        result = service.update(characterId, form.dataset.id, d);
                    } else {
                        d.id = typeof w.generateId === 'function' ? w.generateId('employment') : 'employment_' + Date.now();
                        result = service.add(characterId, d);
                    }
                    if (!result || !result.success) { toast('Could not save employment: ' + (result && result.reason || 'unknown error'), 'error'); return; }
                    var save = w.CharacterCommands && w.CharacterCommands.persist ? w.CharacterCommands.persist() : null;
                    if (save && save.success === false) toast('Employment changed in memory, but saving failed: ' + (save.reason || 'unknown'), 'warning');
                    else toast(form.dataset.id ? 'Employment updated.' : 'Employment added.', 'success');
                    renderEmployment(root, characterId, null);
                });
                root.addEventListener('click', function (event) {
                    var button = event.target.closest('[data-action]'); if (!button) return;
                    var service = w.EmploymentHistory;
                    if (button.dataset.action === 'new-job') { renderEmployment(root, characterId, {}); return; }
                    if (button.dataset.action === 'edit-job') {
                        var record = service.getHistory(characterId).filter(function (x) { return x.id === button.dataset.id; })[0];
                        if (record) renderEmployment(root, characterId, record);
                        return;
                    }
                    if (button.dataset.action === 'back-jobs') { renderEmployment(root, characterId, null); return; }
                    if (button.dataset.action === 'delete-job') {
                        var remove = function () {
                            var result = service.remove(characterId, button.dataset.id);
                            if (!result || !result.success) { toast('Could not delete record: ' + (result && result.reason || 'unknown'), 'error'); return; }
                            var save = w.CharacterCommands && w.CharacterCommands.persist ? w.CharacterCommands.persist() : null;
                            if (save && save.success === false) toast('Deleted in memory, but saving failed.', 'warning');
                            else toast('Employment record deleted.', 'success');
                            renderEmployment(root, characterId, null);
                        };
                        if (typeof w.confirmDialog === 'function') w.confirmDialog('Permanently delete this employment record? This removes the history entry, not the character profession.', 'Delete employment record', remove);
                        else remove();
                    }
                });
            },
            onConfirm: function () {}
        });
    }

    w.EconomyManagementUI = Object.freeze({
        openRecurringPaymentsManager: openRecurringPaymentsManager,
        openEmploymentManager: openEmploymentManager
    });
    if (typeof module !== 'undefined' && module.exports) module.exports = w.EconomyManagementUI;
})(typeof globalThis !== 'undefined' ? globalThis : this);
