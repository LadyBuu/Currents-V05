/* World Patch Manager
 * Applies small, ID-addressed patches to a locally selected world export.
 * The original file and patch never leave the browser.
 */
(function () {
    'use strict';
    var state = { original: null, originalName: '', originalSource: null, patch: null, preview: null };
    var root = document.getElementById('world-patch-manager');
    if (!root) return;

    var originalInput = root.querySelector('#wpm-original-file');
    var patchInput = root.querySelector('#wpm-patch-file');
    var patchText = root.querySelector('#wpm-patch-text');
    var originalStatus = root.querySelector('#wpm-original-status');
    var patchStatus = root.querySelector('#wpm-patch-status');
    var preview = root.querySelector('#wpm-preview');
    var applyButton = root.querySelector('#wpm-apply');
    var loadCurrentButton = root.querySelector('#wpm-load-current');
    var applyStorageButton = root.querySelector('#wpm-apply-storage');
    var fileName = root.querySelector('#wpm-output-name');

    function clone(value) { return JSON.parse(JSON.stringify(value)); }
    function stableStringify(value) {
        if (value === null || typeof value !== 'object') return JSON.stringify(value);
        if (Array.isArray(value)) return '[' + value.map(stableStringify).join(',') + ']';
        return '{' + Object.keys(value).sort().map(function (key) {
            return JSON.stringify(key) + ':' + stableStringify(value[key]);
        }).join(',') + '}';
    }
    function getWorldData(world) {
        if (!world || typeof world !== 'object' || Array.isArray(world)) throw new Error('The original file must contain a JSON object.');
        if (world.data && typeof world.data === 'object' && !Array.isArray(world.data)) return world.data;
        throw new Error('The original file does not have the expected world export structure (missing data object).');
    }
    function parsePatch(input) {
        var parsed = typeof input === 'string' ? JSON.parse(input) : input;
        if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) throw new Error('Patch must be a JSON object.');
        if (parsed.format !== 'currents-patch' || parsed.version !== 1) throw new Error('Unsupported patch format. Expected format "currents-patch", version 1.');
        if (!Array.isArray(parsed.operations) || !parsed.operations.length) throw new Error('Patch must contain at least one operation.');
        parsed.operations.forEach(function (op, index) {
            var n = index + 1;
            if (!op || typeof op !== 'object' || Array.isArray(op)) throw new Error('Operation ' + n + ' must be an object.');
            if (['update', 'insert', 'delete', 'update-keyed', 'insert-keyed', 'delete-keyed'].indexOf(op.type) === -1) throw new Error('Operation ' + n + ' has unsupported type "' + op.type + '".');
            if (typeof op.collection !== 'string' || !/^[A-Za-z][A-Za-z0-9_]*$/.test(op.collection)) throw new Error('Operation ' + n + ' has an invalid collection name.');
            var keyed = op.type.indexOf('-keyed') !== -1;
            if (keyed && (typeof op.key !== 'string' || !op.key.trim() || ['__proto__', 'prototype', 'constructor'].indexOf(op.key) !== -1)) throw new Error('Keyed operation ' + n + ' needs a safe, non-empty object key.');
            if (!keyed && op.type !== 'insert' && !(typeof op.id === 'string' && op.id.trim()) && !(typeof op.key === 'string' && op.key.trim())) throw new Error('Operation ' + n + ' needs a non-empty record ID.');
            if ((op.type === 'update' || op.type === 'update-keyed') && (!op.changes || typeof op.changes !== 'object' || Array.isArray(op.changes) || !Object.keys(op.changes).length)) throw new Error('Update operation ' + n + ' needs a non-empty changes object.');
            if (op.type === 'insert' && (!op.record || typeof op.record !== 'object' || Array.isArray(op.record) || typeof op.record.id !== 'string' || !op.record.id.trim())) throw new Error('Insert operation ' + n + ' needs a record object with a string ID.');
            if (op.type === 'insert-keyed' && (!op.record || typeof op.record !== 'object' || Array.isArray(op.record))) throw new Error('Keyed insert operation ' + n + ' needs a record object.');
            if (op.type === 'update' && Object.prototype.hasOwnProperty.call(op.changes, 'id')) throw new Error('Record IDs cannot be changed by an update.');
            if ((op.type === 'update' || op.type === 'update-keyed') && Object.prototype.hasOwnProperty.call(op.changes, '__proto__')) throw new Error('The "__proto__" field cannot be patched.');
            if (op.expected !== undefined && (!op.expected || typeof op.expected !== 'object' || Array.isArray(op.expected))) throw new Error('Expected values must be an object.');
            if ((op.type === 'delete' || op.type === 'delete-keyed') && op.confirm !== true) throw new Error('Delete operation ' + n + ' must include "confirm": true.');
        });
        return parsed;
    }
    function findById(collection, id) {
        var found = -1;
        for (var i = 0; i < collection.length; i++) {
            if (collection[i] && String(collection[i].id) === id) {
                if (found !== -1) throw new Error('Duplicate ID "' + id + '" already exists in the target collection.');
                found = i;
            }
        }
        return found;
    }
    // A missing field and a null field are different on purpose.
    function checkExpected(record, expected, label) {
        if (!expected) return;
        var problems = [];
        Object.keys(expected).forEach(function (key) {
            if (!Object.prototype.hasOwnProperty.call(record, key)) {
                problems.push(label + ' conflict on "' + key + '": expected ' + JSON.stringify(expected[key]) + ', but the record has no such field (leave it out of "expected").');
            } else if (stableStringify(record[key]) !== stableStringify(expected[key])) {
                problems.push(label + ' conflict on "' + key + '": expected ' + JSON.stringify(expected[key]) + ', found ' + JSON.stringify(record[key]) + '.');
            }
        });
        if (problems.length) throw new Error(problems.join('\n'));
    }
    // "update"/"insert"/"delete" aimed at an object collection (e.g. nameLists)
    // are read as their keyed forms.
    function asKeyed(op, collection) {
        if (op.type.indexOf('-keyed') !== -1 || !collection || typeof collection !== 'object' || Array.isArray(collection)) return op;
        var key = op.key || op.id || (op.record && op.record.id);
        if (typeof key !== 'string' || ['__proto__', 'prototype', 'constructor'].indexOf(key) !== -1) return op;
        return { type: op.type + '-keyed', collection: op.collection, key: key, record: op.record, changes: op.changes, expected: op.expected };
    }
    function validateUniqueIds(data) {
        Object.keys(data).forEach(function (name) {
            if (!Array.isArray(data[name])) return;
            var seen = Object.create(null);
            data[name].forEach(function (record, index) {
                if (!record || typeof record !== 'object' || Array.isArray(record) || record.id === undefined || record.id === null || record.id === '') return;
                var id = String(record.id);
                if (seen[id] !== undefined) throw new Error('Duplicate ID "' + id + '" in collection "' + name + '" (records ' + seen[id] + ' and ' + (index + 1) + ').');
                seen[id] = index + 1;
            });
        });
    }
    function applyPatch(original, patchInput) {
        var patch = parsePatch(patchInput);
        var output = clone(original);
        var data = getWorldData(output);
        var beforeData = getWorldData(original);
        validateUniqueIds(beforeData);
        var changes = [];
        var problems = [];
        function applyOne(rawOp, index) {
            var collection = data[rawOp.collection];
            var op = asKeyed(rawOp, collection);
            var keyed = op.type.indexOf('-keyed') !== -1;
            if (keyed) {
                if (!collection || typeof collection !== 'object' || Array.isArray(collection)) throw new Error('Operation ' + (index + 1) + ': "' + op.collection + '" is not an existing keyed-object collection.');
                var exists = Object.prototype.hasOwnProperty.call(collection, op.key);
                if (op.type === 'insert-keyed') {
                    if (exists) throw new Error('Cannot insert key "' + op.key + '": that key already exists in "' + op.collection + '".');
                    collection[op.key] = clone(op.record);
                    changes.push({ operation: 'Insert keyed record', collection: op.collection, id: op.key, fields: Object.keys(op.record) });
                    return;
                }
                if (!exists) throw new Error('Operation ' + (index + 1) + ': key "' + op.key + '" was not found in "' + op.collection + '".');
                var keyedRecord = collection[op.key];
                if (!keyedRecord || typeof keyedRecord !== 'object' || Array.isArray(keyedRecord)) throw new Error('Key "' + op.key + '" in "' + op.collection + '" is not a record object.');
                checkExpected(keyedRecord, op.expected, op.collection + '/' + op.key);
                if (op.type === 'delete-keyed') { delete collection[op.key]; changes.push({ operation: 'Delete keyed record', collection: op.collection, id: op.key, fields: [] }); return; }
                var keyedFields = Object.keys(op.changes);
                keyedFields.forEach(function (field) { keyedRecord[field] = clone(op.changes[field]); });
                changes.push({ operation: 'Update keyed record', collection: op.collection, id: op.key, fields: keyedFields });
                return;
            }
            if (!Array.isArray(collection)) throw new Error('Operation ' + (index + 1) + ': "' + op.collection + '" is not an existing array collection.');
            if (op.type === 'insert') {
                var newId = String(op.record.id);
                if (findById(collection, newId) !== -1) throw new Error('Cannot insert "' + newId + '": that ID already exists in "' + op.collection + '".');
                collection.push(clone(op.record));
                changes.push({ operation: 'Insert', collection: op.collection, id: newId, fields: Object.keys(op.record) });
                return;
            }
            if (!op.id) throw new Error('Operation ' + (index + 1) + ': array records are addressed by "id".');
            var position = findById(collection, op.id);
            if (position === -1) throw new Error('Operation ' + (index + 1) + ': record "' + op.id + '" was not found in "' + op.collection + '".');
            var record = collection[position];
            checkExpected(record, op.expected, op.collection + '/' + op.id);
            if (op.type === 'delete') { collection.splice(position, 1); changes.push({ operation: 'Delete', collection: op.collection, id: op.id, fields: [] }); return; }
            var fields = Object.keys(op.changes);
            fields.forEach(function (field) { record[field] = clone(op.changes[field]); });
            changes.push({ operation: 'Update', collection: op.collection, id: op.id, fields: fields });
        }
        // Try every operation so one review lists every problem.
        patch.operations.forEach(function (op, index) {
            try { applyOne(op, index); } catch (error) { problems.push(error.message); }
        });
        if (problems.length) {
            var failure = new Error(problems.join('\n'));
            failure.problems = failure.message.split('\n');
            throw failure;
        }
        validateUniqueIds(data);
        return { output: output, changes: changes, beforeData: beforeData, afterData: data };
    }
    function buildReport(result) {
        var before = result.beforeData, after = result.afterData;
        var names = Object.keys(before);
        Object.keys(after).forEach(function (name) { if (names.indexOf(name) === -1) names.push(name); });
        return {
            changes: result.changes,
            counts: names.filter(function (name) { return Array.isArray(before[name]) || Array.isArray(after[name]) || (before[name] && typeof before[name] === 'object') || (after[name] && typeof after[name] === 'object'); }).map(function (name) {
                return { name: name, before: Array.isArray(before[name]) ? before[name].length : (before[name] && typeof before[name] === 'object' ? Object.keys(before[name]).length : 0), after: Array.isArray(after[name]) ? after[name].length : (after[name] && typeof after[name] === 'object' ? Object.keys(after[name]).length : 0) };
            })
        };
    }
    function setStatus(element, message, isError) {
        element.textContent = message;
        element.classList.toggle('is-error', !!isError);
        element.classList.toggle('is-ready', !isError);
    }
    function renderPreview() {
        preview.textContent = '';
        applyButton.disabled = true;
        if (applyStorageButton) applyStorageButton.disabled = true;
        state.preview = null;
        if (!state.original || !state.patch) return;
        try {
            var result = applyPatch(state.original, state.patch);
            var report = buildReport(result);
            state.preview = result.output;
            var heading = document.createElement('p');
            heading.className = 'wpm-result-success';
            heading.textContent = 'Patch is valid. ' + report.changes.length + ' operation(s) can be applied.';
            preview.appendChild(heading);
            var changeTitle = document.createElement('h3');
            changeTitle.textContent = 'Changes';
            preview.appendChild(changeTitle);
            var list = document.createElement('ul');
            list.className = 'wpm-change-list';
            report.changes.forEach(function (change) {
                var item = document.createElement('li');
                item.textContent = change.operation + ' ' + change.collection + ' / ' + change.id + (change.fields.length ? ' · ' + change.fields.join(', ') : '');
                list.appendChild(item);
            });
            preview.appendChild(list);
            var countTitle = document.createElement('h3');
            countTitle.textContent = 'Collection counts';
            preview.appendChild(countTitle);
            var table = document.createElement('table');
            table.className = 'wpm-count-table';
            var body = document.createElement('tbody');
            report.counts.forEach(function (count) {
                var row = document.createElement('tr');
                [count.name, String(count.before), String(count.after)].forEach(function (value) {
                    var cell = document.createElement('td');
                    cell.textContent = value;
                    row.appendChild(cell);
                });
                body.appendChild(row);
            });
            table.appendChild(body);
            preview.appendChild(table);
            applyButton.disabled = false;
            if (applyStorageButton) applyStorageButton.disabled = state.originalSource !== 'browser';
        } catch (error) {
            var message = document.createElement('p');
            message.className = 'wpm-result-error';
            var problems = error.problems || [error.message];
            message.textContent = 'Patch cannot be applied (' + problems.length + ' problem' + (problems.length === 1 ? '' : 's') + '). Nothing was changed.';
            preview.appendChild(message);
            var problemList = document.createElement('ul');
            problemList.className = 'wpm-change-list wpm-result-error';
            problems.forEach(function (text) {
                var item = document.createElement('li');
                item.textContent = text;
                problemList.appendChild(item);
            });
            preview.appendChild(problemList);
        }
    }
    var copyRules = root.querySelector('#wpm-copy-rules');
    if (copyRules) copyRules.addEventListener('click', function () {
        var text = root.querySelector('#wpm-rules').textContent;
        navigator.clipboard.writeText(text).then(function () { copyRules.textContent = 'Copied'; },
            function () { copyRules.textContent = 'Select the text and copy it'; });
    });
    originalInput.addEventListener('change', function () {
        var file = this.files && this.files[0];
        if (!file) return;
        var reader = new FileReader();
        reader.onload = function () {
            try {
                var parsed = JSON.parse(String(reader.result || ''));
                getWorldData(parsed);
                validateUniqueIds(getWorldData(parsed));
                state.original = parsed;
                state.originalName = file.name;
                state.originalSource = 'file';
                setStatus(originalStatus, file.name + ' loaded · ' + file.size.toLocaleString() + ' bytes', false);
                renderPreview();
            } catch (error) {
                state.original = null;
                state.originalName = '';
                setStatus(originalStatus, error.message, true);
                renderPreview();
            }
        };
        reader.onerror = function () { setStatus(originalStatus, 'Could not read the selected file.', true); };
        reader.readAsText(file);
        this.value = '';
    });
    if (loadCurrentButton) loadCurrentButton.addEventListener('click', function () {
        try {
            if (!window.masterData || !window.masterData.data ||
                typeof window.masterData.data !== 'object' || Array.isArray(window.masterData.data)) {
                // Data Manager currently loads storage.js before validation.js
                // and the accessors. Its early initializeStorage() attempt can
                // therefore fail. Retry lazily here, after the page has loaded
                // all dependencies, rather than leaving the patch tool with an
                // empty masterData reference for the rest of the session.
                if (typeof window.initializeStorage === 'function') {
                    var initialization = window.initializeStorage();
                    if (!initialization || initialization.ok !== true) {
                        var reason = initialization && (initialization.message || initialization.error);
                        throw new Error(reason || 'Browser storage could not be initialized.');
                    }
                }
            }
            if (!window.masterData || !window.masterData.data ||
                typeof window.masterData.data !== 'object' || Array.isArray(window.masterData.data)) {
                throw new Error('No loaded browser world was found. Check that browser storage contains a valid Currents world.');
            }
            state.original = clone(window.masterData);
            state.originalName = 'Current browser world';
            state.originalSource = 'browser';
            setStatus(originalStatus, 'Current browser world loaded · ' +
                (Array.isArray(window.masterData.data.characters) ? window.masterData.data.characters.length : 0) +
                ' characters', false);
            setStatus(root.querySelector('#wpm-export-status'), '', false);
            renderPreview();
        } catch (error) {
            state.original = null;
            state.originalSource = null;
            setStatus(originalStatus, error.message, true);
            renderPreview();
        }
    });

    if (applyStorageButton) applyStorageButton.addEventListener('click', function () {
        if (!state.preview || state.originalSource !== 'browser') return;
        if (typeof window.importMasterDataText !== 'function') {
            setStatus(root.querySelector('#wpm-export-status'),
                'Browser storage import is unavailable. The storage module must be loaded.', true);
            return;
        }
        applyStorageButton.disabled = true;
        try {
            var result = window.importMasterDataText(JSON.stringify(state.preview));
            if (!result || result.ok !== true) {
                throw new Error(result && result.message ? result.message : 'The patched world could not be saved.');
            }
            state.original = null;
            state.originalSource = null;
            state.preview = null;
            renderPreview();
            setStatus(originalStatus, 'Patch applied to the current browser world.', false);
            setStatus(root.querySelector('#wpm-export-status'),
                'Saved successfully. The patched world is now active in browser storage.', false);
        } catch (error) {
            applyStorageButton.disabled = false;
            setStatus(root.querySelector('#wpm-export-status'), 'Storage update failed: ' + error.message, true);
        }
    });

    function loadPatchText(text, label) {
        try {
            state.patch = parsePatch(text);
            setStatus(patchStatus, label + ' loaded · ' + state.patch.operations.length + ' operation(s)', false);
        } catch (error) {
            state.patch = null;
            setStatus(patchStatus, error.message, true);
        }
        renderPreview();
    }
    patchText.addEventListener('input', function () {
        if (!this.value.trim()) {
            state.patch = null;
            setStatus(patchStatus, 'Paste a Currents patch here, or upload a patch file.', false);
            renderPreview();
            return;
        }
        loadPatchText(this.value, 'Pasted patch');
    });
    patchInput.addEventListener('change', function () {
        var file = this.files && this.files[0];
        if (!file) return;
        var reader = new FileReader();
        reader.onload = function () {
            patchText.value = String(reader.result || '');
            loadPatchText(patchText.value, file.name);
        };
        reader.onerror = function () { setStatus(patchStatus, 'Could not read the patch file.', true); };
        reader.readAsText(file);
        this.value = '';
    });
    applyButton.addEventListener('click', function () {
        if (!state.preview) return;
        try {
            var blob = new Blob([JSON.stringify(state.preview, null, 2)], { type: 'application/json' });
            var url = URL.createObjectURL(blob);
            var anchor = document.createElement('a');
            anchor.href = url;
            var baseName = state.originalName.replace(/\.json$/i, '') || 'world-export';
            anchor.download = (fileName.value.trim() || baseName + '-patched').replace(/\.json$/i, '') + '.json';
            anchor.click();
            setTimeout(function () { URL.revokeObjectURL(url); }, 1000);
            setStatus(root.querySelector('#wpm-export-status'), 'Patched export generated. Your original file was not modified.', false);
        } catch (error) {
            setStatus(root.querySelector('#wpm-export-status'), 'Export failed: ' + error.message, true);
        }
    });
    window.WorldPatchManager = { parsePatch: parsePatch, applyPatch: applyPatch, validateUniqueIds: validateUniqueIds };
})();